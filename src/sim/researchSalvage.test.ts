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

  // a reclass lays a new piece for the difference of the prices: what was worn off the old one stays
  // off the new one's value (`PieceWear.salvage`), or it would come back at the full price
  it('reclassing a worn piece never gains goods', () => {
    forAll(gen, (steps) => noGain(steps), opts);
  }, 40_000);

  it('a reclassed worn piece keeps its value through an undo, a redo and a save', () => {
    const w = world();
    const commands = new Commands(w);
    commands.act(() => w.builder.placeTrack(20, 20, straight('branch'), 1));
    wear(w, 20, 20, 0.4);
    commands.act(() => w.builder.reclassTrack([{ x: 20, y: 20 }], 'up'));
    const value = () => w.builder.refundFor(w.track.get(20, 20)!);
    const { salvage } = w.track.get(20, 20)!.wear;
    const now = value();
    expect(salvage).toBeGreaterThan(0.4);
    expect(salvage).toBeLessThan(1);
    commands.history.undo();
    expect(w.track.get(20, 20)!.wear.health).toBe(0.4);
    commands.history.redo();
    expect(value()).toEqual(now);
    const stored = JSON.parse(JSON.stringify(w.track.tuples())) as ReturnType<
      typeof w.track.tuples
    >;
    w.track.removeAt(20, 20);
    for (const t of stored) w.track.placeTuple(t);
    expect(w.track.get(20, 20)!.wear).toEqual({ health: 1, salvage });
    expect(value()).toEqual(now);
  });

  // Known and left: the history moves the goods it recorded, whatever has worn since, as it did
  // before Salvaged Rail when a placement is undone. `.fails` says so until the history weighs wear.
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
