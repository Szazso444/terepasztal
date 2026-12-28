import { UP } from '../art/tubeArt';
import { HALF_H, HALF_W, tileToWorld, type Vec2 } from '../engine/iso';
import { RAIL_DECK_DEPTH } from '../world/clearance';
import type { TrackClass } from '../world/track';

/*
 * The rail viaduct: the bridge a narrow gauge, branch, main or trunk line goes over everything on.
 * It is built of the game's own bridge stone (`bridgeMeshes.ts`: the same surfaces at the same
 * scale, the same light) and stands on round arches about a tile long, on piers at the edges between
 * the tiles, so that a line that crosses under it runs through the middle of an arch. Pictures only:
 * each part of it is painted on its own, for what runs under and on the bridge sorts between them
 * (`spanView.ts`).
 */

export type RailLine = Extract<TrackClass, 'narrow' | 'branch' | 'main' | 'trunk'>;

/** The stone of the game's bridges, as canvases to fill faces with. */
export interface Stone {
  top: CanvasImageSource;
  wall: CanvasImageSource;
  trim: CanvasImageSource;
}

/** Half the width between the parapets and over them, tiles, by the bed of each line. */
export const VIADUCT = {
  narrow: { inner: 0.23, outer: 0.29 },
  branch: { inner: 0.32, outer: 0.38 },
  main: { inner: 0.37, outer: 0.435 },
  trunk: { inner: 0.4, outer: 0.47 },
} as const satisfies Record<RailLine, { inner: number; outer: number }>;

/** The slab under the bed, the arch's head over it, and the parapet over the bed, tiles of height. */
export const SLAB = RAIL_DECK_DEPTH;
const HEAD = 0.03,
  PARAPET = 0.11,
  COPING = 0.03;
/** Half a pier along the line. */
export const PIER = 0.11;
/** How far a piece's bed runs on under the next one's, tiles, so that no seam shows. */
export const LAP = 0.015;
/** Half a pilaster of a parapet, over a joint. */
const PILASTER = 0.07;
/** How much lower than its crown an arch springs from the piers, at most. */
const RISE = 0.36;
/** World px a repeat of the wall's stone covers, along and up; the trim's. */
const WALL = { u: 24, v: 18 },
  TRIM = { u: 20, v: 4 };
/** World px a tile is long along a wall. */
const EDGE = Math.hypot(HALF_W, HALF_H);
/** The light on a face by the way it looks, as on the game's bridges. */
const SHADE = { left: '#e6e2da', right: '#aaa49a' };
/** The ballast between the parapets of a line that has a bed. */
const BALLAST = '#a3a39c';

/** What a stretch of viaduct is painted from; heights are world px over the picture's origin. */
export interface ViaductLine {
  cls: RailLine;
  /** the place `s` along the line, tiles, and the way it runs there */
  place: (s: number) => { x: number; y: number; way: Vec2 };
  bed: (s: number) => number;
  /** the picture's origin: the place in tiles that lies at (0, 0) of the canvas */
  origin: Vec2;
}

/** The arch between `from` and `to` along a line whose bed is `bed`: its crown, spring and rise. */
export function archOf(from: number, to: number, bed: (s: number) => number, ground = -Infinity) {
  const under = (s: number) => bed(s) - SLAB * UP,
    crown = Math.min(under(from + PIER), under((from + to) / 2), under(to - PIER)) - HEAD * UP,
    rise = Math.min(RISE * UP, Math.max(0, crown - ground));
  return { crown, spring: crown - rise, rise };
}
/** Is there room for an arch there over `ground`, or is it a bank with walls? */
export const roomForArch = (from: number, to: number, bed: (s: number) => number, ground: number) =>
  archOf(from, to, bed).crown - ground > 0.3 * UP;
/** How high a pier at `s` stands between the pieces `beside` it: to where they rest on it. */
export function pierTop(
  s: number,
  bed: (s: number) => number,
  beside: readonly { from: number; to: number; body: 'bank' | 'arch' | 'slab' }[],
): number {
  const tops = beside.flatMap((p) =>
    p.body === 'slab'
      ? [bed(s) - SLAB * UP]
      : p.body === 'arch'
        ? [archOf(p.from, p.to, bed).spring]
        : [],
  );
  return tops.length ? Math.max(...tops) : -Infinity;
}

/** The painter of a viaduct, at `c`'s own scale of world px. */
export function viaductPainter(c: CanvasRenderingContext2D, line: ViaductLine, stone: Stone) {
  const { cls, place, bed, origin } = line,
    { inner, outer } = VIADUCT[cls];
  /** `v` tiles beside the line at `s`, `z` world px up. */
  const at = (s: number, v: number, z: number): Vec2 => {
    const p = place(s),
      x = p.x - origin.x - p.way.y * v,
      y = p.y - origin.y + p.way.x * v;
    return { x: (x - y) * HALF_W, y: (x + y) * HALF_H - z };
  };
  type Side = 1 | -1;
  const SIDES = [1, -1] as const;
  /** Does the outer face on `side` of the line look at the camera at `s`? */
  const faces = (s: number, side: Side) => {
    const { way } = place(s);
    return (way.x - way.y) * side > 1e-6;
  };
  /** The light on a face that looks along (x, y): towards +y is the lit side, +x the dark one. */
  const lightOf = (x: number, y: number) => mix(SHADE.right, SHADE.left, 0.5 + (y - x) * 0.5);
  const patterns = {
    wall: c.createPattern(stone.wall, 'repeat')!,
    top: c.createPattern(stone.top, 'repeat')!,
    trim: c.createPattern(stone.trim, 'repeat')!,
  };
  const trace = (pts: readonly Vec2[]) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
  };
  /**
   * Fill the face `pts` with `surface` laid on the plane of it: `o` the place of the stone's own
   * (0, 0), `u` and `v` the way and length of one repeat of it on the screen; darkened to `light`.
   */
  const face = (
    pts: readonly Vec2[],
    surface: keyof typeof patterns,
    o: Vec2,
    u: Vec2,
    v: Vec2,
    light: string,
  ) => {
    const p = patterns[surface],
      size = surface === 'trim' ? { w: 128, h: 32 } : { w: 128, h: 128 };
    p.setTransform(
      new DOMMatrix([u.x / size.w, u.y / size.w, v.x / size.h, v.y / size.h, o.x, o.y]),
    );
    trace(pts);
    c.fillStyle = p;
    c.fill();
    c.strokeStyle = p;
    c.lineWidth = 0.35;
    c.stroke();
    if (light === '#ffffff') return;
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = light;
    c.fill();
    c.globalCompositeOperation = 'source-over';
  };
  const FINE = 1 / 16;
  const steps = (from: number, to: number, fine = FINE) => {
    const n = Math.max(1, Math.ceil((to - from) / fine - 1e-6));
    return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  };
  /**
   * A wall `v` beside the line from `from` to `to`, between two heights that follow it, that looks to
   * `looks` of the line; drawn where that is towards the camera.
   */
  const wall = (
    from: number,
    to: number,
    v: number,
    looks: Side,
    low: (s: number) => number,
    high: (s: number) => number,
    surface: 'wall' | 'trim',
    fine = FINE,
  ) => {
    const { u, v: up } = surface === 'wall' ? WALL : TRIM,
      all = steps(from, to, fine);
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1], all[i]],
        [la, lb, ha, hb] = [low(a), low(b), high(a), high(b)];
      if (!faces((a + b) / 2, looks) || (ha - la < 0.02 && hb - lb < 0.02)) continue;
      const p = at(a, v, 0),
        q = at(b, v, 0),
        k = u / ((b - a) * EDGE),
        // the courses run on from piece to piece: the stone's origin lies at s = 0
        back = -a / (b - a),
        course = surface === 'trim' ? ha : 0;
      face(
        [at(a, v, ha), at(b, v, hb), at(b, v, lb), at(a, v, la)],
        surface,
        { x: p.x + (q.x - p.x) * back, y: p.y + (q.y - p.y) * back - course },
        { x: (q.x - p.x) * k, y: (q.y - p.y) * k },
        { x: 0, y: up },
        sideLight((a + b) / 2, looks),
      );
    }
  };
  /** The light on a wall that looks to `side` of the line at `s`. */
  const sideLight = (s: number, side: Side) => {
    const { way } = place(s);
    return lightOf(-way.y * side, way.x * side);
  };
  /** A flat strip from `v0` to `v1` beside the line at a height that follows it. */
  const strip = (
    from: number,
    to: number,
    v0: number,
    v1: number,
    z: (s: number) => number,
    surface: 'top' | 'trim',
    light = '#ffffff',
    when: (s: number) => boolean = () => true,
  ) => {
    const all = steps(from, to);
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1], all[i]];
      if (!when((a + b) / 2)) continue;
      const p = at(a, 0, z(a)),
        q = at(b, 0, z(b)),
        r = at(a, 1, z(a)),
        k = 1 / (b - a),
        o = { x: p.x - (q.x - p.x) * k * a, y: p.y - (q.y - p.y) * k * a };
      face(
        [at(a, v0, z(a)), at(b, v0, z(b)), at(b, v1, z(b)), at(a, v1, z(a))],
        surface,
        o,
        surface === 'top'
          ? { x: (q.x - p.x) * k, y: (q.y - p.y) * k }
          : { x: ((q.x - p.x) * k * TRIM.u) / EDGE, y: ((q.y - p.y) * k * TRIM.u) / EDGE },
        surface === 'top'
          ? { x: r.x - p.x, y: r.y - p.y }
          : { x: (r.x - p.x) * (v1 - v0), y: (r.y - p.y) * (v1 - v0) },
        light,
      );
    }
  };
  const under = (s: number) => bed(s) - SLAB * UP;
  /** The parapet on `side`, where it looks away from the camera (`far`) or towards it. */
  const parapet = (from: number, to: number, side: Side, far: boolean) => {
    const looks = (far ? -side : side) as Side,
      high = (s: number) => bed(s) + PARAPET * UP,
      cap = (s: number) => high(s) + COPING * UP,
      // of a far one the inner face shows, of a near one the outer
      face = (more: number) => side * (far ? inner - more : outer + more),
      low = far ? bed : (s: number) => bed(s) - 0.2,
      here = (s: number) => faces(s, looks);
    wall(from, to, face(0), looks, low, high, 'wall');
    wall(from, to, face(0.018), looks, high, cap, 'trim');
    strip(from, to, side * (inner - 0.018), side * (outer + 0.018), cap, 'trim', '#ffffff', here);
    // a pilaster over each joint
    for (const [a, b] of [
      [from, from + PILASTER],
      [to - PILASTER, to],
    ]) {
      const tall = (s: number) => cap(s) + 1.6;
      wall(a, b, face(0.032), looks, far ? bed : (s) => under(s) + 2.6, tall, 'wall', 1);
      strip(a, b, side * (inner - 0.03), side * (outer + 0.035), tall, 'trim', '#ffffff', here);
    }
  };
  /** A block of stone about (`s`, `v`), half as long and wide as `h` and `w`: what is seen of it. */
  const block = (
    s: number,
    v: number,
    h: number,
    w: number,
    lo: number,
    hi: number,
    surface: 'wall' | 'trim',
    topped: boolean,
  ) => {
    const { way } = place(s),
      // of its two ends along the line, the one that looks at the camera
      end = way.x + way.y >= 0 ? 1 : -1,
      near: Side = faces(s, 1) ? 1 : -1,
      // its corners from its own middle: a pier is square, on a curve too
      m = place(s),
      corner = (e: number, a: number, z: number): Vec2 => {
        const x = m.x - origin.x + way.x * e - way.y * (v + a),
          y = m.y - origin.y + way.y * e + way.x * (v + a);
        return { x: (x - y) * HALF_W, y: (x + y) * HALF_H - z };
      },
      side = (p: [number, number], q: [number, number], long: number, light: string) => {
        const a = corner(...p, 0),
          b = corner(...q, 0),
          k = (surface === 'wall' ? WALL.u : TRIM.u) / (long * EDGE);
        face(
          [corner(...p, hi), corner(...q, hi), corner(...q, lo), corner(...p, lo)],
          surface,
          { x: a.x, y: a.y - (surface === 'trim' ? hi : 0) },
          { x: (b.x - a.x) * k, y: (b.y - a.y) * k },
          { x: 0, y: surface === 'wall' ? WALL.v : TRIM.v },
          light,
        );
      };
    side([h * end, near * w], [h * end, -near * w], 2 * w, lightOf(way.x * end, way.y * end));
    side([-h, near * w], [h, near * w], 2 * h, sideLight(s, near));
    if (!topped) return;
    trace([corner(-h, -w, hi), corner(h, -w, hi), corner(h, w, hi), corner(-h, w, hi)]);
    c.fillStyle = '#efe0c6';
    c.fill();
  };

  return {
    /** The pier at `s`, or two posts at the edges, from `foot` up to `top`, in water or on land. */
    pier(s: number, held: 'pier' | 'posts', foot: number, top: number, wet: boolean) {
      if (top - foot < 1) return;
      const base = Math.min(4.5, (top - foot) / 3);
      if (wet) {
        // the light water round what stands in it
        const { way } = place(s),
          m = at(s, 0, foot),
          wash = (more: number, colour: string, alpha: number) => {
            const h = PIER + 0.035 + more,
              w = outer + 0.03 + more;
            trace(
              [
                [-h, -w],
                [h, -w],
                [h, w],
                [-h, w],
              ].map(([e, v]) => {
                const p = tileToWorld(way.x * e - way.y * v, way.y * e + way.x * v);
                return { x: m.x + p.x, y: m.y + p.y };
              }),
            );
            c.globalAlpha = alpha;
            c.fillStyle = colour;
            c.fill();
          };
        wash(0.09, '#cfe9e6', 0.22);
        wash(0.045, '#cfe9e6', 0.3);
        c.globalAlpha = 1;
      }
      if (held === 'posts') {
        // the one behind first
        const near: Side = faces(s, 1) ? 1 : -1;
        for (const side of [-near, near]) {
          block(s, side * (outer - 0.06), 0.06, 0.06, foot, top - 3, 'wall', false);
          block(s, side * (outer - 0.06), 0.08, 0.075, top - 3, top, 'trim', true);
        }
        return;
      }
      // a wider foot, the shaft, and a course of light stone where the arches spring
      block(s, 0, PIER + 0.035, outer + 0.03, foot, foot + base, 'wall', true);
      block(s, 0, PIER, outer - 0.01, foot + base, top, 'wall', false);
      if (top - foot > 14) block(s, 0, PIER + 0.02, outer + 0.012, top - 2.6, top, 'trim', true);
      if (!wet) return;
      const near: Side = faces(s, 1) ? 1 : -1;
      c.globalAlpha = 0.45;
      c.fillStyle = '#4d5a52';
      for (const [a, b] of [
        [
          at(s - PIER - 0.035, near * (outer + 0.03), foot),
          at(s + PIER + 0.035, near * (outer + 0.03), foot),
        ],
        [
          at(s + PIER + 0.035, near * (outer + 0.03), foot),
          at(s + PIER + 0.035, -near * (outer + 0.03), foot),
        ],
      ]) {
        trace([a, b, { x: b.x, y: b.y - 2.2 }, { x: a.x, y: a.y - 2.2 }]);
        c.fill();
      }
      c.globalAlpha = 1;
    },
    /**
     * What carries the bed from `from` to `to`, with the bed itself, its edge and the parapet away
     * from the camera; `track` lays the rails. The bank of a ramp stands on `ground`.
     */
    body(
      from: number,
      to: number,
      kind: 'bank' | 'arch' | 'slab',
      ground: (s: number) => number,
      track?: () => void,
    ) {
      const top = (s: number) => under(s) + 0.4,
        v = outer - 0.01;
      if (kind === 'bank')
        for (const side of SIDES) wall(from, to, side * v, side, ground, top, 'wall');
      else if (kind === 'arch') vault(from, to, top, v);
      else
        // the flat of a slab, dark from below
        for (const side of SIDES)
          wall(from, to, side * v, side, (s) => under(s) - 1.4, top, 'trim');
      for (const side of SIDES) {
        // the string course under the bed's edge
        wall(from, to, side * (outer + 0.022), side, under, (s) => under(s) + 2.6, 'trim');
        wall(from, to, side * outer, side, (s) => under(s) + 2.6, bed, 'wall');
      }
      const [a, b] = [from - LAP, to + LAP];
      strip(a, b, -outer, outer, bed, 'top');
      // the bed of ballast lies on it, wall to wall; the line's own picture is laid over that
      if (cls !== 'narrow') strip(a, b, -inner, inner, bed, 'top', BALLAST);
      track?.();
      for (const side of SIDES) parapet(from, to, side, true);
    },
    /** The parapet towards the camera, drawn over the trains. */
    front(from: number, to: number) {
      for (const side of SIDES) parapet(from, to, side, false);
    },
    /** The snow on the parapet away from the camera and along the bed's edges, or on the near one. */
    snow(from: number, to: number, near: boolean) {
      const cap = (s: number) => bed(s) + (PARAPET + COPING) * UP + 0.4;
      for (const side of SIDES) {
        const looks = (near ? side : -side) as Side,
          all = steps(from, to);
        for (let i = 1; i < all.length; i++) {
          const [a, b] = [all[i - 1], all[i]];
          if (!faces((a + b) / 2, looks)) continue;
          const lay = (v0: number, v1: number, z: (s: number) => number, colour: string) => {
            trace([
              at(a, side * v0, z(a)),
              at(b, side * v0, z(b)),
              at(b, side * v1, z(b)),
              at(a, side * v1, z(a)),
            ]);
            c.fillStyle = c.strokeStyle = colour;
            c.lineWidth = 0.3;
            c.fill();
            c.stroke();
          };
          if (!near) lay(inner - 0.075, inner, bed, '#e3eaf0');
          lay(inner - 0.02, outer + 0.02, cap, '#ffffff');
        }
      }
    },
  };

  /** The arch from `from` to `to`, with its walls up to `top` at `v` to either side. */
  function vault(from: number, to: number, top: (s: number) => number, v: number) {
    const mid = (from + to) / 2,
      half = (to - from) / 2 - PIER,
      { spring, rise } = archOf(from, to, bed),
      { way } = place(mid),
      // the haunch of the vault that looks at the camera: at the start of the arch, or its end
      first = way.x + way.y >= 0,
      n = 14,
      inside = (s: number) => {
        const l = (s - mid) / half;
        return spring + rise * Math.sqrt(Math.max(0, 1 - l * l));
      };
    for (let i = 0; i < n; i++) {
      const angle = (k: number) => (Math.PI * 0.42 * k) / n,
        s = (k: number) => mid + (first ? -1 : 1) * half * Math.cos(angle(k)),
        z = (k: number) => spring + rise * Math.sin(angle(k)),
        [a, b, za, zb] = [s(i), s(i + 1), z(i), z(i + 1)];
      trace([at(a, v, za), at(b, v, zb), at(b, -v, zb), at(a, -v, za)]);
      const dark = 0.62 - 0.3 * (i / n);
      c.fillStyle = `rgb(${[222, 208, 184].map((q) => Math.round(q * dark)).join()})`;
      c.fill();
    }
    for (const side of SIDES) {
      wall(from, from + PIER, side * v, side, () => spring, top, 'wall');
      wall(from + PIER, to - PIER, side * v, side, inside, top, 'wall', 1 / 40);
      wall(to - PIER, to, side * v, side, () => spring, top, 'wall');
      if (!faces(mid, side)) continue;
      // the ring of light stones round the arch
      const ring = 3.2,
        m = 11,
        light = sideLight(mid, side);
      for (let i = 0; i < m; i++) {
        const p = (k: number, more: number) => {
          const th = Math.PI * (1 - k / m);
          return at(
            mid + (half + more / EDGE) * Math.cos(th),
            side * (outer + 0.004),
            spring + (rise + more) * Math.sin(th),
          );
        };
        trace([p(i, 0), p(i + 0.5, 0), p(i + 1, 0), p(i + 1, ring), p(i + 0.5, ring), p(i, ring)]);
        c.fillStyle = i % 2 ? '#f4e6cc' : '#e9d8bb';
        c.fill();
        c.globalCompositeOperation = 'multiply';
        c.fillStyle = light;
        c.fill();
        c.globalCompositeOperation = 'source-over';
        c.strokeStyle = '#8a7a62';
        c.lineWidth = 0.3;
        c.stroke();
      }
    }
  }
}

const mix = (a: string, b: string, t: number) => {
  const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16),
    u = Math.min(1, Math.max(0, t));
  return `rgb(${[1, 3, 5].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * u)).join()})`;
};
