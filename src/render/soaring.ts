/**
 * The large birds that circle over open land: vultures over bones, a hawk over a meadow, storks,
 * ravens, an eagle at the rocks, an owl by night. Which bird flies where is one table by biome
 * (SOARERS); everything else is the same for all of them. Picture only.
 *
 * A bird is one painted picture seen from above (atlas `land_birds`), turned to any heading and laid
 * flat as the ground is, and the same picture again, dark, for its shadow on the ground. The flocks
 * that cross the sky, the swallows and the gulls are birdFlocks.ts's.
 */
import { Matrix, Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { TILE_H, TILE_W } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { Biome, Terrain } from '../world/tiles';
import type { View } from './birdFlocks';
import { biomeOf, groundAt, type Land } from './wildlifeRules';

export interface Soarer {
  /** its picture, `land_birds/<bird>`; `<bird>_beat` is its wing drawn in, where there is one */
  bird: 'vulture' | 'eagle' | 'raven' | 'heron' | 'stork' | 'lark' | 'hawk' | 'owl';
  /** how often it is the one, against the others of its biome */
  weight: number;
  /** how many circle together, from and to */
  count: readonly [number, number];
  /** the circle's radius and the height above the ground, world px */
  radius: number;
  height: number;
  /** world px a second along the circle */
  speed: number;
  /** the share of the time it beats its wings, and beats a second */
  beats: readonly [share: number, rate: number];
  /** it flies by night, not by day */
  night?: true;
  /** it looks for something on the ground to circle over: the pictures of a place (land/places.ts) */
  over?: RegExp;
}

const HAWK: Soarer = {
    bird: 'hawk',
    weight: 2,
    count: [1, 1],
    radius: 70,
    height: 120,
    speed: 26,
    beats: [0.15, 2.2],
  },
  STORK: Soarer = {
    bird: 'stork',
    weight: 1.4,
    count: [2, 4],
    radius: 74,
    height: 125,
    speed: 26,
    beats: [0.16, 1.5],
  },
  RAVEN: Soarer = {
    bird: 'raven',
    weight: 2,
    count: [2, 5],
    radius: 58,
    height: 80,
    speed: 32,
    beats: [0.55, 2.6],
  },
  EAGLE: Soarer = {
    bird: 'eagle',
    weight: 1.6,
    count: [1, 2],
    radius: 95,
    height: 150,
    speed: 30,
    beats: [0.08, 1.6],
  },
  VULTURE: Soarer = {
    bird: 'vulture',
    weight: 3,
    count: [3, 5],
    radius: 64,
    height: 115,
    speed: 24,
    beats: [0.07, 1.5],
    over: /skull|wagon_wreck|bones|deadtree|bleached/,
  },
  HERON: Soarer = {
    bird: 'heron',
    weight: 2,
    count: [1, 2],
    radius: 120,
    height: 70,
    speed: 30,
    beats: [0.75, 1.5],
  },
  OWL: Soarer = {
    bird: 'owl',
    weight: 1,
    count: [1, 1],
    radius: 80,
    height: 45,
    speed: 24,
    beats: [0.4, 1.8],
    night: true,
  },
  LARK: Soarer = {
    bird: 'lark',
    weight: 1.6,
    count: [1, 2],
    radius: 15,
    height: 60,
    speed: 13,
    beats: [0.92, 6],
  };

/** Which bird flies over which land, and the share of the squares that have one. */
export const SOARERS: Readonly<Record<number, { share: number; birds: readonly Soarer[] }>> = {
  [Biome.Plains]: { share: 0.5, birds: [HAWK, STORK, LARK, OWL] },
  [Biome.Forest]: { share: 0.5, birds: [HAWK, RAVEN, OWL] },
  [Biome.Desert]: { share: 0.4, birds: [{ ...VULTURE, count: [1, 3] }, HAWK] },
  [Biome.Taiga]: { share: 0.5, birds: [RAVEN, EAGLE, { ...OWL, weight: 0.6 }] },
  [Biome.Swamp]: { share: 0.6, birds: [HERON, STORK, OWL] },
  [Biome.Mountain]: { share: 0.6, birds: [EAGLE, { ...RAVEN, count: [2, 3] }] },
  [Biome.Lake]: { share: 0.35, birds: [HERON] },
  [Biome.River]: { share: 0.35, birds: [HERON] },
  [Biome.Mesa]: { share: 0.85, birds: [VULTURE, { ...EAGLE, weight: 0.6 }] },
};

/** A square of world px that may have birds of its own, and how many squares are kept at once. */
const CELL = 620;
const MOST = 4;
/** How flat a bird in the air lies, and its shadow on the ground: 1 is seen from straight above. */
const LIES = 0.68,
  GROUND = 0.5;
const BIRD_Z = 1e7;
const SHADE = 0x2a1a22,
  SHADE_ALPHA = 0.24;
/** The light is up to the left: a shadow falls this far to the right for each px of height. */
const SHADE_X = 0.3;

/** The birds of a square, by its place, or null: a function of the seed and the land alone. */
export function soarerAt(land: Land, x: number, y: number, r: number, night: boolean) {
  const terrain = groundAt(land, x, y);
  if (terrain < 0) return null;
  const rocky = terrain === Terrain.Mountain || terrain === Terrain.Rock,
    own = biomeOf(land, x, y),
    list = SOARERS[rocky && own !== Biome.Mesa ? Biome.Mountain : own];
  if (!list || r >= list.share) return null;
  const birds = list.birds.filter((b) => !!b.night === night);
  let k = (r / list.share) * birds.reduce((sum, b) => sum + b.weight, 0);
  return birds.find((b) => (k -= b.weight) < 0) ?? null;
}

/** Where bird `i` of a group is at time `t`, world px from the middle on the ground, and its bank. */
export function soarAt(
  s: Soarer,
  seed: number,
  i: number,
  t: number,
  out: { x: number; y: number },
) {
  const a = hash2(seed, i, 3),
    b = hash2(seed, i, 5),
    turn = hash2(seed, 0, 7) < 0.5 ? -1 : 1,
    // each on a circle of its own, which breathes; the whole of it drifts
    radius = s.radius * (0.65 + 0.7 * a) * (1 + 0.14 * Math.sin(t * 0.13 + b * 6)),
    angle = turn * ((t * s.speed) / (s.radius * (0.65 + 0.7 * a))) + a * 9 + i * 2.1,
    drift = s.radius * 0.5;
  out.x = Math.cos(angle) * radius + Math.sin(t * 0.05 + b * 6 + seed) * drift;
  out.y = (Math.sin(angle) * radius + Math.cos(t * 0.041 + a * 6 + seed) * drift) * GROUND;
  return out;
}

/**
 * The matrix of a picture whose head is up, flying (vx, vy) on the screen's ground: turned in the
 * plane of the ground, then laid down to `lies` of its height. `wing` is its span against the picture's.
 */
export function birdMatrix(
  vx: number,
  vy: number,
  lies: number,
  wing: number,
  x: number,
  y: number,
  out: Matrix,
) {
  const gy = vy / GROUND,
    d = Math.hypot(vx, gy) || 1,
    // up the picture is (ux, uy) on the ground, right of it (-uy, ux)
    ux = vx / d,
    uy = gy / d;
  return out.set(-uy * wing, ux * lies * wing, -ux, -uy * lies, x, y);
}

/** How a wing stands at time `t`: its span, and whether the picture with it drawn in is shown. */
export function wingAt(s: Soarer, phase: number, t: number) {
  const [share, rate] = s.beats,
    // it beats for a while, then glides for the rest of a round of 9 s
    round = (t / 9 + phase) % 1;
  if (round >= share) return { span: 1, drawn: false };
  const up = Math.sin(t * rate * Math.PI * 2 + phase * 20);
  return { span: 1 - 0.2 * Math.max(0, up), drawn: up > 0.35 };
}

export interface SoarGround {
  town(x: number, y: number): boolean;
  /** what is added to a tile point's screen y for the ground's height */
  elevation(x: number, y: number): number;
  /** where the shadows lie, under what stands; the birds' own layer when left out */
  shadows?: Container;
  /** the nearest piece of a place whose picture is one of `what`, within a few tiles of (x, y) */
  find?(what: RegExp, x: number, y: number): { x: number; y: number } | null;
}

interface Bird {
  s: Sprite;
  shadow: Sprite;
  phase: number;
  /** the ground's height under it, eased: a shadow slides over a cliff's edge */
  low: number;
}
interface Group {
  key: number;
  what: Soarer;
  n: number;
  seed: number;
  x: number;
  y: number;
  birds: Bird[];
}

export class Soaring {
  private readonly groups: Group[] = [];
  private readonly spare: Bird[] = [];
  private readonly at = { x: 0, y: 0 };
  private readonly on = { x: 0, y: 0 };
  private readonly matrix = new Matrix();
  private since = 1;
  private t = 0;
  private night = false;
  /** birds drawn in the last frame */
  count = 0;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly land: Land,
    private readonly ground: SoarGround,
  ) {}

  /** Whether the pictures are there; without them birdFlocks.ts keeps its own large birds. */
  get ready() {
    return this.atlas.has('land_birds/vulture');
  }

  private bird(): Bird {
    const old = this.spare.pop();
    if (old) return old;
    const make = (layer: Container, z: number) => {
      const s = new Sprite();
      s.anchor.set(0.5);
      s.eventMode = 'none';
      s.visible = false;
      s.zIndex = z;
      layer.addChild(s);
      return s;
    };
    const shadow = make(this.ground.shadows ?? this.layer, BIRD_Z - 1);
    shadow.tint = SHADE;
    return { s: make(this.layer, BIRD_Z), shadow, phase: 0, low: NaN };
  }
  private free(g: Group) {
    for (const b of g.birds) {
      b.s.visible = b.shadow.visible = false;
      b.low = NaN;
      this.spare.push(b);
    }
  }

  /** Which squares in view have birds; looked at once a second. */
  private settle(view: View, night: boolean) {
    const { land } = this,
      ox = (land.originX - land.originY) * (TILE_W / 2),
      oy = (land.originX + land.originY) * (TILE_H / 2),
      x0 = Math.floor((view.x + ox) / CELL),
      x1 = Math.floor((view.x + view.w + ox) / CELL),
      y0 = Math.floor((view.y + oy) / CELL),
      y1 = Math.floor((view.y + view.h + oy) / CELL);
    for (let i = this.groups.length - 1; i >= 0; i--) {
      const g = this.groups[i],
        cx = (g.key % 8192) - 4096,
        cy = Math.floor(g.key / 8192) - 4096;
      if (night === this.night && cx >= x0 - 1 && cx <= x1 + 1 && cy >= y0 - 1 && cy <= y1 + 1)
        continue;
      this.free(g);
      this.groups.splice(i, 1);
    }
    this.night = night;
    for (let cy = y0; cy <= y1 && this.groups.length < MOST; cy++)
      for (let cx = x0; cx <= x1 && this.groups.length < MOST; cx++) {
        const key = (cy + 4096) * 8192 + cx + 4096;
        if (this.groups.some((g) => g.key === key)) continue;
        const seed = land.seed | 0,
          x = (cx + 0.2 + hash2(cx, cy, seed + 61) * 0.6) * CELL - ox,
          y = (cy + 0.2 + hash2(cx, cy, seed + 67) * 0.6) * CELL - oy,
          tx = Math.round(x / TILE_W + y / TILE_H),
          ty = Math.round(y / TILE_H - x / TILE_W);
        if (this.ground.town(tx, ty)) continue;
        const what = soarerAt(land, tx, ty, hash2(cx, cy, seed + 71), night);
        if (!what) continue;
        const [least, most] = what.count,
          spot = what.over ? this.ground.find?.(what.over, tx, ty) : null,
          n = least + Math.floor(hash2(cx, cy, seed + 73) * (most - least + 1)),
          birds = Array.from({ length: n }, () => this.bird());
        birds.forEach((b, i) => (b.phase = hash2(key, i, 3)));
        this.groups.push({
          key,
          what,
          n,
          seed: key % 65521,
          x: spot ? (spot.x - spot.y) * (TILE_W / 2) : x,
          y: spot ? (spot.x + spot.y) * (TILE_H / 2) : y,
          birds,
        });
      }
  }

  /**
   * `dt` is real seconds, `near` how much of the birds shows (0 in the far view), `night` 0 by day to
   * 1 at deep night: the birds of the day fade out at dusk, the owls come after it.
   */
  update(dt: number, view: View, near: number, night: number) {
    this.count = 0;
    this.t += dt;
    const dark = night > 0.7,
      alpha =
        near * (dark ? Math.min(1, (night - 0.7) / 0.2) * 0.85 : Math.max(0, 1 - night / 0.7));
    if (alpha <= 0.01 || !this.ready) {
      for (const g of this.groups) for (const b of g.birds) b.s.visible = b.shadow.visible = false;
      return;
    }
    this.since += dt;
    if (this.since >= 1 || dark !== this.night) {
      this.since = 0;
      this.settle(view, dark);
    }
    for (const g of this.groups)
      for (let i = 0; i < g.n; i++) this.draw(g, i, dt, view, alpha, dark);
  }

  private draw(g: Group, i: number, dt: number, view: View, alpha: number, dark: boolean) {
    const b = g.birds[i],
      { what } = g,
      now = soarAt(what, g.seed, i, this.t, this.at),
      next = soarAt(what, g.seed, i, this.t + 0.1, this.on),
      vx = next.x - now.x,
      vy = next.y - now.y,
      gx = g.x + now.x,
      gy = g.y + now.y,
      height = what.height * (0.85 + 0.3 * hash2(g.seed, i, 9)),
      seen = (x: number, y: number) =>
        x > view.x - 24 && x < view.x + view.w + 24 && y > view.y - 24 && y < view.y + view.h + 24,
      wing = wingAt(what, b.phase, this.t),
      drawn = `land_birds/${what.bird}_beat`,
      f = this.atlas.get(
        wing.drawn && this.atlas.has(drawn) ? drawn : `land_birds/${what.bird}`,
      ).texture;
    b.s.visible = seen(gx, gy - height);
    if (b.s.visible) {
      if (b.s.texture !== f) b.s.texture = f;
      b.s.setFromMatrix(birdMatrix(vx, vy, LIES, wing.span, gx, gy - height, this.matrix));
      b.s.alpha = alpha;
      this.count++;
    }
    const hx = gx + height * SHADE_X,
      tx = hx / TILE_W + gy / TILE_H,
      ty = gy / TILE_H - hx / TILE_W,
      onLand = tx >= 0 && ty >= 0 && tx < this.land.w - 1 && ty < this.land.h - 1;
    b.shadow.visible = onLand && !dark;
    if (!b.shadow.visible) return;
    const low = this.ground.elevation(tx, ty);
    b.low = Number.isNaN(b.low) ? low : b.low + (low - b.low) * Math.min(1, dt * 5);
    b.shadow.visible = seen(hx, gy + b.low);
    if (!b.shadow.visible) return;
    if (b.shadow.texture !== f) b.shadow.texture = f;
    b.shadow.setFromMatrix(birdMatrix(vx, vy, GROUND, wing.span, hx, gy + b.low, this.matrix));
    b.shadow.alpha = SHADE_ALPHA * alpha;
  }
}
