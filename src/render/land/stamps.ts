/**
 * Lays the pictures of low plants into a painted chunk, in the paint worker. lowPlants.ts says which
 * and where. A chunk takes only the part of a plant that lies on its own ground, so one on a border is
 * made whole by the chunks on both sides, as the ground itself is.
 */

/** A plant's picture: `w` x `h` texels, `res` to a world px, its foot at texel (ax, ay); colours times alpha. */
export interface StampPicture {
  w: number;
  h: number;
  ax: number;
  ay: number;
  res: number;
  px: Uint8Array | Uint8ClampedArray;
}
/** Numbers of one plant in a list: its picture, its foot in world px, its size across (below 0 mirrored) and up, its tint. */
export const STAMP_SIZE = 6;

/** Lays `list` over `pixels`, a picture of `width` x `height` with (left, top) at its corner, in order. */
export function layStamps(
  pixels: Uint8ClampedArray,
  area: { left: number; top: number; width: number; height: number; scale: number },
  list: ArrayLike<number>,
  pictures: readonly StampPicture[],
) {
  const { left, top, width, height, scale } = area;
  for (let q = 0; q + STAMP_SIZE <= list.length; q += STAMP_SIZE) {
    const p = pictures[list[q]],
      x = (list[q + 1] - left) * scale,
      y = (list[q + 2] - top) * scale,
      // pixels to a texel, across and up
      kx = (list[q + 3] * scale) / p.res,
      ky = (list[q + 4] * scale) / p.res,
      tint = [16, 8, 0].map((s) => ((list[q + 5] >> s) & 255) / 255),
      a = x - p.ax * kx,
      b = a + p.w * kx,
      x0 = Math.max(0, Math.floor(Math.min(a, b))),
      x1 = Math.min(width, Math.ceil(Math.max(a, b))),
      y0 = Math.max(0, Math.floor(y - p.ay * ky)),
      y1 = Math.min(height, Math.ceil(y + (p.h - p.ay) * ky)),
      // texels read for a pixel, each way: all it covers
      nx = Math.max(1, Math.round(1 / Math.abs(kx))),
      ny = Math.max(1, Math.round(1 / ky)),
      one = 1 / (nx * ny * 255);
    for (let py = y0; py < y1; py++)
      for (let px = x0; px < x1; px++) {
        const k = (py * width + px) * 4;
        if (!pixels[k + 3]) continue;
        let r = 0,
          g = 0,
          bl = 0,
          al = 0;
        for (let j = 0; j < ny; j++) {
          const v = Math.floor((py + (j + 0.5) / ny - y) / ky + p.ay);
          if (v < 0 || v >= p.h) continue;
          for (let i = 0; i < nx; i++) {
            const u = Math.floor((px + (i + 0.5) / nx - x) / kx + p.ax);
            if (u < 0 || u >= p.w) continue;
            const t = (v * p.w + u) * 4;
            r += p.px[t];
            g += p.px[t + 1];
            bl += p.px[t + 2];
            al += p.px[t + 3];
          }
        }
        if (!al) continue;
        const stays = 1 - al * one,
          own = one * 255;
        pixels[k] = pixels[k] * stays + r * own * tint[0];
        pixels[k + 1] = pixels[k + 1] * stays + g * own * tint[1];
        pixels[k + 2] = pixels[k + 2] * stays + bl * own * tint[2];
      }
  }
}
