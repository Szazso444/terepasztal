/**
 * Rigid-body placement of vehicles on a track polyline (spec §3). Bogies sit at fixed arc-length
 * offsets behind the vehicle's front; each rigid segment is posed from its outer bogies, then
 * shifted sideways so that the body centres on the TRACK rather than on its own bogies. Bodies
 * never change length. Pure geometry: no simulation state, usable by the tolerance table and by
 * the trains alike.
 */
import type { Vec2 } from '../engine/iso';
import { gearSegments, type Gear } from './gear';
import { hypot2 } from './hypot';

export type VehicleSize = 'tiny' | 'small' | 'medium' | 'large';
export type BodyPlan = 'rigid' | 'tender' | 'garratt' | 'meyer';
/** Body length of each size class, tiles: the length of a vehicle without one of its own. */
export const SIZE_LEN: Record<VehicleSize, number> = { tiny: 0.5, small: 1, medium: 2, large: 3 };
/** The lengths a vehicle's own `length` may take, tiles over the buffers (content validates it). */
export const OWN_LENGTH = { min: 0.3, max: 3.5 } as const;
/** distance between two coupled bodies along the track */
export const COUPLER_GAP = 0.2;
/**
 * Rolling stock sprites are drawn this much wider than their length scale, so gauge and body width
 * read at game zoom. The asset pipeline scales rendered models across by the same factor.
 */
export const DRAWN_WIDTH = 1.3;
/** tolerances in tiles: fore-and-aft slide, sideways float budget, residual gap to rail */
export const TOL = { foreAft: 0.3, sideways: 0.4, gap: 0.25 };
export const DEFAULT_PIVOT = 0.7;
/** a three-tile body keeps its bogies nearer the middle: less overhang swing on a curve */
export const LARGE_PIVOT = 0.58;
export const DEFAULT_LATERAL_PLAY = 0.35;
/**
 * A truck with a longer half wheelbase than this (tiles) stands on the rail as a chord, not as a
 * tangent: an engine unit under a boiler, four coupled axles and a pilot truck in one frame.
 */
export const LONG_TRUCK = 0.2;
/**
 * How much more an engine's coupled drivers count than its other wheel groups (leading and trailing
 * trucks, a fixed carrying axle) in the line its body is fitted along, and in the fit that holds it
 * to its tender: 1 is every group alike; more, and the body follows its drivers through a curve
 * more closely while its trucks and its tender still pull on it.
 */
export const DRIVER_WEIGHT: number = 1;
/**
 * How hard the drawbar holds an engine and its tender together against their wheels holding to the
 * rail: the coupling points' parting weighs this many times as much as a wheel group's distance
 * from the rail. On the tightest curve a Black Five's gap stays within 0.01 tile of the straight's
 * (posed apart it opened from 0.09 to 0.40), its wheels at most 0.094 tile beside the rail.
 */
export const DRAWBAR_STIFFNESS = 3;
/**
 * Beyond about this far beside the rail (tiles) a coupled pair's wheels resist the drawbar ever
 * harder, and the gap opens a little instead (an engine with a long overhang over a short tender).
 */
export const WHEEL_PLAY = 0.1;

/** `rear`: the rear half of a hinged body (its front half is `body`) */
export type PartKind =
  'body' | 'engine' | 'tender' | 'cradle' | 'frame' | 'nose' | 'centre' | 'rear';
/** two-axle bogie, three-axle bogie, or the wheeled engine unit of a Meyer frame */
export type BogieKind = 'bogie' | 'bogie3' | 'bogie4' | 'engine_unit';
/** axles under each kind of bogie */
export const BOGIE_AXLES: Record<BogieKind, number> = {
  bogie: 2,
  bogie3: 3,
  bogie4: 4,
  engine_unit: 3,
};

export interface SegmentSpec {
  part: PartKind;
  /** body length and pivot spacing, tiles */
  L: number;
  W: number;
  /** bogies (2, or 3 for the Bo-Bo-Bo body) */
  nb: number;
  bogie: BogieKind;
  /** arc offset of the segment's front from the vehicle's front */
  front: number;
  /** drawn back to front (the rear engine unit of a Garratt) */
  mirror?: boolean;
  /** each pivot's distance behind the segment's front, front to rear (default: W centred) */
  at?: number[];
  /** wheel group of each pivot (default: `bogie` for all) */
  kinds?: BogieKind[];
  /** pivots that carry the body but draw no truck (a cab hung between two snouts) */
  hidden?: boolean[];
  /** which of the part's trucks (its index in the gear table) each pivot is; -1: none, a fixed axle */
  truck?: number[];
  /** half the wheelbase of each pivot's truck, tiles (0: unknown or a single axle) */
  half?: number[];
  /**
   * Axles fixed in the frame (coupled drivers, a rigid tender's axles, small stock's baked axles):
   * distance behind the segment's front, front to rear. The frame stands on the rail at the first
   * and the last of them; the pivots then swivel and slide under it.
   */
  rigid?: number[];
  /** the coupled drivers among the fixed axles (default: all of them), as `rigid` */
  drivers?: number[];
  /** pivots that carry the frame with its fixed axles (a Mallet's front engine): its supports
   *  are then the fixed axles' middle and these */
  carry?: number[];
  /** a half of a hinged body: this end of it (as the vehicle runs) rests on the part next to it */
  hinge?: 'front' | 'rear';
  /**
   * The body rides pinned on its wheel groups (a model that brings its own trucks): its axis is the
   * line that fits the rail points of its fixed axles and trucks best, its outermost groups stand as
   * far apart through the air as they are on the body, and it is not shifted sideways towards the
   * arc. On two trucks they never leave their sockets; with more groups (a steam engine's drivers,
   * leading and trailing trucks) each is a little off, none far.
   */
  pinned?: boolean;
}
export interface VehicleSpec {
  L: number;
  size: VehicleSize;
  plan: BodyPlan;
  segments: SegmentSpec[];
  /** bogies are drawn as separate sprites (medium and large) */
  drawBogies: boolean;
  maxLateralPlay: number;
}

/** The same vehicle standing the other way round in its consist (the tail car of a push-pull set). */
export function turnedSpec(spec: VehicleSpec): VehicleSpec {
  return {
    ...spec,
    segments: spec.segments
      .map((s) => ({ ...s, mirror: !s.mirror, front: spec.L - s.front - s.L }))
      .reverse(),
  };
}

/** What a vehicle definition may say about its body. */
export interface BodyFields {
  size?: VehicleSize;
  /**
   * The body's own length over the buffers, tiles (a locomotive built from its model); without
   * it the body is as long as its size class (`SIZE_LEN`). The size keeps its other jobs: plan
   * rules, default pivots and bogies, drawn bogies.
   */
  length?: number;
  plan?: BodyPlan;
  pivotRatio?: number;
  bogies?: number;
  /** axles per bogie: 2 (default), 3 or 4 */
  bogieAxles?: number;
  maxLateralPlay?: number;
  type?: string;
  /** The engine's own running gear as its model draws it (src/data/gear.json) and its own length in
   *  tiles: together they replace the size's length and the plan's segments. */
  gear?: Gear;
  lengthTiles?: number;
  /** The sprite is a rendered model: the generic trucks are not drawn under it. */
  spriteGear?: boolean;
  /** Trucks rendered as sprites of their own, by part: their indices in the gear table. Each is drawn
   *  at its own place on the rail; the others (and all of them without this) are part of the body. */
  truckSprites?: Record<string, number[]>;
}

export function vehicleSpec(def: BodyFields): VehicleSpec {
  const size = def.size ?? 'small';
  if (def.gear && def.lengthTiles) {
    const segments = gearSegments(def.gear, def.lengthTiles);
    if (def.spriteGear)
      for (const g of segments) {
        g.pinned = true;
        if (g.at) {
          const own = def.truckSprites?.[g.part];
          g.hidden = g.at.map(
            (_, k) => (g.hidden?.[k] ?? false) || !own?.includes(g.truck?.[k] ?? -1),
          );
        }
      }
    const parts = new Set(segments.map((s) => s.part));
    return {
      L: def.lengthTiles,
      size,
      plan: parts.has('tender') ? 'tender' : parts.has('cradle') ? 'garratt' : 'rigid',
      segments,
      drawBogies: segments.some((s) => s.nb > 0 && !(s.hidden ?? []).every(Boolean)),
      maxLateralPlay: def.maxLateralPlay ?? DEFAULT_LATERAL_PLAY,
    };
  }
  const L = def.length ?? SIZE_LEN[size];
  // the engine units of a tender engine and a Garratt were sized for their class's length; a
  // body of its own length keeps their share of it (exactly 1 without one)
  const scale = L / SIZE_LEN[size];
  let plan: BodyPlan = def.plan ?? 'rigid';
  if (size === 'small' || size === 'tiny') plan = 'rigid';
  if (size === 'medium' && plan !== 'tender') plan = 'rigid';
  if (size === 'large' && plan === 'tender') plan = 'rigid';
  const pr = def.pivotRatio ?? (size === 'large' ? LARGE_PIVOT : DEFAULT_PIVOT);
  const bogie: BogieKind =
    def.bogieAxles === 4 ? 'bogie4' : def.bogieAxles === 3 ? 'bogie3' : 'bogie';
  const segs: SegmentSpec[] = [];
  const nbRigid = def.bogies ?? (size === 'large' ? 3 : 2);
  switch (plan) {
    case 'rigid':
      segs.push({ part: 'body', L, W: pr * L, nb: nbRigid, bogie, front: 0 });
      break;
    case 'tender': {
      const le = 1.25 * scale;
      const lt = L - le;
      segs.push({ part: 'engine', L: le, W: pr * le, nb: 2, bogie, front: 0 });
      segs.push({ part: 'tender', L: lt, W: 0.66 * lt, nb: 2, bogie: 'bogie', front: le });
      break;
    }
    case 'garratt': {
      const le = 0.8 * scale;
      const lc = L - 2 * le;
      segs.push({ part: 'engine', L: le, W: pr * le, nb: 2, bogie, front: 0 });
      segs.push({
        part: 'cradle',
        L: lc,
        W: Math.max(pr, 0.94) * lc,
        nb: 2,
        bogie: 'bogie',
        front: le,
      });
      segs.push({
        part: 'engine',
        L: le,
        W: pr * le,
        nb: 2,
        bogie,
        front: le + lc,
        mirror: true,
      });
      break;
    }
    case 'meyer': {
      const ratio = Math.max(0.5, Math.min(0.75, def.pivotRatio ?? 0.6));
      segs.push({ part: 'frame', L, W: ratio * L, nb: 2, bogie: 'engine_unit', front: 0 });
      break;
    }
  }
  return {
    L,
    size,
    plan,
    segments: segs,
    // bodies up to a tile long are drawn with their own wheels
    drawBogies: size !== 'small' && size !== 'tiny',
    maxLateralPlay: def.maxLateralPlay ?? DEFAULT_LATERAL_PLAY,
  };
}

// ------------------------------------------------------------------ polyline sampling

/** the two points `tangentInto` reads, kept rather than made afresh */
const TA: Vec2 = { x: 0, y: 0 };
const TB: Vec2 = { x: 0, y: 0 };

/** A sampled track path with arc-length lookup. */
export class Polyline {
  readonly cum: number[];
  /** the points' coordinates as flat arrays, for `nearest` (longer than the points after `reset`) */
  private xs: Float64Array;
  private ys: Float64Array;
  pts: readonly Vec2[];
  /**
   * `lens[i]`, when given, is `Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)`
   * already worked out (a train keeps them for its trail), so the arc lengths are the same sums.
   */
  constructor(pts: Vec2[], lens?: ArrayLike<number>) {
    this.pts = pts;
    this.cum = [];
    this.xs = new Float64Array(pts.length);
    this.ys = new Float64Array(pts.length);
    this.reset(pts, lens);
  }
  /**
   * Take another set of points in place, as a new Polyline over them would stand: a train poses
   * every tick, and one polyline kept for it spares the arrays.
   */
  reset(pts: readonly Vec2[], lens?: ArrayLike<number>) {
    const n = pts.length;
    this.pts = pts;
    if (this.xs.length < n) {
      this.xs = new Float64Array(n * 2);
      this.ys = new Float64Array(n * 2);
    }
    const cum = this.cum;
    cum.length = n;
    let a = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (i) a += lens ? lens[i] : hypot2(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
      cum[i] = a;
      this.xs[i] = p.x;
      this.ys[i] = p.y;
    }
  }
  get length() {
    return this.cum[this.cum.length - 1] ?? 0;
  }
  private seg(arc: number): number {
    const cum = this.cum;
    let lo = 1;
    let hi = cum.length - 1;
    if (hi < 1) return 1;
    if (arc <= cum[0]) return 1;
    if (arc >= cum[hi]) return hi;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < arc) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  at(arc: number): Vec2 {
    return this.atInto(arc, { x: 0, y: 0 });
  }
  /** `at`, written into `out` (which is returned): for the hot paths that keep no point. */
  atInto(arc: number, out: Vec2): Vec2 {
    const pts = this.pts;
    if (pts.length === 1 || arc <= 0) {
      out.x = pts[0].x;
      out.y = pts[0].y;
      return out;
    }
    // the length read here rather than through the getter, whose answer would be a number in a box
    if (arc >= this.cum[this.cum.length - 1]) {
      const p = pts[pts.length - 1];
      out.x = p.x;
      out.y = p.y;
      return out;
    }
    const i = this.seg(arc);
    // `Math.max(1e-9, ...)` written out, as in `tangentInto`
    let span = this.cum[i] - this.cum[i - 1];
    if (span < 1e-9) span = 1e-9;
    const t = (arc - this.cum[i - 1]) / span;
    const a = pts[i - 1];
    const b = pts[i];
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    return out;
  }
  /** Unit tangent at an arc position, from the points 0.02 either side. */
  tangent(arc: number): Vec2 {
    return this.tangentInto(arc, { x: 0, y: 0 });
  }
  /** `tangent`, written into `out` (which is returned). */
  tangentInto(arc: number, out: Vec2): Vec2 {
    // no `Math.max(0, ...)`: `atInto` gives the first point for every arc up to 0 already, and the
    // call would box its numbers in the middle tier
    const a = this.atInto(arc - 0.02, TA);
    const b = this.atInto(Math.min(this.cum[this.cum.length - 1] ?? 0, arc + 0.02), TB);
    const l = hypot2(b.x - a.x, b.y - a.y);
    if (l < 1e-9) {
      const p = this.pts;
      if (p.length >= 2) {
        const n = p.length - 1;
        const l2 = hypot2(p[n].x - p[n - 1].x, p[n].y - p[n - 1].y) || 1;
        out.x = (p[n].x - p[n - 1].x) / l2;
        out.y = (p[n].y - p[n - 1].y) / l2;
        return out;
      }
      out.x = 1;
      out.y = 0;
      return out;
    }
    out.x = (b.x - a.x) / l;
    out.y = (b.y - a.y) / l;
    return out;
  }
  /**
   * Nearest point of the polyline to P, searched within `window` tiles of arc either side of
   * `arcGuess`. Returns the point and its arc.
   */
  nearest(P: Vec2, arcGuess: number, window = 1.5): { p: Vec2; arc: number } {
    const p = { x: 0, y: 0 };
    const arc = this.nearestInto(P, arcGuess, window, p);
    // a lone point is handed back as the polyline's own
    if (this.pts.length === 1) return { p: this.pts[0], arc };
    return { p, arc };
  }
  /** `nearest` with the point written into `out`; returns the arc. */
  nearestInto(P: Vec2, arcGuess: number, window: number, out: Vec2): number {
    NEAR[0] = P.x;
    NEAR[1] = P.y;
    NEAR[2] = arcGuess;
    NEAR[3] = window;
    this.nearestInPlace();
    out.x = NEAR[4];
    out.y = NEAR[5];
    return NEAR[6];
  }
  /**
   * `nearestInto` taking its numbers from `NEAR` and leaving the answer there, so that the posing
   * loops box none: this runs a dozen times for every body segment of every drawn train.
   *
   * No fraction is carried from one turn of the loop to the next in a local, only the index of the
   * closest chord: the middle tier of Chrome's compiler boxes such a number on every change of it
   * (and a `Math.min` or `Math.sqrt` in the loop its argument and answer), so the running values
   * live in `NEAR` too.
   */
  nearestInPlace(): void {
    const pts = this.pts;
    if (pts.length === 1) {
      NEAR[4] = pts[0].x;
      NEAR[5] = pts[0].y;
      NEAR[6] = 0;
      return;
    }
    const i0 = Math.max(1, this.seg(NEAR[2] - NEAR[3]));
    const i1 = Math.min(pts.length - 1, this.seg(NEAR[2] + NEAR[3]));
    const xs = this.xs;
    const ys = this.ys;
    /** the chord the closest point lies on, by its far end; 0 while none is */
    let best = 0;
    NEAR[7] = Infinity;
    for (let i = i0; i <= i1; i++) {
      const ax = xs[i - 1];
      const ay = ys[i - 1];
      const dx = xs[i] - ax;
      const dy = ys[i] - ay;
      const l2 = dx * dx + dy * dy;
      NEAR[8] = l2 > 1e-12 ? ((NEAR[0] - ax) * dx + (NEAR[1] - ay) * dy) / l2 : 0;
      // `Math.max(0, Math.min(1, t))`: -0 comes out 0 and NaN stays
      if (NEAR[8] > 1) NEAR[8] = 1;
      else if (NEAR[8] <= 0) NEAR[8] = 0;
      const qx = ax + dx * NEAR[8];
      const qy = ay + dy * NEAR[8];
      const d = (qx - NEAR[0]) ** 2 + (qy - NEAR[1]) ** 2;
      if (d < NEAR[7]) {
        best = i;
        NEAR[4] = qx;
        NEAR[5] = qy;
        NEAR[7] = d;
        NEAR[9] = NEAR[8];
        NEAR[10] = l2;
      }
    }
    if (best === 0) {
      NEAR[4] = pts[i0 - 1].x;
      NEAR[5] = pts[i0 - 1].y;
      NEAR[6] = this.cum[i0 - 1];
      return;
    }
    // the arc of the closest point alone: one square root instead of one for every closer chord
    NEAR[6] = this.cum[best - 1] + Math.sqrt(NEAR[10]) * NEAR[9];
  }
}
/**
 * `Polyline.nearestInPlace`: in, the point (0, 1), the arc guess (2) and the window (3); out, the
 * point (4, 5) and its arc (6); the rest is its own: the closest distance squared so far (7), the
 * chord's fraction (8), and that of the closest chord (9) with its length squared (10).
 */
const NEAR = new Float64Array(11);

// ------------------------------------------------------------------ posing

export interface BogiePose {
  x: number;
  y: number;
  /** track tangent angle */
  angle: number;
  kind: BogieKind;
  /** measured slide from its socket: along the body and across it */
  foreAft: number;
  lateral: number;
  /** Rail position of the independently moving sprite, also used during interpolation. */
  drawX: number;
  drawY: number;
  /** carries the body without a drawn truck */
  hidden?: boolean;
  /** the part's truck this is (its index in the gear table), where the gear table names it */
  truck?: number;
}
export interface SegmentPose {
  part: PartKind;
  x: number;
  y: number;
  /** body axis angle (front minus rear pivot) */
  angle: number;
  L: number;
  mirror: boolean;
  bogies: BogiePose[];
  /** sideways shift applied to centre the body on the track, and what remains */
  delta: number;
  residualGap: number;
  /** furthest a fixed axle between the frame's end axles sits from the rail */
  wheelGap: number;
}
export interface VehiclePose {
  /** vehicle centre on the track and the tangent there */
  x: number;
  y: number;
  heading: number;
  segments: SegmentPose[];
}

/**
 * Where a wheel group stands whose middle is at `arc` (`hw`: half its wheelbase, 0 for one axle):
 * on the rail there, turned along the chord through the rail under its end axles. A truck has no
 * tangent of its own: following the rail's tangent at its middle, it swung at full rate the moment
 * its middle met the curve (the turning rate jumped from nothing to the curve's in one tick); along
 * its axles' chord its turning starts as its leading axle enters and is full once its trailing one
 * is in, as a real truck's. A long truck cannot follow a curve along its length: at its middle its
 * end axles run wide. It stands on the chord through the rail 0.7 of its half wheelbase either side
 * of its middle instead, so its end axles and its middle ones are equally near the rail (a quarter
 * as far off as the tangent's ends).
 */
export function truckStand(pl: Polyline, arc: number, hw: number) {
  return truckStandInto(pl, arc, hw, { x: 0, y: 0, angle: 0 });
}
/** `truckStand`, written into `out` (which is returned and must not be one of the scratch below). */
function truckStandInto(
  pl: Polyline,
  arc: number,
  hw: number,
  out: { x: number; y: number; angle: number },
) {
  const long = hw > LONG_TRUCK;
  const q = long ? hw * Math.SQRT1_2 : hw,
    A = pl.atInto(arc + q, SA),
    B = pl.atInto(arc - q, SB);
  let px: number;
  let py: number;
  if (long) {
    px = (A.x + B.x) / 2;
    py = (A.y + B.y) / 2;
  } else {
    const P = pl.atInto(arc, SP);
    px = P.x;
    py = P.y;
  }
  out.x = px;
  out.y = py;
  if (q <= 0 || hypot2(A.x - B.x, A.y - B.y) < 1e-9) {
    const tg = pl.tangentInto(arc, SP);
    out.angle = Math.atan2(tg.y, tg.x);
  } else out.angle = Math.atan2(A.y - B.y, A.x - B.x);
  return out;
}
/** points the posing maths works in, kept rather than made afresh on every call */
const SA: Vec2 = { x: 0, y: 0 };
const SB: Vec2 = { x: 0, y: 0 };
const SP: Vec2 = { x: 0, y: 0 };

/**
 * Which of a segment's fixed axles (as `rigid`, mapped by `flip`) are an engine's coupled drivers,
 * that weigh DRIVER_WEIGHT in its fit: its `drivers` if listed, else all its fixed axles; none on a
 * tender or a wagon.
 */
function driverTest(seg: SegmentSpec, flip: (a: number[]) => number[]) {
  if (seg.part !== 'engine' || DRIVER_WEIGHT === 1) return () => false;
  const dr = flip(seg.drivers?.length ? seg.drivers : (seg.rigid ?? []));
  return (x: number) => dr.some((d) => Math.abs(d - x) < 1e-9);
}

/**
 * What a segment's layout comes to in track order, one way round: its positions as met by a vehicle
 * running forwards or backwards (`back`). Worked out from the segment alone, so kept per segment.
 */
interface Layout {
  t: number[];
  kinds: BogieKind[] | null;
  hidden: boolean[] | null;
  truck: number[] | null;
  half: number[] | null;
  rig: number[] | null;
  /** the frame's two supports along the body, or null */
  ends: number[] | null;
  /** a pinned body's wheel groups, the outermost two and how it leans on each */
  groups: number[];
  groupHalf: number[];
  weight: number[];
  weightSum: number;
  /** where the groups' middle is along the body */
  groupMid: number;
  pinned: boolean;
  span0: number;
  span1: number;
  span0Half: number;
  span1Half: number;
}
/** a segment's layouts, with what they were worked out from (a segment is not edited once posed) */
interface Layouts {
  from: SegmentSpec;
  fwd: Layout | null;
  bwd: Layout | null;
}
const LAYOUTS_OF = new WeakMap<SegmentSpec, Layouts>();

function flipped(a: number[], L: number) {
  const n = a.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[n - 1 - i] = L - a[i];
  return out;
}
function reversedCopy<T>(a: T[]) {
  const n = a.length;
  const out = new Array<T>(n);
  for (let i = 0; i < n; i++) out[n - 1 - i] = a[i];
  return out;
}
function indexNear(t: number[], g: number) {
  for (let i = 0; i < t.length; i++) if (Math.abs(t[i] - g) < 1e-9) return i;
  return -1;
}
/** half the wheelbase of the truck whose pivot is `g` behind the segment's front (0: a fixed axle) */
function halfAt(t: number[], half: number[] | null, g: number) {
  const i = half ? indexNear(t, g) : -1;
  return i >= 0 ? half![i] : 0;
}

/** whether a segment still has what a layout was worked out from (its arrays are not edited) */
function sameSource(a: SegmentSpec, b: SegmentSpec) {
  return (
    a.L === b.L &&
    a.W === b.W &&
    a.nb === b.nb &&
    a.bogie === b.bogie &&
    a.pinned === b.pinned &&
    a.at === b.at &&
    a.kinds === b.kinds &&
    a.hidden === b.hidden &&
    a.truck === b.truck &&
    a.half === b.half &&
    a.rigid === b.rigid &&
    a.drivers === b.drivers &&
    a.carry === b.carry
  );
}

function layoutOf(seg: SegmentSpec, back: boolean): Layout {
  let kept = LAYOUTS_OF.get(seg);
  if (kept && !sameSource(kept.from, seg)) kept = undefined;
  if (!kept) {
    kept = { from: { ...seg }, fwd: null, bwd: null };
    LAYOUTS_OF.set(seg, kept);
  }
  const have = back ? kept.bwd : kept.fwd;
  if (have) return have;
  const { L, W, nb } = seg;
  const flip = (a: number[]) => (back ? flipped(a, L) : a);
  const t = seg.at
    ? flip(seg.at)
    : Array.from({ length: nb }, (_, i) => (L - W) / 2 + (W / (nb - 1)) * i);
  const kinds = seg.kinds ? (back ? reversedCopy(seg.kinds) : seg.kinds) : null;
  const hidden = seg.hidden ? (back ? reversedCopy(seg.hidden) : seg.hidden) : null;
  const truck = seg.truck ? (back ? reversedCopy(seg.truck) : seg.truck) : null;
  const half = seg.half ? (back ? reversedCopy(seg.half) : seg.half) : null;
  const rig = seg.rigid && seg.rigid.length >= 2 ? flip(seg.rigid) : null;
  const drives = driverTest(seg, flip);
  const carry = seg.carry?.length ? flip(seg.carry) : null;
  // the frame's two supports: its end fixed axles (or their middle and a carrying unit), else its
  // outer pivots
  const ends =
    rig && carry
      ? [
          Math.min(carry[0], (rig[0] + rig[rig.length - 1]) / 2),
          Math.max(carry[carry.length - 1], (rig[0] + rig[rig.length - 1]) / 2),
        ]
      : rig
        ? [rig[0], rig[rig.length - 1]]
        : t.length >= 2
          ? [t[0], t[t.length - 1]]
          : null;
  // a pinned body sits on every wheel group it has: its fixed axles and its trucks. Its outermost
  // groups stand this much further apart along the rail than on the body, measured from their middle.
  const groups = seg.pinned ? [...(rig ?? []), ...t] : [];
  const span = groups.length >= 2 ? [Math.min(...groups), Math.max(...groups)] : (ends ?? [0, 0]);
  const pinned = !!seg.pinned && groups.length >= 2 && span[1] - span[0] > 1e-6;
  let weight: number[] = [];
  let weightSum = 0;
  let groupMid = 0;
  if (pinned) {
    // a boiler on engine units and trucks alone (no fixed axles) leans on each group as many times
    // as it has axles: its long units stay under it, the short trucks at its ends give. An engine's
    // coupled drivers weigh DRIVER_WEIGHT each, its other groups one.
    weight = groups.map((g, n) => {
      if (rig) return n < rig.length && drives(rig[n]) ? DRIVER_WEIGHT : 1;
      if (t.length <= 2) return 1;
      const i = t.findIndex((v) => Math.abs(v - g) < 1e-9);
      return i >= 0 ? BOGIE_AXLES[kinds?.[i] ?? seg.bogie] : 1;
    });
    weightSum = weight.reduce((a, b) => a + b, 0);
    // the groups' middle on the body stands on the middle of their rail points
    groupMid = groups.reduce((a, g, i) => a + weight[i] * g, 0) / weightSum;
  }
  const made: Layout = {
    t,
    kinds,
    hidden,
    truck,
    half,
    rig,
    ends,
    groups,
    groupHalf: groups.map((g) => halfAt(t, half, g)),
    weight,
    weightSum,
    groupMid,
    pinned,
    span0: span[0],
    span1: span[1],
    span0Half: halfAt(t, half, span[0]),
    span1Half: halfAt(t, half, span[1]),
  };
  if (back) kept.bwd = made;
  else kept.fwd = made;
  return made;
}

/** the rail points of a pinned body's wheel groups, kept rather than made afresh */
const GROUP_POINTS: Vec2[] = [];
const AXIS: Vec2 = { x: 0, y: 0 };
const STOOD = { x: 0, y: 0, angle: 0 };
const PT_S: Vec2 = { x: 0, y: 0 };
const PT_N: Vec2 = { x: 0, y: 0 };

/**
 * Pose one rigid segment whose front end sits at `arcFront` along the polyline (arc grows towards
 * the front of the train). Implements the exact algorithm of spec §3.
 */
export function poseSegment(
  pl: Polyline,
  arcFront: number,
  seg: SegmentSpec,
  sideways = TOL.sideways,
  reversed = false,
): SegmentPose {
  const { L } = seg;
  // positions in track order: a reversed vehicle or a mirrored segment meets its rear first
  const back = reversed !== !!seg.mirror;
  const f = layoutOf(seg, back);
  const { t, kinds, hidden, truck, half, rig, ends, groups, weight } = f;
  const span0 = f.span0;
  const span1 = f.span1;
  const pinned = f.pinned;
  let axx: number;
  let axy: number;
  let cx: number;
  let cy: number;
  const mid = (span0 + span1) / 2;
  let stretch = 1;
  if (pinned) {
    const h = (span1 - span0) / 2;
    let a = h;
    for (let k = 0; k < 8; k++) {
      const P = truckStandInto(pl, arcFront - mid + a, f.span0Half, STOOD);
      const Px = P.x;
      const Py = P.y;
      const Q = truckStandInto(pl, arcFront - mid - a, f.span1Half, STOOD);
      const chord = hypot2(Px - Q.x, Py - Q.y);
      if (chord < 1e-9) break;
      a *= (2 * h) / chord;
    }
    stretch = a / h;
  }
  if (pinned) {
    // the line that fits the rail points of all groups best: two groups are met exactly, more
    // share what a rigid body cannot follow of the curve
    const gn = groups.length;
    while (GROUP_POINTS.length < gn) GROUP_POINTS.push({ x: 0, y: 0 });
    for (let i = 0; i < gn; i++) {
      const g = groups[i];
      const q = truckStandInto(pl, arcFront - mid - (g - mid) * stretch, f.groupHalf[i], STOOD);
      GROUP_POINTS[i].x = q.x;
      GROUP_POINTS[i].y = q.y;
    }
    const wn = f.weightSum;
    let mx = 0;
    let my = 0;
    for (let i = 0; i < gn; i++) {
      mx += weight[i] * GROUP_POINTS[i].x;
    }
    for (let i = 0; i < gn; i++) {
      my += weight[i] * GROUP_POINTS[i].y;
    }
    mx /= wn;
    my /= wn;
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let i = 0; i < gn; i++) {
      const p = GROUP_POINTS[i];
      sxx += weight[i] * (p.x - mx) * (p.x - mx);
      sxy += weight[i] * (p.x - mx) * (p.y - my);
      syy += weight[i] * (p.y - my) * (p.y - my);
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    axx = Math.cos(th);
    axy = Math.sin(th);
    // towards the front: from the rearmost group to the foremost
    const F = pl.atInto(arcFront - mid - (span0 - mid) * stretch, SA);
    const R = pl.atInto(arcFront - mid - (span1 - mid) * stretch, SB);
    if ((F.x - R.x) * axx + (F.y - R.y) * axy < 0) {
      axx = -axx;
      axy = -axy;
    }
    cx = mx + axx * (f.groupMid - L / 2);
    cy = my + axy * (f.groupMid - L / 2);
  } else if (ends) {
    const A = pl.atInto(arcFront - mid - (ends[0] - mid) * stretch, SA);
    const B = pl.atInto(arcFront - mid - (ends[1] - mid) * stretch, SB);
    axx = A.x - B.x;
    axy = A.y - B.y;
    const al = hypot2(axx, axy);
    if (al < 1e-9) {
      const tg = pl.tangentInto(arcFront - L / 2, AXIS);
      axx = tg.x;
      axy = tg.y;
    } else {
      axx /= al;
      axy /= al;
    }
    const sm = (ends[0] + ends[1]) / 2;
    cx = (A.x + B.x) / 2 - axx * (L / 2 - sm);
    cy = (A.y + B.y) / 2 - axy * (L / 2 - sm);
  } else {
    const P = pl.atInto(arcFront - L / 2, SA);
    const tg = pl.tangentInto(arcFront - L / 2, AXIS);
    axx = tg.x;
    axy = tg.y;
    cx = P.x;
    cy = P.y;
  }
  const nxx = -axy;
  const nxy = axx;
  // centre the body on the track, not on its own bogies: the mean gap over the body's length
  // pulls a long body out towards the arc (where its middle bogie runs) rather than leaving it
  // on the chord between the outer bogies
  let eMin = Infinity;
  let eMax = -Infinity;
  let eSum = 0;
  const K = 12;
  for (let k = 0; k <= K; k++) {
    const u = ((k + 0.5) / (K + 1) - 0.5) * L;
    const sx = cx + axx * u;
    const sy = cy + axy * u;
    NEAR[0] = sx;
    NEAR[1] = sy;
    NEAR[2] = arcFront - L / 2 + u;
    NEAR[3] = 1.5;
    pl.nearestInPlace();
    const e = (NEAR[4] - sx) * nxx + (NEAR[5] - sy) * nxy;
    if (e < eMin) eMin = e;
    if (e > eMax) eMax = e;
    eSum += e;
  }
  const want = t.length > 2 ? eSum / (K + 1) : (eMin + eMax) / 2;
  // a frame on fixed axles does not float sideways: it stands where they are, and so does a body
  // pinned on its supports
  const delta = rig || seg.pinned ? 0 : Math.max(-sideways, Math.min(sideways, want));
  cx += nxx * delta;
  cy += nxy * delta;
  const residualGap = Math.max(Math.abs(eMax - delta), Math.abs(eMin - delta));
  let wheelGap = 0;
  if (rig)
    for (const r of rig) {
      const u = L / 2 - r;
      const sx = cx + axx * u;
      const sy = cy + axy * u;
      NEAR[0] = sx;
      NEAR[1] = sy;
      NEAR[2] = arcFront - mid - (r - mid) * stretch;
      NEAR[3] = 1.5;
      pl.nearestInPlace();
      wheelGap = Math.max(wheelGap, hypot2(NEAR[4] - sx, NEAR[5] - sy));
    }
  const bogies: BogiePose[] = [];
  for (let i = 0; i < t.length; i++) {
    const arc = arcFront - mid - (t[i] - mid) * stretch;
    const P = truckStandInto(pl, arc, half?.[i] ?? 0, STOOD);
    const socket = L / 2 - t[i];
    const skx = cx + axx * socket;
    const sky = cy + axy * socket;
    const rx = P.x - skx;
    const ry = P.y - sky;
    const along = rx * axx + ry * axy;
    const across = rx * nxx + ry * nxy;
    bogies.push({
      x: P.x,
      y: P.y,
      angle: P.angle,
      kind: kinds?.[i] ?? seg.bogie,
      foreAft: Math.abs(along),
      lateral: Math.abs(across),
      drawX: P.x,
      drawY: P.y,
      hidden: hidden?.[i] || undefined,
      truck: truck?.[i],
    });
  }
  return {
    part: seg.part,
    x: cx,
    y: cy,
    angle: Math.atan2(axy, axx),
    L,
    mirror: !!seg.mirror,
    bogies,
    delta,
    residualGap,
    wheelGap,
  };
}

/** Pose every segment of a vehicle whose front end is at `arcFront`. */
export function poseVehicle(
  pl: Polyline,
  arcFront: number,
  spec: VehicleSpec,
  reversed = false,
): VehiclePose {
  const specs = spec.segments;
  const segments: SegmentPose[] = new Array(specs.length);
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    segments[i] = poseSegment(
      pl,
      arcFront - (reversed ? spec.L - s.front - s.L : s.front),
      s,
      TOL.sideways,
      reversed,
    );
  }
  // two halves on one truck each, hinged to each other (spec order: front half first)
  let paired: Set<number> | null = null;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const f = specs[i - 1];
    if (s.hinge !== 'front' || f?.hinge !== 'rear') continue;
    if (poseHalves(pl, arcFront, spec, reversed, i - 1, i, segments)) {
      paired ??= new Set<number>();
      paired.add(i - 1).add(i);
    }
  }
  // a hinged half hangs on the end of the part it is hinged to (spec order: front part first), and
  // stands on its own truck: its axis runs from that truck's rail point to the carrying part's end
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    if (!s.hinge || paired?.has(i)) continue;
    poseHinged(pl, arcFront, spec, reversed, i, segments);
  }
  // an engine and its tender are coupled by a drawbar: on a curve the tender stays at the engine's
  // rear end instead of standing where its arc puts it
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    if (s.part !== 'tender' || !s.pinned || s.hinge) continue;
    const k =
      specs[i - 1]?.part === 'engine' ? i - 1 : specs[i + 1]?.part === 'engine' ? i + 1 : -1;
    const e = k < 0 ? undefined : specs[k];
    if (k < 0 || !e?.pinned || e.hinge) continue;
    coupleTender(pl, arcFront, spec, reversed, k, i, segments);
  }
  const { x, y, heading } = vehicleCentre(pl, arcFront, spec.L);
  return { x, y, heading, segments };
}

/** Where a vehicle of length `L` whose front end is at `arcFront` has its middle, and the tangent. */
function vehicleCentre(pl: Polyline, arcFront: number, L: number) {
  const mid = pl.atInto(arcFront - L / 2, SA);
  const tg = pl.tangentInto(arcFront - L / 2, AXIS);
  return { x: mid.x, y: mid.y, heading: Math.atan2(tg.y, tg.x) };
}

/**
 * Pose a hinged half (`i`, a segment of `spec`) on the end of the part it is hinged to.
 */
function poseHinged(
  pl: Polyline,
  arcFront: number,
  spec: VehicleSpec,
  reversed: boolean,
  i: number,
  segments: SegmentPose[],
) {
  const s = spec.segments[i];
  const host = segments[s.hinge === 'front' ? i - 1 : i + 1];
  const seg = segments[i];
  const truck = seg.bogies.filter((b) => !b.hidden);
  if (!host || !truck.length) return;
  const hx = Math.cos(host.angle),
    hy = Math.sin(host.angle);
  // the carrying part's end that faces this half
  const e0 = { x: host.x + (1 * hx * host.L) / 2, y: host.y + (1 * hy * host.L) / 2 };
  const e1 = { x: host.x + (-1 * hx * host.L) / 2, y: host.y + (-1 * hy * host.L) / 2 };
  const E = hypot2(e0.x - seg.x, e0.y - seg.y) < hypot2(e1.x - seg.x, e1.y - seg.y) ? e0 : e1;
  const ox = Math.cos(seg.angle),
    oy = Math.sin(seg.angle);
  // which of its own ends is the hinge: the one towards the carrying part
  const side = (E.x - seg.x) * ox + (E.y - seg.y) * oy >= 0 ? 1 : -1;
  // its own support: the truck furthest from the joint
  const T = truck.reduce((a, b) =>
    hypot2(b.x - E.x, b.y - E.y) > hypot2(a.x - E.x, a.y - E.y) ? b : a,
  );
  // Solve the support's rail position as well as the body's angle. Merely
  // rotating towards its old position leaves the socket sliding along the truck.
  const supportIndex = s.truck?.indexOf(T.truck ?? -1) ?? -1;
  if (supportIndex >= 0 && s.at) {
    const back = reversed !== !!s.mirror;
    const behind = back ? s.L - s.at[supportIndex] : s.at[supportIndex];
    const distance = Math.abs((side * s.L) / 2 - (s.L / 2 - behind));
    const hw = s.half?.[supportIndex] ?? 0;
    const stand = (arc: number) => truckStand(pl, arc, hw);
    const guess = arcFront - (reversed ? spec.L - s.front - s.L : s.front) - behind;
    let arc = pl.nearest(T, guess).arc;
    const error = (u: number) => {
      const p = stand(u);
      return hypot2(p.x - E.x, p.y - E.y) - distance;
    };
    for (let n = 0; n < 16; n++) {
      const e = error(arc);
      if (Math.abs(e) < 1e-8) break;
      const derivative = (error(arc + 0.001) - error(arc - 0.001)) / 0.002;
      if (Math.abs(derivative) < 1e-6) break;
      arc = Math.max(0, Math.min(pl.length, arc - Math.max(-0.25, Math.min(0.25, e / derivative))));
    }
    if (Math.abs(error(arc)) < 1e-6) {
      const q = stand(arc);
      T.x = q.x;
      T.y = q.y;
      T.angle = q.angle;
      T.drawX = T.x;
      T.drawY = T.y;
      T.foreAft = T.lateral = 0;
    }
  }
  let ax = (E.x - T.x) * side,
    ay = (E.y - T.y) * side;
  const al = hypot2(ax, ay);
  if (al < 1e-9) return;
  ax /= al;
  ay /= al;
  seg.x = E.x - (side * ax * seg.L) / 2;
  seg.y = E.y - (side * ay * seg.L) / 2;
  seg.angle = Math.atan2(ay, ax);
}

/**
 * Pose a body of two halves hinged to each other, each on one truck of its own (the DDA40X), as an
 * articulated bus runs. The joint J stays on the track's centre line at its own place along the
 * track; each half is the chord from J to its truck, the truck standing on the rail as far from J
 * through the air as its socket is from the joint on the body. Both halves stay that close to the
 * curve, the joint over the rail, their ends meeting at J, and every truck in its socket. The rule
 * knows no front or rear: run tail first, the pose is the same. Returns false (the halves are then
 * left to the other rules) when a half lacks its one truck and its joint.
 */
function poseHalves(
  pl: Polyline,
  arcFront: number,
  spec: VehicleSpec,
  reversed: boolean,
  fi: number,
  ri: number,
  segments: SegmentPose[],
) {
  const halves = [fi, ri].map((i) => {
    const s = spec.segments[i];
    if (!s.at || s.at.length !== 2 || !s.truck) return null;
    const j = s.truck.indexOf(-1);
    if (j < 0 || s.truck[1 - j] < 0) return null;
    const k = 1 - j,
      front = arcFront - (reversed ? spec.L - s.front - s.L : s.front),
      back = reversed !== !!s.mirror,
      arc = (t: number) => front - (back ? s.L - t : t);
    return {
      i,
      s,
      joint: arc(s.at[j]),
      truck: arc(s.at[k]),
      d: Math.abs(s.at[k] - s.at[j]),
      hw: s.half?.[k] ?? 0,
      truckNo: s.truck[k],
    };
  });
  if (!halves[0] || !halves[1]) return false;
  const hs = halves as NonNullable<(typeof halves)[number]>[];
  // the joint's place along the track: where both halves put it (the same point on straight track)
  const aJ = (hs[0].joint + hs[1].joint) / 2;
  const J = pl.at(aJ);
  for (const h of hs) {
    const sgn = h.truck > aJ ? 1 : -1;
    const stand = (u: number) => truckStand(pl, u, h.hw);
    const error = (u: number) => {
      const p = stand(u);
      return hypot2(p.x - J.x, p.y - J.y) - h.d;
    };
    // the truck's arc: as far from J through the air as its socket is on the body
    let u = aJ + sgn * h.d;
    for (let n = 0; n < 20; n++) {
      const e = error(u);
      if (Math.abs(e) < 1e-10) break;
      const der = (error(u + 0.001) - error(u - 0.001)) / 0.002;
      if (Math.abs(der) < 1e-6) break;
      u = Math.max(0, Math.min(pl.length, u - Math.max(-0.25, Math.min(0.25, e / der))));
    }
    const P = stand(u);
    // the half's axis, towards the front in track order; its joint end at J
    let ax = (P.x - J.x) * sgn,
      ay = (P.y - J.y) * sgn;
    const al = hypot2(ax, ay);
    if (al < 1e-9) {
      const tg = pl.tangent(aJ);
      ax = tg.x;
      ay = tg.y;
    } else {
      ax /= al;
      ay /= al;
    }
    const pose = segments[h.i];
    pose.x = J.x + (sgn * ax * h.s.L) / 2;
    pose.y = J.y + (sgn * ay * h.s.L) / 2;
    pose.angle = Math.atan2(ay, ax);
    // the truck in its socket (off the rail only where the track runs out under it)
    const sx = J.x + sgn * ax * h.d,
      sy = J.y + sgn * ay * h.d;
    for (const b of pose.bogies) {
      const isTruck = b.truck === h.truckNo;
      b.x = b.drawX = isTruck ? sx : J.x;
      b.y = b.drawY = isTruck ? sy : J.y;
      b.angle = isTruck ? P.angle : pose.angle;
      b.foreAft = b.lateral = 0;
    }
    pose.delta = 0;
    pose.wheelGap = 0;
    // how far the half's length stands off the rail
    let gap = 0;
    const K = 12;
    for (let k = 0; k <= K; k++) {
      const v = ((k + 0.5) / (K + 1) - 0.5) * h.s.L;
      const S = { x: pose.x + ax * v, y: pose.y + ay * v };
      const N = pl.nearest(S, aJ + sgn * (h.s.L / 2) + v).p;
      gap = Math.max(gap, hypot2(N.x - S.x, N.y - S.y));
    }
    pose.residualGap = gap;
  }
  return true;
}

/** the tender fit's working space, kept between calls (`coupleTender` writes it before it reads) */
const FIT_JAC: Float64Array[] = [];
let FIT_R = new Float64Array(16);
const FIT_A = Array.from({ length: 6 }, () => new Float64Array(7));
const FIT_OFF = { d: 0, nx: 0, ny: 0 };
function setRow(
  row: Float64Array,
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
) {
  row[0] = a;
  row[1] = b;
  row[2] = c;
  row[3] = d;
  row[4] = e;
  row[5] = f;
}

/**
 * Couple a tender to its engine as a drawbar does. On a curve a long engine's rear end swings out
 * past the rail (a Black Five's cab hangs 0.6 tile behind its last driver), while a tender posed on
 * its own arc stays on the rail: posed apart, the two drifted up to 0.4 tile apart where the straight
 * gap is 0.09. Coupled, the engine's coupling point (half the gap behind its rear end, on its centre
 * line) and the tender's (half the gap ahead of its front) are held together, and the two bodies take
 * the pose that keeps them together and every wheel group of both nearest the rail: the engine keeps
 * its place along the track, the tender is drawn along, and the misfit a rigid pair cannot avoid on a
 * tight curve is shared by all their wheels instead of opening the gap. On straight track nothing
 * changes.
 */
function coupleTender(
  pl: Polyline,
  arcFront: number,
  spec: VehicleSpec,
  reversed: boolean,
  ei: number,
  ti: number,
  segments: SegmentPose[],
) {
  const se = spec.segments[ei],
    st = spec.segments[ti];
  const fronts = [
    arcFront - (reversed ? spec.L - se.front - se.L : se.front),
    arcFront - (reversed ? spec.L - st.front - st.L : st.front),
  ];
  // +1: the engine runs ahead of its tender (in track order); -1: tender first
  const sgn = fronts[0] > fronts[1] ? 1 : -1;
  const gap = Math.max(0, sgn > 0 ? fronts[0] - se.L - fronts[1] : fronts[1] - st.L - fronts[0]);
  const de = se.L / 2 + gap / 2,
    dt = st.L / 2 + gap / 2;
  /** each wheel group's place along the body (tiles ahead of its centre, track order) and arc */
  const groupsOf = (s: SegmentSpec, front: number) => {
    const back = reversed !== !!s.mirror;
    const drives = driverTest(s, (a) => a);
    const nr = s.rigid?.length ?? 0;
    return [...(s.rigid ?? []), ...(s.at ?? [])].map((t, i) => {
      const tt = back ? s.L - t : t;
      // a row's weight in the least squares: the square root of the group's
      const w = i < nr && nr >= 2 && drives(t) ? Math.sqrt(DRIVER_WEIGHT) : 1;
      return { u: s.L / 2 - tt, arc: front - tt, w };
    });
  };
  const ge = groupsOf(se, fronts[0]),
    gt = groupsOf(st, fronts[1]);
  if (!ge.length || !gt.length) return;
  const E = segments[ei],
    T = segments[ti];
  const ax0 = Math.cos(E.angle),
    ay0 = Math.sin(E.angle);
  const x0 = E.x,
    y0 = E.y;
  // unknowns: each body's centre and angle
  const p = [E.x, E.y, E.angle, T.x, T.y, T.angle];
  const N = 6;
  const n = 3 + ge.length + gt.length;
  // the working rows: every one is written in full before it is read, so they are kept between calls
  while (FIT_JAC.length < n) FIT_JAC.push(new Float64Array(N));
  if (FIT_R.length < n) FIT_R = new Float64Array(n * 2);
  const r = FIT_R;
  const jac = FIT_JAC;
  const o = FIT_OFF;
  /** sideways distance of a body point from the rail (signed) and the rail's normal there, in `o` */
  const off = (x: number, y: number, g: { arc: number }) => {
    NEAR[0] = x;
    NEAR[1] = y;
    NEAR[2] = g.arc;
    NEAR[3] = 0.35;
    pl.nearestInPlace();
    g.arc = NEAR[6];
    const tg = pl.tangentInto(g.arc, AXIS);
    const nx = -tg.y,
      ny = tg.x;
    // a wheel further off the rail costs ever more: past WHEEL_PLAY the gap gives instead
    // (the tangent's points leave `NEAR` alone)
    const d = (x - NEAR[4]) * nx + (y - NEAR[5]) * ny,
      k = d / WHEEL_PLAY,
      slope = 1 + 3 * k * k;
    o.d = d * (1 + k * k);
    o.nx = nx * slope;
    o.ny = ny * slope;
  };
  const K = DRAWBAR_STIFFNESS;
  // a body on two wheel groups stands exactly on both (its trucks never leave their sockets): the
  // drawbar does not pull it off them, the other body gives instead. So does a boiler on engine units
  // and trucks alone (the Big Boy): drawn along by its tender, a boiler longer than the whole curve
  // flipped between leaning on the curve's entry and on its exit (a 21 degree jolt in one step); the
  // best fit of its own wheel groups turns smoothly.
  const articulated = (s: SegmentSpec) => !s.rigid?.length && (s.at?.length ?? 0) > 2;
  const fixE = ge.length <= 2 || articulated(se),
    fixT = gt.length <= 2 || articulated(st);
  // a boiler on units and trucks alone keeps its fit, its short end trucks on the rail nearest their
  // sockets (along the fit's arcs, a boiler turned across the curve left them half a tile beside it);
  // its long units keep their places along the rail and turn with it
  const short = (s: SegmentSpec) => (k: number) => (s.half?.[k] ?? 0) <= LONG_TRUCK;
  if (articulated(se)) reseat(pl, se, segments[ei], ge, fronts[0], reversed, short(se));
  if (articulated(st)) reseat(pl, st, segments[ti], gt, fronts[1], reversed, short(st));
  if (fixE && fixT) return;
  const residuals = () => {
    const cx = p[0],
      cy = p[1],
      te = p[2],
      tx = p[3],
      ty = p[4],
      tt = p[5];
    const ax = Math.cos(te),
      ay = Math.sin(te),
      bx = Math.cos(tt),
      by = Math.sin(tt);
    // the engine keeps the place the track gives it along its length
    r[0] = 10 * ((cx - x0) * ax0 + (cy - y0) * ay0);
    setRow(jac[0], 10 * ax0, 10 * ay0, 0, 0, 0, 0);
    // the drawbar: the engine's coupling point (half the gap behind its rear end) and the tender's
    // (half the gap ahead of its front) are one
    r[1] = K * (cx - sgn * ax * de - (tx + sgn * bx * dt));
    r[2] = K * (cy - sgn * ay * de - (ty + sgn * by * dt));
    setRow(jac[1], K, 0, K * sgn * de * ay, -K, 0, K * sgn * dt * by);
    setRow(jac[2], 0, K, -K * sgn * de * ax, 0, -K, -K * sgn * dt * bx);
    let row = 3;
    for (const g of ge) {
      off(cx + ax * g.u, cy + ay * g.u, g);
      r[row] = g.w * o.d;
      setRow(jac[row], g.w * o.nx, g.w * o.ny, g.w * (-ay * o.nx + ax * o.ny) * g.u, 0, 0, 0);
      row++;
    }
    for (const g of gt) {
      off(tx + bx * g.u, ty + by * g.u, g);
      r[row] = g.w * o.d;
      setRow(jac[row], 0, 0, 0, g.w * o.nx, g.w * o.ny, g.w * (-by * o.nx + bx * o.ny) * g.u);
      row++;
    }
  };
  const A = FIT_A;
  for (let it = 0; it < 16; it++) {
    residuals();
    // a body that stands on two groups keeps its pose
    for (let q = 0; q < n; q++) {
      if (fixE) jac[q].fill(0, 0, 3);
      if (fixT) jac[q].fill(0, 3, 6);
    }
    // Gauss-Newton step: (JᵀJ) δ = −Jᵀr
    for (let a = 0; a < N; a++) {
      for (let b = 0; b < N; b++) {
        let s = 0;
        for (let q = 0; q < n; q++) s += jac[q][a] * jac[q][b];
        A[a][b] = s + (a === b ? 1e-9 : 0);
      }
      let s = 0;
      for (let q = 0; q < n; q++) s += jac[q][a] * r[q];
      A[a][N] = -s;
    }
    for (let c = 0; c < N; c++) {
      let piv = c;
      for (let q = c + 1; q < N; q++) if (Math.abs(A[q][c]) > Math.abs(A[piv][c])) piv = q;
      const swap = A[c];
      A[c] = A[piv];
      A[piv] = swap;
      if (Math.abs(A[c][c]) < 1e-14) return;
      for (let q = 0; q < N; q++) {
        if (q === c) continue;
        const f = A[q][c] / A[c][c];
        for (let w = c; w <= N; w++) A[q][w] -= f * A[c][w];
      }
    }
    let step = 0;
    for (let c = 0; c < N; c++) {
      const d = Math.max(-0.2, Math.min(0.2, A[c][N] / A[c][c]));
      p[c] += d;
      step = Math.max(step, Math.abs(d));
    }
    if (step < 1e-10) break;
  }
  E.x = p[0];
  E.y = p[1];
  E.angle = p[2];
  T.x = p[3];
  T.y = p[4];
  T.angle = p[5];
  if (!fixE) reseat(pl, se, E, ge, fronts[0], reversed);
  if (!fixT) reseat(pl, st, T, gt, fronts[1], reversed);
}

/**
 * Put a moved pinned segment's trucks back on the rail beside their sockets, and measure again how
 * far its fixed axles stand off the rail.
 */
function reseat(
  pl: Polyline,
  s: SegmentSpec,
  pose: SegmentPose,
  groups: { u: number; arc: number }[],
  front: number,
  reversed: boolean,
  only?: (k: number) => boolean,
) {
  const ax = Math.cos(pose.angle),
    ay = Math.sin(pose.angle);
  const back = reversed !== !!s.mirror;
  const nr = s.rigid?.length ?? 0;
  pose.wheelGap = 0;
  if (nr >= 2)
    for (let k = 0; k < nr; k++) {
      const u = groups[k].u;
      PT_S.x = pose.x + ax * u;
      PT_S.y = pose.y + ay * u;
      pl.nearestInto(PT_S, groups[k].arc, 0.6, PT_N);
      pose.wheelGap = Math.max(pose.wheelGap, hypot2(PT_N.x - PT_S.x, PT_N.y - PT_S.y));
    }
  // pose.bogies are in track order; the groups list the pivots in spec order after the axles
  const at = s.at ?? [];
  const order = at.map((t, k) => ({ t: back ? s.L - t : t, k })).sort((a, b) => a.t - b.t);
  order.forEach(({ t, k }, i) => {
    const b = pose.bogies[i];
    if (!b || (only && !only(k))) return;
    const u = s.L / 2 - t;
    PT_S.x = pose.x + ax * u;
    PT_S.y = pose.y + ay * u;
    const arc = pl.nearestInto(PT_S, groups[nr + k]?.arc ?? front - t, 0.6, PT_N);
    const { x, y, angle } = truckStandInto(pl, arc, s.half?.[k] ?? 0, STOOD);
    const rx = x - PT_S.x,
      ry = y - PT_S.y;
    b.x = b.drawX = x;
    b.y = b.drawY = y;
    b.angle = angle;
    b.foreAft = Math.abs(rx * ax + ry * ay);
    b.lateral = Math.abs(-rx * ay + ry * ax);
  });
}

export interface ConsistPoses {
  /** every vehicle's pose, in car order (loco first) whichever way the train runs */
  vehiclePoses: VehiclePose[];
  /** the same, as the plain centre poses */
  poses: { x: number; y: number; heading: number }[];
}

/**
 * Pose a whole consist on its trail (`lens[i]`: the length from trail point i - 1 to i), the head's
 * front at the trail's end. A reversed train runs with its last vehicle first.
 */
export function poseConsist(
  trail: readonly Vec2[],
  lens: ArrayLike<number>,
  specs: VehicleSpec[],
  reversed: boolean,
): ConsistPoses {
  const n = specs.length;
  // the head's front is the trail's end; vehicle `i` of the running order stands `fronts[i]` behind
  const pl = POSED;
  pl.reset(trail, lens);
  const total = pl.length;
  const vposes: VehiclePose[] = new Array(n);
  const poses: ConsistPoses['poses'] = new Array(n);
  let behind = 0;
  for (let k = 0; k < n; k++) {
    // a reversed train runs with its last vehicle first; the arrays stay in car order
    const car = reversed ? n - 1 - k : k;
    const spec = specs[car];
    const v = poseVehicle(pl, total - behind, spec, reversed);
    behind += spec.L + COUPLER_GAP;
    vposes[car] = v;
    poses[car] = { x: v.x, y: v.y, heading: v.heading };
  }
  return { vehiclePoses: vposes, poses };
}
/**
 * The `poses` of `poseConsist` alone: every vehicle's centre on the track, in car order, without
 * the segments and bogies, which cost many times as much to work out.
 */
export function consistCentres(
  trail: readonly Vec2[],
  lens: ArrayLike<number>,
  specs: VehicleSpec[],
  reversed: boolean,
): ConsistPoses['poses'] {
  const n = specs.length;
  const pl = POSED;
  pl.reset(trail, lens);
  const total = pl.length;
  const poses: ConsistPoses['poses'] = new Array(n);
  let behind = 0;
  for (let k = 0; k < n; k++) {
    const car = reversed ? n - 1 - k : k;
    poses[car] = vehicleCentre(pl, total - behind, specs[car].L);
    behind += specs[car].L + COUPLER_GAP;
  }
  return poses;
}
/** the polyline `poseConsist` and `consistCentres` lay the trail on, kept between calls */
const POSED = new Polyline([]);

/** Front arc offsets of every vehicle behind the head (vehicle 0's front is at 0). */
export function vehicleFronts(lengths: number[]): number[] {
  const out: number[] = [];
  let a = 0;
  for (let i = 0; i < lengths.length; i++) {
    out.push(a);
    a += lengths[i] + COUPLER_GAP;
  }
  return out;
}
export function consistLength(lengths: number[]) {
  return lengths.reduce((a, b) => a + b, 0) + Math.max(0, lengths.length - 1) * COUPLER_GAP;
}

// ------------------------------------------------------------------ facings

export const FACINGS = 48;
const STEP = (Math.PI * 2) / FACINGS;
/** Nearest of the 48 facings (7.5° apart) for a tile-space heading. */
export function facingOf(angle: number): number {
  const a = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(a / STEP) % FACINGS;
}
export function facingAngle(f: number) {
  return f * STEP;
}
/** The drawn facing whose horizontal mirror shows facing f (the reflection tx ↔ ty maps heading θ to 90° − θ). */
export function mirrorFacing(f: number) {
  return (((FACINGS / 4 - f) % FACINGS) + FACINGS) % FACINGS;
}
/** Facings drawn by the generators: the smaller member of each mirror pair; the rest are mirrored at draw time. */
export const DRAWN_FACINGS = new Set(
  Array.from({ length: FACINGS }, (_, f) => f).filter((f) => f <= mirrorFacing(f)),
);
/**
 * Share of the residual angle applied as a runtime rotation. A flattened isometric sprite cannot
 * be turned without its verticals leaning, so only part of the remainder is applied; with 48
 * facings the step is 7.5° and the lean stays under a few degrees.
 */
export const ROTATION_SHARE = 0.5;
/** Angle a tile-space heading makes on screen (2:1 projection, y down). */
export function screenAngle(angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return Math.atan2((c + s) * 0.5, c - s);
}
/** Screen pixels a height of one tile side spans (slope.ts UP_PX, terrainRelief's TILE_SIDE_PX). */
export const UP_TILE_PX = (32 * Math.SQRT2 * Math.sqrt(3)) / 2;

/**
 * The box a drawn part fills, for swinging its picture between two facings: tiles from the part's
 * anchor on the rail. `u0`..`u1` along the heading (rear end, front end), `w` half its width, `h`
 * its height over the rail.
 */
export interface PartBox {
  u0: number;
  u1: number;
  w: number;
  h: number;
}

/** A swing mesh: six fans of seven points (each of the box's three seen faces in two halves). */
export const SWING_FAN = 7;
export const SWING_FANS = 6;
export const SWING_VERTS = SWING_FANS * SWING_FAN;
/**
 * Sines of the angle between a face's two edges on the screen: below the first the face counts as
 * seen edge on, from the second up it is swung as itself (fifteen and thirty degrees off its edge).
 */
export const SWING_EDGE_ON = [0.26, 0.5] as const;

const polyA = new Float64Array(16),
  polyB = new Float64Array(16);

/** Keeps the part of a convex polygon (n points in `src`) where k·cross(e, p − j) ≥ 0. */
function clipHalf(
  src: Float64Array,
  n: number,
  dst: Float64Array,
  jx: number,
  jy: number,
  ex: number,
  ey: number,
  k: number,
) {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const ax = src[2 * i],
      ay = src[2 * i + 1],
      bx = src[2 * ((i + 1) % n)],
      by = src[2 * ((i + 1) % n) + 1],
      da = k * (ex * (ay - jy) - ey * (ax - jx)),
      db = k * (ex * (by - jy) - ey * (bx - jx));
    if (da >= 0) {
      dst[2 * m] = ax;
      dst[2 * m + 1] = ay;
      m++;
    }
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      dst[2 * m] = ax + (bx - ax) * t;
      dst[2 * m + 1] = ay + (by - ay) * t;
      m++;
    }
  }
  return m;
}

/**
 * The picture of a part drawn for heading `drawn`, swung to the heading `angle` a few degrees off.
 *
 * A flat picture cannot be turned as a whole: turned on the screen its uprights lean, sheared along
 * its length its width breathes with every degree. What turns is a box. A camera sees three faces of
 * it (top, near side, near end), each flat, and each face's picture goes to the same face seen at
 * the true heading by a map of its own: the side keeps its uprights, the top turns like a footprint,
 * the end swings across. The three maps agree along the box's edges, so the picture does not tear,
 * and each runs on past its face over what is drawn beyond it (a chimney, a buffer, the wheels).
 *
 * Each face fills the angle between two of the three edges that meet at the box's near top corner,
 * and is drawn in two halves either side of that angle's middle line. A face seen nearly edge on
 * (its two edges almost in one line) has next to no picture of its own, and its map would fling what
 * is drawn beside the box far off: there the middle line stays as it is drawn, and the halves only
 * follow the edges they share with the other faces (SWING_EDGE_ON).
 *
 * `rect` is the sprite as it is shown: left, top, right, bottom in pixels from its anchor (the rail
 * point under the part). Writes `SWING_VERTS` points to `src` (where each is in the picture) and `dst`
 * (where it is drawn), x and y interleaved: `SWING_FANS` fans of `SWING_FAN`, a fan's unused points
 * repeating its last. Exact for every point of the box's three seen faces.
 */
export function swingMesh(
  box: PartBox,
  drawn: number,
  angle: number,
  rect: readonly [number, number, number, number],
  src: Float32Array,
  dst: Float32Array,
) {
  const c0 = Math.cos(drawn),
    s0 = Math.sin(drawn),
    c1 = Math.cos(angle),
    s1 = Math.sin(angle);
  // the corner the three seen faces share: top, near end, near side (near: lower on the screen)
  const un = c0 + s0 >= 0 ? box.u1 : box.u0,
    uf = c0 + s0 >= 0 ? box.u0 : box.u1,
    wn = c0 - s0 >= 0 ? box.w : -box.w,
    du = uf - un,
    up = box.h * UP_TILE_PX;
  // where that corner is drawn, and where it belongs
  const jx = 32 * (un * (c0 - s0) - wn * (s0 + c0)),
    jy = 16 * (un * (c0 + s0) + wn * (c0 - s0)) - up,
    kx = 32 * (un * (c1 - s1) - wn * (s1 + c1)),
    ky = 16 * (un * (c1 + s1) + wn * (c1 - s1)) - up;
  // the three edges from it: along the body to the far end, across to the far side, down to the rail;
  // as drawn (x, y) and as they belong (x, y)
  const E = [
    [32 * du * (c0 - s0), 16 * du * (c0 + s0), 32 * du * (c1 - s1), 16 * du * (c1 + s1)],
    [64 * wn * (s0 + c0), -32 * wn * (c0 - s0), 64 * wn * (s1 + c1), -32 * wn * (c1 - s1)],
    [0, up, 0, up],
  ];
  // faces: top (far end, far side), near side (far end, down), near end (far side, down); each
  // with the edge it does not touch
  const FACES = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 2, 0],
  ];
  for (let face = 0; face < 3; face++) {
    const e1 = E[FACES[face][0]],
      e2 = E[FACES[face][1]],
      e3 = E[FACES[face][2]],
      l1 = hypot2(e1[0], e1[1]),
      l2 = hypot2(e2[0], e2[1]),
      turn = e1[0] * e2[1] - e1[1] * e2[0],
      sine = l1 > 0 && l2 > 0 ? turn / (l1 * l2) : 0,
      cosine = l1 > 0 && l2 > 0 ? (e1[0] * e2[0] + e1[1] * e2[1]) / (l1 * l2) : -1;
    // the middle line of the face's angle, as long as the shorter edge; where the edges run in one
    // line it stands square to them, away from the third edge
    let mx = l1 > 0 && l2 > 0 ? e1[0] / l1 + e2[0] / l2 : 0,
      my = l1 > 0 && l2 > 0 ? e1[1] / l1 + e2[1] / l2 : 0,
      ml = hypot2(mx, my);
    if (ml < 1e-4) {
      mx = -e1[1];
      my = e1[0];
      if (mx * e3[0] + my * e3[1] > 0) {
        mx = -mx;
        my = -my;
      }
      ml = hypot2(mx, my);
    }
    const len = Math.max(1, Math.min(l1, l2));
    mx = (mx / (ml || 1)) * len;
    my = (my / (ml || 1)) * len;
    // where the face's own map takes that line, and how far the face is trusted with it: fully when
    // it is seen thirty degrees or more off its edge, not at all within fifteen
    const trust =
      cosine > 0
        ? 1
        : Math.min(
            1,
            Math.max(
              0,
              (Math.abs(sine) - SWING_EDGE_ON[0]) / (SWING_EDGE_ON[1] - SWING_EDGE_ON[0]),
            ),
          );
    let nx = mx,
      ny = my;
    if (trust > 0) {
      const a = (mx * e2[1] - my * e2[0]) / turn,
        b = (e1[0] * my - e1[1] * mx) / turn;
      nx = mx + trust * (a * e1[2] + b * e2[2] - mx);
      ny = my + trust * (a * e1[3] + b * e2[3] - my);
    }
    for (let half = 0; half < 2; half++) {
      // this half's two edges, as drawn and as they belong
      const ax = half ? mx : e1[0],
        ay = half ? my : e1[1],
        bx = half ? e2[0] : mx,
        by = half ? e2[1] : my,
        ax1 = half ? nx : e1[2],
        ay1 = half ? ny : e1[3],
        bx1 = half ? e2[2] : nx,
        by1 = half ? e2[3] : ny,
        det = ax * by - ay * bx,
        base = (face * 2 + half) * SWING_FAN * 2;
      let n = 0;
      if (Math.abs(det) > 1e-9) {
        const k = det > 0 ? 1 : -1;
        polyA[0] = rect[0];
        polyA[1] = rect[1];
        polyA[2] = rect[2];
        polyA[3] = rect[1];
        polyA[4] = rect[2];
        polyA[5] = rect[3];
        polyA[6] = rect[0];
        polyA[7] = rect[3];
        n = clipHalf(polyA, 4, polyB, jx, jy, ax, ay, k);
        n = clipHalf(polyB, n, polyA, jx, jy, bx, by, -k);
      }
      for (let i = 0; i < SWING_FAN; i++) {
        const at = base + 2 * i;
        if (n < 3) {
          // nothing of the picture lies here
          src[at] = src[at + 1] = dst[at] = dst[at + 1] = 0;
          continue;
        }
        const p = Math.min(i, n - 1),
          qx = polyA[2 * p] - jx,
          qy = polyA[2 * p + 1] - jy,
          a = (qx * by - qy * bx) / det,
          b = (ax * qy - ay * qx) / det;
        src[at] = polyA[2 * p];
        src[at + 1] = polyA[2 * p + 1];
        dst[at] = kx + a * ax1 + b * bx1;
        dst[at + 1] = ky + a * ay1 + b * by1;
      }
    }
  }
}
/** Runtime rotation that turns the sprite drawn for facing f into the exact heading. */
export function residualRotation(angle: number, f: number) {
  let d = screenAngle(angle) - screenAngle(facingAngle(f));
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
