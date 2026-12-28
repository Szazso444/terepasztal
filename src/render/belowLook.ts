import type { Graphics } from 'pixi.js';
import { UP } from '../art/tubeArt';
import { tileToWorld, type Vec2 } from '../engine/iso';
import type { TrackClass } from '../world/track';
import { dropOf, groundLevel, stretchOf, type BelowPath } from './belowPath';

/*
 * How a line below shows: through the water it runs under, always, and through whatever stands over
 * it while it is revealed. The look of the revealed line is `REVEALED`, and nothing else knows it.
 */

export interface BoreLook {
  /** the inside of the bore, its two edges and the lamps along it */
  body: number;
  bodyAlpha: number;
  rim: number;
  rimAlpha: number;
  rimWidth: number;
  /** the hoops of its wall; 0: none */
  hoop: number;
  lamp: number;
  /** how strongly the lamps shine by night */
  shine: number;
  /** how strongly the floor the line runs on shows */
  floor: number;
  /** the earth cut open round it */
  earth?: boolean;
  /** drawn over all that stands, not under it */
  over?: boolean;
  /** how much shows of what stands over the line, and how dark the rest of the land is */
  above: number;
  veil: number;
  /** the trains in it */
  car: { tint: number; alpha: number };
}

export const LOOKS = {
  water: {
    body: 0x0b3444,
    bodyAlpha: 0.5,
    rim: 0xb9eef0,
    rimAlpha: 0.6,
    rimWidth: 1.1,
    hoop: 0.42,
    lamp: 0xffe2a0,
    shine: 0.4,
    floor: 0.4,
    above: 1,
    veil: 0,
    car: { tint: 0x9fd6dc, alpha: 0.62 },
  },
  /** a glass bore on the ground, what stands over it faint */
  glass: {
    body: 0x1f3a56,
    bodyAlpha: 0.6,
    rim: 0xe6f3ff,
    rimAlpha: 0.95,
    rimWidth: 1.1,
    hoop: 0.4,
    lamp: 0xffd98a,
    shine: 0.8,
    floor: 0.48,
    above: 0.35,
    veil: 0,
    car: { tint: 0xffffff, alpha: 1 },
  },
  /** a dark trench over everything */
  trench: {
    body: 0x1a1f29,
    bodyAlpha: 0.92,
    rim: 0xd9dfe6,
    rimAlpha: 0.9,
    rimWidth: 1.1,
    hoop: 0.4,
    lamp: 0xffd98a,
    shine: 0.8,
    floor: 0.7,
    earth: true,
    over: true,
    above: 1,
    veil: 0.12,
    car: { tint: 0xffffff, alpha: 1 },
  },
  /** two bright lines over a dimmed land */
  lines: {
    body: 0x0e1826,
    bodyAlpha: 0.18,
    rim: 0xffffff,
    rimAlpha: 0.95,
    rimWidth: 1.3,
    hoop: 0,
    lamp: 0x8fe3ff,
    shine: 0.6,
    floor: 0,
    over: true,
    above: 1,
    veil: 0.35,
    car: { tint: 0xffffff, alpha: 0.8 },
  },
} as const satisfies Record<string, BoreLook>;

/** The look of a line below while it is revealed. */
export const REVEALED: BoreLook = LOOKS.glass;

/** The middle of the bore over the ground of its line, and its radius, tiles. */
const AXIS = -0.42,
  /** a railway's bed lies lower under its wire, and its cars with it */
  RAIL_AXIS = -0.72;
export const axisOf = (cls: TrackClass) =>
  cls === 'maglev' || cls === 'hyperloop' ? AXIS : RAIL_AXIS;
export const BORE_R = 0.36;
/** The bore's half width on the screen, world px: a round pipe is as wide whichever way it runs. */
const HALF = BORE_R * 32 * Math.SQRT2;
/** How far along the line two hoops stand, and two lamps, tiles. */
const HOOPS = 0.5,
  LAMPS = 1;

interface Spot {
  /** on the screen */
  x: number;
  y: number;
  /** along the line, and the way it runs there on the map */
  s: number;
  way: Vec2;
}

/** The middle of the bore on the screen from `from` to `to` along `path`. */
function middle(path: BelowPath, from: number, to: number, levelPx: number): Spot[] {
  const line = stretchOf(path, from, to);
  return line.map(({ p, s }, i) => {
    const a = line[Math.max(0, i - 1)].p,
      b = line[Math.min(line.length - 1, i + 1)].p,
      d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      w = tileToWorld(p.x, p.y);
    return {
      x: w.x,
      y: w.y - groundLevel(path, s) * levelPx - axisOf(path.cls) * UP,
      s,
      way: { x: (b.x - a.x) / d, y: (b.y - a.y) / d },
    };
  });
}

/** The line `d` px beside the middle one on the screen. */
function beside(line: readonly Spot[], d: number): Vec2[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)],
      b = line[Math.min(line.length - 1, i + 1)],
      l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: p.x - ((b.y - a.y) / l) * d, y: p.y + ((b.x - a.x) / l) * d };
  });
}

const trace = (g: Graphics, pts: readonly Vec2[], dy = 0) =>
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y + dy) : g.moveTo(p.x, p.y + dy)));

/** Half a hoop of the wall round `c`: its far side, or the one toward the camera. */
function hoop(c: Spot, near: boolean): Vec2[] {
  const n = { x: -c.way.y, y: c.way.x },
    // the angle round the pipe that looks at the camera
    seen = Math.atan2(0.5, (n.x + n.y) * 0.6124),
    from = seen + (near ? -Math.PI / 2 : Math.PI / 2);
  return Array.from({ length: 13 }, (_, i) => {
    const th = from + (Math.PI * i) / 12,
      off = tileToWorld(n.x * Math.cos(th) * BORE_R, n.y * Math.cos(th) * BORE_R);
    return { x: c.x + off.x, y: c.y + off.y - Math.sin(th) * BORE_R * UP };
  });
}

/** What one stretch of bore is drawn into: under its trains, over them, and its lamps. */
export interface BoreLayers {
  back: Graphics;
  front: Graphics;
  lamps: Graphics;
  /** their light, by night */
  glow?: Graphics;
}

/** Draw the bore of `path` between its mouths in `look`. */
export function drawBore(
  { back, front, lamps, glow }: BoreLayers,
  path: BelowPath,
  look: BoreLook,
  levelPx: number,
) {
  const [a, b] = path.mouths,
    line = middle(path, a.at, b.at, levelPx);
  if (look.earth)
    for (const [width, alpha] of [
      [2.4, 0.1],
      [2.1, 0.12],
      [1.8, 0.16],
      [1.55, 0.22],
    ]) {
      trace(back, line);
      back.stroke({ color: 0x2a2119, width: HALF * width, alpha, cap: 'butt', join: 'round' });
    }
  trace(back, line);
  back.stroke({ color: look.body, width: HALF * 2, alpha: look.bodyAlpha, join: 'round' });
  if (look.floor) {
    trace(back, line, 0.24 * UP);
    back.stroke({ color: 0x5d6a75, width: HALF * 0.72, alpha: look.floor, join: 'round' });
  }
  if (look.floor && path.cls !== 'maglev' && path.cls !== 'hyperloop')
    // the two rails of a railway on its floor
    for (const side of [-1, 1]) {
      const rails = line.map((p) => {
        const off = tileToWorld(-p.way.y * side * 0.11, p.way.x * side * 0.11);
        return { x: p.x + off.x, y: p.y + off.y };
      });
      trace(back, rails, (axisOf(path.cls) + dropOf(path.cls)) * UP);
      back.stroke({ color: 0xc3ccd2, width: 0.9, alpha: look.floor, join: 'round' });
    }
  const spots = (step: number, from: number) =>
    stepsAlong(line, step, from).map((s) => middle(path, s - 0.02, s + 0.02, levelPx)[0]);
  if (look.hoop) {
    const at = spots(HOOPS, 0);
    for (const c of at) trace(back, hoop(c, false));
    back.stroke({ color: look.rim, width: 0.6, alpha: look.hoop * 0.6 });
    for (const c of at) trace(front, hoop(c, true));
    front.stroke({ color: look.rim, width: 0.7, alpha: look.hoop * 0.7 });
  }
  for (const side of [-1, 1]) {
    trace(back, beside(line, side * HALF));
    back.stroke({ color: look.rim, width: look.rimWidth, alpha: look.rimAlpha, join: 'round' });
  }
  // the glint along the wall between the trains and the eye
  const upper = line[0].x < line[line.length - 1].x ? -1 : 1;
  trace(front, beside(line, upper * HALF * 0.55));
  front.stroke({ color: 0xffffff, width: 1.6, alpha: 0.3 * look.rimAlpha, join: 'round' });
  if (glow) {
    trace(glow, line, 0.2 * UP);
    glow.stroke({ color: look.lamp, width: HALF * 0.9, alpha: 0.16, join: 'round' });
  }
  for (const c of spots(LAMPS, 0.25)) {
    const [p] = beside(
      [c, { ...c, x: c.x + c.way.x - c.way.y, y: c.y + (c.way.x + c.way.y) / 2 }],
      upper * (HALF - 2),
    );
    for (const [r, alpha] of [
      [5, 0.12],
      [2.6, 0.3],
      [1, 0.95],
    ])
      lamps.circle(p.x, p.y, r).fill({ color: look.lamp, alpha });
    for (const [r, alpha] of [
      [13, 0.1],
      [7, 0.2],
      [3, 0.45],
    ])
      glow?.circle(p.x, p.y, r).fill({ color: look.lamp, alpha });
  }
}
/** Places `step` apart along a line, the first `from` after its start. */
function stepsAlong(line: readonly Spot[], step: number, from: number): number[] {
  const out: number[] = [];
  for (let s = line[0].s + from; s <= line[line.length - 1].s + 1e-6; s += step) out.push(s);
  return out;
}
