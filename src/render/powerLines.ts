/**
 * The wires of the power network, strung in the depth-sorted object layer, so that posts, houses
 * and trains stand before or behind them and the night darkens them with everything else: two
 * between wooden poles, six and an earth wire above them between pylons, each hanging in one curve
 * from arm tip to arm tip. From a live pole one thin drop goes to the gable of each house it
 * powers that no other pole is nearer to. At a Power Plant and at a Battery three leads come down from one side
 * of the pylon: onto the take-off that stands beside the plant on the side facing the line, or onto
 * the insulators the Battery's picture has. Built when the grid changes and left alone until then.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import {
  HIGHEST_ARM_M,
  M_PX,
  POLE_AT,
  TILE_METRES,
  PYLON_ARM_M,
  PYLON_STRETCH,
  TALL_ARM_M,
  WIRE_ROOM,
  WIRE_SAG as SAG,
} from '../world/clearance';
import { UP_TILE_PX } from '../sim/body';
import { layerTubes } from './hyperTube';
import { layerSpans } from './spanView';
import { layerBeams } from './raisedBeam';
import { lineAxis, type PowerGrid, type PowerNode } from '../sim/power';
import type { AtlasRegistry } from '../engine/atlas';
import {
  LV_INSULATORS,
  LV_INSULATORS_FRAME,
  MAST,
  plantBracketFrame,
  plantBracketTies,
  plantWalls,
  pylonTapBehind,
  pylonTapFrame,
  pylonTapTies,
  POLE_LINES,
  POWER_POLE_TALL,
  powerPoleFrame,
  powerPoleTies,
  type PoleKind,
  type PoleLine,
  SERVICE_BRACKET_FRAME,
  TAKEOFF,
  takeoffFrame,
  takeoffTies,
  poleLineOf,
} from '../art/electric';
import { setOwnTint, steelNight, steelShare } from './atmosphere';
import {
  drawInsulator,
  moonlit,
  POLE_LIVE,
  Rescaler,
  SHADOW_DEEPEN,
  trackShadow,
  RIM_ALPHA,
  StrokeMesh,
  WEIGHT,
  WIRE_DEAD,
  WIRE_LIVE,
  type Stroke,
  type View,
} from './wireStroke';
import { signature } from './signature';

export { WIRE_DEAD, WIRE_LIVE };
/** metres a tile is wide, and world pixels a metre of height takes */
const TILE_M = TILE_METRES;
const M = M_PX;
/** the pylon's three crossarms: height and half width in metres; the earth wire runs over them */
const PYLON_ARMS = [
  { h: PYLON_ARM_M, half: 2.6 },
  { h: 13.4, half: 3.2 },
  { h: 15.8, half: 2.2 },
];
const EARTH_M = 17;
const POLE_ARM = { h: 5.7, half: 0.9 };
/** The arm of the tall pole that carries a line over the rails, clear of the contact wire. */
export { TALL_ARM_M };
/** The carrier wire over the rail, metres, and the clear strip a pole's arm leaves above it, px. */
const CARRIER_M = MAST.carrier,
  CLEAR_PX = 11;
/** where the pole stands beside its tile, in tiles (`decorOffset`) */
/**
 * How far outside a plant's footprint its take-off stands, tiles: clear of the front and its doors
 * where the line leaves room, and at least `TAKEOFF_NEAR`.
 */
const TAKEOFF_OUT = 1,
  TAKEOFF_NEAR = 0.6,
  /** how many times its picture's height the take-off is drawn */
  TAKEOFF_TALL = 1.25,
  /** a gantry's legs from its middle along its beam, metres, as its picture has them */
  LEG = 2.25,
  /** a lead nearer than this to another's insulator runs into it, px */
  SKIMS_PX = 5,
  /** the ground left between the take-off and the post it leads to */
  TAKEOFF_ROOM = 1.6;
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
  // where the bracket of the two low-voltage insulators sits on each outer post
  poles: {
    left: { x: -8.6, y: -30.7 },
    right: { x: 20.1, y: -19.2 },
  },
};
/** The two ties of a Battery's insulators, from the anchor of their picture. */
const LV_TIES = [-1, 1].map((side) => {
  const at = tileToWorld(0, (side * LV_INSULATORS.half) / TILE_M);
  return { x: at.x, y: at.y - LV_INSULATORS.up * M };
});
/** The layers of the posts' pictures (`decorPicture`), and of a wire over the same tile. */
const PYLON_LAYER = 20,
  POLE_LAYER = 14,
  END_LAYER = 20;
/**
 * Where a house's drop is made fast: on the bare quoins of the front corner, `up` px over its
 * foot, under the eaves and clear of every window, `aside` px onto the wall that faces the pole.
 * The corner stands `x`, `y` px from the middle of the house's tile in every townhouse picture.
 */
const CORNER_AT = { x: 5, y: 11, up: 14, aside: 2.5 };
/** The same place on the ground, for what sorts the wire: tiles from the house towards the pole. */
const WALL = { out: 0.3, along: 0.22 };
/** The little insulator it ends on, under the eaves. */
const INSULATOR = 0x7d3c30;
/** The glass cap of a pole's insulator. */
const CAP = 0xd6d0bc;
/** How solid a wire is behind the pylon it is made fast to. */
const REAR_FADE = 0.72;
/** The wires of a pylon's far side against the near side's: thinner and lighter. */
const FAR_WIDTH = 0.72,
  FAR_FADE = 0.7;
/** How far off its tile's place a pole beside a Battery is drawn, tiles. */
const OFF_BATTERY = 0.35;
/** How far from its tile a pole powers a house, tiles. */
const DROP_REACH = 1;
/** A lead that falls nearly straight down bellies this share of its length aside. */
const BELLY = 0.06;
/** A wire is cut into pieces no longer than this along the ground, each sorted where it is, tiles. */
const PIECE = 4;
/** Segments of a whole span's curve. */
const SEGMENTS = 16;

/** The higher of two tops, where there is one. */
const highest = (a: number | undefined, b: number | undefined) =>
  a === undefined ? b : b === undefined ? a : Math.max(a, b);

export type Point = Vec2;
/** A vehicle on the screen: its middle line from end to end in world px, and its depth. */
export interface ScreenBody {
  a: Point;
  b: Point;
  z: number;
  /** the ends of its middle line, tiles; where known */
  from?: Vec2;
  to?: Vec2;
}
/** How high over its middle line on the rail a vehicle's picture is, and half its thickness, px. */
/** How far left of a wooden pole's middle the moon catches it, px, and its wires' colour at night. */
const RIM_OFF = 1.2,
  NETWORK_MOON = 0x5e6981,
  /** brighter than the steel's: wood gives back less of the light */
  WOOD_RIM = 0x7b88a4;
const BODY_UP = 13,
  BODY_HALF = 13;
/** Over a vehicle a pole's wire is this much of its weight, and this solid. */
const VEIL_WIDTH = 0.6,
  VEIL_FADE = 0.5;
/** A wire is looked at every so many px for where it crosses a vehicle. */
const VEIL_STEP = 3;

/** How far p is from the picture of `body`'s middle, px. */
function offBody(p: Point, body: ScreenBody): number {
  const dx = body.b.x - body.a.x,
    dy = body.b.y - body.a.y,
    u = Math.min(
      1,
      Math.max(
        0,
        ((p.x - body.a.x) * dx + (p.y + BODY_UP - body.a.y) * dy) / (dx * dx + dy * dy || 1),
      ),
    );
  const x = p.x - body.a.x - dx * u,
    y = p.y + BODY_UP - body.a.y - dy * u;
  // asked very often: a plain root, which is much the quicker
  return Math.sqrt(x * x + y * y);
}

/** How far the point `p` of the screen is outside the picture of `body`, px; 0 over it. */
export function outsideBody(p: Point, body: ScreenBody): number {
  return Math.max(0, offBody(p, body) - BODY_HALF);
}

/** The screen box of the picture of `body`. */
export function bodyBox(body: ScreenBody) {
  return {
    x0: Math.min(body.a.x, body.b.x) - BODY_HALF,
    x1: Math.max(body.a.x, body.b.x) + BODY_HALF,
    y0: Math.min(body.a.y, body.b.y) - BODY_UP - BODY_HALF,
    y1: Math.max(body.a.y, body.b.y) - BODY_UP + BODY_HALF,
  };
}

/** `stroke` in the stretches that run over one of the `bodies` on the screen, and the others. */
export function stretches(
  stroke: Stroke,
  bodies: readonly ScreenBody[],
): { pts: Point[]; shade: number[]; over: boolean }[] {
  const pts: Point[] = [],
    shade: number[] = [],
    over: boolean[] = [];
  const add = (p: Point, s: number) => {
    pts.push(p);
    shade.push(s);
    over.push(bodies.some((b) => offBody(p, b) < BODY_HALF));
  };
  for (let i = 1; i < stroke.pts.length; i++) {
    const a = stroke.pts[i - 1],
      b = stroke.pts[i],
      sa = stroke.shade?.[i - 1] ?? 1,
      sb = stroke.shade?.[i] ?? 1,
      n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / VEIL_STEP));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const u = k / n;
      add({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, sa + (sb - sa) * u);
    }
  }
  const out: { pts: Point[]; shade: number[]; over: boolean }[] = [];
  let from = 0;
  for (let i = 1; i < pts.length; i++) {
    // a piece between two points is over a vehicle when either of them is
    const hit = over[i] || over[i - 1],
      next = i + 1 < pts.length ? over[i + 1] || over[i] : !hit;
    if (next === hit) continue;
    out.push({ pts: pts.slice(from, i + 1), shade: shade.slice(from, i + 1), over: hit });
    from = i;
  }
  return out;
}

/**
 * `stroke` with its stretches over any of the `bodies` thinner and half clear; the stroke itself
 * where it crosses none.
 */
export function veiled(stroke: Stroke, bodies: readonly ScreenBody[]): Stroke[] {
  const parts = stretches(stroke, bodies);
  if (!parts.some((p) => p.over)) return [stroke];
  return parts.map(({ pts, shade, over }) => ({
    ...stroke,
    pts,
    shade,
    ...(over && { width: stroke.width * VEIL_WIDTH, fade: VEIL_FADE }),
  }));
}
export type WireKind = 'pole' | 'high' | 'down' | 'tap' | 'earth' | 'drop' | 'lead';
export interface Wire {
  from: Point;
  to: Point;
  kind: WireKind;
  /** the ground under its two ends, tiles */
  at: [Vec2, Vec2];
  /** the side of the line it runs on: -1 or 1, 0 on top */
  side: number;
  /** the share of its length it sags by, where not its kind's own */
  sag?: number;
}
/** the world-pixel point of the ground at the middle of a node's corner tile */
export type Ground = (at: PowerNode) => Point;
/**
 * The line a post's picture is for (`powerPoleFrame`): a pylon's and a plant's take-off's is `x` or
 * `y`, a wooden pole has the two diagonals too. Its arm stands across it. `corner`: the pole
 * stands where its line turns, with an arm on both its sides.
 */
export type AxisOf = ((post: PowerNode) => PoleLine) & {
  corner?: (post: PowerNode) => boolean;
  /** how many times its own height a pylon is drawn */
  stretch?: (post: PowerNode) => number;
};
const HALF = Math.SQRT1_2;
/** The way the arm runs on the ground, by the line of the picture. */
export const ARM_SIDE: Record<PoleLine, Vec2> = {
  x: { x: 0, y: 1 },
  y: { x: 1, y: 0 },
  xy: { x: HALF, y: -HALF },
  yx: { x: HALF, y: HALF },
};
/** A line that bends more than this at a pole takes the double arm, radians. */
const CORNER = 0.35;

/** Does a line with these two neighbours turn at tile `at`? */
export function turnsAt(at: Vec2, others: readonly Vec2[]): boolean {
  if (others.length !== 2) return false;
  const [a, b] = others.map((o) => Math.atan2(o.y - at.y, o.x - at.x));
  return Math.PI - Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > CORNER;
}

/**
 * The picture of a wooden pole at tile `at` wired to `others`, of those there are: its arm on the
 * bisector of its two spans, square to its one, and at a meeting of more the one that no span runs
 * along.
 */
export function poleArm(
  at: Vec2,
  others: readonly Vec2[],
  available: readonly PoleLine[] = POLE_LINES,
): PoleLine {
  const ways = others
    .map((o) => {
      const d = Math.hypot(o.x - at.x, o.y - at.y) || 1;
      return { x: (o.x - at.x) / d, y: (o.y - at.y) / d };
    })
    .filter((w) => w.x || w.y);
  if (!ways.length) return available[0];
  let want: Vec2;
  const sum = ways.length === 2 ? { x: ways[0].x + ways[1].x, y: ways[0].y + ways[1].y } : null;
  if (sum && Math.hypot(sum.x, sum.y) > 0.1) want = sum;
  else if (ways.length <= 2) want = { x: -ways[0].y, y: ways[0].x };
  else {
    // square to the mean line, told by doubled angles so that the two ends of a line agree
    const c = ways.reduce((n, w) => n + w.x * w.x - w.y * w.y, 0),
      s = ways.reduce((n, w) => n + 2 * w.x * w.y, 0),
      line = Math.atan2(s, c) / 2;
    want = { x: -Math.sin(line), y: Math.cos(line) };
  }
  const size = Math.hypot(want.x, want.y),
    near = (a: PoleLine) => Math.abs((ARM_SIDE[a].x * want.x + ARM_SIDE[a].y * want.y) / size),
    clear = (a: PoleLine) =>
      Math.min(...ways.map((w) => Math.abs(w.x * ARM_SIDE[a].y - w.y * ARM_SIDE[a].x))),
    score = (a: PoleLine) => (ways.length > 2 ? clear(a) * 10 + near(a) : near(a) * 10 + clear(a));
  return available.reduce((best, a) => (score(a) > score(best) + 1e-9 ? a : best));
}
/** the height of a wooden pole's arm, metres */
export type ArmOf = (post: PowerNode) => number;
const low: ArmOf = () => POLE_ARM.h;

/**
 * A wooden pole's picture is moved a few px sideways by its tile, so that two poles that stand one
 * above the other on screen do not read as one tall pole.
 */
export function poleShift(x: number, y: number): number {
  return (((((x + 2 * y) % 5) + 5) % 5) - 2) * 4;
}

const isEnd = (n: PowerNode) => n.plant || !!n.battery;
/** A drop this near the way of one of its pole's spans on the screen runs beside it. */
const BESIDE_COS = Math.cos((30 * Math.PI) / 180),
  BESIDE_COST = 1000;
/** Would a drop from pole `n` to `house` run beside one of the spans to `others`? */
function besideLine(n: PowerNode, house: Vec2, others: readonly PowerNode[]) {
  const d = tileToWorld(house.x - n.x, house.y - n.y);
  return others.some((o) => {
    const way = tileToWorld(o.x - n.x, o.y - n.y);
    return (
      (d.x * way.x + d.y * way.y) / (Math.hypot(d.x, d.y) * Math.hypot(way.x, way.y)) > BESIDE_COS
    );
  });
}
/** The way from post `n` to the middle of `end`, radians from tile +x towards +y. */
const towards = (n: PowerNode, end: PowerNode) =>
  Math.atan2(centre(end).y - n.y, centre(end).x - n.x);
const across = (line: PoleLine) => ARM_SIDE[line];
const centre = (n: PowerNode) => ({
  x: n.x + ((n.w ?? 1) - 1) / 2,
  y: n.y + ((n.h ?? 1) - 1) / 2,
});

interface Tie {
  p: Point;
  at: Vec2;
}

/**
 * Where a plant's take-off stands, outside the middle of a side of its footprint facing `o`, the
 * axis of the line that leaves there and the way its beam runs: the side towards the longer way to
 * `o`, unless the post there would stand in front of it on screen and the other side is clear.
 */
export function takeoffAt(n: PowerNode, o: Vec2): { at: Vec2; side: Vec2; axis: 'x' | 'y' } {
  const c = centre(n),
    w = n.w ?? 1,
    h = n.h ?? 1,
    dx = o.x - c.x,
    dy = o.y - c.y,
    // along its side as near the line as the footprint goes, so that the leads do not cross the front
    near = (v: number, from: number, size: number) => Math.min(from + size - 1, Math.max(from, v)),
    out = (gap: number) => Math.min(TAKEOFF_OUT, Math.max(TAKEOFF_NEAR, gap - TAKEOFF_ROOM)),
    ox = out(dx >= 0 ? o.x - (n.x + w - 0.5) : n.x - 0.5 - o.x),
    oy = out(dy >= 0 ? o.y - (n.y + h - 0.5) : n.y - 0.5 - o.y);
  const x = {
    at: {
      x: dx >= 0 ? n.x + w - 0.5 + ox : n.x - 0.5 - ox,
      y: near(o.y, n.y, h),
    },
    side: { x: 0, y: 1 },
    axis: 'x' as const,
  };
  const y = {
    at: {
      x: near(o.x, n.x, w),
      y: dy >= 0 ? n.y + h - 0.5 + oy : n.y - 0.5 - oy,
    },
    side: { x: 1, y: 0 },
    axis: 'y' as const,
  };
  const [first, second] = Math.abs(dx) >= Math.abs(dy) ? [x, y] : [y, x],
    // how far the two stand apart across the screen, tiles
    apart = (t: { at: Vec2 }) => Math.abs(t.at.x - t.at.y - (o.x - o.y));
  const faces = first === x ? Math.abs(dy) >= 1 : Math.abs(dx) >= 1;
  return faces && apart(first) < 0.6 && apart(second) > apart(first) ? second : first;
}

/** A point over tile position `at`, `h` metres up, by the ground of node `n`. */
function over(n: PowerNode, ground: Ground, at: Vec2, h: number): Tie {
  const base = ground(n),
    p = tileToWorld(at.x - n.x, at.y - n.y);
  return { p: { x: base.x + p.x, y: base.y + p.y - h * M }, at };
}

/** The point on a post or a take-off `metres` to the side of its middle and `h` metres up. */
function tieAt(n: PowerNode, ground: Ground, foot: Vec2, side: Vec2, metres: number, h: number) {
  const at = { x: foot.x + (side.x * metres) / TILE_M, y: foot.y + (side.y * metres) / TILE_M };
  return over(n, ground, at, h);
}

/** Where a post or a plant's take-off stands, and which way its arms reach. */
function stand(n: PowerNode, other: PowerNode, axisOf: AxisOf) {
  if (n.plant) {
    const g = gantry(n, other, axisOf);
    return { at: g.at, side: beamOf(g.line) };
  }
  return {
    at: n.pylon ? { x: n.x, y: n.y } : { x: n.x + POLE_AT.x, y: n.y + POLE_AT.y },
    side: across(axisOf(n)),
  };
}

/**
 * The points the wires of one span are tied to at post `n`, the other end being `other`: in the
 * order (arm, side), the earth wire last.
 */
function ties(
  n: PowerNode,
  other: PowerNode,
  hv: boolean,
  ground: Ground,
  axisOf: AxisOf,
  armOf: ArmOf = low,
): Tie[] {
  const s = stand(n, other, axisOf),
    at = (metres: number, h: number) => tieAt(n, ground, s.at, s.side, metres, h);
  if (!hv) {
    const h = armOf(n);
    // a plant's take-off: its outer two
    if (n.plant) return [-1, 1].map((side) => at(side * POLE_ARM.half, h));
    // a pole's insulators, as its picture has them; a tall one is drawn stretched to its height
    const kind: PoleKind = h > POLE_ARM.h ? 'tall' : axisOf.corner?.(n) ? 'corner' : 'plain',
      k = kind === 'tall' ? h / POWER_POLE_TALL.arm.at : 1;
    return powerPoleTies(axisOf(n), kind).map((t) => {
      const foot = { x: s.at.x + t.x / TILE_M, y: s.at.y + t.y / TILE_M },
        tie = over(n, ground, foot, kind === 'tall' ? h : t.z);
      tie.p.y += tileToWorld(t.x / TILE_M, t.y / TILE_M).y * (k - 1);
      return tie;
    });
  }
  const out: Tie[] = [];
  const k = axisOf.stretch?.(n) ?? 1;
  for (const arm of PYLON_ARMS)
    for (const side of [-1, 1]) out.push(at(side * arm.half, arm.h * k));
  out.push(at(0, EARTH_M * k));
  return out;
}

/** The three insulators a high-voltage line ends on at a plant or a Battery. */
function insulators(
  end: PowerNode,
  post: PowerNode,
  ground: Ground,
  axisOf: AxisOf,
  /** a plant's gantry, where it is being chosen */
  trial?: Gantry,
): Tie[] {
  if (end.battery) return BATTERY.phases.map((p) => batteryTie(end, ground, p));
  if (end.plant) {
    const g = trial ?? gantry(end, post, axisOf);
    return takeoffTies(g.line).map((t) => gantryPoint(end, ground, g.at, t));
  }
  const s = stand(end, post, axisOf);
  return TAKEOFF.across.map((m) => tieAt(end, ground, s.at, s.side, m, TAKEOFF.at * TAKEOFF_TALL));
}

/** The unit step along the beam of a gantry turned `line`, tiles x and y. */
function beamOf(line: PoleLine): Vec2 {
  const end = takeoffTies(line)[TAKEOFF.across.length - 1],
    far = TAKEOFF.across[TAKEOFF.across.length - 1];
  return { x: end.x / far, y: end.y / far };
}

/**
 * A point of the picture of the gantry standing at tile position `at`: metres along tile x and y
 * from its foot and up. The picture is drawn `TAKEOFF_TALL` times its height, all of it.
 */
function gantryPoint(
  plant: PowerNode,
  ground: Ground,
  at: Vec2,
  t: { x: number; y: number; z: number },
): Tie {
  const foot = over(plant, ground, at, 0).p,
    off = tileToWorld(t.x / TILE_M, t.y / TILE_M);
  return {
    p: { x: foot.x + off.x, y: foot.y + (off.y - t.z * M) * TAKEOFF_TALL },
    at: { x: at.x + t.x / TILE_M, y: at.y + t.y / TILE_M },
  };
}

const flatGround: Ground = (n) => tileToWorld(n.x, n.y);

/** Where a plant's gantry stands, the side of the footprint it is on, and its turn. */
export interface Gantry {
  at: Vec2;
  axis: 'x' | 'y';
  line: PoleLine;
}
/** The gantries chosen, by where the plant, its line's post and that post's arm stand. */
const chosen = new Map<string, Gantry>();
/** May a gantry stand on a tile away from its wall? Told by the build it is chosen in. */
let freeAt: (x: number, y: number) => boolean = () => true;

/** How far further from its wall, and how far along it, a gantry may stand, tiles. */
const STEPS_OUT = [0, 0.5, 1, 1.5, 2],
  SLIDES_ALONG = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2],
  /** no nearer the line's post than this, and clear of its tower's column on the screen, px */
  NEAR_POST = 1.5,
  FAR_POST = 2.5,
  TOWER_PX = 60;

/**
 * The tiles a gantry at `at` stands on: the one its middle is on, or both of two when it stands on
 * the edge between them (half a tile out or along), where its legs reach into each.
 */
export function gantryTiles(at: Vec2): { x: number; y: number }[] {
  const on = (v: number) =>
    Math.abs(v - Math.floor(v) - 0.5) < 1e-6 ? [Math.floor(v), Math.ceil(v)] : [Math.round(v)];
  // `+ 0`: no -0 from Math.ceil(-0.5)
  return on(at.x).flatMap((x) => on(at.y).map((y) => ({ x: x + 0, y: y + 0 })));
}
/** Is every tile a gantry at `at` stands on free for it? */
const freeUnder = (at: Vec2) => gantryTiles(at).every((t) => freeAt(t.x, t.y));

/** Is a gantry at `at` beside its wall, where it may stand whatever is on the tile? */
function besideWall(at: Vec2, stood: { at: Vec2; axis: 'x' | 'y' }): boolean {
  const along = stood.axis === 'x' ? 'y' : 'x';
  return at[along] === stood.at[along] && Math.abs(at[stood.axis] - stood.at[stood.axis]) <= 1;
}

/**
 * The gantry of `plant` for the line to `post`: by `takeoffAt`, its beam square across the way to
 * the post. For a pylon's line, where its three phases would then cross each other or run over one
 * of its legs, it moves to a free place near by where they do not, still square if one is there;
 * else it takes another of the four turns, the one seen end on last. Told on level ground.
 */
export function gantry(plant: PowerNode, post: PowerNode, axisOf: AxisOf): Gantry {
  const to = centre(post),
    stood = takeoffAt(plant, to),
    way = (at: Vec2) => poleLineOf(Math.atan2(to.y - at.y, to.x - at.x));
  if (!post.pylon) return { at: stood.at, axis: stood.axis, line: way(stood.at) };
  const key = `${plant.x},${plant.y},${plant.w},${plant.h},${to.x},${to.y},${axisOf(post)}`;
  const along = stood.axis === 'x' ? 'y' : 'x';
  let best = chosen.get(key);
  // one chosen before stands as long as its place does: looking for it again is dear
  if (best && (besideWall(best.at, stood) || freeUnder(best.at))) return best;
  best = undefined;
  let least = Infinity;
  const natural = way(stood.at),
    out = stood.at[stood.axis] > plant[stood.axis] ? 1 : -1;
  for (const step of STEPS_OUT)
    for (const slide of SLIDES_ALONG) {
      const at = { ...stood.at };
      at[stood.axis] += out * step;
      at[along] += slide;
      const far = Math.hypot(to.x - at.x, to.y - at.y),
        column = Math.abs(tileToWorld(to.x - at.x, to.y - at.y).x),
        // beside its wall it may stand anywhere the plain rule allows; further off only where free
        near = !slide && step <= 1;
      if ((step || slide) && far < NEAR_POST) continue;
      if (!near && (far < FAR_POST || column < TOWER_PX || !freeUnder(at))) continue;
      for (const line of [natural, ...POLE_LINES.filter((l) => l !== natural)]) {
        const looks =
          (line === 'yx' ? 20 : 0) + 2 * step + 1.5 * Math.abs(slide) + (line === natural ? 0 : 6);
        // nothing that looks this much worse can be better
        if (looks >= least) continue;
        const g = { at, axis: stood.axis, line },
          { crossed, legs, close } = takeoffFaults(plant, post, axisOf, g),
          cost = 100 * crossed + 50 * legs + 4 * close + looks;
        if (cost < least) [best, least] = [g, cost];
      }
    }
  chosen.set(key, best!);
  return best!;
}

/**
 * What is wrong on the screen with the leads of `plant`'s gantry `g` to the pylon
 * `post`: the pairs of wires that cross, and the wires that run over one of its legs.
 */
export function takeoffFaults(
  plant: PowerNode,
  post: PowerNode,
  axisOf: AxisOf,
  g: Gantry,
): { crossed: number; legs: number; close: number } {
  const wires = leads(post, plant, flatGround, axisOf, [], g).map((l): Wire => ({
      from: l.from.p,
      to: l.to.p,
      at: [l.from.at, l.to.at],
      kind: 'down',
      side: l.side,
    })),
    beam = beamOf(g.line),
    curve = (w: Wire) => Array.from({ length: SEGMENTS + 1 }, (_, i) => wireAt(w, i / SEGMENTS)),
    feet = [-LEG, LEG].map((m) =>
      [0, TAKEOFF.at - 0.8].map(
        (z) => gantryPoint(plant, flatGround, g.at, { x: m * beam.x, y: m * beam.y, z }).p,
      ),
    );
  let crossed = 0,
    legs = 0,
    close = 0;
  wires.forEach((w, i) => {
    for (const other of wires.slice(i + 1)) if (wiresCross(w, other)) crossed++;
    const p = curve(w);
    // a lead that skims the insulator another is made fast to reads as running into it
    for (const other of wires)
      for (const end of [other.from, other.to])
        if (
          other !== w &&
          [w.from, w.to].every((q) => Math.hypot(q.x - end.x, q.y - end.y) > 1) &&
          p.some((q) => Math.hypot(q.x - end.x, q.y - end.y) < SKIMS_PX)
        )
          close++;
    if (feet.some(([a, b]) => p.some((q, k) => k > 0 && crosses(p[k - 1], q, a, b)))) legs++;
  });
  return { crossed, legs, close };
}

/** The middle of a Battery's footprint on the ground, and a point of its picture from there. */
function batteryTie(n: PowerNode, ground: Ground, p: Point): Tie {
  const c = centre(n),
    mid = over(n, ground, c, 0);
  return { p: { x: mid.p.x + p.x, y: mid.p.y + p.y }, at: c };
}

/** The tiles of rail the straight line from tile a to tile b passes over between its ends. */
function overRails(a: Vec2, b: Vec2, onTrack: (x: number, y: number) => boolean): Vec2[] | null {
  const rails: Vec2[] = [];
  const steps = Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 4);
  for (let i = 1; i < steps; i++) {
    const x = Math.round(a.x + ((b.x - a.x) * i) / steps),
      y = Math.round(a.y + ((b.y - a.y) * i) / steps);
    if (onTrack(x, y) && !rails.some((r) => r.x === x && r.y === y)) rails.push({ x, y });
  }
  return rails.length ? rails : null;
}

/** Even steps on the way from `a` to `b`, tiles, near enough to miss no tile that matters. */
function along(a: Vec2, b: Vec2): { u: number; x: number; y: number }[] {
  const n = 16 * Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))));
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    return { u, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  });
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

/** Do two hanging wires cross on the screen? */
export function wiresCross(a: Wire, b: Wire): boolean {
  const curve = (w: Wire) =>
      Array.from({ length: SEGMENTS + 1 }, (_, i) => wireAt(w, i / SEGMENTS)),
    p = curve(a),
    q = curve(b);
  for (let i = 1; i < p.length; i++)
    for (let j = 1; j < q.length; j++) if (crosses(p[i - 1], p[i], q[j - 1], q[j])) return true;
  return false;
}

/**
 * The three leads from a post down to a plant or a Battery: from one side of it, the one that
 * faces that end where nothing is in the way, each to the insulator that lets no two cross, and
 * none across the wires `on` that leave the post for elsewhere.
 */
function leads(
  post: PowerNode,
  end: PowerNode,
  ground: Ground,
  axisOf: AxisOf,
  on: readonly Wire[],
  trial?: Gantry,
): { from: Tie; to: Tie; side: number }[] {
  // a pylon feeds a Battery off the low arm it carries for it, on the side that faces it
  const tapped = !!(post.pylon && end.battery),
    away = tapped ? towards(post, end) : 0,
    k = axisOf.stretch?.(post) ?? 1,
    to = insulators(end, post, ground, axisOf, trial),
    // a plant wired straight to a Battery leads from its own take-off
    all = isEnd(post) || tapped ? [] : ties(post, end, true, ground, axisOf),
    tap = tapped
      ? pylonTapTies(away).map((t) =>
          over(post, ground, { x: post.x + t.x / TILE_M, y: post.y + t.y / TILE_M }, t.z * k),
        )
      : null,
    mid = to[1].p,
    sideOf = (side: number) =>
      tap ??
      (all.length
        ? [0, 1, 2].map((arm) => all[arm * 2 + side])
        : insulators(post, end, ground, axisOf)),
    // the side whose tips stand nearer the end on screen, the near one of two alike
    reach = (side: number) => {
      const t = sideOf(side);
      return (
        t.reduce((sum, q) => sum + Math.abs(q.p.x - mid.x), 0) -
        t.reduce((sum, q) => sum + q.at.x + q.at.y, 0) * 0.01
      );
    },
    // the side of the arms that faces that end, where one does
    arms = isEnd(post) ? null : across(axisOf(post)),
    facing = arms ? (centre(end).x - post.x) * arms.x + (centre(end).y - post.y) * arms.y : 0,
    nearer = Math.abs(facing) > 0.5 ? (facing > 0 ? 1 : 0) : reach(0) < reach(1) ? 0 : 1;
  let best: { from: Tie; to: Tie; side: number }[] = [],
    least = Infinity;
  // the low arm has one set of insulators: its side says only whether it is behind the tower
  const sides = tap ? [pylonTapBehind(away) ? 0 : 1] : [nearer, 1 - nearer];
  for (const side of sides)
    for (const order of ORDERS) {
      const list = sideOf(side).map((t, i) => ({ from: t, to: to[order[i]], side: side ? 1 : -1 })),
        hung = list.map((l): Wire => ({
          from: l.from.p,
          to: l.to.p,
          at: [l.from.at, l.to.at],
          kind: 'down',
          side: l.side,
        }));
      // the far side of the tower is not left without a reason
      let n = tap || side === nearer ? 0 : 0.5;
      hung.forEach((w, i) => {
        // among themselves neither the hanging wires nor the straight ways between their ends
        for (const other of hung.slice(i + 1))
          n +=
            // a Battery's leads run nearly straight, a take-off's hang in long curves
            (wiresCross(w, other) ? (end.battery ? 2 : 4) : 0) +
            (crosses(w.from, w.to, other.from, other.to) ? (end.battery ? 4 : 2) : 0);
        for (const other of on) if (wiresCross(w, other)) n++;
      });
      if (n < least) {
        least = n;
        best = list;
      }
    }
  return best;
}

/**
 * The side of pylon `n` the line to `other` leaves from, where it branches off: it goes out to the
 * side of the arms from a pylon that already has a line on either hand. Null on a through line.
 */
function branchSide(
  n: PowerNode,
  other: PowerNode,
  axisOf: AxisOf,
  wired: (n: PowerNode) => readonly PowerNode[],
): number | null {
  if (!n.pylon || wired(n).filter((o) => o.pylon).length < 3) return null;
  const arms = across(axisOf(n)),
    c = centre(other),
    aside = (c.x - n.x) * arms.x + (c.y - n.y) * arms.y,
    along = (c.x - n.x) * arms.y + (c.y - n.y) * arms.x;
  return Math.abs(aside) > Math.abs(along) ? (aside > 0 ? 1 : 0) : null;
}

/** The wires of the span between two nodes of the network. */
export function spanWires(
  a: PowerNode,
  b: PowerNode,
  ground: Ground,
  axisOf: AxisOf,
  armOf: ArmOf = low,
  /** what else the post of a span that ends at a plant or a Battery is wired to */
  others: readonly PowerNode[] = [],
  /** what each pylon is wired to, for the lines that branch off */
  wired: (n: PowerNode) => readonly PowerNode[] = () => [],
): Wire[] {
  const hv = !!(a.pylon || b.pylon);
  const wire = (from: Tie, to: Tie, kind: WireKind, side: number): Wire => ({
    from: from.p,
    to: to.p,
    at: [from.at, to.at],
    kind,
    side,
  });
  if (isEnd(a) || isEnd(b)) {
    // the lower end of the span: a Battery, or the plant where the other end is a post
    const [end, post] = a.battery || (a.plant && !b.battery) ? [a, b] : [b, a];
    let list: Wire[];
    if (hv || (isEnd(post) && !post.pylon)) {
      const on = others
        .filter((o) => o !== end && !isEnd(o))
        .flatMap((o) => spanWires(post, o, ground, axisOf, armOf))
        // what leaves the post starts where a lead does: not a crossing
        .filter((w) => w.kind !== 'earth');
      const kind = post.pylon && end.battery ? 'tap' : 'down';
      list = leads(post, end, ground, axisOf, on).map((l) => wire(l.from, l.to, kind, l.side));
    } else {
      const from = ties(post, end, false, ground, axisOf, armOf);
      let to: Tie[];
      if (end.battery) {
        const mid = batteryTie(end, ground, { x: 6, y: -30 }).p,
          where = from[0].p.x + from[1].p.x < 2 * mid.x ? 'left' : 'right',
          on = BATTERY.poles[where];
        to = LV_TIES.map((t) => batteryTie(end, ground, { x: on.x + t.x, y: on.y + t.y }));
        if (crosses(from[0].p, to[0].p, from[1].p, to[1].p)) to.reverse();
      } else {
        const all = insulators(end, post, ground, axisOf);
        to = [all[0], all[2]];
      }
      // off a Battery's insulators the two leads hang slack
      list = from.map((t, i) => wire(t, to[i], end.battery ? 'lead' : 'pole', i ? 1 : -1));
    }
    // told from `a` to `b` like every other span
    return a === end
      ? list.map((w) => ({ ...w, from: w.to, to: w.from, at: [w.at[1], w.at[0]] }))
      : list;
  }
  const from = ties(a, b, hv, ground, axisOf, armOf);
  const to = ties(b, a, hv, ground, axisOf, armOf);
  if (hv) {
    const atA = branchSide(a, b, axisOf, wired),
      atB = branchSide(b, a, axisOf, wired);
    // a line that branches off takes one side's three insulators and leaves the earth wire
    if (atA !== null || atB !== null) {
      const three = (t: Tie[], side: number) => [0, 1, 2].map((arm) => t[arm * 2 + side]),
        cost = (p: Tie[], q: Tie[]) => {
          let n = 0;
          for (let i = 0; i < 3; i++)
            for (let j = i + 1; j < 3; j++) if (crosses(p[i].p, q[i].p, p[j].p, q[j].p)) n++;
          return n;
        };
      let best: { side: number; p: Tie[]; q: Tie[] } | null = null,
        least = Infinity;
      for (const sa of atA === null ? [0, 1] : [atA])
        for (const sb of atB === null ? [0, 1] : [atB]) {
          const p = three(from, sa),
            q = three(to, sb),
            n = cost(p, q);
          if (n < least) {
            least = n;
            // told by the side at the branching pylon, which is behind it or before it
            best = { side: (atA ?? atB)!, p, q };
          }
        }
      return best!.p.map((t, i) => wire(t, best!.q[i], 'high', best!.side ? 1 : -1));
    }
  } else {
    // poles: each insulator is wired to the one on the same side of the span, so that the two
    // conductors run side by side round every corner
    const way = { x: centre(b).x - centre(a).x, y: centre(b).y - centre(a).y },
      side = (t: Tie[]) => way.x * (t[1].at.y - t[0].at.y) - way.y * (t[1].at.x - t[0].at.x);
    if (side(from) * side(to) < 0) to.reverse();
  }
  const hung = from.map((t, i) => {
    const earth = hv && i === from.length - 1;
    return wire(t, to[i], earth ? 'earth' : hv ? 'high' : 'pole', earth ? 0 : i % 2 ? 1 : -1);
  });
  return hv ? apart(hung) : hung;
}

/** The sags the earth wire may hang by, its own first: a taut wire is what it looks to be. */
const EARTH_SAGS = [SAG / 4, 0, SAG / 2, SAG * 0.75, SAG];
/** An earth wire this near a phase, px, lies on it; over more than `LIES` of its span it shows. */
const NEAR_PX = 2.5,
  LIES = 0.2,
  EARTH_FADE = 0.55;

/** The share of the middle of the span over which `w` runs within `NEAR_PX` of one of `others`. */
export function liesOn(w: Wire, others: readonly Wire[]): number {
  const lines = others.map((o) =>
    Array.from({ length: SEGMENTS * 4 + 1 }, (_, i) => wireAt(o, i / (SEGMENTS * 4))),
  );
  let near = 0;
  const N = 32;
  for (let i = 0; i <= N; i++) {
    const p = wireAt(w, 0.1 + (0.8 * i) / N);
    if (
      lines.some((line) =>
        line.some((q) => (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y) < NEAR_PX * NEAR_PX),
      )
    )
      near++;
  }
  return near / (N + 1);
}

/**
 * The span with its earth wire hung clear of the phases: by the sag that keeps it off them
 * longest, and left out where every one of them would have it lie along a phase.
 */
function apart(wires: Wire[]): Wire[] {
  const earth = wires.find((w) => w.kind === 'earth');
  if (!earth) return wires;
  const phases = wires.filter((w) => w !== earth);
  let best = earth,
    least = liesOn(earth, phases);
  for (const sag of EARTH_SAGS.slice(1)) {
    if (!least) break;
    const hung = { ...earth, sag },
      lies = liesOn(hung, phases);
    if (lies < least) [best, least] = [hung, lies];
  }
  return wires.flatMap((w) => (w !== earth ? [w] : least > LIES ? [] : [best]));
}

/**
 * The drops to the houses the live poles power: one each, from the arm tip nearer the house of the
 * nearest pole within reach.
 */
export function houseDrops(
  houses: Iterable<{ x: number; y: number }>,
  poles: readonly PowerNode[],
  ground: Ground,
  axisOf: AxisOf,
  armOf: ArmOf = low,
  /** what each pole is wired to, so that no drop runs beside its line */
  wired: (n: PowerNode) => readonly PowerNode[] = () => [],
): { wire: Wire; pole: PowerNode }[] {
  const at = new Map(poles.map((n) => [`${n.x},${n.y}`, n])),
    out: { wire: Wire; pole: PowerNode }[] = [];
  for (const house of houses) {
    let best: PowerNode | null = null,
      least = Infinity;
    for (let dy = -DROP_REACH; dy <= DROP_REACH; dy++)
      for (let dx = -DROP_REACH; dx <= DROP_REACH; dx++) {
        const n = at.get(`${house.x + dx},${house.y + dy}`),
          // as the eye sees it: across the screen, not over the ground
          away = tileToWorld(dx, dy),
          far = n
            ? Math.hypot(away.x, away.y) + (besideLine(n, house, wired(n)) ? BESIDE_COST : 0)
            : Infinity;
        // the walls a house shows look towards +x and +y: a pole behind it has no wall to go to
        if (n && far < least && Math.max(n.x - house.x, n.y - house.y) > 0) {
          least = far;
          best = n;
        }
      }
    if (!best) continue;
    const pole = best,
      face = pole.x - house.x >= pole.y - house.y ? { x: 1, y: 0 } : { x: 0, y: 1 },
      // the wall's near end, towards the pole, so that the wire does not pass before the wall
      aside = face.x ? Math.sign(pole.y - house.y) || 1 : Math.sign(pole.x - house.x) || 1,
      foot = ground({ x: house.x, y: house.y, plant: false }),
      // on the front corner: the +x wall shows right of it, the +y wall left
      gable: Tie = {
        p: {
          x: foot.x + CORNER_AT.x + (face.x ? CORNER_AT.aside : -CORNER_AT.aside),
          y: foot.y + CORNER_AT.y - CORNER_AT.up,
        },
        at: {
          x: house.x + face.x * WALL.out + face.y * aside * WALL.along,
          y: house.y + face.y * WALL.out + face.x * aside * WALL.along,
        },
      },
      tips = ties(pole, pole, false, ground, axisOf, armOf),
      // the insulator on the house's side of the line, the nearer of two alike
      towards = (t: Tie) =>
        (t.at.x - pole.x) * (house.x - pole.x) + (t.at.y - pole.y) * (house.y - pole.y),
      from = tips.reduce((a, b) => {
        const d = towards(b) - towards(a);
        if (Math.abs(d) > 0.02) return d > 0 ? b : a;
        return Math.hypot(b.p.x - gable.p.x, b.p.y - gable.p.y) <
          Math.hypot(a.p.x - gable.p.x, a.p.y - gable.p.y)
          ? b
          : a;
      });
    out.push({
      wire: { from: from.p, to: gable.p, at: [from.at, gable.at], kind: 'drop', side: 0 },
      pole,
    });
  }
  return out;
}

/** The control point of the curve a wire hangs in: its middle is `SAG` of its length down. */
export function sagControl(w: Wire): Point {
  const dx = w.to.x - w.from.x,
    dy = w.to.y - w.from.y,
    length = Math.hypot(dx, dy);
  // a lead down to a Battery hangs tauter; the earth wire tauter still, so that it stays clear of
  // the phases under it
  const sag =
    w.sag !== undefined
      ? w.sag
      : w.kind === 'earth'
        ? SAG / 4
        : w.kind === 'down' || w.kind === 'tap' || w.kind === 'drop'
          ? SAG / 2
          : w.kind === 'lead'
            ? SAG * 2
            : SAG;
  // a lead that falls almost straight would hang like a plumb line: it bellies to its own side
  const aside =
    (w.kind === 'down' || w.kind === 'tap') && Math.abs(dx) < Math.abs(dy) * 0.35
      ? (w.side || 1) * BELLY * length
      : 0;
  return {
    x: (w.from.x + w.to.x) / 2 + 2 * aside,
    y: (w.from.y + w.to.y) / 2 + 2 * sag * length,
  };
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
  tap: WEIGHT.tap,
  earth: WEIGHT.earth,
  drop: WEIGHT.dropper,
  lead: WEIGHT.pole,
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
    // from far off the wires must still join the pylons
    ...((w.kind === 'high' || w.kind === 'down') && {
      minSolid: 0.9,
      minPx: 1.5,
    }),
    ...(w.kind === 'tap' && { minSolid: 0.7, minPx: 1.1 }),
    // the earth wire carries nothing: paler than the phases
    ...(w.kind === 'earth' && { fade: EARTH_FADE, minSolid: EARTH_FADE, minPx: 1 }),
    // from far off one side of a pylon's line stands for both
    fine: w.kind === 'earth' || (w.kind === 'high' && w.side < 0),
  };
}

/**
 * The spans to draw: of two poles that are wired to each other and both to one Battery, only the
 * nearer one's lead is strung, so that the pairs do not run over each other.
 */
export function withoutSecondFeeds<T extends { a: PowerNode; b: PowerNode }>(edges: T[]): T[] {
  const lead = (e: T) =>
      e.a.battery && !isEnd(e.b) && !e.b.pylon
        ? { battery: e.a, pole: e.b }
        : e.b.battery && !isEnd(e.a) && !e.a.pylon
          ? { battery: e.b, pole: e.a }
          : null,
    far = (battery: PowerNode, pole: PowerNode) =>
      Math.hypot(centre(battery).x - pole.x, centre(battery).y - pole.y),
    joined = (p: PowerNode, q: PowerNode) =>
      edges.some((e) => (e.a === p && e.b === q) || (e.a === q && e.b === p)),
    kept: { battery: PowerNode; pole: PowerNode }[] = [],
    drop = new Set<T>();
  const feeds = edges
    .map((e) => ({ e, f: lead(e) }))
    .filter((x) => x.f)
    .sort((p, q) => far(p.f!.battery, p.f!.pole) - far(q.f!.battery, q.f!.pole));
  for (const { e, f } of feeds)
    if (kept.some((k) => k.battery === f!.battery && joined(k.pole, f!.pole))) drop.add(e);
    else kept.push(f!);
  return edges.filter((e) => !drop.has(e));
}

type PoleWire = { mesh: StrokeMesh; strokes: Stroke[]; box: number[]; over: string };

export class PowerLines {
  private drawn: Container[] = [];
  private night = 0;
  /** every wire's mesh and its colour by day */
  private readonly wires = new Map<StrokeMesh, number>();
  /** the gantries standing by the plants */
  private readonly steel = new Set<Container>();
  private scale = 2;

  constructor(
    private readonly layer: Container,
    private readonly ground: Ground,
    private readonly atlas?: Pick<AtlasRegistry, 'has' | 'get'>,
  ) {}
  /** the take-offs and Battery insulators of this build, by where they stand */
  private takeoffs = new Set<string>();
  /** the tiles of this build's gantries that stand off their walls, where only free ground will do */
  private readonly offWall = new Set<string>();

  /** Does a gantry stand off its wall on tile (x, y)? Building there calls for a `rebuild`. */
  gantryOn(x: number, y: number): boolean {
    return this.offWall.has(`${x},${y}`);
  }

  /** The wires take a faint moonlight, as the overhead line's do. */
  setNight(night: number) {
    if (Math.abs(night - this.night) < 0.04) return;
    this.night = night;
    for (const [mesh, day] of this.wires) this.moonWire(mesh, day);
    for (const rim of this.rims) this.lightRim(rim);
    for (const cast of this.casts) cast.alpha = SHADOW_DEEPEN.alpha * (1 - night);
    for (const s of this.steel) setOwnTint(s, steelNight(night), steelShare(night));
  }

  /**
   * The network's wires take the night to one cool tone, lighter than the railway's: pylon, feed
   * and pole wires alike, or the town's supply is lost against the grass.
   */
  private moonWire(mesh: StrokeMesh, day: number) {
    setOwnTint(mesh, moonlit(day, this.night, NETWORK_MOON), 1 - this.night);
  }

  /** the cool upper-left edge of each wooden pole, which shows only at night */
  private readonly rims = new Set<StrokeMesh>();

  private lightRim(rim: StrokeMesh) {
    rim.visible = this.night >= 0.3;
    rim.alpha = RIM_ALPHA * this.night;
  }

  /** The moon on a wooden pole: down the left of its post and along the top of its arm. */
  private rim(n: PowerNode, tips: readonly Point[], foot: Point, top: Point) {
    // a tall pole stands on two legs, apart at the foot
    const off = this.isTall(n.x, n.y) ? (POWER_POLE_TALL.legs / 2) * M + 0.4 : RIM_OFF;
    const strokes: Stroke[] = [
        {
          pts: [
            { x: foot.x - off, y: foot.y - 1 },
            { x: top.x - RIM_OFF, y: top.y },
          ],
          width: 0.9,
          fine: true,
        },
        { pts: tips.map((p) => ({ x: p.x, y: p.y - 0.8 })), width: 0.7, fine: true },
      ],
      z = depthKey(n.x, n.y, POLE_LAYER) + 0.5,
      mesh = this.keep(`r${z},${signature(strokes)}`, () => {
        const m = this.layer.addChild(new StrokeMesh(strokes, this.scale));
        m.label = 'emissive';
        m.tint = WOOD_RIM;
        m.zIndex = z;
        return m;
      }) as StrokeMesh;
    mesh.refit(this.scale);
    this.rims.add(mesh);
    this.lightRim(mesh);
  }

  /** Lay a wooden pole's shadow once more where it crosses the rails. */
  private deepen(foot: Point) {
    const layer = this.shade,
      strokes = layer ? trackShadow(foot, this.bed) : [];
    if (!layer || !strokes.length) return;
    const mesh = this.keep(`s${signature(strokes)}`, () => {
      const m = layer.addChild(new StrokeMesh(strokes, this.scale));
      m.tint = SHADOW_DEEPEN.colour;
      return m;
    }) as StrokeMesh;
    mesh.refit(this.scale);
    mesh.alpha = SHADOW_DEEPEN.alpha * (1 - this.night);
    this.casts.add(mesh);
  }

  /** The screen scale moved: every wire keeps at least a pixel. */
  zoom(scale: number) {
    if (scale === this.scale) return this.rescaler.tick(this.view);
    this.scale = scale;
    this.rescaler.all(this.drawn, scale, this.view);
  }

  /** the screen rectangle in world px, when known */
  view: View = () => null;
  /** the layer over the track and under all that stands, where one is given */
  shade: Container | null = null;
  private readonly casts = new Set<StrokeMesh>();
  /** may a plant's gantry stand on a tile away from its wall? */
  free: (x: number, y: number) => boolean = () => true;
  /** is a tile position on a track's bed? */
  bed: (tx: number, ty: number) => boolean = () => false;
  private readonly rescaler = new Rescaler();

  /** The meshes of the pole line, which thin where they cross a vehicle (`veil`). */
  private poleLine: PoleWire[] = [];
  private readonly thinned = new WeakMap<StrokeMesh, PoleWire>();

  /** Thin the pole line's wires where they pass over one of the `bodies` on the screen. */
  veil(bodies: readonly ScreenBody[]) {
    for (const wire of this.poleLine) {
      const [x0, y0, x1, y1] = wire.box,
        z = wire.mesh.zIndex;
      // most wires have no vehicle near them: nothing is made for those
      let near: ScreenBody[] | null = null;
      for (const b of bodies)
        if (
          b.z < z &&
          Math.min(b.a.x, b.b.x) - BODY_HALF < x1 &&
          Math.max(b.a.x, b.b.x) + BODY_HALF > x0 &&
          Math.min(b.a.y, b.b.y) - BODY_UP - BODY_HALF < y1 &&
          Math.max(b.a.y, b.b.y) - BODY_UP + BODY_HALF > y0
        )
          (near ??= []).push(b);
      const over = near
        ? near.map((b) => [b.a.x, b.a.y, b.b.x, b.b.y].map(Math.round).join()).join(';')
        : '';
      if (over === wire.over) continue;
      wire.over = over;
      wire.mesh.set(near ? wire.strokes.flatMap((s) => veiled(s, near)) : wire.strokes);
    }
  }

  /** The pictures by what each was built from, so that a new build keeps those that stand. */
  private built = new Map<string, Container[]>();
  /** during a build, what the last one left */
  private left = new Map<string, Container[]>();

  /** The picture of the last build that was made from `key`, or a new one. */
  private keep(key: string, make: () => Container): Container {
    const view = this.left.get(key)?.pop() ?? make(),
      list = this.built.get(key);
    if (list) list.push(view);
    else this.built.set(key, [view]);
    this.drawn.push(view);
    return view;
  }

  private drop(view: Container) {
    if (view instanceof StrokeMesh) this.wires.delete(view);
    this.steel.delete(view);
    this.casts.delete(view as StrokeMesh);
    this.rims.delete(view as StrokeMesh);
    view.destroy();
  }

  private add(strokes: Stroke[], tint: number, z: number, thins = false) {
    let made = false;
    const mesh = this.keep(`w${tint},${z},${thins},${signature(strokes)}`, () => {
      const m = this.layer.addChild(new StrokeMesh(strokes, this.scale));
      m.zIndex = z;
      this.moonWire(m, tint);
      this.wires.set(m, tint);
      made = true;
      return m;
    }) as StrokeMesh;
    if (!made) mesh.refit(this.scale);
    if (!thins) return;
    // a kept wire keeps how it was last thinned
    const thinned = made ? undefined : this.thinned.get(mesh);
    if (thinned) {
      this.poleLine.push(thinned);
      return;
    }
    const pts = strokes.flatMap((s) => s.pts),
      xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y),
      box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const wire = { mesh, strokes, box, over: '' };
    this.thinned.set(mesh, wire);
    this.poleLine.push(wire);
  }

  /** Every wire between posts as the last build hung it. */
  readonly strung: Wire[] = [];
  private grid: PowerGrid | null = null;
  private stale = false;
  private houses: () => Iterable<{ x: number; y: number }> = () => [];

  /** The houses the live poles drop a wire to; `refresh` says when they have changed. */
  follow(houses: () => Iterable<{ x: number; y: number }>) {
    this.houses = houses;
    this.refresh();
  }

  refresh() {
    this.stale = true;
  }

  /** Where rails run; a pole whose line crosses them is a tall one. */
  onTrack: (x: number, y: number) => boolean = () => false;
  /**
   * The top of what stands high over the ground on tile (x, y), metres: a tube, or the roof of a
   * maglev on a raised guideway; 0 for neither.
   */
  private topOver(x: number, y: number): number {
    const roof = layerBeams.get(this.layer)?.roof(x, y) ?? 0,
      top = highest(
        layerTubes.get(this.layer)?.topAt(x, y),
        layerSpans.get(this.layer)?.topAt(x, y),
      ),
      tube =
        top === undefined
          ? 0
          : (top - this.level({ x, y, plant: false, pylon: true })) / UP_TILE_PX;
    return Math.max(roof, tube) * TILE_M;
  }
  /** How high over the sea the ground under a node is, world px. */
  private level(n: PowerNode): number {
    return tileToWorld(n.x, n.y).y - this.ground(n).y;
  }
  /** The height over the sea, world px, a wire over (x, y) keeps off what stands high there; null: nothing. */
  private keepOver(x: number, y: number): number | null {
    const roof = layerBeams.get(this.layer)?.roofAt(x, y),
      tube = highest(
        layerTubes.get(this.layer)?.topAt(x, y),
        layerSpans.get(this.layer)?.topAt(x, y),
      );
    if (roof === undefined && tube === undefined) return null;
    // and a little for what a wire falls between two steps along it
    return Math.max(roof ?? -Infinity, tube ?? -Infinity) + (WIRE_ROOM + 0.015) * UP_TILE_PX;
  }
  /**
   * The height over their own ground, metres, posts `a` and `b` must hold a wire at to pass over
   * what stands high between them, each on its own level: `slack` for all it sags, `taut` for one
   * drawn straight. 0 where nothing does.
   */
  private heldOver(a: PowerNode, b: PowerNode, axisOf: AxisOf): { slack: number; taut: number } {
    const [from, to] = [a, b].map((n, i) => stand(n, i ? a : b, axisOf)),
      half = (a.pylon || b.pylon ? PYLON_ARMS[0].half : POLE_ARM.half) / TILE_M,
      [la, lb] = [this.level(a), this.level(b)],
      p = tileToWorld(to.at.x - from.at.x, to.at.y - from.at.y),
      sag = SAG * Math.hypot(p.x, p.y),
      out = { slack: 0, taut: 0 };
    for (const side of [-1, 0, 1]) {
      const ends = [from, to].map((s) => ({
        x: s.at.x + s.side.x * half * side,
        y: s.at.y + s.side.y * half * side,
      }));
      for (const { u, x, y } of along(ends[0], ends[1])) {
        const top = this.keepOver(x, y);
        if (top === null) continue;
        const need = top - la - (lb - la) * u;
        out.taut = Math.max(out.taut, need / M);
        out.slack = Math.max(out.slack, (need + sag * 4 * u * (1 - u)) / M);
      }
    }
    return out;
  }
  /** The wires of a span, all drawn as much tauter as the lowest needs to clear what is under it. */
  private drawnTaut(wires: Wire[]): Wire[] {
    let sag = SAG;
    for (const w of wires) {
      const length = Math.hypot(w.to.x - w.from.x, w.to.y - w.from.y);
      for (const { u, x, y } of along(w.at[0], w.at[1])) {
        const top = u > 0 && u < 1 ? this.keepOver(x, y) : null;
        if (top === null) continue;
        const up = tileToWorld(x, y).y - (w.from.y + (w.to.y - w.from.y) * u);
        sag = Math.min(sag, Math.max(0, (up - top) / (4 * u * (1 - u) * length)));
      }
    }
    if (sag === SAG) return wires;
    return wires.map((w) => (w.kind === 'high' || w.kind === 'pole' ? { ...w, sag } : w));
  }
  /** How many times its own height each pylon is drawn that holds a line over such a thing. */
  private stretched = new Map<string, number>();
  private tall = new Set<string>();
  private lines = new Map<string, PoleLine>();
  private corners = new Set<string>();

  /** The picture the pole on (x, y) was strung for in the last build. */
  frame(x: number, y: number): string {
    const key = `${x},${y}`,
      kind = this.tall.has(key) ? 'tall' : this.corners.has(key) ? 'corner' : 'plain';
    return powerPoleFrame(this.lines.get(key) ?? 'x', kind);
  }

  /** The pole line's wires as they hang, world px: no mast stands its foot under one. */
  wireLines(): Point[][] {
    return this.poleLine.flatMap((w) => w.strokes.map((s) => [...s.pts]));
  }

  /** Where the tall poles stand, tiles: no mast of the railway stands beside one. */
  crossings(): Vec2[] {
    return [...this.tall].map((key) => {
      const [x, y] = key.split(',').map(Number);
      return { x: x + POLE_AT.x, y: y + POLE_AT.y };
    });
  }

  private heights = new Map<string, number>();
  private nudges = new Map<string, Point>();

  /** How many times its picture's height the tall pole or the pylon on (x, y) is drawn. */
  stretch(x: number, y: number) {
    const pylon = this.stretched.get(`${x},${y}`);
    if (pylon) return pylon;
    return (this.heights.get(`${x},${y}`) ?? TALL_ARM_M) / TALL_ARM_M;
  }

  /** How far the pole on (x, y) is drawn from its place, px: clear of a Battery beside it. */
  nudge(x: number, y: number): Point {
    return this.nudges.get(`${x},${y}`) ?? { x: 0, y: 0 };
  }

  /**
   * The arm a tall pole on (x, y) needs, metres, to stay over the wires of the rails on the tile
   * (rx, ry) of its line: a rail behind the pole is higher on the screen, and its wires with it.
   */
  private armOver(x: number, y: number, rx: number, ry: number): number {
    const px = x + POLE_AT.x,
      py = y + POLE_AT.y,
      column = px - py + (poleShift(x, y) + this.nudge(x, y).x) / 32,
      along = this.onTrack(rx - 1, ry) || this.onTrack(rx + 1, ry),
      // the screen height of that rail in the pole's column of the screen
      rail = along ? (column + 2 * ry) * 16 : (2 * rx - column) * 16,
      foot = (px + py) * 16 + this.nudge(x, y).y;
    return Math.min(
      HIGHEST_ARM_M,
      (foot - rail + Math.max(CARRIER_M, this.topOver(rx, ry)) * M + CLEAR_PX) / M,
    );
  }

  /** Whether the pole on tile (x, y) stood tall in the last build. */
  isTall(x: number, y: number) {
    return this.tall.has(`${x},${y}`);
  }

  /** String what `grid` joins. */
  rebuild(grid: PowerGrid) {
    this.grid = grid;
    this.stale = false;
    freeAt = this.free;
    this.left = this.built;
    this.built = new Map();
    this.drawn = [];
    this.poleLine = [];
    this.takeoffs.clear();
    this.strung.length = 0;
    this.offWall.clear();
    const edges = withoutSecondFeeds(grid.edges());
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
    this.lines.clear();
    this.corners.clear();
    const axisOf: AxisOf = (n) => {
      const others = reached.get(n) ?? [];
      if (n.pylon || isEnd(n)) return lineAxis(n, others);
      const key = `${n.x},${n.y}`;
      let line = this.lines.get(key);
      if (!line) {
        // the diagonals only where there are pictures of them
        const kind: PoleKind = this.tall.has(key) ? 'tall' : 'plain',
          drawn = POLE_LINES.filter((l) => this.atlas?.has(powerPoleFrame(l, kind)));
        line = poleArm(n, others.map(centre), drawn.length ? drawn : ['x', 'y']);
        this.lines.set(key, line);
        if (
          kind === 'plain' &&
          turnsAt(n, others.map(centre)) &&
          this.atlas?.has(powerPoleFrame(line, 'corner'))
        )
          this.corners.add(key);
      }
      return line;
    };
    axisOf.corner = (n) => (axisOf(n), this.corners.has(`${n.x},${n.y}`));
    axisOf.stretch = (n) => this.stretched.get(`${n.x},${n.y}`) ?? 1;
    this.stretched.clear();
    this.tall.clear();
    this.heights.clear();
    this.nudges.clear();
    // a pole right beside a Battery is drawn a little off it, clear of its gantry
    for (const e of edges)
      for (const [end, n] of [
        [e.a, e.b],
        [e.b, e.a],
      ]) {
        if (!end.battery || isEnd(n) || n.pylon) continue;
        const c = centre(end),
          dx = n.x - c.x,
          dy = n.y - c.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > 1.6) continue;
        const d = Math.hypot(dx, dy) || 1;
        this.nudges.set(
          `${n.x},${n.y}`,
          tileToWorld((dx / d) * OFF_BATTERY, (dy / d) * OFF_BATTERY),
        );
      }
    // the spans over the rails; the tall poles first, for which picture a pole has says how it stands
    const spans = edges.flatMap((e) => {
      const crossed = overRails(centre(e.a), centre(e.b), this.onTrack);
      return crossed ? [{ e, crossed }] : [];
    });
    for (const { e } of spans)
      if (!e.a.pylon && !e.b.pylon)
        for (const n of [e.a, e.b]) if (!isEnd(n)) this.tall.add(`${n.x},${n.y}`);
    const overTrack = new Set(spans.map(({ e }) => e));
    for (const { e, crossed } of spans) {
      const held = this.heldOver(e.a, e.b, axisOf);
      if (e.a.pylon || e.b.pylon) {
        const k = Math.min(PYLON_STRETCH, held.slack / PYLON_ARMS[0].h);
        for (const n of k > 1 ? [e.a, e.b] : [])
          if (n.pylon) {
            const key = `${n.x},${n.y}`;
            this.stretched.set(key, Math.max(k, this.stretched.get(key) ?? 1));
          }
        continue;
      }
      for (const n of [e.a, e.b]) {
        if (isEnd(n)) continue;
        const key = `${n.x},${n.y}`;
        for (const rail of crossed)
          this.heights.set(
            key,
            Math.max(
              this.heights.get(key) ?? TALL_ARM_M,
              Math.max(held.taut, Math.min(HIGHEST_ARM_M, held.slack)),
              this.armOver(n.x, n.y, rail.x, rail.y),
            ),
          );
      }
    }
    const armOf: ArmOf = (n) =>
      this.isTall(n.x, n.y) ? (this.heights.get(`${n.x},${n.y}`) ?? TALL_ARM_M) : POLE_ARM.h;
    // what sorts at one depth in one colour is one picture: the spans that meet at a post mostly do
    const hung = new Map<string, { strokes: Stroke[]; tint: number; z: number; thins: boolean }>(),
      hang = (strokes: Stroke[], tint: number, z: number, thins: boolean) => {
        const key = `${z},${tint},${thins}`,
          one = hung.get(key);
        if (one) one.strokes.push(...strokes);
        else hung.set(key, { strokes, tint, z, thins });
      };
    const poles = new Set<PowerNode>();
    for (const e of edges)
      if (e.live) for (const n of [e.a, e.b]) if (!isEnd(n) && !n.pylon) poles.add(n);
    const drops = houseDrops(
      this.houses(),
      [...poles],
      this.ground,
      axisOf,
      armOf,
      (n) => reached.get(n) ?? [],
    );
    for (const { wire } of drops) {
      const [pole, gable] = wire.at,
        // over whichever of the two stands nearer the camera
        over =
          Math.max(depthKey(pole.x, pole.y, END_LAYER), depthKey(gable.x, gable.y, END_LAYER)) +
          0.5;
      this.bracket(wire, over + 0.001);
      hang([stretch(wire, 0, 1)], POLE_LIVE, over, true);
    }
    /** the insulator caps drawn over the wires' ends on the poles */
    const caps = new Map<string, { at: Point; z: number }>();
    for (const e of edges) {
      const post = e.a.battery || (e.a.plant && !e.b.battery) ? e.b : e.a,
        slack = spanWires(
          e.a,
          e.b,
          this.ground,
          axisOf,
          armOf,
          reached.get(post),
          (n) => reached.get(n) ?? [],
        ),
        wires = overTrack.has(e) ? this.drawnTaut(slack) : slack,
        tint = !e.live ? WIRE_DEAD : e.a.pylon || e.b.pylon ? WIRE_LIVE : POLE_LIVE,
        // a span hung on one side only, as where a line branches off, is all of that line
        lone = !wires.some((w) => w.kind === 'high' && w.side > 0),
        length = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y),
        pieces = Math.max(1, Math.ceil(length / PIECE));
      this.strung.push(...wires);
      for (const w of wires)
        if (w.kind === 'pole')
          for (const [i, node] of [e.a, e.b].entries())
            if (!isEnd(node) && !node.pylon) {
              const at = i ? w.to : w.from,
                z = depthKey(w.at[i].x, w.at[i].y, END_LAYER) + 0.6;
              caps.set(`${at.x.toFixed(1)},${at.y.toFixed(1)}`, { at, z });
            }
      const ends = [this.end(e.a, e.b, axisOf), this.end(e.b, e.a, axisOf)];
      const tied = wires.filter((w) => w.kind === 'lead').map((w) => (e.a.battery ? w.from : w.to));
      if (tied.length) this.batteryInsulators(tied, e.a.battery ? ends[0].z : ends[1].z);
      // the wires off a pylon's low arm hang before the whole tower, or behind it with the arm
      const tapped = wires.some((w) => w.kind === 'tap'),
        tower = tapped ? (e.a.pylon ? ends[0].z : ends[1].z) : 0,
        away = tapped
          ? towards(...((e.a.pylon ? [e.a, e.b] : [e.b, e.a]) as [PowerNode, PowerNode]))
          : 0,
        under = tapped && pylonTapBehind(away),
        /** is this wire on the pylon's far side of the line it hangs in? */
        farSide = (w: Wire) =>
          w.kind === 'high' &&
          [e.a, e.b].some((n, i) => !!n.pylon && w.at[i].x + w.at[i].y < n.x + n.y - 1e-6);
      for (let k = 0; k < pieces; k++) {
        // only a piece made fast at a post has sides to sort about it; between, one picture does
        const groups =
          k === 0 || k === pieces - 1
            ? [wires.filter((w) => w.side < 0), wires.filter((w) => w.side >= 0)]
            : [wires];
        for (const list of groups) {
          if (!list.length) continue;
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
            z = end.above || near ? Math.max(z, end.z + 0.5) : Math.min(z, end.z - 0.5);
          }
          if (tapped && !under) z = Math.max(z, tower + 0.6);
          // the piece at the far end still passes over what it is made fast to there
          else if (under && (pieces === 1 || k !== (e.a.pylon ? pieces - 1 : 0)))
            z = Math.min(z, tower - 0.6);
          // what passes behind a pylon is a little lighter than what passes before it
          const rear = (
            [
              [0, ends[0], e.a],
              [pieces - 1, ends[1], e.b],
            ] as const
          ).some(([at, end, node]) => k === at && !!node.pylon && z < end.z);
          hang(
            list.map((w) => ({
              ...stretch(w, k / pieces, (k + 1) / pieces),
              ...(rear && { fade: REAR_FADE }),
              ...(farSide(w) && { width: WIDTHS[w.kind] * FAR_WIDTH, fade: FAR_FADE }),
              ...(lone && { fine: false }),
            })),
            tint,
            z,
            !(e.a.pylon || e.b.pylon),
          );
        }
      }
    }
    for (const { strokes, tint, z, thins } of hung.values()) this.add(strokes, tint, z, thins);
    for (const { at, z } of caps.values())
      this.keep(`c${at.x},${at.y},${z}`, () => {
        const g = this.layer.addChild(new Graphics({ cullable: true }));
        g.ellipse(at.x, at.y, 0.9, 0.7).fill(CAP);
        g.zIndex = z;
        return g;
      });
    for (const n of reached.keys()) {
      if (n.pylon) continue;
      const at = { x: n.x + POLE_AT.x, y: n.y + POLE_AT.y };
      this.deepen(over(n, this.ground, at, 0).p);
      this.rim(
        n,
        ties(n, n, false, this.ground, axisOf, armOf).map((t) => t.p),
        over(n, this.ground, at, 0).p,
        over(n, this.ground, at, armOf(n)).p,
      );
    }
    for (const list of this.left.values()) for (const view of list) this.drop(view);
    this.left = new Map();
  }

  /** What a house's drop is tied to: a bracket out of the wall, or a bare insulator. */
  private bracket(drop: Wire, z: number) {
    // it reaches out towards the pole, mirrored for the wall that looks to the left
    const mirrored = drop.from.x < drop.to.x;
    this.keep(`b${drop.to.x},${drop.to.y},${z},${mirrored}`, () => {
      let view: Container;
      if (this.atlas?.has(SERVICE_BRACKET_FRAME)) {
        const f = this.atlas.get(SERVICE_BRACKET_FRAME),
          s = new Sprite({ texture: f.texture, cullable: true });
        s.anchor.set(f.anchorX, f.anchorY);
        if (mirrored) s.scale.x = -1;
        s.position.copyFrom(drop.to);
        view = s;
      } else {
        view = new Graphics({ cullable: true }).circle(drop.to.x, drop.to.y, 1.1).fill(INSULATOR);
      }
      view.zIndex = z;
      return this.layer.addChild(view);
    });
  }

  /**
   * The insulators two leads leave a Battery from: their one picture, under the Battery's night
   * and season as its post is, or a drawn pin each.
   */
  private batteryInsulators(tied: readonly Point[], house: number) {
    if (!this.atlas?.has(LV_INSULATORS_FRAME)) {
      for (const at of tied) this.insulator(at, house);
      return;
    }
    // midway between the two ties and as far under them as the picture's bracket is
    const at = {
        x: (tied[0].x + tied[1].x) / 2,
        y: (tied[0].y + tied[1].y) / 2 + LV_INSULATORS.up * M,
      },
      key = `lv:${at.x},${at.y}`;
    if (this.takeoffs.has(key)) return;
    this.takeoffs.add(key);
    const f = this.atlas.get(LV_INSULATORS_FRAME);
    this.keep(`${key},${house}`, () => {
      const s = this.layer.addChild(new Sprite({ texture: f.texture, cullable: true }));
      s.anchor.set(f.anchorX, f.anchorY);
      s.position.copyFrom(at);
      // over the Battery's picture, under the wires that start on it
      s.zIndex = house + 0.4;
      return s;
    });
  }

  /** An insulator on its pin where a lead leaves a Battery, over the Battery's picture. */
  private insulator(at: Point, ...depths: number[]) {
    const z = Math.max(...depths) + 0.6;
    this.keep(`i${at.x},${at.y},${z}`, () => {
      const g = this.layer.addChild(new Graphics({ cullable: true }));
      // on a pin out of what it stands on
      g.rect(at.x - 0.35, at.y, 0.7, 1.6).fill(0x4a4f57);
      drawInsulator(g, at.x, at.y);
      g.zIndex = z;
      return g;
    });
  }

  /** The depth of what a span ends on; a plant's take-off is stood up here. */
  private end(n: PowerNode, other: PowerNode, axisOf: AxisOf) {
    const c = centre(n),
      // the depth of a building's picture, which sorts with the front of its footprint
      house = depthKey(n.x + (n.w ?? 1) - 1, n.y + (n.h ?? 1) - 1, END_LAYER);
    // over the Battery's picture
    if (n.battery) return { above: true, middle: c, z: house };
    const s = stand(n, other, axisOf);
    if (n.pylon && other.battery) this.tapArm(n, towards(n, other));
    if (!n.plant)
      return {
        above: false,
        middle: s.at,
        z: depthKey(s.at.x, s.at.y, n.pylon ? PYLON_LAYER : POLE_LAYER),
      };
    // the take-off: before the plant where it faces the camera, behind it where it does not
    const own = depthKey(s.at.x, s.at.y, END_LAYER),
      front = s.at.x + s.at.y > c.x + c.y || s.at.y > n.y + (n.h ?? 1) - 1,
      z = front ? Math.max(house + 0.5, own) : Math.min(house - 0.5, own);
    const g = gantry(n, other, axisOf),
      key = `${g.at.x},${g.at.y},${g.line}`;
    if (!besideWall(g.at, takeoffAt(n, centre(other))))
      for (const t of gantryTiles(g.at)) this.offWall.add(`${t.x},${t.y}`);
    if (!this.takeoffs.has(key)) {
      this.takeoffs.add(key);
      this.takeoff(n, g, z);
    }
    // in front of the plant its leads hang over the plant's picture too
    return { above: front, middle: s.at, z };
  }

  /** The low arm a pylon carries for its wires to a Battery, over the tower or behind it. */
  private tapArm(n: PowerNode, away: number) {
    const frame = pylonTapFrame(away),
      key = `tap:${n.x},${n.y},${frame}`;
    if (this.takeoffs.has(key) || !this.atlas?.has(frame)) return;
    this.takeoffs.add(key);
    const f = this.atlas.get(frame),
      at = this.ground(n),
      z = depthKey(n.x, n.y, PYLON_LAYER) + (pylonTapBehind(away) ? -0.05 : 0.05),
      k = this.stretched.get(`${n.x},${n.y}`) ?? 1,
      s = this.keep(`${key},${at.x},${at.y},${k}`, () => {
        const made = this.layer.addChild(new Sprite({ texture: f.texture, cullable: true }));
        made.anchor.set(f.anchorX, f.anchorY);
        made.scale.y = k;
        made.position.copyFrom(at);
        made.zIndex = z;
        return made;
      });
    this.steel.add(s);
    setOwnTint(s, steelNight(this.night), steelShare(this.night));
  }

  private takeoff(n: PowerNode, t: Gantry, z: number) {
    const frame = takeoffFrame(t.line);
    if (!this.atlas?.has(frame)) return;
    const f = this.atlas.get(frame),
      at = over(n, this.ground, t.at, 0).p,
      s = this.keep(`t${frame},${at.x},${at.y},${z}`, () => {
        const made = this.layer.addChild(new Sprite({ texture: f.texture, cullable: true }));
        made.anchor.set(f.anchorX, f.anchorY);
        made.scale.y = TAKEOFF_TALL;
        made.position.copyFrom(at);
        made.zIndex = z;
        return made;
      });
    this.steel.add(s);
    setOwnTint(s, steelNight(this.night), steelShare(this.night));
    this.wallLeads(n, t, z);
  }

  /** A plant's picture as it stands: its frame, its anchor in world px and its scale. */
  plantPicture: (n: PowerNode) => { frame: string; x: number; y: number; k: number } | null = () =>
    null;

  /**
   * The three short leads from the plant's wall to the gantry, out of the steel bracket on the
   * wall behind it, where the gantry stands before a wall that shows.
   */
  private wallLeads(n: PowerNode, t: Gantry, z: number) {
    const front = t.axis === 'x' ? t.at.x > n.x + (n.w ?? 1) - 1 : t.at.y > n.y + (n.h ?? 1) - 1,
      picture = front ? this.plantPicture(n) : null,
      wall = picture && plantWalls(picture.frame)?.[t.axis];
    if (!picture || !wall) return;
    const gantry = over(n, this.ground, t.at, TAKEOFF.at * TAKEOFF_TALL).p,
      // of the places on the wall, the one nearest the gantry
      spots = wall.at.map((q) => ({
        x: picture.x + q.x * picture.k,
        y: picture.y + q.y * picture.k,
      })),
      far = (q: Point) => Math.hypot(q.x - gantry.x, q.y - gantry.y),
      at = spots.reduce((a, b) => (far(b) < far(a) ? b : a)),
      frame = plantBracketFrame(t.axis, wall.size);
    if (!this.atlas?.has(frame)) return;
    const f = this.atlas.get(frame);
    this.keep(`p${frame},${at.x},${at.y},${z}`, () => {
      // it takes the night as the building does: the layer's own
      const made = this.layer.addChild(new Sprite({ texture: f.texture, cullable: true }));
      made.anchor.set(f.anchorX, f.anchorY);
      made.position.set(at.x, at.y);
      made.zIndex = z + 0.005;
      return made;
    });
    const from = plantBracketTies(t.axis, wall.size).map((tie) => {
        const off = tileToWorld(tie.x / TILE_M, tie.y / TILE_M);
        return { x: at.x + off.x, y: at.y + off.y - tie.z * M };
      }),
      ends = takeoffTies(t.line).map((tie) => gantryPoint(n, this.ground, t.at, tie)),
      leadsIn = (order: readonly number[]) =>
        from.map((p, i): Wire => ({
          from: p,
          to: ends[order[i]].p,
          at: [t.at, ends[order[i]].at],
          kind: 'drop',
          side: 0,
        })),
      // each insulator of the wall to the one of the beam that lets no two leads cross
      crossings = (list: Wire[]) =>
        list.reduce(
          (sum, w, i) => sum + list.slice(i + 1).filter((o) => wiresCross(w, o)).length,
          0,
        ),
      hung = ORDERS.map(leadsIn).reduce((a, b) => (crossings(b) < crossings(a) ? b : a));
    this.add(
      hung.map((w) => ({ ...stretch(w, 0, 1), width: WEIGHT.down })),
      WIRE_LIVE,
      z + 0.01,
    );
  }

  /** The wires hang still: they are strung again only when the houses changed. Says whether they were. */
  update(_dt: number): boolean {
    if (!this.stale || !this.grid) return false;
    this.rebuild(this.grid);
    return true;
  }

  /** The pictures strung now; for tests. */
  get pictures(): readonly Container[] {
    return this.drawn;
  }
}
