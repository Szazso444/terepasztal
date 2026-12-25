/**
 * How a step of the sand desert shows: a bank of blown sand. It has no drawn edge of one width as a
 * kerb has. Its rim is worn by the wind, here crisp and there round; the side away from the sun is
 * darkest right under it and runs out softly over the ground below, the side toward the sun is warm
 * and bare. The ground above a rim is swept and pale. As with every bank (bank.ts) it is light only.
 */
import { surfaceNoise } from '../terrainMaterials';

export interface SandBank {
  /** how much of the point lies on the slope, 0 to 1 */
  on: number;
  /** the side it looks to: 1 to the light, -1 away from it */
  face: number;
  /** how near the rim it is on the slope, 0 at the foot to 1 */
  up: number;
  /** the rim itself, where it is crisp, 0 to 1 */
  rim: number;
  /** level ground right before the foot of one, and right behind a rim, 0 to 1 */
  toe: number;
  brow: number;
}
export const newSandBank = (): SandBank => ({ on: 0, face: 0, up: 0, rim: 0, toe: 0, brow: 0 });
/** Tiles over which the slope is read, the bend of its rim, and the ground before and behind it. */
const SLOPE = 0.07,
  BEND = 0.11,
  WIDE = 0.52;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Reads the bank at (x, y) of the surface `height`, world point (wx, wy), `step` world px to a level. */
export function sandBankAt(
  height: (x: number, y: number) => number,
  step: number,
  x: number,
  y: number,
  wx: number,
  wy: number,
  out: SandBank,
) {
  // wind draws long lines: it wanders broadly, and nothing frays it
  const px = x + (surfaceNoise(wx * 1.15, wy * 1.15, 5221) - 0.5) * 0.24,
    py = y + (surfaceNoise(wx * 1.15 + 31, wy * 1.15 - 17, 5221) - 0.5) * 0.24,
    at = (dx: number, dy: number) => height(px + dx, py + dy) / step,
    here = at(0, 0),
    e = at(SLOPE, 0),
    w = at(-SLOPE, 0),
    s = at(0, SLOPE),
    n = at(0, -SLOPE),
    gx = (e - w) / (2 * SLOPE),
    gy = (s - n) / (2 * SLOPE),
    steep = Math.hypot(gx, gy);
  let higher = 0,
    lower = 0;
  for (const [dx, dy] of ROUND) {
    const d = at(dx, dy) - here;
    if (d > 0) higher += Math.min(1, d);
    else lower += Math.min(1, -d);
  }
  out.on = unit((steep - 0.3) / 1.1);
  // the side it looks to is read over the whole bank, so that it turns round a corner and has no fold
  const wx2 = at(WIDE, 0) - at(-WIDE, 0) + (e - w) * 1.5,
    wy2 = at(0, WIDE) - at(0, -WIDE) + (s - n) * 1.5,
    far = Math.hypot(wx2, wy2);
  out.face = far > 0.05 ? (wx2 - wy2) / far / Math.SQRT2 : 0;
  out.up = higher + lower > 0 ? lower / (higher + lower) : 0;
  out.toe = Math.min(1, higher * 0.72) * (1 - out.on);
  out.brow = Math.min(1, lower * 0.72) * (1 - out.on);
  out.rim = 0;
  if (out.up > 0.35) {
    const bend = at(BEND, 0) + at(-BEND, 0) + at(0, BEND) + at(0, -BEND) - 4 * here,
      crisp = unit((surfaceNoise(wx / 1.3 + 7, wy / 1.3 - 3, 5223) - 0.3) / 0.3);
    // a line, wherever the ground bends most
    out.rim = unit((-bend - 0.42) / 0.22) * unit((0.9 - out.on) / 0.4) * (0.25 + 0.75 * crisp);
  }
}
const ROUND = [
  [WIDE, 0],
  [-WIDE, 0],
  [0, WIDE],
  [0, -WIDE],
] as const;

/** What of red, green and blue is left under a rim away from the sun, and of the ground below a bank. */
const TURNED = [0.74, 0.62, 0.5],
  LOW = [0.94, 0.89, 0.81],
  /** the side to the sun, the rim, and the swept ground above it */
  SUNNY = [252, 222, 160],
  COOL = [240, 220, 184],
  RIM = [255, 240, 200],
  PALE = [246, 220, 164];

/** Lays the light of `bank` over `color`, as much as `share` says; `high` levels up, `cold` in winter. */
export function lightSand(
  color: number[],
  bank: SandBank,
  share: number,
  wx: number,
  wy: number,
  high: number,
  cold: number,
) {
  const { on, face, up, rim, toe, brow } = bank;
  if (on + rim + toe + brow <= 0) return;
  const away = unit(-face * 0.9 + 0.42),
    sunny = 1 - away,
    warm = 1 - 0.35 * cold,
    // the wind's ripples run along a slope, each at one height
    wave =
      on > 0
        ? Math.sin((high + 0.5 * surfaceNoise(wx * 1.3, wy * 1.3, 5225)) * 24) * on * share
        : 0,
    dark = share * away * (on * (0.5 + 0.5 * up) + toe * toe * 0.36),
    bright = share * sunny * on * 0.62,
    low = share * toe * (0.55 + 0.45 * sunny),
    pale = share * brow * (0.1 + 0.26 * away);
  for (let c = 0; c < 3; c++) {
    let v = color[c];
    v *= 1 + (LOW[c] - 1) * low * warm;
    v *= 1 + (TURNED[c] - 1) * dark * (c ? warm : 1);
    v += (SUNNY[c] + (COOL[c] - SUNNY[c]) * cold - v) * bright;
    v += (PALE[c] - v) * pale * warm;
    v *= 1 + 0.035 * wave * (1 + away);
    v += (RIM[c] - v) * rim * share * (0.3 + 0.35 * away);
    color[c] = v;
  }
}
