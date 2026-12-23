import { Container, Graphics } from 'pixi.js';
import { tileToWorld } from '../engine/iso';
import { lineAxis, type PowerGrid, type PowerNode } from '../sim/power';

/**
 * The wires of the power network, as thin lines: two between wooden poles, six and an earth wire
 * above them between pylons, each hanging in one curve from arm tip to arm tip. At a Power Plant
 * they end on a small gantry at the edge of the roof nearest the other end, at a Battery on the
 * insulators its picture has. Drawn when
 * the grid changes and left alone until then.
 */
export const WIRE_LIVE = 0x3a2f28;
export const WIRE_DEAD = 0x6a6864;
/** how far a span hangs below the straight line between its ends, of its length */
const SAG = 0.04;
/** metres a tile is wide, and world pixels a metre of height takes */
const TILE_M = 6.24;
const M = 6.28;
/** the pylon's three crossarms: height and half width in metres; the earth wire runs over them */
const PYLON_ARMS = [
  { h: 11.0, half: 2.6 },
  { h: 13.4, half: 3.2 },
  { h: 15.8, half: 2.2 },
];
const EARTH_M = 17;
const POLE_ARM = { h: 7.6, half: 0.9 };
/** where the pole stands beside its tile, in tiles (`decorOffset`) */
const POLE_AT = { x: 0.3, y: -0.3 };
/** height of the gantry the wires end on at a plant: over its lower roof */
const GANTRY_M = 8;
/**
 * The Battery's own gantry in world pixels from the middle of its footprint, read off its picture
 * (every level and rotation has the same one): three insulators for the phases, the post they hang
 * beside for the earth wire, and the other post for the line that goes on over wooden poles.
 */
const BATTERY = {
  phases: [
    { x: -2.2, y: -33.9 },
    { x: 5.9, y: -29.9 },
    { x: 14.1, y: -25.9 },
  ],
  earth: { x: -8.6, y: -37.2 },
  poles: [
    { x: 14.1, y: -25.9 },
    { x: 20.1, y: -25.7 },
  ],
};

export interface Point {
  x: number;
  y: number;
}
export interface Wire {
  from: Point;
  to: Point;
}
/** the world-pixel point of the ground at the middle of a node's corner tile */
export type Ground = (at: PowerNode) => Point;
/** the axis the line through a pylon or a pole runs on, which its arms stand across */
export type AxisOf = (post: PowerNode) => 'x' | 'y';

const isEnd = (n: PowerNode) => n.plant || !!n.battery;
const across = (axis: 'x' | 'y') => (axis === 'x' ? { x: 0, y: 1 } : { x: 1, y: 0 });
const centre = (n: PowerNode) => ({
  x: n.x + ((n.w ?? 1) - 1) / 2,
  y: n.y + ((n.h ?? 1) - 1) / 2,
});
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The points the wires of one span are tied to at node `n`, the other end being `other`: in the
 * order (arm, side), the earth wire last.
 */
function ties(
  n: PowerNode,
  other: PowerNode,
  hv: boolean,
  ground: Ground,
  axisOf: AxisOf,
): Point[] {
  const base = ground(n);
  // tiles from the corner tile, and metres up
  const point = (dx: number, dy: number, h: number) => {
    const p = tileToWorld(dx, dy);
    return { x: base.x + p.x, y: base.y + p.y - h * M };
  };
  const o = centre(other);
  const c = centre(n);
  if (n.battery) {
    const mid = point(c.x - n.x, c.y - n.y, 0);
    const tie = (p: Point) => ({ x: mid.x + p.x, y: mid.y + p.y });
    // both wires of a crossarm come down on one insulator
    return hv
      ? [...BATTERY.phases.flatMap((p) => [tie(p), tie(p)]), tie(BATTERY.earth)]
      : BATTERY.poles.map(tie);
  }
  const spanAcross = across(Math.abs(o.x - c.x) >= Math.abs(o.y - c.y) ? 'x' : 'y');
  const side = isEnd(n) ? spanAcross : across(axisOf(n));
  const foot = isEnd(n)
    ? // the edge of the footprint nearest the other end
      {
        x: clamp(o.x, n.x - 0.4, n.x + (n.w ?? 1) - 0.6) - n.x,
        y: clamp(o.y, n.y - 0.4, n.y + (n.h ?? 1) - 0.6) - n.y,
      }
    : n.pylon
      ? { x: 0, y: 0 }
      : POLE_AT;
  const at = (metres: number, h: number) =>
    point(foot.x + (side.x * metres) / TILE_M, foot.y + (side.y * metres) / TILE_M, h);
  const out: Point[] = [];
  if (!hv) {
    const half = isEnd(n) ? 0.5 : POLE_ARM.half;
    const h = isEnd(n) ? GANTRY_M : POLE_ARM.h;
    return [at(-half, h), at(half, h)];
  }
  PYLON_ARMS.forEach((arm, i) => {
    for (const s of [-1, 1])
      out.push(isEnd(n) ? at(s * (0.35 + 0.35 * i), GANTRY_M) : at(s * arm.half, arm.h));
  });
  out.push(isEnd(n) ? at(0, GANTRY_M + 1) : at(0, EARTH_M));
  return out;
}

/** The wires of the span between two nodes of the network. */
export function spanWires(a: PowerNode, b: PowerNode, ground: Ground, axisOf: AxisOf): Wire[] {
  const hv = !!(a.pylon || b.pylon);
  const from = ties(a, b, hv, ground, axisOf);
  const to = ties(b, a, hv, ground, axisOf);
  return from.map((p, i) => ({ from: p, to: to[i] }));
}

/** The control point of the curve a wire hangs in: its middle is `SAG` of its length down. */
export function sagControl(w: Wire): Point {
  const length = Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y);
  return { x: (w.from.x + w.to.x) / 2, y: (w.from.y + w.to.y) / 2 + 2 * SAG * length };
}

/** The point a share `u` of the way along a hanging wire. */
export function wireAt(w: Wire, u: number): Point {
  const c = sagControl(w);
  const v = 1 - u;
  return {
    x: v * v * w.from.x + 2 * v * u * c.x + u * u * w.to.x,
    y: v * v * w.from.y + 2 * v * u * c.y + u * u * w.to.y,
  };
}

export class PowerLines {
  readonly root = new Container();
  private wires = new Graphics();
  constructor(private readonly ground: Ground) {
    this.root.addChild(this.wires);
  }

  rebuild(grid: PowerGrid) {
    const g = this.wires;
    g.clear();
    const edges = grid.edges();
    // one walk of the spans for all the posts' axes
    const reached = new Map<PowerNode, PowerNode[]>();
    for (const e of edges)
      for (const [n, other] of [
        [e.a, e.b],
        [e.b, e.a],
      ]) {
        if (isEnd(n)) continue;
        const list = reached.get(n);
        if (list) list.push(other);
        else reached.set(n, [other]);
      }
    const axisOf: AxisOf = (n) => lineAxis(n, reached.get(n) ?? []);
    for (const live of [false, true]) {
      let drawn = false;
      for (const e of edges) {
        if (e.live !== live) continue;
        drawn = true;
        const wires = spanWires(e.a, e.b, this.ground, axisOf);
        for (const w of wires) {
          const c = sagControl(w);
          g.moveTo(w.from.x, w.from.y).quadraticCurveTo(c.x, c.y, w.to.x, w.to.y);
        }
        // the gantry: a bar under the wire ends, on two short posts
        for (const [n, ends] of [
          [e.a, wires.map((w) => w.from)],
          [e.b, wires.map((w) => w.to)],
        ] as const) {
          if (!n.plant) continue;
          // the pair on the widest span, the earth wire left out
          const [l, r] = e.hv ? [ends[4], ends[5]] : [ends[0], ends[1]];
          g.moveTo(l.x, l.y + 1.5 * M)
            .lineTo(l.x, l.y)
            .lineTo(r.x, r.y)
            .lineTo(r.x, r.y + 1.5 * M);
        }
      }
      if (drawn) g.stroke({ color: live ? WIRE_LIVE : WIRE_DEAD, width: 1, alpha: 0.95 });
    }
  }

  /** The wires hang still: nothing to do from frame to frame. */
  update(_dt: number) {}
}
