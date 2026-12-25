/**
 * The pools of shade under trees and bushes, painted into the ground itself. As pictures over it they
 * filled half the screen once more, every frame, for something that never moves: the painter lays
 * them down once, with the chunk they lie on, and the ground's own blades and leaves go on through
 * them. under.ts says where they lie, undergrowth.ts hands them over.
 */

/** Numbers of one pool in a list: its middle in world px, half its width and height, its colour (three shares of the light left), and how much of it covers. */
export const POOL_SIZE = 8;
/** How far (tiles) from its tree a pool may reach: a chunk asks for those of its neighbours this near. */
export const POOL_REACH = 3;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class ShadePainter {
  /** any pool on the chunk */
  any = false;
  /** per pixel how much shade covers it, and what it leaves of red, green and blue */
  private cover = new Float32Array(0);
  private readonly left: [number, number, number] = [1, 1, 1];

  /** Lays `pools` out over a picture `width` x `height` with (left, top) at its corner. */
  begin(
    pools: ArrayLike<number> | undefined,
    {
      left,
      top,
      width,
      height,
      scale,
    }: Record<'left' | 'top' | 'width' | 'height' | 'scale', number>,
  ) {
    this.any = false;
    if (!pools?.length) return;
    const size = width * height;
    if (this.cover.length < size) this.cover = new Float32Array(size);
    else this.cover.fill(0, 0, size);
    // the pools of one chunk are of one country and season but for a border: the first gives the colour
    let first = 0;
    while (first < pools.length && !(pools[first + 7] > 0)) first += POOL_SIZE;
    for (let c = 0; c < 3; c++) this.left[c] = pools[first + 4 + c] ?? 1;
    for (let q = first; q + POOL_SIZE <= pools.length; q += POOL_SIZE) {
      // a picture that is laid into the ground (laid.ts)
      if (!(pools[q + 7] > 0)) continue;
      const cx = (pools[q] - left) * scale,
        cy = (pools[q + 1] - top) * scale,
        rx = pools[q + 2] * scale,
        ry = pools[q + 3] * scale,
        most = pools[q + 7],
        x0 = Math.max(0, Math.ceil(cx - rx)),
        x1 = Math.min(width - 1, Math.floor(cx + rx)),
        y1 = Math.min(height - 1, Math.floor(cy + ry));
      for (let y = Math.max(0, Math.ceil(cy - ry)); y <= y1; y++) {
        const v = (y - cy) / ry;
        for (let x = x0; x <= x1; x++) {
          const u = (x - cx) / rx,
            d = u * u + v * v;
          if (d >= 1) continue;
          this.any = true;
          const k = y * width + x,
            // two pools over each other are little darker than one
            a = most * Math.min(1, (1 - d) * 1.9);
          this.cover[k] = Math.max(this.cover[k], a) + 0.18 * Math.min(this.cover[k], a);
        }
      }
    }
  }

  /** Lays the shade at pixel `p` over `color`; `fray` (-0.5 to 0.5) breaks its rim as the ground's edges do. */
  lay(p: number, color: number[], share: number, fray: number) {
    const a = this.cover[p];
    if (!(a > 0)) return;
    const t = share * a * unit(a * 2.6 + fray * 0.9 - 0.12);
    for (let c = 0; c < 3; c++) color[c] *= 1 + (this.left[c] - 1) * t;
  }
}
