import { UP } from '../art/tubeArt';
import { HALF_H, HALF_W, type Vec2 } from '../engine/iso';
import type { TrackClass } from '../world/track';

/*
 * The rail viaduct: the bridge a narrow gauge, branch, main or trunk line goes over everything on.
 * It is built of the game's own bridge stone (`bridgeMeshes.ts`: the same surfaces at the same
 * scale, the same light) and stands on round arches, one a tile, on piers at the edges between the
 * tiles, so that a line that crosses under it runs through the middle of an arch. Pictures only:
 * each part of a stretch is painted on its own, for what runs under and on the bridge sorts between
 * them.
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
export const SLAB = 0.12;
const HEAD = 0.03,
  PARAPET = 0.11,
  COPING = 0.03;
/** Half a pier along the line, and half an arch's opening. */
export const PIER = 0.11;
const OPEN = 0.5 - PIER;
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

/** A place on the middle line of a stretch: tiles, how far along the line, and the way it runs. */
export interface LinePoint extends Vec2 {
  s: number;
  way: Vec2;
}
/** What a piece of viaduct is painted from; heights are world px over the picture's origin. */
export interface ViaductPiece {
  cls: RailLine;
  line: readonly LinePoint[];
  /** the bed at `s` along the line, and the ground under a place */
  bed: (s: number) => number;
  ground: (s: number) => number;
  /** the picture's origin: a place in tiles that lies at (0, 0) of the canvas */
  origin: Vec2;
}

/** The painter of one piece, at `c`'s own scale of world px. */
export function viaductPainter(c: CanvasRenderingContext2D, piece: ViaductPiece, stone: Stone) {
  const { cls, line, bed, ground, origin } = piece,
    { inner, outer } = VIADUCT[cls];
  const place = (s: number): LinePoint => {
    let i = 1;
    while (i < line.length - 1 && line[i].s < s) i++;
    const a = line[i - 1],
      b = line[i],
      u = (s - a.s) / (b.s - a.s || 1),
      mix = (p: number, q: number) => p + (q - p) * u;
    return {
      x: mix(a.x, b.x),
      y: mix(a.y, b.y),
      s,
      way: { x: mix(a.way.x, b.way.x), y: mix(a.way.y, b.way.y) },
    };
  };
  /** `v` tiles beside the line at `s`, `z` world px up. */
  const at = (s: number, v: number, z: number): Vec2 => {
    const p = place(s),
      x = p.x - origin.x - p.way.y * v,
      y = p.y - origin.y + p.way.x * v;
    return { x: (x - y) * HALF_W, y: (x + y) * HALF_H - z };
  };
  /** The side of the line toward the camera at `s`: 1 or -1. */
  const nearSide = (s: number) => {
    const { way } = place(s);
    return way.x - way.y >= 0 ? 1 : -1;
  };
  /** Does a face that looks along (x, y) lie in the light: does it look toward +y more than +x? */
  const lightOf = (x: number, y: number) => (y >= x ? SHADE.left : SHADE.right);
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
  /** A wall `v` beside the line from `from` to `to`, between two heights that follow it. */
  const wall = (
    from: number,
    to: number,
    v: number,
    low: (s: number) => number,
    high: (s: number) => number,
    surface: 'wall' | 'trim',
    light: string,
    fine = FINE,
  ) => {
    const { u, v: up } = surface === 'wall' ? WALL : TRIM,
      all = steps(from, to, fine);
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1], all[i]],
        [la, lb, ha, hb] = [low(a), low(b), high(a), high(b)];
      if (ha - la < 0.02 && hb - lb < 0.02) continue;
      const p = at(a, v, 0),
        q = at(b, v, 0),
        k = u / ((b - a) * EDGE),
        // the courses run on from tile to tile: the stone's origin lies at s = 0
        back = -a / (b - a),
        course = surface === 'trim' ? ha : 0;
      face(
        [at(a, v, ha), at(b, v, hb), at(b, v, lb), at(a, v, la)],
        surface,
        { x: p.x + (q.x - p.x) * back, y: p.y + (q.y - p.y) * back - course },
        { x: (q.x - p.x) * k, y: (q.y - p.y) * k },
        { x: 0, y: up },
        light,
      );
    }
  };
  /** The faces of a wall on the side `side` of the line that look at the camera there. */
  const seen = (s: number, side: number) => side === nearSide(s);
  const sideLight = (s: number, side: number) => {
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
  ) => {
    for (const [i, a] of steps(from, to).entries()) {
      const b = steps(from, to)[i + 1];
      if (b === undefined) break;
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
  /** The arch over the middle of the tile that starts at `s0`: its crown and where it springs. */
  const arch = (s0: number) => {
    const crown = Math.min(under(s0 + PIER), under(s0 + 0.5), under(s0 + 1 - PIER)) - HEAD * UP,
      rise = Math.min(RISE * UP, Math.max(0, crown - ground(s0 + 0.5)));
    return { crown, spring: crown - rise, rise };
  };
  const intrados = (s0: number, s: number, more = 0) => {
    const { spring, rise } = arch(s0),
      half = OPEN + more / EDGE,
      l = (s - s0 - 0.5) / half;
    return spring + (rise + more) * Math.sqrt(Math.max(0, 1 - l * l));
  };
  /** Is there room for an arch in the tile that starts at `s0`, or is it a bank with walls? */
  const open = (s0: number) => arch(s0).crown - ground(s0 + 0.5) > 0.3 * UP;

  return {
    open,
    /** The soft shadow on the ground, before all of it. */
    shadow(from: number, to: number) {
      c.save();
      for (const [w, alpha] of [
        [outer + 0.16, 0.08],
        [outer + 0.05, 0.12],
      ]) {
        const all = steps(from, to, 1 / 4),
          high = (s: number) => Math.min(1, (bed(s) - ground(s)) / UP),
          by = (s: number, v: number) => {
            const p = at(s, v, ground(s));
            return { x: p.x + 9 * high(s), y: p.y + 1.5 * high(s) };
          };
        trace([...all.map((s) => by(s, -w)), ...all.reverse().map((s) => by(s, w))]);
        c.globalAlpha = alpha;
        c.fillStyle = '#1c2a16';
        c.fill();
      }
      c.restore();
    },
    /**
     * The pier on the edge between two tiles at `s`, up to where the higher of the arches beside it
     * springs: it stands on the ground among what runs and stands there.
     */
    pier(s: number, top: number) {
      const base = () => ground(s),
        head = () => top,
        { way } = place(s),
        // of its two ends along the line, the one that looks at the camera
        end = way.x + way.y >= 0 ? 1 : -1,
        half = PIER,
        block = (
          h: number,
          w: number,
          lo: () => number,
          hi: () => number,
          surface: 'wall' | 'trim',
        ) => {
          const e = s + h * end,
            v = nearSide(s) * w,
            [p, q] = [at(e, v, 0), at(e, -v, 0)],
            k = (surface === 'wall' ? WALL.u : TRIM.u) / (2 * w * EDGE);
          face(
            [at(e, v, hi()), at(e, -v, hi()), at(e, -v, lo()), at(e, v, lo())],
            surface,
            { x: p.x, y: p.y - (surface === 'trim' ? hi() : 0) },
            { x: (q.x - p.x) * k, y: (q.y - p.y) * k },
            { x: 0, y: surface === 'wall' ? WALL.v : TRIM.v },
            lightOf(way.x * end, way.y * end),
          );
          wall(s - h, s + h, v, lo, hi, surface, sideLight(s, nearSide(s)), 2 * h);
          fillTop(h, w, hi());
        },
        fillTop = (h: number, w: number, z: number) => {
          trace([at(s - h, -w, z), at(s + h, -w, z), at(s + h, w, z), at(s - h, w, z)]);
          c.fillStyle = '#efe0c6';
          c.fill();
        };
      if (top - ground(s) < 1) return;
      // a wider foot, the shaft, and a course of light stone where the arches spring
      const foot = Math.min(4.5, (top - ground(s)) / 3);
      block(half + 0.035, outer + 0.03, base, () => base() + foot, 'wall');
      block(half, outer - 0.01, () => base() + foot, head, 'wall');
      if (top - ground(s) > 14) block(half + 0.02, outer + 0.012, () => top - 2.6, head, 'trim');
    },
    /** The arch of the tile that starts at `s0`, with its walls up to the deck's edge. */
    spandrel(s0: number) {
      const mid = s0 + 0.5,
        side = nearSide(mid),
        v = side * (outer - 0.01),
        top = (s: number) => under(s) + 0.4,
        light = sideLight(mid, side);
      if (!open(s0)) {
        // the foot of a ramp: a bank held by walls
        wall(s0, s0 + 1, v, ground, top, 'wall', light);
        return;
      }
      const { spring } = arch(s0),
        { way } = place(mid),
        // the haunch of the vault that looks at the camera: at the start of the arch, or its end
        first = way.x + way.y >= 0,
        n = 14;
      for (let i = 0; i < n; i++) {
        const angle = (k: number) => Math.PI * (0 + (0.42 * k) / n),
          s = (k: number) =>
            first ? mid - OPEN * Math.cos(angle(k)) : mid + OPEN * Math.cos(angle(k)),
          z = (k: number) => spring + arch(s0).rise * Math.sin(angle(k)),
          a = [s(i), z(i)],
          b = [s(i + 1), z(i + 1)];
        trace([at(a[0], v, a[1]), at(b[0], v, b[1]), at(b[0], -v, b[1]), at(a[0], -v, a[1])]);
        const dark = 0.62 - 0.3 * (i / n);
        c.fillStyle = `rgb(${[222, 208, 184].map((q) => Math.round(q * dark)).join()})`;
        c.fill();
      }
      wall(s0, s0 + PIER, v, () => spring, top, 'wall', light);
      wall(s0 + PIER, s0 + 1 - PIER, v, (s) => intrados(s0, s), top, 'wall', light, 1 / 40);
      wall(s0 + 1 - PIER, s0 + 1, v, () => spring, top, 'wall', light);
      // the ring of light stones round the arch
      const ring = 3.2,
        m = 11,
        out = side * (outer + 0.004);
      for (let i = 0; i < m; i++) {
        const p = (k: number, more: number) => {
            const th = Math.PI * (1 - k / m),
              s = mid + (OPEN + more / EDGE) * Math.cos(th);
            return at(s, out, spring + (arch(s0).rise + more) * Math.sin(th));
          },
          q = [p(i, 0), p(i + 0.5, 0), p(i + 1, 0), p(i + 1, ring), p(i + 0.5, ring), p(i, ring)];
        trace(q);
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
    },
    /** The deck's edge, its top of stone and the parapet away from the camera. */
    deck(from: number, to: number) {
      const mid = (from + to) / 2,
        side = nearSide(mid),
        light = sideLight(mid, side),
        top = (s: number) => bed(s);
      // the string course under the deck's edge
      wall(
        from,
        to,
        side * (outer + 0.022),
        (s) => under(s),
        (s) => under(s) + 2.6,
        'trim',
        light,
      );
      wall(from, to, side * outer, (s) => under(s) + 2.6, top, 'wall', light);
      strip(from, to, -outer, outer, top, 'top');
      // the bed of ballast lies on it, wall to wall; the line's own picture is laid over that
      if (cls !== 'narrow') strip(from, to, -inner, inner, top, 'top', BALLAST);
      this.parapet(from, to, -side);
    },
    /** The parapet on one side of the line: the one toward the camera is drawn over the trains. */
    parapet(from: number, to: number, side: number) {
      const near = seen((from + to) / 2, side),
        high = (s: number) => bed(s) + PARAPET * UP,
        // of a far one the inner face shows, of a near one the outer
        v = side * (near ? outer : inner),
        // the inner face looks across the line
        light = sideLight((from + to) / 2, near ? side : -side);
      wall(from, to, v, near ? (s) => bed(s) - 0.2 : bed, high, 'wall', light);
      const cap = (s: number) => high(s) + COPING * UP,
        edge = side * (near ? outer + 0.018 : inner - 0.018);
      wall(from, to, edge, high, cap, 'trim', light);
      strip(from, to, side * (inner - 0.018), side * (outer + 0.018), cap, 'trim');
      // a pilaster over each pier
      for (let s = Math.ceil(from - 1e-6); s <= to + 1e-6; s++) {
        const half = 0.07,
          a = Math.max(from, s - half),
          b = Math.min(to, s + half);
        if (b - a < 0.01) continue;
        const v1 = side * (near ? outer + 0.035 : inner - 0.03),
          tall = (q: number) => cap(q) + 1.6;
        wall(a, b, v1, near ? (q) => under(q) + 2.6 : bed, tall, 'wall', light, 1);
        strip(a, b, side * (inner - 0.03), side * (outer + 0.035), tall, 'trim');
      }
    },
  };
}
