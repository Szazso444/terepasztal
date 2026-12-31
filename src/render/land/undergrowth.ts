/**
 * Draws what under.ts says lies under a tree, a bush or a stone: the pools on the ground's layer, the
 * blades among what stands. Each goes wherever the picture it belongs to goes: it is hidden, moved and
 * dropped with it, so whoever draws that picture calls `add` once and has nothing to undo.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import type { Season } from '../../sim/weather';
import type { GameMap } from '../../world/tiles';
import { setOwnTint } from '../atmosphere';
import { standing } from '../cutout';
import { hueOf } from '../seasonCoat';
import { FAR_SWAY } from '../treeSway';
import { POOL_REACH } from './shade';
import { TREE, leftBy, underOf, type UnderPiece } from './under';

interface Rooted {
  of: Sprite;
  key: string;
  x: number;
  y: number;
  width: number;
  parts: { s: Sprite; piece: UnderPiece }[];
  /** what it was last placed for */
  at: { x: number; y: number };
  shown: boolean;
  /** its pool of shade, and the chunk its foot is on */
  pool: UnderPiece | null;
  home: number;
}

/** Frames in which every one has been looked at once. */
const ROUND = 16;
/** Tiles to a chunk of the painted ground (landscape.ts). */
const CHUNK = 8;

/** World px a trunk keeps from an animal's feet: to either side, behind it and before it. */
const TRUNK_SIDE = 17,
  TRUNK_BEHIND = 27,
  TRUNK_BEFORE = 10;

export class Undergrowth {
  private readonly list: Rooted[] = [];
  /** where in the list the next frame goes on */
  private next = 0;
  private waited = 0;
  private season: Season = 'summer';
  private far = false;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly map: GameMap,
    private readonly ground: Container,
    private readonly objects: Container,
    /** asked when the pools of the chunk at tile (x, y) are no longer those it was painted with */
    private readonly repaint: (x: number, y: number) => void = () => {},
  ) {}

  /** The trees by the tile their foot is on, with a pool or without. */
  private readonly trunks = new Map<number, Set<Sprite>>();
  /**
   * Whether an animal with its feet at map point (x, y), drawn at (sx, sy), would stand against a
   * tree's trunk: the tree would grow out of its back, or hide its middle.
   */
  trunkAt(x: number, y: number, sx: number, sy: number) {
    const tx = Math.round(x),
      ty = Math.round(y);
    for (let dy = -2; dy <= 1; dy++)
      for (let dx = -2; dx <= 1; dx++) {
        const here = this.trunks.get((ty + dy) * 4096 + tx + dx);
        for (const s of here ?? []) {
          if (s.destroyed) here!.delete(s);
          else if (s.visible && s.renderable && s.parent === this.objects) {
            const below = s.y - sy;
            if (Math.abs(s.x - sx) < TRUNK_SIDE && below > -TRUNK_BEHIND && below < TRUNK_BEFORE)
              return true;
          }
        }
      }
    return false;
  }

  /** What has a pool, by the chunk its foot is on. */
  private readonly homes = new Map<number, Set<Rooted>>();
  /** chunks with a pool that came or went since the last look */
  private readonly changed = new Set<number>();
  private homeOf(x: number, y: number) {
    return Math.floor(Math.round(y) / CHUNK) * 4096 + Math.floor(Math.round(x) / CHUNK);
  }
  private touch(r: Rooted) {
    if (r.pool) this.changed.add(r.home);
  }
  /**
   * The pools that lie on the chunk of tiles (x, y, w, h), `POOL_SIZE` numbers each, for the painter;
   * none for a chunk without. The same each time while nothing came or went.
   */
  pools(x: number, y: number, w: number, h: number): Float32Array | undefined {
    const out: number[] = [];
    for (let cy = Math.floor((y - POOL_REACH) / CHUNK); cy * CHUNK < y + h + POOL_REACH; cy++)
      for (let cx = Math.floor((x - POOL_REACH) / CHUNK); cx * CHUNK < x + w + POOL_REACH; cx++)
        for (const { pool, of, shown, key } of this.homes.get(cy * 4096 + cx) ?? []) {
          if (!pool?.pool || !shown || of.destroyed) continue;
          const [r, g, b] = leftBy(this.season, pool.tint);
          out.push(of.x + pool.dx, of.y + pool.dy, ...pool.pool, r, g, b, pool.alpha);
          out.push(TREE.test(key) ? hueOf(key) : -1);
        }
    return out.length ? new Float32Array(out) : undefined;
  }

  get count() {
    let n = 0;
    for (const r of this.list) n += r.parts.length;
    return n;
  }

  /** Sprite `of`, picture `key`, is placed and scaled with its foot at map point (x, y). */
  add(of: Sprite, key: string, x: number, y: number) {
    if (TREE.test(key)) {
      const at = Math.round(y) * 4096 + Math.round(x);
      let here = this.trunks.get(at);
      if (!here) this.trunks.set(at, (here = new Set()));
      for (const s of here) if (s.destroyed) here.delete(s);
      here.add(of);
    }
    if (!this.atlas.has('land_under/pool_0')) return;
    const width = Math.abs(of.scale.x) * of.texture.orig.width,
      r: Rooted = {
        of,
        key,
        x,
        y,
        width,
        parts: [],
        at: { x: NaN, y: NaN },
        shown: true,
        pool: null,
        home: this.homeOf(x, y),
      };
    this.make(r);
    if (r.parts.length || r.pool) this.list.push(r);
  }

  private make(r: Rooted) {
    for (const { s } of r.parts) s.destroy();
    r.at.x = NaN;
    const pieces = underOf(this.map, this.season, r.key, r.x, r.y, r.width);
    r.pool = pieces.find((p) => p.pool) ?? null;
    if (r.pool) {
      let home = this.homes.get(r.home);
      if (!home) this.homes.set(r.home, (home = new Set()));
      home.add(r);
      this.touch(r);
    }
    r.parts = pieces
      .filter((p) => !p.pool)
      .map((piece) => {
        const f = this.atlas.get(piece.key),
          s = standing(f);
        s.cullable = true;
        s.eventMode = 'none';
        s.scale.set(piece.sx, piece.sy);
        s.alpha = piece.alpha;
        (piece.flat ? this.ground : this.objects).addChild(s);
        setOwnTint(s, piece.tint);
        return { s, piece };
      });
    // hidden again at once if what it belongs to is
    r.shown = true;
    this.showParts(r);
    this.follow(r);
  }
  private follow(r: Rooted) {
    const { of } = r,
      shown = of.visible && of.renderable && of.parent === this.objects;
    if (of.x !== r.at.x || of.y !== r.at.y) {
      r.at.x = of.x;
      r.at.y = of.y;
      for (const { s, piece } of r.parts) {
        s.position.set(Math.round(of.x + piece.dx), Math.round(of.y + piece.dy));
        if (!piece.flat) s.zIndex = of.zIndex + 0.3;
      }
    }
    if (shown === r.shown) return;
    r.shown = shown;
    this.touch(r);
    this.showParts(r);
  }
  private showParts(r: Rooted) {
    for (const { s } of r.parts) s.visible = r.shown && !this.far;
  }
  /** From far off a tree's blades are a few pixels: a thousand of them are left out of the picture. */
  setZoom(zoom: number) {
    const far = zoom < FAR_SWAY;
    if (far === this.far) return;
    this.far = far;
    for (const r of this.list) this.showParts(r);
  }

  /**
   * Once a frame: a part of the list in turn, all of it in `ROUND` frames. A tree seldom goes, and a
   * quarter of a second more of its shade is not seen; thousands of them asked every frame were.
   */
  update() {
    const { list } = this;
    for (let n = Math.ceil(list.length / ROUND); n > 0 && list.length; n--) {
      if (this.next >= list.length) this.next = 0;
      const r = list[this.next];
      if (r.of.destroyed) {
        for (const { s } of r.parts) s.destroy();
        this.touch(r);
        this.homes.get(r.home)?.delete(r);
        list[this.next] = list[list.length - 1];
        list.pop();
      } else {
        this.follow(r);
        this.next++;
      }
    }
    if (!this.changed.size || ++this.waited < ROUND) return;
    this.waited = 0;
    // a pool reaches over the border of its chunk: those beside it are looked at too
    const tiles = new Set<number>();
    for (const home of this.changed)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) tiles.add(home + dy * 4096 + dx);
    this.changed.clear();
    for (const k of tiles) {
      const cx = ((k + 2048) % 4096) - 2048;
      this.repaint(cx * CHUNK, ((k - cx) / 4096) * CHUNK);
    }
  }

  setSeason(season: Season) {
    if (season === this.season) return;
    this.season = season;
    for (const r of this.list) if (!r.of.destroyed) this.make(r);
  }
}
