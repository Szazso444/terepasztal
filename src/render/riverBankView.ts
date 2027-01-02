/**
 * The sprites of the river banks (riverBank.ts), of open land (land/places.ts) and of islands and beaches
 * (isle.ts): stones and plants among the things that stand on the map, sorted by depth with them;
 * their foam and shadow lie on the ground under them. What goes
 * about on the water, and the lighthouse, is drawn by boatView.ts.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { depthKey } from '../engine/iso';
import { standing } from './cutout';
import { isTree } from './assetScale';
import { Floaters, floats, type FloatHost } from './boatView';
import { seaCovers } from './edgeCoast';
import {
  clearOfSpots,
  FAR_ISLE,
  hasOwnRocks,
  ISLE_SPRAYED,
  isleFor,
  LOW_ISLE,
  onIsle,
  type IslePiece,
} from './isle';
import { coldTint, overTint } from './land/coldAir';
import { FAR_LAND, LOW_LAND, bookAt, placesFor } from './land/places';
import { wetAt, wetFooted, wetRound } from './land/wells';
import { cragsNear } from './land/crags';
import { bankFor, type BankContext, type BankPiece } from './riverBank';
import type { StandsInWater } from './water/parts';
import { seaRocksFor, SPRAYED, SUNKEN } from './seaRocks';
import { Spray } from './spray';
import isleFeet from './water/isleFeet.json';
import feet from './water/stoneFeet.json';
import { AFLOAT, waterLifeFor } from './waterLife';
import { Terrain, type GameMap } from '../world/tiles';

export interface BankHost {
  atlas: AtlasRegistry;
  map: GameMap;
  /** where standing things go (sorted by depth) */
  objects: Container;
  /** the ground layer the foam and the shadows lie on */
  ground: Container;
  /** the additive layer the boats' lanterns shine into */
  lights: Container;
  context: BankContext;
  /** the tile is in sight */
  revealed(x: number, y: number): boolean;
  surface(x: number, y: number): { x: number; y: number };
  tint(): number;
  /** rails run just in front of the point, on the camera's side */
  behindRails(x: number, y: number): boolean;
  /** the water's shader draws the foam round the stones, so they bring none of their own */
  foams(): boolean;
  /** a beam or the like over the point: nothing stands there */
  hidden(x: number, y: number): boolean;
  /** the water's shader draws, with its picture of the shore (waterMesh.ts) */
  shaded?(): ReturnType<FloatHost['shaded']>;
  /** the water of tile (x, y) is closed by ice, and the frost it was last asked in (boatView.ts) */
  iced?(x: number, y: number): boolean;
  frost?(): number;
  /** a plant of this name, drawn with picture `key`, that the wind may move (treeSway.ts) */
  sway?(s: Sprite, kind: string, key: string): void;
  /** gives picture `key` with its foot at (x, y) the shade and the grass at its foot (land/under.ts) */
  under?(s: Sprite, key: string, x: number, y: number): void;
  /** gives a standing piece, `own` its tint, to the ground's painter: true if it may take it (land/lowPlants.ts) */
  low?(s: Sprite, key: string, x: number, y: number, own: number): boolean;
  /** tells it of one it may not take */
  tall?(s: Sprite, x: number, y: number): void;
}

interface Placed {
  x: number;
  y: number;
  id: string;
  /** null: the shadow alone, of a palm the map draws */
  body: Sprite | null;
  shade: Sprite | null;
  foam: Sprite | null;
  /** its foot under the water (isle.ts) */
  under: Sprite | null;
  /** what it burns at night: the glow of the flame, and the light round it on the ground */
  glow: Sprite | null;
  pool: Sprite | null;
  phase: number;
  /** it gives way to a harbour's boats: pads and what rides the swell */
  loose: boolean;
  /** the ice holds it */
  held: boolean;
  /** where it rides, if it rides the swell */
  rides: number | null;
  /** it stays in the far view */
  far: boolean;
  /** it lies below the water: a boat sails over it */
  sunken: boolean;
  /** what the water's shader is told of it */
  stands: StandsInWater | null;
  /** a tint of its own under the season's: the cold country's stones */
  own: number;
}

const FEET: Readonly<Record<string, readonly number[]>> = { ...feet, ...isleFeet };
/** How much of a stone shows below the water, over the water's own drawing. */
const UNDER = 0.5,
  ISLE_UNDER = 0.8;
/** The foot of a stone drawn `scale` of its picture, and turned about if that is. */
const footAt = (foot: readonly number[], scale: number, turned: boolean) =>
  // turned about on the screen, x and y change places
  foot.map((_, k) => foot[turned ? k ^ 1 : k] * scale);

/** What stands over still water on posts or lies in it: its reflection is there wherever its middle is wet. */
const AFLOAT_ON = /^land_swamp\/(hut|walk|boat)/,
  /** and what has a ripple round it, where the water goes on round it */
  RINGED = /^land_swamp\/(alder|cypress|deadtree|stump|boat)/;

/** Half the footing of a stone at the waterline, in tiles, by picture; the others are small ones. */
const STONE_FOOT: Readonly<Record<string, number>> = {
  rock_s: 0.1,
  pebbles: 0.1,
  boulder: 0.14,
  cluster: 0.22,
  rock_l: 0.22,
  outcrop: 0.26,
  ledge: 0.26,
  slab: 0.2,
  'isle/reef_x': 0.36,
  'isle/reef_y': 0.36,
  'isle/crag': 0.34,
  'isle/shelf': 0.36,
  'isle/boulders': 0.28,
  'isle/leaning': 0.24,
  'isle/skerry': 0.3,
  'isle/twins': 0.24,
  'isle/mossy': 0.3,
};
/**
 * What burns at night on an island, a fire and the lantern at a hut's door: where from its foot
 * (world px), its colour, the size of the flame's own glow and of the light it throws round it.
 */
const BURNS: Readonly<
  Record<string, { x: number; y: number; tint: number; glow: number; pool: number }>
> = {
  'isle/fire': { x: 0, y: -3, tint: 0xff9a3c, glow: 0.42, pool: 2 },
  'isle/hut': { x: 3, y: 9, tint: 0xffc36a, glow: 0.24, pool: 1.2 },
  // the marsh hut's window and the lantern by a plank walk
  'land_swamp/hut': { x: 8, y: -18, tint: 0xffb45a, glow: 0.26, pool: 0.4 },
  'land_swamp/lantern': { x: -3.4, y: -16.5, tint: 0xffb45a, glow: 0.24, pool: 0.35 },
  // the window of the trapper's hut
  'land_taiga/hut': { x: -14, y: -4, tint: 0xffb45a, glow: 0.3, pool: 1.5 },
  // the window of the forester's hut, and the mouth of the charcoal kiln
  'land_forest/hut': { x: 11, y: -11, tint: 0xffc36a, glow: 0.3, pool: 1.7 },
  'land_forest/kiln': { x: -10, y: -2, tint: 0xff8a3a, glow: 0.3, pool: 1.5 },
  'land_stone/stone_hut': { x: -9, y: -7, tint: 0xffc36a, glow: 0.2, pool: 1 },
  'land_stone/adit': { x: 1, y: -12, tint: 0xffb257, glow: 0.2, pool: 0.9 },
};
/** How bright the two are at deep night. */
const GLOW = 0.95,
  POOL = 0.75;
/** What has a pool of shade in the grass (land/under.ts) in the place of a shadow of its own. */
const POOLED =
  /^land_(plains\/lime|forest\/(oak|beech|birch|maple)|taiga\/(spruce|larch|deadtree|scratched|boulders|slab_|root_plate|birch|bilberry|cloudberry|heather|lichen|hummock|cotton|log_))/;
const spritesOf = (p: Placed) => [p.body, p.shade, p.foam, p.under, p.glow, p.pool];
/** What takes more room than its foot: a yard keeps well off it. */
const BULKY = /^isle\/(hut|shelter|wreck|boat|boat_over|nets)$/;
/** How far from what is built a place may have to give way: its own reach and its clear ground, tiles. */
const CLEARS = 6;
/** Seconds between two looks at the foam: it breathes very slowly. */
const FOAM_EVERY = 0.15;

export class RiverBanks {
  private readonly tiles = new Map<number, Placed[]>();
  private shown = true;
  private since = 0;
  /** the lanes of the harbours' boats the pieces were last hidden for */
  private lanes: ReadonlySet<number> | null = null;
  private night = 0;
  /** the frost the ice was last looked at in */
  private frost = 0;

  /** what goes about on the water */
  readonly floaters: Floaters;

  /** What stands in the water with foam round it, and the harbours' piles, for the water's shader. */
  readonly standing: StandsInWater[] = [];
  /** Changes when `standing` does. */
  standingVersion = 0;
  private stands = false;
  private piles: readonly StandsInWater[] = [];

  /** the bursts of spray where a wave meets a rock of the sea */
  private readonly spray: Spray;
  private foams: boolean;

  constructor(private readonly host: BankHost) {
    const { context } = host,
      clear = (x: number, y: number) =>
        host.revealed(x, y) &&
        !context.occupied(x, y) &&
        !context.deck(x, y) &&
        !host.hidden(x, y) &&
        !seaCovers(x, y, host.map.w, host.map.h);
    this.foams = host.foams();
    this.spray = new Spray(host.atlas, host.objects, host.surface);
    this.floaters = new Floaters({
      atlas: host.atlas,
      map: host.map,
      objects: host.objects,
      ground: host.ground,
      lights: host.lights,
      surface: host.surface,
      tint: host.tint,
      shaded: () => host.shaded?.() ?? null,
      iced: (x, y) => host.iced?.(x, y) ?? false,
      frost: () => host.frost?.() ?? 0,
      clear,
      free: (x, y, r) => this.free(x, y, r),
      lies: (i) => this.lies(i),
    });
  }

  /** What lies in the water of tile `i` (`FloatHost.lies`). */
  private lies(i: number): 'fixed' | 'loose' | null {
    if (this.host.map.terrain[i] !== Terrain.Water) return null;
    const list = this.tiles.get(i);
    if (!list || list.every((p) => p.sunken)) return null;
    return list.every((p) => p.loose || p.sunken) ? 'loose' : 'fixed';
  }
  /** Whether nothing of the shore that stays put stands within `r` tiles of (x, y). */
  private free(x: number, y: number, r: number) {
    const { map } = this.host;
    for (let ty = Math.round(y) - 1; ty <= Math.round(y) + 1; ty++)
      for (let tx = Math.round(x) - 1; tx <= Math.round(x) + 1; tx++) {
        const i = ty * map.w + tx;
        for (const p of this.tiles.get(i) ?? []) {
          if (LOW_ISLE.has(p.id) || LOW_ISLE.has(`banks/${p.id}`) || LOW_LAND.has(p.id)) continue;
          if (Math.hypot(p.x - x, p.y - y) < r + (BULKY.test(p.id) ? 0.55 : (p.stands?.r ?? 0.22)))
            return false;
        }
        for (const p of map.props.get(i) ?? [])
          if (isTree(p.kind) && Math.hypot(tx + p.ox - x, ty + p.oy - y) < r + 0.1) return false;
      }
    return true;
  }
  /** The tiles whose pieces gave way to the harbours, and the state of those they were laid for. */
  private held: { version: number; tiles: number[] } = { version: 0, tiles: [] };
  /** What stood where a jetty or a yard now is goes; it comes back when that goes. */
  private makeRoom() {
    const { held } = this.floaters,
      { w } = this.host.map;
    if (held.version === this.held.version) return;
    const now = [...held.heldTiles()].map((t) => t.y * w + t.x),
      again = new Set([...this.held.tiles, ...now]);
    this.held = { version: held.version, tiles: now };
    for (const i of again) this.build(i % w, Math.floor(i / w));
  }

  /** Whether the pictures are there; without them the shore keeps its tufts (scatter.ts). */
  get ready() {
    return this.host.atlas.has('banks/rock_s');
  }

  /** Brings `standing` up to date; cheap while nothing was built or cleared. */
  private listStanding() {
    const { piles } = this.floaters;
    if (this.stands && piles === this.piles) return;
    this.stands = true;
    this.piles = piles;
    this.standing.length = 0;
    const { w } = this.host.map,
      rocks: { x: number; y: number; high: number }[] = [];
    for (const list of this.tiles.values())
      for (const p of list) {
        if (p.stands) this.standing.push(p.stands);
        const high = SPRAYED[p.id] ?? ISLE_SPRAYED[p.id];
        if (high && p.body && p.stands?.foot && !this.iced(Math.round(p.y) * w + Math.round(p.x)))
          rocks.push({ x: p.x, y: p.y, high: high * p.body.scale.y });
      }
    this.spray.setRocks(rocks);
    this.standing.push(...piles);
    this.standingVersion++;
  }

  /** How many sprites are on the map, for the frame budget. */
  get count() {
    let n = this.floaters.count;
    for (const list of this.tiles.values())
      for (const p of list) for (const s of spritesOf(p)) if (s) n++;
    return n;
  }

  /** Where the pieces with this picture stand now, world px. */
  standingOf(id: string) {
    const out: { x: number; y: number }[] = [];
    for (const list of this.tiles.values())
      for (const p of list) if (p.id === id && p.body) out.push({ x: p.body.x, y: p.body.y });
    return out;
  }

  drop(i: number) {
    if (this.tiles.has(i)) this.stands = false;
    for (const p of this.tiles.get(i) ?? []) for (const s of spritesOf(p)) s?.destroy();
    this.tiles.delete(i);
    this.floaters.drop(i);
  }

  /**
   * Something was built or cleared on the tiles within `radius` of (x, y): the places and hedges round
   * it that keep clear ground about it are set out anew.
   */
  giveWay(x: number, y: number, radius: number) {
    const { map } = this.host,
      r = radius + CLEARS;
    for (let ty = Math.max(0, y - r); ty <= Math.min(map.h - 1, y + r); ty++)
      for (let tx = Math.max(0, x - r); tx <= Math.min(map.w - 1, x + r); tx++)
        this.crowded.add(ty * map.w + tx);
  }
  /** Tiles whose places may have to give way or may come back, looked at once a frame. */
  private readonly crowded = new Set<number>();
  private setAnew() {
    const { map } = this.host;
    for (const i of this.crowded) {
      const x = i % map.w,
        y = Math.floor(i / map.w);
      if (this.host.revealed(x, y) && (bookAt(map, x, y)?.clear || cragsNear(map, x, y)))
        this.build(x, y, map.props.has(i));
    }
    this.crowded.clear();
  }

  /** Whether snow lies: what it buries goes, and comes back with the thaw. */
  setSnow(lies: boolean) {
    if (lies === this.snowy) return;
    this.snowy = lies;
    const { w } = this.host.map;
    for (const [i, land] of [...this.buried]) this.build(i % w, Math.floor(i / w), land);
  }
  private snowy = false;
  /** the tiles with something snow buries, and how each was built */
  private readonly buried = new Map<number, boolean>();

  /** `land`: only what the open land has there, on a tile the map itself has something on. */
  build(x: number, y: number, land = false) {
    const { map } = this.host;
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return;
    const i = y * map.w + x;
    this.drop(i);
    if (!this.ready) return;
    if (map.terrain[i] === Terrain.Water) this.floaters.invalidate();
    this.buried.delete(i);
    const placed: Placed[] = [];
    const { context } = this.host;
    // an island's stones are its own (isle.ts), where its pictures are there
    const isle = this.host.atlas.has('isle/hut');
    for (const piece of land
      ? placesFor(map, x, y, context)
      : [
          ...(isle && onIsle(map, x, y)
            ? []
            : bankFor(map, x, y, context).filter((p) => !isle || clearOfSpots(map, p))),
          ...placesFor(map, x, y, context),
          ...(isle ? isleFor(map, x, y, context) : []),
          ...waterLifeFor(map, x, y, context),
          // one family of rock to a shore: an island and the spots on a beach have their own
          ...seaRocksFor(map, x, y, context).filter((p) => !isle || !hasOwnRocks(map, p)),
        ]) {
      if ('buried' in piece) {
        this.buried.set(i, land);
        if (this.snowy) continue;
      }
      if (this.host.hidden(piece.x, piece.y) || seaCovers(piece.x, piece.y, map.w, map.h)) continue;
      if (floats(piece.id)) this.floaters.add(i, piece);
      else if (!this.floaters.held.holds(piece.x, piece.y)) placed.push(this.place(piece));
    }
    if (placed.length) {
      this.tiles.set(i, placed);
      this.stands = false;
    }
  }

  /** A stone, a reed bed or a raft in the ice stands on the water of tile (x, y). */
  blocks(x: number, y: number) {
    const i = y * this.host.map.w + x;
    return this.lies(i) === 'fixed' || !!this.tiles.get(i)?.some((p) => p.rides !== null);
  }
  private iced(i: number) {
    const { w } = this.host.map;
    return this.host.iced?.(i % w, Math.floor(i / w)) ?? false;
  }
  private sprite(key: string, at: { x: number; y: number }, parent: Container, scale = 1) {
    if (!this.host.atlas.has(key)) return null;
    const f = this.host.atlas.get(key);
    const s = standing(f);
    s.position.set(Math.round(at.x), Math.round(at.y));
    if (scale !== 1) s.scale.set(scale);
    s.cullable = true;
    s.visible = this.shown;
    parent.addChild(s);
    return s;
  }

  /** The soft shadow under a thing of the `dressing` group, which has none in its picture. */
  private contact(key: string, at: { x: number; y: number }, ground: Container) {
    if (!key.startsWith('dressing/') || !this.host.atlas.has('dressing/shadow_soft')) return null;
    const wide =
      this.host.atlas.get(key).texture.width /
      this.host.atlas.get('dressing/shadow_soft').texture.width;
    return this.sprite('dressing/shadow_soft', at, ground, wide);
  }

  private place(piece: BankPiece & Partial<IslePiece>): Placed {
    const { host } = this,
      at = host.surface(piece.x, piece.y);
    const { atlas, ground } = host,
      { scale = 1, sheet = 'banks', id } = piece,
      sunken = SUNKEN.has(id),
      isle = id.startsWith('isle/'),
      // a stone of the banks that stands in water has a wet picture in the other group
      wet = piece.foam && !isle && sheet === 'banks' && atlas.has(`searocks/wet_${id}`),
      key = wet ? `searocks/wet_${id}` : id.includes('/') ? id : `${sheet}/${id}`,
      at0 = piece.foam ? FEET[wet ? `wet_${id}` : id] : undefined,
      foot = at0 && footAt(at0, scale, piece.flip === true);
    // an island's stone goes on under water only where there is water before it
    const wetFoot =
        atlas.has(`${key}_wet`) &&
        (AFLOAT_ON.test(key) ? wetAt : wetFooted)(host.map, piece.x, piece.y),
      ringed = wetFoot && RINGED.test(key) && wetRound(host.map, piece.x, piece.y, 0.45),
      under = wetFoot
        ? this.sprite(`${key}_wet`, at, ground, scale)
        : isle && !piece.foam
          ? null
          : this.sprite(`${key}_under`, at, ground, scale);
    const shade = under
      ? null
      : POOLED.test(key)
        ? null
        : (this.sprite(`${key}_shade`, at, ground, scale) ?? this.contact(key, at, ground));
    if (under) under.alpha = wetFoot ? 1 : isle ? ISLE_UNDER : UNDER;
    const foam =
      piece.foam && !(foot && host.foams())
        ? (this.sprite(`${key}_foam`, at, ground, scale) ??
          this.sprite(`banks/${id}_foam`, at, ground, scale))
        : ringed
          ? this.sprite('land_swamp/ripple', at, ground, scale)
          : null;
    // a low plant behind the rails lies on the ground: a long wagon is sorted by its middle, and the
    // plants beside its front half would be drawn over it
    const low =
      piece.flat ||
      ((LOW_LAND.has(key) || LOW_ISLE.has(key)) && host.behindRails(piece.x, piece.y));
    const own = coldTint(host.map, piece.x, piece.y, id);
    const body = piece.shadow
      ? null
      : this.sprite(key, at, low || sunken ? ground : host.objects, scale);
    if (body) {
      body.zIndex = depthKey(piece.x, piece.y, 10);
      body.tint = overTint(own, host.tint());
      body.alpha = piece.shows ?? 1;
    }
    if (piece.flip) for (const s of [body, foam, under]) if (s) s.scale.x *= -1;
    // what is low and still goes into the painted ground (land/lowPlants.ts), and the wind leaves it alone
    const still =
      !!body && !low && !sunken && !piece.foam && host.low?.(body, key, piece.x, piece.y, own);
    if (body && !still) {
      host.sway?.(body, id.startsWith('banks/') ? id.slice(6) : id, key);
      if (!low) host.tall?.(body, piece.x, piece.y);
    }
    if (body && !low) host.under?.(body, key, piece.x, piece.y);
    const far = FAR_ISLE.test(key) || FAR_LAND.test(key);
    for (const s of [body, shade, under]) if (s && far) s.visible = true;
    const burns = BURNS[key];
    const lit = burns && { x: at.x + burns.x, y: at.y + burns.y },
      glow = lit ? this.sprite('fx/glow', lit, host.objects) : null,
      pool = lit ? this.sprite('fx/glow', lit, host.lights) : null;
    if (glow && pool) {
      for (const s of [glow, pool]) {
        s.blendMode = 'add';
        s.tint = burns.tint;
      }
      // the flame itself is not darkened by the night
      glow.label = 'emissive';
      glow.zIndex = depthKey(piece.x, piece.y, 10.5);
      glow.scale.set(burns.glow);
      pool.scale.set(burns.pool);
      glow.alpha = this.night * GLOW;
      pool.alpha = this.night * POOL;
    }
    const { map } = this.host;
    const phase =
      hash2(
        Math.round((piece.x + map.originX) * 16),
        Math.round((piece.y + map.originY) * 16),
        map.seed + 2141,
      ) *
      Math.PI *
      2;
    // no two groups of sunken stones alike
    if (sunken && body && phase > Math.PI) body.scale.x *= -1;
    const afloat = AFLOAT.has(piece.id);
    const stands: StandsInWater | null = piece.foam
      ? {
          x: piece.x,
          y: piece.y,
          r: (STONE_FOOT[id] ?? 0.16) * scale,
          kind: 'stone',
          ...(foot && { foot }),
        }
      : null;
    return {
      x: piece.x,
      y: piece.y,
      id: piece.id,
      body,
      shade,
      foam,
      under,
      glow,
      pool,
      phase,
      loose: afloat || piece.id.startsWith('lilies'),
      rides: afloat && body ? body.y : null,
      held: false,
      far,
      sunken,
      stands,
      own,
    };
  }

  setTint(tint: number) {
    for (const list of this.tiles.values())
      for (const p of list) if (p.body) p.body.tint = overTint(p.own, tint);
    this.floaters.setTint(tint);
    this.spray.setTint(tint);
  }

  /** 0 by day to 1 at deep night: the boats' lanterns and the fires on the islands. */
  setNight(night: number) {
    this.floaters.setNight(night);
    if (night === this.night) return;
    this.night = night;
    for (const list of this.tiles.values())
      for (const p of list) {
        if (p.glow) p.glow.alpha = night * GLOW;
        if (p.pool) p.pool.alpha = night * POOL;
      }
  }

  /**
   * `near` false (the far view) hides all but an island's palms and stones; with `moving` the foam
   * breathes, else it lies still. What lies loose on the water a harbour's boats sail is not shown.
   */
  update(
    dt: number,
    clock: number,
    near: boolean,
    moving: boolean,
    view: { x: number; y: number; w: number; h: number } | null = null,
  ) {
    if (this.foams !== this.host.foams()) {
      // the shader went: the stones take their own foam again
      this.foams = !this.foams;
      const { w } = this.host.map;
      for (const i of [...this.tiles.keys()]) this.build(i % w, Math.floor(i / w));
    }
    this.makeRoom();
    if (this.crowded.size) this.setAnew();
    this.listStanding();
    this.spray.update(moving ? dt : 0, near && moving ? view : null);
    const frost = this.host.frost?.() ?? 0;
    const turned =
      near !== this.shown || this.lanes !== this.floaters.lanes || frost !== this.frost;
    if (frost !== this.frost) this.stands = false;
    this.frost = frost;
    this.shown = near;
    this.lanes = this.floaters.lanes;
    this.since += dt;
    if (!turned && (!near || this.since < FOAM_EVERY)) return;
    this.since = 0;
    for (const [i, list] of this.tiles)
      for (const p of list) {
        if (turned) {
          // pads and sunken stones lie under the ice, and so does the foot of a stone that stands
          // out of it; a raft is held in it
          const iced =
              ((p.loose || p.sunken || p.under !== null) && this.iced(i)) ||
              // the marsh's own water shows nothing once it is ice
              (p.id.startsWith('land_swamp/') && frost > 0.35),
            gone =
              (iced && (p.sunken || (p.loose && p.rides === null))) ||
              (p.loose && this.lanes.has(i));
          p.held = iced;
          for (const s of spritesOf(p))
            if (s)
              s.visible = (near || (p.far && s !== p.foam)) && !gone && !(iced && s === p.under);
        }
        if (p.foam) p.foam.alpha = moving ? 0.8 + 0.2 * Math.sin(clock * 1.1 + p.phase) : 0.9;
        if (p.rides !== null && p.body)
          p.body.y = p.rides + (moving && !p.held ? 0.7 * Math.sin(clock * 1.4 + p.phase) : 0);
      }
  }
}
