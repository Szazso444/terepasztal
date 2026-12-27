import { UP } from '../art/tubeArt';
import { HALF_H, HALF_W } from '../engine/iso';
import { rampShare } from '../world/clearance';

/*
 * The guideway and the tube where they run below: the sunk ramp that leads down to a portal, and
 * the closed bore the line runs in, seen through what lies over it. Pictures only; `layer` and
 * order are the caller's.
 */

type Pt = { x: number; y: number };
export type BelowLine = 'maglev' | 'hyperloop';
/** 1: the line runs along x; 0: along y. */
type Dir = 0 | 1;

/** The straight tiles a ramp takes. */
export const RAMP = 6;
/**
 * How far the bed of each line comes down, tiles of height, so that what runs on it is under the
 * ground with a roof over it; how far over that bed the floor of the trough lies; and half the
 * trough's width.
 */
const TROUGH = {
  maglev: { drop: 1.2, floor: 0.08, half: 0.4 },
  hyperloop: { drop: 1.7, floor: 1.0, half: 0.33 },
} as const;
/** How high the kerb round the trough stands, and the wall over its portal. */
const KERB = 0.07,
  PARAPET = 0.2,
  KERB_W = 0.07;
/** How high over the ground the middle of the bore lies, and its radius. */
export const BORE_AXIS = -0.42;
export const BORE_R = 0.36;

/** The bed of `line` over the ground, tiles, `a` tiles out from the portal. */
export function rampBed(line: BelowLine, a: number): number {
  return -TROUGH[line].drop * rampShare(Math.max(0, a), RAMP);
}

const mix = (a: string, b: string, t: number) => {
  const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16),
    u = Math.min(1, Math.max(0, t));
  return `rgb(${[1, 3, 5].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * u)).join()})`;
};
const line = (c: CanvasRenderingContext2D, pts: readonly Pt[]) => {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
};
const fill = (c: CanvasRenderingContext2D, pts: readonly Pt[], colour: string) => {
  line(c, pts);
  c.closePath();
  c.fillStyle = colour;
  c.fill();
};

/**
 * A place of a ramp on the screen, world px from the middle of its portal at the ground: `a` tiles
 * out from the portal, `v` across toward the camera, `z` tiles up. `away`: the line goes down away
 * from the camera, so that the portal faces it.
 */
export function rampPoint(dir: Dir, away: boolean, a: number, v: number, z: number): Pt {
  const k = away ? 1 : -1,
    s = dir ? 1 : -1;
  return {
    x: s * HALF_W * (k * a - v),
    y: HALF_H * (k * a + v) - z * UP,
  };
}

/** Where the trough begins, tiles out from the portal. */
export function troughLength(line: BelowLine): number {
  for (let a = 0; a < RAMP; a += 0.02) if (rampBed(line, a) + TROUGH[line].floor >= 0) return a;
  return RAMP;
}

/** The trough of a ramp with its walls and portal, the portal's middle at the origin of `c`. */
export function paintTrough(
  c: CanvasRenderingContext2D,
  dir: Dir,
  away: boolean,
  kind: BelowLine,
  snow = false,
) {
  const { half, floor } = TROUGH[kind],
    end = troughLength(kind),
    at = (a: number, v: number, z: number) => rampPoint(dir, away, a, v, z),
    deep = (a: number) => Math.min(0, rampBed(kind, a) + floor),
    n = 36,
    steps = Array.from({ length: n + 1 }, (_, i) => (end * i) / n),
    // the wall of a trough along x looks to the left, into the light
    lit = dir ? '#c9c5ba' : '#a9a69b',
    head = dir ? '#a5a298' : '#c4c0b5';
  c.lineJoin = 'round';
  // the made ground round it
  for (const [w, alpha] of [
    [0.2, 0.16],
    [0.13, 0.22],
  ]) {
    c.globalAlpha = alpha;
    fill(
      c,
      [
        at(-w, -half - w, 0),
        at(end + w, -half - w, 0),
        at(end + w, half + w, 0),
        at(-w, half + w, 0),
      ],
      '#2b2a20',
    );
  }
  c.globalAlpha = 1;
  c.save();
  line(c, [at(0, -half, 0), at(end, -half, 0), at(end, half, 0), at(0, half, 0)]);
  c.closePath();
  c.clip();
  for (let i = 0; i < n; i++) {
    const [a, b] = [steps[i], steps[i + 1]],
      dark = Math.min(1, -deep((a + b) / 2) / 1.1);
    fill(
      c,
      [at(a, -half, deep(a)), at(b, -half, deep(b)), at(b, half, deep(b)), at(a, half, deep(a))],
      mix('#8b887d', '#2c2f33', dark ** 0.8),
    );
    fill(
      c,
      [at(a, -half, deep(a)), at(b, -half, deep(b)), at(b, -half, 0), at(a, -half, 0)],
      mix(lit, '#6d6d6c', 0.75 * Math.max(0, 1 - a / 1.6)),
    );
  }
  // the wall's joints, and its foot in the dark
  c.strokeStyle = '#5b5a53';
  c.lineWidth = 0.45;
  c.globalAlpha = 0.6;
  for (let a = 0.5; a < end; a += 0.5) {
    line(c, [at(a, -half, deep(a)), at(a, -half, 0)]);
    c.stroke();
  }
  c.globalAlpha = 0.5;
  c.lineWidth = 1.2;
  c.strokeStyle = '#22252a';
  line(
    c,
    steps.map((a) => at(a, -half, deep(a))),
  );
  c.stroke();
  c.globalAlpha = 1;
  if (away) {
    const f = deep(0);
    fill(c, [at(0, -half, f), at(0, half, f), at(0, half, 0), at(0, -half, 0)], head);
    fill(c, opening(dir, kind), '#0c1118');
    c.strokeStyle = '#e2ded2';
    c.lineWidth = 0.9;
    line(c, opening(dir, kind));
    c.stroke();
  }
  c.restore();
  const kerb = (v0: number, v1: number) => {
    fill(c, [at(0, v1, 0), at(end, v1, 0), at(end, v1, KERB), at(0, v1, KERB)], lit);
    if (!away) fill(c, [at(0, v0, 0), at(0, v1, 0), at(0, v1, KERB), at(0, v0, KERB)], head);
    fill(
      c,
      [at(0, v0, KERB), at(end, v0, KERB), at(end, v1, KERB), at(0, v1, KERB)],
      snow ? '#ffffff' : '#dedacf',
    );
    if (away) fill(c, [at(end, v0, 0), at(end, v1, 0), at(end, v1, KERB), at(end, v0, KERB)], head);
  };
  kerb(-half - KERB_W, -half);
  const wall = () => {
    const v = half + KERB_W,
      t = away ? -0.1 : 0,
      o = away ? 0 : -0.1,
      face = Math.max(t, o),
      back = Math.min(t, o),
      near = away ? face : back;
    fill(c, [at(near, -v, 0), at(near, v, 0), at(near, v, PARAPET), at(near, -v, PARAPET)], head);
    fill(c, [at(back, v, 0), at(face, v, 0), at(face, v, PARAPET), at(back, v, PARAPET)], lit);
    fill(
      c,
      [at(back, -v, PARAPET), at(face, -v, PARAPET), at(face, v, PARAPET), at(back, v, PARAPET)],
      snow ? '#ffffff' : '#e6e2d6',
    );
  };
  if (away) wall();
  kerb(half, half + KERB_W);
  if (!away) wall();
}

/** The opening of a portal that faces the camera, world px from its middle at the ground. */
export function opening(dir: Dir, kind: BelowLine): Pt[] {
  const { half, floor } = TROUGH[kind],
    f = rampBed(kind, 0) + floor,
    w = half - 0.05,
    top = -0.07,
    round = 0.16;
  const pts: Pt[] = [rampPoint(dir, true, 0, -w, f)];
  for (let i = 0; i <= 12; i++) {
    const th = Math.PI * (1 - i / 12);
    pts.push(rampPoint(dir, true, 0, Math.cos(th) * w, top - round + Math.sin(th) * round));
  }
  pts.push(rampPoint(dir, true, 0, w, f));
  return pts;
}

/**
 * What a line on a ramp and its trains show in, world px from the portal's middle: all over the near
 * kerb, on the open side of the portal.
 */
export function rampWindow(dir: Dir, away: boolean, kind: BelowLine): Pt[] {
  const { half } = TROUGH[kind],
    v = half + KERB_W,
    far = 14,
    // facing the camera, under the lintel; looking away, over the wall's top
    z = away ? -0.07 : PARAPET,
    a0 = away ? 0 : -0.1;
  const corner = rampPoint(dir, away, a0, v, away ? KERB : z),
    out = rampPoint(dir, away, far, v, KERB),
    // the portal's own line, on up the screen from the corner
    up = rampPoint(dir, away, a0, -far, z);
  return [
    corner,
    ...(away ? [] : [rampPoint(dir, away, 0.12, v, KERB)]),
    out,
    { x: out.x, y: Math.min(out.y, up.y) - 400 },
    { x: up.x, y: Math.min(out.y, up.y) - 400 },
    up,
  ];
}

/** How a bore is shown: through water, or through what stands over it in one of three ways. */
export type BoreLook = 'water' | 'glass' | 'band' | 'lines' | 'sunk';
const SEEN = Math.atan2(0.8165, 1);

/** One tile of bore along `dir`, the middle of its tile on the ground at the origin of `c`. */
export function paintBore(c: CanvasRenderingContext2D, dir: Dir, look: BoreLook, near = false) {
  const s = dir ? 1 : -1,
    at = (t: number, v: number, z: number): Pt => ({
      x: s * HALF_W * (t - v),
      y: HALF_H * (t + v) - z * UP,
    }),
    ring = (t: number, th: number, r = BORE_R) =>
      at(t, r * Math.cos(th), BORE_AXIS + r * Math.sin(th)),
    arc = (t: number, from: number, to: number, r = BORE_R) =>
      Array.from({ length: 21 }, (_, i) => ring(t, from + ((to - from) * i) / 20, r)),
    stroke = (pts: Pt[], colour: string, width: number, alpha = 1) => {
      c.globalAlpha = alpha;
      line(c, pts);
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.stroke();
      c.globalAlpha = 1;
    },
    [low, high] = [SEEN - Math.PI / 2, SEEN + Math.PI / 2],
    shell = [ring(-0.5, low), ring(0.5, low), ring(0.5, high), ring(-0.5, high)],
    along = (th: number, r = BORE_R) => [ring(-0.5, th, r), ring(0.5, th, r)];
  c.lineCap = 'butt';
  const T = {
    water: { body: '#0b3444', alpha: 0.5, rim: '#b9eef0', rimA: 0.6, hoop: 0.42, lamp: '#ffe2a0' },
    glass: {
      body: '#101b2b',
      alpha: 0.74,
      rim: '#cfe6ff',
      rimA: 0.95,
      hoop: 0.55,
      lamp: '#ffd98a',
    },
    sunk: { body: '#1f3a56', alpha: 0.6, rim: '#e6f3ff', rimA: 0.95, hoop: 0.4, lamp: '#ffd98a' },
    band: { body: '#1a1f29', alpha: 0.92, rim: '#d9dfe6', rimA: 0.9, hoop: 0.4, lamp: '#ffd98a' },
    lines: { body: '#0e1826', alpha: 0.18, rim: '#ffffff', rimA: 0.95, hoop: 0, lamp: '#8fe3ff' },
  }[look];
  if (near) {
    // over the train: the glints of the wall between it and the eye
    stroke(along(SEEN + 0.9), '#ffffff', 1.6, 0.35 * T.rimA);
    if (T.hoop) for (const t of [-0.5, 0]) stroke(arc(t, low, high), T.rim, 0.7, T.hoop * 0.7);
    return;
  }
  if (look === 'band')
    // the earth cut open round it, soft at its edges
    for (const [w, alpha] of [
      [0.85, 0.1],
      [0.75, 0.12],
      [0.66, 0.16],
      [0.57, 0.22],
    ]) {
      c.globalAlpha = alpha;
      fill(
        c,
        [
          at(-0.5, -w, BORE_AXIS),
          at(0.5, -w, BORE_AXIS),
          at(0.5, w, BORE_AXIS),
          at(-0.5, w, BORE_AXIS),
        ],
        '#2a2119',
      );
    }
  c.globalAlpha = T.alpha;
  fill(c, shell, T.body);
  c.globalAlpha = 1;
  // the floor it runs on, and the lamps along the far wall
  if (look !== 'lines') {
    c.globalAlpha = T.alpha * 0.8;
    fill(
      c,
      [
        at(-0.5, -0.2, BORE_AXIS - 0.26),
        at(0.5, -0.2, BORE_AXIS - 0.26),
        at(0.5, 0.2, BORE_AXIS - 0.26),
        at(-0.5, 0.2, BORE_AXIS - 0.26),
      ],
      '#5d6a75',
    );
    c.globalAlpha = 1;
  }
  if (T.hoop)
    for (const t of [-0.5, 0]) stroke(arc(t, high, high + Math.PI), T.rim, 0.6, T.hoop * 0.6);
  for (const th of [low, high]) stroke(along(th), T.rim, look === 'lines' ? 1.3 : 1.1, T.rimA);
  const lamp = ring(-0.25, high + 0.5, BORE_R * 0.96);
  for (const [r, a] of [
    [5, 0.12],
    [2.6, 0.3],
    [1, 0.95],
  ]) {
    c.globalAlpha = a;
    c.beginPath();
    c.arc(lamp.x, lamp.y, r, 0, Math.PI * 2);
    c.fillStyle = T.lamp;
    c.fill();
  }
  c.globalAlpha = 1;
}
