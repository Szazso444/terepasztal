import { AtlasBuilder, type AtlasImage } from '../engine/atlas';
import {
  ANIMAL_RESOLUTION,
  Paint,
  any,
  caps,
  ell,
  finish,
  lit,
  type Shape,
  type V,
} from './animals';
import { mix, type RGB } from './palette';

/**
 * The wild animals and the birds, painted from shapes as the farm animals are (animals.ts): two
 * texels to a world pixel, one light from the upper left, a soft contact shadow under what stands.
 * Ground animals face left or right. A bird in flight is a small model of body, neck, tail and two
 * jointed wings, turned to nine headings from straight up the screen to straight down it (the other
 * side of the circle is the mirror picture) and flapped through eight moments and a glide.
 *
 * Sizes are against the farm's cow, 22 px from nose to tail: a red stag is about as long, a fawn
 * half of it, a hare a third. The birds are drawn a little large, or a crow would be two texels.
 */

export const GROUND_SPECIES = [
  'stag',
  'hind',
  'fawn',
  'boar',
  'piglet',
  'fox',
  'hare',
  'chamois',
] as const;
export type GroundSpecies = (typeof GROUND_SPECIES)[number];
export const QUAD_POSES = [
  'up',
  'lower',
  'graze',
  'lie',
  'walk0',
  'walk1',
  'walk2',
  'walk3',
  'run0',
  'run1',
] as const;
export type QuadPose = (typeof QUAD_POSES)[number];

/** Waders stand and walk on the ground; a frog sits or leaps; a duck floats. */
export const WADERS = ['stork', 'heron'] as const;
export const WADER_POSES = ['up', 'lower', 'graze', 'walk0', 'walk1', 'walk2', 'walk3'] as const;
export const FROG_POSES = ['up', 'run0'] as const;
export const DUCKS = ['drake', 'duck'] as const;
export const DUCK_POSES = ['swim0', 'swim1', 'graze'] as const;

export const BIRD_SPECIES = [
  'goose',
  'crane',
  'stork',
  'duck',
  'buzzard',
  'crow',
  'swallow',
  'gull',
  'heron',
] as const;
export type BirdSpecies = (typeof BIRD_SPECIES)[number];
/** Headings drawn: 0 is up the screen, 4 is to the right, 8 is down the screen. */
export const BIRD_HEADINGS = 9;
export const FLAP_FRAMES = 8;
/** The wings held out, after the flap frames. */
export const GLIDE_FRAME = FLAP_FRAMES;

export const groundFrame = (species: string, pose: string, facing: 'l' | 'r') =>
  `wildlife/${species}_${pose}_${facing}`;
export const birdFrame = (species: BirdSpecies, heading: number, frame: number) =>
  `wildlife/bird_${species}_${heading}_${frame}`;
export const SHADOW_FRAME = 'wildlife/birdshadow';

const R = ANIMAL_RESOLUTION;
const INK: RGB = [44, 34, 40];
const DARK: RGB = [34, 30, 52];
const far = (c: RGB) => mix(c, DARK, 0.34);

// ---------------------------------------------------------------- ground animals

/** A canvas of `l`..`r` by `t`..2 world px round the foot, painted facing left and mirrored for right. */
function stage(l: number, r: number, t: number, flip: boolean) {
  const w = Math.ceil((r - l) * R),
    h = Math.ceil(-t * R) + 3,
    ox = Math.round((flip ? r : -l) * R),
    oy = h - 3,
    body = new Paint(w, h, ox, oy, 1),
    ground = new Paint(w, h, ox, oy, 1),
    M = (s: Shape): Shape =>
      flip ? { x0: -s.x1, y0: s.y0, x1: -s.x0, y1: s.y1, has: (x, y) => s.has(-x, y) } : s,
    paint = (s: Shape, base: RGB, k = 1, a = 1, within?: Shape) =>
      body.fill(M(s), lit(base, M(s), k), a, within && M(within)),
    shadow = (cx: number, rx: number, ry: number, alpha = 0.38) => {
      const s = M(ell(cx, -0.3, rx, ry)),
        mx = (s.x0 + s.x1) / 2;
      ground.fill(s, (x, y) => {
        const d = Math.hypot((x - mx) / rx, (y + 0.3) / ry);
        return [20, 26, 32, alpha * Math.max(0, 1 - d * d * 0.7)];
      });
    };
  return { body, ground, paint, shadow, ax: ox, ay: oy };
}

interface Quad {
  coat: RGB;
  belly: RGB;
  head: RGB;
  muzzle: RGB;
  hoof: RGB;
  /** body half length and half height */
  rx: number;
  ry: number;
  leg: number;
  legR: number;
  neck: number;
  neckR: number;
  headR: number;
  /** how far the muzzle reaches past the head */
  snout: number;
  ear: number;
  /** the neck's angle with the head up (negative is upward) */
  lift: number;
}

const QUADS: Record<GroundSpecies, Quad> = {
  stag: {
    coat: [156, 94, 54],
    belly: [206, 166, 122],
    head: [146, 88, 52],
    muzzle: [218, 194, 160],
    hoof: [62, 46, 40],
    rx: 6.2,
    ry: 3.2,
    leg: 7,
    legR: 0.85,
    neck: 5.4,
    neckR: 2,
    headR: 1.9,
    snout: 2,
    ear: 2,
    lift: -1.05,
  },
  hind: {
    coat: [176, 118, 72],
    belly: [222, 188, 142],
    head: [166, 110, 68],
    muzzle: [222, 198, 166],
    hoof: [62, 46, 40],
    rx: 5.6,
    ry: 2.8,
    leg: 6.4,
    legR: 0.75,
    neck: 4.8,
    neckR: 1.5,
    headR: 1.65,
    snout: 1.8,
    ear: 2.2,
    lift: -1.05,
  },
  fawn: {
    coat: [190, 128, 76],
    belly: [232, 204, 164],
    head: [182, 122, 74],
    muzzle: [228, 206, 176],
    hoof: [70, 52, 44],
    rx: 3.4,
    ry: 1.9,
    leg: 4.6,
    legR: 0.55,
    neck: 2.8,
    neckR: 1,
    headR: 1.4,
    snout: 1.1,
    ear: 1.7,
    lift: -1.0,
  },
  boar: {
    coat: [110, 86, 72],
    belly: [146, 118, 96],
    head: [98, 78, 68],
    muzzle: [186, 138, 126],
    hoof: [54, 42, 40],
    rx: 5.4,
    ry: 3.4,
    leg: 3,
    legR: 1,
    neck: 2.4,
    neckR: 2.5,
    headR: 2.2,
    snout: 2.6,
    ear: 1.6,
    lift: -0.05,
  },
  piglet: {
    coat: [188, 140, 92],
    belly: [220, 184, 136],
    head: [172, 126, 84],
    muzzle: [200, 150, 132],
    hoof: [70, 52, 44],
    rx: 3,
    ry: 1.9,
    leg: 1.9,
    legR: 0.6,
    neck: 1,
    neckR: 1.4,
    headR: 1.4,
    snout: 1.4,
    ear: 1,
    lift: -0.1,
  },
  fox: {
    coat: [216, 116, 46],
    belly: [244, 226, 200],
    head: [212, 112, 46],
    muzzle: [244, 232, 212],
    hoof: [70, 48, 44],
    rx: 4.2,
    ry: 2,
    leg: 3.4,
    legR: 0.6,
    neck: 2.6,
    neckR: 1.4,
    headR: 1.65,
    snout: 1.7,
    ear: 1.9,
    lift: -0.75,
  },
  hare: {
    coat: [170, 136, 96],
    belly: [228, 212, 184],
    head: [168, 134, 96],
    muzzle: [214, 192, 164],
    hoof: [120, 96, 72],
    rx: 2.8,
    ry: 2.1,
    leg: 1.7,
    legR: 0.65,
    neck: 1.4,
    neckR: 1.1,
    headR: 1.45,
    snout: 0.7,
    ear: 3.6,
    lift: -1.1,
  },
  chamois: {
    coat: [132, 94, 62],
    belly: [180, 144, 104],
    head: [226, 208, 174],
    muzzle: [96, 72, 56],
    hoof: [54, 42, 38],
    rx: 4.6,
    ry: 2.7,
    leg: 5,
    legR: 0.75,
    neck: 3.6,
    neckR: 1.4,
    headR: 1.6,
    snout: 1.4,
    ear: 1.4,
    lift: -1.15,
  },
};

/** Where a leg's foot is from its hip, and how far off the ground, in one pose. */
function step(pose: QuadPose, front: boolean, farSide: boolean, stride: number): V {
  if (pose.startsWith('walk')) {
    // diagonal pairs move together
    const phase = (Number(pose.slice(4)) / 4) * Math.PI * 2 + (front === farSide ? Math.PI : 0);
    return [-Math.cos(phase) * stride * 0.45, Math.max(0, Math.sin(phase)) * stride * 0.3];
  }
  if (pose === 'run0') return [(front ? -1 : 1) * stride * 0.85, stride * 0.3];
  if (pose === 'run1') return [(front ? 1 : -1) * stride * 0.4, stride * 0.25];
  return [0, 0];
}

function paintQuad(kind: GroundSpecies, pose: QuadPose, flip: boolean) {
  const q = QUADS[kind],
    lie = pose === 'lie',
    reach = q.rx + q.neck + q.headR + q.snout + 3,
    st = stage(-reach, q.rx + 8, -(q.leg + q.ry * 2 + q.neck + q.ear + 6), flip),
    { paint } = st,
    leap = pose === 'run0' ? q.leg * 0.28 : 0,
    bob = pose === 'walk1' || pose === 'walk3' ? 0.3 : 0,
    by = lie ? -q.ry * 0.95 : -(q.leg + q.ry * 0.55) - leap + bob,
    stride = Math.max(2.2, q.leg * 0.55),
    E = ell,
    C = caps;
  st.shadow(0.6, q.rx * (lie ? 1.45 : 1.3), Math.max(1, q.ry * 0.45), leap ? 0.26 : 0.4);
  const leg = (front: boolean, farSide: boolean) => {
    const hx = (front ? -1 : 1) * q.rx * 0.66 + (farSide ? 0.9 : 0),
      [dx, up] = step(pose, front, farSide, stride),
      foot: V = [hx + dx, -0.5 - up - leap],
      base = farSide ? far(q.coat) : q.coat,
      hip = by + q.ry * 0.25,
      // the knee bends forward in front, the hock backward behind
      kx = hx + dx * 0.4 + (front ? -0.2 : 0.9),
      ky = hip + (foot[1] - hip) * 0.55;
    paint(C(hx, hip, kx, ky, q.legR * (front ? 1.5 : 1.9), q.legR), base);
    paint(
      C(kx, ky, foot[0], foot[1] - 0.2, q.legR, q.legR * 0.72),
      farSide ? base : mix(base, q.hoof, 0.18),
    );
    paint(E(foot[0], foot[1], q.legR * 0.95, q.legR * 0.65), farSide ? far(q.hoof) : q.hoof);
  };
  if (!lie) {
    leg(true, true);
    leg(false, true);
  }
  // the tail behind the rump
  if (kind === 'fox') {
    const tip: V = pose.startsWith('run') ? [q.rx + 6, by - 0.6] : [q.rx + 4.6, by + 2.4];
    paint(C(q.rx * 0.8, by - 0.2, tip[0], tip[1], 1, 1.7), q.coat);
    paint(E(tip[0] + 0.3, tip[1] + 0.2, 1.3, 1.2), [242, 232, 214]);
  } else if (kind === 'boar' || kind === 'piglet') {
    paint(C(q.rx * 0.9, by - 1, q.rx + 1.6, by + 1.2, 0.45, 0.35), far(q.coat));
  }
  const barrel = any(
    E(0, by, q.rx, q.ry * 0.95),
    E(-q.rx * 0.45, by - q.ry * (kind === 'boar' ? 0.22 : 0.05), q.rx * 0.6, q.ry * 1.04),
    E(
      q.rx * (kind === 'hare' ? 0.35 : 0.5),
      by - (kind === 'hare' ? q.ry * 0.25 : 0),
      q.rx * 0.55,
      q.ry * (kind === 'hare' ? 1.12 : 0.96),
    ),
  );
  paint(barrel, q.coat);
  paint(E(0, by + q.ry * 0.72, q.rx * 0.75, q.ry * 0.45), q.belly, 0.7, 0.85, barrel);
  if (kind === 'stag' || kind === 'hind' || kind === 'chamois')
    // the pale rump patch and its short tail
    paint(
      E(q.rx * 0.95, by - q.ry * 0.15, q.rx * 0.22, q.ry * 0.55),
      kind === 'chamois' ? [222, 204, 170] : [234, 214, 176],
      0.6,
      1,
      barrel,
    );
  if (kind === 'stag' || kind === 'hind' || kind === 'fawn' || kind === 'chamois')
    paint(E(q.rx + 0.5, by - q.ry * 0.4, 0.9, 0.7), far(q.coat));
  if (kind === 'hare') paint(E(q.rx + 0.3, by - 0.2, 1.1, 1), [246, 242, 232]);
  if (kind === 'fawn')
    for (let i = 0; i < 7; i++)
      paint(
        E(-1.9 + i * 0.7, by - 1 + (i % 2) * 0.75, 0.34, 0.34),
        [246, 230, 196],
        0.3,
        0.95,
        barrel,
      );
  if (kind === 'piglet')
    for (let i = 0; i < 3; i++)
      paint(
        C(-2, by - 1.3 + i * 0.85, 2.3, by - 1.2 + i * 0.85, 0.27),
        [236, 208, 164],
        0.3,
        0.9,
        barrel,
      );
  if (kind === 'boar')
    // the bristle ridge over the shoulders
    for (let i = 0; i < 7; i++) {
      const x = -q.rx * 0.75 + i * 1.1;
      paint(C(x, by - q.ry * 1.02, x + 0.7, by - q.ry * 1.3 + i * 0.12, 0.55, 0.3), [70, 54, 50]);
    }
  if (!lie) {
    leg(true, false);
    leg(false, false);
  } else {
    paint(E(-q.rx * 0.65, -0.9, q.rx * 0.45, q.legR * 1.1), q.coat);
    paint(E(q.rx * 0.6, -1.3, q.rx * 0.42, q.ry * 0.5), mix(q.coat, DARK, 0.18));
  }
  // neck, head and what grows on it
  const down = pose === 'graze',
    n = down ? 1.15 : pose === 'lower' ? 0.2 : pose.startsWith('run') ? q.lift * 0.8 : q.lift,
    h = down ? 1.25 : pose === 'lower' ? 0.7 : kind === 'boar' || kind === 'piglet' ? 0.5 : 0.35,
    root: V = [-q.rx * 0.78, by - q.ry * 0.35],
    // a grazing neck is long enough to reach the grass
    len = down
      ? Math.max(q.neck, Math.min(q.neck * 1.25, (-root[1] - q.headR) / Math.sin(1.15)))
      : q.neck,
    hc: V = [root[0] - Math.cos(n) * len, Math.min(-q.headR, root[1] + Math.sin(n) * len)],
    d: V = [-Math.cos(h), Math.sin(h)],
    up: V = [-d[1], d[0]],
    at = (f: number, u: number): V => [hc[0] + d[0] * f + up[0] * u, hc[1] + d[1] * f + up[1] * u];
  paint(C(root[0] + q.rx * 0.18, root[1] + 0.5, hc[0], hc[1], q.neckR, q.neckR * 0.62), q.coat);
  const ear = (farSide: boolean) => {
    const a = at(farSide ? -q.headR * 0.2 : -q.headR * 0.75, q.headR * 0.5),
      tall = kind === 'hare',
      // ears stand up and lean back; a hare lays them flat when it runs
      lean: V =
        tall && pose.startsWith('run') ? [1, -0.25] : [farSide ? -0.1 : tall ? 0.3 : 0.55, -1],
      m = Math.hypot(lean[0], lean[1]),
      tip: V = [a[0] + (lean[0] / m) * q.ear, a[1] + (lean[1] / m) * q.ear];
    paint(
      C(a[0], a[1], tip[0], tip[1], q.ear * (tall ? 0.19 : 0.3), 0.3),
      farSide ? far(q.coat) : q.coat,
    );
    if (!farSide && kind !== 'boar' && kind !== 'piglet')
      paint(E(tip[0], tip[1], 0.45, 0.45), kind === 'fox' || tall ? [62, 46, 44] : q.muzzle, 0.3);
  };
  const antler = (farSide: boolean) => {
    const c: RGB = farSide ? [168, 140, 104] : [222, 200, 156],
      a = at(-0.3 + (farSide ? 0.9 : 0), q.headR * 0.7),
      mid: V = [a[0] + 1.2, a[1] - 3],
      tip: V = [mid[0] - 0.2, mid[1] - 3];
    paint(C(a[0], a[1], mid[0], mid[1], 0.55, 0.45), c);
    paint(C(mid[0], mid[1], tip[0], tip[1], 0.45, 0.28), c);
    paint(C(a[0] + 0.4, a[1] - 1, a[0] - 1.6, a[1] - 2.4, 0.38, 0.25), c);
    paint(C(mid[0], mid[1], mid[0] + 2, mid[1] - 1.8, 0.38, 0.25), c);
    paint(C(mid[0] - 0.1, mid[1] - 1.4, mid[0] - 1.6, mid[1] - 2.8, 0.34, 0.22), c);
  };
  if (kind === 'stag') antler(true);
  ear(true);
  paint(E(hc[0], hc[1], q.headR * 1.15, q.headR, d), q.head);
  const mz = at(q.headR * 0.6 + q.snout * 0.55, -0.15);
  paint(
    C(hc[0], hc[1], mz[0], mz[1], q.headR * 0.8, q.headR * 0.45),
    kind === 'fox' ? q.coat : q.head,
  );
  if (kind === 'fox')
    paint(C(...at(0.2, -0.8), ...at(q.headR + q.snout, -0.5), 0.85, 0.4), q.muzzle);
  else paint(E(mz[0], mz[1], q.headR * 0.5, q.headR * 0.48, d), q.muzzle);
  paint(E(...at(q.headR * 0.6 + q.snout * 0.92, -0.05), 0.48, 0.45), INK, 0.3);
  if (kind === 'chamois')
    paint(
      C(...at(-0.4, 0.35), ...at(q.headR + q.snout * 0.6, -0.1), 0.45, 0.35),
      [74, 52, 42],
      0.3,
    );
  if (kind === 'boar')
    paint(C(...at(q.headR + 1.1, -1), ...at(q.headR + 1.6, 0.4), 0.4, 0.22), [240, 232, 206]);
  paint(E(...at(q.headR * 0.35, q.headR * 0.3), 0.42, 0.42), [30, 22, 26], 0.2);
  ear(false);
  if (kind === 'stag') antler(false);
  if (kind === 'chamois')
    for (const off of [0.6, -0.2]) {
      const a = at(off, q.headR * 0.8),
        b: V = [a[0] - 0.1, a[1] - 2.2];
      paint(C(a[0], a[1], b[0], b[1], 0.42, 0.35), [66, 52, 48]);
      paint(C(b[0], b[1], b[0] + 1.1, b[1] + 0.3, 0.35, 0.22), [66, 52, 48]);
    }
  return { buf: finish(st.body, st.ground, 200), ax: st.ax, ay: st.ay };
}

function paintWader(
  kind: (typeof WADERS)[number],
  pose: (typeof WADER_POSES)[number],
  flip: boolean,
) {
  const st = stage(-10, 8, -20, flip),
    { paint } = st,
    stork = kind === 'stork',
    body: RGB = stork ? [240, 236, 228] : [156, 168, 184],
    wing: RGB = stork ? [58, 54, 66] : [104, 118, 142],
    legs: RGB = stork ? [222, 84, 52] : [168, 140, 92],
    bill: RGB = stork ? [226, 92, 48] : [218, 172, 72],
    walk = pose.startsWith('walk') ? (Number(pose.slice(4)) / 4) * Math.PI * 2 : null,
    by = -8.6;
  st.shadow(0.5, 4.6, 1.3, 0.34);
  for (const farSide of [true, false]) {
    const phase = walk === null ? null : walk + (farSide ? Math.PI : 0),
      hx = farSide ? 0.9 : -0.3,
      dx = phase === null ? 0 : -Math.cos(phase) * 1.8,
      lift = phase === null ? 0 : Math.max(0, Math.sin(phase)) * 1.4,
      knee: V = [hx + dx * 0.4 + 0.5, -4.2 - lift * 0.6],
      c = farSide ? far(legs) : legs;
    paint(caps(hx, by + 1.4, knee[0], knee[1], 0.48, 0.42), c);
    paint(caps(knee[0], knee[1], hx + dx, -0.5 - lift, 0.42, 0.38), c);
    paint(caps(hx + dx, -0.45 - lift, hx + dx - 1.2, -0.3 - lift, 0.35, 0.25), c);
  }
  const trunk = any(ell(0.4, by, 4, 2.3, [-1, 0.28]), caps(1.6, by + 0.2, 5.6, by + 2, 1.7, 0.4));
  paint(trunk, body);
  paint(caps(-0.6, by - 0.4, 5.4, by + 1.7, 1.5, 0.45), wing, 0.8, 1, trunk);
  const head: V = pose === 'graze' ? [-6.6, -2] : pose === 'lower' ? [-6.8, -7] : [-4.6, -16],
    mid: V = pose === 'graze' ? [-5.8, -7] : pose === 'lower' ? [-5.2, -10.2] : [-2.4, -12.4];
  paint(caps(-2.6, by - 0.6, mid[0], mid[1], 1.1, 0.75), body);
  paint(caps(mid[0], mid[1], head[0], head[1], 0.75, 0.7), body);
  paint(ell(head[0], head[1], 1.35, 1.15), body);
  const tip: V =
    pose === 'graze'
      ? [head[0] - 2, -0.4]
      : pose === 'lower'
        ? [head[0] - 3, head[1] + 2.4]
        : [head[0] - 3.9, head[1] + 1];
  paint(caps(head[0] - 0.8, head[1] + 0.1, tip[0], tip[1], 0.6, 0.25), bill, 0.6);
  if (!stork)
    paint(caps(head[0] - 0.6, head[1] - 0.7, head[0] + 2.4, head[1] - 0.9, 0.45, 0.2), wing, 0.4);
  paint(ell(head[0] - 0.4, head[1] - 0.2, 0.36, 0.36), INK, 0.2);
  return { buf: finish(st.body, st.ground, 190), ax: st.ax, ay: st.ay };
}

function paintFrog(pose: (typeof FROG_POSES)[number], flip: boolean) {
  const st = stage(-5, 5, -8, flip),
    { paint } = st,
    c: RGB = [128, 172, 70],
    leap = pose === 'run0' ? 2.6 : 0;
  st.shadow(0, 2.2, 0.8, 0.3);
  if (leap) paint(caps(0.6, -leap - 0.8, 3, -0.8, 0.55, 0.35), far(c));
  else paint(ell(1, -0.9, 1.4, 0.8), far(c));
  paint(ell(0, -1.5 - leap, 2, 1.25, [-1, -0.5]), c);
  paint(ell(-1.5, -2.3 - leap, 1.1, 0.95), c);
  paint(ell(-1.7, -3.1 - leap, 0.5, 0.5), [226, 222, 150], 0.3);
  paint(ell(-1.85, -3.1 - leap, 0.22, 0.22), INK, 0);
  paint(caps(-1, -1.2 - leap, -1.7, -0.4 - leap * 0.7, 0.45, 0.35), c);
  return { buf: finish(st.body, st.ground, 170), ax: st.ax, ay: st.ay };
}

function paintDuck(kind: (typeof DUCKS)[number], pose: (typeof DUCK_POSES)[number], flip: boolean) {
  const st = stage(-7, 7, -9, flip),
    { paint } = st,
    drake = kind === 'drake',
    body: RGB = drake ? [176, 168, 160] : [164, 122, 82],
    breast: RGB = drake ? [124, 70, 54] : [184, 144, 100],
    head: RGB = drake ? [46, 124, 92] : [148, 108, 74],
    bill: RGB = drake ? [232, 188, 62] : [214, 132, 60],
    bob = pose === 'swim1' ? 0.3 : 0;
  // the water round it: a soft dark under the hull and a pale line at the waterline
  st.shadow(0, 5, 1.4, 0.24);
  st.body.fill(ell(0, -0.2, 4.8 + bob, 1.05), () => [222, 240, 244], 0.5);
  if (pose === 'graze') {
    paint(ell(0.4, -1.6, 2.6, 1.8), body);
    paint(caps(0.8, -2.4, 2.4, -4.8, 1.2, 0.35), drake ? [236, 232, 224] : body);
    paint(caps(2, -4.4, 2.6, -5.2, 0.55, 0.3), drake ? [42, 40, 52] : far(body));
  } else {
    const hull = any(ell(0.2, -1.8 + bob, 3.7, 1.8), caps(2, -2 + bob, 4.8, -3.2 + bob, 1.1, 0.35));
    paint(hull, body);
    paint(ell(-2.4, -1.6 + bob, 1.7, 1.5), breast, 0.8, 1, hull);
    paint(caps(-0.6, -2.4 + bob, 3, -2.2 + bob, 1, 0.4), far(body), 0.6, 0.9, hull);
    if (drake) paint(caps(3.8, -2.8 + bob, 4.8, -3.4 + bob, 0.7, 0.35), [42, 40, 52]);
    paint(caps(-2.4, -2.4 + bob, -3, -4 + bob, 1, 0.8), head);
    paint(ell(-3.2, -4.6 + bob, 1.45, 1.3), head);
    paint(caps(-4, -4.4 + bob, -5.6, -3.9 + bob, 0.6, 0.4), bill, 0.5);
    paint(ell(-3.6, -4.9 + bob, 0.32, 0.32), INK, 0.2);
  }
  return { buf: finish(st.body, st.ground, 180), ax: st.ax, ay: st.ay };
}

// ---------------------------------------------------------------- birds in flight

interface Flyer {
  /** body half length and radius, wing length from the body out, chord at the root */
  len: number;
  r: number;
  wing: number;
  chord: number;
  /** how far the neck reaches and the head's radius */
  neck: number;
  head: number;
  bill: number;
  tail: number;
  forked?: boolean;
  /** legs that trail behind the tail */
  legs?: number;
  back: RGB;
  belly: RGB;
  wings: RGB;
  /** the outer end of the wing, from `tipAt` of its length */
  tips: RGB;
  tipAt: number;
  /** the flight feathers along the trailing edge */
  trail?: RGB;
  headColour: RGB;
  billColour: RGB;
  tailColour: RGB;
}

const FLYERS: Record<BirdSpecies, Flyer> = {
  goose: {
    len: 3.6,
    r: 1.75,
    wing: 7.4,
    chord: 3.6,
    neck: 3.4,
    head: 1.15,
    bill: 1.4,
    tail: 1.6,
    back: [158, 138, 114],
    belly: [232, 222, 202],
    wings: [146, 130, 112],
    tips: [72, 62, 60],
    tipAt: 0.68,
    headColour: [104, 88, 76],
    billColour: [240, 146, 60],
    tailColour: [236, 232, 222],
  },
  crane: {
    len: 3.6,
    r: 1.55,
    wing: 9.6,
    chord: 3.8,
    neck: 4.6,
    head: 1,
    bill: 1.8,
    tail: 1.6,
    legs: 5,
    back: [156, 170, 190],
    belly: [194, 204, 216],
    wings: [164, 178, 200],
    tips: [58, 58, 72],
    tipAt: 0.64,
    headColour: [98, 92, 106],
    billColour: [204, 184, 130],
    tailColour: [120, 128, 146],
  },
  stork: {
    len: 3.5,
    r: 1.6,
    wing: 9.4,
    chord: 3.9,
    neck: 4,
    head: 1.05,
    bill: 2.6,
    tail: 1.6,
    legs: 4.4,
    back: [244, 240, 232],
    belly: [236, 232, 224],
    wings: [240, 236, 228],
    tips: [62, 58, 70],
    tipAt: 0.6,
    trail: [62, 58, 70],
    headColour: [244, 240, 232],
    billColour: [228, 88, 46],
    tailColour: [240, 236, 228],
  },
  duck: {
    len: 2.8,
    r: 1.45,
    wing: 5,
    chord: 2.8,
    neck: 2,
    head: 1.15,
    bill: 1.2,
    tail: 1.2,
    back: [150, 128, 104],
    belly: [208, 196, 176],
    wings: [162, 146, 126],
    tips: [96, 80, 70],
    tipAt: 0.7,
    trail: [86, 106, 170],
    headColour: [48, 126, 94],
    billColour: [232, 188, 62],
    tailColour: [234, 230, 220],
  },
  buzzard: {
    len: 2.9,
    r: 1.5,
    wing: 8,
    chord: 4.2,
    neck: 0.8,
    head: 1.15,
    bill: 0.9,
    tail: 2.8,
    back: [138, 94, 62],
    belly: [206, 170, 126],
    wings: [148, 102, 66],
    tips: [84, 60, 48],
    tipAt: 0.66,
    trail: [104, 74, 54],
    headColour: [128, 90, 62],
    billColour: [236, 196, 84],
    tailColour: [176, 118, 74],
  },
  crow: {
    len: 2.2,
    r: 1.1,
    wing: 4.6,
    chord: 2.6,
    neck: 0.7,
    head: 0.95,
    bill: 1.2,
    tail: 2,
    back: [86, 90, 118],
    belly: [104, 104, 128],
    wings: [96, 100, 132],
    tips: [66, 66, 90],
    tipAt: 0.7,
    headColour: [80, 82, 106],
    billColour: [130, 122, 122],
    tailColour: [74, 76, 102],
  },
  swallow: {
    len: 1.5,
    r: 0.75,
    wing: 3.8,
    chord: 1.6,
    neck: 0.4,
    head: 0.75,
    bill: 0.5,
    tail: 2.6,
    forked: true,
    back: [58, 82, 146],
    belly: [240, 232, 216],
    wings: [66, 86, 144],
    tips: [48, 56, 96],
    tipAt: 0.6,
    headColour: [52, 72, 132],
    billColour: [80, 66, 70],
    tailColour: [52, 68, 120],
  },
  gull: {
    len: 2.8,
    r: 1.35,
    wing: 6.8,
    chord: 2.8,
    neck: 1.2,
    head: 1.15,
    bill: 1.3,
    tail: 1.6,
    back: [240, 240, 236],
    belly: [246, 244, 238],
    wings: [180, 194, 210],
    tips: [60, 58, 68],
    tipAt: 0.76,
    headColour: [248, 246, 240],
    billColour: [236, 186, 62],
    tailColour: [240, 240, 236],
  },
  heron: {
    len: 3.4,
    r: 1.4,
    wing: 8.8,
    chord: 4,
    neck: 2.2,
    head: 1.05,
    bill: 2.6,
    tail: 1.6,
    legs: 5,
    back: [150, 164, 182],
    belly: [204, 208, 214],
    wings: [130, 146, 170],
    tips: [66, 74, 98],
    tipAt: 0.6,
    headColour: [222, 222, 226],
    billColour: [218, 172, 72],
    tailColour: [134, 148, 170],
  },
};

type P3 = readonly [number, number, number];

function polygon(pts: readonly V[]): Shape {
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  return {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
    has(x, y) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i],
          [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    },
  };
}

/** The inner and outer wing's angle above level at moment `f` of the beat: the tip lags behind. */
export function wingAngles(f: number): [number, number] {
  if (f === GLIDE_FRAME) return [0.14, -0.04];
  const a = (f / FLAP_FRAMES) * Math.PI * 2;
  return [0.12 + 0.72 * Math.cos(a), 0.55 * Math.cos(a - 1.25)];
}

/** how far back a point of the wing lies for each step out along it */
const SWEEP = 0.28;
const LIGHT: P3 = [-0.45, 0.84, 0.3];
/** toward the camera: from the front of the ground and above */
const EYE: P3 = [0, 0.56, 0.83];

function paintBird(kind: BirdSpecies, heading: number, frame: number) {
  const b = FLYERS[kind],
    theta = -Math.PI / 2 + (heading / (BIRD_HEADINGS - 1)) * Math.PI,
    cos = Math.cos(theta),
    sin = Math.sin(theta),
    half = Math.ceil(b.wing + b.len + b.neck + 4),
    w = half * 2 * R,
    paint = new Paint(w, w, half * R, half * R, 1),
    parts: { depth: number; shape: Shape; colour: RGB; k: number }[] = [],
    // local (x forward, y to the right, z up) to the ground and height
    world = ([x, y, z]: P3): P3 => [x * cos - y * sin, z, x * sin + y * cos],
    screen = ([gx, up, gz]: P3): V => [gx, gz * 0.55 - up * 0.85],
    depthOf = ([, up, gz]: P3) => gz * 0.83 + up * 0.56;
  const ball = (p: P3, r: number, colour: RGB, k = 1, bias = 0) => {
    const g = world(p),
      s = screen(g);
    parts.push({ depth: depthOf(g) + bias, shape: ell(s[0], s[1], r, r), colour, k });
  };
  const rod = (a: P3, c: P3, r0: number, r1: number, colour: RGB, bias = 0) => {
    const ga = world(a),
      gc = world(c),
      sa = screen(ga),
      sc = screen(gc);
    parts.push({
      depth: (depthOf(ga) + depthOf(gc)) / 2 + bias,
      shape: caps(sa[0], sa[1], sc[0], sc[1], r0, r1),
      colour,
      k: 0.6,
    });
  };
  const sheet = (pts: P3[], top: RGB, under: RGB, bias = 0) => {
    const g = pts.map(world),
      [p, q, r] = g,
      u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
      v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = Math.hypot(n[0], n[1], n[2]) || 1;
    // the upper face of the wing
    const flip = n[1] < 0 ? -1 : 1;
    n = n.map((c) => (c / m) * flip);
    const seenTop = n[0] * EYE[0] + n[1] * EYE[1] + n[2] * EYE[2] > 0,
      face = seenTop ? n : n.map((c) => -c),
      light = face[0] * LIGHT[0] + face[1] * LIGHT[1] + face[2] * LIGHT[2],
      base = seenTop ? top : under,
      colour =
        light > 0.55
          ? mix(base, [255, 246, 220], (light - 0.55) * 0.55)
          : mix(base, DARK, (0.55 - light) * 0.5);
    parts.push({
      depth: g.reduce((s, c) => s + depthOf(c), 0) / g.length + bias,
      shape: polygon(g.map(screen)),
      colour,
      k: 0,
    });
  };
  const [a, c] = wingAngles(frame),
    under = mix(b.wings, b.belly, 0.45);
  for (const side of [1, -1]) {
    const mid = b.wing * 0.5,
      // a point `out` along the wing (0 at the body) and `x` along the bird
      at = (x: number, out: number): P3 => {
        const inner = Math.min(out, mid),
          outer = Math.max(0, out - mid);
        return [
          x - out * SWEEP - Math.max(0, out - mid) * SWEEP,
          side * (b.r * 0.6 + inner * Math.cos(a) + outer * Math.cos(a + c)),
          0.3 + inner * Math.sin(a) + outer * Math.sin(a + c),
        ];
      },
      ch = b.chord;
    const lead = (o: number) =>
        ch * 0.55 +
        Math.sin((o / b.wing) * Math.PI) * ch * 0.16 -
        Math.max(0, o / b.wing - 0.55) * ch * 1.5,
      rear = (o: number) => -ch * 0.5 + Math.max(0, o / b.wing - 0.5) * ch * 0.5;
    const band = (from: number, to: number, top: RGB, low: RGB, bias: number, back = rear) =>
      sheet(
        [at(lead(from), from), at(lead(to), to), at(back(to), to), at(back(from), from)],
        top,
        low,
        bias,
      );
    const cut = b.wing * b.tipAt;
    band(0, mid, b.wings, under, 0);
    band(mid, cut, b.wings, under, 0);
    band(cut, b.wing, b.tips, b.tips, 0.02);
    // the rounded end of the hand
    sheet(
      [
        at(lead(b.wing), b.wing),
        at((lead(b.wing) + rear(b.wing)) / 2, b.wing + ch * 0.28),
        at(rear(b.wing), b.wing),
      ],
      b.tips,
      b.tips,
      0.02,
    );
    if (b.trail) {
      const edge = (o: number) => (lead(o) + rear(o) * 2) / 3 - ch * 0.04;
      for (const [from, to] of [
        [0, mid],
        [mid, b.wing],
      ] as const)
        sheet(
          [at(edge(from), from), at(edge(to), to), at(rear(to), to), at(rear(from), from)],
          b.trail,
          b.trail,
          0.04,
        );
    }
    // the leading edge, a little lighter: the arm
    band(0, mid, mix(b.wings, [255, 246, 220], 0.16), under, 0.05, (o) => lead(o) - ch * 0.28);
  }
  // body, rump to breast
  for (let i = 0; i <= 6; i++) {
    const t = i / 6,
      x = -b.len + t * b.len * 1.8,
      r = b.r * (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.85 + 0.15));
    ball([x, 0, -0.1], r, b.belly, 0.6, -0.25);
    ball([x, 0, 0.35], r * 0.86, b.back, 0.8);
  }
  if (b.legs)
    for (const s of [0.4, -0.4])
      rod(
        [-b.len * 0.7, s, -0.4],
        [-b.len - b.legs, s, -0.7],
        0.4,
        0.3,
        kind === 'stork' ? [222, 84, 52] : [82, 72, 72],
        -0.3,
      );
  // tail
  const tl = -b.len * 0.7,
    te = -b.len - b.tail;
  if (b.forked)
    for (const s of [1, -1])
      sheet(
        [
          [tl, 0, 0.2],
          [te, s * b.tail * 0.55, 0.2],
          [tl - 0.4, s * b.r, 0.2],
        ],
        b.tailColour,
        b.tailColour,
        -0.1,
      );
  else
    sheet(
      [
        [tl, b.r * 0.55, 0.2],
        [te, b.r * 0.95, 0.2],
        [te - 0.4, 0, 0.2],
        [te, -b.r * 0.95, 0.2],
        [tl, -b.r * 0.55, 0.2],
      ],
      b.tailColour,
      b.tailColour,
      -0.1,
    );
  // neck, head, bill
  const hx = b.len * 0.8 + b.neck,
    hz = 0.5 + Math.min(1, b.neck * 0.2);
  rod(
    [b.len * 0.6, 0, 0.3],
    [hx, 0, hz],
    b.r * 0.55,
    b.head * 0.62,
    kind === 'crane' ? b.headColour : kind === 'duck' ? b.headColour : b.back,
    0.1,
  );
  ball([hx, 0, hz], b.head, b.headColour, 0.8, 0.35);
  if (kind === 'crane') ball([hx - 0.1, 0, hz + b.head * 0.7], 0.5, [204, 70, 60], 0.3, 0.6);
  rod(
    [hx + b.head * 0.6, 0, hz],
    [hx + b.head * 0.6 + b.bill, 0, hz - 0.25],
    b.head * 0.42,
    0.22,
    b.billColour,
    0.4,
  );
  parts.sort((p, q) => p.depth - q.depth);
  for (const p of parts)
    paint.fill(
      p.shape,
      p.k ? lit(p.colour, p.shape, p.k) : () => [p.colour[0], p.colour[1], p.colour[2]],
    );
  return { buf: finish(paint, null, 120, false), ax: half * R, ay: half * R };
}

function paintShadow() {
  // a body and two spread wings, all edge and no rim: seen from high up it is a smudge, not a spot
  const data = new ImageData(28, 14),
    blot = (x: number, y: number, rx: number, ry: number) =>
      Math.exp(-((x / rx) ** 2 + (y / ry) ** 2));
  for (let j = 0; j < 14; j++)
    for (let i = 0; i < 28; i++) {
      const x = i + 0.5 - 14,
        y = j + 0.5 - 7,
        wings = 0.62 * blot(x + 4.6, y + 0.9, 4.2, 1.7) + 0.55 * blot(x - 5, y - 0.6, 4.4, 1.6),
        a = Math.min(1, 0.75 * blot(x, y, 3.4, 1.9) + wings) * Math.min(1, (14 - Math.abs(x)) / 3);
      if (a > 0.02) data.data.set([16, 22, 30, Math.round(a * 255)], (j * 28 + i) * 4);
    }
  return data;
}

/** The atlas of the wild: every animal, pose and facing, and every bird, heading and wing beat. */
export function generateWildlifeAtlas(): AtlasImage {
  const ab = new AtlasBuilder(),
    add = (key: string, f: { buf: { toImageData(): ImageData }; ax: number; ay: number }) =>
      ab.add(key, f.buf.toImageData(), f.ax, f.ay);
  for (const facing of ['l', 'r'] as const) {
    const flip = facing === 'r';
    for (const kind of GROUND_SPECIES)
      for (const pose of QUAD_POSES)
        add(groundFrame(kind, pose, facing), paintQuad(kind, pose, flip));
    for (const kind of WADERS)
      for (const pose of WADER_POSES)
        add(groundFrame(kind, pose, facing), paintWader(kind, pose, flip));
    for (const pose of FROG_POSES) add(groundFrame('frog', pose, facing), paintFrog(pose, flip));
    for (const kind of DUCKS)
      for (const pose of DUCK_POSES)
        add(groundFrame(kind, pose, facing), paintDuck(kind, pose, flip));
  }
  for (const kind of BIRD_SPECIES)
    for (let h = 0; h < BIRD_HEADINGS; h++)
      for (let f = 0; f <= GLIDE_FRAME; f++) add(birdFrame(kind, h, f), paintBird(kind, h, f));
  ab.add(SHADOW_FRAME, paintShadow(), 14, 7);
  return { ...ab.build(1024), resolution: ANIMAL_RESOLUTION };
}

/** Exposed for the contact sheet: one frame's pixels and anchor. */
export const wildlifePixels = { paintQuad, paintWader, paintFrog, paintDuck, paintBird };
