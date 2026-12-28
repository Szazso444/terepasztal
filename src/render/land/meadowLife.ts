/**
 * What lives on the grassland beside the wild animals (wildlife.ts, which owns this): a few sheep,
 * cows or horses on every grazed parcel, butterflies over what is in flower, and a lark that hangs
 * singing over the open grass. Picture only, no more than some thirty sprites, all in true size. The
 * beasts stand and graze, lift their heads, and now and then go a step or two; they are indoors in
 * winter. Butterflies fly by day while something flowers.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import { depthKey, TILE_H, TILE_W } from '../../engine/iso';
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import { climateAtIndex, Biome, Terrain, type GameMap } from '../../world/tiles';
import { animalTint } from '../ambientLife';
import { isTree } from '../assetScale';
import { setOwnTint } from '../atmosphere';
import {
  bloomAt,
  edgeOf,
  onLand,
  parcelAt,
  parcelsIn,
  pastureOf,
  pathAt,
  rangesIn,
  type Parcel,
} from './meadows';
import { placesFor } from './places';

export const MAX_BEASTS = 32;
export const MAX_FLIERS = 14;
/** World px a flier may be out of the view before it is taken elsewhere. */
const AWAY = 40;
/** Seconds between two looks at what is in the view. */
const LOOK = 0.5;

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MeadowGround {
  /** nothing built, laid or standing on the tile */
  clear(x: number, y: number): boolean;
  /** trees on the tile that are not the map's: where each stands from the tile's middle */
  crowns?(x: number, y: number): readonly { ox: number; oy: number }[];
  /** what is added to a tile point's screen y for the ground's height */
  elevation(x: number, y: number): number;
}
export type Land = Pick<GameMap, 'w' | 'h' | 'seed' | 'originX' | 'originY' | 'terrain'> &
  Partial<Pick<GameMap, 'biome' | 'climate' | 'props'>>;

type Kind = 'sheep' | 'cow' | 'horse';
/** Each kind's pictures: grazing, head up, and lying where there is one. */
const STANCES: Record<Kind, readonly string[]> = {
  sheep: ['sheep_graze', 'sheep_up'],
  cow: ['cow_graze', 'cow_up', 'cow_lie'],
  // (in the coat of the one: COATS)
  horse: ['graze', 'up'],
};
/** Which way the picture looks: grazing sheep and horses to the right, the others to the left. */
const LOOKS_RIGHT = /^(sheep_graze|horse_(\w+_)?graze|horse_mare|horse_foal)$/;
/** The coats of horses: bay, dark and grey. */
const COATS = ['horse_', 'horse_dark_', 'horse_grey_'] as const;
/** How far one keeps from another, tiles. */
const APART: Record<Kind, number> = { sheep: 0.55, cow: 0.8, horse: 0.85 };
const HERD: Record<Kind, readonly [number, number]> = { sheep: [8, 4], cow: [5, 3], horse: [5, 2] };

/** How much of the evening's colour a beast takes: a white patch on it stays white. */
const DUSKED = 0.6;
const NOTHING = { occupied: () => false, paved: () => false, deck: () => false };

interface Beast {
  s: Sprite;
  kind: Kind;
  /** the picture of one that has but one: a black sheep, a mare with her foal */
  only?: string;
  coat: string;
  seed: number;
  /** world tiles: where it stands and where it goes */
  x: number;
  y: number;
  tx: number;
  ty: number;
  right: boolean;
  stance: number;
  /** seconds left of what it does, and how often it has chosen */
  left: number;
  turns: number;
}
interface Flier {
  s: Sprite;
  lark: boolean;
  /** its middle, world tiles */
  x: number;
  y: number;
  seed: number;
  /** seconds it has flown here */
  age: number;
  seen: number;
  home: boolean;
}

/** The beasts of parcel `p`: which kind, and how many. */
export function herdOf(p: Parcel): { kind: Kind; count: number } | null {
  if (p.use === 'range')
    return {
      kind: hash2(p.own, 1, 5501) < 0.5 ? 'cow' : 'sheep',
      count: 4 + Math.floor(hash2(p.own, 2, 5501) * 4),
    };
  if (p.use !== 'pasture') return null;
  const r = hash2(p.own, 1, 5501),
    kind: Kind = r < 0.5 ? 'sheep' : r < 0.8 ? 'cow' : 'horse',
    [least, more] = HERD[kind];
  return { kind, count: least + Math.floor(hash2(p.own, 2, 5501) * (more + 1)) };
}

export class MeadowLife {
  season: Season = 'summer';
  private readonly herds = new Map<Parcel, Beast[]>();
  private readonly fliers: Flier[] = [];
  private since = LOOK;
  private tries = 0;
  private tint = 0xffffff;
  private night = -1;

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly land: Land,
    private readonly ground: MeadowGround,
  ) {}

  get count() {
    let n = this.fliers.length;
    for (const herd of this.herds.values()) n += herd.length;
    return n;
  }

  /** Open grass of the grassland with nothing on it, at world tile point (x, y). */
  private open(x: number, y: number) {
    const { land } = this,
      tx = Math.round(x) - land.originX,
      ty = Math.round(y) - land.originY;
    if (tx < 0 || ty < 0 || tx >= land.w || ty >= land.h) return false;
    const i = ty * land.w + tx;
    return (
      land.terrain[i] === Terrain.Grass &&
      (!land.biome || climateAtIndex(land as GameMap, i) === Biome.Plains) &&
      this.ground.clear(tx, ty)
    );
  }
  /** Whether a tile beside world point (x, y) is wood. */
  private wooded(x: number, y: number) {
    const { land } = this,
      tx = Math.round(x) - land.originX,
      ty = Math.round(y) - land.originY;
    for (let v = Math.max(0, ty - 1); v <= Math.min(land.h - 1, ty + 1); v++)
      for (let u = Math.max(0, tx - 1); u <= Math.min(land.w - 1, tx + 1); u++)
        if (land.terrain[v * land.w + u] === Terrain.Forest) return true;
    return false;
  }
  /**
   * A tree stands before world point (x, y) on the screen and would hide a beast there, or, with
   * `behind` below 0 px, so near behind it that the beast would stand against its trunk.
   */
  hidden(x: number, y: number, behind = -8) {
    const { props, w, originX, originY } = this.land,
      px = x - originX,
      py = y - originY,
      tx = Math.round(px),
      ty = Math.round(py);
    for (let dy = -1; dy <= 4; dy++)
      for (let dx = -1; dx <= 4; dx++) {
        if (tx + dx < 0 || tx + dx >= w) continue;
        const own = props?.get((ty + dy) * w + tx + dx)?.filter((p) => isTree(p.kind)) ?? [];
        for (const p of [...own, ...(this.ground.crowns?.(tx + dx, ty + dy) ?? [])]) {
          const ax = tx + dx + p.ox - px,
            ay = ty + dy + p.oy - py,
            low = (ax + ay) * (TILE_H / 2);
          // the crown and half a beast to either side, from the trunk's foot to the crown's top
          if (Math.abs(ax - ay) * (TILE_W / 2) < 50 && low > behind && low < 80) return true;
        }
      }
    return false;
  }
  /** What stands low on a tile, a tuft or a stone, by tile. */
  private readonly low = new Map<number, readonly { x: number; y: number }[]>();
  private lowOn(tx: number, ty: number) {
    const key = ty * this.land.w + tx;
    let list = this.low.get(key);
    if (!list)
      this.low.set(
        key,
        (list =
          this.land.biome && this.land.props
            ? placesFor(this.land as GameMap, tx, ty, NOTHING).filter((p) => !p.flat)
            : []),
      );
    return list;
  }
  /** A tuft or a stone stands right before a beast at world point (x, y), or it would stand on one. */
  private screened(x: number, y: number) {
    const px = x - this.land.originX,
      py = y - this.land.originY;
    for (let ty = Math.round(py) - 1; ty <= Math.round(py) + 1; ty++)
      for (let tx = Math.round(px) - 1; tx <= Math.round(px) + 1; tx++) {
        if (tx < 0 || ty < 0 || tx >= this.land.w || ty >= this.land.h) continue;
        for (const p of this.lowOn(tx, ty)) {
          const ax = p.x - px,
            ay = p.y - py,
            down = (ax + ay) * (TILE_H / 2);
          if (Math.abs(ax - ay) * (TILE_W / 2) < 24 && down > -4 && down < 20) return true;
        }
      }
    return false;
  }
  private at(x: number, y: number) {
    const tx = x - this.land.originX,
      ty = y - this.land.originY;
    return {
      x: (tx - ty) * (TILE_W / 2),
      y: (tx + ty) * (TILE_H / 2) + this.ground.elevation(tx, ty),
      z: depthKey(Math.round(tx), Math.round(ty), 12),
    };
  }
  private sprite() {
    const s = new Sprite({ cullable: true });
    s.eventMode = 'none';
    s.visible = false;
    this.layer.addChild(s);
    setOwnTint(s, this.tint, DUSKED);
    return s;
  }
  private wear(s: Sprite, id: string) {
    const f = this.atlas.get(`land_plains/${id}`);
    if (s.texture === f.texture) return;
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
  }

  /** The world tiles the view reaches over: the first and the last. */
  private span(view: View) {
    const { originX, originY } = this.land,
      right = view.x + view.w,
      low = view.y + view.h;
    return [
      view.x / TILE_W + view.y / TILE_H + originX,
      view.y / TILE_H - right / TILE_W + originY,
      right / TILE_W + low / TILE_H + originX,
      low / TILE_H - view.x / TILE_W + originY,
    ] as const;
  }
  private inView(view: View, x: number, y: number, margin: number) {
    const p = this.at(x, y);
    return (
      p.x > view.x - margin &&
      p.x < view.x + view.w + margin &&
      p.y > view.y - margin &&
      p.y < view.y + view.h + margin
    );
  }

  /** Herds that came into the view are set out, those far from it go. */
  private settle(view: View) {
    let beasts = 0;
    for (const [p, herd] of this.herds) {
      if (
        this.season !== 'winter' &&
        this.inView(view, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, 700)
      ) {
        beasts += herd.length;
        continue;
      }
      for (const b of herd) b.s.destroy();
      this.herds.delete(p);
    }
    if (this.season === 'winter') return;
    const { seed } = this.land,
      span = this.span(view);
    for (const p of [...parcelsIn(seed, ...span), ...rangesIn(seed, ...span)]) {
      const herd = herdOf(p);
      if (!herd || this.herds.has(p) || beasts + herd.count > MAX_BEASTS) continue;
      if (!this.inView(view, (p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, 400)) continue;
      const list = this.gather(p, herd.kind, herd.count);
      this.herds.set(p, list);
      beasts += list.length;
    }
  }
  private gather(p: Parcel, kind: Kind, count: number) {
    const list: Beast[] = [],
      roll = (k: number, n: number) => hash2(p.own + k, n, 5503),
      // they keep together, as near the middle as the trees leave them in sight
      [hx, hy] = pastureOf(this.land.seed, p)?.herd ?? [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2],
      spots = Array.from({ length: 40 }, (_, n) => {
        const r = Math.sqrt(n) * 0.45,
          a = n * 2.39996 + p.own;
        return { x: hx + Math.cos(a) * r, y: hy + Math.sin(a) * r };
      }),
      { x: cx, y: cy } = spots.find((q) => this.room(p, q.x, q.y, [])) ?? spots[0];
    for (let k = 1; k <= count; k++)
      for (let t = 0; t < 14; t++) {
        const x = cx + (roll(k, 30 + t) - 0.5) * (2.6 + t * 0.25),
          y = cy + (roll(k, 60 + t) - 0.5) * (2.6 + t * 0.25);
        if (!this.room(p, x, y, list)) continue;
        list.push({
          s: this.sprite(),
          kind,
          ...(kind === 'sheep' && k === count && { only: 'sheep_black' }),
          ...(kind === 'horse' && k === 1 && { only: 'horse_mare' }),
          coat: COATS[(k + (p.own % 3)) % 3],
          seed: Math.floor(roll(k, 3) * 1e6),
          ...{ x, y, tx: x, ty: y },
          right: roll(k, 4) < 0.5,
          stance: roll(k, 5) < 0.65 ? 0 : 1,
          left: roll(k, 6) * 9,
          turns: 0,
        });
        break;
      }
    return list;
  }
  private room(p: Parcel, x: number, y: number, herd: readonly Beast[], but?: Beast) {
    const used = pastureOf(this.land.seed, p);
    // at the edge of a wood it would stand in the ferns
    if (this.wooded(x, y)) return false;
    // those in the open keep out of the fields and off their hedges
    if (p.use === 'range' && parcelAt(this.land.seed, x, y, 0.9)) return false;
    return (
      edgeOf(p, x, y) > 0.8 &&
      !(used && [used.tree, used.trough].some(([a, b]) => Math.hypot(a - x, b - y) < 1)) &&
      this.open(x, y) &&
      // it would hide the flowers, and they its legs
      bloomAt(this.land.seed, x, y).deep < 0 &&
      !this.hidden(x, y) &&
      !this.screened(x, y) &&
      herd.every((b) => b === but || Math.hypot(b.tx - x, b.ty - y) > APART[b.kind])
    );
  }

  /** What a beast does next. */
  private choose(p: Parcel, b: Beast, herd: readonly Beast[]) {
    const r = hash2(b.seed, ++b.turns, 5511),
      long = hash2(b.seed, b.turns, 5513);
    b.left = 5 + long * 11;
    if (r < 0.24) {
      const a = hash2(b.seed, b.turns, 5517) * Math.PI * 2,
        x = b.x + Math.cos(a) * 0.55,
        y = b.y + Math.sin(a) * 0.55;
      if (this.room(p, x, y, herd, b)) {
        b.tx = x;
        b.ty = y;
        b.right = x - b.x - (y - b.y) > 0;
      }
    }
    const lies = STANCES[b.kind].length > 2 && r > 0.88;
    b.stance = b.tx !== b.x ? 1 : lies ? 2 : r < 0.72 ? 0 : 1;
    if (lies) b.left += 25;
  }
  private graze(dt: number, alpha: number) {
    for (const [p, herd] of this.herds)
      for (const b of herd) {
        const dx = b.tx - b.x,
          dy = b.ty - b.y,
          d = Math.hypot(dx, dy),
          step = 0.11 * dt;
        if (d > step) {
          b.x += (dx / d) * step;
          b.y += (dy / d) * step;
        } else {
          b.x = b.tx;
          b.y = b.ty;
          if (dt > 0 && (b.left -= dt) <= 0) this.choose(p, b, herd);
        }
        const ok = this.ground.clear(
          Math.round(b.x) - this.land.originX,
          Math.round(b.y) - this.land.originY,
        );
        b.s.visible = ok && alpha > 0.02;
        if (!b.s.visible) continue;
        const id = b.only ?? (b.kind === 'horse' ? b.coat : '') + STANCES[b.kind][b.stance],
          at = this.at(b.x, b.y);
        // turned about it is a picture of its own, as the shade falls the same way
        const turned = LOOKS_RIGHT.test(id) !== b.right,
          other = turned && this.atlas.has(`land_plains/${id}_m`);
        this.wear(b.s, other ? `${id}_m` : id);
        b.s.scale.x = turned && !other ? -1 : 1;
        // a step lifts it by half a pixel
        const lift = d > step ? Math.abs(Math.sin((b.x + b.y) * 24)) * 0.5 : 0;
        b.s.position.set(Math.round(at.x * 4) / 4, Math.round((at.y - lift) * 4) / 4);
        b.s.zIndex = at.z;
        b.s.alpha = alpha;
      }
  }

  /** A new place for a flier somewhere in the view, or false where this throw found none. */
  private send(f: Flier, view: View) {
    const n = ++this.tries,
      u = view.x + hash2(n, f.seed, 5521) * view.w,
      v = view.y + hash2(n, f.seed, 5523) * view.h,
      x = u / TILE_W + v / TILE_H + this.land.originX,
      y = v / TILE_H - u / TILE_W + this.land.originY;
    if (!this.open(x, y)) return false;
    const { seed } = this.land;
    if (f.lark ? pathAt(seed, x, y) < 1 : bloomAt(seed, x, y).deep < 0.12) return false;
    f.x = x;
    f.y = y;
    f.age = 0;
    f.home = true;
    this.wear(
      f.s,
      f.lark
        ? 'lark'
        : // each meadow draws mostly one kind
          ['butterfly_white', 'butterfly_yellow', 'butterfly_blue'][
            (bloomAt(seed, x, y).bloom + (hash2(n, 7, 5527) < 0.25 ? 1 : 0)) % 3
          ],
    );
    return true;
  }
  private fly(dt: number, view: View, alpha: number, wind: number) {
    const want = alpha > 0.02 && (this.season === 'summer' || this.season === 'spring');
    if (want && !this.fliers.length)
      for (let k = 0; k < MAX_FLIERS; k++)
        this.fliers.push({
          s: this.sprite(),
          lark: k === 0,
          ...{ x: 0, y: 0, seed: 71 + k * 13, age: 0, seen: 0, home: false },
        });
    for (const f of this.fliers) {
      f.age += dt;
      if (f.home && (!want || f.age > 45 || !this.inView(view, f.x, f.y, AWAY))) f.home = false;
      if (!f.home && f.seen <= 0) {
        f.s.visible = false;
        // two throws a frame: a meadow is soon found, and a view without one costs next to nothing
        if (!want || !(this.send(f, view) || this.send(f, view))) continue;
      }
      f.seen = Math.max(0, Math.min(1, f.seen + (f.home ? dt : -dt) * 1.2));
      const t = f.age,
        a = f.seed;
      let dx: number, dy: number, up: number, beat: number;
      if (f.lark) {
        // it climbs, hangs in small rounds on quick wings, and drops
        up = 46 * Math.min(1, t / 9) + 2 * Math.sin(t * 0.9);
        dx = Math.sin(t * 0.55) * 9;
        dy = Math.cos(t * 0.55) * 4;
        beat = 0.55 + 0.45 * Math.sin(t * 34);
      } else {
        // from flower to flower: a wandering line with a dance on it, and a rest now and then
        const rest = Math.sin(t * 0.37 + a) > 0.72 ? 1 : 0,
          s = t * 0.55 + a;
        dx = 20 * Math.sin(s) + 11 * Math.sin(s * 2.3 + 1.1);
        dy = 9 * Math.sin(s * 1.4 + 0.6) + 5 * Math.sin(s * 2.9);
        up = 7 + 2.4 * Math.sin(t * 5.1 + a) * (1 - rest) - 3.5 * rest;
        beat = rest ? 0.25 + 0.75 * Math.abs(Math.sin(t * 1.3)) : Math.abs(Math.sin(t * 12 + a));
        dx += wind * 4 * Math.sin(t * 1.7);
      }
      const at = this.at(f.x, f.y);
      f.s.visible = f.seen * alpha > 0.02;
      f.s.position.set(at.x + dx, at.y + dy - up);
      f.s.scale.set(0.2 + 0.8 * beat, f.lark ? 0.8 : 0.72);
      f.s.rotation = f.lark ? Math.cos(t * 0.55) * 0.8 : Math.sin(t * 1.1 + a) * 0.7;
      f.s.zIndex = at.z + 40;
      f.s.alpha = f.seen * alpha;
    }
  }

  /** A frame: `dt` is 0 while the game is paused; `alpha` how much of it shows (0 in the far view). */
  update(dt: number, view: View, alpha: number, night: number, wind: number, still = false) {
    if (!this.atlas.has('land_plains/sheep_up')) return;
    if (this.land.biome) onLand(this.land as GameMap);
    const step = Math.round(Math.max(0, Math.min(1, night)) * 32);
    if (step !== this.night) {
      this.night = step;
      this.tint = animalTint(step / 32);
      for (const herd of this.herds.values()) for (const b of herd) setOwnTint(b.s, this.tint);
      for (const f of this.fliers) setOwnTint(f.s, this.tint);
    }
    if (alpha > 0.02 && (this.since += Math.max(dt, 1 / 60)) >= LOOK) {
      this.since = 0;
      this.settle(view);
    }
    this.graze(still ? 0 : dt, alpha);
    if (!still) this.fly(dt, view, alpha * Math.max(0, 1 - night * 2), wind);
  }

  destroy() {
    for (const herd of this.herds.values()) for (const b of herd) b.s.destroy();
    for (const f of this.fliers) f.s.destroy();
    this.herds.clear();
    this.fliers.length = 0;
  }
}
