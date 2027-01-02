/**
 * How the desert lies: where the wind has heaped up dunes, where the ground between them is bare
 * stone or dried clay, where a wadi winds through and where an oasis is. A function of the world's
 * position, asked by the ground (desert.ts), by what stands on it (places/desert.ts) and by the
 * sand that blows (dunePlumes.ts).
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';
import { alongWind, duneAt, GREAT, newPoint } from './dunes';

const step = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface DesertSpot {
  /** how high the dunes stand, 0 (none) to 1, on ground with nothing beside it that stops them */
  dunes: number;
  /** dried clay: above 0 */
  pan: number;
  /** bare stony ground: above 0 */
  stony: number;
  /** tiles from the middle of the nearest wadi's bed, below 0 on its one side; far off: 9 */
  wadi: number;
  /** how wide its bed is there, 0 (it has run out) to 1 */
  bed: number;
  /** how much the wadi's bank on this side looks toward the viewer, -1 to 1 */
  faces: number;
  /** tiles from the middle of an oasis; far off: 9 */
  oasis: number;
}

/** Tiles across the country a wadi winds through, and across the fields of dunes. */
const WADI = 19,
  FIELD = 9;
/** Half the width of a wadi's bed, tiles. */
export const BED = 0.42;

/** The way to the middle of an oasis, bent so that its green has no round edge. */
const ragged = (wx: number, wy: number, way: number) =>
  way > 5
    ? way
    : way +
      (surfaceNoise(wx / 1.3 + 2.2, wy / 1.3 - 7.7, 4113) - 0.5) * 1.5 * Math.min(1, way / 0.8);

const country = (wx: number, wy: number) =>
  surfaceNoise(wx / WADI + 5.3, wy / WADI - 2.9, 4121) +
  (surfaceNoise(wx / 4.3, wy / 4.3, 4123) - 0.5) * 0.16 +
  (surfaceNoise(wx / 1.7, wy / 1.7, 4125) - 0.5) * 0.035;

/** How the desert lies at world point (wx, wy), `way` tiles from an oasis (oases.ts). */
export function desertAt(wx: number, wy: number, way: number, out: DesertSpot): DesertSpot {
  const here = country(wx, wy) - 0.5,
    gx = (country(wx + 0.4, wy) - 0.5 - here) / 0.4,
    gy = (country(wx, wy + 0.4) - 0.5 - here) / 0.4,
    g = Math.hypot(gx, gy);
  // where the country is all level no bed can be told, and here and there it runs out in the sand
  out.bed =
    step((g - 0.011) / 0.012) * step((surfaceNoise(wx / 7, wy / 7 + 4.4, 4127) - 0.33) / 0.12);
  const wadi = Math.max(-9, Math.min(9, here / Math.max(0.016, g))),
    off = Math.abs(wadi),
    oasis = ragged(wx, wy, way),
    field =
      surfaceNoise(wx / FIELD + 1.7, wy / FIELD + 8.1, 4131) * 0.75 +
      surfaceNoise(wx / 3.4, wy / 3.4, 4133) * 0.25,
    clear = (1 - out.bed * (1 - step((off - 0.9) / 1.3))) * step((oasis - 2) / 1.6);
  out.wadi = wadi;
  out.faces = g > 1e-6 ? -(gx + gy) / g / Math.SQRT2 : 0;
  out.oasis = oasis;
  out.dunes = step((field - 0.37) / 0.12) * clear;
  out.stony = (0.42 - field) * 7;
  out.pan = Math.min(
    (0.4 - field) * 9,
    (surfaceNoise(wx / 6 - 4.1, wy / 6 + 3.3, 4135) - 0.4) * 8,
    (off - 0.9) * 1.2,
    (oasis - 2.4) * 1.2,
  );
  return out;
}
/** Tiles from one gravel fan to the next, at the most one to a square of the land. */
const FAN = 10;
/** How far inside a fan of gravel world point (wx, wy) lies, below 0 outside: narrow at its head and wide where it ends. */
export function fanAt(wx: number, wy: number) {
  const i = Math.floor(wx / FAN),
    j = Math.floor(wy / FAN),
    roll = (n: number) => hash2(i * 5 + n, j * 5 - n, 4161);
  if (roll(1) > 0.65) return -9;
  const turn = 0.2 + roll(2) * 1.2,
    dx = wx - (i + 0.3 + 0.2 * roll(3)) * FAN,
    dy = wy - (j + 0.3 + 0.2 * roll(4)) * FAN,
    down = (dx * Math.cos(turn) + dy * Math.sin(turn)) / 3.6,
    side = Math.abs(dy * Math.cos(turn) - dx * Math.sin(turn));
  if (down <= 0 || down >= 1) return -9;
  return Math.min((0.25 + 1.1 * down - side) * 1.6, (1 - down) * 3, down * 6);
}
/** Tiles from the middle of the nearest shallow wash, where the last rain ran and dry shrubs stand in line; far off: 9. */
export function rillAt(wx: number, wy: number) {
  const at = (x: number, y: number) => surfaceNoise(x / 8 - 36.17, y / 8 + 33.81, 4163) - 0.5,
    here = at(wx, wy);
  const lasts = surfaceNoise(wx / 6 + 39.2, wy / 6 + 17.04, 4165);
  if (Math.abs(here) > 0.12 || lasts < 0.4) return 3;
  // (it runs out softly, and is asked for at the points of a lattice)
  return Math.min(
    3,
    Math.abs(here) /
      Math.max(0.03, Math.hypot(at(wx + 0.3, wy) - here, at(wx, wy + 0.3) - here) / 0.3) +
      (1 - Math.min(1, (lasts - 0.4) / 0.14)) * 1.4,
  );
}
export const newSpot = (): DesertSpot => ({
  dunes: 0,
  pan: 0,
  stony: 0,
  wadi: 9,
  bed: 0,
  faces: 0,
  oasis: 9,
});

/** How far the rows of dunes are bent along the wind at a point of the world, tiles. */
/** Tiles from one broad swell to the next, about. */
const APART = 10;
/**
 * The light of the broad swells at world point (wx, wy), 1 on the side to the sun, -1 on the other: long low backs of
 * sand, one to a wide flat, that rise a hand over it. They are painted alone.
 */
export function broadAt(wx: number, wy: number) {
  wx += 3;
  wy += 6;
  const i = Math.floor(wx / APART),
    j = Math.floor(wy / APART);
  let light = 0;
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const roll = (n: number) => hash2(a * 7 + n, b * 7 - n, 5923),
        // along the picture, give and take: its one side looks up and to the left
        turn = -0.785 + (roll(1) - 0.5) * 0.9,
        dx = wx - (a + 0.2 + 0.6 * roll(2)) * APART,
        dy = wy - (b + 0.2 + 0.6 * roll(3)) * APART,
        along = (dx * Math.cos(turn) + dy * Math.sin(turn)) / (2.6 + 1.6 * roll(4)),
        // it bends, and is nowhere of one breadth
        off =
          dy * Math.cos(turn) - dx * Math.sin(turn) + 0.35 * Math.sin(along * 2.2 + 6 * roll(5)),
        q0 = off / (0.75 + 0.45 * roll(6) - 0.3 * along * along);
      if (Math.abs(along) >= 1 || q0 <= -1.6 || q0 >= 1.07) continue;
      let q = q0;
      // the side away from the sun is the shorter and the darker
      if (q > 0) q *= 1.5;
      const k = (1 - along * along) ** 1.5 * (1 - (q / 1.6) ** 2) ** 2;
      light -= 1.9 * q * k;
    }
  return Math.max(-1, Math.min(1, light));
}
export const bendAt = (wx: number, wy: number) =>
  (surfaceNoise(wx / 5.5, wy / 5.5, 4141) - 0.5) * 2.6;

const here = newSpot(),
  dune = newPoint();
/** Whether world point (wx, wy), `way` tiles from an oasis, lies on the steep side of a dune: nothing grows there. */
export function onSlipFace(wx: number, wy: number, way: number) {
  const [a, b] = alongWind(wx, wy);
  duneAt(GREAT, a + bendAt(wx, wy), b, desertAt(wx, wy, way, here).dunes, dune);
  return (
    (dune.crest < 9 && dune.crest > -0.18 && dune.height > 0.12) ||
    // nor in what slides down from it
    (dune.foot < 1.1 && dune.above > 0.2)
  );
}
