import { HALF_H, HALF_W } from '../engine/iso';

/*
 * The Hyperloop Tube as drawn: a glazed pipe held high on slim concrete pylons. One tile of it comes
 * in parts, so that a pod runs inside it (render/hyperTube.ts) and its whole picture is the ghost
 * and the build bar's icon (trackIllustrated.ts): the pylon, the far half with the dark inside, the
 * near half of glass, the snow on its crown and the light that runs along it at night.
 */

/** Screen px of one tile of height, in the game's 2:1 projection. */
export const UP = HALF_W * 1.2247;
/**
 * The tube's radius and the height of its axis over the ground, in tiles. Its underside, 1.07, is
 * clear of the contact wire (6.1 m, 0.98) and of a maglev's roof on the guideway (1.03).
 */
export const TUBE_R = 0.21;
export const TUBE_AXIS = 1.28;
/** How far over the ground a pod's underside is, in tiles: the pod fills the middle of the bore. */
export const TUBE_FLOOR = TUBE_AXIS - 0.18;
/** The same in world px: how much higher than the ground a pod is drawn. */
export const TUBE_FLOOR_PX = TUBE_FLOOR * UP;
/** How high a pylon's cradle holds the tube, in tiles. */
export const TUBE_HEAD = TUBE_AXIS - TUBE_R * 0.55;
/** How high over the ground the tube's picture reaches, in world px. */
export const TUBE_TOP_PX = (TUBE_AXIS + TUBE_R * 1.1) * UP;

/** 1: the line runs along x on this tile; 0: along y. */
export type TubeDir = 0 | 1;

/**
 * What lies on the ground under a tube's frame: the line it crosses, whole, and the tube's shadow.
 * The tube itself stands in the objects layer (`render/hyperTube.ts`), and the frame without this
 * holds both, for the ghost and the build bar. Any other frame is its own.
 */
export const underTube = (frame: string) =>
  frame.replace(/^track\/(?=(?:straight|crossing)_hyperloop_)/, 'track/under_');
/** A straight of tube between two pylons, for the ghost; a crossing has none anyway. */
export const tubeUnheld = (frame: string) =>
  frame.replace(/^track\/(?=straight_hyperloop_)/, 'track/unheld_');
/**
 * The same under a guideway held off the ground: the line it passes over, whole, and a shadow; two
 * shadows where what it passes over is off the ground too (`both`).
 */
export const underBeam = (frame: string, both = false) =>
  underTube(
    both
      ? frame.replace(/^(track\/crossing)_[a-z]+_[a-z]+_/, '$1_hyperloop_hyperloop_')
      : frame.replace(/^(track\/(?:straight|crossing)_)maglev_/, '$1hyperloop_'),
  );

/** The near half shows from this angle to its opposite: the camera looks down from +x, +y. */
const SEEN = Math.atan2(0.8165, 1);
const FAR = [SEEN + Math.PI / 2, SEEN + (Math.PI * 3) / 2] as const,
  NEAR = [SEEN - Math.PI / 2, SEEN + Math.PI / 2] as const;
const CONCRETE = { lit: '#cbc7bc', shade: '#959289', cap: '#dcd8cd', wet: '#6f7470' };

/**
 * How many times as thick a post `head` tiles high is as one that holds the tube over level ground:
 * a tall one is stouter, so that it does not look like a pole.
 */
export const postGirth = (head: number) => Math.min(1.6, Math.max(1, 1 + (head - 1.3) * 0.32));

/**
 * The painter of one tile of tube along `dir`, its ground's middle at (ox, oy) of canvas `c`. The
 * tube is `lift` world px higher than over level ground at `t`, -0.5 to 0.5 along the tile, where
 * it climbs or stands over another line; the posts stand on (ox, oy) as they are.
 */
export function tubePainter(
  c: CanvasRenderingContext2D,
  dir: TubeDir,
  ox: number,
  oy: number,
  lift?: (t: number) => number,
) {
  // along the line and across it (toward the camera), in world px per tile
  const a = dir ? { x: HALF_W, y: HALF_H } : { x: -HALF_W, y: HALF_H },
    b = dir ? { x: -HALF_W, y: HALF_H } : { x: HALF_W, y: HALF_H };
  type P = { x: number; y: number };
  const at = (t: number, across: number, z: number): P => ({
    x: ox + a.x * t + b.x * across,
    y: oy + a.y * t + b.y * across - z * UP,
  });
  const ring = (t: number, th: number, r = TUBE_R) => {
    const p = at(t, r * Math.cos(th), TUBE_AXIS + r * Math.sin(th));
    if (lift) p.y -= lift(t);
    return p;
  };
  const path = (pts: P[]) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
  };
  const poly = (pts: P[], fill: string) => {
    path(pts);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  };
  const stroke = (pts: P[], colour: string, width: number) => {
    path(pts);
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.stroke();
  };
  const steps = (from: number, to: number, n = 16) =>
    Array.from({ length: n + 1 }, (_, k) => from + ((to - from) * k) / n);
  /** The places along the line a run is drawn through: its ends, and between them where it bends. */
  const run = (from: number, to: number) => steps(from, to, lift ? 12 : 1);
  const arc = (t: number, from: number, to: number, colour: string, width: number, r = TUBE_R) =>
    stroke(
      steps(from, to).map((th) => ring(t, th, r)),
      colour,
      width,
    );
  const along = (th: number, colour: string, width: number, r = TUBE_R) =>
    stroke(
      run(-0.5, 0.5).map((t) => ring(t, th, r)),
      colour,
      width,
    );
  const shell = (from: number, to: number, t0 = -0.5, t1 = 0.5) => [
    ...steps(from, to).map((th) => ring(t0, th)),
    ...run(t0, t1).map((t) => ring(t, to)),
    ...steps(to, from).map((th) => ring(t1, th)),
    ...run(t1, t0).map((t) => ring(t, from)),
  ];
  const start = () => {
    c.globalAlpha = 1;
    c.lineCap = 'butt';
    c.lineJoin = 'round';
  };
  // light comes from the upper left: the face that looks left is lit
  const acrossFill = dir ? CONCRETE.lit : CONCRETE.shade,
    alongFill = dir ? CONCRETE.shade : CONCRETE.lit;
  /** A block from `z0` to `z1`, half sizes along and across the line at its foot and its head. */
  const block = (z0: number, z1: number, foot: [number, number], head = foot) => {
    const [w0, d0] = foot,
      [w1, d1] = head;
    poly([at(-w0, d0, z0), at(w0, d0, z0), at(w1, d1, z1), at(-w1, d1, z1)], acrossFill);
    poly([at(w0, -d0, z0), at(w0, d0, z0), at(w1, d1, z1), at(w1, -d1, z1)], alongFill);
    poly([at(-w1, -d1, z1), at(w1, -d1, z1), at(w1, d1, z1), at(-w1, d1, z1)], CONCRETE.cap);
  };
  return {
    /**
     * The pylon under the middle of the tile, a slim tapering post that opens into a cradle, for a
     * tube `more` tiles higher over its foot than over level ground.
     */
    pylon(wet: boolean, more = 0) {
      this.post(wet, TUBE_HEAD + more, [0.07, 0.19]);
    },
    /** A post of the same family, `head` tiles high, that opens out to `cap` along and across. */
    post(wet: boolean, head: number, cap: [number, number]) {
      start();
      // a low one is all foot and head
      const neck = Math.max(head * 0.45, head - 0.265),
        k = postGirth(head),
        wide = k * (0.8 + 0.2 * k);
      const base = at(0, 0, 0);
      const oval = (rx: number, colour: string, alpha: number, dx = 0) => {
        c.globalAlpha = alpha;
        c.beginPath();
        c.ellipse(base.x + dx, base.y, rx * k, (rx * k) / 2, 0, 0, Math.PI * 2);
        c.fillStyle = colour;
        c.fill();
        c.globalAlpha = 1;
      };
      if (wet) {
        // the ring of light water round a post that stands in it
        oval(6.4, '#cfe9e6', 0.35);
        oval(4.9, '#2f5f66', 0.45);
      } else {
        oval(7.5, '#1c2a16', 0.12, 2);
        oval(5.4, '#1c2a16', 0.18, 1);
        block(0, 0.05 * k, [0.115 * k, 0.135 * k]);
      }
      block(wet ? -0.03 : 0.05 * k, neck, [0.062 * wide, 0.085 * wide], [0.048 * k, 0.062 * k]);
      if (wet) {
        c.globalAlpha = 0.55;
        for (const [a0, b0, a1, b1] of [
          [-0.062, 0.085, 0.062, 0.085],
          [0.062, -0.085, 0.062, 0.085],
        ].map((p) => p.map((v) => v * wide)))
          poly(
            [at(a0, b0, -0.03), at(a1, b1, -0.03), at(a1, b1, 0.06), at(a0, b0, 0.06)],
            CONCRETE.wet,
          );
        c.globalAlpha = 1;
      }
      block(neck, head, [0.048 * k, 0.062 * k], [Math.max(cap[0], 0.055 * k), cap[1]]);
    },
    /** The far half: the dark inside, the strip the pods ride over, far hoops; a collar on a pylon. */
    far(collar: boolean) {
      start();
      c.globalAlpha = 0.36;
      poly(shell(...FAR), '#27405a');
      c.globalAlpha = 1;
      along(-Math.PI / 2, '#8d959d', 4, TUBE_R * 0.97);
      along(-Math.PI / 2, '#c9cfd5', 1.6, TUBE_R * 0.9);
      along(Math.PI * 0.86, '#aeb7c0', 0.8);
      for (const t of [-0.5, 0.5]) arc(t, ...FAR, '#93a0ac', 0.9);
      if (collar) arc(0, ...FAR, '#8795a2', 1.8, TUBE_R * 1.04);
      else arc(0, ...FAR, '#93a0ac', 0.8);
    },
    /** The near half: glass with its glints, two rails and the hoops. */
    near(collar: boolean) {
      start();
      c.globalAlpha = 0.16;
      poly(shell(...NEAR), '#c4e2f2');
      c.globalAlpha = 0.18;
      poly(shell(NEAR[0], NEAR[0] + 0.7), '#3d5d78');
      c.globalAlpha = 0.6;
      along(SEEN + 0.95, '#ffffff', 1.5);
      c.globalAlpha = 0.22;
      along(SEEN + 0.55, '#ffffff', 2.4);
      c.globalAlpha = 1;
      for (const th of [SEEN + 1.25, SEEN - 0.95]) {
        along(th, '#5f6d7a', 1.1);
        along(th, th > SEEN ? '#f3f6f8' : '#c3ccd4', 0.6);
      }
      const hoop = (t: number, width: number, r: number) => {
        arc(t, ...NEAR, '#55626e', width + 0.9, r);
        arc(t, NEAR[0], SEEN - 0.2, '#b9c3cc', width, r);
        arc(t, SEEN - 0.2, NEAR[1], '#f4f7f9', width, r);
      };
      for (const t of [-0.5, 0.5]) hoop(t, 0.7, TUBE_R);
      if (collar) hoop(0, 1.9, TUBE_R * 1.05);
      else hoop(0, 0.6, TUBE_R);
    },
    /** The snow that lies along the crown, its lower rim uneven; it meets the next tile's. */
    snow() {
      start();
      const rim = steps(-0.5, 0.5, 12),
        low = (t: number) => 0.92 - 0.13 * Math.cos(t * Math.PI * 2) - 0.07 * Math.sin(t * 25);
      c.globalAlpha = 0.5;
      poly(
        [...rim.map((t) => ring(t, 2.1)), ...rim.reverse().map((t) => ring(t, low(t) - 0.12))],
        '#b9c8d6',
      );
      c.globalAlpha = 0.94;
      poly(
        [
          ...rim.map((t) => ring(t, low(t), TUBE_R * 1.03)),
          ...rim.reverse().map((t) => ring(t, 2.2, TUBE_R * 1.03)),
        ],
        '#eef3f6',
      );
      c.globalAlpha = 1;
    },
    /** The light strip along the floor of the tube, by night. */
    glow() {
      start();
      for (const [width, alpha] of [
        [5, 0.07],
        [2.6, 0.13],
        [0.9, 0.4],
      ]) {
        c.globalAlpha = alpha;
        along(SEEN - 0.95, '#d3e8ee', width, TUBE_R * 0.96);
      }
      c.globalAlpha = 1;
    },
  };
}
