/**
 * The posts of the electric line: the pylon, the wooden pole, the catenary mast, a plant's take-off and
 * the anchor of a stay. Sizes are in
 * world metres from the ground at the foot, and the renderers hang their wires from the same
 * numbers. The wires themselves are never part of a picture.
 */
import { AtlasBuilder } from '../engine/atlas';
import { HALF_H, HALF_W } from '../engine/iso';
import { PAL, type RGB } from './palette';
import { PixelBuf } from './pixels';

/** One tile, and how far one metre of height reaches on the screen, in this 2:1 view. */
export const METRES_PER_TILE = 6.24;
export const PX_PER_METRE_UP = 6.28;

/**
 * Where wires hang on a pylon, lowest arm first: a wire at `at` metres on both sides, `half` metres
 * out from the middle, across the line. The earth wire runs over the peak.
 */
export const PYLON = {
  height: 17,
  earth: 17,
  arms: [
    { at: 11.0, half: 2.6 },
    { at: 13.4, half: 3.2 },
    { at: 15.8, half: 2.2 },
  ],
} as const;
/**
 * The pylon's low arm for the thinner wires to a Battery, on the side facing it: three insulators
 * hang from a beam `out` metres from the pylon's middle, the outer two `half` metres from the one
 * between them, their wires tied `at` metres up. `pylonTapTies` says where.
 */
export const PYLON_TAP = { at: 7.2, out: 2.2, half: 0.95, turns: 8 } as const;
/**
 * The wooden pole: two wires, on the insulators of one crossarm, which is bolted `off` metres to the
 * side of the pole that faces the viewer. `powerPoleTies` says where the wires are tied.
 */
export const POWER_POLE = { height: 6, arm: { at: 5.7, half: 0.9, off: 0.16 } } as const;
/** On two legs where its wires cross a wired railway: they pass well over the carrier wire. */
export const POWER_POLE_TALL = {
  height: 11,
  legs: 0.95,
  arm: { ...POWER_POLE.arm, at: 10.6 },
} as const;
/** The catenary mast: its bracket holds both wires `reach` metres out, over the track's middle. */
export const MAST = { height: 8.0, reach: 3.0, contact: 6.1, carrier: 7.3 } as const;

/**
 * The last mast of a line has no bracket: both wires end on an insulator that holds them `reach`
 * metres out from the post's middle, at the heights of the open line.
 */
export const MAST_END = { reach: 1.0, contact: MAST.contact, carrier: MAST.carrier } as const;

/**
 * The gantry a plant's wires start from, on its roof or at its wall: three wires, `across` metres
 * from its middle along the beam, `at` metres over its foot.
 */
export const TAKEOFF = { height: 4.0, at: 4.0, across: [-1.8, 0, 1.8] } as const;
/**
 * Where a wire ends on a shed's gable: a plate and two insulators, `reach` metres out from the wall,
 * the carrier's over the contact wire's. The picture is anchored where the contact wire meets the wall.
 */
export const SHED_ANCHOR = { reach: 0.62, carrier: 0.45 } as const;
/**
 * The two insulators the low-voltage line leaves a Battery's post from: `half` metres to either side of
 * the post along tile y, the wires tied `up` metres over the picture's anchor, the bracket's middle.
 */
export const LV_INSULATORS = { half: 0.6, up: 0.62 } as const;
/**
 * The steel on a plant's wall that its three wires start from: a beam on two brackets with an
 * insulator at its middle and `half` metres to either side, their tops `out` metres from the wall and
 * `up` metres over the picture's anchor, which is the beam's middle on the wall. The small one is for
 * a narrow wall.
 */
export const PLANT_BRACKET = { out: 0.5, up: 0.72, half: { wide: 0.95, small: 0.52 } } as const;
export type PlantBracketSize = keyof typeof PLANT_BRACKET.half;
/** The concrete block in the ground that a mast's stay is tied to, at its eye. */
export const STAY_ANCHOR = { at: 0.5 } as const;

/**
 * The moving pantographs (the atlas group `pantograph`), anchored on the middle of their feet on the
 * roof. `steps` are the heights of the bow's top over the feet, metres; the bow lies right over the
 * feet, but a single arm folds `forward` (metres, by step).
 * Heading k looks k x 7.5 degrees from tile +x towards tile +y, its single knee to the rear; an engine
 * whose knee points ahead shows the heading half a turn on. No base frame is in `arm` and `diamond`:
 * they stand on the one painted on the roof, `up` metres over the feet, or on the picture `base`.
 */
export const PANTOGRAPH = {
  headings: 48,
  steps: [0.4, 0.7, 1.0, 1.3, 1.6, 1.9, 2.2, 2.5],
  forward: [0.45, 0.52, 0.45, 0.28, 0, 0, 0, 0],
  up: 0.17,
  /** half the bow's width with its horns */
  half: 0.94,
} as const;
const heading48 = (angle: number) =>
  ((Math.round((angle / (Math.PI * 2)) * PANTOGRAPH.headings) % PANTOGRAPH.headings) +
    PANTOGRAPH.headings) %
  PANTOGRAPH.headings;
/** The picture for a vehicle that heads `angle` (radians from tile +x towards +y), at a step. */
export const pantographFrame = (kind: 'arm' | 'diamond', angle: number, step: number) =>
  `pantograph/${kind}_${heading48(angle)}_${step}`;
/** Its frame on four insulators, for a roof with none painted. */
export const pantographBaseFrame = (angle: number) => `pantograph/base_${heading48(angle)}`;

/** The line runs along tile x or tile y; the crossarms stand across it. */
export const LINE_AXES = ['x', 'y'] as const;
export type LineAxis = (typeof LINE_AXES)[number];
/**
 * A mast has a picture for every sixteenth of a turn: in `structures/mast_<k>` the bracket reaches
 * k x 22.5 degrees from tile +x towards tile +y. The four sides of a tile are 0, 4, 8 and 12, the
 * diagonals 2, 6, 10 and 14. At 2 and 10 the bracket lies along the view, so there it is a pair of
 * stays, spread at the post and meeting over the wire.
 */
export const MAST_TURNS = 16;
const MAST_TURN = (Math.PI * 2) / MAST_TURNS;
export const mastFrame = (toTrack: number) =>
  `structures/mast_${((Math.round(toTrack / MAST_TURN) % MAST_TURNS) + MAST_TURNS) % MAST_TURNS}`;
/** A line's last mast, for wires that leave it `away` (radians from tile +x towards +y). */
export const mastEndFrame = (away: number) => mastFrame(away).replace('mast_', 'mast_end_');
export const pylonFrame = (axis: LineAxis) => `structures/pylon_${axis}`;
/**
 * The same pylon for zoom 0.75 and farther out, where the lattice would turn to specks: stout legs and
 * few, soft braces. Its foot, its arms and its wires' places are those of `pylonFrame`.
 */
export const pylonFarFrame = (axis: LineAxis) => `structures/pylon_far_${axis}`;
const tapTurn = (away: number) => {
  const { turns } = PYLON_TAP;
  return ((Math.round((away / (Math.PI * 2)) * turns) % turns) + turns) % turns;
};
/**
 * The tap arm for wires that leave the pylon `away`, radians from tile +x towards +y: picture k
 * reaches k x 45 degrees. It is anchored on the pylon's own foot and holds no tower: it goes over the
 * pylon's picture, or under it where `pylonTapBehind`.
 */
export const pylonTapFrame = (away: number) => `structures/pylon_tap_${tapTurn(away)}`;
/** Whether the arm reaches away from the viewer, behind the tower. */
export const pylonTapBehind = (away: number) => [4, 5, 6].includes(tapTurn(away));
/**
 * Where the tap arm's three wires are tied: metres along tile x and y from the pylon's foot, and up.
 * From the one on the right of who looks out along the arm on the map (x to the right, y down) to
 * the one on the left.
 */
export function pylonTapTies(away: number) {
  const { at, out, half, turns } = PYLON_TAP,
    turn = (tapTurn(away) * Math.PI * 2) / turns,
    cos = Math.cos(turn),
    sin = Math.sin(turn);
  return [1, 0, -1].map((s) => ({
    x: out * cos - s * half * sin,
    y: out * sin + s * half * cos,
    z: at,
  }));
}
/** The gantry for a line that leaves it along `line`, its beam across that. */
export const takeoffFrame = (line: PoleLine) => `structures/takeoff_${line}`;
/**
 * Where the gantry's three wires are tied: metres along tile x and y from its foot, and up, in the
 * order of TAKEOFF.across. The first is the farther up the screen, for `xy` the left one.
 */
export function takeoffTies(line: PoleLine) {
  const across = poleAcross(line);
  return TAKEOFF.across.map((m) => ({ x: m * across[0], y: m * across[1], z: TAKEOFF.at }));
}
/** For a line that leaves the wall towards tile +x or +y, the two ways a gable shows. */
export const shedAnchorFrame = (axis: LineAxis) => `structures/shed_anchor_${axis}`;
/**
 * The bracket a house's wire is tied to, reaching 0.5 m out of the wall towards tile +x; mirrored it
 * serves the other visible wall. It is anchored on its insulator's top, where the wire ends.
 */
export const SERVICE_BRACKET_FRAME = 'structures/service_bracket';
export const LV_INSULATORS_FRAME = 'structures/lv_insulators';
/** For wires that leave the wall towards tile +x or +y, the two walls that show. */
export const plantBracketFrame = (axis: LineAxis, size: PlantBracketSize = 'wide') =>
  `structures/plant_bracket_${size === 'small' ? 'small_' : ''}${axis}`;
/**
 * Where its three wires are tied: metres along tile x and y from the anchor, and up. In the order of
 * TAKEOFF.across, so that wire i runs to the gantry's insulator i.
 */
export function plantBracketTies(axis: LineAxis, size: PlantBracketSize = 'wide') {
  const { out, up, half } = PLANT_BRACKET;
  return [-1, 0, 1].map((s) => {
    const [x, y, z] = placed(axis, s * half[size], out, up);
    return { x, y, z };
  });
}
interface PlantWall {
  size: PlantBracketSize;
  /** where the bracket's anchor goes, world px from the building picture's anchor */
  at: readonly { x: number; y: number }[];
}
/**
 * The walls of the plants' pictures, by frame name, that take a bracket: one place on the wall
 * towards +x; on a long wall towards +y one over each window, of which the nearest to the gantry
 * serves. Read off the pictures: a new picture of a plant needs new places.
 */
export const PLANT_WALLS: Readonly<Record<string, Readonly<Record<LineAxis, PlantWall>>>> = {
  'structures/power_plant': {
    x: { size: 'wide', at: [{ x: 55.9, y: 3.8 }] },
    y: {
      size: 'wide',
      at: [
        { x: -63.1, y: -30.2 },
        { x: -42.6, y: -19.9 },
        { x: -19.6, y: -8.4 },
      ],
    },
  },
  'structures/hydro_plant': {
    x: { size: 'small', at: [{ x: 15, y: -22.2 }] },
    y: { size: 'wide', at: [{ x: -2, y: -24.5 }] },
  },
  'structures/hydro_plant_lv2': {
    x: { size: 'small', at: [{ x: 15.5, y: -23 }] },
    y: { size: 'wide', at: [{ x: -2, y: -25.2 }] },
  },
  // the reactor turns, and shows two other walls in every turn
  'structures/reactor': {
    x: { size: 'wide', at: [{ x: 18.5, y: 5.5 }] },
    y: {
      size: 'wide',
      at: [
        { x: -56.3, y: -22 },
        { x: -36.8, y: -12.3 },
        { x: -8.8, y: 1.7 },
      ],
    },
  },
  'structures/reactor_r1': {
    x: { size: 'small', at: [{ x: 23.3, y: 4.3 }] },
    y: { size: 'wide', at: [{ x: -49.8, y: -9.5 }] },
  },
  'structures/reactor_r2': {
    x: { size: 'wide', at: [{ x: 60, y: -6 }] },
    y: {
      size: 'small',
      at: [
        { x: -34.5, y: -1.5 },
        { x: 46.2, y: -4.5 },
      ],
    },
  },
  'structures/reactor_r3': {
    x: {
      size: 'wide',
      at: [
        { x: -1.8, y: 5.5 },
        { x: 17.7, y: -4.2 },
        { x: 36.8, y: -13.7 },
      ],
    },
    y: { size: 'wide', at: [{ x: -27.7, y: 10 }] },
  },
};
/**
 * The walls of a plant's picture; a later level without its own is drawn as the one before it, in
 * the same turn.
 */
export const plantWalls = (frame: string) =>
  PLANT_WALLS[frame] ??
  PLANT_WALLS[frame.replace(/_lv\d+$/, '_lv2')] ??
  PLANT_WALLS[frame.replace(/_lv\d+(?=(_r[1-3])?$)/, '')];
export const STAY_ANCHOR_FRAME = 'structures/stay_anchor';

/**
 * The ways a pole line runs: along tile x or y, `xy` towards +x and +y (down the screen) and `yx`
 * towards +x and -y (across it). The crossarm stands across the line; where the line turns, across
 * the bisector of its two spans.
 */
export const POLE_LINES = ['x', 'y', 'xy', 'yx'] as const;
export type PoleLine = (typeof POLE_LINES)[number];
/** A pole in the open, one with an arm on both sides where the line turns, and the one on two legs. */
export type PoleKind = 'plain' | 'corner' | 'tall';
export const powerPoleFrame = (line: PoleLine, kind: PoleKind = 'plain') =>
  `structures/power_line_${kind === 'plain' ? '' : `${kind}_`}${line}`;
export const tallPoleFrame = (line: PoleLine) => powerPoleFrame(line, 'tall');
/** The way a line runs, radians from tile +x towards +y. */
const POLE_TURN: Record<PoleLine, number> = {
  x: 0,
  y: Math.PI / 2,
  xy: Math.PI / 4,
  yx: (Math.PI * 3) / 4,
};
/** The picture for a line that runs `angle`, radians from tile +x towards +y, either way. */
export function poleLineOf(angle: number): PoleLine {
  const eighth = ((Math.round(angle / (Math.PI / 4)) % 4) + 4) % 4;
  return (['x', 'xy', 'y', 'yx'] as const)[eighth];
}
/** The unit step across a line, along its arm or beam: towards the near end on screen, for `xy` the right. */
function poleAcross(line: PoleLine): [number, number] {
  if (line === 'xy') return [Math.SQRT1_2, -Math.SQRT1_2];
  const turn = POLE_TURN[line];
  return [Math.abs(Math.sin(turn)), Math.abs(Math.cos(turn))];
}
/**
 * Where a pole's two wires are tied, on top of its insulators: metres along tile x and y from the
 * foot, and up. The first is the farther up the screen, or for `xy`, whose two are level, the left.
 */
export function powerPoleTies(line: PoleLine, kind: PoleKind = 'plain') {
  const { arm } = kind === 'tall' ? POWER_POLE_TALL : POWER_POLE,
    turn = POLE_TURN[line],
    along = [Math.cos(turn), Math.sin(turn)],
    across = poleAcross(line),
    off = kind === 'corner' ? 0 : arm.off;
  return [-1, 1].map((s) => ({
    x: s * arm.half * across[0] + off * along[0],
    y: s * arm.half * across[1] + off * along[1],
    z: arm.at,
  }));
}

const W = 96;
const H = 124;
const OX = 48;
const OY = 114;

type Point = readonly [x: number, y: number, z: number];

/** A bar between two points given in metres from the foot. */
function bar(b: PixelBuf, a: Point, c: Point, colour: RGB, thick = 1) {
  const px = ([x, y]: Point) => OX + ((x - y) / METRES_PER_TILE) * HALF_W;
  const py = ([x, y, z]: Point) => OY + ((x + y) / METRES_PER_TILE) * HALF_H - z * PX_PER_METRE_UP;
  for (let i = 0; i < thick; i++) b.line(px(a) + i, py(a), px(c) + i, py(c), colour);
}

/** `across` metres across the line and `along` metres along it, for a line on this axis. */
const placed = (axis: LineAxis, across: number, along: number, z: number): Point =>
  axis === 'x' ? [along, across, z] : [across, along, z];

function pylon(axis: LineAxis, far = false): PixelBuf {
  const b = new PixelBuf(W, H);
  const at = (across: number, along: number, z: number) => placed(axis, across, along, z);
  /** half the width of the body at a height */
  const half = (z: number) => (z < 10 ? 1.3 - z * 0.085 : 0.45 - (z - 10) * 0.05);
  const levels = far ? [0, 5.4, 10, 16.4] : [0, 2.8, 5.4, 7.8, 10, 11.7, 14.1, 16.4];
  for (const [i, z] of levels.slice(0, -1).entries()) {
    const up = levels[i + 1];
    for (const s of [-1, 1]) {
      bar(b, at(-half(z), s * half(z), z), at(half(up), s * half(up), up), PAL.iron[2]);
      bar(b, at(s * half(z), half(z), z), at(s * half(up), -half(up), up), PAL.iron[2]);
    }
  }
  for (const [i, z] of levels.slice(0, -1).entries())
    for (const [c, l] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const up = levels[i + 1];
      const lit = c + l < 0 ? PAL.iron[3] : PAL.iron[0];
      bar(b, at(c * half(z), l * half(z), z), at(c * half(up), l * half(up), up), lit);
    }
  for (const l of [-1, 1]) bar(b, at(0, l * 0.13, 16.4), at(0, 0, PYLON.height), PAL.iron[3]);
  for (const arm of PYLON.arms)
    for (const s of [-1, 1]) {
      const steel = arm.at + 0.7;
      bar(b, at(0, 0, steel + 0.7), at(s * arm.half, 0, steel), PAL.iron[2]);
      bar(b, at(0, 0, steel), at(s * arm.half, 0, steel), PAL.iron[3]);
      bar(b, at(s * arm.half, 0, steel - 0.2), at(s * arm.half, 0, arm.at), PAL.white);
    }
  b.outline(PAL.outline, 110);
  return b;
}

function pylonTap(k: number): PixelBuf {
  const b = new PixelBuf(W, H);
  const away = (k * Math.PI * 2) / PYLON_TAP.turns;
  const [right, , left] = pylonTapTies(away);
  const steel = PYLON_TAP.at + 0.7;
  bar(b, [right.x, right.y, steel], [left.x, left.y, steel], PAL.iron[3]);
  for (const t of [right, left]) {
    bar(b, [t.x * 0.2, t.y * 0.2, steel], [t.x, t.y, steel], PAL.iron[2]);
    bar(b, [t.x * 0.2, t.y * 0.2, steel + 0.9], [t.x, t.y, steel], PAL.iron[0]);
  }
  for (const t of pylonTapTies(away)) bar(b, [t.x, t.y, steel - 0.2], [t.x, t.y, t.z], PAL.white);
  b.outline(PAL.outline, 110);
  return b;
}

function powerPole(line: PoleLine, kind: PoleKind = 'plain'): PixelBuf {
  const b = new PixelBuf(W, H);
  const { height, arm } = kind === 'tall' ? POWER_POLE_TALL : POWER_POLE;
  const [far, near] = powerPoleTies(line, kind);
  /** on the arm, -1 at the far insulator to 1 at the near one */
  const on = (s: number, z: number): Point => [
    (far.x * (1 - s) + near.x * (1 + s)) * 0.5,
    (far.y * (1 - s) + near.y * (1 + s)) * 0.5,
    z,
  ];
  if (kind === 'tall') {
    // across the line; seen along that, spread along it
    const turn = POLE_TURN[line] + (line === 'yx' ? 0 : Math.PI / 2);
    for (const s of [-1, 1]) {
      const r = s * POWER_POLE_TALL.legs;
      const foot: Point = [Math.cos(turn) * r, Math.sin(turn) * r, 0];
      bar(b, foot, [0, 0, height - 1.5], PAL.timber[2], 2);
    }
  }
  const from = kind === 'tall' ? height - 2 : 0;
  bar(b, [0, 0, from], [0, 0, height], PAL.timber[2], 2);
  bar(b, [0, 0, from + 0.2], [0, 0, height], PAL.timber[0]);
  bar(b, on(-1, arm.at - 0.3), on(1, arm.at - 0.3), PAL.timber[1]);
  for (const s of [-1, 1]) {
    bar(b, [0, 0, arm.at - 1.3], on(s * 0.7, arm.at - 0.4), PAL.iron[0]);
    bar(b, on(s, arm.at - 0.1), on(s, arm.at), PAL.white);
  }
  b.outline(PAL.outline, 170);
  return b;
}

/** Without a turn it is the post alone, for a bracket drawn in code. */
function mast(turn: number | null): PixelBuf {
  const b = new PixelBuf(W, H);
  const angle = (turn ?? 0) * MAST_TURN;
  const at = (out: number, z: number): Point => [Math.cos(angle) * out, Math.sin(angle) * out, z];
  const { height, reach, contact, carrier } = MAST;
  bar(b, at(0, 0), at(0, height), PAL.iron[2], 2);
  bar(b, at(0, 0.3), at(0, height), PAL.iron[3]);
  if (turn !== null) {
    bar(b, at(0, carrier + 0.4), at(reach, carrier), PAL.iron[0]);
    bar(b, at(0, contact), at(reach, carrier), PAL.iron[0]);
    bar(b, at(reach * 0.35, contact + 0.45), at(reach, contact), PAL.iron[2]);
    for (const z of [contact, carrier + 0.35]) bar(b, at(0.3, z), at(0.7, z), PAL.white);
  }
  b.outline(PAL.outline, 150);
  return b;
}

function mastEnd(turn: number): PixelBuf {
  const b = mast(null);
  const angle = turn * MAST_TURN;
  const at = (out: number, z: number): Point => [Math.cos(angle) * out, Math.sin(angle) * out, z];
  for (const z of [MAST_END.contact, MAST_END.carrier])
    bar(b, at(0.3, z), at(MAST_END.reach, z), PAL.white);
  return b;
}

function takeoff(line: PoleLine): PixelBuf {
  const b = new PixelBuf(W, H);
  const [ax, ay] = poleAcross(line);
  const at = (across: number, along: number, z: number): Point => [
    across * ax + along * ay,
    across * ay + along * ax,
    z,
  ];
  const beam = TAKEOFF.at - 0.8;
  for (const s of [-1, 1]) {
    bar(b, at(s * 2.25, 0.5, 0), at(s * 2.25, 0, beam), PAL.iron[2]);
    bar(b, at(s * 2.25, -0.3, 0), at(s * 2.25, 0, beam), PAL.iron[0], 2);
  }
  bar(b, at(-2.5, 0, beam), at(2.5, 0, beam), PAL.iron[3]);
  for (const x of TAKEOFF.across) bar(b, at(x, 0, beam + 0.2), at(x, 0, TAKEOFF.at), PAL.white);
  b.outline(PAL.outline, 130);
  return b;
}

function stayAnchor(): PixelBuf {
  const b = new PixelBuf(W, H);
  b.rect(OX - 3, OY - 2, 7, 3, PAL.stone[0]);
  b.rect(OX - 2, OY - 3, 5, 1, PAL.stone[1]);
  b.set(OX, OY - 4, PAL.iron[3]);
  b.outline(PAL.outline, 170);
  return b;
}

function shedAnchor(axis: LineAxis): PixelBuf {
  const b = new PixelBuf(W, H);
  const at = (out: number, across: number, z: number) => placed(axis, across, out, z);
  for (const s of [-1, 0, 1]) bar(b, at(0, s * 0.2, -0.3), at(0, s * 0.2, 0.75), PAL.iron[0]);
  for (const z of [0, SHED_ANCHOR.carrier])
    bar(b, at(0, 0, z), at(SHED_ANCHOR.reach, 0, z), PAL.white);
  return b;
}

function serviceBracket(): PixelBuf {
  const b = new PixelBuf(W, H);
  bar(b, [-0.5, 0, -0.4], [-0.5, 0, 0], PAL.iron[0]);
  bar(b, [-0.5, 0, -0.2], [0, 0, -0.2], PAL.iron[2]);
  bar(b, [0, 0, -0.2], [0, 0, 0], PAL.white);
  return b;
}

function plantBracket(axis: LineAxis, size: PlantBracketSize): PixelBuf {
  const b = new PixelBuf(W, H);
  const { out, up, half } = PLANT_BRACKET,
    long = half[size];
  const at = (across: number, reach: number, z: number) => placed(axis, across, reach, z);
  for (const s of [-1, 1])
    bar(b, at(s * long * 0.7, 0, -0.4), at(s * long * 0.7, out, 0), PAL.iron[0]);
  bar(b, at(-long - 0.25, out, 0), at(long + 0.25, out, 0), PAL.iron[2], 2);
  for (const s of [-1, 0, 1]) bar(b, at(s * long, out, 0.15), at(s * long, out, up), PAL.white);
  return b;
}

function lvInsulators(): PixelBuf {
  const b = new PixelBuf(W, H);
  const { half, up } = LV_INSULATORS;
  bar(b, [0, -half, 0], [0, half, 0], PAL.iron[0]);
  for (const s of [-1, 1]) {
    bar(b, [0, s * half, 0.1], [0, s * half, up], PAL.timber[1], 2);
    bar(b, [0, s * half, up], [0, s * half, up], PAL.white, 2);
  }
  return b;
}

/** The plain names are the first picture of each, for menus. */
export function addElectricFrames(ab: AtlasBuilder) {
  const add = (key: string, b: PixelBuf) => ab.add(key, b.toImageData(), OX, OY);
  for (const axis of LINE_AXES) {
    add(pylonFrame(axis), pylon(axis));
    add(pylonFarFrame(axis), pylon(axis, true));
    add(shedAnchorFrame(axis), shedAnchor(axis));
  }
  for (let k = 0; k < PYLON_TAP.turns; k++) add(`structures/pylon_tap_${k}`, pylonTap(k));
  for (const line of POLE_LINES) add(takeoffFrame(line), takeoff(line));
  for (const line of POLE_LINES)
    for (const kind of ['plain', 'corner', 'tall'] as const)
      add(powerPoleFrame(line, kind), powerPole(line, kind));
  for (let k = 0; k < MAST_TURNS; k++) {
    add(`structures/mast_${k}`, mast(k));
    add(`structures/mast_end_${k}`, mastEnd(k));
  }
  for (const axis of LINE_AXES)
    for (const size of ['wide', 'small'] as const)
      add(plantBracketFrame(axis, size), plantBracket(axis, size));
  add('structures/pylon', pylon('x'));
  add('structures/power_line', powerPole('x'));
  add('structures/mast', mast(0));
  add('structures/mast_post', mast(null));
  add('structures/takeoff', takeoff('x'));
  add(STAY_ANCHOR_FRAME, stayAnchor());
  add(SERVICE_BRACKET_FRAME, serviceBracket());
  add(LV_INSULATORS_FRAME, lvInsulators());
}
