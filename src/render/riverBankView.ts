/**
 * The sprites of the river banks (riverBank.ts), of open land (meadow.ts) and of islands and beaches
 * (isle.ts): stones and plants among the things that stand on the map, sorted by depth with them;
 * their foam and shadow lie on the ground under them. What goes
 * about on the water, and the lighthouse, is drawn by boatView.ts.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { depthKey } from '../engine/iso';
import { Floaters, floats } from './boatView';
import { seaCovers } from './edgeCoast';
import { clearOfSpots, FAR_ISLE, isleFor, LOW_ISLE, onIsle, type IslePiece } from './isle';
import { meadowFor, WILD_PLANTS } from './meadow';
import { bankFor, type BankContext, type BankPiece } from './riverBank';
import type { StandsInWater } from './water/parts';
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
  /** a beam or the like over the point: nothing stands there */
  hidden(x: number, y: number): boolean;
  /** a palm moves in the wind, and fades before a train, as the map's own trees do */
  sway?(s: Sprite, key: string): void;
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
  /** where it rides, if it rides the swell */
  rides: number | null;
  /** it stays in the far view */
  far: boolean;
}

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
};
/** How bright the two are at deep night. */
const GLOW = 0.95,
  POOL = 0.75;
const spritesOf = (p: Placed) => [p.body, p.shade, p.foam, p.under, p.glow, p.pool];
/** Seconds between two looks at the foam: it breathes very slowly. */
const FOAM_EVERY = 0.15;

export class RiverBanks {
  private readonly tiles = new Map<number, Placed[]>();
  private shown = true;
  private since = 0;
  /** the lanes of the harbours' boats the pieces were last hidden for */
  private lanes: ReadonlySet<number> | null = null;
  private night = 0;

  /** what goes about on the water */
  readonly floaters: Floaters;

  /** What stands in the water with foam round it, and the harbours' piles, for the water's shader. */
  readonly standing: StandsInWater[] = [];
  /** Changes when `standing` does. */
  standingVersion = 0;
  private stands = false;
  private piles: readonly StandsInWater[] = [];

  constructor(private readonly host: BankHost) {
    const { context } = host;
    this.floaters = new Floaters({
      atlas: host.atlas,
      map: host.map,
      objects: host.objects,
      ground: host.ground,
      lights: host.lights,
      surface: host.surface,
      tint: host.tint,
      clear: (x, y) =>
        host.revealed(x, y) &&
        !context.occupied(x, y) &&
        !context.deck(x, y) &&
        !host.hidden(x, y) &&
        !seaCovers(x, y, host.map.w, host.map.h),
      lies: (i) => {
        if (host.map.terrain[i] !== Terrain.Water) return null;
        const list = this.tiles.get(i);
        if (!list) return null;
        return list.every((p) => p.loose) ? 'loose' : 'fixed';
      },
    });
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
    for (const list of this.tiles.values())
      for (const p of list)
        if (p.foam)
          this.standing.push({ x: p.x, y: p.y, r: STONE_FOOT[p.id] ?? 0.16, kind: 'stone' });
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

  drop(i: number) {
    if (this.tiles.has(i)) this.stands = false;
    for (const p of this.tiles.get(i) ?? []) for (const s of spritesOf(p)) s?.destroy();
    this.tiles.delete(i);
    this.floaters.drop(i);
  }

  build(x: number, y: number) {
    const { map } = this.host;
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return;
    const i = y * map.w + x;
    this.drop(i);
    if (!this.ready) return;
    if (map.terrain[i] === Terrain.Water) this.floaters.invalidate();
    const placed: Placed[] = [];
    const { context } = this.host;
    // an island's stones are its own (isle.ts), where its pictures are there
    const isle = this.host.atlas.has('isle/hut');
    for (const piece of [
      ...(isle && onIsle(map, x, y)
        ? []
        : bankFor(map, x, y, context).filter((p) => !isle || clearOfSpots(map, p))),
      ...meadowFor(map, x, y, context),
      ...(isle ? isleFor(map, x, y, context) : []),
      ...waterLifeFor(map, x, y, context),
    ]) {
      if (this.host.hidden(piece.x, piece.y) || seaCovers(piece.x, piece.y, map.w, map.h)) continue;
      if (floats(piece.id)) this.floaters.add(i, piece);
      else placed.push(this.place(piece));
    }
    if (placed.length) {
      this.tiles.set(i, placed);
      this.stands = false;
    }
  }

  private sprite(key: string, at: { x: number; y: number }, parent: Container) {
    if (!this.host.atlas.has(key)) return null;
    const f = this.host.atlas.get(key);
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    s.position.set(Math.round(at.x), Math.round(at.y));
    s.cullable = true;
    s.visible = this.shown;
    parent.addChild(s);
    return s;
  }

  private place(piece: BankPiece & Partial<IslePiece>): Placed {
    const { host } = this,
      at = host.surface(piece.x, piece.y);
    const key = piece.id.includes('/') ? piece.id : `banks/${piece.id}`;
    const under = piece.foam ? this.sprite(`${key}_under`, at, host.ground) : null;
    const shade = under ? null : this.sprite(`${key}_shade`, at, host.ground);
    const foam = piece.foam ? this.sprite(`${key}_foam`, at, host.ground) : null;
    // a low plant behind the rails lies on the ground: a long wagon is sorted by its middle, and the
    // plants beside its front half would be drawn over it
    const low =
      piece.flat ||
      ((WILD_PLANTS.has(piece.id) || LOW_ISLE.has(key)) && host.behindRails(piece.x, piece.y));
    const body = piece.shadow ? null : this.sprite(key, at, low ? host.ground : host.objects);
    if (body) {
      body.zIndex = depthKey(piece.x, piece.y, 10);
      body.tint = host.tint();
      if (piece.flip) body.scale.x = -1;
    }
    for (const s of [body, shade, foam, under])
      if (s && piece.size) s.scale.set(s.scale.x * piece.size, piece.size);
    if (body && key.startsWith('isle/palm')) host.sway?.(body, key);
    const far = FAR_ISLE.test(key);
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
    const afloat = AFLOAT.has(piece.id);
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
      far,
    };
  }

  setTint(tint: number) {
    for (const list of this.tiles.values()) for (const p of list) if (p.body) p.body.tint = tint;
    this.floaters.setTint(tint);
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
   * `near` false (the far view) hides all but an island's palms and stones; with `moving` the foam breathes, else it lies
   * still. What lies loose on the water a harbour's boats sail is not shown.
   */
  update(dt: number, clock: number, near: boolean, moving: boolean) {
    this.listStanding();
    const turned = near !== this.shown || this.lanes !== this.floaters.lanes;
    this.shown = near;
    this.lanes = this.floaters.lanes;
    this.since += dt;
    if (!turned && (!near || this.since < FOAM_EVERY)) return;
    this.since = 0;
    for (const [i, list] of this.tiles)
      for (const p of list) {
        if (turned)
          for (const s of spritesOf(p))
            if (s) s.visible = (near || (p.far && s !== p.foam)) && !(p.loose && this.lanes.has(i));
        if (p.foam) p.foam.alpha = moving ? 0.8 + 0.2 * Math.sin(clock * 1.1 + p.phase) : 0.9;
        if (p.rides !== null && p.body)
          p.body.y = p.rides + (moving ? 0.7 * Math.sin(clock * 1.4 + p.phase) : 0);
      }
  }
}
