import { hash2 } from '../../engine/rng';
import { value } from './noise';

/**
 * What lies on the bottom of the water, painted once as two sheets of numbers that repeat both ways.
 * They are drawn as the camera sees them: across a sheet is right on the screen, down it is down.
 * bottom.ts lays them on the map and gives them their colours.
 *
 * stones: r how light, lit from the upper left; g how high over the bottom, 0 where there is none;
 *         b from what share of rock in a place on its group shows, the same over the group;
 *         a the shade it throws on the bottom.
 * floor:  r blades of weed; g how light they are; b the sand's ripples and spots, 0.5 even sand;
 *         a broken shell and gravel.
 */
export const SHEET_W = 1024,
  SHEET_H = 512;
/** Texels a world pixel of the stones and of the floor. */
export const STONES_RES = 1.5,
  FLOOR_RES = 1;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (k: number, n: number) => ((k % n) + n) % n;
const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));

/** Groups of stones on a sheet, on a jittered grid. */
const GROUPS_X = 9,
  GROUPS_Y = 6;
/** The light on a block's faces: right on the screen, toward the camera, up. */
const LIGHT = [-0.66, 0.02, 0.75];

interface Stone {
  x: number;
  y: number;
  /** half its width, how high it is, and its number for all else that is its own */
  r: number;
  tall: number;
  id: number;
}

/** The middle and the threshold of group (i, j). */
function groupAt(i: number, j: number) {
  const a = wrap(i, GROUPS_X),
    b = wrap(j, GROUPS_Y);
  return {
    x: ((i + 0.5 + 0.62 * (hash2(a, b, 201) - 0.5)) / GROUPS_X) * SHEET_W,
    y: ((j + 0.5 + 0.62 * (hash2(a, b, 203) - 0.5)) / GROUPS_Y) * SHEET_H,
    from: 0.04 + 0.92 * hash2(a, b, 207),
    n: 3 + Math.floor(11 * hash2(a, b, 209) ** 1.6),
    big: 9 + 15 * hash2(a, b, 211) ** 1.3,
    id: b * GROUPS_X + a,
  };
}

/** The sides of a convex shape, clockwise on the screen, each as a, b, c: a x + b y + c is how far in. */
function edgesOf(shape: number[][]) {
  const out = new Float64Array(shape.length * 3);
  shape.forEach(([x, y], k) => {
    const [u, v] = shape[(k + 1) % shape.length],
      l = Math.hypot(u - x, v - y) || 1;
    out[k * 3] = (y - v) / l;
    out[k * 3 + 1] = (u - x) / l;
    out[k * 3 + 2] = ((v - y) * x - (u - x) * y) / l;
  });
  return out;
}
/** How far (x, y) lies in from the nearest side; below 0 outside, and then only some of it. */
function inside(edges: Float64Array, x: number, y: number) {
  let near = Infinity;
  for (let k = 0; k < edges.length && near >= -0.01; k += 3)
    near = Math.min(near, edges[k] * x + edges[k + 1] * y + edges[k + 2]);
  return near;
}

/** One block: its foot a rough ring of corners, its top a smaller one, lifted. */
function drawStone(
  s: Stone,
  W: number,
  H: number,
  k: number,
  paint: (x: number, y: number, light: number, height: number) => void,
) {
  const rnd = (n: number) => hash2(s.id, n, 223),
    n = 5 + Math.floor(rnd(1) * 3),
    lift = s.tall * k,
    taper = 0.56 + 0.2 * rnd(2),
    turn = rnd(3) * 6.283,
    foot: number[][] = [],
    top: number[][] = [];
  for (let c = 0; c < n; c++) {
    const a = turn + ((c + 0.55 * (rnd(10 + c) - 0.5)) / n) * 6.283,
      r = s.r * k * (0.82 + 0.3 * rnd(20 + c)),
      x = Math.cos(a),
      y = Math.sin(a);
    foot.push([x * r, y * r * 0.56, a]);
    const up = lift * (0.86 + 0.28 * rnd(30 + c));
    top.push([x * r * taper - 0.06 * lift, y * r * taper * 0.56 - up]);
  }
  // the sides from the back to the front, each a quad between foot and top
  const sides = foot
    .map((f, c) => {
      const g = foot[(c + 1) % n],
        t = top[c],
        u = top[(c + 1) % n],
        a = Math.atan2((f[1] + g[1]) / 0.56, f[0] + g[0]),
        nx = Math.cos(a) * 0.82,
        ny = Math.sin(a) * 0.82;
      return {
        quad: edgesOf([f, g, u, t]),
        front: ny,
        light:
          0.16 +
          0.62 * Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + 0.57 * LIGHT[2]) +
          0.1 * (rnd(40 + c) - 0.5),
      };
    })
    .filter((side) => side.front > -0.3)
    .sort((a, b) => a.front - b.front);
  const reach = s.r * k * 1.2 + 2,
    x0 = Math.floor(s.x * k - reach),
    x1 = Math.ceil(s.x * k + reach),
    y0 = Math.floor(s.y * k - reach * 0.6 - lift * 1.2),
    y1 = Math.ceil(s.y * k + reach * 0.6);
  const lid = edgesOf(top),
    flat = 0.8 + 0.14 * rnd(4);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      let cover = 0,
        light = 0,
        height = 0;
      for (let sub = 0; sub < 4; sub++) {
        const px = x + 0.25 + 0.5 * (sub & 1) - s.x * k,
          py = y + 0.25 + 0.5 * (sub >> 1) - s.y * k,
          onTop = inside(lid, px, py);
        if (onTop >= 0) {
          cover++;
          // a worn, lighter rim
          light += flat + 0.2 * smooth(1 - onTop / (0.9 * k)) * (px < 0 ? 1 : 0.35);
          height += 1;
          continue;
        }
        for (let c = sides.length - 1; c >= 0; c--) {
          if (inside(sides[c].quad, px, py) < -0.01) continue;
          cover++;
          const up = Math.max(0, Math.min(1, (reach * 0.35 - py) / (lift + reach * 0.35)));
          light += sides[c].light * (0.72 + 0.4 * up);
          height += 0.3 + 0.6 * up;
          break;
        }
      }
      if (!cover) continue;
      const grain =
        0.16 * (value(wrap(x, W) / W, wrap(y, H) / H, 170, 227, 85) - 0.5) +
        0.12 * (value(wrap(x, W) / W, wrap(y, H) / H, 512, 229, 256) - 0.5);
      paint(wrap(x, W), wrap(y, H), light / cover + grain, (cover / 4) * (height / cover));
    }
}

export function stonesPixels(): { pixels: Uint8Array; w: number; h: number } {
  const k = STONES_RES,
    w = SHEET_W * k,
    h = SHEET_H * k,
    pixels = new Uint8Array(w * h * 4),
    stones: Stone[] = [];
  for (let j = 0; j < GROUPS_Y; j++)
    for (let i = 0; i < GROUPS_X; i++) {
      const g = groupAt(i, j);
      for (let c = 0; c < g.n; c++) {
        const id = g.id * 32 + c,
          a = hash2(id, 1, 213) * 6.283,
          out = c === 0 ? 0 : g.big * (0.9 + 1.7 * hash2(id, 2, 213)),
          r = c === 0 ? g.big : Math.max(2.6, g.big * (0.18 + 0.62 * hash2(id, 3, 213) ** 2));
        stones.push({
          x: g.x + Math.cos(a) * out,
          y: g.y + Math.sin(a) * out * 0.56,
          r,
          tall: r * (0.45 + 0.45 * hash2(id, 4, 213)),
          id,
        });
      }
    }
  // a group's own part of the sheet, all that is nearest to its middle, in squares of four texels
  const step = 4,
    groups: ReturnType<typeof groupAt>[] = [];
  for (let j = -1; j <= GROUPS_Y; j++)
    for (let i = -1; i <= GROUPS_X; i++) groups.push(groupAt(i, j));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      const px = (x + step / 2) / k,
        py = (y + step / 2) / k,
        ci = Math.floor((px / SHEET_W) * GROUPS_X),
        cj = Math.floor((py / SHEET_H) * GROUPS_Y);
      let near = Infinity,
        from = 0;
      for (let j = cj; j <= cj + 2; j++)
        for (let i = ci; i <= ci + 2; i++) {
          const g = groups[j * (GROUPS_X + 2) + i],
            d = (g.x - px) ** 2 + 3.2 * (g.y - py) ** 2;
          if (d < near) {
            near = d;
            from = byte(g.from);
          }
        }
      for (let v = y; v < y + step; v++)
        for (let u = x; u < x + step; u++) pixels[(v * w + u) * 4 + 2] = from;
    }
  // shade: soft, on the side away from the light
  for (const s of stones) {
    const cx = (s.x + s.r * 0.42) * k,
      cy = (s.y + s.r * 0.16) * k,
      rx = s.r * 1.45 * k,
      ry = s.r * 0.86 * k;
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry),
          o = (wrap(y, h) * w + wrap(x, w)) * 4 + 3;
        pixels[o] = Math.max(pixels[o], byte(0.85 * smooth((1 - d) / 0.55)));
      }
  }
  stones.sort((a, b) => a.y - b.y);
  for (const s of stones)
    drawStone(s, w, h, k, (x, y, light, height) => {
      const o = (y * w + x) * 4;
      pixels[o] = byte(light);
      pixels[o + 1] = Math.max(1, byte(height));
    });
  return { pixels, w, h };
}

/** Rows of sand ripples down a sheet, and how far each slants over its width. */
const RIPPLES = 58,
  SLANT = 11;
const TUFTS = 2600;

export function floorPixels(): { pixels: Uint8Array; w: number; h: number } {
  const w = SHEET_W * FLOOR_RES,
    h = SHEET_H * FLOOR_RES,
    pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h,
        o = (y * w + x) * 4,
        bend = value(u, v, 14, 301, 9) - 0.5,
        fine = value(u, v, 46, 303, 30) - 0.5,
        phase = (v * RIPPLES + u * SLANT + bend * 3.4 + fine * 0.85) % 1,
        q = phase < 0 ? phase + 1 : phase,
        // a long windward slope in the light, a short dark lee
        ridge = q < 0.68 ? smooth(q / 0.68) - 0.42 : 0.58 - 1.5 * smooth((q - 0.68) / 0.32),
        where = smooth((value(u, v, 9, 305, 6) + 0.35 * fine - 0.34) / 0.3),
        spots = value(u, v, 24, 307, 14) - 0.5 + 0.5 * (value(u, v, 90, 309, 52) - 0.5);
      pixels[o + 1] = 90;
      pixels[o + 2] = byte(0.5 + 0.24 * ridge * where + 0.2 * spots);
      const speck = hash2(x >> 1, y >> 1, 311);
      pixels[o + 3] = byte(speck > 0.982 ? 0.35 + 0.65 * hash2(x, y, 313) : 0);
    }
  // weed: tufts of bent blades, dark at the foot and lighter at the tip
  const dot = (x: number, y: number, a: number, light: number) => {
    const ix = Math.floor(x),
      iy = Math.floor(y);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        const share = Math.abs(1 - i - (x - ix)) * Math.abs(1 - j - (y - iy)) * a,
          o = (wrap(iy + j, h) * w + wrap(ix + i, w)) * 4,
          was = pixels[o] / 255;
        pixels[o + 1] = byte((pixels[o + 1] / 255) * (1 - share) + light * share);
        pixels[o] = byte(was + share * (1 - was));
      }
  };
  const tufts = Array.from({ length: TUFTS }, (_, t) => [
    hash2(t, 1, 317) * w,
    hash2(t, 2, 317) * h,
    t,
  ]).sort((a, b) => a[1] - b[1]);
  for (const [tx, ty, t] of tufts) {
    const blades = 6 + Math.floor(7 * hash2(t, 3, 317)),
      size = 7 + 10 * hash2(t, 4, 317);
    for (let b = 0; b < blades; b++) {
      const id = t * 16 + b,
        spread = (b + 0.5) / blades - 0.5 + 0.25 * (hash2(id, 1, 331) - 0.5),
        long = size * (0.6 + 0.6 * hash2(id, 2, 331)),
        lean = spread * 1.9 + 0.3,
        steps = Math.ceil(long * 1.6);
      for (let q = 0; q <= steps; q++) {
        const s = q / steps;
        dot(
          tx + spread * size * 0.5 + lean * long * 0.62 * s * (0.4 + 0.6 * s),
          ty - long * 0.72 * s * (1.25 - 0.5 * s),
          (1.1 - 0.75 * s) * 0.9,
          0.16 + 0.62 * s + 0.22 * (hash2(id, 3, 331) - 0.5) - 0.12 * lean,
        );
      }
    }
  }
  return { pixels, w, h };
}
