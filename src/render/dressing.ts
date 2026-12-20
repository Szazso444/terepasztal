import { Container, Sprite } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld, HALF_W, HALF_H } from '../engine/iso';
import type { GameMap } from '../world/tiles';
import { setOwnTint } from './atmosphere';
import { SHADOW_FRAME, dressingKey } from './dressingKit';
import {
  CHUNK,
  clearingOf,
  showable,
  planAll,
  planPaths,
  type DressingSite,
  type DynamicEnv,
  type Piece,
} from './dressingRules';

/** The renderer's side of the dressing: what it lends and what it is told (`WorldRenderer`). */
export interface DressingHost {
  atlas: AtlasRegistry;
  map: GameMap;
  /** the depth-sorted layer of standing things; it carries the night and weather colour */
  objects: Container;
  /** a flat layer under the track, below the night overlay; the dressing adds its own children */
  ground: Container;
  /** the places that are dressed, as the game has them now */
  sites(): readonly DressingSite[];
  /** what has been built or drawn since the map was made */
  env(): DynamicEnv;
  /** world px of the top of tile (x, y) (fractions are read on their tile) */
  surface(x: number, y: number): { x: number; y: number };
  tints(): { ground: number; props: number };
  /** what grows on tile (x, y) is looked at again: the dressing covers it or has left it */
  regrow(x: number, y: number): void;
}

const chunkKey = (cx: number, cy: number) => cy * 100003 + cx;

interface Built {
  sprites: Sprite[];
  dirty: boolean;
  seen: number;
}

/**
 * Terrain dressing at draw time: fences, hedges, walls, paths, crops, hay and goods round the places
 * the player has built. It reads the game and writes nothing back: no piece is in the save, takes a
 * click or a hover, or has any say in whether something can be placed. A piece shows only while all
 * the tiles it needs are free (`dynamicBlock`); a tile that is built on loses its pieces on the next
 * `update`, and gets them back if the work goes. Pieces are made per chunk of 8 x 8 tiles, and only
 * for chunks near the view.
 */
export class Dressing {
  /** the dev switch: off, nothing is drawn (`?dressing=off`, or set it on the world's handle) */
  private on = true;
  private readonly flat = new Container();
  private readonly shadows = new Container();
  private chunks = new Map<number, Built>();
  private plans: Map<string, Piece[]> | null = null;
  private pathPieces: Piece[] | null = null;
  /** the places as last read, and what told them apart */
  private last: readonly DressingSite[] = [];
  private signature = '';
  /** tiles under a path, crop or patch (no scatter there), and tiles cleared of trees */
  private flatTiles = new Set<number>();
  private clearedTiles = new Set<number>();
  private frame = 0;
  private tint = { ground: 0xffffff, props: 0xffffff };
  /** counts for the measurements: sprites alive, chunks built */
  readonly stats = { sprites: 0, chunks: 0, pieces: 0 };

  constructor(private readonly host: DressingHost) {
    this.flat.label = 'dressing-flat';
    this.shadows.label = 'dressing-shadows';
    this.flat.eventMode = this.shadows.eventMode = 'none';
    host.ground.addChild(this.flat, this.shadows);
    this.tint = host.tints();
  }

  get enabled() {
    return this.on;
  }
  set enabled(v: boolean) {
    if (v === this.on) return;
    this.on = v;
    if (!v) this.clear();
    this.signature = '';
    this.claim([]);
  }

  /** Whether a flat piece lies on the tile, so nothing scattered grows through it. */
  covers(x: number, y: number) {
    return this.flatTiles.has(y * this.host.map.w + x);
  }

  /** Whether the tile's trees are felled for a lumber camp's clearing. */
  clears(x: number, y: number) {
    return this.clearedTiles.has(y * this.host.map.w + x);
  }

  /** Notes which tiles the plans take, and has those that changed grown again. */
  private claim(sites: readonly DressingSite[]) {
    const { map } = this.host,
      flat = new Set<number>(),
      cleared = new Set<number>(),
      inside = (x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
    if (this.on) {
      for (const p of [...[...this.planned(sites).values()].flat(), ...this.paths(sites)])
        if (p.layer === 'ground') for (const t of p.tiles) flat.add(t.y * map.w + t.x);
      for (const s of sites)
        for (const t of clearingOf(s)) if (inside(t.x, t.y)) cleared.add(t.y * map.w + t.x);
    }
    const changed = new Set<number>();
    for (const [was, now] of [
      [this.flatTiles, flat],
      [this.clearedTiles, cleared],
    ]) {
      for (const i of was) if (!now.has(i)) changed.add(i);
      for (const i of now) if (!was.has(i)) changed.add(i);
    }
    this.flatTiles = flat;
    this.clearedTiles = cleared;
    for (const i of changed) this.host.regrow(i % map.w, Math.floor(i / map.w));
  }

  /** All the pieces of every place near enough to matter, planned once per change of places. */
  private planned(sites: readonly DressingSite[]) {
    return (this.plans ??= planAll(this.host, sites));
  }

  private paths(sites: readonly DressingSite[]) {
    return (this.pathPieces ??= planPaths(this.host, sites, this.planned(sites)));
  }

  private checkSites(): readonly DressingSite[] {
    const sites = (this.last = this.host.sites());
    let sig = '';
    for (const s of sites) sig += `${s.key}/${s.street?.side}${s.platform?.side};`;
    if (sig !== this.signature) {
      this.signature = sig;
      this.plans = null;
      this.pathPieces = null;
      for (const b of this.chunks.values()) b.dirty = true;
      this.claim(sites);
    }
    return sites;
  }

  /** Something near (x, y) was built, cleared or changed: the pieces there are looked at again. */
  touch(x: number, y: number, radius = 0) {
    const r = radius + 1;
    for (let cy = Math.floor((y - r) / CHUNK); cy <= Math.floor((y + r) / CHUNK); cy++)
      for (let cx = Math.floor((x - r) / CHUNK); cx <= Math.floor((x + r) / CHUNK); cx++) {
        const b = this.chunks.get(chunkKey(cx, cy));
        if (b) b.dirty = true;
      }
  }

  /** Everything is looked at again (ground moved, a setting changed). */
  touchAll() {
    for (const b of this.chunks.values()) b.dirty = true;
  }

  /** The season and weather colour of the ground and of the things that stand on it. */
  setTint(ground: number, props: number) {
    this.tint = { ground, props };
    for (const s of this.flat.children) (s as Sprite).tint = ground;
    for (const s of this.shadows.children) (s as Sprite).tint = ground;
    for (const b of this.chunks.values())
      for (const s of b.sprites) if (s.parent === this.host.objects) setOwnTint(s, props);
  }

  /** Once a frame: builds the chunks in view that are not built, and mends those touched. */
  update(view: { x: number; y: number; w: number; h: number } | null) {
    if (!this.on || !view) return;
    const { map } = this.host;
    this.frame++;
    // the places are read twice a second: they change when something is built
    const sites = this.frame % 30 === 1 || !this.signature ? this.checkSites() : this.last;
    // the tile box of the view, a chunk of margin
    const pad = 3 * HALF_W,
      u0 = (view.x - pad) / HALF_W,
      u1 = (view.x + view.w + pad) / HALF_W,
      s0 = (view.y - pad) / HALF_H,
      s1 = (view.y + view.h + pad) / HALF_H,
      // tile centre (x, y): u = x - y, s = x + y; the box of the visible diamond
      xMin = Math.floor((s0 + u0) / 2),
      xMax = Math.ceil((s1 + u1) / 2),
      yMin = Math.floor((s0 - u1) / 2),
      yMax = Math.ceil((s1 - u0) / 2);
    const cx0 = Math.max(0, Math.floor(xMin / CHUNK)),
      cx1 = Math.min(Math.floor((map.w - 1) / CHUNK), Math.floor(xMax / CHUNK)),
      cy0 = Math.max(0, Math.floor(yMin / CHUNK)),
      cy1 = Math.min(Math.floor((map.h - 1) / CHUNK), Math.floor(yMax / CHUNK));
    let budget = 6;
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        // a chunk is shown only where the view really reaches it, not by its bounding box
        const x = cx * CHUNK + CHUNK / 2,
          y = cy * CHUNK + CHUNK / 2,
          u = x - y,
          s = x + y,
          reach = CHUNK * 1.2;
        if (u < u0 - reach || u > u1 + reach || s < s0 - reach || s > s1 + reach) continue;
        const key = chunkKey(cx, cy);
        let b = this.chunks.get(key);
        if (b) b.seen = this.frame;
        if (b && !b.dirty) continue;
        if (budget <= 0) continue;
        b ??= { sprites: [], dirty: true, seen: this.frame };
        this.chunks.set(key, b);
        // an empty chunk costs nothing; the frame's budget is for those that make sprites
        if (this.build(cx, cy, b, sites) > 0) budget--;
      }
    // chunks long out of view are given up
    if (this.frame % 120 === 0)
      for (const [key, b] of this.chunks)
        if (this.frame - b.seen > 240) {
          this.drop(b);
          this.chunks.delete(key);
        }
    let n = 0;
    for (const b of this.chunks.values()) n += b.sprites.length;
    this.stats.sprites = n;
    this.stats.chunks = this.chunks.size;
  }

  private drop(b: Built) {
    for (const s of b.sprites) if (!s.destroyed) s.destroy();
    b.sprites = [];
  }

  private clear() {
    for (const b of this.chunks.values()) this.drop(b);
    this.chunks.clear();
    this.stats.sprites = this.stats.chunks = this.stats.pieces = 0;
  }

  private build(cx: number, cy: number, b: Built, sites: readonly DressingSite[]): number {
    this.drop(b);
    b.dirty = false;
    const { map, atlas } = this.host,
      env = this.host.env(),
      x0 = cx * CHUNK,
      y0 = cy * CHUNK,
      reach = 10;
    const near: Piece[] = [];
    for (const s of sites)
      if (
        s.x + s.w + reach > x0 &&
        s.x - reach < x0 + CHUNK &&
        s.y + s.h + reach > y0 &&
        s.y - reach < y0 + CHUNK
      )
        near.push(...(this.planned(sites).get(s.key) ?? []));
    near.push(...this.paths(sites));
    const mine = near
      .filter(
        (p) =>
          Math.floor(Math.round(p.tx) / CHUNK) === cx &&
          Math.floor(Math.round(p.ty) / CHUNK) === cy,
      )
      .sort((p, q) => (p.id < q.id ? -1 : 1));
    const flatTaken = new Set<string>(),
      standTaken = new Set<string>();
    this.stats.pieces = mine.length;
    for (const p of mine) {
      const key = p.frame;
      if (!atlas.has(key)) continue;
      // one flat piece and one single per tile; run segments are told apart by their position
      const spot =
        p.tiles.map((t) => `${t.x},${t.y}`).join('|') +
        '/' +
        p.tx.toFixed(2) +
        ',' +
        p.ty.toFixed(2);
      const taken = p.layer === 'ground' ? flatTaken : standTaken;
      if (taken.has(spot)) continue;
      taken.add(spot);
      if (!showable(map, env, p)) continue;
      b.sprites.push(...this.show(p, key));
    }
    return b.sprites.length;
  }

  private show(p: Piece, key: string): Sprite[] {
    const { atlas, objects } = this.host,
      f = atlas.get(key),
      s = new Sprite(f.texture),
      out: Sprite[] = [s];
    s.anchor.set(f.anchorX, f.anchorY);
    s.eventMode = 'none';
    s.cullable = true;
    const here = tileToWorld(p.tx, p.ty),
      lift =
        this.host.surface(Math.round(p.tx), Math.round(p.ty)).y -
        tileToWorld(Math.round(p.tx), Math.round(p.ty)).y;
    s.position.set(Math.round(here.x), Math.round(here.y + lift));
    if (p.layer === 'ground') {
      s.tint = this.tint.ground;
      this.flat.addChild(s);
    } else {
      s.zIndex = p.depth;
      objects.addChild(s);
      setOwnTint(s, this.tint.props);
      if (p.shadow && atlas.has(dressingKey(SHADOW_FRAME))) {
        const sf = atlas.get(dressingKey(SHADOW_FRAME)),
          sh = new Sprite(sf.texture);
        sh.anchor.set(sf.anchorX, sf.anchorY);
        sh.scale.set(p.shadow / sf.w);
        sh.position.set(s.x + 1, s.y);
        sh.eventMode = 'none';
        sh.cullable = true;
        sh.tint = this.tint.ground;
        this.shadows.addChild(sh);
        out.push(sh);
      }
    }
    return out;
  }

  destroy() {
    this.clear();
    this.flat.destroy({ children: true });
    this.shadows.destroy({ children: true });
  }
}
