/**
 * The wires of the power network, strung in the depth-sorted object layer, so that posts, houses
 * and trains stand before or behind them and the night darkens them with everything else: two
 * between wooden poles, six and an earth wire above them between pylons, each hanging in one curve
 * from arm tip to arm tip. At a Power Plant they end on a small terminal gantry beside the side of
 * the plant that faces the line; at a Battery three leads come down from one side of the pylon onto
 * the insulators its picture has. Built when the grid changes and left alone until then.
 */
import { Container, Graphics } from 'pixi.js';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import { lineAxis, type PowerGrid, type PowerNode } from '../sim/power';
import { setOwnTint } from './atmosphere';
import { StrokeMesh, WEIGHT, WIRE_DEAD, WIRE_LIVE, type Stroke } from './wireStroke';

export { WIRE_DEAD, WIRE_LIVE };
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
const POLE_ARM = { h: 5.7, half: 0.9 };
/** where the pole stands beside its tile, in tiles (`decorOffset`) */
const POLE_AT = { x: 0.3, y: -0.3 };
/**
 * A plant's terminal gantry: its posts' half width, the heights its three phases a side are made
 * fast at (in the order of the pylon's arms, so that no two wires cross), its top, and how far
 * outside the plant's footprint it stands, tiles.
 */
const GANTRY = { half: 1.1, phases: [5.4, 6.7, 8], top: 9, out: 0.2, pole: 6.2 };
const GANTRY_STEEL = 0x767d85;
/**
 * The Battery's own gantry in world pixels from the middle of its footprint, read off its picture
 * (every level and rotation has the same one): three insulators for the phases and the two posts
 * a line over wooden poles leaves from, the left or the right one by where it goes.
 */
const BATTERY = {
  phases: [
    { x: -2.2, y: -33.9 },
    { x: 5.9, y: -29.9 },
    { x: 14.1, y: -25.9 },
  ],
  poles: {
    left: [
      { x: -8.6, y: -37.2 },
      { x: -2.2, y: -33.9 },
    ],
    right: [
      { x: 14.1, y: -25.9 },
      { x: 20.1, y: -25.7 },
    ],
  },
};
/** The layers of the posts' pictures (`decorPicture`), and of a wire over the same tile. */
const PYLON_LAYER = 20,
  POLE_LAYER = 14,
  END_LAYER = 20;
/** A wire is cut into pieces no longer than this along the ground, each sorted where it is, tiles. */
const PIECE = 1.6;
/** Segments of a whole span's curve. */
const SEGMENTS = 16;

export type Point = Vec2;
export type WireKind = 'pole' | 'high' | 'down' | 'earth';
export interface Wire {
  from: Point;
  to: Point;
  kind: WireKind;
  /** the ground under its two ends, tiles */
  at: [Vec2, Vec2];
  /** the side of the line it runs on: -1 or 1, 0 on top */
  side: number;
}
/** the world-pixel point of the ground at the middle of a node's corner tile */
export type Ground = (at: PowerNode) => Point;
/** the axis the line through a pylon or a pole runs on, which its arms stand across */
export type AxisOf = (post: PowerNode) => 'x' | 'y';

/**
 * A wooden pole's picture is moved a few px sideways by its tile, so that two poles that stand one
 * above the other on screen do not read as one tall pole.
 */
export function poleShift(x: number, y: number): number {
  return (((((x + 2 * y) % 5) + 5) % 5) - 2) * 4;
}

const isEnd = (n: PowerNode) => n.plant || !!n.battery;
const across = (axis: 'x' | 'y') => (axis === 'x' ? { x: 0, y: 1 } : { x: 1, y: 0 });
const centre = (n: PowerNode) => ({
  x: n.x + ((n.w ?? 1) - 1) / 2,
  y: n.y + ((n.h ?? 1) - 1) / 2,
});

interface Tie {
  p: Point;
  at: Vec2;
}

/** Where a plant's gantry stands: outside the middle of the side of its footprint facing `o`. */
export function gantryAt(n: PowerNode, o: Vec2): { at: Vec2; side: Vec2 } {
  const c = centre(n),
    w = n.w ?? 1,
    h = n.h ?? 1;
  return Math.abs(o.x - c.x) >= Math.abs(o.y - c.y)
    ? {
        at: { x: o.x >= c.x ? n.x + w - 0.5 + GANTRY.out : n.x - 0.5 - GANTRY.out, y: c.y },
        side: { x: 0, y: 1 },
      }
    : {
        at: { x: c.x, y: o.y >= c.y ? n.y + h - 0.5 + GANTRY.out : n.y - 0.5 - GANTRY.out },
        side: { x: 1, y: 0 },
      };
}

/** A point over tile position `at`, `h` metres up, by the ground of node `n`. */
function over(n: PowerNode, ground: Ground, at: Vec2, h: number): Tie {
  const base = ground(n),
    p = tileToWorld(at.x - n.x, at.y - n.y);
  return { p: { x: base.x + p.x, y: base.y + p.y - h * M }, at };
}

/** The point on a post or a gantry `metres` to the side of its middle and `h` metres up. */
function tieAt(n: PowerNode, ground: Ground, foot: Vec2, side: Vec2, metres: number, h: number) {
  const at = { x: foot.x + (side.x * metres) / TILE_M, y: foot.y + (side.y * metres) / TILE_M };
  return over(n, ground, at, h);
}

/** Where a post or a plant's gantry stands, and which way its arms reach. */
function stand(n: PowerNode, other: PowerNode, axisOf: AxisOf) {
  if (n.plant) return gantryAt(n, centre(other));
  return {
    at: n.pylon ? { x: n.x, y: n.y } : { x: n.x + POLE_AT.x, y: n.y + POLE_AT.y },
    side: across(axisOf(n)),
  };
}

/**
 * The points the wires of one span are tied to at node `n`, which is not a Battery, the other end
 * being `other`: in the order (arm, side), the earth wire last.
 */
function ties(n: PowerNode, other: PowerNode, hv: boolean, ground: Ground, axisOf: AxisOf): Tie[] {
  const s = stand(n, other, axisOf),
    at = (metres: number, h: number) => tieAt(n, ground, s.at, s.side, metres, h);
  if (!hv) {
    const half = n.plant ? 0.6 : POLE_ARM.half,
      h = n.plant ? GANTRY.pole : POLE_ARM.h;
    return [at(-half, h), at(half, h)];
  }
  const out: Tie[] = [];
  PYLON_ARMS.forEach((arm, i) => {
    for (const side of [-1, 1])
      out.push(n.plant ? at(side * GANTRY.half, GANTRY.phases[i]) : at(side * arm.half, arm.h));
  });
  out.push(n.plant ? at(0, GANTRY.top) : at(0, EARTH_M));
  return out;
}

/** The middle of a Battery's footprint on the ground, and a point of its picture from there. */
function batteryTie(n: PowerNode, ground: Ground, p: Point): Tie {
  const c = centre(n),
    mid = over(n, ground, c, 0);
  return { p: { x: mid.p.x + p.x, y: mid.p.y + p.y }, at: c };
}

/** Do the straight chords a-b and c-d cross? */
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const turn = (p: Point, q: Point, r: Point) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/**
 * The three leads from a post (or a plant) down to a Battery: from the one side of it that faces
 * the Battery, each to the insulator that lets no two cross.
 */
function leads(
  post: PowerNode,
  battery: PowerNode,
  hv: boolean,
  ground: Ground,
  axisOf: AxisOf,
): { from: Tie; to: Tie; side: number }[] {
  const insulators = BATTERY.phases.map((p) => batteryTie(battery, ground, p)),
    all = ties(post, battery, hv, ground, axisOf),
    mid = insulators[1].p,
    sideOf = (side: number) => [0, 1, 2].map((arm) => all[arm * 2 + side]),
    // the side whose tips stand nearer the Battery on screen, the near one of two alike
    reach = (side: number) => {
      const t = sideOf(side);
      return (
        t.reduce((sum, q) => sum + Math.abs(q.p.x - mid.x), 0) -
        t.reduce((sum, q) => sum + q.at.x + q.at.y, 0) * 0.01
      );
    },
    side = reach(0) < reach(1) ? 0 : 1,
    from = sideOf(side);
  let best = ORDERS[0],
    least = Infinity;
  for (const order of ORDERS) {
    let n = 0;
    for (let i = 0; i < 3; i++)
      for (let j = i + 1; j < 3; j++)
        if (crosses(from[i].p, insulators[order[i]].p, from[j].p, insulators[order[j]].p)) n++;
    if (n < least) {
      least = n;
      best = order;
    }
  }
  return from.map((t, i) => ({ from: t, to: insulators[best[i]], side: side ? 1 : -1 }));
}

/** The wires of the span between two nodes of the network. */
export function spanWires(a: PowerNode, b: PowerNode, ground: Ground, axisOf: AxisOf): Wire[] {
  const hv = !!(a.pylon || b.pylon);
  const wire = (from: Tie, to: Tie, kind: WireKind, side: number): Wire => ({
    from: from.p,
    to: to.p,
    at: [from.at, to.at],
    kind,
    side,
  });
  if (a.battery || b.battery) {
    const [battery, post] = a.battery ? [a, b] : [b, a];
    let list: Wire[];
    if (hv) {
      list = leads(post, battery, hv, ground, axisOf).map((l) =>
        wire(l.from, l.to, 'down', l.side),
      );
    } else {
      const from = ties(post, battery, hv, ground, axisOf),
        mid = batteryTie(battery, ground, { x: 6, y: -30 }).p,
        where = from[0].p.x + from[1].p.x < 2 * mid.x ? 'left' : 'right';
      list = BATTERY.poles[where].map((p, i) =>
        wire(from[i], batteryTie(battery, ground, p), 'pole', i ? 1 : -1),
      );
    }
    // told from `a` to `b` like every other span
    return a.battery
      ? list.map((w) => ({ ...w, from: w.to, to: w.from, at: [w.at[1], w.at[0]] }))
      : list;
  }
  const from = ties(a, b, hv, ground, axisOf);
  const to = ties(b, a, hv, ground, axisOf);
  return from.map((t, i) => {
    const earth = hv && i === from.length - 1;
    return wire(t, to[i], earth ? 'earth' : hv ? 'high' : 'pole', earth ? 0 : i % 2 ? 1 : -1);
  });
}

/** The control point of the curve a wire hangs in: its middle is `SAG` of its length down. */
export function sagControl(w: Wire): Point {
  const length = Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y);
  // a lead down to a Battery hangs tauter
  const sag = w.kind === 'down' ? SAG / 2 : SAG;
  return { x: (w.from.x + w.to.x) / 2, y: (w.from.y + w.to.y) / 2 + 2 * sag * length };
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

const WIDTHS: Record<WireKind, number> = {
  pole: WEIGHT.pole,
  high: WEIGHT.high,
  down: WEIGHT.down,
  earth: WEIGHT.earth,
};

/** One wire between the shares `u0` and `u1` of its span, as a stroke. */
function stretch(w: Wire, u0: number, u1: number): Stroke {
  const steps = Math.max(2, Math.round((u1 - u0) * SEGMENTS)),
    pts: Point[] = [],
    shade: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = u0 + ((u1 - u0) * i) / steps;
    pts.push(wireAt(w, u));
    shade.push(Math.sin(Math.PI * u));
  }
  return {
    pts,
    shade,
    width: WIDTHS[w.kind],
    // from far off one side of a pylon's line stands for both
    fine: w.kind === 'earth' || (w.kind === 'high' && w.side < 0),
  };
}

export class PowerLines {
  private drawn: Container[] = [];
  private scale = 2;

  constructor(
    private readonly layer: Container,
    private readonly ground: Ground,
  ) {}

  /** The screen scale moved: every wire keeps at least a pixel. */
  zoom(scale: number) {
    if (scale === this.scale) return;
    this.scale = scale;
    for (const v of this.drawn) if (v instanceof StrokeMesh) v.rescale(scale);
  }

  private clear() {
    for (const v of this.drawn) v.destroy();
    this.drawn = [];
  }

  private add(strokes: Stroke[], tint: number, z: number) {
    const mesh = this.layer.addChild(new StrokeMesh(strokes, this.scale));
    mesh.zIndex = z;
    setOwnTint(mesh, tint);
    this.drawn.push(mesh);
  }

  rebuild(grid: PowerGrid) {
    this.clear();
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
    for (const e of edges) {
      const wires = spanWires(e.a, e.b, this.ground, axisOf),
        tint = e.live ? WIRE_LIVE : WIRE_DEAD,
        length = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y),
        pieces = Math.max(1, Math.ceil(length / PIECE));
      const ends = [
        this.end(e.a, e.b, e.hv, e.live, axisOf),
        this.end(e.b, e.a, e.hv, e.live, axisOf),
      ];
      for (const side of [-1, 0, 1]) {
        const list = wires.filter((w) => w.side === side);
        if (!list.length) continue;
        for (let k = 0; k < pieces; k++) {
          const u = (k + 0.5) / pieces,
            x = list.reduce((s, w) => s + w.at[0].x + (w.at[1].x - w.at[0].x) * u, 0) / list.length,
            y = list.reduce((s, w) => s + w.at[0].y + (w.at[1].y - w.at[0].y) * u, 0) / list.length;
          let z = depthKey(x, y, END_LAYER);
          // a piece made fast at a post passes before it or behind it by its side
          for (const [at, end] of [
            [0, ends[0]],
            [pieces - 1, ends[1]],
          ] as const) {
            if (k !== at) continue;
            const w = list[0],
              tie = w.at[at === 0 && k === 0 ? 0 : 1],
              near = tie.x + tie.y >= end.middle.x + end.middle.y;
            z = end.battery || near ? Math.max(z, end.z + 0.5) : Math.min(z, end.z - 0.5);
          }
          this.add(
            list.map((w) => stretch(w, k / pieces, (k + 1) / pieces)),
            tint,
            z,
          );
        }
      }
    }
  }

  /** The depth of what a span ends on; a plant's gantry is built here. */
  private end(n: PowerNode, other: PowerNode, hv: boolean, live: boolean, axisOf: AxisOf) {
    if (n.battery) {
      const c = centre(n);
      // over the Battery's picture, which sorts with the front of its footprint
      return {
        battery: true,
        middle: c,
        z: depthKey(n.x + (n.w ?? 1) - 1, n.y + (n.h ?? 1) - 1, END_LAYER),
      };
    }
    const s = stand(n, other, axisOf);
    if (!n.plant)
      return {
        battery: false,
        middle: s.at,
        z: depthKey(s.at.x, s.at.y, n.pylon ? PYLON_LAYER : POLE_LAYER),
      };
    // the gantry: before the plant where it faces the camera, behind it where it does not
    const c = centre(n),
      house = depthKey(n.x + (n.w ?? 1) - 1, n.y + (n.h ?? 1) - 1, END_LAYER),
      front = s.at.x + s.at.y > c.x + c.y,
      z = front
        ? Math.max(house + 0.5, depthKey(s.at.x, s.at.y, END_LAYER))
        : Math.min(house - 0.5, depthKey(s.at.x, s.at.y, END_LAYER));
    this.gantry(n, s, hv, live, z);
    return { battery: false, middle: s.at, z };
  }

  /** Two steel posts on concrete feet, a beam across and an insulator where each wire ends. */
  private gantry(n: PowerNode, s: { at: Vec2; side: Vec2 }, hv: boolean, live: boolean, z: number) {
    const top = hv ? GANTRY.top : GANTRY.pole,
      at = (metres: number, h: number) => tieAt(n, this.ground, s.at, s.side, metres, h).p,
      group = this.layer.addChild(new Container()),
      feet = group.addChild(new Graphics()),
      strokes: Stroke[] = [];
    for (const side of [-1, 1]) {
      const foot = at(side * GANTRY.half, 0),
        head = at(side * GANTRY.half, top);
      feet.ellipse(foot.x + 1, foot.y + 0.6, 4, 1.8).fill({ color: 0x14180f, alpha: 0.3 });
      feet.rect(foot.x - 2, foot.y - 2, 4, 2).fill({ color: 0xa7a399 });
      strokes.push({ pts: [foot, head], width: 1.4 });
      // a brace to the other post's foot
      strokes.push({ pts: [foot, at(-side * GANTRY.half, top * 0.45)], width: WEIGHT.stay });
      if (hv)
        for (const h of GANTRY.phases)
          strokes.push({ pts: [at(side * GANTRY.half, h), at(side * 0.75, h)], width: 1 });
    }
    strokes.push({ pts: [at(-GANTRY.half, top), at(GANTRY.half, top)], width: 1.2 });
    const steel = group.addChild(new StrokeMesh(strokes, this.scale));
    steel.tint = live ? GANTRY_STEEL : WIRE_DEAD;
    group.zIndex = z;
    this.drawn.push(group);
  }

  /** The wires hang still: nothing to do from frame to frame. */
  update(_dt: number) {}

  /** The pictures strung now; for tests. */
  get pictures(): readonly Container[] {
    return this.drawn;
  }
}
