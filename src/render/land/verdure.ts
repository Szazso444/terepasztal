/**
 * The grass of the turf banks between two levels, as strokes. A bank that is seen has a lip of lit
 * blades that stand up and hang over its face, a face closed with darker ones, and tall grass and now and
 * then a stone at its foot; of a bank that falls away from the camera one sees the crest, a row of
 * blades before the ground behind it. They are laid into the plane of the picture before the chunk's
 * pixels are painted, in the colour of the ground itself, so they cost a frame nothing. The light
 * under them is bank.ts, the rock that stands on the banks outcrop.ts.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { reliefHeight, type TerrainRelief } from '../terrainRelief';
import { bladeOf, strayAt } from './bank';

type Point = [number, number];

/** What a bank's grass grows on. */
const TURFED: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
  Terrain.Forest,
]);

/** From here on a pixel is a thing of its own: a small stone's dark and light side. */
const STONE_DARK = 253,
  STONE = 254;
const MATTER: Readonly<Record<number, readonly [number, number, number]>> = {
  [STONE_DARK]: [92, 90, 84],
  [STONE]: [150, 148, 138],
};

/** What is drawn at one depth: how near the camera its foot is. */
interface Item {
  depth: number;
  draw: () => void;
}
/** Points along a tile's side at which the bank's surface is read, and across it. */
const ALONG = 7,
  ACROSS = 14;
/** World px of a tile's side along the picture, between two rows of turf on a face, and between two blades of a row and of a lip. */
const SIDE = 32,
  ROW = 4,
  FACE = 2.4,
  LIP = 1,
  // how light the blades of a lip are, hundredths of the ground; a far one stands before lit ground
  LIT = [142, 130, 150, 116, 100, 82],
  FAR = [136, 122, 108, 92, 78, 70];
const stray: [number, number] = [0, 0],
  own = [0, 0, 0];
/** The banks' green on one chunk. */
export class Verdure {
  /** whether any is on the chunk */
  any = false;
  /** per pixel: how light the blade there is, in hundredths of the ground, and how much it covers */
  private shade = new Uint8Array(0);
  private cover = new Uint8Array(0);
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
    if (this.shade.length < size) {
      this.shade = new Uint8Array(size);
      this.cover = new Uint8Array(size);
    } else this.cover.fill(0, 0, size);
    this.items.sort((a, b) => a.depth - b.depth);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /** The bank of turf between tile (x, y) and the next one along x (`axis` 0) or y. */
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
      levels = relief.tiles!;
    if (levels[k] === levels[n] || !free(k) || !free(n)) return;
    for (const i of [k, n]) {
      const climate = climateAtIndex(map, i);
      if (!TURFED.has(map.terrain[i]) || climate === Biome.Desert || climate === Biome.Mesa) return;
    }
    this.items.push({
      depth: x + y,
      draw: () => this.bank(map, relief, x, y, axis, levels[k], levels[n]),
    });
  }

  private bank(
    map: LandscapeMap,
    relief: TerrainRelief,
    x: number,
    y: number,
    axis: 0 | 1,
    here: number,
    next: number,
  ) {
    const { step } = relief.style,
      wx = x + map.originX,
      wy = y + map.originY,
      roll = (q: number) => hash2(wx * 2 + axis + q * 127, wy + q * 19, map.seed + 5319),
      high = Math.abs(here - next) * step,
      near = here > next,
      at = (t: number, o: number): Point => (axis ? [x + t, y + 0.5 + o] : [x + 0.5 + o, y + t]),
      // the lines along the bank: its lip and its foot, then the rows of its face
      rows = near ? Math.max(2, Math.round((high + 7) / ROW)) : 0,
      parts = near ? [0.93, 0.05] : [0];
    for (let q = 0; q < rows; q++) parts.push(0.84 - (0.7 * q) / (rows - 1));
    const z: number[] = [],
      lines = Array.from({ length: ALONG }, (_, a) => {
        const t = a / (ALONG - 1) - 0.5;
        for (let i = 0; i <= ACROSS; i++) {
          const [px, py] = at(t, i / ACROSS - 0.5);
          z[i] = reliefHeight(map, relief, px, py);
        }
        if (!near) {
          // the crest is where the picture of the surface, folding back over itself, turns down again
          const up = (i: number) => z[i] - (i / ACROSS) * 16;
          let foot = 0;
          for (let i = 1; i < ACROSS; i++)
            if (z[i] < z[0] + 0.5 * high && up(i) < up(foot)) foot = i;
          let best = foot;
          for (let i = foot + 1; i <= ACROSS; i++) if (up(i) > up(best)) best = i;
          return best > foot ? [this.on(at(t, best / ACROSS - 0.5), z[best])] : null;
        }
        // toward a corner the bank has not all of its height on this line
        const out: Point[] = [],
          low = z[ACROSS],
          has = z[0] - low;
        if (has < 0.3 * high) return null;
        for (const part of parts) {
          const want = low + part * has;
          let i = 1;
          while (i <= ACROSS && z[i] > want) i++;
          if (i > ACROSS || z[i - 1] < want) return null;
          const p = at(t, (i - (want - z[i]) / Math.max(1e-6, z[i - 1] - z[i])) / ACROSS - 0.5);
          strayAt(p[0] + map.originX, p[1] + map.originY, 0.7, stray);
          out.push(this.on([p[0] - stray[0], p[1] - stray[1]], want));
        }
        return out;
      }),
      /** The point `f` of the way along line `part`; none where the bank turns a corner before it. */
      point = (part: number, f: number): Point | null => {
        const a = Math.min(ALONG - 2, Math.floor(f * (ALONG - 1))),
          p = lines[a]?.[part],
          q = lines[a + 1]?.[part],
          u = f * (ALONG - 1) - a;
        return p && q ? [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u] : null;
      };
    // turf hangs down the face, darker the lower
    for (let q = 0, no = 0; q < rows; q++)
      for (let i = 0, n = Math.round(SIDE / FACE); i < n; i++, no++) {
        const p = point(2 + q, (i + roll(no)) / n);
        if (p)
          this.hang(
            p[0],
            p[1] + (roll(no + 1000) - 0.5) * ROW,
            3.4 + 3 * roll(no + 4000),
            (roll(no + 2000) - 0.5) * 2.4,
            [54, 62, 70, 82][Math.floor(4 * roll(no + 3000))] - (8 * q) / rows,
            2,
          );
      }
    if (near) {
      const p = roll(70) < 0.34 && point(1, 0.15 + 0.7 * roll(74));
      if (p) this.slip(p[0], p[1] + 1, 3.5 + 3 * roll(76), (i) => roll(900 + i));
      for (let q = 0; q < 3; q++) {
        const p = roll(q * 20) < 0.55 && point(1, (q + roll(4 + q * 20)) / 3);
        if (p)
          this.grass(p[0], p[1] + 1.5, 4 + 3 * roll(16 + q * 20), (i) => roll(400 + q * 20 + i));
      }
    }
    // the lip: blades that stand on it and, of a bank that is seen, hang over the face
    for (let i = 0, n = Math.round(SIDE / LIP); i < n; i++) {
      const f = (i + roll(6000 + i)) / n,
        p = point(0, f);
      if (!p) continue;
      const [ex, ey] = at(f - 0.5, 0),
        // more of it here and less there, and never none
        thick = surfaceNoise((ex + map.originX) * 1.5, (ey + map.originY) * 1.5, 5321),
        much = 0.62 + 0.5 * Math.max(0, Math.min(1, (thick - 0.25) * 2)),
        tone = (near ? LIT : FAR)[Math.floor(6 * roll(7000 + i))],
        lit = tone > 100 ? 100 + (tone - 100) * much : tone,
        // they stand in tufts, each leaning its own way and longest in its middle
        tuft = Math.floor(i / 6 + roll(12000)),
        lean = (roll(8000 + tuft) - 0.5) * 3.4 + (roll(8100 + i) - 0.5) * 2.4,
        long = (2.4 + 2.2 * roll(9000 + i) + 2.4 * roll(9500 + tuft)) * (0.55 + 0.5 * much);
      if (near && roll(11000 + i) < 0.5)
        this.hang(p[0], p[1] - 1, 0.8 * long, lean * 0.7, lit, 1.9);
      else this.hang(p[0], p[1] + 1.2, -long - 0.8, lean, lit, 1.9);
    }
  }

  /** The picture's world px of map point (x, y) at height `z`. */
  private on([x, y]: Point, z: number): Point {
    return [(x - y) * 32, (x + y) * 16 - z];
  }

  /** One blade from (X, Y) down `long` world px, up where that is below 0. */
  private hang(X: number, Y: number, long: number, lean: number, tone: number, wide: number) {
    this.blade(
      [
        [X - wide / 2, Y],
        [X + wide / 2, Y],
        [X + wide * 0.3 + lean * 0.6, Y + long * 0.6],
        [X + lean, Y + long],
      ],
      tone,
    );
  }

  /** A few small stones round (X, Y). */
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

  /** Lays a blade `k` hundredths as light as the ground over pixel `p`, as far as `much` of it is covered. */
  private ground(p: number, k: number, much: number) {
    if (k >= STONE_DARK) {
      if (much <= 0.5) return;
      this.shade[p] = k;
      this.cover[p] = 255;
      return;
    }
    const was = (this.cover[p] / 255) * (1 - much),
      now = much + was,
      under = this.shade[p] >= STONE_DARK ? 100 : this.shade[p];
    this.shade[p] = Math.round((k * much + under * was) / now);
    this.cover[p] = Math.round(now * 255);
  }

  /** A tuft of tall grass. */
  private grass(X: number, Y: number, high: number, roll: (n: number) => number) {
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
        [80, 94, 112, 102][i % 4],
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

  /** How much of pixel `p` blades or a stone cover, 0 to 1. */
  turf(p: number) {
    return this.any ? this.cover[p] / 255 : 0;
  }
  /**
   * Lays what grows at pixel `p` over `color`, as much of it as `share` says; `ground` is the colour of
   * the turf there before a bank's light.
   */
  lay(p: number, color: number[], ground: readonly number[], share: number) {
    const k = this.shade[p],
      a = (this.cover[p] / 255) * share,
      stone = MATTER[k];
    if (!stone) bladeOf(ground, k / 100, own);
    for (let c = 0; c < 3; c++) color[c] += ((stone ? stone[c] : own[c]) - color[c]) * a;
  }
}
