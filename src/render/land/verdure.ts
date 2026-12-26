/**
 * What grows on the turf banks between two levels: tall grass at the foot, tussocks and small mats
 * that hang over the lip, and tufts along the crest of a bank that falls away from the camera. It is laid
 * into the plane of the picture before the chunk's pixels are painted, in the colours of the ground
 * itself, so it costs a frame nothing. The rock that stands on the banks is outcrop.ts.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import type { TerrainRelief } from '../terrainRelief';

type Point = [number, number];

/** What a bank's grass grows on. */
const TURFED: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
  Terrain.Forest,
]);

/** Added to what the ground is multiplied by: it is living turf, whatever the ground there is. */
const LIVE = 128;
/** From here on a pixel is a thing of its own: a small stone's dark and light side. */
const STONE_DARK = 253,
  STONE = 254;
const MATTER: Readonly<Record<number, readonly [number, number, number]>> = {
  [STONE_DARK]: [92, 90, 84],
  [STONE]: [150, 148, 138],
};

/** What is drawn at one depth. */
interface Item {
  /** how near the camera its foot is, and the order among equals */
  depth: number;
  order: number;
  draw: () => void;
}
/** The banks' green on one chunk. */
export class Verdure {
  /** whether any is on the chunk */
  any = false;
  /**
   * per pixel: what the turf there is multiplied by, in hundredths (0: the ground is as it was), and
   * LIVE
   */
  private shade = new Uint8Array(0);
  private width = 0;
  private height = 0;
  private scale = 1;
  /** the picture's corner in world px */
  private left = 0;
  private top = 0;
  private readonly items: Item[] = [];

  /**
   * Lays the green of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world pixel. `free` says whether a tile may carry any:
   * nothing is laid where something is built.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    const levels = relief.tiles;
    if (!levels) return;
    this.width = picture.width;
    this.height = picture.height;
    this.scale = picture.scale;
    this.left = picture.left;
    this.top = picture.top;
    this.items.length = 0;
    const { w, h } = map;
    // the green of a bank stands before what lies up to its own height behind it
    for (let y = Math.max(0, area.y - 2); y < Math.min(h - 1, area.y + area.h + 3); y++)
      for (let x = Math.max(0, area.x - 2); x < Math.min(w - 1, area.x + area.w + 3); x++)
        for (const axis of [0, 1] as const) this.verdure(map, relief, x, y, axis, free);
    if (!this.items.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.shade.length < size) this.shade = new Uint8Array(size);
    else this.shade.fill(0, 0, size);
    this.items.sort((a, b) => a.depth - b.depth || a.order - b.order);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /**
   * What grows on a bank of turf between tile (x, y) and the next one along x (`axis` 0) or y: tall
   * grass at its foot and tussocks on its face, and on a bank that falls away from the camera a few
   * tufts along the crest, which is all of it that is seen. They stand in stretches.
   */
  private verdure(
    map: LandscapeMap,
    relief: TerrainRelief,
    x: number,
    y: number,
    axis: 0 | 1,
    free: (tile: number) => boolean,
  ) {
    const k = y * map.w + x,
      n = axis ? k + map.w : k + 1,
      levels = relief.tiles!,
      rise = levels[k] - levels[n];
    if (!rise || !free(k) || !free(n)) return;
    for (const i of [k, n]) {
      const climate = climateAtIndex(map, i);
      if (!TURFED.has(map.terrain[i]) || climate === Biome.Desert || climate === Biome.Mesa) return;
    }
    const { step } = relief.style,
      wx = x + map.originX,
      wy = y + map.originY,
      own = (q: number) => hash2(wx * 2 + axis + q * 127, wy + q * 19, map.seed + 5319),
      thick = surfaceNoise(wx / 1.6, wy / 1.6, 5321),
      lo = Math.min(levels[k], levels[n]) * step,
      hi = Math.max(levels[k], levels[n]) * step,
      near = rise > 0,
      at = (t: number, o: number): Point => (axis ? [x + t, y + 0.5 + o] : [x + 0.5 + o, y + t]);
    if (near) {
      // the turf hangs over the lip in crisp blades, more here and less there
      const lip = 3 + Math.floor(6 * thick);
      for (let q = 0; q < lip; q++) {
        const p = at((q + own(30 + q)) / lip - 0.5, -0.27 + 0.1 * own(40 + q)),
          [X, Y] = this.on(p, hi - 0.5);
        if (own(50 + q) < 0.75)
          this.items.push({
            depth: p[0] + p[1] + 0.5,
            order: 3,
            draw: () => this.fringe(X, Y, 3 + 4 * own(60 + q), (i) => own(600 + q * 24 + i)),
          });
      }
      // on its face some small stones show
      for (let q = 0; q < 2; q++) {
        if (own(70 + q) > 0.3) continue;
        const o = -0.14 + 0.26 * own(72 + q),
          p = at(own(74 + q) - 0.5, o),
          [X, Y] = this.on(p, lo + (hi - lo) * (0.34 - o) * 1.47);
        this.items.push({
          depth: p[0] + p[1],
          order: 1,
          draw: () => this.slip(X, Y, 3.5 + 4 * own(76 + q), (i) => own(900 + q * 40 + i)),
        });
      }
    }
    // the line of a far crest is the straightest thing in the land: more of them stand along it
    const tufts = near ? 4 : 9;
    for (let q = 0; q < tufts; q++) {
      if (own(q * 20) > (thick - 0.3) * (near ? 1.9 : 2.6)) continue;
      const t = (q + own(4 + q * 20)) / tufts - 0.5,
        // of a near bank most stand at the foot, of a far one all on the crest
        up = near && own(8 + q * 20) < 0.4,
        o = near ? (up ? -0.2 + 0.3 * own(12 + q * 20) : 0.24 + 0.12 * own(12 + q * 20)) : 0.3,
        p = at(t, o),
        [X, Y] = this.on(p, near ? (up ? lo + (hi - lo) * (0.32 - o) * 1.5 : lo) : hi),
        high = (near && !up ? 5 : near ? 3.4 : 4.4) + 3.5 * own(16 + q * 20);
      this.items.push({
        depth: p[0] + p[1] + 0.1,
        order: 4,
        draw: () => this.grass(X, Y, high, (i) => own(400 + q * 20 + i), 0),
      });
    }
  }

  /** The picture's world px of map point (x, y) at height `z`. */
  private on([x, y]: Point, z: number): Point {
    return [(x - y) * 32, (x + y) * 16 - z];
  }

  /** Blades that hang down over a lip from (X, Y), `wide` world px of them, dark between and pale before. */
  private fringe(X: number, Y: number, wide: number, roll: (n: number) => number) {
    const n = 4 + Math.floor(wide);
    for (let i = 0; i < n; i++) {
      const f = (i + roll(i)) / n - 0.5,
        x = X + f * wide * 2,
        y = Y + Math.abs(f) * 1.4,
        long = (2 + 3.6 * roll(12 + i)) * (1.1 - Math.abs(f));
      this.blade(
        [
          [x - 0.75, y - 0.8],
          [x + 0.75, y - 0.8],
          [x + (f + roll(i + 5) - 0.5) * 2, y + long],
        ],
        [86, 112, 95, 118][i % 4],
      );
    }
  }

  /** What shows where the turf of a bank is thin round (X, Y): a few small stones. */
  private slip(X: number, Y: number, wide: number, roll: (n: number) => number) {
    const ring = (x: number, y: number, r: number, q: number): Point[] =>
      [0, 1, 2, 3, 4, 5, 6].map((k): Point => {
        const a = (k / 7) * Math.PI * 2,
          l = r * (0.65 + 0.6 * roll(q + k));
        return [x + Math.cos(a) * l, y + Math.sin(a) * l * 0.42];
      });
    for (let k = 0; k < 3; k++) {
      if (roll(12 + k) > 0.6) continue;
      const x = X + (roll(15 + k) - 0.5) * wide * 1.6,
        y = Y + wide * 0.3 * roll(18 + k),
        r = 0.9 + 1.1 * roll(21 + k);
      this.blade(ring(x + 0.3, y + 0.5, r * 1.15, 24), STONE_DARK);
      this.blade(ring(x - 0.1, y - 0.1, r * 0.85, 24), STONE);
    }
  }

  /**
   * Lays the ground itself over pixel `p`, `k` hundredths as light as it is (`LIVE` more: turf), as far
   * as `much` of it is covered.
   */
  private ground(p: number, k: number, much: number) {
    if (k >= STONE_DARK) {
      if (much > 0.5) this.shade[p] = k;
      return;
    }
    const was = this.shade[p],
      live = k >= LIVE ? LIVE : 0,
      under = was >= STONE_DARK || !was ? 100 : was % LIVE;
    this.shade[p] = live + Math.round(under + (k - live - under) * much);
  }

  /** A tuft of tall grass. */
  private grass(X: number, Y: number, high: number, roll: (n: number) => number, live = LIVE) {
    const n = 7 + Math.floor(roll(0) * 5);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5,
        x = X + f * 6.5,
        h = high * (1 - 1.1 * f * f) * (0.7 + 0.5 * roll(1 + i));
      this.blade(
        [
          [x - 0.75, Y + 0.6],
          [x + 0.75, Y + 0.6],
          [x + f * 9 + (roll(12 + (i % 12)) - 0.5) * 2, Y - h],
        ],
        [86, 97, 116, 106][i % 4] + live,
      );
    }
  }

  /** Lays turf over a small outline, `k` hundredths as light as the ground is. */
  private blade(points: readonly Point[], k: number) {
    this.each(points, (p, much) => this.ground(p, k, much));
  }

  /** The left and right end of an outline in every row, from the last `spans` asked for. */
  private from = new Float64Array(0);
  private to = new Float64Array(0);
  private spans(points: readonly Point[], j0: number, j1: number) {
    if (this.from.length <= j1 - j0) {
      this.from = new Float64Array(j1 - j0 + 64);
      this.to = new Float64Array(j1 - j0 + 64);
    }
    const { from, to } = this;
    for (let j = j0; j <= j1; j++) {
      const y = this.top + (j + 0.5) / this.scale;
      let a = Infinity,
        b = -Infinity;
      for (let i = 0, q = points.length - 1; i < points.length; q = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[q];
        if (ay > y === by > y) continue;
        const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
        if (x < a) a = x;
        if (x > b) b = x;
      }
      from[j - j0] = a;
      to[j - j0] = b;
    }
  }

  /** Every pixel of an outline. */
  private each(points: readonly Point[], of: (p: number, much: number) => void) {
    const { width, height, scale, left, top } = this,
      ys = points.map((p) => p[1]),
      j0 = Math.max(0, Math.ceil((Math.min(...ys) - top) * scale - 0.5)),
      j1 = Math.min(height - 1, Math.ceil((Math.max(...ys) - top) * scale - 0.5) - 1);
    if (j1 < j0) return;
    this.spans(points, j0, j1);
    for (let j = j0; j <= j1; j++) {
      // a pixel is covered as far as the outline reaches into it, so a thin blade has no stairs
      const a = (this.from[j - j0] - left) * scale,
        b = (this.to[j - j0] - left) * scale,
        i1 = Math.min(width - 1, Math.ceil(b) - 1);
      for (let i = Math.max(0, Math.floor(a)); i <= i1; i++) {
        const much = Math.min(b, i + 1) - Math.max(a, i);
        if (much > 0.02) of(j * width + i, much);
      }
    }
  }

  /** What the turf at pixel `p` is multiplied by; 0 where the ground is as it was. */
  turf(p: number) {
    if (!this.any) return 0;
    const v = this.shade[p];
    return v >= STONE_DARK ? 1 : (v % LIVE) / 100;
  }
  /** A stone at pixel `p`, by its colour. */
  matter(p: number) {
    return this.any ? MATTER[this.shade[p]] : undefined;
  }
}
