import { UP } from '../art/tubeArt';
import { HALF_H, HALF_W } from '../engine/iso';
import { stretchShare } from '../world/clearance';
import type { TrackClass } from '../world/track';
import { dropOf } from './belowPath';

/*
 * The sunk ramp of a line going below: a trough with walls that leads down to a portal. The line
 * in it is the guideway's or the tube's own picture (`raisedBeam.ts`, `hyperTube.ts`) and shows in
 * the ramp's window (`rampWindow`); a railway's track is painted into the trough itself.
 */

type Pt = { x: number; y: number };
/** 1: the line runs along x; 0: along y. */
type Dir = 0 | 1;

/**
 * How far over the bed of a line the floor of its trough lies, and half the trough's width, tiles.
 */
const TROUGH = {
  maglev: { floor: 0.08, half: 0.4 },
  hyperloop: { floor: 1.0, half: 0.33 },
  narrow: { floor: 0, half: 0.27 },
  branch: { floor: 0, half: 0.34 },
  main: { floor: 0, half: 0.38 },
  trunk: { floor: 0, half: 0.41 },
} as const satisfies Record<TrackClass, { floor: number; half: number }>;
/** How high the kerb round the trough stands, and the wall over its portal. */
const KERB = 0.07,
  PARAPET = 0.2,
  KERB_W = 0.07;
/** The bed of `line` over the ground, tiles, `a` tiles out from the portal of a ramp of `ramp`. */
export function rampBed(line: TrackClass, ramp: number, a: number): number {
  return -dropOf(line) * stretchShare(Math.max(0, a), ramp);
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
export function troughLength(line: TrackClass, ramp: number): number {
  // a railway's lies in it to the foot of the ramp
  if (TROUGH[line].floor)
    for (let a = 0; a < ramp; a += 0.02)
      if (rampBed(line, ramp, a) + TROUGH[line].floor >= 0) return a;
  return ramp;
}

/** What all of that lies in, world px from the middle of the portal at the ground. */
export function troughOutline(dir: Dir, away: boolean, kind: TrackClass, ramp: number): Pt[] {
  const v = TROUGH[kind].half + 0.24,
    ends = [-0.24, troughLength(kind, ramp) + 0.24];
  return ends.flatMap((a) =>
    [-v, v].flatMap((side) => [0, PARAPET + 0.02].map((z) => rampPoint(dir, away, a, side, z))),
  );
}

/** The trough of a ramp with its walls and portal, the portal's middle at the origin of `c`. */
export function paintTrough(
  c: CanvasRenderingContext2D,
  dir: Dir,
  away: boolean,
  kind: TrackClass,
  ramp: number,
  snow = false,
  /** lays the line's own track on the floor, where it is painted here */
  track?: () => void,
) {
  const { half, floor } = TROUGH[kind],
    end = troughLength(kind, ramp),
    at = (a: number, v: number, z: number) => rampPoint(dir, away, a, v, z),
    deep = (a: number) => Math.min(0, rampBed(kind, ramp, a) + floor),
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
  track?.();
  if (away) {
    const f = deep(0);
    fill(c, [at(0, -half, f), at(0, half, f), at(0, half, 0), at(0, -half, 0)], head);
    fill(c, opening(dir, kind, ramp), '#0c1118');
    c.strokeStyle = '#e2ded2';
    c.lineWidth = 0.9;
    line(c, opening(dir, kind, ramp));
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
export function opening(dir: Dir, kind: TrackClass, ramp: number): Pt[] {
  const { half, floor } = TROUGH[kind],
    f = rampBed(kind, ramp, 0) + floor,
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
export function rampWindow(dir: Dir, away: boolean, kind: TrackClass): Pt[] {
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

/** What of the same lies past the portal's line: the part of a car that has gone in. */
export function pastWindow(dir: Dir, away: boolean): Pt[] {
  const a0 = away ? 0 : -0.1,
    z = away ? -0.07 : PARAPET,
    far = 14,
    up = rampPoint(dir, away, a0, -far, z),
    down = rampPoint(dir, away, a0, far, z),
    side = rampPoint(dir, away, -far, 0, 0).x > 0 ? 600 : -600;
  return [up, { x: up.x + side, y: up.y - 400 }, { x: down.x + side, y: down.y + 400 }, down];
}
