import { AtlasBuilder, nextFrame, type AtlasImage } from '../engine/atlas';
import type { Vec2 } from '../engine/iso';
import { hash2 } from '../engine/rng';
import {
  facingSwitch,
  joinSpan,
  linkPoints,
  unitDef,
  unitIconPaths,
  unitRailPaths,
  type SwitchForm,
  type UnitKind,
} from '../world/trackGeom';
import {
  TRACK_CLASSES,
  TRACK_ITEMS,
  SWITCH3_ITEMS,
  WORN_STRAIGHTS,
  CLASS_N,
  formTag,
  itemKey,
  isUnitKind,
  pieceLinks,
  rotationCount,
  wornFrame,
  type TrackClass,
  type TrackItem,
} from '../world/track';
import type { WearState } from '../sim/wear';
import { TUBE_AXIS, TUBE_R, tubePainter, tubeUnheld, underTube } from './tubeArt';
import { PAL, css, mix, shade, type RGB } from './palette';
import {
  NO_MATERIALS,
  drawSprite,
  drawStrip,
  type MaterialImage,
  type TrackMaterials,
} from './trackMaterials';

const R = 4,
  W = 72,
  H = 44,
  OX = 36,
  OY = 20;
/**
 * One rail line on a frame. A line the frame holds whole lays its sleepers over its own length.
 * `run` is for a line that is only part of a longer one drawn in several parts: `start` is the
 * distance along the whole run at which this part begins, `length` the whole run's length and
 * `cls` the line whose spacing the whole run takes, so the sleepers keep one pitch across the parts.
 */
export type RailPath = {
  points: Vec2[];
  cls: TrackClass;
  run?: { start: number; length: number; cls: TrackClass };
};
/**
 * Per line: each rail's offset from the centre line, half a sleeper's length, sleeper spacing,
 * ballast shoulder and colours, sleeper colours, rail line widths and colours. Narrow Gauge puts
 * its rails half as far apart on short, closely spaced timber sleepers laid straight on the
 * ground, with no ballast, like a forest or mine line. Branch Line lies on timber in warm stone;
 * Main Line on concrete sleepers in a wider, cleaner bed; Trunk Line has heavier, darker rail on
 * wide concrete sleepers in deep dark basalt.
 */
interface LineStyle {
  rail: number;
  sleeper: number;
  step: number;
  shoulder: number;
  /** a bed of ballast under the sleepers */
  bed: boolean;
  /** the bed's fill, then its stones: light, dark and the rest */
  ballast: [string, string, string, string];
  tie: string;
  tieHi: string;
  widths: [number, number, number];
  /** the rail's foot, web and head (`RAIL_LINES`) */
  railColors: [string, string, string];
  /** a line held high over the ground (the Hyperloop Tube, `tubeArt.ts`): on the ground it leaves
   * only its shadow */
  raised?: boolean;
  /** a line that runs on a concrete beam on posts (the Maglev Guideway): drawn standing, no bed */
  beam?: Beam;
}
/** A guideway beam's section, in tiles: a slab on a narrower web, on posts. */
export interface Beam {
  /** the running surface's height over the ground */
  top: number;
  /** half the flange's width, and its thickness */
  half: number;
  flange: number;
  /** half the web's width, and its depth under the flange */
  webHalf: number;
  web: number;
  /** half the low ledge's width under the web, and its depth */
  ledgeHalf: number;
  ledge: number;
  /** each kerb's width, and how far it stands over the running surface */
  kerb: number;
  kerbUp: number;
  /** half a post's side; half its cap across the line and the cap's depth */
  post: number;
  cap: number;
  capDepth: number;
}
/**
 * The Maglev Guideway's beam. The Maglev Depot's model carries the same section through its gates
 * (renders/building-models/maglev_depot), so the two meet: change both together.
 */
export const MAGLEV_BEAM: Beam = {
  top: 0.56,
  half: 0.27,
  flange: 0.1,
  webHalf: 0.14,
  web: 0.2,
  ledgeHalf: 0.18,
  ledge: 0.05,
  kerb: 0.06,
  kerbUp: 0.04,
  post: 0.1,
  cap: 0.17,
  capDepth: 0.06,
};
/** How high over the ground a train rides a beam, in tiles: the beam's top less the skirts' depth. */
export const BEAM_RIDE = MAGLEV_BEAM.top - 0.13;
/** Does this line run on a beam over the ground (no bed, no sleepers, a taller frame)? */
export const onBeam = (cls: TrackClass) => !!STYLE[cls].beam;
/** Does a piece carry such a line, under a tube or over a railway as well as alone? */
export const carriesBeam = (p: { cls: TrackClass; cls2?: TrackClass } | null | undefined) =>
  !!p && (onBeam(p.cls) || (!!p.cls2 && onBeam(p.cls2)));
/** Screen px of one tile of height, in the game's 2:1 projection. */
const UP = 39.19;
/** Room over a frame's tile for a beam that stands on it, in world px. */
const BEAM_ROOM = 26;
/** The same for the tube's whole picture, and where its shadow falls, in tiles off the line. */
const TUBE_ROOM = Math.ceil((TUBE_AXIS + TUBE_R * 1.1) * UP) + 2,
  TUBE_FALL = { x: 0.26, y: 0.04 };
const RAIL_STEEL: LineStyle['railColors'] = ['#4c4940', '#8a8576', '#f4ecd0'];
const BRANCH: LineStyle = {
  rail: 0.16,
  sleeper: 0.235,
  step: 0.14,
  shoulder: 0.29,
  bed: true,
  ballast: ['#827b69', '#a99c82', '#6f695b', '#918570'],
  tie: '#65472f',
  tieHi: '#8f6e48',
  widths: [1.25, 0.95, 0.75],
  railColors: RAIL_STEEL,
};
const STYLE: Record<TrackClass, LineStyle> = {
  branch: BRANCH,
  main: {
    ...BRANCH,
    shoulder: 0.35,
    // pale cool granite chips: clearly lighter than Branch's warm stone, far lighter than Trunk
    ballast: ['#a9aaa7', '#d0d2ce', '#8b8d8a', '#babcb8'],
    tie: '#b6b2a7',
    tieHi: '#cfcbc0',
  },
  trunk: {
    ...BRANCH,
    sleeper: 0.255,
    shoulder: 0.38,
    // near-black basalt with darker concrete: the darkest bed of all
    ballast: ['#3c3b3a', '#5a5855', '#2a2a29', '#474644'],
    tie: '#8e8b83',
    tieHi: '#aeaba2',
    widths: [1.5, 1.15, 0.85],
    railColors: ['#35332e', '#6f6b61', '#ece2c4'],
  },
  // a pale concrete guideway: no ballast, close stator plates, two guide rails
  maglev: {
    ...BRANCH,
    shoulder: 0.3,
    ballast: ['#b8bcbd', '#c9cdce', '#a9adae', '#bfc3c4'],
    tie: '#a4aaac',
    tieHi: '#b4babc',
    widths: [1.1, 0.85, 0.7],
    railColors: ['#59646a', '#7c8a91', '#e4f3f8'],
    beam: MAGLEV_BEAM,
  },
  // the tube has rails and a bed of its own nowhere: only the fields every line has are Branch's
  hyperloop: { ...BRANCH, raised: true },
  narrow: {
    rail: 0.08,
    sleeper: 0.14,
    step: 0.115,
    shoulder: 0.19,
    bed: false,
    ballast: BRANCH.ballast,
    tie: '#5c3f2a',
    tieHi: '#7f603f',
    widths: [0.95, 0.72, 0.6],
    railColors: RAIL_STEEL,
  },
};

const perClass = <T>(pick: (style: (typeof STYLE)[TrackClass]) => T) =>
  Object.fromEntries(TRACK_CLASSES.map((c) => [c, pick(STYLE[c])])) as Record<TrackClass, T>;
/**
 * Where a guideway crosses a railway on the level the beam stops this far from the middle of the
 * tile on either side, in tiles: clear of the line's bed and of a train's body.
 */
export const beamGap = (cls: TrackClass) => Math.max(0.36, STYLE[cls].shoulder + 0.03);
/** Each rail's offset from the centre line, per class, in tiles: half the gauge. */
export const RAIL_OFFSET: Readonly<Record<TrackClass, number>> = perClass((s) => s.rail);
/** How far the ballast bed reaches from the centre line, per class, in tiles. */
export const BED_SHOULDER: Readonly<Record<TrackClass, number>> = perClass((s) => s.shoulder);

/** The lines a road crosses on the level (`LineDef.roadCrossing`). */
export const LEVEL_CROSSING_CLASSES = [
  'branch',
  'main',
  'narrow',
] as const satisfies readonly TrackClass[];
export type LevelCrossingClass = (typeof LEVEL_CROSSING_CLASSES)[number];
/** How far a level crossing's deck reaches past each rail, in tiles (item 18). */
export const LEVEL_CROSSING_MARGIN = 0.1;
/**
 * Half a level crossing deck's size across the track, in tiles from the centre line: 0.1 tile
 * outside each rail (0.26 Branch and Main, 0.18 Narrow), inside the line's ballast bed.
 */
export const LEVEL_CROSSING_ACROSS: Readonly<Record<LevelCrossingClass, number>> = {
  branch: RAIL_OFFSET.branch + LEVEL_CROSSING_MARGIN,
  main: RAIL_OFFSET.main + LEVEL_CROSSING_MARGIN,
  narrow: RAIL_OFFSET.narrow + LEVEL_CROSSING_MARGIN,
};
/** Half a level crossing deck's size along the track, in tiles: half the road's 0.32 (#329). */
export const LEVEL_CROSSING_ALONG = 0.16;
/**
 * The frame of the deck a road lays over `straight_<cls>_<rotation>`, anchored as that frame.
 * (`track/crossing_*` already names the track diamonds.)
 */
export const levelCrossingFrame = (cls: LevelCrossingClass, rotation: number) =>
  `track/level_crossing_${cls}_${rotation}`;

/** Length of a polyline, summed segment by segment in order. */
const pathLength = (points: Vec2[]) => {
  let sum = 0;
  for (let i = 1; i < points.length; i++)
    sum += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return sum;
};

/**
 * How the sleepers of one run of track of `length` tiles are spaced, given the class's nominal
 * `step`. The run holds a whole number of pitches, `pitch = length / round(length / step)`, and
 * the first and last sleeper sit half a pitch in from its ends. Two runs that meet at a tile edge
 * therefore leave `(pitch + pitch') / 2` between their nearest sleepers, one pitch to within the
 * difference of the two. The pitch strays from `step` by at most `step / (2 * count)`, and a run
 * shorter than a step still gets one sleeper.
 */
export function sleeperLayout(length: number, step: number) {
  if (!(length > 0) || !(step > 0)) return { count: 0, pitch: step, first: 0 };
  const count = Math.max(1, Math.round(length / step));
  const pitch = length / count;
  return { count, pitch, first: pitch / 2 };
}

/** The distance along a run of `length` tiles of each sleeper's centre, in order. */
export function sleeperPositions(length: number, step: number): number[] {
  const { count, pitch, first } = sleeperLayout(length, step);
  return Array.from({ length: count }, (_, i) => first + i * pitch);
}

/** A class's nominal sleeper spacing in tiles, shrunk a little (not below 3/4) on a small icon. */
export const sleeperStep = (cls: TrackClass, scale = 1) => STYLE[cls].step * Math.max(scale, 0.75);

/**
 * Where the sleepers of one rail line fall, as distances along `path.points`. A line that is a
 * part of a longer run takes the sleepers of the whole run that fall on it; a sleeper exactly on
 * the seam between two parts belongs to the later one.
 */
export function railSleepers(path: RailPath, scale = 1): number[] {
  const own = pathLength(path.points),
    start = path.run?.start ?? 0,
    length = path.run?.length ?? own,
    last = start + own >= length - 1e-9;
  return sleeperPositions(length, sleeperStep(path.run?.cls ?? path.cls, scale))
    .filter((d) => d >= start && (last || d < start + own))
    .map((d) => d - start);
}

/** Room over the tile in the frame being drawn, in world px: the tile's middle lies that much lower. */
let ROOM = 0;
/** What a frame that draws on a neighbouring tile has more on every side, in world px: a tile's step. */
const SPILL = { x: 32, y: 16 };
/** A tile beside the frame's own that it draws on as well, and how far in from the edge between them. */
export interface Spill extends Vec2 {
  deep: number;
}
const project = (p: Vec2) => ({ x: OX + (p.x - p.y) * 32, y: OY + ROOM + (p.x + p.y) * 16 });
/** The painted materials the frames are drawn with (`generateIllustratedTrackAtlas`). */
let MATERIALS: TrackMaterials = NO_MATERIALS;
/** How far the shoulder's solid paint reaches in under the bed's solid edge, in tiles. */
const EDGE_TUCK = 0.02;
/** Spacing of the places a tuft may grow along the track, and the share of them that get one. */
const TUFT_STEP = 0.07,
  TUFT_SHARE = 0.32;

/**
 * A worn state, and the one line whose frames are drawn in it (`generateIllustratedTrackAtlas`):
 * one of its pages (`wornPages`), or without `page` the whole set as one picture.
 */
export type WornState = Exclude<WearState, 'healthy'>;
export interface WornSet {
  line: TrackClass;
  state: WornState;
  page?: number;
}
/** What wear does to what is drawn here; the painted materials of the state carry the rest. */
interface WearLook {
  /** share of the sleepers gone, of those plus the ones broken in two, of all those plus askew */
  missing: number;
  broken: number;
  askew: number;
  /** how far the rails have rusted, 0 to 1 */
  rust: number;
  /** how far a rail strays from its line at most, in tiles, and the share of rails that part */
  bend: number;
  parted: number;
  /** share of the places a tuft may grow that get one */
  tufts: number;
  /** on a level crossing's deck: share of setts or boards gone, how far the rest are dirt, weeds */
  holes: number;
  dirt: number;
  weeds: number;
}
const WEAR_LOOK: Record<WornState, WearLook> = {
  degraded: {
    missing: 0.1,
    broken: 0,
    askew: 0,
    rust: 0.5,
    bend: 0,
    parted: 0,
    tufts: 0.45,
    holes: 0.06,
    dirt: 0.25,
    weeds: 2,
  },
  unusable: {
    missing: 0.28,
    broken: 0.5,
    askew: 0.8,
    rust: 0.8,
    bend: 0.045,
    parted: 0.45,
    tufts: 0.7,
    holes: 0.3,
    dirt: 0.45,
    weeds: 5,
  },
};
/** The look of the frames being drawn: null for sound track. */
let LOOK: WearLook | null = null;
/** How far along a rail its parted ends stand from the break, in tiles. */
const RAIL_BREAK = 0.05;
/** What a rail rusts to: its foot, web and head. */
const RUST: RGB[] = [
  [0x3a, 0x26, 0x18],
  [0x6f, 0x3f, 0x24],
  [0xa0, 0x68, 0x3f],
];
const rgbOf = (color: string): RGB => [
  parseInt(color.slice(1, 3), 16),
  parseInt(color.slice(3, 5), 16),
  parseInt(color.slice(5, 7), 16),
];
/** A rail's colours (`railColors`) under the rust of the look being drawn. */
const railTones = (colors: readonly string[]) =>
  LOOK ? colors.map((color, i) => css(mix(rgbOf(color), RUST[i], LOOK!.rust))) : colors;
/**
 * The rail `side` tiles off a line, as what it is in the look being drawn: one line on sound track;
 * on a worn piece that bends, bowed out of true between its ends, where it still meets the next
 * piece, and sometimes parted. Everything comes from `seed`, so the deck over a straight cuts the
 * same rail out of itself as the straight draws.
 */
function railParts(points: Vec2[], normals: Vec2[], side: number, seed: number): Vec2[][] {
  const bend = LOOK?.bend ?? 0;
  if (!bend) return [points.map((p, i) => offset(p, normals[i], side))];
  const which = side > 0 ? 0 : 1;
  const total = pathLength(points);
  const stray = (hash2(3 + 2 * which, 61, seed + 307) * 2 - 1) * bend;
  let walked = 0;
  const along = points.map((p, i) => {
    if (i) walked += segLen(points, i);
    return walked;
  });
  const rail = points.map((p, i) => {
    const bow = Math.sin((Math.PI * along[i]) / total) ** 2;
    return offset(p, normals[i], side + stray * bow);
  });
  if (hash2(7 + 2 * which, 67, seed + 331) >= LOOK!.parted) return [rail];
  const at = (0.25 + 0.5 * hash2(11 + 2 * which, 71, seed + 347)) * total;
  return [
    rail.filter((_, i) => along[i] < at - RAIL_BREAK),
    rail.filter((_, i) => along[i] > at + RAIL_BREAK),
  ];
}
const offset = (p: Vec2, n: Vec2, d: number) => ({ x: p.x + n.x * d, y: p.y + n.y * d });

/**
 * The three strokes of a rail, bottom to top: the dark foot dropped a little, the web, the lit
 * head raised a little. `width` indexes the line's `widths` and `railColors`, `dy` is in world px.
 */
const RAIL_LINES: { width: 0 | 1 | 2; dy: number }[] = [
  { width: 0, dy: 0.75 },
  { width: 1, dy: 0 },
  { width: 2, dy: -0.5 },
];

/**
 * The strokes a line's rail is drawn with, bottom to top, in world px: a bridge's timber deck lays
 * the same. Its head is a little narrower and dimmer than drawn here, as it comes out of the
 * frame's smoothed edges.
 */
export const railStrokes = (cls: TrackClass) =>
  RAIL_LINES.map(({ width, dy }) => {
    const [r, g, b] = rgbOf(STYLE[cls].railColors[width]);
    return {
      width: STYLE[cls].widths[width] * (width === 2 ? 0.72 : 1),
      color: width === 2 ? css([r * 0.955, g * 0.955, b * 0.955]) : STYLE[cls].railColors[width],
      dy,
    };
  });

/**
 * A canvas for one frame at R texels per world pixel, clipped to the tile's diamond, and helpers
 * that fill a polygon and stroke a line given in tile coordinates (the tile centre is the origin).
 * `spill` lists neighbouring tiles the frame draws on as well; the canvas then has half a tile more
 * on every side.
 */
function tileCanvas(room = 0, spill: readonly Spill[] = []) {
  const canvas = document.createElement('canvas');
  const more = spill.length ? SPILL : { x: 0, y: 0 };
  const w = (W + 2 * more.x) * R,
    h = (H + room + 2 * more.y) * R;
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.scale(R, R);
  if (spill.length) c.translate(more.x, more.y);
  ROOM = room;
  const polygon = (points: Vec2[], color: string) => {
    c.beginPath();
    points.forEach((p, i) => {
      const q = project(p);
      if (i) c.lineTo(q.x, q.y);
      else c.moveTo(q.x, q.y);
    });
    c.closePath();
    c.fillStyle = color;
    c.fill();
  };
  const line = (points: Vec2[], color: string, width: number, dy = 0) => {
    c.beginPath();
    points.forEach((p, i) => {
      const q = project(p);
      if (i) c.lineTo(q.x, q.y + dy);
      else c.moveTo(q.x, q.y + dy);
    });
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.stroke();
  };
  /** Draw only on the frame's own tiles from here on, up to `up` px over the ground. */
  const clip = (up: number) => {
    c.beginPath();
    const open = (x0: number, y0: number, x1: number, y1: number) => {
      const at = (x: number, y: number) => [OX + (x - y) * 32, OY + room + (x + y) * 16];
      const [top, right, low, left] = [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
      c.moveTo(top[0], top[1] - up - 0.3);
      c.lineTo(right[0] + 0.6, right[1] - up);
      c.lineTo(right[0] + 0.6, right[1]);
      c.lineTo(low[0], low[1] + 0.3);
      c.lineTo(left[0] - 0.6, left[1]);
      c.lineTo(left[0] - 0.6, left[1] - up);
      c.closePath();
    };
    open(-0.5, -0.5, 0.5, 0.5);
    // a neighbour as deep as the frame may draw on it, from the edge between the two
    for (const { x, y, deep } of spill)
      open(
        x < 0 ? -0.5 - deep : x * 0.5 - (y ? 0.5 : 0),
        y < 0 ? -0.5 - deep : y * 0.5 - (x ? 0.5 : 0),
        x > 0 ? 0.5 + deep : x * 0.5 + (y ? 0.5 : 0),
        y > 0 ? 0.5 + deep : y * 0.5 + (x ? 0.5 : 0),
      );
    c.clip();
  };
  // the tile's diamond, and with `room` everything that stands on it up to that height
  clip(room);
  return { canvas, c, polygon, line, clip, image: () => c.getImageData(0, 0, w, h) };
}

/** Half a support's size along the line under the end of a beam that stops at a railway, tiles. */
const END_PIER = 0.045;
/** The two pieces of a straight path that lie `gap` or more from its middle, each towards the gap. */
function stubs(points: Vec2[], gap: number): Vec2[][] {
  const a = points[0],
    b = points.at(-1)!,
    len = Math.hypot(b.x - a.x, b.y - a.y),
    d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len },
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return [
    [a, { x: mid.x - d.x * gap, y: mid.y - d.y * gap }],
    [b, { x: mid.x + d.x * gap, y: mid.y + d.y * gap }],
  ].sort((p, q) => p[0].x + p[0].y - q[0].x - q[0].y);
}
/** The path run on straight by `by` tiles at both ends, or at its first alone. */
function longer(points: Vec2[], by: number, first = false): Vec2[] {
  const on = (from: Vec2, to: Vec2) => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: to.x + ((to.x - from.x) / len) * by, y: to.y + ((to.y - from.y) / len) * by };
  };
  const from = [on(points[1], points[0]), ...points];
  return first ? from : [...from, on(points.at(-2)!, points.at(-1)!)];
}

/** The unit left-hand normal at each point of a path, from the chord between its neighbours. */
function railNormals(points: Vec2[]): Vec2[] {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)],
      b = points[Math.min(points.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  });
}

/**
 * The two rail lines of a path: the centre line pushed sideways by its class's `RAIL_OFFSET`
 * (times `scale`, for an icon drawn small), `left` on the negative side and `right` on the positive.
 */
export function railLines(
  path: Pick<RailPath, 'points' | 'cls'>,
  scale = 1,
): { left: Vec2[]; right: Vec2[] } {
  const normals = railNormals(path.points);
  const rail = STYLE[path.cls].rail;
  const push = (side: number) => path.points.map((p, i) => offset(p, normals[i], side));
  return { left: push(-rail * scale), right: push(rail * scale) };
}

/** `scale` shrinks the rails, sleepers and bed with the path: an icon of a piece drawn small. */
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** A colour between two hex colours. */
function between(a: string, b: string, t: number) {
  const x = hex(a),
    y = hex(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`;
}
/** How lit a standing face is whose outward normal is `o`: the light comes from the upper left. */
const faceLight = (o: Vec2) => (1 + (o.y - o.x) * 0.7071) / 2;
/** The guideway's concrete, as on the approved picture (renders/track-art/concept-863/w1-a1.png). */
const CONCRETE = {
  top: '#d6cfc5',
  kerb: '#e6e0d6',
  groove: '#9d978b',
  lit: '#b3aca3',
  shade: '#7f7c74',
  webLit: '#8f8b82',
  webShade: '#66635f',
  ledgeLit: '#a29d8f',
  end: '#cfc8bd',
  postLit: '#c2bcb2',
  postShade: '#8f8b84',
};

/**
 * A guideway beam standing over one line, as on the approved picture: square posts with a bracket
 * cap, a low ledge, the web, the wide flange and on it the running surface between two kerbs.
 * Only faces turned to the camera (which looks from +x, +y) are painted, lowest part first.
 */
/** How far `q` is from the line through `pts`. */
function distanceTo(pts: Vec2[], q: Vec2) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      t = Math.max(
        0,
        Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
      );
    best = Math.min(best, Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t));
  }
  return best;
}

/**
 * The beams of one frame, part by part over all of them: posts, sides, tops, kerbs. Where two
 * beams meet (a crossing, a switch) they are one slab: no side and no kerb runs inside the other.
 * Each part is held under its own height (`clip`), so the beam's far end shows nothing of what the
 * piece has behind it, which would lie on the next tile's deck.
 */
function drawBeam(
  c: CanvasRenderingContext2D,
  lines: { points: Vec2[]; normals: Vec2[]; cut?: boolean }[],
  beam: Beam,
  scale: number,
  clip: (up: number) => void,
  /** its posts stand in water */
  wet = false,
) {
  const parts = lines.map(({ points, normals, cut }, i) =>
    beamParts(
      c,
      points,
      normals,
      beam,
      scale,
      cut ? [] : lines.filter((_, j) => j !== i).map((l) => l.points),
      cut,
    ),
  );
  c.save();
  clip(beam.top * UP * scale);
  if (wet) for (const p of parts) p.rings();
  for (const p of parts) p.posts();
  if (wet) for (const p of parts) p.waterline();
  for (const part of ['lower', 'top'] as const) for (const p of parts) p[part]();
  c.restore();
  c.save();
  clip((beam.top + beam.kerbUp) * UP * scale);
  for (const [i, p] of parts.entries()) {
    p.kerbs();
    if (lines[i].cut) p.kerbEnds();
  }
  c.restore();
}

function beamParts(
  c: CanvasRenderingContext2D,
  points: Vec2[],
  normals: Vec2[],
  beam: Beam,
  scale: number,
  others: Vec2[][],
  cut = false,
  /** how much higher than on the ground the beam stands at a point of it, in world px */
  lift?: (p: Vec2) => number,
) {
  /** Inside another beam of the frame, nearer than `lim` to its middle. */
  const inside = (a: Vec2, b: Vec2, lim: number) => {
    const q = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return others.some((o) => distanceTo(o, q) < (lim - 0.01) * scale);
  };
  const at = (p: Vec2, z: number) => {
    const q = project(p);
    return { x: q.x, y: q.y - z * UP * scale - (lift ? lift(p) : 0) };
  };
  type P = { x: number; y: number };
  const fill = (pts: P[], color: string) => {
    c.beginPath();
    pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
    c.closePath();
    c.fillStyle = c.strokeStyle = color;
    c.lineWidth = 0.25;
    c.fill();
    c.stroke();
  };
  const zFlange = beam.top - beam.flange,
    zWeb = zFlange - beam.web,
    zPost = zWeb - beam.ledge;
  // posts: one for about every tile of the line
  const length = pathLength(points),
    count = Math.max(1, Math.round(length)),
    marks: { p: Vec2; n: Vec2 }[] = [];
  let walked = 0,
    k = 0;
  for (let i = 1; i < points.length && k < count; i++) {
    const len = segLen(points, i),
      want = ((k + 0.5) * length) / count;
    if (walked + len >= want) {
      const t = (want - walked) / (len || 1),
        a = points[i - 1],
        b = points[i];
      marks.push({ p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, n: normals[i] });
      k++;
    }
    walked += len;
  }
  /** A block round `p`: half sizes across and along the line, from z0 up to z1, its seen faces. */
  const block = (
    p: Vec2,
    n: Vec2,
    across: number,
    along: number,
    z0: number,
    z1: number,
    colour?: string,
  ) => {
    const t = { x: n.y, y: -n.x };
    const corner = (u: number, v: number) =>
      offset(offset(p, n, u * across * scale), t, v * along * scale);
    const faces: [Vec2, [number, number], [number, number]][] = [
      [n, [1, -1], [1, 1]],
      [{ x: -n.x, y: -n.y }, [-1, -1], [-1, 1]],
      [t, [-1, 1], [1, 1]],
      [{ x: -t.x, y: -t.y }, [-1, -1], [1, -1]],
    ];
    for (const [o, a, b] of faces) {
      if (o.x + o.y <= 0) continue;
      const p0 = corner(...a),
        p1 = corner(...b);
      fill(
        [at(p0, z0), at(p1, z0), at(p1, z1), at(p0, z1)],
        colour ?? between(CONCRETE.postShade, CONCRETE.postLit, faceLight(o)),
      );
    }
  };
  // a beam cut short of a railway: where it ends, which way that end looks, its support under it
  const end = points.at(-1)!,
    n = normals.at(-1)!,
    out = { x: n.y, y: -n.x };
  const posts = () => {
    if (cut) {
      const p = offset(end, out, -END_PIER * scale);
      block(p, n, beam.cap, END_PIER, 0, zPost);
      block(p, n, beam.half * 0.85, END_PIER, zPost - beam.capDepth, zPost);
      return;
    }
    for (const { p, n } of marks) {
      block(p, n, beam.post, beam.post, 0, zPost);
      block(p, n, beam.cap, beam.post, zPost - beam.capDepth, zPost);
    }
  };
  /** Where the posts come out of the water, and half their size across and along the line. */
  const feet = (): [Vec2, Vec2, number, number][] =>
    cut
      ? [[offset(end, out, -END_PIER * scale), n, beam.cap, END_PIER]]
      : marks.map(({ p, n }) => [p, n, beam.post, beam.post]);
  /** The ring of light water round each post. */
  const rings = () => {
    for (const [p] of feet()) {
      const q = at(p, 0);
      for (const [rx, colour, alpha] of [
        [8.6, '#cfe9e6', 0.35],
        [6.6, '#2f5f66', 0.45],
      ] as const) {
        c.globalAlpha = alpha;
        c.beginPath();
        c.ellipse(q.x, q.y, rx * scale, (rx * scale) / 2, 0, 0, Math.PI * 2);
        c.fillStyle = colour;
        c.fill();
      }
    }
    c.globalAlpha = 1;
  };
  /** The dark wet foot of each post. */
  const waterline = () => {
    c.globalAlpha = 0.55;
    for (const foot of feet()) block(...foot, 0, 0.07, '#6f7470');
    c.globalAlpha = 1;
  };
  /** The seen side of a strip `half` wide from z0 to z1 along the whole line. */
  const sides = (half: number, z0: number, z1: number, dark: string, light: string) => {
    for (const side of [-1, 1])
      for (let i = 1; i < points.length; i++) {
        const o = { x: normals[i].x * side, y: normals[i].y * side };
        if (o.x + o.y <= 0) continue;
        const a = offset(points[i - 1], normals[i - 1], side * half * scale),
          b = offset(points[i], normals[i], side * half * scale);
        if (inside(a, b, beam.half)) continue;
        fill([at(a, z0), at(b, z0), at(b, z1), at(a, z1)], between(dark, light, faceLight(o)));
      }
  };
  const lower = () => {
    sides(beam.ledgeHalf, zPost, zWeb, CONCRETE.webShade, CONCRETE.ledgeLit);
    // the ledge's narrow top, so that nothing shows between it and the web
    for (const side of [-1, 1])
      if ((normals[0].x + normals[0].y) * side > 0)
        strip(side * beam.webHalf, side * beam.ledgeHalf, zWeb, CONCRETE.ledgeLit);
    sides(beam.webHalf, zWeb, zFlange, CONCRETE.webShade, CONCRETE.webLit);
    sides(beam.half, zFlange, beam.top, CONCRETE.shade, CONCRETE.lit);
    if (!cut || out.x + out.y <= 0) return;
    // the clean end of the slab: its whole section, a shade darker down to the ledge
    for (const [half, z0, z1] of [
      [beam.ledgeHalf, zPost, zWeb],
      [beam.webHalf, zWeb, zFlange],
      [beam.half, zFlange, beam.top],
    ]) {
      const a = offset(end, n, -half * scale),
        b = offset(end, n, half * scale);
      fill(
        [at(a, z0), at(b, z0), at(b, z1), at(a, z1)],
        between(CONCRETE.shade, CONCRETE.end, faceLight(out) * (z1 === beam.top ? 1 : 0.55)),
      );
    }
  };
  const edge = (d: number, z: number) =>
    points.map((p, i) => at(offset(p, normals[i], d * scale), z));
  const strip = (d0: number, d1: number, z: number, color: string) =>
    fill([...edge(d0, z), ...edge(d1, z).reverse()], color);
  const top = () => strip(-beam.half, beam.half, beam.top, CONCRETE.top);
  // the two kerbs: their inner faces, then their tops, a little over the running surface
  const zKerb = beam.top + beam.kerbUp,
    inner = beam.half - beam.kerb;
  const kerbs = () => {
    for (const side of [-1, 1]) {
      const along = (d: number) => points.map((p, i) => offset(p, normals[i], side * d * scale));
      const out = along(beam.half),
        inn = along(inner),
        step = along(inner - beam.kerb);
      for (let i = 1; i < points.length; i++) {
        if (inside(out[i - 1], out[i], inner)) continue;
        // a kerb's inner face looks across the line, toward the other kerb
        const o = { x: -normals[i].x * side, y: -normals[i].y * side };
        if (o.x + o.y > 0)
          fill(
            [
              at(inn[i - 1], beam.top),
              at(inn[i], beam.top),
              at(inn[i], zKerb),
              at(inn[i - 1], zKerb),
            ],
            CONCRETE.groove,
          );
        if (o.x + o.y < 0)
          fill(
            [
              at(out[i - 1], beam.top),
              at(out[i], beam.top),
              at(out[i], zKerb),
              at(out[i - 1], zKerb),
            ],
            between(CONCRETE.shade, CONCRETE.lit, faceLight({ x: -o.x, y: -o.y })),
          );
        fill(
          [at(inn[i - 1], zKerb), at(inn[i], zKerb), at(out[i], zKerb), at(out[i - 1], zKerb)],
          CONCRETE.kerb,
        );
        // the step inside the kerb
        c.beginPath();
        const p0 = at(step[i - 1], beam.top),
          p1 = at(step[i], beam.top);
        c.moveTo(p0.x, p0.y);
        c.lineTo(p1.x, p1.y);
        c.strokeStyle = CONCRETE.groove;
        c.lineWidth = 0.3 * Math.max(scale, 0.75);
        c.stroke();
      }
    }
  };
  /** Where the beam ends facing the camera, the small ends of its kerbs over the slab's. */
  const kerbEnds = () => {
    if (out.x + out.y <= 0) return;
    for (const side of [-1, 1]) {
      const a = offset(end, n, side * inner * scale),
        b = offset(end, n, side * beam.half * scale);
      fill(
        [at(a, beam.top), at(b, beam.top), at(b, zKerb), at(a, zKerb)],
        between(CONCRETE.shade, CONCRETE.end, faceLight(out)),
      );
    }
  };
  /** Snow along both kerbs, drifted a little way in over the slab: the middle is swept clear. */
  const snow = () => {
    for (const side of [-1, 1]) {
      const drift = (i: number) => {
        const p = points[i],
          k = Math.sin((p.x + p.y) * 21) * 0.5 + Math.sin((p.x - p.y) * 13 + side) * 0.5;
        return inner - 0.05 - 0.025 * k;
      };
      for (let i = 1; i < points.length; i++) {
        const row = (d: (i: number) => number, z: number) => [
          at(offset(points[i - 1], normals[i - 1], side * d(i - 1) * scale), z),
          at(offset(points[i], normals[i], side * d(i) * scale), z),
        ];
        const q = [offset(points[i - 1], normals[i - 1], side * beam.half * scale)];
        if (inside(q[0], q[0], beam.half)) continue;
        const low = row(drift, beam.top),
          foot = row(() => inner, beam.top),
          lip = row(() => inner + 0.004, zKerb),
          rim = row(() => beam.half - 0.012, zKerb);
        fill([...low, ...foot.reverse()], '#e3eaf0');
        fill([...lip, ...rim.reverse()], '#ffffff');
      }
    }
  };
  return { posts, rings, waterline, lower, top, kerbs, kerbEnds, snow };
}

/**
 * The Maglev Guideway's beam over one tile, held off the ground on its way over a railway: along x
 * (`dir` 1) or y, with the tile's middle on the ground at (ox, oy) of `c`, and `lift` how much
 * higher than on the ground it stands at `t`, -0.5 to 0.5 along the tile, in world px.
 */
export function paintRaisedBeam(
  c: CanvasRenderingContext2D,
  dir: 0 | 1,
  ox: number,
  oy: number,
  lift: (t: number) => number,
  /** `end`: the guideway ends at the tile's edge towards the camera; `snow`: its snow alone */
  what: 'whole' | 'end' | 'snow' = 'whole',
) {
  ROOM = 0;
  c.save();
  c.translate(ox - OX, oy - OY);
  const points = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24 - 0.5;
      return dir ? { x: t, y: 0 } : { x: 0, y: t };
    }),
    normals = railNormals(points);
  const parts = beamParts(c, points, normals, MAGLEV_BEAM, 1, [], what === 'end', (p) => {
    // the far point of a side lies off the line: only how far along it is counts
    return lift(dir ? p.x : p.y);
  });
  if (what === 'snow') parts.snow();
  else {
    if (what === 'whole') {
      // the piece past its nearer end may lie under this one: what that one stands before is left out
      const { half, kerb, top, kerbUp, flange, web, ledge, ledgeHalf } = MAGLEV_BEAM,
        inner = half - kerb,
        rim = top + kerbUp,
        grade = (lift(0.5) - lift(0.46)) / 0.04,
        at = (t: number, across: number, z: number) => {
          const q = project(dir ? { x: t, y: across } : { x: across, y: t });
          return [q.x, q.y - z * UP - lift(0.5) - grade * (t - 0.5)] as const;
        };
      for (const [a, za, b, zb] of [
        // its side and kerb, the far kerb's inner face and the ledge, each from edge to edge
        [half, top - flange, half, rim],
        [half, rim, inner, rim],
        [-inner, top, -inner, rim],
        [ledgeHalf, top - flange - web - ledge, ledgeHalf, top - flange - web],
      ]) {
        c.beginPath();
        c.rect(-W, -4 * H, 3 * W, 8 * H);
        c.moveTo(...at(0.505, a, za));
        c.lineTo(...at(0.8, a, za));
        c.lineTo(...at(0.8, b, zb));
        c.lineTo(...at(0.505, b, zb));
        c.closePath();
        c.clip('evenodd');
      }
    }
    parts.lower();
    parts.top();
    parts.kerbs();
    if (what === 'end') parts.kerbEnds();
  }
  c.restore();
}

/**
 * The beam of a guideway along `points`, tiles from the origin of `c`, that stands `lifts` world px
 * higher at each than on the ground: a piece of a bridge, which may turn. `end`: the line stops at
 * the last of them; `snow`: its snow alone.
 */
export function paintBeamRun(
  c: CanvasRenderingContext2D,
  points: readonly Vec2[],
  lifts: readonly number[],
  what: 'whole' | 'end' | 'snow' = 'whole',
) {
  ROOM = 0;
  c.save();
  c.translate(-OX, -OY);
  const line = [...points],
    lift = (p: Vec2) => {
      let near = 0,
        best = Infinity;
      line.forEach((q, i) => {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < best) {
          best = d;
          near = i;
        }
      });
      return lifts[near];
    },
    parts = beamParts(c, line, railNormals(line), MAGLEV_BEAM, 1, [], what === 'end', lift);
  if (what === 'snow') parts.snow();
  else {
    parts.lower();
    parts.top();
    parts.kerbs();
    if (what === 'end') parts.kerbEnds();
  }
  c.restore();
}

/** A picture of its own for a tile of guideway on the ground, at `R` texels a world px. */
interface BeamOverlay {
  canvas: HTMLCanvasElement;
  resolution: number;
  /** the tile's middle in it, as a share of its size */
  anchor: Vec2;
}
/**
 * The end of a guideway that stops at the edge of its tile towards the camera, along x (`dir` 1) or
 * y: the face of the beam and the pier under it, laid over the tile's own picture.
 */
export function beamEnd(dir: 0 | 1, wet = false): BeamOverlay {
  const tile = tileCanvas(BEAM_ROOM),
    // the last stretch of the beam again, with its end
    points = [0.4, 0.5].map((t) => (dir ? { x: t, y: 0 } : { x: 0, y: t })),
    parts = beamParts(tile.c, points, railNormals(points), MAGLEV_BEAM, 1, [], true);
  if (wet) parts.rings();
  parts.posts();
  if (wet) parts.waterline();
  parts.lower();
  parts.top();
  parts.kerbs();
  parts.kerbEnds();
  return overlay(tile.canvas);
}
const overlay = (canvas: HTMLCanvasElement): BeamOverlay => ({
  canvas,
  resolution: R,
  anchor: { x: OX / W, y: (OY + BEAM_ROOM) / (H + BEAM_ROOM) },
});
/** The beam's centre lines on the tile whose track shows `frame`; none for another line's frame. */
export function beamLines(frame: string): Vec2[][] {
  const plain = /^track\/(straight|crossing)_maglev_(?:([a-z]+)_)?(\d)$/.exec(frame);
  if (plain) {
    const [, kind, second, rot] = plain,
      cls2 = second as TrackClass | undefined,
      paths = tilePaths({ kind: kind as TrackItem['kind'], cls: 'maglev', cls2 }, Number(rot));
    return paths.flatMap(({ points, cls }) =>
      cls !== 'maglev' ? [] : cls2 && cls2 !== 'maglev' ? stubs(points, beamGap(cls2)) : [points],
    );
  }
  const member = /^track\/(curve|switch3?)_maglev_(\d)(p|j\d+)?_m(\d+)$/.exec(frame);
  if (!member) return [];
  const [, kind, rot, tag, i] = member,
    form: SwitchForm = !tag ? 'turn' : tag === 'p' ? 'parallel' : `join${Number(tag.slice(1))}`,
    n = CLASS_N.maglev,
    own = unitDef(kind as UnitKind, n, Number(rot), form).members[Number(i)];
  return unitRailPaths(kind as UnitKind, n, Number(rot), form).map((pts) =>
    pts.map((q) => ({ x: q.x - own.dx, y: q.y - own.dy })),
  );
}
/**
 * The guideway of the tile whose track shows `frame` where it stands in water, laid over that: each
 * post with its waterline.
 */
export function beamInWater(frame: string): BeamOverlay | null {
  const lines = beamLines(frame);
  if (!lines.length) return null;
  const tile = tileCanvas(BEAM_ROOM);
  drawBeam(
    tile.c,
    lines.map((points) => ({ points, normals: railNormals(points) })),
    MAGLEV_BEAM,
    1,
    tile.clip,
    true,
  );
  return overlay(tile.canvas);
}
/** The snow on the guideway of the tile whose track shows `frame`; null where it carries none. */
export function beamSnow(frame: string): BeamOverlay | null {
  const lines = beamLines(frame);
  if (!lines.length) return null;
  const tile = tileCanvas(BEAM_ROOM);
  tile.clip((MAGLEV_BEAM.top + MAGLEV_BEAM.kerbUp) * UP);
  for (const [i, points] of lines.entries())
    beamParts(
      tile.c,
      points,
      railNormals(points),
      MAGLEV_BEAM,
      1,
      lines.filter((_, j) => j !== i),
    ).snow();
  return overlay(tile.canvas);
}

function draw(
  paths: RailPath[],
  seed: number,
  bridge = false,
  scale = 1,
  spill: readonly Spill[] = [],
  /** the direction of a tube to draw over it all, whole */
  tube?: 0 | 1,
  /** its tile has a pylon */
  held = true,
) {
  const standing = paths.some(({ cls }) => STYLE[cls].beam);
  const { c, polygon, line, clip, image } = tileCanvas(
    tube !== undefined ? TUBE_ROOM : standing ? BEAM_ROOM : 0,
    spill,
  );
  // on the level across a railway the beam stops short of the rails on both sides
  const rail = standing && paths.find(({ cls }) => !STYLE[cls].beam && !STYLE[cls].raised);
  const all = paths.flatMap(({ points, cls, run }) =>
    (rail && STYLE[cls].beam ? stubs(points, beamGap(rail.cls) * scale) : [points]).map((pts) => ({
      points: pts,
      cls,
      run,
      cut: !!rail && !!STYLE[cls].beam,
      normals: railNormals(pts),
    })),
  );
  // a beam's shadow lies on the ground of the frame's own tiles: over them stands the next tile's beam
  if (standing) {
    c.save();
    clip(0);
  }
  for (const { points, cls, cut } of all) {
    if (!STYLE[cls].beam) continue;
    // a beam's shadow falls a little to the lower right, away from the light
    const fall = { x: 0.2 * scale, y: 0.03 * scale };
    // it falls along the line too: longer at both ends, it leaves no gap at a tile's edge
    const run = longer(points, 0.25 * scale, cut),
      sides = railNormals(run);
    for (const [half, alpha] of [
      [0.26, 0.1],
      [0.2, 0.16],
    ]) {
      c.globalAlpha = alpha;
      polygon(
        [
          ...run.map((p, i) => offset(offset(p, sides[i], half * scale), fall, 1)),
          ...run.map((p, i) => offset(offset(p, sides[i], -half * scale), fall, 1)).reverse(),
        ],
        '#1c2a16',
      );
    }
    c.globalAlpha = 1;
  }
  if (standing) c.restore();
  const rows = all.filter(({ cls }) => !STYLE[cls].raised && !STYLE[cls].beam);
  // every road's shoulders before any road's bed: where two roads meet, no shoulder lies on a bed
  if (!bridge)
    for (const { points, normals, cls, run } of rows)
      if (MATERIALS.lines[cls]?.bed) paintedShoulders(c, points, normals, cls, run, scale);
  for (const { points, normals, cls, run } of rows) {
    const mat = bridge ? undefined : MATERIALS.lines[cls];
    if (mat?.bed) {
      paintedBed(c, points, normals, cls, run, seed, scale);
      continue;
    }
    if (!STYLE[cls].bed && !bridge) continue;
    const [, light, dark, rest] = STYLE[cls].ballast;
    const shoulder = STYLE[cls].shoulder * scale;
    for (const [extra, alpha] of bridge
      ? [[0, 1]]
      : [
          [0.06, 0.07],
          [0.035, 0.12],
          [0, 0.23],
          [-0.04, 0.35],
        ]) {
      c.globalAlpha = alpha;
      polygon(
        [
          ...points.map((p, i) => offset(p, normals[i], shoulder + extra)),
          ...points.map((p, i) => offset(p, normals[i], -shoulder - extra)).reverse(),
        ],
        bridge ? '#826446' : STYLE[cls].ballast[0],
      );
    }
    c.globalAlpha = 1;
    // Fine warm stone texture, with a quieter shoulder, instead of checkerboard one-pixel ballast.
    for (let i = 0; i < points.length; i++)
      for (let j = -8; j <= 8; j++) {
        const k = hash2(i, j, seed);
        c.globalAlpha = bridge ? 1 : 0.25 + 0.45 * (1 - Math.abs(j) / 9);
        const p = project(offset(points[i], normals[i], (j * shoulder) / 8));
        c.fillStyle = bridge
          ? k > 0.5
            ? '#997958'
            : '#72573e'
          : k > 0.72
            ? light
            : k < 0.28
              ? dark
              : rest;
        c.beginPath();
        c.ellipse(
          p.x + (k - 0.5) * 0.8,
          p.y,
          (bridge ? 0.9 : 0.3) + k * 0.32,
          0.18 + k * 0.14,
          0,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
  }
  for (const { points, normals, cls, run } of rows) {
    c.globalAlpha = 1;
    const base = STYLE[cls];
    const st = {
      ...base,
      rail: base.rail * scale,
      sleeper: base.sleeper * scale,
    };
    const sleepers = railSleepers({ points, cls, run }, scale);
    let distance = 0,
      k = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        len = Math.hypot(b.x - a.x, b.y - a.y);
      while (k < sleepers.length && sleepers[k] <= distance + len + 1e-9) {
        const t = Math.min(1, (sleepers[k] - distance) / (len || 1)),
          p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const n = normals[i],
          along = { x: n.y, y: -n.x },
          half = st.sleeper;
        const fate = hash2(k * 7 + 3, 41, seed + 211);
        if (LOOK && fate < LOOK.missing) {
          k++;
          continue;
        }
        const painted = MATERIALS.lines[cls]?.sleeper;
        if (painted && !bridge) {
          paintedSleeper(c, painted, cls, p, n, along, k, fate, seed, scale);
          k++;
          continue;
        }
        const corners = [
          offset(offset(p, n, -half), along, -0.028),
          offset(offset(p, n, half), along, -0.028),
          offset(offset(p, n, half), along, 0.028),
          offset(offset(p, n, -half), along, 0.028),
        ];
        polygon(corners, st.tie);
        line(corners.slice(0, 2), st.tieHi, 0.38, -0.22);
        for (const side of [-st.rail, st.rail]) {
          const q = project(offset(p, n, side));
          c.fillStyle = '#554f43';
          c.fillRect(q.x - 0.45, q.y - 0.35, 0.9, 0.7);
        }
        k++;
      }
      distance += len;
    }
  }
  // rails last, over every road's sleepers: where two roads meet, neither rail is cut
  for (const { points, normals, cls } of rows) {
    const st = STYLE[cls];
    const widths = st.widths.map((w) => w * Math.max(scale, 0.75));
    const tones = railTones(st.railColors);
    for (const side of [-st.rail * scale, st.rail * scale])
      for (const rail of railParts(points, normals, side, seed))
        for (const { width, dy } of RAIL_LINES) line(rail, tones[width], widths[width], dy);
  }
  // a beam stands over everything on the ground
  const standingLines = all.filter(({ cls }) => STYLE[cls].beam);
  if (standingLines.length)
    drawBeam(c, standingLines, STYLE[standingLines[0].cls].beam!, scale, clip);
  // the soft shadow of a raised line falls on whatever runs under it, a beam's top as well. Its
  // tiles meet along the line, so only how far it falls to the side counts
  for (const { points, cls } of all) {
    if (!STYLE[cls].raised) continue;
    const [a, b] = [points[0], points.at(-1)!],
      alongX = Math.abs(b.x - a.x) > Math.abs(b.y - a.y),
      beam = standingLines[0] && STYLE[standingLines[0].cls].beam,
      up = beam ? beam.top * UP : 0,
      reach = beam?.half ?? 0.5,
      held = (v: number) => Math.max(-reach, Math.min(reach, v));
    for (const [half, alpha] of [
      [0.24, 0.09],
      [0.18, 0.1],
      [0.12, 0.1],
    ]) {
      const corner = (p: Vec2, side: number) => {
        const q = project(
          alongX
            ? { x: held(p.x), y: TUBE_FALL.y + side * half }
            : { x: TUBE_FALL.x + side * half, y: held(p.y) },
        );
        return { x: q.x, y: q.y - up };
      };
      c.globalAlpha = alpha;
      c.beginPath();
      [corner(a, 1), corner(b, 1), corner(b, -1), corner(a, -1)].forEach((q, i) =>
        i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y),
      );
      c.closePath();
      c.fillStyle = '#1c2a16';
      c.fill();
    }
    c.globalAlpha = 1;
  }
  if (tube !== undefined) {
    const over = tubePainter(c, tube, OX, OY + ROOM),
      alone = held && !rows.length && !standingLines.length;
    if (alone) over.pylon(false);
    over.far(alone);
    over.near(alone);
  }
  return image();
}

/**
 * One painted sleeper at `p`. Sound or degraded it lies square and whole. On unusable track it is
 * one of the sheet's cells, and by `fate` lies askew or is broken in two with one half gone.
 */
function paintedSleeper(
  c: CanvasRenderingContext2D,
  painted: MaterialImage,
  cls: TrackClass,
  p: Vec2,
  n: Vec2,
  along: Vec2,
  k: number,
  fate: number,
  seed: number,
  scale: number,
) {
  const px = MATERIALS.pxPerTile;
  const pr = { ox: OX, oy: OY + ROOM };
  const cells = MATERIALS.lines[cls]?.sleeperCells ?? 1;
  const cell = painted.width / cells,
    wide = (cell / px) * scale,
    deep = (painted.height / px) * scale,
    from = cell * Math.floor(hash2(k * 3 + 2, 47, seed + 251) * cells);
  if (!LOOK || fate >= LOOK.askew) {
    drawSprite(c, pr, painted, p, along, n, wide, deep, from, cell);
    return;
  }
  const lean = hash2(k * 5 + 1, 43, seed + 233);
  const turn = (lean - 0.5) * 0.5,
    cos = Math.cos(turn),
    sin = Math.sin(turn);
  const across = { x: n.x * cos - n.y * sin, y: n.x * sin + n.y * cos };
  const length = { x: across.y, y: -across.x };
  if (fate >= LOOK.broken) {
    drawSprite(c, pr, painted, p, length, across, wide, deep, from, cell);
    return;
  }
  const end = lean < 0.5 ? -1 : 1;
  const at = offset(p, across, (end * wide) / 4);
  const half = end < 0 ? from : from + cell / 2;
  drawSprite(c, pr, painted, at, length, across, wide / 2, deep, half, cell / 2);
}

/**
 * Lays one painted strip along a road. Along the line it repeats a whole number of times over the
 * run, so every piece starts and ends on a repeat and meets the next one seamlessly.
 */
function paintedStrip(
  c: CanvasRenderingContext2D,
  points: Vec2[],
  normals: Vec2[],
  run: RailPath['run'],
  scale: number,
) {
  const px = MATERIALS.pxPerTile;
  const own = pathLength(points),
    start = run?.start ?? 0,
    length = run?.length ?? own;
  const stretch = Math.max(1, Math.round(length / scale)) / length;
  return (img: MaterialImage, from: number, to: number) => {
    // drawStrip starts its repeats at the start of `points`: shift them to the run's start
    const shift = (start * stretch * px) % img.width;
    drawStrip(
      c,
      { ox: OX, oy: OY + ROOM },
      img,
      points,
      normals,
      from,
      to,
      px,
      stretch,
      1.6,
      shift,
    );
  };
}

/**
 * The shoulder along both edges of a painted bed, its solid paint butted in under the bed's, so the
 * bed's own soft edge runs out over it instead of over the ground.
 */
function paintedShoulders(
  c: CanvasRenderingContext2D,
  points: Vec2[],
  normals: Vec2[],
  cls: TrackClass,
  run: RailPath['run'],
  scale: number,
) {
  const mat = MATERIALS.lines[cls]!;
  if (!mat.edge) return;
  const bed = mat.bed!;
  const px = MATERIALS.pxPerTile;
  const half = (bed.height / px / 2) * scale;
  const row = scale / px;
  const strip = paintedStrip(c, points, normals, run, scale);
  const [bedTop, bedBottom] = mat.solid?.bed ?? [0, bed.height - 1];
  const [, edgeInner] = mat.solid?.edge ?? [0, mat.edge.height - 1];
  const tuck = EDGE_TUCK * scale;
  const top = half - bedTop * row - tuck,
    bottom = half - (bedBottom + 1) * row + tuck;
  const reach = (edgeInner + 1) * row,
    depth = mat.edge.height * row;
  strip(mat.edge, top + reach, top + reach - depth);
  strip(mat.edge, bottom - reach, bottom - reach + depth);
}

/** The painted bed of one rail line: the ballast strip and, on lines that have them, grass tufts. */
function paintedBed(
  c: CanvasRenderingContext2D,
  points: Vec2[],
  normals: Vec2[],
  cls: TrackClass,
  run: RailPath['run'],
  seed: number,
  scale: number,
) {
  const mat = MATERIALS.lines[cls]!;
  const px = MATERIALS.pxPerTile;
  const pr = { ox: OX, oy: OY + ROOM };
  const own = pathLength(points),
    start = run?.start ?? 0;
  const bed = mat.bed!;
  const half = (bed.height / px / 2) * scale;
  paintedStrip(c, points, normals, run, scale)(bed, half, -half);
  if (!mat.tufts) return;
  const cells = Math.max(1, Math.floor(mat.tufts.width / mat.tufts.height));
  const cell = mat.tufts.height;
  const size = (cell / px) * scale;
  const sites = Math.floor(own / (TUFT_STEP * scale));
  let distance = 0,
    i = 1;
  for (let s = 0; s < sites; s++) {
    const d = (s + 0.5) * TUFT_STEP * scale;
    const k = hash2(Math.floor((start + d) * 100), 7, seed + 31);
    if (k > (LOOK?.tufts ?? TUFT_SHARE)) continue;
    while (i < points.length - 1 && distance + segLen(points, i) < d)
      distance += segLen(points, i++);
    const a = points[i - 1],
      b = points[i],
      t = (d - distance) / (segLen(points, i) || 1);
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const n = normals[i];
    const along = { x: n.y, y: -n.x };
    // narrow gauge and worn track grow grass anywhere across; branch line mostly in its shoulders
    const u = hash2(s, 11, seed + 53) * 2 - 1;
    const across =
      cls === 'narrow' || LOOK
        ? u * half * 0.95
        : Math.sign(u || 1) * half * (0.55 + 0.4 * Math.abs(u));
    const cellIndex = Math.floor(hash2(s, 17, seed + 71) * cells) % cells;
    drawSprite(
      c,
      pr,
      mat.tufts,
      offset(p, n, across),
      along,
      n,
      size,
      size,
      cellIndex * cell,
      cell,
    );
  }
}
const segLen = (points: Vec2[], i: number) =>
  Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);

/**
 * The rail lines of a piece that fits one tile, in tile coordinates (the tile centre is the
 * origin), as `generateIllustratedTrackAtlas` draws them.
 */
export function tilePaths(it: TrackItem, rotation: number): RailPath[] {
  const paths: RailPath[] = pieceLinks(it.kind, rotation).map((link, i) => ({
    points: linkPoints(link[0], link[1], 96),
    cls: it.kind === 'crossing' && i === 1 ? (it.cls2 ?? it.cls) : it.cls,
  }));
  return paths;
}

/**
 * The timber deck of a road over standard gauge: weathered oak baulks, warmer than the stone of the
 * bed and lighter than the sleepers, so that the deck reads on the line from afar. Base, lit, shadow.
 */
const BAULK: RGB[] = [
  mix(PAL.timber[1], PAL.furrow, 0.35),
  shade(mix(PAL.timber[1], PAL.stone[0], 0.3), 1.08),
  shade(PAL.timber[2], 1.02),
];
const BAULK_JOINT = shade(PAL.timber[2], 0.5);
/** The gravel a road is ramped up to the rails with, over the shoulder of the bed (roadPaint.ts). */
const RAMP: RGB = [176, 154, 116];
/** Packed earth, browner and darker than a dirt road: base, lit, shadow. */
const EARTH: RGB[] = [mix(PAL.furrow, PAL.hill[0], 0.5), PAL.hill[0], shade(PAL.furrow, 0.85)];
/** Weathered check planks, paler than the earth they lie in: base, lit, shadow. */
const PLANK: RGB[] = [
  mix(PAL.timber[1], PAL.stone[0], 0.4),
  mix(PAL.timber[1], PAL.stone[1], 0.55),
  shade(PAL.timber[2], 0.85),
];
/** The flangeway inside each rail, where the wheel flanges run: a narrow dark groove. */
const FLANGEWAY = mix(PAL.outline, PAL.sleeperDark, 0.45);
/** How much of the flangeway shows past the rail's own strokes, in tiles. */
const FLANGE = 0.013;

/** What each further picture of a worn straight adds to its seed. */
const VARIANT_SEED = 977;

/** The screen direction, in world px, of a step `d` in tile coordinates. */
const screen = (d: Vec2) => ({ x: (d.x - d.y) * 32, y: (d.x + d.y) * 16 });

/**
 * How squarely a face whose outward normal is `d` (tile coordinates) turns to the upper-left
 * light, from 1 (straight at it) to -1 (straight away).
 */
function towardLight(d: Vec2) {
  const s = screen(d);
  return -(s.x + s.y) / (Math.hypot(s.x, s.y) * Math.SQRT2);
}

/**
 * How far a straight rail of class `cls` running along `along` is painted from its centre line
 * towards `side` (a unit tile vector across the track), in tiles: the farthest any of its
 * strokes, `RAIL_LINES`, reaches once each is dropped or raised by its `dy`. The deck keeps clear
 * of it.
 */
export function railReach(cls: TrackClass, along: Vec2, side: Vec2) {
  const t = screen(along),
    d = screen(side),
    k = (d.x * t.x + d.y * t.y) / (t.x * t.x + t.y * t.y);
  // the part of `side` square to the rail on screen: world px per tile, and how much of it is down
  const p = { x: d.x - k * t.x, y: d.y - k * t.y },
    perTile = Math.hypot(p.x, p.y),
    down = p.y / perTile;
  const px = Math.max(
    ...RAIL_LINES.map(({ width, dy }) => STYLE[cls].widths[width] / 2 + dy * down),
  );
  return px / perTile;
}

/**
 * The deck a road lays over straight track of class `cls` at `rotation`, drawn on the straight's
 * own canvas so it lies exactly over that frame: `LEVEL_CROSSING_ACROSS` either side of the centre
 * line and `LEVEL_CROSSING_ALONG` either way along it, and the road's gravel ramped up to it over the
 * shoulders of the bed. Regular track gets timber baulks laid beside the rails, narrow
 * packed earth with timber check planks along both sides of each rail. Neither is laid within
 * `railReach` of a rail, and last the rails' own strokes are cut out of the deck, so the track's
 * railheads show through it. In a worn look the deck has gone to dirt and weeds, and some of its
 * boards are gone, showing the worn bed under them; `railSeed` is the seed of the straight
 * under it (`draw`), so the cut follows that straight's bent rails.
 */
function drawLevelCrossing(
  cls: LevelCrossingClass,
  rotation: number,
  seed: number,
  railSeed: number,
) {
  const { c, polygon, line, image } = tileCanvas();
  const [{ points }] = tilePaths({ kind: 'straight', cls }, rotation);
  const a = points[0],
    b = points[points.length - 1],
    length = Math.hypot(b.x - a.x, b.y - a.y);
  // along the track, and across it the way `draw` lays its rails
  const t = { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
    n = { x: -t.y, y: t.x },
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const at = (u: number, v: number) => offset(offset(mid, n, u), t, v);
  /** A block `u0..u1` across the track and `v0..v1` along it. */
  const quad = (u0: number, u1: number, v0: number, v1: number, color: RGB, alpha = 1) => {
    c.globalAlpha = alpha;
    polygon([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], css(color));
    c.globalAlpha = 1;
  };
  /** A block's rims `w` deep: lit on the face to the light, dark on the face away and below. */
  const rims = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    w: number,
    lit: RGB,
    dark: RGB,
    alpha = 1,
  ) => {
    const faces: [Vec2, number, number, number, number][] = [
      [n, u1 - w, u1, v0, v1],
      [{ x: -n.x, y: -n.y }, u0, u0 + w, v0, v1],
      [t, u0, u1, v1 - w, v1],
      [{ x: -t.x, y: -t.y }, u0, u1, v0, v0 + w],
    ];
    for (const [d, ...band] of faces) {
      const tone = towardLight(d);
      if (tone > 0.5) quad(...band, lit, alpha);
      else if (tone < -0.5) quad(...band, dark, alpha);
      // the lower face turned from the light: a quieter rim
      else if (screen(d).y > 0) quad(...band, dark, alpha * 0.5);
    }
  };
  const across = LEVEL_CROSSING_ACROSS[cls],
    along = LEVEL_CROSSING_ALONG,
    rail = RAIL_OFFSET[cls];
  /** A block's colour gone a seeded way towards the dirt of the look being drawn. */
  const dirty = (color: RGB, a: number, b: number) =>
    LOOK ? mix(color, EARTH[2], LOOK.dirt * (0.5 + hash2(a, b, seed + 19))) : color;
  /** Is this block gone? */
  const lost = (a: number, b: number, more = 1) =>
    !!LOOK && hash2(a, b, seed + 23) < LOOK.holes * more;
  /** What is gone from the deck, to be cut out of it once its edge is drawn. */
  const holes: [number, number, number, number][] = [];
  /** The reach of the rail on side `s` (-1 or 1) towards the centre line, or away from it. */
  const reach = (s: number, inward: boolean) => {
    const d = inward ? -s : s;
    return railReach(cls, t, { x: n.x * d, y: n.y * d });
  };
  // the ramps: soft along their sides, and thin where they come off the bed on to the road's own
  // gravel
  const foot = STYLE[cls].shoulder + 0.06;
  for (const s of [-1, 1])
    for (const [w, from, to, alpha] of [
      [1.02, across - 0.02, foot, 0.35],
      [0.88, across - 0.02, foot - 0.02, 0.6],
      [0.72, across - 0.02, foot - 0.05, 0.75],
    ])
      quad(
        Math.min(s * from, s * to),
        Math.max(s * from, s * to),
        -along * w,
        along * w,
        LOOK ? mix(RAMP, EARTH[2], LOOK.dirt * 0.5) : RAMP,
        alpha,
      );
  for (let i = 0; i < 14; i++) {
    const s = i % 2 ? 1 : -1,
      p = project(
        at(
          s * (across + hash2(i, 11, seed) * (foot - across)),
          (hash2(i, 12, seed) - 0.5) * 1.7 * along,
        ),
      );
    c.globalAlpha = 0.55;
    c.fillStyle = css(shade(RAMP, i % 3 ? 0.78 : 1.14));
    c.beginPath();
    c.ellipse(p.x, p.y, 0.7, 0.45, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
  c.beginPath();
  [at(-across, -along), at(across, -along), at(across, along), at(-across, along)].forEach(
    (p, i) => {
      const q = project(p);
      if (i) c.lineTo(q.x, q.y);
      else c.moveTo(q.x, q.y);
    },
  );
  c.closePath();
  c.clip();
  if (cls !== 'narrow') {
    const joint = 0.007;
    quad(-across, across, -along, along, BAULK_JOINT);
    // baulks beside the rails, four between the flangeways and one outside each rail, each whole or
    // of two lengths butted at a seeded place
    const zones: [number, number, number][] = [
      [-across, -rail - reach(-1, false), 1],
      [-rail + reach(-1, true) + FLANGE, rail - reach(1, true) - FLANGE, 4],
      [rail + reach(1, false), across, 1],
    ];
    let course = 0;
    for (const [from, to, count] of zones)
      for (let i = 0; i < count; i++, course++) {
        const u0 = from + ((to - from) * i) / count + joint / 2,
          u1 = from + ((to - from) * (i + 1)) / count - joint / 2,
          split = course % 2 ? null : (hash2(course, 3, seed) - 0.5) * 0.16,
          lengths: [number, number][] =
            split === null
              ? [[-along, along]]
              : [
                  [-along, split - joint / 2],
                  [split + joint / 2, along],
                ];
        for (const [k, [v0, v1]] of lengths.entries()) {
          // a deck has few baulks, so that more of each hundred go
          if (lost(course, k, 1.6)) {
            holes.push([u0 - joint / 2, u1 + joint / 2, v0, v1]);
            continue;
          }
          const base = dirty(mix(BAULK[0], BAULK[2], hash2(course, k, seed) * 0.4), course, k);
          quad(u0, u1, v0, v1, base);
          rims(u0, u1, v0, v1, 0.01, BAULK[1], BAULK[2]);
          // the grain: a pale and a dark streak along the board
          const w = u1 - u0,
            g = u0 + w * (0.3 + 0.3 * hash2(course, k + 4, seed));
          quad(g, g + 0.006, v0 + 0.02, v1 - 0.03, BAULK[1], 0.45);
          quad(g + 0.016, g + 0.021, v0 + 0.03, v1 - 0.015, BAULK[2], 0.5);
        }
      }
    for (const s of [-1, 1])
      quad(s * (rail - reach(s, true) - FLANGE), s * rail, -along, along, FLANGEWAY);
  } else {
    const plank = 0.026,
      joint = 0.007;
    quad(-across, across, -along, along, dirty(EARTH[0], 1, 1));
    // a few broad worn and darker patches, and two cart ruts along the road
    for (let i = 0; i < 5; i++) {
      const p = project(
        at((hash2(i, 1, seed) - 0.5) * 2 * across, (hash2(i, 2, seed) - 0.5) * 2 * along),
      );
      const rx = 1.6 + hash2(i, 3, seed) * 1.8;
      c.globalAlpha = 0.4;
      c.fillStyle = css(i % 2 ? EARTH[2] : EARTH[1]);
      c.beginPath();
      c.ellipse(p.x, p.y, rx, rx / 2, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    for (const v of [-0.075, 0.075]) quad(-across, across, v - 0.016, v + 0.016, EARTH[2], 0.35);
    // a check plank either side of each rail, each laid as two boards butted at a seeded joint
    for (const s of [-1, 1]) {
      const inner = rail - reach(s, true) - FLANGE,
        outer = rail + reach(s, false) + joint;
      quad(s * inner, s * rail, -along, along, FLANGEWAY);
      [
        [inner - plank, inner],
        [outer, outer + plank],
      ].forEach(([from, to], i) => {
        const u0 = Math.min(s * from, s * to),
          u1 = Math.max(s * from, s * to),
          split = (hash2(s, i, seed) - 0.5) * 0.14;
        for (const [v0, v1] of [
          [-along + joint, split - joint / 2],
          [split + joint / 2, along - joint],
        ]) {
          const board = v0 > split ? 1 : 0;
          if (lost(s * 3 + i, board)) continue;
          const grain = hash2(s * 3 + i, board, seed),
            base = dirty(mix(PLANK[0], PLANK[2], grain * 0.3), s * 3 + i, board);
          quad(u0, u1, v0, v1, base);
          rims(u0, u1, v0, v1, 0.008, PLANK[1], PLANK[2]);
        }
      });
    }
  }
  // the deck's own edge: lit to the light, darker on its lower rims
  rims(-across, across, -along, along, 0.012, PAL.white, PAL.outline, 0.3);
  const tufts = MATERIALS.lines[cls]?.tufts;
  if (LOOK && tufts) {
    const size = tufts.height / MATERIALS.pxPerTile,
      cells = Math.floor(tufts.width / tufts.height);
    for (let i = 0; i < LOOK.weeds; i++) {
      const u = (hash2(i, 5, seed + 29) - 0.5) * 2 * across,
        v = (hash2(i, 6, seed + 31) - 0.5) * 2 * along;
      const from = Math.floor(hash2(i, 7, seed + 37) * cells) * tufts.height;
      drawSprite(c, { ox: OX, oy: OY }, tufts, at(u, v), t, n, size, size, from, tufts.height);
    }
  }
  // last, the rails' own strokes out of the deck, so the railheads under it show
  c.globalCompositeOperation = 'destination-out';
  for (const [u0, u1, v0, v1] of holes) quad(u0, u1, v0, v1, PAL.white);
  const normals = points.map(() => n);
  for (const side of [-rail, rail])
    for (const strokes of railParts(points, normals, side, railSeed))
      for (const { width, dy } of RAIL_LINES) line(strokes, '#000', STYLE[cls].widths[width], dy);
  c.globalCompositeOperation = 'source-over';
  return image();
}

/** How much of an animation frame a set drawn in steps may take, in ms. */
const STEP_MS = 6;
/**
 * The frames on one page of a worn set, which comes to about 2048 x 350 and 6 ms of upload. A set as
 * one picture of 2048 x 4096 cost a frame of 55 ms and more on the real GPU, going up in one go.
 */
const PAGE_FRAMES = 32;

/**
 * Two switches of one line that face each other over `join` tiles (their `join` form), at turn `rot`
 * and the one opposite, in one state. There are many such sets (12 of a Trunk Line, 32 frames each)
 * and few pairs, so a set is drawn when a pair first needs it.
 */
export interface JoinSet {
  line: TrackClass;
  state: WearState;
  join: number;
  rot: number;
}
/** What to draw: one line's worn frames, two joined switches, or the sound track on the ground or on a beam. */
type TrackSet = WornSet | JoinSet | 'ground' | 'beam';
const wornOf = (set?: TrackSet): { line: TrackClass; state: WornState } | undefined => {
  const late = typeof set === 'object' ? set : undefined;
  return late && late.state !== 'healthy' ? { line: late.line, state: late.state } : undefined;
};
/** A frame's anchor row: the tile's middle, however much room the frame has over the tile. */
const anchorRow = (img: ImageData) => img.height - (H - OY) * R;

/** One frame to draw: its name and how. */
interface TrackJob {
  key: string;
  /** the picture has `SPILL` more on every side */
  spills?: boolean;
  paint: () => ImageData;
}
/**
 * The tiles beside each member of a piece that its bed runs over and no switch of the pair covers.
 * The flat S of two joined switches far apart crosses from block to block so slantwise that its
 * shoulders pass over the tile next to the block's corner; the member beside it draws that part.
 * Between neighbouring lines that tile is the other line's own, and the shoulder stops short of its
 * sleepers.
 */
export function spillTiles(
  kind: UnitKind,
  cls: TrackClass,
  rotation: number,
  form: SwitchForm,
): Spill[][] {
  const n = CLASS_N[cls],
    members = unitDef(kind, n, rotation, form).members,
    span = joinSpan(form);
  if (span === null) return members.map(() => []);
  const f = facingSwitch(n, rotation, span),
    other = unitDef(kind, n, f.rot, form).members;
  const covered = new Set([
    ...members.map((m) => `${m.dx},${m.dy}`),
    ...other.map((m) => `${m.dx + f.dx},${m.dy + f.dy}`),
  ]);
  const lane = unitRailPaths(kind, n, rotation, form)[1],
    // a beam's shadow falls further than its deck reaches
    reach = STYLE[cls].beam ? 0.47 : STYLE[cls].shoulder + 0.07;
  const touches = (x: number, y: number) =>
    lane.some(
      (p) =>
        Math.hypot(Math.max(0, Math.abs(p.x - x) - 0.5), Math.max(0, Math.abs(p.y - y) - 0.5)) <
        reach,
    );
  // across the line, so that of the two tiles beside the crossing each switch draws one
  const across = rotation % 2 ? { x: 0, y: 1 } : { x: 1, y: 0 },
    deep = span === 1 ? 0.5 - (STYLE[cls].beam ? 0.32 : 0.27) : 1;
  return members.map((m) =>
    [across, { x: -across.x, y: -across.y }]
      .filter((d) => !covered.has(`${m.dx + d.x},${m.dy + d.y}`) && touches(m.dx + d.x, m.dy + d.y))
      .map((d) => ({ ...d, deep })),
  );
}
/**
 * One frame per tile of a wide piece of line `cls`, named `key` and the tile's number. Every member
 * draws the whole piece, shifted into its own tile and clipped to it, so rails and ballast run on
 * across tile edges; the empty inner tile shows only the ballast that spills into it. Each road is
 * one unbroken line, so sleepers keep their spacing and rails their direction where tiles meet.
 */
function memberJobs(
  kind: UnitKind,
  cls: TrackClass,
  rotation: number,
  form: SwitchForm,
  key: (member: number) => string,
): TrackJob[] {
  const n = CLASS_N[cls],
    roads = unitRailPaths(kind, n, rotation, form);
  const over = spillTiles(kind, cls, rotation, form);
  return unitDef(kind, n, rotation, form).members.map((own, i) => {
    const paths = roads.map((pts) => ({
      points: pts.map((q) => ({ x: q.x - own.dx, y: q.y - own.dy })),
      cls,
    }));
    const spill = over[i];
    return {
      key: key(i),
      spills: spill.length > 0,
      paint: () => draw(paths, rotation * 13, false, 1, spill),
    };
  });
}
/** The lines the tube passes over on a crossing tile, each whole under it. */
export const TUBE_OVER = [
  'narrow',
  'branch',
  'main',
  'trunk',
  'maglev',
  'hyperloop',
] as const satisfies readonly TrackClass[];
/** The tube's frames: a straight and a crossing over each line, whole and without the tube. */
function tubeJobs(): TrackJob[] {
  const jobs: TrackJob[] = [];
  for (const below of [undefined, ...TUBE_OVER])
    for (const rotation of [0, 1] as const) {
      const key = below
          ? `track/crossing_hyperloop_${below}_${rotation}`
          : `track/straight_hyperloop_${rotation}`,
        paths = below
          ? tilePaths({ kind: 'crossing', cls: 'hyperloop', cls2: below }, rotation)
          : tilePaths({ kind: 'straight', cls: 'hyperloop' }, rotation),
        // the line below takes the seed of its own straight, so it runs on unchanged
        seed = (1 - rotation) * 13;
      jobs.push(
        { key, paint: () => draw(paths, seed, false, 1, [], rotation) },
        { key: underTube(key), paint: () => draw(paths, seed) },
        ...(below
          ? []
          : [
              {
                key: tubeUnheld(key),
                paint: () => draw(paths, seed, false, 1, [], rotation, false),
              },
            ]),
      );
    }
  return jobs;
}
/** The frames of two joined switches (`JoinSet`). */
function joinJobs({ line, state, join, rot }: JoinSet): TrackJob[] {
  const form: SwitchForm = `join${join}`;
  return [rot, facingSwitch(CLASS_N[line], rot, join).rot].flatMap((r) =>
    memberJobs('switch', line, r, form, (i) =>
      wornFrame(`track/switch_${line}_${r}${formTag(form)}_m${i}`, state),
    ),
  );
}
/**
 * The frames of a set, in order. A worn set lists one line in one state, a part the sound track on
 * the ground or on a beam, and nothing given every frame of sound track. A worn set starts with its straights and decks, which fit one page (`PAGE_FRAMES`), so a
 * deck never comes in after the straight under it.
 */
function trackJobs(set?: TrackSet): TrackJob[] {
  if (typeof set === 'object' && 'join' in set) return joinJobs(set);
  const worn = wornOf(set);
  const wanted = (cls: TrackClass) =>
    worn ? cls === worn.line : !set || onBeam(cls) === (set === 'beam');
  const name = (key: string, variant = 0) => (worn ? wornFrame(key, worn.state, variant) : key);
  const pictures = worn ? WORN_STRAIGHTS : 1;
  const jobs: TrackJob[] = [];
  for (const it of TRACK_ITEMS) {
    if (!wanted(it.cls) || STYLE[it.cls].raised) continue;
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const key = `track/${itemKey(it)}_${rotation}`;
      if (isUnitKind(it.kind, it.cls)) {
        const forms: SwitchForm[] = it.kind === 'switch' ? ['turn', 'parallel'] : ['turn'];
        for (const form of forms) {
          jobs.push(
            ...memberJobs(it.kind as 'curve' | 'switch', it.cls, rotation, form, (i) =>
              name(`${key}${formTag(form)}_m${i}`),
            ),
          );
          // the toolbar icon: the whole piece, small, on one tile
          if (form === 'turn' && !worn) {
            const n = CLASS_N[it.cls];
            const icon = unitIconPaths(it.kind as 'curve' | 'switch', n, rotation).map(
              (points) => ({ points, cls: it.cls }),
            );
            jobs.push({ key, paint: () => draw(icon, rotation * 13, false, 1 / n) });
          }
        }
      } else {
        const paths = tilePaths(it, rotation);
        const variants = it.kind === 'straight' ? pictures : 1;
        for (let v = 0; v < variants; v++) {
          const seed = rotation * 13 + v * VARIANT_SEED;
          jobs.push({ key: name(key, v), paint: () => draw(paths, seed, it.kind === 'bridge') });
        }
      }
    }
  }
  // the deck a road lays over straight track, anchored as the straight it lies on (#309)
  for (const [i, cls] of LEVEL_CROSSING_CLASSES.entries()) {
    if (!wanted(cls)) continue;
    for (let rotation = 0; rotation < rotationCount('straight'); rotation++)
      for (let v = 0; v < pictures; v++) {
        const rail = rotation * 13 + v * VARIANT_SEED;
        jobs.push({
          key: name(levelCrossingFrame(cls, rotation), v),
          paint: () => drawLevelCrossing(cls, rotation, 900 + i * 50 + rail, rail),
        });
      }
  }
  // the three-way switch of every line with curves (#317): a block `2n - 1` wide and `n` deep, so
  // its members and its icon follow the block's own width and depth. Added after every other
  // frame so nothing already drawn moves in the atlas.
  for (const it of SWITCH3_ITEMS) {
    if (!wanted(it.cls)) continue;
    for (let rotation = 0; rotation < rotationCount(it.kind); rotation++) {
      const key = `track/${itemKey(it)}_${rotation}`;
      const n = CLASS_N[it.cls];
      const def = unitDef('switch3', n, rotation);
      jobs.push(...memberJobs('switch3', it.cls, rotation, 'turn', (i) => name(`${key}_m${i}`)));
      // the bare name is the toolbar's icon, and on a one-tile line the piece itself
      if (worn && n > 1) continue;
      const icon = unitIconPaths('switch3', n, rotation).map((points) => ({ points, cls: it.cls }));
      jobs.push({
        key: name(key),
        paint: () => draw(icon, rotation * 13, false, 1 / Math.max(def.w, def.h)),
      });
    }
  }
  if (!worn && set !== 'beam') jobs.push(...tubeJobs());
  if (!worn) return jobs;
  const first = (job: TrackJob) => (/^track\/(?:straight|level_crossing)_/.test(job.key) ? 0 : 1);
  return jobs.sort((a, b) => first(a) - first(b));
}

/** How many pages a line's worn set takes in either state. */
export function wornPages(line: TrackClass) {
  return Math.ceil(trackJobs({ line, state: 'degraded' }).length / PAGE_FRAMES);
}

/**
 * The frames of a set one by one, each `yield` a point it can stop at, and its atlas at the end. A
 * page of a set drawn late is a picture just high enough to hold them. Run by `trackSteps`.
 */
function* trackFrames(set?: TrackSet): Generator<void, AtlasImage, undefined> {
  const page = typeof set === 'object' && !('join' in set) ? set.page : undefined;
  const jobs = trackJobs(set);
  const ab = new AtlasBuilder();
  for (const { key, paint, spills } of page === undefined
    ? jobs
    : jobs.slice(page * PAGE_FRAMES, (page + 1) * PAGE_FRAMES)) {
    const image = paint();
    const more = spills ? SPILL : { x: 0, y: 0 };
    ab.add(key, image, (OX + more.x) * R, anchorRow(image) - more.y * R);
    yield;
  }
  // a set drawn during play is just high enough to hold its frames
  const whole = page === undefined && !(typeof set === 'object' && 'join' in set);
  // the beam's frames are tall: 2048 wide they came to 16384 high, which not every GPU takes
  if (set === 'beam') return { ...ab.build(4096, false), resolution: R };
  return { ...ab.build(2048, whole), resolution: R };
}

/**
 * The next frame of a set each time it is called. Its materials and look are the module's only for
 * that step, so sets can run side by side and a finished one holds on to nothing.
 */
function trackSteps(materials: TrackMaterials, set?: TrackSet) {
  const worn = wornOf(set);
  const frames = trackFrames(set);
  const look = worn ? WEAR_LOOK[worn.state] : null;
  return () => {
    MATERIALS = materials;
    LOOK = look;
    try {
      return frames.next();
    } finally {
      MATERIALS = NO_MATERIALS;
      LOOK = null;
    }
  };
}

/**
 * Track frames. With painted `materials` (`loadTrackMaterials`) the lines that have them are laid
 * with their painted bed, shoulders, sleepers and tufts; the rest, and every line without them,
 * keep the procedural look. Source-inspired timber/steel materials on the real track polylines, in
 * every orientation. Without `set`, every frame of sound track; with a part, the lines on the ground
 * or those on a beam (their frames are tall, and with the others they outgrow one texture); with a
 * worn set, one line's worn frames (`wornFrame`), for the materials of that state.
 */
export function generateIllustratedTrackAtlas(
  materials: TrackMaterials = NO_MATERIALS,
  set?: TrackSet,
): AtlasImage {
  const next = trackSteps(materials, set);
  for (;;) {
    const step = next();
    if (step.done) return step.value;
  }
}

/**
 * `generateIllustratedTrackAtlas`, spread over animation frames: a set drawn during play takes
 * longer than a frame has, so it draws for `budget` ms and `pause`s.
 */
export async function generateTrackInSteps(
  materials: TrackMaterials = NO_MATERIALS,
  set?: TrackSet,
  pause: () => Promise<void> = nextFrame,
  budget = STEP_MS,
): Promise<AtlasImage> {
  const next = trackSteps(materials, set);
  for (;;) {
    const until = performance.now() + budget;
    let step = next();
    while (!step.done && performance.now() < until) step = next();
    if (step.done) return step.value;
    await pause();
  }
}
