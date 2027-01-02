import { Sprite, type Container, type Texture } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { TILE_H, TILE_W } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { Biome, Terrain } from '../world/tiles';
import { parcelAt } from './land/meadows';
import {
  BIRD_HEADINGS,
  FLAP_FRAMES,
  GLIDE_FRAME,
  SHADOW_FRAME,
  birdFrame,
  type BirdSpecies,
} from '../art/wildlife';
import {
  SLANT,
  changeLeader,
  courseOf,
  groundAt,
  biomeOf,
  headingIndex,
  passageOf,
  type Land,
  type Passage,
  type Place,
} from './wildlifeRules';

/**
 * The birds: V formations of geese, cranes and ducks that cross the screen with the wind, and the
 * birds that belong to a place (storks and a buzzard circling, crows over the woods, swallows over
 * water and towns, gulls on the coast). Picture only. A bird is a sprite and, from high up, a faint
 * shadow on the ground; both are made once and reused.
 */

/** Flocks that cross the sky at once, and places with their own birds. */
const FLOCKS = 1;
const PLACES = 4;
/** The most birds of one place. */
const PLACE_BIRDS = 9;
export const MAX_FLYERS = 56;
const BIRD_Z = 1e7;
/** World px from one bird of a V to the next, along its course and across it: each is seen by itself. */
const BEHIND = 30,
  BESIDE = 19;
/** Where a bird's shadow lies from it, world px: well apart, as it is up in the air. */
const SHADE_X = 40,
  SHADE_Y = 86,
  GULL_X = 17,
  GULL_Y = 38;
/** A square of world px that may hold birds of its own. */
const CELL = 560;
/** The most of a flock's way over the view that may have woods, houses or a field under it. */
const COVERED = 0.3;

export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface SkyWind {
  dir: { x: number; y: number };
  strength: number;
}

const BEAT: Record<BirdSpecies, number> = {
  goose: 2.4,
  crane: 1.5,
  stork: 1.6,
  duck: 4.6,
  buzzard: 1.8,
  crow: 3.2,
  swallow: 6,
  gull: 2.2,
  heron: 1.7,
};
/**
 * How large a flying bird is drawn over its picture's own size: it is up toward the eye, and at its
 * ground size a goose was lost in the woods at zoom 1.
 */
export const SKY_SCALE: Record<BirdSpecies, number> = {
  goose: 1.35,
  crane: 1.3,
  stork: 1.25,
  duck: 1.25,
  buzzard: 1.3,
  crow: 1.3,
  swallow: 1.4,
  gull: 1.25,
  heron: 1,
};
const SHADOW_SIZE: Record<BirdSpecies, number> = {
  goose: 1,
  crane: 1.2,
  stork: 1.2,
  duck: 0.7,
  buzzard: 1.15,
  crow: 0.65,
  swallow: 0.45,
  gull: 0.9,
  heron: 1.1,
};

/**
 * The birds that are painted (tools/land-sprites.mjs plains), seen from above with the head up: the
 * picture is turned to where they fly, and the wings drawn in for the beat. With each its length, world px:
 * a duck is drawn as a small goose.
 */
const PAINTED_BIRDS: Readonly<Partial<Record<BirdSpecies, readonly [string, number, string?]>>> = {
  goose: ['land_plains/fly_goose', 9.4],
  duck: ['land_plains/fly_goose', 5.8],
  crane: ['land_plains/fly_heron', 9.7],
  heron: ['land_plains/fly_heron', 9.4],
  stork: ['land_plains/fly_stork', 9.4],
  crow: ['land_plains/fly_raven', 4.6, 'land_plains/fly_raven_beat'],
  buzzard: ['land_plains/fly_hawk', 6.6],
};
/** How long a painted bird is drawn at most, bill to tail or feet, world px: half of a horse. */
export const birdLength = (species: BirdSpecies) =>
  (PAINTED_BIRDS[species]?.[1] ?? 0) * (1 + UNLIKE / 2);
/** How much the sizes in one flock differ. */
const UNLIKE = 0.14;
/** How flat what lies level in the air is seen, and how much longer a body and broader a wing is drawn. */
const LEVEL = 0.74,
  LONG = 1.1;
/** How far the wings come in at the bottom of a beat, a share of their span. */
const DRAWN_IN = 0.44;

/** The textures and anchors of every species, looked up once. */
export class BirdArt {
  private readonly textures = new Map<BirdSpecies, Texture[]>();
  private readonly anchors = new Map<BirdSpecies, { x: number; y: number }[]>();
  constructor(private readonly atlas: AtlasRegistry) {}

  /** Point sprite `s` at a bird of `species` flying (vx, vy), at moment `frame` of its beat. */
  pose(s: Sprite, species: BirdSpecies, vx: number, vy: number, frame: number, large = 1) {
    const painted = PAINTED_BIRDS[species];
    if (painted && this.atlas.has(painted[0])) {
      const [key, long, beat] = painted,
        size = (long * large) / LONG / this.atlas.get(key).texture.orig.height,
        down =
          frame === GLIDE_FRAME ? 0 : 0.5 - 0.5 * Math.cos((frame / FLAP_FRAMES) * Math.PI * 2),
        info = this.atlas.get(beat && down > 0.6 ? beat : key);
      if (s.texture !== info.texture) {
        s.texture = info.texture;
        s.anchor.set(info.anchorX, info.anchorY);
      }
      // it lies level in the air: turned to its course over the ground, then seen from the side as
      // the ground is, so that its wings span the flight and are no strokes across it
      const course = Math.atan2(vy / LEVEL, vx) + Math.PI / 2,
        c = Math.cos(course),
        n = Math.sin(course),
        span = size * (1 - DRAWN_IN * (beat && down > 0.6 ? 1 - down : down));
      s.rotation = 0;
      s.skew.set(-Math.atan2(n, LEVEL * c), Math.atan2(LEVEL * n, c));
      s.scale.set(span * Math.hypot(c, LEVEL * n), size * LONG * Math.hypot(n, LEVEL * c));
      return;
    }
    s.skew.set(0);
    let t = this.textures.get(species);
    if (!t) {
      t = [];
      const a: { x: number; y: number }[] = [];
      for (let h = 0; h < BIRD_HEADINGS; h++)
        for (let f = 0; f <= GLIDE_FRAME; f++) {
          const info = this.atlas.get(birdFrame(species, h, f));
          t.push(info.texture);
          a.push({ x: info.anchorX, y: info.anchorY });
        }
      this.textures.set(species, t);
      this.anchors.set(species, a);
    }
    const i = headingIndex(vx, vy) * (GLIDE_FRAME + 1) + frame;
    if (s.texture !== t[i]) {
      s.texture = t[i];
      const a = this.anchors.get(species)![i];
      s.anchor.set(a.x, a.y);
    }
    const k = SKY_SCALE[species];
    s.scale.set(vx < 0 ? -k : k, k);
  }
}

/** The moment of the beat for a bird `phase` beats along: gliding for part of each long round. */
export function beatFrame(phase: number, glide: number) {
  const round = (phase / 9) % 1;
  if (round < glide) return GLIDE_FRAME;
  return Math.floor((phase % 1) * FLAP_FRAMES);
}

interface Bird {
  s: Sprite;
  shadow: Sprite;
  /** beats flown, and beats a second */
  phase: number;
  rate: number;
  /** where it is in the flock, eased toward its place: px behind the leader and to the side */
  back: number;
  side: number;
  /** what is its own: its size against the others', and how far it looks off the flock's course */
  large: number;
  off: number;
}

interface Flock {
  species: BirdSpecies;
  n: number;
  left: number;
  way: Passage['way'];
  places: Place[];
  order: number[];
  birds: Bird[];
  /** seconds until it sets out, while it is not in the sky */
  wait: number;
  flying: boolean;
  x: number;
  y: number;
  angle: number;
  travelled: number;
  reach: number;
  height: number;
  speed: number;
  change: number;
  round: number;
  /** how far from the view's middle its course passes, px */
  aside: number;
}

type PlaceKind = 'storks' | 'buzzard' | 'crows' | 'swallows' | 'gulls';
interface Sky {
  key: number;
  kind: PlaceKind;
  species: BirdSpecies;
  n: number;
  x: number;
  y: number;
  seed: number;
  birds: Bird[];
}

const PLACE_SPECIES: Record<PlaceKind, BirdSpecies> = {
  storks: 'stork',
  buzzard: 'buzzard',
  crows: 'crow',
  swallows: 'swallow',
  gulls: 'gull',
};

const LARGE: ReadonlySet<PlaceKind> = new Set<PlaceKind>(['storks', 'buzzard', 'crows']);

/** What flies round a square, from what lies under it and a roll. */
export function placeKind(terrain: number, biome: number, town: boolean, r: number) {
  if (terrain < 0 || r > 0.62) return null;
  const k = r / 0.62;
  if (town) return 'swallows';
  if (biome === Biome.Ocean || biome === Biome.Beach) return 'gulls';
  // over the peaks a bird of prey circles nearly everywhere
  if (biome === Biome.Mountain) return k < 0.85 ? 'buzzard' : null;
  if (terrain === Terrain.Water) return k < 0.7 ? 'swallows' : 'gulls';
  if (terrain === Terrain.Forest) return k < 0.6 ? 'crows' : 'buzzard';
  if (terrain === Terrain.Grass) return k < 0.4 ? 'crows' : k < 0.7 ? 'storks' : 'buzzard';
  return k < 0.5 ? 'buzzard' : null;
}

/** Where bird `i` of a place's flight is at time `t`, relative to the place. */
export function flightAt(
  kind: PlaceKind,
  seed: number,
  i: number,
  t: number,
  out: { x: number; y: number },
) {
  const a = hash2(seed, i, 3),
    b = hash2(seed, i, 5),
    turn = hash2(seed, 0, 7) < 0.5 ? -1 : 1;
  if (kind === 'storks' || kind === 'buzzard' || kind === 'gulls') {
    const radius = (kind === 'buzzard' ? 80 : kind === 'storks' ? 58 : 70) + (a - 0.5) * 36,
      angle = turn * t * (kind === 'gulls' ? 0.42 : 0.3) + a * 9 + i * 2.1;
    // the circle drifts, so it is not drawn on the same spot for ever
    out.x = Math.cos(angle) * radius + Math.sin(t * 0.045 + b * 6) * 90;
    out.y = Math.sin(angle) * radius * SLANT + Math.cos(t * 0.037 + a * 6) * 40;
  } else if (kind === 'crows') {
    const c = t * 0.16 + hash2(seed, 0, 11) * 6;
    out.x = Math.sin(c) * 190 * turn + (a - 0.5) * 170 + Math.sin(t * 0.9 + i) * 9;
    out.y = Math.sin(c * 2) * 55 + (b - 0.5) * 110 + Math.cos(t * 1.1 + i * 2) * 5;
  } else {
    const c = t * (0.8 + a * 0.3) * turn + b * 6;
    out.x = Math.sin(c) * (80 + b * 60) + Math.sin(c * 2.3 + i) * 24;
    out.y = Math.sin(c * 2 + a * 4) * 34 + Math.cos(c * 0.7) * 18;
  }
  return out;
}

export interface SkyGround {
  town(x: number, y: number): boolean;
  elevation(x: number, y: number): number;
}

export class BirdFlocks {
  private readonly flocks: Flock[] = [];
  private readonly places: Sky[] = [];
  private readonly spare: Bird[][] = [];
  private readonly course = { x: 1, y: 0 };
  private readonly at = { x: 0, y: 0 };
  private readonly on = { x: 0, y: 0 };
  private since = 1;
  private t = 0;
  private alpha = 1;
  /** birds drawn in the last frame */
  count = 0;
  /** it has the large birds of the land too: storks, a buzzard, crows (else they are soaring.ts's) */
  large = true;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly land: Land,
    private readonly ground: SkyGround,
    readonly art: BirdArt,
  ) {
    for (let i = 0; i < FLOCKS; i++)
      this.flocks.push({
        species: 'goose',
        n: 0,
        left: 0,
        way: 'v',
        places: [],
        order: [],
        birds: [],
        wait: 25 + i * 40,
        flying: false,
        x: 0,
        y: 0,
        angle: 0,
        travelled: 0,
        reach: 0,
        height: 0,
        speed: 0,
        change: 0,
        round: i * 100,
        aside: 0,
      });
  }

  private bird(): Bird {
    const make = (key: string, z: number) => {
      const f = this.atlas.get(key),
        s = new Sprite({ texture: f.texture, cullable: true });
      s.anchor.set(f.anchorX, f.anchorY);
      s.eventMode = 'none';
      s.visible = false;
      s.zIndex = z;
      this.layer.addChild(s);
      return s;
    };
    return {
      s: make(birdFrame('goose', 4, GLIDE_FRAME), BIRD_Z),
      shadow: make(SHADOW_FRAME, BIRD_Z - 1),
      phase: 0,
      rate: 1,
      back: 0,
      side: 0,
      large: 1,
      off: 0,
    };
  }

  private hide(birds: Bird[]) {
    for (const b of birds) b.s.visible = b.shadow.visible = false;
  }

  /** Draw bird `b` at ground point (gx, gy), `height` above it, flying (vx, vy). */
  private draw(
    b: Bird,
    species: BirdSpecies,
    gx: number,
    gy: number,
    height: number,
    vx: number,
    vy: number,
    glide: number,
    view: View,
  ) {
    const sx = gx,
      sy = gy - height;
    // the light is up to the left, so the shadow lies down to the right of the bird; not where the
    // height would throw it, as a flock's shadows so far off read as marks on the ground
    const gull = species === 'gull',
      hx = sx + (gull ? GULL_X : SHADE_X),
      hy = sy + (gull ? GULL_Y : SHADE_Y),
      seen =
        sx > view.x - 24 &&
        sx < view.x + view.w + 24 &&
        sy > view.y - 24 &&
        sy < view.y + view.h + 24;
    b.s.visible = seen;
    if (seen) {
      const c = Math.cos(b.off),
        n = Math.sin(b.off);
      this.art.pose(
        ...([b.s, species, vx * c - vy * n, vx * n + vy * c] as const),
        ...([beatFrame(b.phase, glide), b.large] as const),
      );
      b.s.position.set(sx, sy);
      b.s.alpha = this.alpha;
      this.count++;
    }
    const shade =
      height > 24 && hx > view.x && hx < view.x + view.w && hy > view.y && hy < view.y + view.h;
    b.shadow.visible = shade;
    if (shade) {
      b.shadow.position.set(hx, hy);
      b.shadow.scale.set(SHADOW_SIZE[species] * (gull ? 0.8 : 0.6));
      // (a bird this high up blurs it: darker, a flock looked like soot on a wall)
      b.shadow.alpha = (gull ? 0.2 : 0.15) * this.alpha;
    }
  }

  /** The share of a course over the view that has woods or a parcel under the birds. */
  private covered(view: View, c: { x: number; y: number }, aside: number) {
    const { land } = this;
    let over = 0,
      n = 0;
    for (let k = -8; k <= 8; k++) {
      const t = (k / 8) * (Math.hypot(view.w, view.h) / 2),
        x = view.x + view.w / 2 + c.x * t - c.y * aside,
        y = view.y + view.h / 2 + c.y * t + c.x * aside * SLANT;
      if (x < view.x || x > view.x + view.w || y < view.y || y > view.y + view.h) continue;
      const tx = Math.round(x / TILE_W + y / TILE_H),
        ty = Math.round(y / TILE_H - x / TILE_W);
      n++;
      if (
        groundAt(land, tx, ty) === Terrain.Forest ||
        this.ground.town(tx, ty) ||
        (groundAt(land, tx, ty) === Terrain.Grass &&
          parcelAt(land.seed, tx + land.originX, ty + land.originY, 1))
      )
        over++;
    }
    return n ? over / n : 1;
  }

  private setOut(f: Flock, view: View, wind: SkyWind, slot: number) {
    const roll = (i: number) => hash2(++f.round, i, this.land.seed ^ (0x7711 + slot));
    // over open land and water: over woods and in a pasture a bird looks stuck on what is there
    let best = Infinity;
    for (let k = 0; k < 10; k++) {
      // across the screen, a little up or down: no more than leaves both arms of a V aslant, as an arm
      // that lies level or stands upright on the screen is a row of birds
      const angle = (roll(4) < 0.5 ? 0 : Math.PI) + (roll(5) - 0.5) * 0.5,
        aside = (roll(7) - 0.5) * view.h * 0.8,
        over = this.covered(view, courseOf(angle, wind, this.course), aside);
      if (over >= best) continue;
      best = over;
      f.angle = angle;
      f.aside = aside;
    }
    if (best > COVERED) {
      f.wait = 12;
      return;
    }
    const { species, way, left, places } = passageOf(roll);
    f.species = species;
    f.way = way;
    f.n = places.length;
    f.left = left;
    f.places = places;
    f.order = places.map((_, i) => i);
    const c = courseOf(f.angle, wind, this.course);
    f.reach = Math.hypot(view.w, view.h) / 2 + 120;
    f.height = 170 + roll(6) * 60;
    f.speed = way === 'cloud' ? 105 : way === 'few' ? 62 : 84;
    const { reach: back, aside } = f;
    f.x = view.x + view.w / 2 - c.x * back - c.y * aside;
    f.y = view.y + view.h / 2 - c.y * back + c.x * aside * SLANT + f.height;
    f.travelled = 0;
    f.change = 9 + roll(8) * 12;
    f.flying = true;
    while (f.birds.length < f.n) f.birds.push(this.bird());
    this.hide(f.birds);
    f.birds.forEach((b, i) => {
      const p = f.places[i] ?? f.places[0];
      b.back = p.back * BEHIND;
      b.side = p.side * BESIDE;
      b.phase = roll(20 + i) * 9;
      b.rate = BEAT[f.species] * (0.85 + roll(40 + i) * 0.3);
      b.large = 1 + (roll(60 + i) - 0.5) * UNLIKE;
      b.off = (roll(80 + i) - 0.5) * 0.44;
    });
  }

  private fly(f: Flock, slot: number, dt: number, view: View, wind: SkyWind) {
    if (!f.flying) {
      f.wait -= dt;
      if (f.wait > 0) return;
      this.setOut(f, view, wind, slot);
      if (!f.flying) return;
    }
    const c = courseOf(f.angle, wind, this.course),
      v = f.speed * (1 + wind.strength * 0.35);
    f.x += c.x * v * dt;
    f.y += c.y * v * dt;
    f.travelled += v * dt;
    f.change -= dt;
    if (f.change <= 0 && f.way === 'v') {
      changeLeader(f.order, f.left, hash2(++f.round, 1, 5) < 0.5);
      f.change = 10 + hash2(f.round, 2, 5) * 14;
    }
    const gone =
      f.travelled > f.reach * 2 + 260 ||
      Math.hypot(f.x - view.x - view.w / 2, f.y - f.height - view.y - view.h / 2) > f.reach * 2.4;
    if (gone) {
      f.flying = false;
      f.wait = 55 + hash2(++f.round, 3, 5) * 75;
      this.hide(f.birds);
      return;
    }
    // the V lies on the ground plane, behind the course
    const gl = Math.hypot(c.x, c.y / SLANT) || 1,
      gx = c.x / gl,
      gy = c.y / SLANT / gl,
      ease = Math.min(1, dt * 0.9);
    for (let i = 0; i < f.n; i++) {
      const b = f.birds[f.order[i]],
        p = f.places[i];
      b.back += (p.back * BEHIND - b.back) * ease;
      b.side += (p.side * BESIDE - b.side) * ease;
      b.phase += b.rate * dt;
      const k = f.order[i],
        // no two keep the same distance
        along = -b.back + Math.sin(this.t * 0.7 + k * 1.9) * 2.5 + (hash2(k, slot, 61) - 0.5) * 22,
        across = b.side + Math.sin(this.t * 0.9 + k * 2.7) * 2 + (hash2(k, slot, 67) - 0.5) * 15;
      this.draw(
        b,
        f.species,
        f.x + gx * along - gy * across,
        f.y + (gy * along + gx * across) * SLANT,
        f.height + Math.sin(b.phase * Math.PI * 2) * 0.8,
        c.x,
        c.y,
        f.species === 'crane' ? 0.22 : f.species === 'goose' ? 0.1 : 0,
        view,
      );
    }
    for (let i = f.n; i < f.birds.length; i++)
      f.birds[i].s.visible = f.birds[i].shadow.visible = false;
  }

  /** Which squares in view have birds of their own; looked at once a second. */
  private settle(view: View) {
    const ox = (this.land.originX - this.land.originY) * (TILE_W / 2),
      oy = (this.land.originX + this.land.originY) * (TILE_H / 2),
      x0 = Math.floor((view.x + ox) / CELL),
      x1 = Math.floor((view.x + view.w + ox) / CELL),
      y0 = Math.floor((view.y + oy) / CELL),
      y1 = Math.floor((view.y + view.h + oy) / CELL);
    for (let i = this.places.length - 1; i >= 0; i--) {
      const p = this.places[i],
        cx = Math.floor((p.x + ox) / CELL),
        cy = Math.floor((p.y + oy) / CELL);
      if (cx >= x0 - 1 && cx <= x1 + 1 && cy >= y0 - 1 && cy <= y1 + 1) continue;
      this.hide(p.birds);
      this.spare.push(p.birds);
      this.places.splice(i, 1);
    }
    for (let cy = y0; cy <= y1 && this.places.length < PLACES; cy++)
      for (let cx = x0; cx <= x1 && this.places.length < PLACES; cx++) {
        const key = (cy + 4096) * 8192 + cx + 4096;
        if (this.places.some((p) => p.key === key)) continue;
        const seed = this.land.seed | 0,
          x = (cx + 0.2 + hash2(cx, cy, seed + 41) * 0.6) * CELL - ox,
          y = (cy + 0.2 + hash2(cx, cy, seed + 43) * 0.6) * CELL - oy,
          tx = Math.round(x / TILE_W + y / TILE_H),
          ty = Math.round(y / TILE_H - x / TILE_W),
          kind = placeKind(
            groundAt(this.land, tx, ty),
            biomeOf(this.land, tx, ty),
            this.ground.town(tx, ty),
            hash2(cx, cy, seed + 47),
          );
        if (!kind || (!this.large && LARGE.has(kind))) continue;
        // away from the sea most of the country's sky is empty
        if (kind !== 'gulls' && hash2(cx, cy, seed + 59) < 0.45) continue;
        const r = hash2(cx, cy, seed + 53),
          n =
            kind === 'buzzard'
              ? 1
              : kind === 'storks'
                ? 1 + Math.floor(r * 2)
                : kind === 'crows'
                  ? 5 + Math.floor(r * (PLACE_BIRDS - 4))
                  : 3 + Math.floor(r * 4),
          birds = this.spare.pop() ?? [];
        while (birds.length < n) birds.push(this.bird());
        const species = PLACE_SPECIES[kind];
        birds.forEach((b, i) => {
          b.phase = hash2(key, i, 3) * 9;
          b.rate = BEAT[species] * (0.88 + hash2(key, i, 4) * 0.24);
          b.large = 1 + (hash2(key, i, 6) - 0.5) * UNLIKE;
          b.off = 0;
        });
        this.places.push({ key, kind, species, n, x, y, seed: key, birds });
      }
  }

  /**
   * `dt` is real seconds (the birds fly on while the game is paused), `alpha` how much of the sky
   * shows: 0 at night and in the far view.
   */
  update(dt: number, view: View, wind: SkyWind, alpha: number) {
    this.count = 0;
    this.t += dt;
    this.alpha = alpha;
    if (alpha <= 0.01) {
      for (const f of this.flocks) this.hide(f.birds);
      for (const p of this.places) this.hide(p.birds);
      return;
    }
    this.since += dt;
    if (this.since >= 1) {
      this.since = 0;
      this.settle(view);
    }
    for (let i = 0; i < this.flocks.length; i++) this.fly(this.flocks[i], i, dt, view, wind);
    for (const p of this.places) {
      const height =
          p.kind === 'swallows'
            ? 18
            : p.kind === 'crows'
              ? 52
              : p.kind === 'gulls'
                ? 70
                : p.kind === 'storks'
                  ? 115
                  : 140,
        glide =
          p.kind === 'buzzard'
            ? 0.82
            : p.kind === 'storks'
              ? 0.7
              : p.kind === 'gulls'
                ? 0.55
                : p.kind === 'swallows'
                  ? 0.3
                  : 0.15;
      for (let i = 0; i < p.n; i++) {
        const b = p.birds[i];
        b.phase += b.rate * dt;
        const now = flightAt(p.kind, p.seed, i, this.t, this.at),
          next = flightAt(p.kind, p.seed, i, this.t + 0.08, this.on);
        this.draw(
          b,
          p.species,
          p.x + now.x,
          p.y + now.y,
          height + (hash2(p.seed, i, 9) - 0.5) * height * 0.25,
          next.x - now.x,
          next.y - now.y,
          glide,
          view,
        );
      }
      for (let i = p.n; i < p.birds.length; i++)
        p.birds[i].s.visible = p.birds[i].shadow.visible = false;
    }
  }
}
