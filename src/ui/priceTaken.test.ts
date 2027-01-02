import { describe, expect, it, vi } from 'vitest';
import { content } from '../data/content';
import type { Cost } from '../data/content';
import { simWorld, station } from '../testing/simWorld';
import { layGround, planGround } from '../sim/groundPlan';
import { Terrain } from '../world/tiles';
import { TRACK_CLASSES, TRACK_ITEMS, type TrackClass } from '../world/track';
import { checkBridgeDrag, checkCrossed, layRun, planRun } from './autoCrossing';
import { bridgeDrag, bridgePieces } from './bridgeDrag';
import type { LinePiece } from '../sim/build';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

// What a preview shows is what the stores give, whatever the build goes over.

const AT = 20,
  ROW = 20;
/** A grass map with a line of `under` north to south across (AT, ROW) and a full depot near. */
function world(under: TrackClass | null, water = false) {
  const w = simWorld({ terrain: 'grass', size: 48 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  const depot = station(w, 'depot', AT - 4, ROW - 9);
  if (water)
    for (let x = AT - 2; x <= AT + 2; x++) w.map.terrain[ROW * w.map.w + x] = Terrain.Water;
  if (under)
    for (let y = ROW - 4; y <= ROW + 4; y++)
      if (!water || y !== ROW) w.builder.placeTrack(AT, y, { kind: 'straight', cls: under }, 0);
  w.builder.free = false;
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const c of content.cargo) stock.amounts.set(c.id, 2000);
  return { ...w, stock };
}
/** What leaves the store while `build` runs, per good. */
function taken(w: ReturnType<typeof world>, build: () => unknown) {
  const before = new Map(w.stock.amounts);
  build();
  const out: Cost = {};
  for (const [id, n] of before) {
    const d = n - (w.stock.amounts.get(id) ?? 0);
    if (d) out[id] = d;
  }
  return out;
}
const shown = (c: { cost: Cost; back?: Cost }) => {
  const out: Cost = { ...c.cost };
  for (const [k, v] of Object.entries(c.back ?? {})) out[k] = (out[k] ?? 0) - v;
  return out;
};
const across = (
  cls: TrackClass,
  from = AT - 1,
  to = AT + 1,
): Extract<LinePiece, { kind: 'track' }>[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    kind: 'track',
    x: from + i,
    y: ROW,
    item: { kind: 'straight', cls },
    rot: 1,
  }));

describe('the price shown is the price taken', () => {
  for (const under of TRACK_CLASSES)
    it(`by a click, a run and a drag over a ${under} line`, () => {
      let built = 0;
      for (const item of TRACK_ITEMS) {
        // one piece clicked
        for (const rot of [0, 1]) {
          const w = world(under),
            check = w.builder.checkTrack(AT, ROW, item, rot);
          if (!check.ok) continue;
          let done = false;
          const got = taken(w, () => (done = w.builder.placeTrack(AT, ROW, item, rot)));
          if (!done) continue;
          expect(got, `click ${item.kind} ${item.cls} ${item.cls2 ?? ''} r${rot}`).toEqual(
            shown(check),
          );
          built++;
        }
        // the piece stamped along a run across it
        const w = world(under),
          line = [AT - 1, AT, AT + 1].map((x) => ({ x, y: ROW, rot: 1 })),
          plan = planRun(w.builder, line, item);
        if (plan.end === line.length && plan.steps.every((s) => s.ok)) {
          const got = taken(w, () => layRun(w.builder, plan));
          if (Object.keys(got).length)
            expect(got, `run ${item.kind} ${item.cls} ${item.cls2 ?? ''}`).toEqual(shown(plan));
        }
      }
      for (const cls of TRACK_CLASSES) {
        // a short straight drag, with its crossing piece
        const w = world(under),
          { pieces, check } = checkCrossed(w.builder, across(cls));
        if (check.ok) {
          expect(
            taken(w, () => w.builder.placeLine(pieces)),
            `drag ${cls}`,
          ).toEqual(shown(check));
          built++;
        }
        // a long one, which may put a bridge in
        for (const cross of ['over', 'under'] as const) {
          const g = world(under),
            drag = Array.from({ length: 33 }, (_, i) => ({ x: AT - 16 + i, y: ROW })),
            plan = planGround(g.builder, drag, cls, cross);
          if (plan.ok)
            expect(
              taken(g, () => layGround(g.builder, plan)),
              `ground ${cls} ${cross}`,
            ).toEqual(plan.cost);
        }
      }
      expect(built).toBeGreaterThan(5);
    });

  it('by a bridge of platforms dragged over a line on water', () => {
    for (const under of ['maglev', 'branch', 'main'] as const) {
      const w = world(under, true),
        line = [AT - 2, AT - 1, AT, AT + 1, AT + 2].map((x) => ({ x, y: ROW, rot: 1 }));
      w.builder.free = true;
      w.builder.placeTrack(AT, ROW, { kind: 'straight', cls: under }, 0);
      w.builder.free = false;
      const { pieces, check } = checkBridgeDrag(
        w.builder,
        bridgePieces(bridgeDrag(w.builder, line), 'bridge_stone'),
      );
      if (!check.ok) continue;
      expect(
        taken(w, () => w.builder.placeLine(pieces)),
        under,
      ).toEqual(shown(check));
    }
  });

  it('asks the stores for what is taken, and starts nothing they cannot pay', () => {
    const w = world('main'),
      item = { kind: 'crossing', cls: 'branch', cls2: 'main' } as const;
    const check = w.builder.checkTrack(AT, ROW, item, 1);
    expect(check.ok).toBe(true);
    // just what it takes is in store: that is enough
    w.stock.amounts.clear();
    for (const [k, v] of Object.entries(check.cost)) w.stock.amounts.set(k, v);
    expect(w.builder.checkTrack(AT, ROW, item, 1).ok).toBe(true);
    expect(w.builder.placeTrack(AT, ROW, item, 1)).toBe(true);
    // and one unit short of it lays nothing
    const other = world('main');
    other.stock.amounts.clear();
    for (const [k, v] of Object.entries(check.cost)) other.stock.amounts.set(k, v - 1);
    expect(other.builder.placeTrack(AT, ROW, item, 1)).toBe(false);
    expect(other.track.get(AT, ROW)?.kind).toBe('straight');
  });
});
