/** Repeating bridge surfaces from the illustrated kit: the painted faces of the kit pieces,
 * flattened back to rectangles, so the procedural bridge shapes can wear the kit's stone and
 * timber. node tools/bridge-surfaces.mjs [sourceDir] [outDir]
 * Writes bridge-surface-{stone-top,stone-wall,stone-trim,moss,ballast,wood-top,wood-grain}.png
 * (power-of-two sizes, repeating), which src/render/worldRenderer.ts loads for the textured bridges.
 * The masonry is laid by code in the colours of the loading pictures' bridges, with the painted
 * pier's grain over it; the timber is the painted one, weathered; the ballast is the painted bed of
 * the Main Line (public/assets/track-materials), in grey, which each line tints to its own.
 * Uses pngjs (dev dependency) only.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const SOURCE = process.argv[2] ?? 'assets/source/bridges-v1',
  OUT = process.argv[3] ?? 'public/assets',
  BED = 'public/assets/track-materials/main/bed.png';

const read = (name) => PNG.sync.read(readFileSync(join(SOURCE, `${name}.png`)));
function sample(p, x, y, out) {
  const ix = Math.max(0, Math.min(p.width - 2, Math.floor(x))),
    iy = Math.max(0, Math.min(p.height - 2, Math.floor(y))),
    u = x - ix,
    v = y - iy;
  for (let c = 0; c < 4; c++) {
    const at = (dx, dy) => p.data[((iy + dy) * p.width + ix + dx) * 4 + c];
    out[c] =
      (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  }
}
/** The parallelogram origin + u*a + v*b (u, v in 0..1) of a source, as a w x h image. */
function flatten(p, origin, a, b, w, h) {
  const o = new PNG({ width: w, height: h }),
    s = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w,
        v = (y + 0.5) / h;
      sample(p, origin[0] + u * a[0] + v * b[0], origin[1] + u * a[1] + v * b[1], s);
      for (let c = 0; c < 4; c++) o.data[(y * w + x) * 4 + c] = Math.round(s[c]);
      o.data[(y * w + x) * 4 + 3] = 255;
    }
  return o;
}
function bounds(p) {
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      if (p.data[(y * p.width + x) * 4 + 3] > 128) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  return { x0, y0, x1, y1 };
}
function firstOpaque(p, x) {
  for (let y = 0; y < p.height; y++) if (p.data[(y * p.width + x) * 4 + 3] > 128) return y;
  return -1;
}
/** The top face of a slab piece (left, right and top extremes of its silhouette), inset past
 * the painted outline. */
function slabTop(name, size) {
  const p = read(name),
    b = bounds(p),
    L = [b.x0 + 2, firstOpaque(p, b.x0 + 2)],
    R = [b.x1 - 2, firstOpaque(p, b.x1 - 2)];
  let sum = 0,
    n = 0;
  for (let x = 0; x < p.width; x++)
    if (p.data[((b.y0 + 2) * p.width + x) * 4 + 3] > 128) {
      sum += x;
      n++;
    }
  const T = [sum / n, b.y0],
    a = [R[0] - T[0], R[1] - T[1]],
    c = [L[0] - T[0], L[1] - T[1]],
    k = 0.05;
  return flatten(
    p,
    [T[0] + (a[0] + c[0]) * k, T[1] + (a[1] + c[1]) * k],
    [a[0] * (1 - 2 * k), a[1] * (1 - 2 * k)],
    [c[0] * (1 - 2 * k), c[1] * (1 - 2 * k)],
    size,
    size,
  );
}
/** The lit (+y) face of an upright piece, from its leftmost vertical edge along a 2:1 slope. */
function uprightFace(name, length, w) {
  const p = read(name),
    b = bounds(p),
    x = b.x0 + 3,
    top = firstOpaque(p, x);
  let bottom = top;
  while (bottom + 1 < p.height && p.data[((bottom + 1) * p.width + x) * 4 + 3] > 128) bottom++;
  return flatten(
    p,
    [x, top],
    [length, length / 2],
    [0, bottom - top],
    w,
    Math.round(((bottom - top) / length) * w),
  );
}
function crop(p, x0, y0, w, h) {
  const o = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++)
        o.data[(y * w + x) * 4 + c] = p.data[((y0 + y) * p.width + x0 + x) * 4 + c];
  return o;
}
function resize(p, w, h) {
  const o = new PNG({ width: w, height: h }),
    s = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Box-filter down: average the source area this pixel covers.
      const sx0 = (x / w) * p.width,
        sx1 = ((x + 1) / w) * p.width,
        sy0 = (y / h) * p.height,
        sy1 = ((y + 1) / h) * p.height,
        acc = [0, 0, 0, 0];
      let n = 0;
      for (let sy = sy0 + 0.25; sy < sy1; sy += Math.max(0.5, (sy1 - sy0) / 6))
        for (let sx = sx0 + 0.25; sx < sx1; sx += Math.max(0.5, (sx1 - sx0) / 6)) {
          sample(p, sx, sy, s);
          for (let c = 0; c < 4; c++) acc[c] += s[c];
          n++;
        }
      for (let c = 0; c < 4; c++) o.data[(y * w + x) * 4 + c] = Math.round(acc[c] / n);
    }
  return o;
}
/**
 * The deck planks as a repeat. The painted pad's seams lean a little across it and end where the
 * pad ends, so its top is sheared until they run straight along the texture, cut to one square of
 * whole planks (`PLANKS`, seam rows and all), and its two ends crossfaded over the wood past them,
 * where no butt joint falls. Every pixel is the painting's; the square is then scaled by one factor.
 */
const PLANKS = { lean: 3 / 120, top: 4, side: 442, left: 10, fade: 60 };
function plankDeck(flat, size) {
  const { lean, top, side, left, fade } = PLANKS,
    o = new PNG({ width: side, height: side }),
    a = [0, 0, 0, 0],
    b = [0, 0, 0, 0];
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const at = (sx, s) => sample(flat, sx, top + y + lean * (sx - flat.width / 2), s),
        k = Math.min(1, x / fade);
      at(left + x, a);
      if (k < 1) at(left + x + side, b);
      for (let c = 0; c < 3; c++)
        o.data[(y * side + x) * 4 + c] = Math.round(k < 1 ? a[c] * k + b[c] * (1 - k) : a[c]);
      o.data[(y * side + x) * 4 + 3] = 255;
    }
  return resize(o, size, size);
}

mkdirSync(OUT, { recursive: true });
const write = (name, png) =>
  writeFileSync(join(OUT, `bridge-surface-${name}.png`), PNG.sync.write(png));
/** `p` moved to the mean colour `to`, its colours drawn `grey` of the way to their own grey. */
function toned(p, to, grey) {
  const mean = [0, 0, 0],
    n = p.width * p.height,
    px = (i) => {
      const c = [...p.data.subarray(i * 4, i * 4 + 3)],
        y = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
      return c.map((v) => v + (y - v) * grey);
    };
  for (let i = 0; i < n; i++) px(i).forEach((v, c) => (mean[c] += v / n));
  for (let i = 0; i < n; i++)
    px(i).forEach((v, c) => {
      p.data[i * 4 + c] = Math.max(0, Math.min(255, Math.round((v * to[c]) / mean[c])));
    });
  return p;
}
/** Timber that has stood in the weather: the painted planks, browner and greyer. */
const TIMBER = { deck: [152, 121, 92], grain: [143, 109, 80], grey: 0.35 };
/**
 * Timber without its painted knots: small dark blocks of one size, which a repeat lays out in rows
 * like rust holes. Every pixel becomes the middle one of those along the grain within `reach`, so
 * the boards, their butts and their long streaks stay; `keep` of what that takes off comes back
 * where it is slight, the wood's own unevenness. The grain runs along x, or along y with `down`.
 */
function planed(p, reach, keep, down = false) {
  const { width: w, height: h } = p,
    o = new PNG({ width: w, height: h }),
    at = (x, y) => (((y + h) % h) * w + ((x + w) % w)) * 4,
    light = (i) => 0.3 * p.data[i] + 0.59 * p.data[i + 1] + 0.11 * p.data[i + 2];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = at(x, y),
        run = Array.from({ length: 2 * reach + 1 }, (_, k) =>
          down ? at(x, y + k - reach) : at(x + k - reach, y),
        ).sort((a, b) => light(a) - light(b)),
        m = run[reach],
        off = light(i) - light(m),
        // the dark line of a butt joint stays; a knot is brown, not that dark
        joint = light(i) < 84;
      for (let c = 0; c < 3; c++)
        o.data[i + c] = joint
          ? p.data[i + c]
          : Math.max(
              0,
              Math.min(255, Math.round(p.data[m + c] + (Math.abs(off) < 6 ? off * keep : 0))),
            );
      o.data[i + 3] = 255;
    }
  return o;
}
// Deck planks: one repeat covers one tile.
write(
  'wood-top',
  planed(toned(plankDeck(slabTop('wood-pad', 512), 128), TIMBER.deck, TIMBER.grey), 11, 0.6),
);
/**
 * Ballast from the Main Line's painted bed: its solid rows, the last ones crossfaded into the first
 * so it repeats both ways, in grey at one mean and lifted as the track's bed is laid (BED_LIFT in
 * src/art/trackMaterials.ts), so the two show one gravel. One repeat is a tile along and half a tile
 * across.
 */
const GREY = 200,
  LIFT = { share: 0.45, to: 246 };
function ballast(w, h) {
  const bed = PNG.sync.read(readFileSync(BED)),
    fade = 22,
    rows = 116,
    top = 20,
    o = new PNG({ width: bed.width, height: rows }),
    at = (x, y, c) => bed.data[((top + y) * bed.width + x) * 4 + c];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < bed.width; x++) {
      const k = Math.min(1, y / fade);
      for (let c = 0; c < 3; c++)
        o.data[(y * bed.width + x) * 4 + c] = Math.round(
          k < 1 ? at(x, y, c) * k + at(x, y + rows, c) * (1 - k) : at(x, y, c),
        );
      o.data[(y * bed.width + x) * 4 + 3] = 255;
    }
  for (let i = 0; i < o.data.length; i++)
    if (i % 4 < 3) o.data[i] = Math.round(o.data[i] * (1 - LIFT.share) + LIFT.to * LIFT.share);
  return toned(resize(o, w, h), [GREY, GREY, GREY], 0.9);
}
write('ballast', ballast(256, 128));
/**
 * Ashlar masonry in the colour of the kit's painted pier, with its grain laid faintly over broad
 * calm blocks: four courses in running bond, a soft joint, each block lit on its top edge and
 * shaded on its lower one. One repeat is 24 x 18 world px (bridgeMeshes.ts, SCALE).
 */
const pier = uprightFace('stone-pier', 110, 128),
  /** The masonry of the loading pictures' bridges: warm grey blocks, paler dressed stones. */
  STONE = { wall: [181, 161, 137], trim: [214, 194, 165], flags: [172, 158, 138] };
/** The painted pier's brightness round its mean: its grain. */
let light = 0;
for (let i = 0; i < pier.width * pier.height; i++)
  light += pier.data[i * 4] / (pier.width * pier.height);
/** A fixed scatter in 0..1. */
const scatter = (a, b) => Math.abs(Math.sin(a * 127.1 + b * 311.7) * 43758.5453) % 1;
/**
 * `courses` rows of `blocks` stones each in `stone`'s colour, block from block by up to `vary` of
 * its brightness and a little of its warmth, with joints, a lit upper and a shaded lower edge.
 */
function ashlar(w, h, courses, blocks, stone, vary, seed) {
  const o = new PNG({ width: w, height: h }),
    bh = h / courses,
    bw = w / blocks,
    joint = Math.max(2, Math.round(w / 64));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const row = Math.floor(y / bh),
        shift = courses > 1 ? (row % 2) * bw * 0.5 + scatter(row, seed) * bw * 0.25 : 0,
        u = (x + shift) % w,
        col = Math.floor(u / bw),
        inX = u - col * bw,
        inY = y - row * bh,
        warm = (scatter(row * 5 + col, seed + 7) - 0.5) * 0.07;
      let k = 1 - vary + scatter(row * 9 + col, seed + 3) * 2 * vary;
      if (inX < joint || inY < joint) k = 0.68;
      else if (inY < joint * 2.5) k *= 1.09;
      else if (inY > bh - joint * 2) k *= 0.88;
      else if (inX > bw - joint * 1.5) k *= 0.94;
      // read there and back between the pier's outlines, so it repeats without a seam
      const g = 12 + (x % 128 < 64 ? x % 128 : 127 - (x % 128)),
        grain = (pier.data[((y % pier.height) * pier.width + g) * 4] - light) * 0.14;
      for (let c = 0; c < 3; c++)
        o.data[(y * w + x) * 4 + c] = Math.max(
          0,
          Math.min(255, Math.round(stone[c] * k * (1 + warm * (1 - c)) + grain)),
        );
      o.data[(y * w + x) * 4 + 3] = 255;
    }
  return o;
}
write('stone-wall', ashlar(128, 128, 4, 3, STONE.wall, 0.12, 5));
// The trim: one course of pale stones, for voussoirs, string courses, copings and caps.
write('stone-trim', ashlar(128, 32, 1, 4, STONE.trim, 0.07, 11));
// Flags of a deck that carries no rail: one repeat covers one tile.
write('stone-top', ashlar(128, 128, 5, 3, STONE.flags, 0.06, 17));
/** Smooth noise in 0..1 of cells `cu` by `cv` texels, repeating every `w` texels along u. */
function soft(x, y, w, cu, cv, seed) {
  const n = Math.round(w / cu),
    [fx, fy] = [x / cu, y / cv],
    [ix, iy] = [Math.floor(fx), Math.floor(fy)],
    ease = (k) => k * k * (3 - 2 * k),
    [u, v] = [ease(fx - ix), ease(fy - iy)],
    at = (dx, dy) => scatter(((ix + dx) % n) + seed, iy + dy + seed * 3);
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}
/**
 * What the water leaves on masonry that stands in it: a dark wet band at the waterline (the last
 * row) and moss in uneven cushions over it, thinning out to nothing at the first row. One repeat is
 * 128 x 16 world px (bridgeMeshes.ts, SCALE); for a good part of it only the band shows.
 */
function moss(w, h) {
  const o = new PNG({ width: w, height: h }),
    px = h / 16,
    clamp = (k) => Math.max(0, Math.min(1, k)),
    /** How much grows at a texel, over 0 where some does. */
    grown = (x, y) => {
      const up = (h - y) / px,
        reach =
          1 +
          10 * soft(x, 0, w, 32, h, 3) ** 1.8 * (0.35 + 0.9 * soft(x, 0, w, 64, h, 29)) +
          3 * soft(x, 0, w, 8, h, 5);
      return (
        (reach - up) / 5 +
        0.9 * (soft(x, y, w, 8, 7, 9) - 0.5) +
        0.6 * (soft(x, y, w, 4, 4, 13) - 0.5)
      );
    };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const up = (h - y - 0.5) / px,
        g = clamp(grown(x, y) * 3) * clamp((15 - up) / 3),
        // each cushion is lit on its upper edge
        lit = clamp((grown(x, y) - grown(x, Math.max(0, y - 3))) * 2.2 + 0.25),
        wet = clamp((3.4 + 1.6 * soft(x, 0, w, 16, h, 17) - up) / 2.2) * 0.5,
        green = [
          [70, 82, 44],
          [132, 142, 70],
        ],
        a = 1 - (1 - g * 0.64) * (1 - wet),
        i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const own = green[0][c] + (green[1][c] - green[0][c]) * lit,
          dark = [52, 55, 46][c];
        o.data[i + c] = Math.round(
          a ? (own * g * 0.64 * (1 - wet) + dark * wet) / a : (green[0][c] + green[1][c]) / 2,
        );
      }
      o.data[i + 3] = y ? Math.round(a * 255) : 0;
    }
  return o;
}
write('moss', moss(512, 64));
// Timber grain from a trestle post, running along the texture's v.
const post = uprightFace('wood-post', 60, 64);
write(
  'wood-grain',
  planed(
    toned(resize(crop(post, 10, 60, 48, post.height - 120), 32, 256), TIMBER.grain, TIMBER.grey),
    44,
    0.8,
    true,
  ),
);
console.log(`bridge surfaces -> ${OUT}`);
