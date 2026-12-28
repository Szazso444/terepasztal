// Laying a line across a standing one and taking either up again is never a way to win goods.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_LEVEL } from '../world/elevation';
import { pieceCost, TRACK_ITEMS, type TrackClass } from '../world/track';
import { simWorld, type SimWorld } from '../testing/simWorld';
import type { LinePiece } from './build';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const AT = 20,
  GOODS = ['wood', 'stone', 'iron', 'electronics', 'copper', 'steel', 'money'];
const pairs = TRACK_ITEMS.filter((i) => i.kind === 'crossing').map(
  (i) => [i.cls, i.cls2 ?? i.cls] as [TrackClass, TrackClass],
);

function world(): SimWorld {
  // one stock for the whole map
  const w = simWorld({ terrain: 'grass', size: 40, mode: 'easy' });
  w.economy.tier = 5; // every line is open
  for (const g of GOODS) w.builder.refundStoreAt(AT, AT)!.add(g, 100, false, true);
  w.map.groundLevel = new Uint8Array(40 * 40).fill(NO_LEVEL);
  return w;
}
/** Every piece of `line` along x (`dir` 1) or y, clear of the crossing, so the ramps have room. */
function run(w: SimWorld, line: TrackClass, dir: 0 | 1) {
  w.builder.free = true;
  for (let t = 9; t <= 31; t++)
    if (t !== AT)
      w.builder.placeTrack(dir ? t : AT, dir ? AT : t, { kind: 'straight', cls: line }, dir);
  w.builder.free = false;
}
const stock = (w: SimWorld) => {
  const s = w.builder.refundStoreAt(AT, AT)!;
  return Object.fromEntries(GOODS.map((g) => [g, s.get(g)]));
};

describe('the goods of a crossing', () => {
  it('has crossings to look at', () => expect(pairs.length).toBeGreaterThan(8));

  it.each(pairs)('%s and %s: it costs what either straight costs, at least', (a, b) => {
    const whole = pieceCost('crossing', a, b) as Record<string, number>;
    for (const c of [a, b])
      for (const [k, v] of Object.entries(pieceCost('straight', c)))
        expect(whole[k] ?? 0, `${k} of ${c}`).toBeGreaterThanOrEqual(v);
  });

  for (const refundRate of [0.5, 1])
    it.each(pairs)(`%s and %s: round and round wins nothing, at ${refundRate} back`, (a, b) => {
      rules.refundRate = refundRate;
      let rounds = 0;
      for (const first of [a, b])
        for (const way of ['piece', 'line'] as const)
          for (const goes of ['new', 'old'] as const) {
            const over = first === a ? b : a,
              w = world();
            run(w, first, 0);
            const start = stock(w);
            w.builder.placeTrack(AT, AT, { kind: 'straight', cls: first }, 0);
            run(w, over, 1);
            const item = { kind: 'crossing' as const, cls: a, cls2: b },
              // the first class of a crossing lies N-S at rotation 0
              rot = first === a ? 0 : 1;
            const laid =
              way === 'piece'
                ? w.builder.placeTrack(AT, AT, item, rot)
                : w.builder.placeLine([
                    { kind: 'track', x: AT, y: AT, item, rot, over: true } as LinePiece,
                  ]);
            expect(
              laid,
              `${first} first, ${way}: ${JSON.stringify(w.builder.checkTrack(AT, AT, item, rot))}`,
            ).toBe(true);
            rounds++;
            // the line that goes has lost a neighbour
            w.builder.free = true;
            w.builder.removeTrack(goes === 'new' ? AT + 1 : AT, goes === 'new' ? AT : AT + 1);
            w.builder.free = false;
            expect(w.builder.demolishTrack(AT, AT)).toBe(true);
            expect(w.track.get(AT, AT)?.cls).toBe(goes === 'new' ? first : over);
            expect(w.builder.demolishTrack(AT, AT)).toBe(true);
            const end = stock(w);
            for (const g of GOODS)
              expect(
                end[g],
                `${g}: ${first} first, ${way}, the ${goes} one goes`,
              ).toBeLessThanOrEqual(start[g]);
          }
      expect(rounds).toBe(8);
    });
});
