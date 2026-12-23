import { describe, expect, it } from 'vitest';
import { Dir, tileToWorld, type Vec2 } from '../engine/iso';
import { TrackGraph, type TrackClass } from '../world/track';
import {
  M_PX,
  MAST_REACH,
  WIRE_M,
  planOverhead,
  tileLines,
  type OverheadPlan,
  type OverheadSource,
} from './overheadPlan';
import type { SupplyKind } from '../sim/catenary';

const SIZE = 40;

function graph() {
  return new TrackGraph(SIZE, SIZE);
}
/** A straight along x (rot 1) or y (rot 0). */
function lay(t: TrackGraph, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) t.place(x, y, 'straight', y0 === y1 ? 1 : 0);
}

function source(track: TrackGraph, over: Partial<OverheadSource> = {}): OverheadSource {
  const wired: { x: number; y: number; kind: SupplyKind }[] = [];
  for (const k of track.pieces.keys())
    wired.push({ x: k % track.w, y: Math.floor(k / track.w), kind: 'catenary' });
  return {
    track,
    wired,
    live: () => true,
    rail: () => 0,
    tunnel: () => false,
    ground: () => null,
    ...over,
  };
}

/** Every end of a contact wire, with how many pieces end there. */
function ends(plan: OverheadPlan) {
  const all = plan.wires.flatMap((w) => [w.contact[0], w.contact[w.contact.length - 1]]);
  return all.map((p) => ({
    p,
    n: all.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.05).length,
  }));
}

function railPoints(t: TrackGraph): Vec2[] {
  return [...t.pieces.keys()].flatMap((k) => tileLines(t, k % t.w, Math.floor(k / t.w)).flat());
}
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/** A curve of line `cls` with straights on both of its open ends. */
function curveLine(cls: TrackClass) {
  const t = graph();
  t.place(10, 10, 'curve', 0, cls);
  const tiles = t.unitTiles(10, 10);
  for (const at of tiles)
    for (const [a, b] of t.get(at.x, at.y)!.links)
      for (const d of [a, b]) {
        const dx = [0, 1, 0, -1][d],
          dy = [-1, 0, 1, 0][d];
        if (t.has(at.x + dx, at.y + dy)) continue;
        for (let k = 1; k <= 4; k++) t.place(at.x + dx * k, at.y + dy * k, 'straight', d % 2, cls);
      }
  return t;
}

describe('the contact wire', () => {
  for (const cls of ['narrow', 'branch', 'main', 'trunk'] as const)
    it(`runs unbroken over the centre line through a ${cls} curve`, () => {
      const t = curveLine(cls),
        plan = planOverhead(source(t)),
        rails = railPoints(t);
      // one run: two ends stand alone, every other end meets its neighbour
      expect(ends(plan).filter((e) => e.n === 1)).toHaveLength(2);
      for (const w of plan.wires)
        for (const p of w.contact) {
          expect(Math.min(...rails.map((q) => dist(p, q)))).toBeLessThan(0.01);
          expect(p.sx).toBeCloseTo(tileToWorld(p.x, p.y).x, 6);
          expect(p.sy).toBeCloseTo(tileToWorld(p.x, p.y).y - WIRE_M * M_PX, 6);
        }
    });

  it('covers both roads of a switch and both lines of a crossing', () => {
    const t = graph();
    t.place(10, 10, 'switch', 0, 'branch');
    t.place(20, 20, 'crossing', 0, 'branch', 'branch');
    const plan = planOverhead(source(t));
    expect(plan.wires.filter((w) => w.x === 20 && w.y === 20)).toHaveLength(2);
    for (const k of t.pieces.keys()) {
      const x = k % SIZE,
        y = Math.floor(k / SIZE);
      expect(plan.wires.filter((w) => w.x === x && w.y === y)).toHaveLength(
        tileLines(t, x, y).length,
      );
    }
  });

  it('keeps its height over the rail on a slope', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    const rail = (x: number) => -Math.max(0, x - 6) * 10,
      plan = planOverhead(source(t, { rail }));
    for (const w of plan.wires)
      for (const p of w.contact)
        expect(p.sy).toBeCloseTo(tileToWorld(p.x, p.y).y + rail(p.x) - WIRE_M * M_PX, 6);
  });

  it('hangs no wire over a third rail, and says which wire is dead', () => {
    const t = graph();
    lay(t, 2, 5, 6, 5);
    const src = source(t);
    expect(
      planOverhead({
        ...src,
        wired: [...src.wired].map((w) => ({ ...w, kind: 'third_rail' as const })),
      }).wires,
    ).toHaveLength(0);
    const plan = planOverhead(source(t, { live: (x) => x < 4 }));
    expect(plan.wires.map((w) => w.live)).toEqual(plan.wires.map((w) => w.x < 4));
  });
});

describe('the masts', () => {
  const along = (plan: OverheadPlan) => plan.masts.map((m) => m.over.x).sort((a, b) => a - b);

  it('stand every 2 to 3 tiles on a straight, anchored at its ends', () => {
    const t = graph();
    lay(t, 2, 5, 22, 5);
    const plan = planOverhead(source(t)),
      xs = along(plan);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(2 - 1e-6);
      expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(3 + 1e-6);
    }
    expect(xs[0]).toBeCloseTo(1.5, 6);
    expect(xs[xs.length - 1]).toBeCloseTo(22.5, 6);
    expect(plan.masts.filter((m) => m.anchor)).toHaveLength(2);
    for (const m of plan.masts) expect(dist(m.foot, m.over)).toBeCloseTo(MAST_REACH, 6);
  });

  it('stand closer in a curve, on its outer side', () => {
    const t = curveLine('main'),
      plan = planOverhead(source(t)),
      tiles = t.unitTiles(10, 10),
      inCurve = plan.masts.filter((m) =>
        tiles.some((q) => q.x === Math.round(m.over.x) && q.y === Math.round(m.over.y)),
      );
    expect(inCurve.length).toBeGreaterThanOrEqual(2);
    const near = inCurve.map((m) =>
      Math.min(...inCurve.filter((o) => o !== m).map((o) => dist(o.over, m.over))),
    );
    expect(Math.max(...near)).toBeLessThan(2.3);
    // a quarter circle of radius 2.5 about the block's south-east corner: outer is farther off
    const corner = { x: 12.5, y: 9.5 };
    for (const m of inCurve)
      if (Math.abs(dist(m.over, corner) - 2.5) < 0.05)
        expect(dist(m.foot, corner)).toBeGreaterThanOrEqual(2.5 - 1e-6);
  });

  it('never stand between two parallel tracks, nor on rail', () => {
    for (const tracks of [2, 3]) {
      const t = graph();
      for (let i = 0; i < tracks; i++) lay(t, 2, 10 + i, 16, 10 + i);
      const plan = planOverhead(source(t)),
        rails = railPoints(t);
      expect(plan.masts.length).toBeGreaterThan(tracks * 4);
      for (const m of plan.masts) {
        const between = m.foot.y > 10 && m.foot.y < 10 + tracks - 1;
        expect(between).toBe(false);
        expect(Math.min(...rails.map((q) => dist(q, m.foot)))).toBeGreaterThan(0.4);
      }
      // every track is held, the middle one from beyond its neighbour
      for (let i = 0; i < tracks; i++)
        expect(plan.masts.some((m) => Math.abs(m.over.y - 10 - i) < 0.01)).toBe(true);
    }
  });

  it('go to the other side of a road, a building or water', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    for (const what of ['hard', 'water'] as const)
      for (const side of [-1, 1]) {
        // the whole row on that side, read at the tile the foot would round to
        const ground = (_: number, ty: number) => (ty === 5 + side ? what : null),
          shifted = source(t, {
            ground: (x, y) => ground(x, y),
          }),
          plan = planOverhead(shifted);
        for (const m of plan.masts) expect(Math.round(m.foot.y)).not.toBe(5 + side);
      }
  });

  it('are left out in a tunnel, where the wire goes on without them', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    const plan = planOverhead(source(t, { tunnel: (x) => x >= 6 && x <= 10 }));
    expect(plan.masts.every((m) => m.over.x < 6 || m.over.x > 10)).toBe(true);
    for (const w of plan.wires) {
      expect(w.tunnel).toBe(w.x >= 6 && w.x <= 10);
      expect(w.carrier.length === 0).toBe(w.tunnel);
      expect(w.contact.length).toBeGreaterThan(1);
    }
  });

  it('carry a feeder from mast to mast under high voltage only', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    const src = source(t),
      hv = [...src.wired].map((w) => ({ ...w, kind: 'hv_catenary' as const }));
    expect(planOverhead(src).feeders).toHaveLength(0);
    const plan = planOverhead({ ...src, wired: hv });
    expect(plan.feeders).toHaveLength(plan.masts.length - 1);
  });

  it('holds a switch and the lines it joins', () => {
    const t = graph();
    t.place(10, 10, 'switch', 0, 'branch');
    lay(t, 10, 3, 10, 9);
    lay(t, 10, 12, 10, 18);
    const plan = planOverhead(source(t)),
      rails = railPoints(t);
    for (const m of plan.masts)
      expect(Math.min(...rails.map((q) => dist(q, m.foot)))).toBeGreaterThan(0.4);
    expect(t.get(10, 10)!.links.length).toBeGreaterThan(0);
    expect(t.connected(10, 10, Dir.N)).toBe(true);
  });
});
