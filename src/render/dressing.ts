import { Container, Sprite, type Texture } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld, HALF_W, HALF_H } from '../engine/iso';
import type { GameMap } from '../world/tiles';
import { setOwnTint } from './atmosphere';
import { LAMP_HEIGHT, LANTERNS_AT, SHADOW_FRAME, dressingKey } from './dressingKit';
import type { YardStage } from './dressingStage';
import {
  CHUNK,
  clearingOf,
  showable,
  layoutAll,
  shownAll,
  pathCrossings,
  planCountry,
  planPaths,
  planVerges,
  type DressingSite,
  type DynamicEnv,
  type Piece,
  type PlanEnv,
} from './dressingRules';

/** How far from a place a rail or a road still changes what is planned round it (tiles). */
const RAIL_REACH = 12;
/** Seconds a piece that a new stage brings takes to come into sight. */
const FADE = 2;
/** A lamp's two lights at full night: the pool at its foot and the glow round its lantern. */
const POOL = { tint: 0xffa347, alpha: 0.46, scale: 0.95 },
  LANTERN = { tint: 0xffd27a, alpha: 0.9, scale: 0.3 };

/**
 * What a place's own shadow does to a standing piece that lies in it: the piece is drawn in the
 * depth-sorted layer, above the shadow on the ground (which a building casts at `SHADOW_REACH`
 * along the light, `LIGHT`: groundFit.ts), so it would stand lit in the shade. It takes this cool
 * tint over its own instead. The reach is in tiles, by the kind of place.
 */
const SHADE = 0xbcc6d8;
const SHADE_REACH: Record<string, number> = { house: 0.8, farm: 0.9 };
const SHADE_REACH_DEFAULT = 1;
/** The light, as groundFit.ts has it: tiles of shadow in y per tile in x. */
const LIGHT_Y = 0.3;

const channel = (a: number, b: number, shift: number) =>
  Math.round((((a >> shift) & 255) * ((b >> shift) & 255)) / 255);
/** Two colours multiplied channel by channel, as a tint does. */
const multiply = (a: number, b: number) =>
  (channel(a, b, 16) << 16) | (channel(a, b, 8) << 8) | channel(a, b, 0);

/**
 * Whether a point (tile coordinates) lies in the shadow a place throws: back along the light from
 * the point there is the place's footprint, within its reach.
 */
export function shadedBy(
  s: { kind: string; x: number; y: number; w: number; h: number },
  tx: number,
  ty: number,
) {
  const reach = SHADE_REACH[s.kind] ?? SHADE_REACH_DEFAULT;
  for (let t = 0.2; t <= reach + 1e-9; t += 0.2) {
    const x = tx - t,
      y = ty - t * LIGHT_Y;
    if (x > s.x - 0.5 && x < s.x + s.w - 0.5 && y > s.y - 0.5 && y < s.y + s.h - 0.5) return true;
  }
  return false;
}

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
  /**
   * The soft shadow a standing frame casts on the ground, as the buildings' do (groundFit.ts,
   * read from the picture's own pixels), anchored like the frame; null where it has none.
   */
  shadowOf?(frame: string): { texture: Texture; anchorX: number; anchorY: number } | null;
  /** the axis a path crosses the rail on tile (x, y) as a level crossing, or null */
  crossAxis?(x: number, y: number): 'x' | 'y' | null;
  /** the additive layer over the night overlay, where the lamps' light goes */
  lights?: Container;
  /** the tiles a dressing path crosses a rail on, with its axis there: the deck goes over the rail */
  setCrossings?(tiles: ReadonlyMap<number, 'x' | 'y'>): void;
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
  /** every place's pieces at all stages, and those it shows now */
  private layout: Map<string, Piece[]> | null = null;
  private plans: Map<string, Piece[]> | null = null;
  private pathPieces: Piece[] | null = null;
  private vergePieces: Piece[] | null = null;
  /** shows every place at one stage (for pictures and measurements) */
  stageOverride: YardStage | null = null;
  /** what the places showed before the last change, to fade in what a new stage brings */
  private shown = new Set<string>();
  private readonly fresh = new Map<string, number>();
  private readonly fading = new Map<Sprite, string>();
  private readonly lamps = new Map<Sprite, { alpha: number }>();
  private night = 0;
  private clock = 0;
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
      for (const p of [
        ...[...this.planned(sites).values()].flat(),
        ...this.paths(sites),
        ...this.verges(sites),
      ])
        // the things of the countryside want their spot free as well: no stones round a jetty
        if (p.layer === 'ground' || p.site === 'country')
          for (const t of p.tiles) flat.add(t.y * map.w + t.x);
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

  /** What planning reads: the map, and the rails the player has laid (paths keep off them). */
  private planEnv(): PlanEnv {
    const { map } = this.host,
      track = this.host.env().track;
    return {
      map,
      track: track && ((x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h && !!track(x, y)),
      crossAxis: this.host.crossAxis,
      road: this.roadOn(),
    };
  }

  private roadOn() {
    const { map } = this.host,
      road = this.host.env().road;
    return (
      road && ((x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h && !!road(x, y))
    );
  }

  /** What every place shows, planned once per change of places or of their stages. */
  private planned(sites: readonly DressingSite[]) {
    if (!this.plans) {
      const layout = (this.layout = layoutAll(this.planEnv(), sites));
      this.plans = shownAll(layout, sites);
    }
    return this.plans;
  }

  /** What stands along the lanes and out in the country. */
  private verges(sites: readonly DressingSite[]) {
    if (!this.vergePieces) {
      this.planned(sites);
      const env = this.planEnv(),
        verges = planVerges(env, sites, this.layout!);
      this.vergePieces = [
        ...verges,
        ...planCountry(env, sites, [...this.layout!.values(), this.paths(sites), verges]),
      ];
    }
    return this.vergePieces;
  }

  private paths(sites: readonly DressingSite[]) {
    if (!this.pathPieces) {
      const env = this.planEnv();
      this.planned(sites);
      // round everything a place may ever hold, so a path does not move as a yard grows
      this.pathPieces = planPaths(env, sites, this.layout!);
      const crossings = new Map<number, 'x' | 'y'>();
      if (env.track)
        for (const [k, axis] of pathCrossings(this.pathPieces, env.track)) {
          const [x, y] = k.split(',').map(Number);
          crossings.set(y * this.host.map.w + x, axis);
        }
      this.host.setCrossings?.(crossings);
    }
    return this.pathPieces;
  }

  /** The rails and roads round the places, as one number: when it moves they are planned again. */
  private workKey(sites: readonly DressingSite[]) {
    const { track, road } = this.host.env();
    if (!track && !road) return 0;
    const { map } = this.host,
      seen = new Set<number>();
    let h = 0;
    for (const s of sites)
      for (let y = Math.max(0, s.y - RAIL_REACH); y < Math.min(map.h, s.y + s.h + RAIL_REACH); y++)
        for (
          let x = Math.max(0, s.x - RAIL_REACH);
          x < Math.min(map.w, s.x + s.w + RAIL_REACH);
          x++
        ) {
          const i = y * map.w + x;
          if (seen.has(i)) continue;
          seen.add(i);
          const n = (track?.(x, y) ? 1 : 0) + (road?.(x, y) ? 2 : 0);
          if (n) h = (Math.imul(h, 31) + i * 4 + n) | 0;
        }
    return h;
  }

  private checkSites(): readonly DressingSite[] {
    const over = this.stageOverride,
      read = this.host.sites(),
      sites = (this.last = over === null ? read : read.map((s) => ({ ...s, stage: over })));
    let sig = '';
    for (const s of sites) sig += `${s.key}/${s.street?.side}${s.platform?.side}${s.stage ?? ''};`;
    sig += `|${this.workKey(sites)}`;
    if (sig !== this.signature) {
      // a game's first yards are simply there; what comes to a town that has some fades in
      const grown = this.shown.size > 0;
      this.signature = sig;
      this.plans = this.layout = null;
      this.pathPieces = this.vergePieces = null;
      for (const b of this.chunks.values()) b.dirty = true;
      this.claim(sites);
      this.noteFresh(sites, grown);
    }
    return sites;
  }

  /** What is new since the last plan fades in; the first plan of a game is simply there. */
  private noteFresh(sites: readonly DressingSite[], grown: boolean) {
    const now = new Set<string>();
    for (const p of [...[...this.planned(sites).values()].flat(), ...this.verges(sites)]) {
      const k = `${p.id}/${p.frame}`;
      now.add(k);
      if (grown && !this.shown.has(k)) this.fresh.set(k, this.clock);
    }
    this.shown = now;
  }

  /** Brings the new pieces into sight. */
  private fade() {
    for (const [s, k] of this.fading) {
      const since = this.fresh.get(k),
        t = since === undefined ? 1 : Math.min(1, (this.clock - since) / FADE);
      if (s.destroyed) this.fading.delete(s);
      else {
        s.alpha = t;
        if (t >= 1) {
          this.fading.delete(s);
          this.fresh.delete(k);
        }
      }
    }
  }

  /** The night, 0 day to 1 deep night: the lamps burn with it. */
  setNight(night: number) {
    if (night === this.night) return;
    this.night = night;
    for (const [s, k] of this.lamps) this.light(s, k);
  }

  private light(s: Sprite, k: { alpha: number }) {
    s.alpha = this.night * k.alpha;
    s.visible = this.night > 0.05;
  }

  /**
   * A lamp's lights: the pool in the additive layer on the ground, and the glow round each of its
   * lanterns, which stands with the lamp and is not darkened by the night (`emissive`,
   * atmosphere.ts).
   */
  private lampLights(p: Piece, x: number, y: number): Sprite[] {
    const { atlas, lights, objects } = this.host,
      name = p.frame.slice(p.frame.indexOf('/') + 1),
      height = LAMP_HEIGHT[name];
    if (!height || !lights || !atlas.has('fx/glow')) return [];
    const f = atlas.get('fx/glow'),
      make = (k: typeof POOL, px: number, py: number, into: Container) => {
        const s = new Sprite(f.texture);
        s.anchor.set(f.anchorX, f.anchorY);
        s.blendMode = 'add';
        s.tint = k.tint;
        s.eventMode = 'none';
        s.cullable = true;
        s.scale.set(k.scale);
        s.position.set(px, py);
        this.light(s, k);
        this.lamps.set(s, k);
        if (into === objects) {
          s.label = 'emissive';
          s.zIndex = p.depth + 0.01;
        }
        into.addChild(s);
        return s;
      };
    return [
      make(POOL, x, y, lights),
      ...(LANTERNS_AT[name] ?? [0]).map((dx) => make(LANTERN, x + dx, y - height, objects)),
    ];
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
      for (const s of b.sprites)
        if (s.parent === this.host.objects && s.label !== 'emissive')
          setOwnTint(s, this.propTint(s));
  }

  /** Once a frame: builds the chunks in view that are not built, and mends those touched. */
  update(view: { x: number; y: number; w: number; h: number } | null) {
    if (!this.on || !view) return;
    const { map } = this.host;
    this.frame++;
    this.clock += 1 / 60;
    if (this.fading.size) this.fade();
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

  /** Sprites standing in a place's own shadow (`shadedBy`). */
  private readonly shaded = new WeakSet<Sprite>();

  private inShade(p: Piece) {
    for (const s of this.last)
      if (
        p.tx > s.x - 1 &&
        p.tx < s.x + s.w + 2 &&
        p.ty > s.y - 1 &&
        p.ty < s.y + s.h + 2 &&
        shadedBy(s, p.tx, p.ty)
      )
        return true;
    return false;
  }

  /** The tint of a standing piece: the weather's, and the shade when it stands in one. */
  private propTint(s: Sprite) {
    return this.shaded.has(s) ? multiply(this.tint.props, SHADE) : this.tint.props;
  }

  private drop(b: Built) {
    for (const s of b.sprites) {
      this.lamps.delete(s);
      this.fading.delete(s);
      if (!s.destroyed) s.destroy();
    }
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
    near.push(...this.paths(sites), ...this.verges(sites));
    const mine = near
      .filter(
        (p) =>
          Math.floor(Math.round(p.tx) / CHUNK) === cx &&
          Math.floor(Math.round(p.ty) / CHUNK) === cy,
      )
      .sort((p, q) => Number(!!p.walk) - Number(!!q.walk) || (p.id < q.id ? -1 : 1));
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
        p.ty.toFixed(2) +
        (p.walk ? '/walk' : '');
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
    let sh: Sprite | null = null;
    if (p.layer === 'ground') {
      s.tint = this.tint.ground;
      this.flat.addChild(s);
    } else {
      s.zIndex = p.depth;
      objects.addChild(s);
      if (this.inShade(p)) this.shaded.add(s);
      setOwnTint(s, this.propTint(s));
      // the shadow it casts, from its own pixels as a building's is; a stand-in ellipse if it has none
      const cast = this.host.shadowOf?.(p.frame);
      if (cast) {
        sh = new Sprite(cast.texture);
        sh.anchor.set(cast.anchorX, cast.anchorY);
        sh.position.set(s.x, s.y);
      } else if (p.shadow && atlas.has(dressingKey(SHADOW_FRAME))) {
        const sf = atlas.get(dressingKey(SHADOW_FRAME));
        sh = new Sprite(sf.texture);
        sh.anchor.set(sf.anchorX, sf.anchorY);
        sh.scale.set(p.shadow / sf.w);
        sh.position.set(s.x + 1, s.y);
      }
      if (sh) {
        sh.eventMode = 'none';
        sh.cullable = true;
        sh.tint = this.tint.ground;
        this.shadows.addChild(sh);
        out.push(sh);
      }
      out.push(...this.lampLights(p, s.x, s.y));
    }
    const k = `${p.id}/${p.frame}`,
      since = this.fresh.get(k);
    // a new piece comes into sight together with its shadow
    if (since !== undefined)
      for (const one of sh ? [s, sh] : [s]) {
        one.alpha = Math.min(1, (this.clock - since) / FADE);
        this.fading.set(one, k);
      }
    return out;
  }

  destroy() {
    this.clear();
    this.flat.destroy({ children: true });
    this.shadows.destroy({ children: true });
  }
}
