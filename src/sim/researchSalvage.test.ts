// Salvaged Rail gives back what is not worn off. So no building action may raise what the player
// would have with all track taken up again: goods held plus what removing each piece would give.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rng } from '../engine/rng';
import { forAll, shrinkArray } from '../testing/property';
import { depotWith } from '../testing/storeFixtures';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { pieceCost, TRACK_ITEMS, type TrackItem } from '../world/track';
import { Commands } from './commands';
import { setResearchEffects } from './researchEffects';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setResearchEffects(['salvaged_rail']);
});
afterEach(() => {
  setResearchEffects();
  Object.assign(rules, DEFAULT_RULES);
});

const GOODS = ['wood', 'stone', 'iron'] as const;
const ITEMS = TRACK_ITEMS.filter(
  (i) =>
    ['straight', 'curve', 'switch', 'crossing'].includes(i.kind) &&
    ['narrow', 'branch', 'main', 'trunk'].includes(i.cls),
);

function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  const stock = depotWith(w, Object.fromEntries(GOODS.map((id) => [id, 2000])), { x: 30, y: 10 });
  return { ...w, stock };
}
type World = ReturnType<typeof world>;

/** Goods held, plus what taking up every piece now would give back. */
const liquid = (w: World) => {
  const total: number[] = GOODS.map((id) => w.stock.get(id));
  for (const { piece } of w.track.anchors()) {
    const back = w.builder.refundFor(piece);
    GOODS.forEach((id, i) => (total[i] += back[id] ?? 0));
  }
  return total;
};
/** Wear every piece that stands on the tile. */
const wear = (w: SimWorld, x: number, y: number, health: number) => {
  const p = w.track.get(x, y);
  if (p) p.wear.health = Math.min(p.wear.health, health);
};

const OPS = ['place', 'place', 'remove', 'up', 'down', 'wear', 'wear'] as const;
interface Step {
  op: (typeof OPS)[number];
  item: number;
  x: number;
  y: number;
  rot: number;
  health: number;
}
const gen = (rng: Rng) =>
  Array.from({ length: 50 }, (): Step => ({
    op: OPS[rng.int(0, OPS.length - 1)],
    item: rng.int(0, ITEMS.length - 1),
    x: rng.int(20, 24),
    y: rng.int(20, 22),
    rot: rng.int(0, 7),
    health: rng.int(0, 20) / 20,
  }));

/** Plays the steps; after each building action, what could be had must not have grown. */
function noGain(steps: readonly Step[], skip: readonly Step['op'][] = []) {
  const w = world();
  for (const s of steps) {
    if (skip.includes(s.op)) continue;
    if (s.op === 'wear') {
      wear(w, s.x, s.y, s.health);
      continue;
    }
    const before = liquid(w);
    if (s.op === 'place') w.builder.placeTrack(s.x, s.y, ITEMS[s.item], s.rot);
    else if (s.op === 'remove') w.builder.removeTrack(s.x, s.y);
    else w.builder.reclassTrack([{ x: s.x, y: s.y }], s.op);
    liquid(w).forEach((n, i) =>
      expect(n, `${s.op} at ${s.x},${s.y}: ${GOODS[i]}`).toBeLessThanOrEqual(before[i]),
    );
  }
}

const opts = {
  seeds: Array.from({ length: 60 }, (_, i) => i + 1),
  shrink: (s: Step[]) => shrinkArray(s),
  shrinkBudget: 300,
};
const straight = (cls: TrackItem['cls']) => ({ kind: 'straight', cls }) as TrackItem;

describe('Salvaged Rail and wear', () => {
  it('laying, removing and replacing worn pieces never gains goods', () => {
    forAll(gen, (steps) => noGain(steps, ['up', 'down']), opts);
    // 60 worlds of 50 actions: about 2 s alone
  }, 40_000);

  it('taking up a worn piece and laying it again costs at least its wear, up to half', () => {
    for (const cls of ['narrow', 'branch', 'main', 'trunk'] as const)
      for (const mul of [0.5, 1, 1.35])
        for (let h = 0; h <= 20; h++) {
          rules.buildCostMul = mul;
          const w = world();
          const before = GOODS.map((id) => w.stock.get(id));
          expect(w.builder.placeTrack(20, 20, straight(cls), 1)).toBe(true);
          const paid = GOODS.map((id, i) => before[i] - w.stock.get(id));
          wear(w, 20, 20, h / 20);
          const worn = GOODS.map((id) => w.stock.get(id));
          expect(w.builder.removeTrack(20, 20)).toBe(true);
          expect(w.builder.placeTrack(20, 20, straight(cls), 1)).toBe(true);
          const list = pieceCost('straight', cls);
          GOODS.forEach((id, i) => {
            const net = worn[i] - w.stock.get(id);
            const share = Math.min(1 - h / 20, 1 - rules.refundRate);
            expect(net, `${cls} x${mul} health ${h / 20} ${id}`).toBeGreaterThanOrEqual(
              Math.floor((list[id] ?? 0) * Math.min(1, mul) * share),
            );
            expect(net).toBeLessThanOrEqual(paid[i]);
          });
        }
  });

  // FINDING (verification of #963): `reclassTrack` lays the new line as a new piece (health 1) and
  // charges only the difference of the list prices up, nothing down, so with Salvaged Rail a worn
  // piece is made whole and then taken up at its full price. Remove `.fails` with the fix.
  it.fails(
    'reclassing a worn piece never gains goods',
    () => {
      forAll(gen, (steps) => noGain(steps), opts);
    },
    40_000,
  );

  // FINDING (verification of #963): a redo of a removal gives back the goods the first removal
  // gave, whatever the piece, laid back by the undo, has worn since. Remove `.fails` with the fix.
  it.fails('redoing a removal gives back no more than the piece is now worth', () => {
    const w = world();
    const commands = new Commands(w);
    commands.act(() => w.builder.placeTrack(20, 20, straight('main'), 1));
    commands.act(() => w.builder.removeTrack(20, 20));
    commands.history.undo();
    wear(w, 20, 20, 0.5);
    const before = liquid(w);
    commands.history.redo();
    liquid(w).forEach((n, i) => expect(n).toBeLessThanOrEqual(before[i]));
  });
});
