import { describe, expect, it } from 'vitest';
import { Dir, tileToWorld, type Vec2 } from '../engine/iso';
import { TrackGraph, type TrackClass } from '../world/track';
import { stationDef, stationSpan } from '../sim/stations';
import {
  SHED_WALL,
  WALL_CARRIER_M,
  M_PX,
  MAST_REACH,
  TILE_M,
  TUNNEL_WIRE_M,
  WIRE_M,
  planOverhead,
  tileLines,
  type OverheadPlan,
  type OverheadSource,
} from './overheadPlan';
import type { SupplyKind } from '../sim/catenary';
import { MAST_END } from '../art/electric';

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

/** The pieces over tiles: those past a line's end reach to its fitting. */
const onTiles = (plan: OverheadPlan) => plan.wires.filter((w) => !/:[89]$/.test(w.key));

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
    it(`runs unbroken in chords the bow stays under through a ${cls} curve`, () => {
      const t = curveLine(cls),
        plan = planOverhead(source(t)),
        rails = railPoints(t);
      // one run: two ends stand alone, every other end meets its neighbour
      expect(ends(plan).filter((e) => e.n === 1)).toHaveLength(2);
      // the bow reaches 0.8 m to each side of the centre line
      for (const w of onTiles(plan))
        for (let i = 1; i < w.contact.length; i++)
          for (let u = 0; u <= 1; u += 0.25) {
            const a = w.contact[i - 1],
              b = w.contact[i],
              p = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
            expect(Math.min(...rails.map((q) => dist(p, q)))).toBeLessThan(0.8 / TILE_M);
          }
      for (const w of plan.wires)
        for (const p of w.contact) {
          expect(p.sx).toBeCloseTo(tileToWorld(p.x, p.y).x, 6);
          expect(p.sy).toBeCloseTo(tileToWorld(p.x, p.y).y - WIRE_M * M_PX, 6);
        }
    });

  it('covers both roads of a switch and both lines of a crossing', () => {
    const t = graph();
    t.place(10, 10, 'switch', 0, 'branch');
    t.place(20, 20, 'crossing', 0, 'branch', 'branch');
    const plan = planOverhead(source(t));
    expect(onTiles(plan).filter((w) => w.x === 20 && w.y === 20)).toHaveLength(2);
    for (const k of t.pieces.keys()) {
      const x = k % SIZE,
        y = Math.floor(k / SIZE);
      expect(onTiles(plan).filter((w) => w.x === x && w.y === y)).toHaveLength(
        tileLines(t, x, y).length,
      );
    }
  });

  it('keeps its height over the rail on a slope', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    const rail = (x: number) => -Math.max(0, x - 6) * 10,
      plan = planOverhead(source(t, { rail }));
    for (const w of onTiles(plan))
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

/** The masts that stand beside their track; the posts past a line's ends are not. */
const beside = (plan: OverheadPlan) => plan.masts.filter((m) => !m.end);

describe('the masts', () => {
  const along = (plan: OverheadPlan) =>
    beside(plan)
      .map((m) => m.over.x)
      .sort((a, b) => a - b);

  it('stand every 2 to 3 tiles on a straight, anchored at its ends', () => {
    const t = graph();
    lay(t, 2, 5, 22, 5);
    const plan = planOverhead(source(t)),
      xs = along(plan);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(2 - 1e-6);
      expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(3 + 1e-6);
    }
    // the first and the last of them a span or less from the end masts
    expect(xs[0] - 0.25).toBeLessThanOrEqual(3.7);
    expect(23.75 - xs[xs.length - 1]).toBeLessThanOrEqual(3.7);
    expect(plan.masts.filter((m) => m.anchor)).toHaveLength(2);
    for (const m of beside(plan)) expect(dist(m.foot, m.over)).toBeCloseTo(MAST_REACH, 6);
    // past each end of the track a post on its line takes both wires
    const posts = plan.masts.filter((m) => m.end);
    expect(posts.map((m) => [m.foot.x, m.foot.y])).toEqual([
      [0.25, 5],
      [23.75, 5],
    ]);
    expect(plan.ends).toHaveLength(2);
    // and both wires stop at the insulators that stand out from it, towards the line
    for (const [i, e] of [...plan.ends!].sort((a, b) => a.foot.x - b.foot.x).entries()) {
      const tie = tileToWorld(
        i ? 23.75 - MAST_END.reach / TILE_M : 0.25 + MAST_END.reach / TILE_M,
        5,
      );
      expect(e.contact.x).toBeCloseTo(tie.x, 6);
      expect(e.contact.y).toBeCloseTo(tie.y - MAST_END.contact * M_PX, 6);
      expect(e.carrier.y).toBeCloseTo(tie.y - MAST_END.carrier * M_PX, 6);
    }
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
      expect(beside(plan).length).toBeGreaterThan(tracks * 3);
      for (const m of beside(plan)) {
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
        const plan = planOverhead(source(t, { ground: (_, y) => (y === 5 + side ? what : null) }));
        expect(plan.masts.length).toBeGreaterThan(4);
        // the foot stands 0.48 off the line: the tile behind it is what it must keep clear of
        for (const m of beside(plan)) expect(Math.sign(m.foot.y - 5)).toBe(-side);
      }
  });

  it('move along the span with both sides taken, and are left out only when it is all taken', () => {
    const t = graph();
    lay(t, 2, 10, 20, 10);
    const open = planOverhead(source(t)),
      at = open.masts.find((m) => !m.anchor)!.over.x,
      column = Math.round(at),
      // buildings on both sides of one tile
      taken = (x: number, y: number) => (x === column && y !== 10 ? ('hard' as const) : null),
      plan = planOverhead(source(t, { ground: taken }));
    expect(plan.masts).toHaveLength(open.masts.length);
    for (const m of plan.masts) expect(Math.round(m.foot.x)).not.toBe(column);
    // a building the whole length of both sides
    expect(
      beside(planOverhead(source(t, { ground: (_, y) => (y !== 10 ? 'hard' : null) }))),
    ).toEqual([]);
    // the carrier is still hung from the supports as they moved
    for (const w of plan.wires) expect(w.carrier.length).toBeGreaterThan(1);
  });

  it('are planned again when a building goes up beside them', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    const houses = new Set<string>(),
      src = source(t, { ground: (x, y) => (houses.has(`${x},${y}`) ? 'hard' : null) }),
      before = planOverhead(src).masts[2],
      tile = `${Math.round(before.over.x)},${before.foot.y < 5 ? 4 : 6}`;
    houses.add(tile);
    const after = planOverhead(src).masts.find((m) => Math.abs(m.over.x - before.over.x) < 1.6)!;
    expect(Math.sign(after.foot.y - 5)).not.toBe(Math.sign(before.foot.y - 5));
    houses.delete(tile);
    expect(planOverhead(src).masts[2]).toEqual(before);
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
    expect(plan.feeders).toHaveLength(beside(plan).length - 1);
  });

  it('string no feeder between high-voltage lines side by side', () => {
    const t = graph();
    lay(t, 2, 5, 14, 5);
    lay(t, 2, 6, 14, 6);
    const src = source(t),
      plan = planOverhead({
        ...src,
        wired: [...src.wired].map((w) => ({ ...w, kind: 'hv_catenary' as const })),
      });
    expect(plan.feeders).toHaveLength(0);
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

describe('a wired passing loop', () => {
  // the pieces a Branch Line loop is laid with (`sim/passingLoop.ts`): two 2x2 switches on the
  // line along y = 10, and the siding beside it on y = 9
  function loop() {
    const t = graph();
    lay(t, 2, 10, 37, 10);
    t.place(12, 9, 'switch', 3, 'branch', 'branch', 'parallel');
    t.place(24, 9, 'switch', 5, 'branch', 'branch', 'parallel');
    lay(t, 14, 9, 23, 9);
    return t;
  }

  it('is planned whole on a Branch Line, the siding wired and held like a plain line', () => {
    const t = loop(),
      plan = planOverhead(source(t));
    // no wire breaks off at a switch: only the line's two ends stand alone
    expect(ends(plan).filter((e) => e.n === 1)).toHaveLength(2);
    for (const k of t.pieces.keys()) {
      const x = k % SIZE,
        y = Math.floor(k / SIZE);
      expect(onTiles(plan).filter((w) => w.x === x && w.y === y)).toHaveLength(
        tileLines(t, x, y).length,
      );
    }
    const held = beside(plan)
      .filter((m) => Math.abs(m.over.y - 9) < 0.01)
      .map((m) => m.over.x)
      .sort((a, b) => a - b);
    expect(held.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < held.length; i++)
      expect(held[i] - held[i - 1]).toBeLessThanOrEqual(3 + 1e-6);
  });
});

describe('the wire at a tunnel', () => {
  it('comes down under the arch over the last tiles, and stays high away from it', () => {
    const t = graph();
    lay(t, 2, 5, 22, 5);
    const plan = planOverhead(source(t, { tunnel: (x) => x >= 14 && x <= 18 })),
      height = (x: number) => {
        const p = plan.wires.flatMap((w) => w.contact).find((q) => Math.abs(q.x - x) < 0.07)!;
        return (tileToWorld(p.x, p.y).y - p.sy) / M_PX;
      };
    expect(height(8)).toBeCloseTo(WIRE_M, 6);
    expect(height(13.5)).toBeCloseTo(TUNNEL_WIRE_M, 6);
    expect(height(16)).toBeCloseTo(TUNNEL_WIRE_M, 6);
    expect(height(12.25)).toBeGreaterThan(TUNNEL_WIRE_M);
    expect(height(12.25)).toBeLessThan(WIRE_M);
    // the crown of a portal's arch is 34 px over the rail
    expect(TUNNEL_WIRE_M * M_PX).toBeLessThan(34);
  });
});

describe('the wire at an engine shed', () => {
  const depot = stationDef('depot');

  for (const rot of [0, 1])
    it(`ends on the wall over each door, rotation ${rot}`, () => {
      const at = { x: 10, y: 10 },
        { w, h } = stationSpan(depot, rot),
        inside = (x: number, y: number) => x >= at.x && x < at.x + w && y >= at.y && y < at.y + h,
        t = graph();
      // a line into and out of each of the shed's two roads, and one passing beside it
      for (const lane of [0, 1, 2]) {
        const beside = lane === 2 ? 2 : lane;
        if (rot % 2 === 0) lay(t, 3, at.y + beside, 19, at.y + beside);
        else lay(t, at.x + beside, 3, at.x + beside, 19);
      }
      const plan = planOverhead(source(t, { shed: inside })),
        anchors = plan.anchors!;
      // the footprint's faces, tiles
      const x0 = at.x - 0.5,
        y0 = at.y - 0.5,
        deep = (p: Vec2) => Math.min(p.x - x0, x0 + w - p.x, p.y - y0, y0 + h - p.y);
      expect(anchors).toHaveLength(4);
      for (const a of anchors) {
        expect(deep(a.at)).toBeCloseTo(SHED_WALL.inset, 6);
        // both wires end on it, the contact wire at its own height, the carrier a little over it
        const reaches = (pts: Vec2[], p: Vec2) =>
          pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6);
        expect(
          plan.wires.some((p) =>
            reaches(
              p.contact.map((c) => ({ x: c.sx, y: c.sy })),
              a.contact,
            ),
          ),
        ).toBe(true);
        expect(plan.wires.some((p) => reaches(p.carrier, a.carrier))).toBe(true);
        expect((a.contact.y - a.carrier.y) / M_PX).toBeCloseTo(WALL_CARRIER_M, 6);
      }
      // nothing over the roof: no wire past the wall, no mast, no bracket
      for (const p of plan.wires.flatMap((q) => q.contact))
        expect(deep(p)).toBeLessThanOrEqual(SHED_WALL.inset + 1e-6);
      for (const m of plan.masts)
        for (let u = 0; u <= 1; u += 0.05)
          expect(
            deep({
              x: m.foot.x + (m.over.x - m.foot.x) * u,
              y: m.foot.y + (m.over.y - m.foot.y) * u,
            }),
          ).toBeLessThan(0);
      // the line beside the shed keeps its masts past it
      expect(plan.masts.length).toBeGreaterThan(12);
    });
});

describe('the wire in a curve', () => {
  for (const cls of ['narrow', 'branch', 'main', 'trunk'] as const)
    it(`turns softly through a ${cls} curve`, () => {
      const plan = planOverhead(source(curveLine(cls))),
        segments = plan.wires.flatMap((w) =>
          w.contact.slice(1).map((b, i) => ({ a: w.contact[i], b })),
        ),
        heading = (a: Vec2, b: Vec2) => Math.atan2(b.y - a.y, b.x - a.x),
        same = (p: Vec2, q: Vec2) => dist(p, q) < 1e-6;
      // no corner an eye would catch: an arc's steps, or a mast holds it
      for (const s of segments)
        for (const next of segments.filter((n) => n !== s && same(n.a, s.b))) {
          const bent = Math.abs(Math.sin(heading(next.a, next.b) - heading(s.a, s.b)));
          if (bent > (cls === 'narrow' ? 0.35 : 0.2))
            expect(Math.min(...plan.masts.map((m) => dist(m.over, s.b)))).toBeLessThan(1e-6);
        }
      expect(segments.length).toBeGreaterThan(20);
    });

  it('bows as the carrier does, and the droppers stand evenly', () => {
    const t = curveLine('main'),
      plan = planOverhead(source(t)),
      drops = plan.wires.flatMap((w) => w.droppers.map(([, low]) => low));
    for (const a of drops) {
      const near = Math.min(
        ...drops.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y)),
      );
      // no two side by side
      expect(near).toBeGreaterThan(8);
    }
    for (const w of plan.wires.filter((q) => t.memberLinks(q.x, q.y))) {
      // a piece without a support inside has a carrier point over each of its contact points
      if (w.carrier.length === w.contact.length)
        w.carrier.forEach((c, i) => {
          expect(c.x).toBeCloseTo(w.contact[i].sx, 6);
          expect((w.contact[i].sy - c.y) / M_PX).toBeGreaterThan(0.95);
        });
    }
  });
});
