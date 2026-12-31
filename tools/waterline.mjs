/**
 * What stands in the marsh's water (tools/land-sprites.mjs): its foot sunk to the waterline, with
 * what the water shows of it as a picture of its own, `<id>_wet`, that lies on the ground under it:
 * a dark contact and a broken reflection. The ripple round it is one picture for all (`ripple`), as it
 * lies only where water is on every side. And clumps cut out of a painted belt of
 * reeds, so that a stand of them is no row of one picture.
 */
import { PNG } from 'pngjs';
import { capPng } from './atlas-cap.mjs';

const lot = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
/** Smooth noise along a line. */
const wave = (x, b) => {
  const i = Math.floor(x),
    f = x - i,
    t = f * f * (3 - 2 * f);
  return lot(i, b) * (1 - t) + lot(i + 1, b) * t;
};
const unit = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The water's colours: in the shade of a foot, where it shows what is over it, and a ripple. */
const DEEP = [14, 26, 26],
  SHOWN = [26, 42, 38],
  RIPPLE = [146, 170, 156];

/** Where the waterline crosses column `x` of a picture whose foot is an ellipse of half (rx, ry). */
const lineAt = (x, ax, ay, rx, ry) => {
  const d = Math.min(1, Math.abs((x - ax) / rx));
  return ay + ry * Math.sqrt(1 - d * d) + (wave(x / 7, 3) - 0.5) * 5;
};

/**
 * Frame `f` with its foot under water; `rx` and `ry` are half the footing, shares of the picture's width.
 * Returns the sunk frame and its `_wet` one.
 */
export function sunk(f, [rx, ry]) {
  const { width: w, height: h, data } = f.png,
    [a, b] = [rx * w, ry * w],
    out = new PNG({ width: w, height: h });
  data.copy(out.data);
  for (let x = 0; x < w; x++) {
    const line = lineAt(x, f.ax, f.ay, a, b);
    for (let y = 0; y < h; y++) {
      const k = (y * w + x) * 4;
      out.data[k + 3] = Math.round(data[k + 3] * unit((line - y) / 3 + 0.5));
      // the last of it above the water is wet and dark
      const dark = 0.62 * unit(1 - (line - y) / 13);
      for (let c = 0; c < 3; c++)
        out.data[k + c] = Math.round(data[k + c] * (1 - dark) + DEEP[c] * dark);
    }
  }
  return [
    { ...f, png: capPng(out).png },
    { ...wetOf(f, a, b), key: `${f.key}_wet` },
  ];
}

/** Two rings on still water round a foot, `half` texels to a side, fainter behind and thinner at their ends. */
export function ripple(key, half) {
  const width = 2 * half,
    height = half + 4,
    png = new PNG({ width, height });
  png.data.fill(0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5 - half) / half,
        dy = (y + 0.5 - height / 2) / (height / 2),
        d = Math.hypot(dx, dy);
      let a = 0;
      for (const [at, strong] of [
        [0.72, 0.4],
        [0.95, 0.2],
      ])
        a += strong * unit(1 - Math.abs(d - at) / 0.045) * (0.45 + 0.55 * unit(dy + 0.5));
      if (a > 0.07) png.data.set([...RIPPLE, Math.round(255 * a)], (y * width + x) * 4);
    }
  return { key, png: capPng(png).png, ax: half, ay: height / 2 };
}

/** How far down the water shows it, texels. */
const SHOWS = 58;
function wetOf(f, rx, ry) {
  const { width: w, data } = f.png,
    side = Math.ceil(rx * 0.7) + 10,
    up = Math.ceil(ry * 1.6) + 12,
    width = w + 2 * side,
    height = up + Math.ceil(ry) + SHOWS + 8,
    ax = f.ax + side,
    ay = up,
    png = new PNG({ width, height });
  png.data.fill(0);
  const lay = (k, color, alpha) => {
    const have = png.data[k + 3] / 255,
      all = alpha + have * (1 - alpha);
    if (all <= 0) return;
    for (let c = 0; c < 3; c++)
      png.data[k + c] = Math.round((color[c] * alpha + png.data[k + c] * have * (1 - alpha)) / all);
    png.data[k + 3] = Math.round(255 * all);
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4,
        dx = (x - ax) / rx,
        dy = (y - ay) / Math.max(6, ry * 1.25),
        d = Math.hypot(dx, dy);
      // the dark under it, its rim uneven
      lay(k, DEEP, 0.72 * unit((1.24 + 0.3 * wave(x / 9, 5) - d) * 2.2));
      // its picture upside down, in flat pieces that lie wider apart the farther down they are
      const line = lineAt(x - side, f.ax, f.ay, rx, ry) - f.ay + ay,
        down = y - line;
      if (down > 0 && down < SHOWS) {
        const row = Math.floor(down / 3),
          swing = (lot(row, 11) - 0.5) * (2 + down * 0.16),
          sx = Math.round(x - side + swing),
          sy = Math.round(line - ay + f.ay - down * 1.5),
          far = down / SHOWS;
        if (sx >= 0 && sx < w && sy >= 0) {
          const i = (sy * w + sx) * 4,
            there = data[i + 3] / 255,
            whole = unit((wave(x / 11 + row * 3.7, row) - 0.12 - far * 0.62) * 7);
          if (there > 0.3 && whole > 0)
            lay(
              k,
              SHOWN.map((c, q) => c * 0.5 + data[i + q] * 0.5),
              0.8 * there * whole * (1 - far),
            );
        }
      }
    }
  // only what is drawn is kept: the card fills every clear texel too
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (png.data[(y * width + x) * 4 + 3] > 4) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 1);
        y1 = Math.max(y1, y + 1);
      }
  const cut = new PNG({ width: x1 - x0, height: y1 - y0 });
  PNG.bitblt(png, cut, x0, y0, x1 - x0, y1 - y0, 0, 0);
  return { png: capPng(cut).png, ax: ax - x0, ay: ay - y0 };
}

/**
 * A clump out of a painted belt: what grows between `cx` - `half` and `cx` + `half` of the sheet,
 * blade by blade thinner to both sides, on an uneven foot. `foot` gives the ground's height in the
 * sheet at `cx` and its fall a texel across.
 */
export function clumpOf(png, { cx, half, foot: [y0, fall], high }) {
  const width = Math.ceil(half * 2) + 8,
    height = high + 24,
    out = new PNG({ width, height });
  out.data.fill(0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sx = Math.round(cx - half - 4 + x),
        sy = Math.round(y0 - high - 12 + y);
      if (sx < 0 || sx >= png.width || sy < 0 || sy >= png.height) continue;
      // a blade leans out from the middle: which one passes here is told by where its foot is
      const up = Math.max(0, (y0 + (sx - cx) * fall - sy) / high),
        root = cx + (sx - cx) / (0.66 + 0.4 * up),
        d = Math.abs(root - cx) / half,
        blade = Math.floor(root / 2.4);
      if (d >= 1 || lot(blade, cx) < (d - 0.3) * 1.5) continue;
      const ground = y0 + (sx - cx) * fall - d * d * 11 + (lot(blade, cx + 1) - 0.5) * 9,
        top = ground - high * (1 - 0.72 * d * d) * (0.82 + 0.22 * lot(blade, cx + 2));
      if (sy < top || sy > ground) continue;
      const from = (sy * png.width + sx) * 4;
      png.data.copy(out.data, (y * width + x) * 4, from, from + 4);
    }
  return out;
}

/**
 * What the water shows of a walk on posts, `<id>_wet`: under every column of the picture its shade, and
 * the column itself upside down in broken flat pieces.
 */
export function mirroredOf(f) {
  const { width: w, height: h, data } = f.png,
    deep = 34,
    png = new PNG({ width: w, height: h + deep });
  png.data.fill(0);
  for (let x = 0; x < w; x++) {
    let foot = -1;
    for (let y = h - 1; y >= 0 && foot < 0; y--) if (data[(y * w + x) * 4 + 3] > 150) foot = y;
    if (foot < 0) continue;
    for (let y = Math.max(0, foot - 16); y < foot + deep && y < h + deep; y++) {
      const k = (y * png.width + x) * 4,
        down = y - foot,
        row = Math.floor(y / 3);
      png.data.set([...DEEP, Math.round(150 * unit(1.25 - Math.max(0, down) / 14))], k);
      if (down <= 0) continue;
      const sx = Math.max(0, Math.min(w - 1, x + Math.round((lot(row, 21) - 0.5) * 5))),
        i = (Math.max(0, foot - Math.round(down * 1.2)) * w + sx) * 4;
      if (data[i + 3] < 150 || wave(x / 9 + row * 2.9, row + 40) < 0.2 + (down / deep) * 0.6)
        continue;
      png.data.set(
        [0, 1, 2].map((c) => Math.round(SHOWN[c] * 0.45 + data[i + c] * 0.55)),
        k,
      );
      png.data[k + 3] = Math.round(225 * (1 - down / deep));
    }
  }
  return { ...f, key: `${f.key}_wet`, png: capPng(png).png };
}
