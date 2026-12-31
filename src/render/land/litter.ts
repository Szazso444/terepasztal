/**
 * Small stones that lie in the turf and never move, painted into the ground itself. As pictures of
 * their own they were hundreds more to sort and draw in every frame; the painter lays them down once,
 * with the chunk they lie on, as it does the pools of shade (shade.ts). litterList.ts hands them over.
 */
import { surfaceNoise } from '../terrainMaterials';

/** The pictures of `land_stone` that are painted, by the number they go by in a list. */
export const LITTER = [
  'stones',
  'blocks',
  'scree',
  'mossy',
  'slab',
  'fall_r',
  'fall_l',
  'sunk_crag',
  'sunk_blocks',
  'sunk_mossy',
  'sunk_slab',
  'apron',
] as const;
/** The last is no picture but the bare earth and grit at a rock's foot; its scale is half its width in hundreds of world px. */
const APRON = LITTER.length - 1;
/** The largest that is, against its picture: a greater one stands, and something may go behind it. */
const MOST = 0.86;
/** The number of piece `id` drawn `scale` of its picture, or -1 for one that stands by itself. */
export const litterOf = (id: string, scale: number) =>
  scale <= MOST && id.startsWith('land_stone/')
    ? (LITTER as readonly string[]).indexOf(id.slice('land_stone/'.length))
    : -1;

/** Numbers of one stone in a list: which, its foot in world px, and its scale. */
export const LITTER_SIZE = 4;
/** How far (tiles) over the border of its chunk a stone may show. */
export const LITTER_REACH = 2;

interface Frame {
  w: number;
  h: number;
  ax: number;
  ay: number;
  data: Uint8ClampedArray;
}
type Atlas = Readonly<
  Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>
>;

export class LitterPainter {
  /** any stone on the chunk */
  any = false;
  private frames: (Frame | undefined)[] = [];
  private resolution = 1;
  /** per pixel the stones' colour, and how much of it they cover */
  private px = new Uint8ClampedArray(0);

  /** Takes the pictures out of the atlas `data`, `width` texels wide; none is painted before. */
  load(data: Uint8ClampedArray, width: number, atlas: Atlas, resolution: number) {
    this.resolution = resolution;
    this.frames = LITTER.map((name) => {
      const f = atlas[`land_stone/${name}`];
      if (!f) return;
      const own = new Uint8ClampedArray(f.w * f.h * 4);
      for (let y = 0; y < f.h; y++) {
        const k = ((f.y + y) * width + f.x) * 4;
        own.set(data.subarray(k, k + f.w * 4), y * f.w * 4);
      }
      return { w: f.w, h: f.h, ax: f.ax, ay: f.ay, data: own };
    });
  }

  /** Lays `list` out over a picture `width` x `height` with (left, top) at its corner. */
  begin(
    list: ArrayLike<number> | undefined,
    {
      left,
      top,
      width,
      height,
      scale,
    }: Record<'left' | 'top' | 'width' | 'height' | 'scale', number>,
  ) {
    this.any = false;
    if (!list?.length || !this.frames.length) return;
    const size = width * height * 4,
      { resolution } = this;
    if (this.px.length < size) this.px = new Uint8ClampedArray(size);
    else this.px.fill(0, 0, size);
    const { px } = this;
    for (let q = 0; q + LITTER_SIZE <= list.length; q += LITTER_SIZE) {
      if (list[q] === APRON) {
        this.apron(list[q + 1], list[q + 2], list[q + 3] * 100, left, top, width, height, scale);
        continue;
      }
      const f = this.frames[list[q]];
      if (!f) continue;
      // texels to a pixel of the picture, and how many of them are averaged each way
      const per = resolution / (scale * list[q + 3]),
        many = Math.max(1, Math.round(per)),
        x0 = (list[q + 1] - left) * scale - f.ax / per,
        y0 = (list[q + 2] - top) * scale - f.ay / per,
        i1 = Math.min(width - 1, Math.floor(x0 + f.w / per)),
        j1 = Math.min(height - 1, Math.floor(y0 + f.h / per));
      for (let j = Math.max(0, Math.ceil(y0)); j <= j1; j++)
        for (let i = Math.max(0, Math.ceil(x0)); i <= i1; i++) {
          const u0 = Math.round((i + 0.5 - x0) * per - many / 2),
            v0 = Math.round((j + 0.5 - y0) * per - many / 2);
          let r = 0,
            g = 0,
            b = 0,
            a = 0;
          for (let v = Math.max(0, v0); v < Math.min(f.h, v0 + many); v++)
            for (let u = Math.max(0, u0); u < Math.min(f.w, u0 + many); u++) {
              const k = (v * f.w + u) * 4,
                o = f.data[k + 3];
              r += f.data[k] * o;
              g += f.data[k + 1] * o;
              b += f.data[k + 2] * o;
              a += o;
            }
          if (!a) continue;
          this.any = true;
          // over the stones that lie behind it
          const p = (j * width + i) * 4,
            own = a / (many * many * 255),
            was = (px[p + 3] / 255) * (1 - own),
            all = own + was;
          px[p] = ((r / a) * own + px[p] * was) / all;
          px[p + 1] = ((g / a) * own + px[p + 1] * was) / all;
          px[p + 2] = ((b / a) * own + px[p + 2] * was) / all;
          px[p + 3] = all * 255;
        }
    }
  }

  /** Bare earth with grit round (X, Y), `half` world px to each side, ragged and thin at its rim. */
  private apron(
    X: number,
    Y: number,
    half: number,
    left: number,
    top: number,
    width: number,
    height: number,
    scale: number,
  ) {
    const { px } = this,
      high = half * 0.34,
      j0 = Math.max(0, Math.ceil((Y - high - top) * scale)),
      j1 = Math.min(height - 1, Math.floor((Y + high - top) * scale)),
      i0 = Math.max(0, Math.ceil((X - half - left) * scale)),
      i1 = Math.min(width - 1, Math.floor((X + half - left) * scale));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const u = left + (i + 0.5) / scale,
          v = top + (j + 0.5) / scale,
          d = Math.hypot((u - X) / half, (v - Y) / high),
          rag = surfaceNoise(u * 0.13, v * 0.24, 671) - 0.5,
          grain = surfaceNoise(u * 0.8, v * 1.2, 673),
          cover = Math.max(0, Math.min(1, (1 - d) * 2.2 + rag * 1.5 + (grain - 0.5) * 0.9)) * 0.72;
        if (cover <= 0.02) continue;
        this.any = true;
        const p = (j * width + i) * 4,
          own = grain > 0.7 ? GRIT : EARTH,
          light = 0.82 + 0.36 * surfaceNoise(u * 1.1, v * 1.3, 675),
          was = (px[p + 3] / 255) * (1 - cover),
          all = cover + was;
        for (let c = 0; c < 3; c++) px[p + c] = (own[c] * light * cover + px[p + c] * was) / all;
        px[p + 3] = all * 255;
      }
  }

  /** Lays the stones at pixel `p` over `color`, under the season's `tint`; `snow` of it lies on their tops. */
  lay(p: number, color: number[], tint: number, snow: number) {
    const k = p * 4,
      { px } = this,
      a = px[k + 3] / 255;
    if (a <= 0) return;
    const light = 0.3 * px[k] + 0.59 * px[k + 1] + 0.11 * px[k + 2],
      white = snow * Math.max(0, Math.min(1, (light - 120) / 60));
    for (let c = 0; c < 3; c++) {
      const own = (px[k + c] * ((tint >> (16 - c * 8)) & 255)) / 255;
      color[c] += (own + (SNOW[c] - own) * white - color[c]) * a;
    }
  }
}
/** The earth at a rock's foot, and the grit in it. */
const EARTH = [138, 124, 80],
  GRIT = [178, 170, 148];
/** Snow on a stone. */
const SNOW = [214, 220, 226];
