/**
 * The rims of the sand's levels, where the ground breaks off before what lies behind it. A pixel shows
 * one or the other, so such a rim is a stair of pixels. Its true line is found again from the lengths
 * of the stair's steps, and the pixels it runs through take as much of each side as the line leaves
 * them. (The water's edge is smoothed by its own distance; here there is no distance to go by.)
 */

const ACROSS = 1,
  UP = 2;
/** Pixels to either side along a step that are looked at. */
const FAR = 24;

export class Rims {
  private marks = new Uint8Array(0);
  private readonly list: number[] = [];
  /** the heights of the row of pixels painted last, and of the pixel before */
  private row = new Float32Array(0);
  private width = 0;
  private height = 0;

  begin(width: number, height: number) {
    if (this.marks.length < width * height) this.marks = new Uint8Array(width * height);
    else for (const p of this.list) this.marks[p >> 2] = 0;
    this.list.length = 0;
    if (this.row.length < width) this.row = new Float32Array(width);
    this.row.fill(-1);
    this.width = width;
    this.height = height;
  }
  /** Pixel (px, py) shows ground `z` high; `most` is how much a slope may change from one pixel to the next. */
  see(px: number, py: number, z: number, sand: boolean, most: number) {
    const { row, width } = this,
      p = py * width + px;
    if (sand) {
      let mark = 0;
      if (row[px] >= 0 && Math.abs(z - row[px]) > most) mark = ACROSS;
      if (px && row[px - 1] >= 0 && Math.abs(z - row[px - 1]) > most) mark |= UP;
      if (mark) {
        this.marks[p] = mark;
        this.list.push(p * 4 + mark);
      }
    }
    row[px] = z;
  }

  /** Smooths what was seen in `pixels` (four numbers a pixel). */
  smooth(pixels: Uint8ClampedArray) {
    for (const own of this.list) {
      const p = own >> 2;
      if (own & ACROSS) this.step(pixels, p, 1, this.width, ACROSS);
      if (own & UP) this.step(pixels, p, this.width, 1, UP);
    }
  }
  /** The rim runs between pixel `p` and the one `over` before it, on along `on`. */
  private step(pixels: Uint8ClampedArray, p: number, on: number, over: number, mark: number) {
    const { marks, width, height } = this,
      size = width * height,
      is = (k: number) => k >= 0 && k < size && (marks[k] & mark) > 0;
    let a = 0,
      b = 0;
    while (a < FAR && is(p - (a + 1) * on)) a++;
    while (b < FAR && is(p + (b + 1) * on)) b++;
    // which way the stair goes on at either end: -1 back, 1 forth
    const end = (k: number) => (is(k - over) ? -1 : is(k + over) ? 1 : 0),
      from = a < FAR ? end(p - (a + 1) * on) : 0,
      to = b < FAR ? end(p + (b + 1) * on) : 0,
      long = a + b + 1,
      at = a + 0.5;
    // the line crosses each end of the step halfway to the next
    let off = 0;
    if (at < long / 2) off = from * (0.5 - at / long);
    else off = to * (at / long - 0.5);
    if (from && to && from !== to) off = from * (0.5 - at / long);
    if (!off) return;
    const near = p * 4,
      far = (p - over) * 4;
    if (far < 0 || !pixels[near + 3] || !pixels[far + 3]) return;
    const k = Math.abs(off),
      into = off < 0 ? far : near,
      other = off < 0 ? near : far;
    for (let c = 0; c < 3; c++) pixels[into + c] += (pixels[other + c] - pixels[into + c]) * k;
  }
}
