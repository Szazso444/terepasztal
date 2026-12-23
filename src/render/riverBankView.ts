/**
 * The sprites of the river banks (riverBank.ts): stones and plants among the things that stand on
 * the map, sorted by depth with them; their foam and shadow lie on the ground under them. What goes
 * about on the water, and the lighthouse, is drawn by boatView.ts.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import { depthKey } from '../engine/iso';
import { Floaters, floats } from './boatView';
import { seaCovers } from './edgeCoast';
import { meadowFor, WILD_PLANTS } from './meadow';
import { bankFor, type BankContext, type BankPiece } from './riverBank';
import type { BelowPiece, StandsInWater } from './water/parts';
import { seaRocksFor, SPRAYED } from './seaRocks';
import { Spray, type SprayRock } from './spray';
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
  /** the way from the shore to the open water, a unit vector in tiles; 0 where there is no shore */
  outward(x: number, y: number): { x: number; y: number };
  /** a beam or the like over the point: nothing stands there */
  hidden(x: number, y: number): boolean;
}

interface Placed {
  x: number;
  y: number;
  id: string;
  /** null for what the water's shader draws */
  body: Sprite | null;
  shade: Sprite | null;
  foam: Sprite | null;
  phase: number;
  /** it gives way to a harbour's boats: pads and what rides the swell */
  loose: boolean;
  /** where it rides, if it rides the swell */
  rides: number | null;
  /** it lies below the water: a boat sails over it */
  sunken: boolean;
  /** what of it lies in the water, for the water's shader */
  below: BelowPiece[];
  /** what the water's shader is told of it */
  stands: StandsInWater | null;
}

const FEET: Readonly<Record<string, readonly number[]>> = feet;
/** How much of a stone shows below the water, where no shader draws it. */
const UNDER = 0.7,
  UNDER_TINT = 0x7fb5b0;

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
};
/** Seconds between two looks at the foam: it breathes very slowly. */
const FOAM_EVERY = 0.15;

export class RiverBanks {
  private readonly tiles = new Map<number, Placed[]>();
  private shown = true;
  private since = 0;
  /** the lanes of the harbours' boats the pieces were last hidden for */
  private lanes: ReadonlySet<number> | null = null;

  /** what goes about on the water */
  readonly floaters: Floaters;

  /** What stands in the water with foam round it, and the harbours' piles, for the water's shader. */
  readonly standing: StandsInWater[] = [];
  /** What lies in the water, for its shader: the deepest first. */
  below: BelowPiece[] = [];
  /** Changes when `standing` does. */
  standingVersion = 0;
  private stands = false;
  private piles: readonly StandsInWater[] = [];

  /** the bursts of spray where a wave meets a rock of the sea */
  private readonly spray: Spray;
  private foams: boolean;

  constructor(private readonly host: BankHost) {
    const { context } = host;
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
        if (list.every((p) => p.sunken)) return null;
        return list.every((p) => p.loose || p.sunken) ? 'loose' : 'fixed';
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
    const rocks: SprayRock[] = [],
      below: BelowPiece[] = [];
    for (const list of this.tiles.values())
      for (const p of list) {
        if (p.stands) this.standing.push(p.stands);
        below.push(...p.below);
        if (SPRAYED[p.id] && p.stands?.foot && p.body)
          rocks.push({
            id: p.id,
            x: p.x,
            y: p.y,
            foot: p.stands.foot,
            size: p.body.scale.y,
            high: SPRAYED[p.id],
          });
      }
    // what lies deep under what lies high, and the nearer to the camera the later
    this.below = below.sort((a, b) => b.deep - a.deep || a.py - b.py);
    this.spray.setRocks(rocks);
    this.standing.push(...piles);
    this.standingVersion++;
  }

  /** How many sprites are on the map, for the frame budget. */
  get count() {
    let n = this.floaters.count;
    for (const list of this.tiles.values())
      for (const p of list) n += (p.body ? 1 : 0) + (p.shade ? 1 : 0) + (p.foam ? 1 : 0);
    return n;
  }

  drop(i: number) {
    if (this.tiles.has(i)) this.stands = false;
    for (const p of this.tiles.get(i) ?? [])
      for (const s of [p.body, p.shade, p.foam]) s?.destroy();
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
    for (const piece of [
      ...bankFor(map, x, y, context),
      ...meadowFor(map, x, y, context),
      ...waterLifeFor(map, x, y, context),
      ...seaRocksFor(map, x, y, context),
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

  private sprite(key: string, at: { x: number; y: number }, parent: Container, scale = 1) {
    if (!this.host.atlas.has(key)) return null;
    const f = this.host.atlas.get(key);
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    s.position.set(Math.round(at.x), Math.round(at.y));
    if (scale !== 1) s.scale.set(scale);
    s.cullable = true;
    s.visible = this.shown;
    parent.addChild(s);
    return s;
  }

  private place(piece: BankPiece): Placed {
    const at = this.host.surface(piece.x, piece.y);
    const { atlas, ground, objects, foams } = this.host,
      { scale = 1, sheet = 'banks', id, deep, flip = false } = piece,
      sunken = deep !== undefined && deep > 0.1,
      // a stone of the banks that stands in water has a wet picture in the other group
      wet = piece.foam && sheet === 'banks' && atlas.has(`searocks/wet_${id}`),
      key = wet ? `searocks/wet_${id}` : `${sheet}/${id}`,
      feetHere = piece.foam ? FEET[wet ? `wet_${id}` : id] : undefined,
      foot = feetHere?.map((v, k) => (flip ? feetHere[k ^ 1] : v) * scale),
      drawn = foams(),
      below: BelowPiece[] = [];
    const inWater = (name: string, at01: number, size = 1, dx = 0, dy = 0) => {
      const f = atlas.get(name);
      below.push({
        texture: f.texture,
        px: Math.round(at.x) + (dx - dy) * 32,
        py: Math.round(at.y) + (dx + dy) * 16,
        x: piece.x + dx,
        y: piece.y + dy,
        anchorX: f.anchorX,
        anchorY: f.anchorY,
        scale: scale * size,
        flip,
        deep: at01,
      });
    };
    // in water a stone goes on below it; one on the sand has only its shade
    const goesOn = piece.foam && atlas.has(`${key}_under`);
    if (goesOn && drawn) {
      inWater(`${key}_under`, 0.001);
      // a great rock is the top of a reef: broad ledges under it, toward the open water
      if (sheet === 'searocks' && SPRAYED[id]) {
        const { x: ox, y: oy } = this.host.outward(piece.x, piece.y);
        inWater(`${key}_under`, 0.2, 1.75, ox * 0.12, oy * 0.12);
        inWater(`${key}_under`, 0.44, 2.7, ox * 0.34, oy * 0.34);
      }
    }
    const under = goesOn && !drawn ? this.sprite(`${key}_under`, at, ground, scale) : null,
      shade = under ?? (goesOn ? null : this.sprite(`${key}_shade`, at, ground, scale));
    if (under) {
      under.alpha = UNDER;
      if (flip) under.scale.x *= -1;
    }
    const foam =
      piece.foam && !(foot && drawn)
        ? (this.sprite(`${key}_foam`, at, ground, scale) ??
          this.sprite(`banks/${id}_foam`, at, ground, scale))
        : null;
    // a low plant behind the rails lies on the ground: a long wagon is sorted by its middle, and the
    // plants beside its front half would be drawn over it
    const low = WILD_PLANTS.has(piece.id) && this.host.behindRails(piece.x, piece.y);
    let body: Sprite | null = null;
    if (deep !== undefined && drawn) inWater(key, deep);
    else {
      body = this.sprite(key, at, low || sunken ? ground : objects, scale)!;
      body.zIndex = depthKey(piece.x, piece.y, 10);
      body.tint = sunken ? UNDER_TINT : this.host.tint();
      if (deep !== undefined) body.alpha = 1 - deep;
      if (flip) body.scale.x *= -1;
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
      phase,
      loose: afloat || piece.id.startsWith('lilies'),
      rides: afloat && body ? body.y : null,
      sunken,
      below,
      stands,
    };
  }

  setTint(tint: number) {
    for (const list of this.tiles.values())
      for (const p of list) if (p.body && !p.sunken) p.body.tint = tint;
    this.floaters.setTint(tint);
    this.spray.setTint(tint);
  }

  /**
   * `near` false (the far view) hides everything; with `moving` the foam breathes, else it lies
   * still. What lies loose on the water a harbour's boats sail is not shown.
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
    this.listStanding();
    this.spray.update(moving ? dt : 0, near && moving ? view : null);
    const turned = near !== this.shown || this.lanes !== this.floaters.lanes;
    this.shown = near;
    this.lanes = this.floaters.lanes;
    this.since += dt;
    if (!turned && (!near || this.since < FOAM_EVERY)) return;
    this.since = 0;
    for (const [i, list] of this.tiles)
      for (const p of list) {
        if (turned)
          for (const s of [p.body, p.shade, p.foam])
            if (s) s.visible = near && !(p.loose && this.lanes.has(i));
        if (p.foam) p.foam.alpha = moving ? 0.8 + 0.2 * Math.sin(clock * 1.1 + p.phase) : 0.9;
        if (p.rides !== null && p.body)
          p.body.y = p.rides + (moving ? 0.7 * Math.sin(clock * 1.4 + p.phase) : 0);
      }
  }
}
