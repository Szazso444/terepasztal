/**
 * The low plants and stones that stand still go into the painted ground of their chunk (stamps.ts):
 * hundreds of them on screen cost a picture each, every frame, for what never moves. Each keeps its
 * sprite, which is taken off the layer only while every chunk it lies on shows it painted, and is back
 * the moment one does not: before the ground is there, when it has failed, and while it is painted anew.
 * Where something is built the sprite is destroyed as ever, and the chunk is painted again without it.
 */
import type { Container, Sprite } from 'pixi.js';
import { TREE_SWAY } from '../lifeMotion';
import { overTint } from './coldAir';
import { STAMP_SIZE, type StampPicture } from './stamps';

/** What goes into the ground: no taller than this (world px), still, and nothing walks behind it. */
export const LOW_MOST = 16;
/** What the wind moves goes on moving, but for the smallest of it, whose tip goes by about half a pixel. */
export const SWAYING_MOST = 8;
const LOW =
  /^(land_taiga\/(bilberry_|cloudberry|lichen|hummock|boulders_(low|sunk)|slab_|heather_|birch_dwarf)|banks\/(heather$|edelweiss|alpine_pink|toadstools|juniper)|land_stone\/(pale_grass|alpine_rose|moss_flowers|stones))/;
/** Whether picture `key`, drawn `high` world px high, lies so low that the ground may have it. */
export const isLow = (key: string, high: number) =>
  high <= (TREE_SWAY[key.replace(/^banks\//, '')] ? SWAYING_MOST : LOW_MOST) && LOW.test(key);

/** Tiles to a chunk of the painted ground (landscape.ts), and how far (tiles) from its foot a plant may show. */
const CHUNK = 8,
  REACH = 1.2;
/** World px from which what stands has a foot one misses, and from which it is a tree. */
const STANDS = 18,
  TREE_HIGH = 34;
/** Calls of `update` in which every one has been looked at once. */
const ROUND = 12;

/** The plants of one paint job: which they are, where, and their pictures. */
export interface LowJob {
  ids: readonly number[];
  list: Float32Array;
  pictures: StampPicture[];
  /** the same for the same plants, looking the same */
  key: string;
}
interface Low {
  id: number;
  of: Sprite;
  key: string;
  /** the tile its foot is on */
  x: number;
  y: number;
  /** its own tint, under that of the season */
  own: number;
  /** the chunks it may lie on */
  homes: readonly number[];
  /** whether it is off the layer */
  painted: boolean;
}
export interface LowHost {
  objects: Container;
  /** chunks across and down */
  size: readonly [number, number];
  /** the picture as the season shows it, or null where it cannot be read */
  picture(key: string): StampPicture | null;
  /** false while the pictures turn from one season into the next: the plants are sprites then */
  settled(): boolean;
  tint(): number;
  /** whether chunk (cx, cy) shows a picture with plant `id` in it */
  holds(cx: number, cy: number, id: number): boolean;
  /** the plants of chunk (cx, cy) are no longer those it was painted with */
  repaint(cx: number, cy: number): void;
}

/** The sprites that are off their layer as the ground shows them: to all that asks, they stand there still. */
export const PAINTED = new WeakSet<Container>();

export class LowPlants {
  private readonly list: Low[] = [];
  private readonly homes = new Map<number, Set<Low>>();
  private readonly changed = new Set<number>();
  private readonly pictures = new Map<string, StampPicture | null>();
  private looks = 0;
  private settled = true;
  /** what stands tall, by the tile its foot is on */
  private readonly tall = new Map<number, Set<Sprite>>();
  private next = 0;
  private waited = 0;
  private ids = 0;

  constructor(private readonly host: LowHost) {}

  /** how many are in the ground now, and how many may be */
  get painted() {
    return [this.list.filter((l) => l.painted).length, this.list.length] as const;
  }

  private pictureOf(key: string) {
    let p = this.pictures.get(key);
    if (p === undefined) this.pictures.set(key, (p = this.host.picture(key)));
    return p;
  }

  /** Sprite `of`, picture `key`, stands with its foot at map point (x, y): true if it is low enough. */
  add(of: Sprite, key: string, x: number, y: number, own = 0xffffff) {
    if (!isLow(key, Math.abs(of.scale.y) * of.texture.orig.height)) return false;
    if (of.parent !== this.host.objects || of.alpha < 1 || of.skew.x || of.rotation) return false;
    const [across, down] = this.host.size,
      homes = new Set<number>();
    for (const a of [-REACH, REACH])
      for (const b of [-REACH, REACH]) {
        const cx = Math.floor((x + 0.5 + a) / CHUNK),
          cy = Math.floor((y + 0.5 + b) / CHUNK);
        if (cx >= 0 && cy >= 0 && cx < across && cy < down) homes.add(cy * 4096 + cx);
      }
    const low: Low = {
      ...{ id: ++this.ids, of, key, own, homes: [...homes], painted: false },
      ...{ x: Math.round(x), y: Math.round(y) },
    };
    this.list.push(low);
    for (const k of homes) {
      let home = this.homes.get(k);
      if (!home) this.homes.set(k, (home = new Set()));
      home.add(low);
      this.changed.add(k);
    }
    return true;
  }

  /** Sprite `of` stands tall at map point (x, y): a plant that hides some of its foot stays before it. */
  addTall(of: Sprite, x: number, y: number) {
    if (Math.abs(of.scale.y) * of.texture.orig.height < STANDS) return;
    const at = Math.round(y) * 4096 + Math.round(x);
    let here = this.tall.get(at);
    if (!here) this.tall.set(at, (here = new Set()));
    for (const s of here) if (s.destroyed) here.delete(s);
    here.add(of);
  }
  private before(l: Low) {
    const { of } = l,
      half = (Math.abs(of.scale.x) * of.texture.orig.width) / 2,
      high = Math.abs(of.scale.y) * of.texture.orig.height;
    for (let dy = -2; dy <= 1; dy++)
      for (let dx = -2; dx <= 1; dx++)
        for (const t of this.tall.get((l.y + dy) * 4096 + l.x + dx) ?? []) {
          if (t.destroyed || t.zIndex >= of.zIndex) continue;
          const up = Math.abs(t.scale.y) * t.texture.orig.height,
            // of a tree the trunk alone: its crown is far above
            wide = Math.abs(t.scale.x) * t.texture.orig.width * (up > TREE_HIGH ? 0.14 : 0.45);
          if (Math.abs(t.x - of.x) < half + wide && t.y > of.y - high && t.y - up < of.y)
            return true;
        }
    return false;
  }

  /** What the chunk at (cx, cy) is to be painted with, or none. */
  job(cx: number, cy: number): LowJob | undefined {
    if (!this.host.settled()) return;
    const plants = [...(this.homes.get(cy * 4096 + cx) ?? [])]
      .filter((l) => !l.of.destroyed && this.pictureOf(l.key) && !this.before(l))
      // as the layer draws them: the farther first
      .sort((a, b) => a.of.zIndex - b.of.zIndex || a.id - b.id);
    if (!plants.length) return;
    const keys: string[] = [],
      list = new Float32Array(plants.length * STAMP_SIZE),
      tint = this.host.tint();
    let sum = 0;
    plants.forEach((l, n) => {
      let k = keys.indexOf(l.key);
      if (k < 0) k = keys.push(l.key) - 1;
      const { of } = l;
      list.set([k, of.x, of.y, of.scale.x, of.scale.y, overTint(l.own, tint)], n * STAMP_SIZE);
      sum = (Math.imul(sum, 31) + l.id) | 0;
    });
    return {
      ids: plants.map((l) => l.id),
      list,
      pictures: keys.map((k) => this.pictureOf(k)!),
      key: `${plants.length}:${sum}:${tint}:${this.looks}`,
    };
  }

  private follow(l: Low) {
    const painted = l.homes.every((k) => this.host.holds(k % 4096, Math.floor(k / 4096), l.id));
    if (painted === l.painted) return;
    l.painted = painted;
    if (painted) {
      PAINTED.add(l.of);
      this.host.objects.removeChild(l.of);
    } else {
      PAINTED.delete(l.of);
      this.host.objects.addChild(l.of);
    }
  }

  /** Once a frame: a part of the list in turn, all of it in `ROUND` frames. */
  update() {
    const { list } = this,
      settled = this.host.settled();
    if (settled !== this.settled) {
      this.settled = settled;
      this.pictures.clear();
      this.looks++;
      if (settled) for (const k of this.homes.keys()) this.changed.add(k);
    }
    for (let n = Math.ceil(list.length / ROUND); n > 0 && list.length; n--) {
      if (this.next >= list.length) this.next = 0;
      const l = list[this.next];
      if (l.of.destroyed) {
        for (const k of l.homes) {
          this.homes.get(k)?.delete(l);
          this.changed.add(k);
        }
        list[this.next] = list[list.length - 1];
        list.pop();
      } else {
        this.follow(l);
        this.next++;
      }
    }
    if (!this.changed.size || ++this.waited < ROUND) return;
    this.waited = 0;
    for (const k of this.changed) this.host.repaint(k % 4096, Math.floor(k / 4096));
    this.changed.clear();
  }
}
