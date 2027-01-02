import { Sprite, type Container, type Texture } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey, ELEV_PX, TILE_H, TILE_W } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { Biome, Terrain } from '../world/tiles';
import type { Season } from '../sim/weather';
import { groundFrame, type BirdSpecies } from '../art/wildlife';
import { setOwnTint } from './atmosphere';
import { animalTint } from './ambientLife';
import { MeadowLife } from './land/meadowLife';
import { overTint } from './land/coldAir';
import { darkAt } from './land/taiga';
import { BirdArt, BirdFlocks, beatFrame, type SkyWind, type View } from './birdFlocks';
import {
  FRIGHT_RADIUS,
  biomeOf,
  HOME_CELL,
  ALONE,
  PAINTED,
  WALK_SLOPE,
  apart,
  groundAt,
  homeOf,
  membersOf,
  nextMood,
  walkable,
  type GroupKind,
  type Home,
  type Land,
  type Member,
  type Mood,
} from './wildlifeRules';

/**
 * The wild animals: a few small groups that graze at the edge of the woods, on the meadows, on the
 * mountain grass and by the water, look up and make off when a train comes near or something is
 * built, and come back later. Picture only: nothing is in the simulation or the save. It owns the
 * birds too. It is off with "Building life"; for a player who asked for less motion the animals
 * stand still and no bird flies.
 */

export const MAX_GROUPS = 6;
export const MAX_WILD = 32;
/** How long a group's frightened run may take before it is out of sight anyway, seconds. */
const FLEE_LIMIT = 9;

export interface WildGround {
  /** a tree's trunk stands behind or before an animal at map point (x, y) */
  trunk?(x: number, y: number): boolean;
  /** people have set something up close by: a hut, a fold, a fire. No wild animal goes there */
  people?(x: number, y: number): boolean;
  /** trees on the tile that are not the map's: where each stands from the tile's middle */
  crowns?(x: number, y: number): readonly { ox: number; oy: number }[];
  /** nothing on the tile: no track, road, building, field or landmark, and the land is known */
  clear(x: number, y: number): boolean;
  /** something tall stands on the tile or close before it, and would hide an animal there */
  hides?(x: number, y: number): boolean;
  /** a town's tile */
  town(x: number, y: number): boolean;
  /** what is added to a tile point's screen y for the ground's height */
  elevation(x: number, y: number): number;
}

export interface WildWorld {
  wind: SkyWind;
  /** 0 day .. 1 deep night */
  night: number;
  /** the camera's: 0 in the field, 1 where the whole land shows */
  farness: number;
  /** where the trains' vehicles are drawn, world px */
  trains(): Iterable<{ x: number; y: number }>;
}

const AUTUMN_COAT = 0x8a7a78;
/** Tiles a second: a stroll and a flight. */
const PACE: Record<Member, readonly [number, number]> = {
  elk: [0.3, 1.9],
  reindeer: [0.26, 1.8],
  bear: [0.34, 1.6],
  stag: [0.35, 2.4],
  hind: [0.35, 2.4],
  fawn: [0.35, 2.3],
  boar: [0.3, 1.7],
  piglet: [0.35, 1.7],
  fox: [0.55, 2.2],
  hare: [0.6, 3],
  chamois: [0.35, 2.3],
  heron: [0.2, 2],
  stork: [0.22, 2],
  frog: [1.2, 1.6],
  drake: [0.18, 2],
  duck: [0.18, 2],
};

/** The species a wader or duck is in the air. */
const WINGS: Partial<Record<Member, BirdSpecies>> = {
  heron: 'heron',
  stork: 'stork',
  drake: 'duck',
  duck: 'duck',
};

type Act = 'graze' | 'up' | 'lower' | 'lie' | 'walk';

interface Animal {
  who: Member;
  s: Sprite;
  /** tile point, in world tiles */
  x: number;
  y: number;
  /** its own place at home, and where it is going */
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  facing: 'l' | 'r';
  act: Act;
  /** seconds left of `act`, and seconds lived */
  left: number;
  age: number;
  turns: number;
  /** 0 out of sight .. 1 there */
  seen: number;
  /** height above the ground while it flies */
  air: number;
  /** a duck's round in the air: seconds into it, or -1 */
  hop: number;
  shown: string;
}

export interface Group {
  key: number;
  home: Home;
  mood: Mood;
  time: number;
  calm: number;
  patience: number;
  animals: Animal[];
  /** tiles round the home with something on them, at the last look */
  built: number;
  /** a tile point the fright came from, in world tiles */
  fromX: number;
  fromY: number;
  threatened: boolean;
}

export class Wildlife {
  enabled = true;
  readonly groups = new Map<number, Group>();
  readonly birds: BirdFlocks;
  /** the grazed parcels' beasts, and butterflies */
  readonly meadow: MeadowLife;
  private readonly homes = new Map<number, Home | null>();
  private readonly textures = new Map<string, { t: Texture; x: number; y: number }>();
  private readonly birdArt: BirdArt;
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  private since = 1;
  /** the map's tiles when the homes were last looked for */
  private size = 0;
  private lastNow = 0;
  private night = -1;
  private tint = 0xffffff;
  /** wild animals drawn in the last frame */
  count = 0;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly land: Land,
    private readonly ground: WildGround,
  ) {
    this.birdArt = new BirdArt(atlas);
    this.birds = new BirdFlocks(atlas, layer, land, ground, this.birdArt);
    this.meadow = new MeadowLife(atlas, layer, land, ground);
  }

  // ------------------------------------------------------------------ where they may be

  private clearRound(x: number, y: number, r: number) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (!this.ground.clear(x + dx, y + dy)) return false;
    return true;
  }

  private townNear(x: number, y: number, r: number) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) if (this.ground.town(x + dx, y + dy)) return true;
    return false;
  }

  /** Whether an animal of `kind` may stand at world tile point (x, y) now. */
  private open(kind: GroupKind, x: number, y: number, shy = true) {
    const tx = Math.round(x) - this.land.originX,
      ty = Math.round(y) - this.land.originY;
    return (
      walkable(this.land, kind, tx, ty) &&
      this.ground.clear(tx, ty) &&
      !(shy && this.ground.people?.(tx, ty)) &&
      !(shy && this.ground.trunk?.(x - this.land.originX, y - this.land.originY)) &&
      (kind === 'ducks' || this.level(x - this.land.originX, y - this.land.originY))
    );
  }

  /** Whether one of the large painted animals would be lost to the eye at world point (x, y): behind a tree, or dark on dark. */
  private hidden(who: Member, x: number, y: number) {
    if (!PAINTED[who]) return false;
    const tx = Math.round(x) - this.land.originX,
      ty = Math.round(y) - this.land.originY;
    return (
      !!this.ground.hides?.(tx, ty) ||
      (biomeOf(this.land, tx, ty) === Biome.Taiga && darkAt(x, y, this.meadow.season === 'autumn'))
    );
  }

  /** Whether the ground round point (x, y) of the map is flat enough to stand on, not a rock face. */
  private level(x: number, y: number) {
    const here = this.ground.elevation(x, y),
      most = WALK_SLOPE * ELEV_PX,
      near = (dx: number, dy: number) =>
        Math.abs(this.ground.elevation(x + dx, y + dy) - here) <= most;
    return near(1, 0) && near(-1, 0) && near(0, 1) && near(0, -1);
  }

  /** Whether the home is fit to live in: room round it, and no town close by. */
  fit(home: Home) {
    const x = home.x - this.land.originX,
      y = home.y - this.land.originY;
    return (
      // the middle may lie by a hut: each animal then keeps to the ground beyond
      this.open(home.kind, home.x, home.y, false) &&
      this.clearRound(x, y, home.kind === 'ducks' ? 1 : 2) &&
      !this.townNear(x, y, 4)
    );
  }

  private builtRound(home: Home) {
    let n = 0;
    const x = home.x - this.land.originX,
      y = home.y - this.land.originY;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++)
        if (groundAt(this.land, x + dx, y + dy) >= 0 && !this.ground.clear(x + dx, y + dy)) n++;
    return n;
  }

  /**
   * Whether `who` may stop at (x, y): no other animal has its place within a body length. `going`
   * reads where each is going; otherwise its place at home. `but` is the animal asking.
   */
  private free(who: Member, x: number, y: number, mates: Animal[], but?: Animal, going = false) {
    const clear = (b: Animal) =>
      b === but || apart(who, x, y, b.who, going ? b.tx : b.hx, going ? b.ty : b.hy);
    if (!mates.every(clear)) return false;
    for (const g of this.groups.values())
      if (g.animals !== mates && !g.animals.every(clear)) return false;
    return true;
  }

  /** The open, free place nearest (x, y), looked for outward in a widening spiral. */
  private spot(
    kind: GroupKind,
    who: Member,
    x: number,
    y: number,
    mates: Animal[],
    but?: Animal,
    going = false,
  ) {
    let near: { x: number; y: number } | null = null;
    for (let i = 0; i < 80; i++) {
      // the golden angle: every step looks a new way
      const r = Math.sqrt(i) * 0.4,
        px = x + Math.cos(i * 2.39996) * r,
        py = y + Math.sin(i * 2.39996) * r;
      if (
        !this.open(kind, px, py) ||
        this.hidden(who, px, py) ||
        !this.free(who, px, py, mates, but, going)
      )
        continue;
      // a stag against a trunk grows branches: the first place clear of trees, if there is one
      if (kind !== 'deer' || !this.meadow.hidden(px, py, -40)) return { x: px, y: py };
      near ??= { x: px, y: py };
    }
    return near;
  }

  private create(key: number, home: Home): Group {
    const animals: Animal[] = [];
    let hinds = 0;
    membersOf(home.kind, home.seed).forEach((who, i) => {
      // the painted one has her fawn beside her: twice in one herd it is seen to be the same picture
      if (who === 'hind' && hinds++ && this.atlas.has('land_forest/doe')) return;
      // its own spot, within a tile and a half of the home; one with no room stays away
      const at = this.spot(
        home.kind,
        who,
        home.x + (hash2(home.seed, i, 1) - 0.5) * 3,
        home.y + (hash2(home.seed, i, 2) - 0.5) * 3,
        animals,
      );
      if (!at) return;
      const { x, y } = at;
      const s = new Sprite({ cullable: true });
      s.eventMode = 'none';
      s.visible = false;
      this.layer.addChild(s);
      setOwnTint(s, this.coat(who));
      animals.push({
        who,
        s,
        x,
        y,
        hx: x,
        hy: y,
        tx: x,
        ty: y,
        facing: hash2(home.seed, i, 3) < 0.5 ? 'l' : 'r',
        act: 'graze',
        left: hash2(home.seed, i, 4) * 6,
        age: hash2(home.seed, i, 5) * 10,
        turns: 0,
        seen: 1,
        air: 0,
        hop: -1,
        shown: '',
      });
    });
    return {
      key,
      home,
      mood: 'graze',
      time: 0,
      calm: 1e3,
      patience: 25 + hash2(home.seed, 0, 6) * 35,
      animals,
      built: this.builtRound(home),
      fromX: home.x,
      fromY: home.y,
      threatened: false,
    };
  }

  /**
   * Trees are drawn a little after the ground they stand on: an animal that finds a trunk at its
   * place goes to another close by, at once where it has not yet stirred.
   */
  private offTrunks(g: Group) {
    const { trunk } = this.ground,
      { originX, originY } = this.land;
    if (!trunk || g.mood !== 'graze' || g.home.kind === 'ducks') return;
    for (const a of g.animals) {
      if (a.x !== a.tx || a.y !== a.ty || !trunk(a.x - originX, a.y - originY)) continue;
      const at = this.spot(g.home.kind, a.who, a.x, a.y, g.animals, a);
      if (!at) continue;
      a.tx = a.hx = at.x;
      a.ty = a.hy = at.y;
      if (a.turns) {
        a.act = 'walk';
        this.face(a, a.tx - a.x, a.ty - a.y);
      } else {
        a.x = at.x;
        a.y = at.y;
      }
    }
  }

  private drop(g: Group) {
    for (const a of g.animals) a.s.destroy();
    this.groups.delete(g.key);
  }

  /** Make the groups whose homes are in or near the view, and forget the far ones. */
  settle(view: View) {
    const { originX, originY } = this.land,
      // the view's corners in world tiles
      tx = (x: number, y: number) => x / TILE_W + y / TILE_H + originX,
      ty = (x: number, y: number) => y / TILE_H - x / TILE_W + originY,
      right = view.x + view.w,
      bottom = view.y + view.h,
      x0 = Math.floor(tx(view.x, view.y) / HOME_CELL),
      x1 = Math.floor(tx(right, bottom) / HOME_CELL),
      y0 = Math.floor(ty(right, view.y) / HOME_CELL),
      y1 = Math.floor(ty(view.x, bottom) / HOME_CELL),
      inView = (home: Home, margin: number) => {
        const x = home.x - originX,
          y = home.y - originY,
          sx = (x - y) * (TILE_W / 2),
          sy = (x + y) * (TILE_H / 2);
        return (
          sx > view.x - margin &&
          sx < right + margin &&
          sy > view.y - margin &&
          sy < bottom + margin
        );
      };
    // land bought: a square whose candidates ran off the map is asked again
    if (this.land.w * this.land.h !== this.size) {
      this.size = this.land.w * this.land.h;
      this.homes.clear();
    }
    for (const g of this.groups.values()) if (!inView(g.home, 500)) this.drop(g);
    let count = 0;
    for (const g of this.groups.values()) count += g.animals.length;
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const key = (cy + 4096) * 8192 + cx + 4096;
        if (this.groups.has(key) || this.groups.size >= MAX_GROUPS) continue;
        let home = this.homes.get(key);
        if (home === undefined) {
          home = homeOf(this.land, cx, cy);
          this.homes.set(key, home);
        }
        if (!home || !inView(home, 120) || !this.fit(home)) continue;
        const g = this.create(key, home);
        if (count + g.animals.length > MAX_WILD) {
          for (const a of g.animals) a.s.destroy();
          continue;
        }
        count += g.animals.length;
        this.groups.set(key, g);
      }
  }

  // ------------------------------------------------------------------ fright

  /** Look round every group for a train or something new built. */
  private watch(world: WildWorld) {
    for (const g of this.groups.values()) g.threatened = false;
    if (!this.groups.size) return;
    const { originX, originY } = this.land,
      r2 = FRIGHT_RADIUS * FRIGHT_RADIUS;
    for (const p of world.trains()) {
      const x = p.x / TILE_W + p.y / TILE_H + originX,
        y = p.y / TILE_H - p.x / TILE_W + originY;
      for (const g of this.groups.values())
        if ((g.home.x - x) ** 2 + (g.home.y - y) ** 2 < r2) {
          g.threatened = true;
          g.fromX = x;
          g.fromY = y;
        }
    }
    for (const g of this.groups.values()) {
      const built = this.builtRound(g.home);
      if (built > g.built) {
        g.threatened = true;
        this.findBuilding(g);
      }
      g.built = built;
      // built over, or a town grown up to it
      if (!this.fit(g.home)) g.threatened = true;
    }
  }

  private findBuilding(g: Group) {
    const x = g.home.x - this.land.originX,
      y = g.home.y - this.land.originY;
    for (let r = 0; r <= 4; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (!this.ground.clear(x + dx, y + dy)) {
            g.fromX = g.home.x + dx;
            g.fromY = g.home.y + dy;
            return;
          }
  }

  /** Where the group runs: away from the fright, into the trees if it can, over open ground only. */
  cover(g: Group): { x: number; y: number } | null {
    const { home } = g;
    let ax = home.x - g.fromX,
      ay = home.y - g.fromY;
    const m = Math.hypot(ax, ay) || 1;
    ax /= m;
    ay /= m;
    let best: { x: number; y: number } | null = null,
      score = -Infinity;
    for (let i = 0; i < 16; i++)
      for (const reach of [7, 5, 3.5]) {
        const a = (i / 16) * Math.PI * 2,
          dx = Math.cos(a),
          dy = Math.sin(a);
        let ok = true;
        for (let s = 0.5; ok && s <= reach; s += 0.5)
          ok = this.open(g.home.kind, home.x + dx * s, home.y + dy * s);
        if (!ok) continue;
        const x = home.x + dx * reach,
          y = home.y + dy * reach,
          wood =
            groundAt(
              this.land,
              Math.round(x) - this.land.originX,
              Math.round(y) - this.land.originY,
            ) === Terrain.Forest,
          // across the screen reads as running; straight up or down it does not
          s = (dx * ax + dy * ay) * 2.5 + (wood ? 1.5 : 0) + reach * 0.15 + Math.abs(dx - dy) * 0.3;
        if (s > score) {
          score = s;
          best = { x, y };
        }
      }
    return best;
  }

  private turnTo(g: Group, mood: Mood) {
    g.mood = mood;
    g.time = 0;
    if (mood === 'alert' || mood === 'graze')
      for (const a of g.animals) {
        a.left = 1 + hash2(g.home.seed, ++a.turns, 7) * 4;
        // one on its way walks on to its own place, alarmed or not: stopped half way it could
        // stand on another's
        a.tx = a.hx;
        a.ty = a.hy;
        const off = a.x !== a.tx || a.y !== a.ty;
        a.act = off ? 'walk' : mood === 'alert' ? 'up' : 'graze';
        if (off) this.face(a, a.tx - a.x, a.ty - a.y);
      }
    if (mood === 'flee') {
      const to = this.cover(g);
      // nobody has a place in cover yet
      for (const a of g.animals) {
        a.tx = Infinity;
        a.ty = Infinity;
      }
      for (const a of g.animals) {
        a.hop = -1;
        const x = to ? to.x + a.hx - g.home.x : a.x,
          y = to ? to.y + a.hy - g.home.y : a.y,
          at = this.spot(g.home.kind, a.who, x, y, g.animals, a, true);
        a.tx = at ? at.x : a.x;
        a.ty = at ? at.y : a.y;
        this.face(a, a.tx - a.x, a.ty - a.y);
      }
    }
    if (mood === 'return')
      for (const a of g.animals) {
        a.tx = a.hx;
        a.ty = a.hy;
        this.face(a, a.tx - a.x, a.ty - a.y);
      }
  }

  private face(a: Animal, dx: number, dy: number) {
    if (Math.abs(dx - dy) > 0.01) a.facing = dx - dy > 0 ? 'r' : 'l';
  }

  /** Move toward (tx, ty) at `pace`; true once there. */
  private walk(a: Animal, pace: number, dt: number) {
    const dx = a.tx - a.x,
      dy = a.ty - a.y,
      d = Math.hypot(dx, dy),
      step = pace * dt;
    if (d <= step) {
      a.x = a.tx;
      a.y = a.ty;
      return true;
    }
    a.x += (dx / d) * step;
    a.y += (dy / d) * step;
    this.face(a, dx, dy);
    return false;
  }

  /** What an animal at peace does next. */
  private choose(g: Group, a: Animal) {
    const seed = g.home.seed,
      r = hash2(seed, ++a.turns, 11 + Math.floor(a.hx * 7)),
      long = hash2(seed, a.turns, 13),
      resting = g.animals.some((b) => b !== a && b.act === 'lie'),
      water = g.home.kind === 'ducks';
    if (a.who === 'frog') {
      a.act = r < 0.25 ? 'walk' : 'up';
      a.left = 2 + long * 8;
    } else if (a.act === 'graze' && r < 0.45) {
      a.act = 'lower';
      a.left = 0.35;
      return;
    } else if (r < 0.5) {
      a.act = 'graze';
      a.left = 3 + long * 7;
    } else if (r < 0.68) {
      a.act = 'up';
      a.left = 1.2 + long * 2.5;
    } else if (r < 0.92 || resting || water || WINGS[a.who]) {
      a.act = 'walk';
      a.left = 8;
    } else {
      a.act = 'lie';
      a.left = 14 + long * 20;
    }
    if (a.act !== 'walk') return;
    const x = g.home.x + (hash2(seed, a.turns, 17) - 0.5) * 3.2,
      y = g.home.y + (hash2(seed, a.turns, 19) - 0.5) * 3.2;
    if (
      this.open(g.home.kind, x, y) &&
      this.open(g.home.kind, (x + a.x) / 2, (y + a.y) / 2) &&
      !this.hidden(a.who, x, y) &&
      this.free(a.who, x, y, g.animals, a)
    ) {
      a.tx = a.hx = x;
      a.ty = a.hy = y;
      this.face(a, x - a.x, y - a.y);
    } else {
      a.act = 'up';
      a.left = 1;
    }
  }

  // ------------------------------------------------------------------ a frame

  private act(g: Group, dt: number, real: number) {
    g.time += real;
    g.calm = g.threatened ? 0 : g.calm + real;
    const scared = g.mood === 'flee' || g.mood === 'alert' || g.mood === 'return';
    let arrived = true;
    for (const a of g.animals) {
      // a frightened animal moves on real time: a player builds with the game paused
      const t = scared ? real : dt,
        flies = WINGS[a.who],
        [stroll, run] = PACE[a.who];
      a.age += t;
      if (g.mood === 'graze') {
        a.left -= dt;
        a.seen = Math.min(1, a.seen + real);
        if (a.act === 'walk' && this.walk(a, stroll, dt)) a.left = 0;
        if (a.who === 'drake' || a.who === 'duck') this.hop(g, a, dt);
        // a walk is finished first: left off half way, it would stand on another's place
        const under = a.act === 'walk' && (a.x !== a.tx || a.y !== a.ty);
        if (a.left <= 0 && !under) this.choose(g, a);
      } else if (g.mood === 'alert') {
        if (a.act === 'walk' && this.walk(a, stroll, real)) a.act = 'up';
      } else if (g.mood === 'flee') {
        const there = this.walk(a, flies ? run * 1.4 : run, real) || g.time > FLEE_LIMIT;
        if (flies) a.air = Math.min(60, a.air + real * 34);
        // into the trees: it fades as it gets there
        a.seen = there
          ? Math.max(0, a.seen - real * 1.4)
          : flies
            ? Math.max(0, 1 - Math.max(0, g.time - 2.4) * 0.6)
            : a.seen;
        if (!there || a.seen > 0) arrived = false;
      } else if (g.mood === 'return') {
        a.seen = Math.min(1, a.seen + real * 1.2);
        const there = this.walk(a, flies ? run : stroll * 2.4, flies ? real : dt);
        if (flies) a.air = there ? 0 : Math.min(60, Math.hypot(a.tx - a.x, a.ty - a.y) * 11);
        if (!there) arrived = false;
      } else if (g.mood === 'hidden') a.seen = 0;
    }
    const next = nextMood(g.mood, {
      time: g.time,
      threatened: g.threatened,
      arrived,
      calm: g.calm,
      patience: g.patience,
    });
    // a home that has been built over stays empty
    if (next !== g.mood && !(next === 'return' && !this.fit(g.home))) this.turnTo(g, next);
  }

  /** Now and then a duck gets up, flies a round and comes down where it left. */
  private hop(g: Group, a: Animal, dt: number) {
    if (a.hop < 0) {
      // one roll every few seconds of its life
      const n = Math.floor(a.age / 9);
      if (
        n !== Math.floor((a.age - dt) / 9) &&
        hash2(g.home.seed + n, Math.floor(a.hx * 9), 23) < 0.14
      )
        a.hop = 0;
      return;
    }
    a.hop += dt;
    const T = 7;
    if (a.hop >= T) {
      a.hop = -1;
      a.x = a.hx;
      a.y = a.hy;
      a.air = 0;
      return;
    }
    const u = a.hop / T,
      c = u * Math.PI * 2;
    a.x = a.hx + Math.sin(c) * 2.2;
    a.y = a.hy - (1 - Math.cos(c)) * 1.1;
    a.air = Math.sin(u * Math.PI) * 34;
    a.act = 'graze';
    a.left = 1;
  }

  /** The pose's frame: what it does, or how it moves. */
  private pose(g: Group, a: Animal): string {
    const moving =
        (g.mood === 'flee' ||
          g.mood === 'return' ||
          ((g.mood === 'graze' || g.mood === 'alert') && a.act === 'walk')) &&
        (a.x !== a.tx || a.y !== a.ty),
      running = moving && g.mood === 'flee',
      who = a.who;
    if (who === 'frog') return moving ? 'run0' : 'up';
    if (who === 'drake' || who === 'duck')
      return !moving && a.act === 'graze' && a.age % 6 < 1.6
        ? 'graze'
        : Math.floor(a.age * 1.4) % 2
          ? 'swim1'
          : 'swim0';
    const wader = who === 'heron' || who === 'stork';
    if (moving) {
      if (running && !wader) return Math.floor(a.age * 7) % 2 ? 'run1' : 'run0';
      return `walk${Math.floor(a.age * (wader ? 4 : who === 'hare' || who === 'piglet' ? 8 : 5)) % 4}`;
    }
    if (g.mood !== 'graze') return 'up';
    // grazing: now and then the head comes half up to chew
    if (a.act === 'graze') return a.age % 3.4 < 0.5 ? 'lower' : 'graze';
    if (a.act === 'walk') return 'up';
    return wader && a.act === 'lie' ? 'up' : a.act;
  }

  /**
   * An animal painted in one stance: it stands in it, or walks through its four steps, and is
   * mirrored to look the other way (the picture looks left).
   */
  private showPainted(g: Group, a: Animal, base: string) {
    const pose = this.pose(g, a),
      steps = /^(walk|run)/.test(pose)
        ? `_walk${Math.floor(a.age * (pose[0] === 'r' ? 9 : 3.4)) % 4}`
        : '',
      stepped = this.atlas.has(base + steps),
      one = stepped ? base + steps : base,
      // the other way round it has a picture of its own, as its shade falls the same way
      turned = a.facing === 'r' && this.atlas.has(`${one}_m`),
      key = turned ? `${one}_m` : one;
    if (key !== a.shown && this.atlas.has(key)) {
      const f = this.atlas.get(key);
      a.s.texture = f.texture;
      a.s.anchor.set(f.anchorX, f.anchorY);
      a.shown = key;
    }
    a.s.scale.x = Math.abs(a.s.scale.x) * (a.facing === 'r' && !turned ? -1 : 1);
    // one without steps rises and falls a little as it goes
    return steps && !stepped ? Math.abs(Math.sin(a.age * 9)) * 0.9 : 0;
  }

  /** The tint of an animal now: a moose is near black in autumn, and stands out on the brown ground. */
  private coat(who: Member) {
    return who === 'elk' && this.meadow.season === 'autumn'
      ? overTint(AUTUMN_COAT, this.tint)
      : this.tint;
  }
  setSeason(season: Season) {
    this.meadow.season = season;
    for (const g of this.groups.values())
      for (const a of g.animals) setOwnTint(a.s, this.coat(a.who));
  }

  private show(g: Group, a: Animal, alpha: number) {
    const x = a.x - this.land.originX,
      y = a.y - this.land.originY,
      visible = a.seen * alpha;
    // built over where it stands: gone at once
    const ok = visible > 0.02 && (a.air > 1 || this.ground.clear(Math.round(x), Math.round(y)));
    a.s.visible = ok;
    if (!ok) return;
    const wings = a.air > 1 ? WINGS[a.who] : undefined,
      wx = (x - y) * (TILE_W / 2),
      wy = (x + y) * (TILE_H / 2) + this.ground.elevation(x, y) - a.air,
      own = PAINTED[a.who],
      painted = this.atlas.has(own ?? 'land_forest/stag') ? own : undefined;
    if (painted === null) {
      a.s.visible = false;
      return;
    }
    if (painted) {
      const alone = ALONE[a.who],
        other = !!alone && a !== g.animals[0] && this.atlas.has(alone);
      this.showPainted(g, a, other ? alone : painted);
      // young and old
      if (other) {
        const k = 0.8 + 0.28 * hash2(Math.round(a.hx * 64), Math.round(a.hy * 64), 5);
        a.s.scale.set(Math.sign(a.s.scale.x) * k, k);
      }
    } else if (wings) {
      let dx = a.tx - a.x,
        dy = a.ty - a.y;
      if (a.hop >= 0) {
        const c = (a.hop / 7) * Math.PI * 2;
        dx = Math.cos(c) * 2.2;
        dy = -Math.sin(c) * 1.1;
      }
      this.birdArt.pose(a.s, wings, (dx - dy) * 2, dx + dy, beatFrame(a.age * 3.4, 0));
      a.shown = '';
    } else {
      const key = groundFrame(a.who, this.pose(g, a), a.facing);
      if (key !== a.shown) {
        let f = this.textures.get(key);
        if (!f) {
          const info = this.atlas.get(key);
          f = { t: info.texture, x: info.anchorX, y: info.anchorY };
          this.textures.set(key, f);
        }
        a.s.texture = f.t;
        a.s.anchor.set(f.x, f.y);
        a.s.scale.set(1);
        a.s.skew.set(0);
        a.shown = key;
      }
    }
    a.s.position.set(Math.round(wx * 2) / 2, Math.round(wy * 2) / 2);
    a.s.alpha = visible;
    a.s.zIndex = a.air > 1 ? 1e7 : depthKey(Math.round(x), Math.round(y), 12);
    this.count++;
  }

  /**
   * A frame. `dt` is the game's (0 while paused: a grazing animal stands as it is), `real` the
   * clock's own, worked out here when not given.
   */
  update(dt: number, view: View, world: WildWorld, real?: number) {
    const now = typeof performance === 'undefined' ? 0 : performance.now() / 1000,
      r = real ?? (this.lastNow ? Math.min(0.1, now - this.lastNow) : 0);
    this.lastNow = now;
    this.count = 0;
    // none in the far view
    const near = Math.max(0, Math.min(1, (0.3 - world.farness) / 0.15)),
      shown = this.enabled ? near : 0;
    this.birds.update(
      r,
      view,
      world.wind,
      this.still ? 0 : shown * Math.max(0, 1 - world.night / 0.7),
    );
    this.meadow.update(dt, view, shown, world.night, world.wind.strength, this.still);
    if (!shown) {
      for (const g of this.groups.values()) for (const a of g.animals) a.s.visible = false;
      return;
    }
    const step = Math.round(Math.max(0, Math.min(1, world.night)) * 32);
    if (step !== this.night) {
      this.night = step;
      this.tint = animalTint(step / 32);
      for (const g of this.groups.values())
        for (const a of g.animals) setOwnTint(a.s, this.coat(a.who));
    }
    this.since += r;
    if (this.since >= 0.4) {
      this.since = 0;
      this.settle(view);
      for (const g of this.groups.values()) this.offTrunks(g);
      if (!this.still) this.watch(world);
      // for less motion nothing walks off: a group with something built on it just goes
      else for (const g of this.groups.values()) if (!this.fit(g.home)) this.drop(g);
    }
    for (const g of this.groups.values()) {
      if (!this.still) this.act(g, dt, r);
      for (const a of g.animals) this.show(g, a, shown);
    }
  }
}
