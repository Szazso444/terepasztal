/**
 * What moves in the marsh: mist low over the water in the morning, the rings a frog leaves, a
 * dragonfly that stands in the air and darts on, and will-o'-the-wisps at night. A few sprites for
 * what is in view, made once and used again; where they are follows from the ground's own pools
 * (swamp.ts).
 */
import { ImageSource, Sprite, Texture, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import { depthKey, TILE_H, TILE_W } from '../../engine/iso';
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import { setOwnTint } from '../atmosphere';
import { wellOf } from './ground';
import { placeAt } from './places';
import { marshDepth, wellsOf } from './wells';

const at = (id: string) => `land_swamp/${id}`;
/** Where on tile (x, y) the ground's own water is open, or null; none beside real water or a level. */
export function poolOn(map: GameMap, x: number, y: number) {
  const i = y * map.w + x;
  if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return null;
  if (map.terrain[i] !== Terrain.Grass || climateAtIndex(map, i) !== Biome.Swamp) return null;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    if (map.terrain[i + dx + dy * map.w] === Terrain.Water) return null;
  let best = DEEP,
    spot: { x: number; y: number } | null = null;
  for (let k = 0; k < 9; k++) {
    const ox = ((k % 3) - 1) * 0.3,
      oy = (Math.floor(k / 3) - 1) * 0.3,
      d = marshDepth(map, x + ox, y + oy);
    if (d <= best) continue;
    best = d;
    spot = { x: x + ox, y: y + oy };
  }
  return spot;
}
/** How deep a pool must be for something to happen on it. */
const DEEP = 0.16;

/** How thick the morning's mist lies at `hour` (0 to 24), 0 to 1: it comes in the night and lifts by ten. */
export function mistOf(hour: number, season: Season) {
  const up = (a: number, b: number) => Math.max(0, Math.min(1, (hour - a) / (b - a))),
    morning = up(3, 5.5) * (1 - up(7.5, 10)),
    evening = up(18.5, 20.5) * 0.45,
    night = hour < 5.5 ? 0.45 : 0;
  return Math.max(morning, evening, night) * (season === 'autumn' ? 1.15 : 1);
}

export interface MarshHost {
  atlas: AtlasRegistry;
  map: GameMap;
  /** where standing things go, sorted by depth; the ground's own layer; the layer of light */
  objects: Container;
  ground: Container;
  lights: Container;
  surface(x: number, y: number): { x: number; y: number };
  /** nothing is built on the tile and it is in sight */
  clear(x: number, y: number): boolean;
}
export interface MarshView {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MarshNow {
  hour: number;
  /** 0 by day, 1 at deep night */
  night: number;
  rain: number;
  season: Season;
  /** it blows to here, in screen px of length 1, and how hard */
  wind: { dir: { x: number; y: number }; strength: number };
}

/** The most of each that are drawn. */
export const MOST = { mist: 14, rings: 10, flies: 10, wisps: 5, lamps: 8, glints: 10 } as const;
type Kind = keyof typeof MOST;
/** What is drawn by lot, one to a pool or a tile; the lamps stand where a hut or a lantern does. */
type Drawn = Exclude<Kind, 'lamps'>;
/** The share of the pools that have one. */
const SHARE: Readonly<Record<Drawn, number>> = {
  ...{ mist: 0.8, rings: 0.45, flies: 0.4, wisps: 1, glints: 0.7 },
};
/** Of a square of so many tiles a side one pool has a light at night. */
const WISP_CELL = 6;
const DRAWN = ['mist', 'rings', 'flies', 'wisps', 'glints'] as const;
/** A ring's picture against its size on the water at its widest, 10 px either side. */
const RING = 20 / 128;
/** Seconds between two looks at what is in view. */
const LOOK = 0.6;
/** A wisp's colours: its heart, its halo and the light it throws on the water. */
const HEART = 0xeafff8,
  HALO = 0x7ff0d8,
  GLEAM = 0x3fcfb4;

/** The lights of people: the hut's window and the lantern, from the foot in world px, and how far they reach. */
const LAMPS: Readonly<Record<string, { x: number; y: number; wide: number; streak: number }>> = {
  [at('hut')]: { x: 9, y: -17, wide: 2.7, streak: 12 },
  [at('lantern')]: { x: -3.4, y: -16.5, wide: 2, streak: 9 },
};
const LAMP = 0xffa648,
  LAMP_SOFT = 0xff9a3e;
/** How far into the evening (0 day, 1 deep night) they are full. */
const LIT = 0.45;

/**
 * Soft white pictures, drawn once: a round light, a bank of mist, long and uneven, with no edge, and
 * the broken streak a light throws on still water, its top at the light.
 */
type Soft = 'light' | 'bank' | 'streak' | 'dash' | 'ring';
const soft: Partial<Record<Soft, Texture>> = {};
function softPicture(kind: Soft) {
  if (soft[kind]) return soft[kind];
  if (typeof document === 'undefined') return Texture.EMPTY;
  const w =
      kind === 'bank' || kind === 'ring' ? 128 : kind === 'streak' ? 24 : kind === 'dash' ? 44 : 64,
    h = kind === 'streak' || kind === 'ring' ? 64 : kind === 'dash' ? 12 : 32,
    canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!,
    image = g.createImageData(w, h),
    puffs =
      kind === 'light'
        ? [[0.5, 0.5, 0.5, 0.5]]
        : Array.from({ length: 9 }, (_, k) => [
            0.2 + 0.6 * hash2(k, 1, 3161),
            0.36 + 0.28 * hash2(k, 2, 3161),
            0.12 + 0.08 * hash2(k, 3, 3161),
            0.2 + 0.14 * hash2(k, 4, 3161),
          ]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let clear = 1;
      for (const [cx, cy, rx, ry] of puffs) {
        const d = Math.hypot(((x + 0.5) / w - cx) / rx, ((y + 0.5) / h - cy) / ry);
        clear *= 1 - ease(1 - d) * (kind === 'light' ? 1 : 0.62);
      }
      let a = 1 - clear;
      if (kind === 'streak') {
        // flat dashes, each its own way across, thinner and farther apart as they go down
        const row = Math.floor(y / 4),
          cx = w / 2 + (hash2(row, 1, 3167) - 0.5) * (3 + row * 0.5),
          half = (2 + 8 * hash2(row, 2, 3167)) * (1 - (0.4 * y) / h);
        a =
          y % 4 < 2.5 && hash2(row, 3, 3167) > (0.75 * y) / h
            ? ease((half - Math.abs(x - cx)) / 3 + 0.4) * (1 - y / h)
            : 0;
      }
      if (kind === 'ring') {
        // thinner at its sides, as a ring looks that lies flat
        const d = Math.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5) * 2;
        a = ease(1 - Math.abs(d - 0.9) / 0.09) * (0.6 + 0.4 * Math.abs((y + 0.5) / h - 0.5) * 2);
      }
      if (kind === 'dash') {
        // three flat streaks of sky
        const row = Math.floor(y / 4),
          cx = w * (0.3 + 0.4 * hash2(row, 7, 3167)),
          half = 6 + 9 * hash2(row, 8, 3167);
        a = y % 4 === 1 ? ease((half - Math.abs(x - cx)) / 5) : 0;
      }
      image.data.set([255, 255, 255, Math.round(255 * a)], (y * w + x) * 4);
    }
  g.putImageData(image, 0, 0);
  return (soft[kind] = new Texture({
    source: new ImageSource({ resource: canvas, scaleMode: 'linear' }),
  }));
}

interface Spot {
  /** the tile, -1 while it is free */
  key: number;
  x: number;
  y: number;
  /** its own draw, 0 to 1 */
  lot: number;
  parts: Sprite[];
  lamp?: (typeof LAMPS)[string];
  wet?: boolean;
}
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Where a dragonfly is `t` seconds on, px from its pool, and the way it looks: it stands, then darts. */
export function flightOf(lot: number, t: number) {
  const seed = Math.floor(lot * 9973),
    every = 1.5 + 1.4 * lot,
    n = Math.floor(t / every),
    to = (k: number) => ({
      x: (hash2(k, seed, 3141) - 0.5) * 62,
      y: (hash2(k, seed, 3143) - 0.5) * 30,
    }),
    a = to(n),
    b = to(n + 1),
    f = ease((t / every - n) * 4.2 - 3.2);
  return {
    x: a.x + (b.x - a.x) * f + Math.sin(t * 7 + seed) * 0.7,
    y: a.y + (b.y - a.y) * f + Math.cos(t * 5.3) * 0.6,
    turn: Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2,
  };
}

export class MarshAir {
  private readonly spots: Record<Kind, Spot[]> = {
    mist: [],
    rings: [],
    flies: [],
    wisps: [],
    lamps: [],
    glints: [],
  };
  private since = LOOK;
  private clock = 0;
  private shown = false;
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  constructor(private readonly host: MarshHost) {}

  private sprite(key: string, parent: Container) {
    const f = this.host.atlas.get(key);
    return this.put(f.texture, f.anchorX, f.anchorY, parent);
  }
  private put(texture: Texture, ax: number, ay: number, parent: Container, tint = 0xffffff) {
    const s = new Sprite(texture);
    s.anchor.set(ax, ay);
    s.visible = false;
    parent.addChild(s);
    setOwnTint(s, tint);
    return s;
  }
  /** A light: the night does not darken it. */
  private glow(parent: Container, tint: number, kind: Soft = 'light') {
    const s = new Sprite(softPicture(kind));
    s.anchor.set(0.5);
    s.visible = false;
    s.blendMode = 'add';
    s.label = 'emissive';
    parent.addChild(s);
    s.tint = tint;
    return s;
  }
  private make(kind: Kind): Spot['parts'] {
    const { objects, ground, lights } = this.host;
    if (kind === 'mist')
      return [0, 1].map(() => this.put(softPicture('bank'), 0.5, 0.5, objects, 0xe6eeec));
    if (kind === 'rings')
      return [0, 1, 2].map(() => this.put(softPicture('ring'), 0.5, 0.5, ground, 0xd2e2d4));
    if (kind === 'glints') return [this.put(softPicture('dash'), 0.5, 0.5, ground, 0xa9c4bc)];
    if (kind === 'flies')
      return [this.sprite(at('dragonfly'), objects), this.sprite(at('dragonfly_shade'), ground)];
    if (kind === 'lamps') {
      const streak = this.glow(lights, LAMP, 'streak');
      streak.anchor.set(0.5, 0);
      return [this.glow(lights, LAMP), streak, this.glow(objects, LAMP_SOFT)];
    }
    return [this.glow(objects, HALO), this.glow(objects, HEART), this.glow(lights, GLEAM)];
  }

  /** Finds the pools in view and gives each its mist, its frog, its dragonfly or its light. */
  private look(view: MarshView) {
    const { map, surface, clear } = this.host,
      count = { mist: 0, rings: 0, flies: 0, wisps: 0, lamps: 0, glints: 0 },
      v0 = Math.floor(view.y / (TILE_H / 2)),
      v1 = Math.ceil((view.y + view.h + 60) / (TILE_H / 2)),
      u0 = Math.floor(view.x / (TILE_W / 2)),
      u1 = Math.ceil((view.x + view.w) / (TILE_W / 2));
    for (let v = v0; v <= v1; v++)
      for (let u = u0 + ((u0 + v) & 1); u <= u1; u += 2) {
        const x = (u + v) / 2,
          y = (v - u) / 2;
        if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
        const i = y * map.w + x;
        if (climateAtIndex(map, i) !== Biome.Swamp || map.terrain[i] !== Terrain.Grass) continue;
        for (const p of placeAt(map, x, y) ?? []) {
          const lamp = LAMPS[p.id];
          if (!lamp || count.lamps >= MOST.lamps) continue;
          const tx = Math.round(p.x),
            ty = Math.round(p.y);
          if (!clear(tx, ty)) continue;
          const n = count.lamps++;
          this.spots.lamps[n] ??= { key: -1, x: 0, y: 0, lot: 0, parts: this.make('lamps') };
          const s = this.spots.lamps[n],
            foot = surface(p.x, p.y);
          if (s.key === i && s.x === foot.x) continue;
          Object.assign(s, {
            key: i,
            lot: hash2(tx, ty, 3169),
            ...foot,
            lamp,
            wet: marshDepth(map, p.x + 0.25, p.y + 0.25) > 0,
          });
          s.parts[2].zIndex = depthKey(p.x, p.y, 16) + 40;
        }
        const wx = x + map.originX,
          wy = y + map.originY,
          // where people have a lamp the mist would only turn brown in its light
          pool = this.poolAt(i, x, y),
          misty = !!pool && this.broad(x, y) && !wellOf(wellsOf(map), wx, wy);
        if (!pool || !clear(x, y)) continue;
        DRAWN.forEach((kind, q) => {
          if (count[kind] >= MOST[kind] || !(kind === 'mist' ? misty : pool)) return;
          const lot = hash2(wx, wy, map.seed + 3151 + q);
          if (lot > SHARE[kind]) return;
          if (kind === 'wisps' && !this.lightOf(x, y)) return;
          const list = this.spots[kind],
            n = count[kind]++;
          list[n] ??= { key: -1, x: 0, y: 0, lot: 0, parts: this.make(kind) };
          const s = list[n];
          if (s.key === i) return;
          const p = kind === 'mist' ? { x, y } : pool!;
          Object.assign(s, { key: i, lot: lot / SHARE[kind], ...surface(p.x, p.y) });
          for (const part of s.parts) part.zIndex = depthKey(p.x, p.y, kind === 'mist' ? 14 : 12);
        });
      }
    for (const kind of [...DRAWN, 'lamps'] as const)
      for (let k = count[kind]; k < this.spots[kind].length; k++) this.spots[kind][k].key = -1;
  }
  /** The pools by tile, found once: the ground under a tile does not change. */
  private readonly pools = new Map<number, ReturnType<typeof poolOn>>();
  private poolAt(i: number, x: number, y: number) {
    let pool = this.pools.get(i);
    if (pool === undefined) this.pools.set(i, (pool = poolOn(this.host.map, x, y)));
    return pool;
  }

  /** Whether water lies round tile (x, y) too and no wood near it, so that a long veil has room over it. */
  private broad(x: number, y: number) {
    const { map } = this.host;
    let wet = 0;
    for (let b = -2; b <= 2; b++)
      for (let a = -2; a <= 2; a++) {
        const i = (y + b) * map.w + x + a;
        if (map.terrain[i] === Terrain.Forest) return false;
        if (Math.abs(a - b) <= 2 && this.poolAt(i, x + a, y + b)) wet++;
      }
    return wet >= 5;
  }

  /** Whether the pool on tile (x, y) is the one of its square that has a light at night. */
  private lightOf(x: number, y: number) {
    const { map } = this.host,
      cx = Math.floor((x + map.originX) / WISP_CELL),
      cy = Math.floor((y + map.originY) / WISP_CELL),
      key = `${cx} ${cy}`;
    let best = this.chosen.get(key);
    if (best === undefined) {
      best = -1;
      let least = 2;
      for (let k = 0; k < WISP_CELL * WISP_CELL; k++) {
        const tx = cx * WISP_CELL + (k % WISP_CELL) - map.originX,
          ty = cy * WISP_CELL + Math.floor(k / WISP_CELL) - map.originY,
          lot = hash2(tx + map.originX, ty + map.originY, map.seed + 3171);
        if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || lot > least) continue;
        const i = ty * map.w + tx;
        if (!this.poolAt(i, tx, ty) || !this.host.clear(tx, ty)) continue;
        least = lot;
        best = i;
      }
      this.chosen.set(key, best);
    }
    return best === y * map.w + x;
  }
  private readonly chosen = new Map<string, number>();

  /** `dt` seconds on (0: it hangs still); `near` false hides it all in the far view. */
  update(dt: number, near: boolean, view: MarshView, now: MarshNow) {
    if (!near && !this.shown) return;
    if (!this.still) this.clock += dt;
    this.since += dt || 0.016;
    if (near && this.since >= LOOK) {
      this.since = 0;
      if (this.host.atlas.has(at('dragonfly'))) this.look(view);
    }
    this.shown = near;
    const { night, rain, season, wind } = now,
      warm = season !== 'winter',
      mist = near ? mistOf(now.hour, season) * (1 - 0.7 * rain) * (1 - 0.6 * wind.strength) : 0,
      calls = near && warm ? 1 - 0.8 * rain : 0,
      fly = near && warm ? ease(1 - night * 4) * ease(1 - rain * 5) : 0,
      light = near ? ease((night - 0.45) / 0.4) * (1 - 0.6 * rain) : 0,
      t = this.clock,
      sway = wind.dir.x < 0 ? -1 : 1;
    for (const s of this.spots.mist)
      s.parts.forEach((p, k) => {
        p.visible = s.key >= 0 && mist > 0.02;
        if (!p.visible) return;
        const f = (t / (24 + 14 * s.lot) + s.lot * 3 + k * 0.5) % 1;
        p.position.set(
          s.x + (f - 0.5) * (34 + 60 * wind.strength) * sway,
          s.y - 4 - 5 * k + Math.sin(f * 6.28 + s.lot * 9) * 2,
        );
        p.scale.set(2.1 + 0.9 * s.lot, 0.8 + 0.4 * k);
        p.alpha = 0.42 * mist * Math.sin(f * Math.PI);
      });
    for (const s of this.spots.rings) {
      // a frog goes in: three rings after each other, then the water lies still again
      const every = 5 + 6 * s.lot,
        age = (t + s.lot * 50) % every;
      s.parts.forEach((p, k) => {
        const f = (age - k * 0.45) / 2.2;
        p.visible = s.key >= 0 && calls > 0 && f > 0 && f < 1;
        if (!p.visible) return;
        p.position.set(s.x, s.y);
        p.scale.set((0.12 + 0.95 * f) * RING);
        p.alpha = 0.75 * calls * (1 - f) ** 1.4 * (1 - 0.6 * night);
      });
    }
    for (const s of this.spots.flies) {
      const [body, shade] = s.parts,
        on = s.key >= 0 && fly > 0.02;
      body.visible = shade.visible = on;
      if (!on) continue;
      const at = flightOf(s.lot, t + s.lot * 70);
      body.position.set(s.x + at.x, s.y + at.y - 10);
      body.rotation = at.turn;
      // its wings shiver
      body.scale.set(0.95 + 0.12 * Math.sin(t * 61 + s.lot * 9), 1);
      body.alpha = fly;
      shade.position.set(s.x + at.x + 3, s.y + at.y + 1);
      shade.alpha = fly * 0.7;
    }
    for (const s of this.spots.glints) {
      // a streak of sky that comes, slides a little and goes
      const [p] = s.parts,
        f = (t / (5 + 4 * s.lot) + s.lot * 7) % 1;
      p.visible = s.key >= 0 && near && warm;
      if (!p.visible) continue;
      p.position.set(s.x + (f - 0.5) * 9 * sway, s.y + (s.lot - 0.5) * 8);
      p.scale.set(0.55 + 0.3 * s.lot, 0.7);
      p.alpha = 0.5 * Math.sin(f * Math.PI) * (1 - 0.6 * night) * (1 - 0.7 * rain);
    }
    const lamps = near ? ease(night / LIT) : 0;
    for (const s of this.spots.lamps) {
      const on = s.key >= 0 && lamps > 0.02,
        [pool, streak, air] = s.parts,
        lamp = s.lamp;
      for (const p of s.parts) p.visible = on;
      if (!on || !lamp) continue;
      // only on water is there a streak
      streak.visible = s.wet === true;
      const burn =
          lamps * (0.92 + 0.05 * Math.sin(t * 5.3 + s.lot * 9) + 0.03 * Math.sin(t * 11.7)),
        x = s.x + lamp.x,
        y = s.y + lamp.y;
      // round it on the ground and the water, over the reeds and the boards, and down the water
      pool.position.set(x, s.y + 5);
      pool.scale.set(lamp.wide, lamp.wide * 0.95);
      // still water stays dark under a lamp: it shows the flame, not a haze
      pool.alpha = (s.wet ? 0.13 : 0.42) * burn;
      air.position.set(x, y + 5);
      air.scale.set(lamp.wide * 0.8, lamp.wide * 1.15);
      air.alpha = (s.wet ? 0.09 : 0.2) * burn;
      streak.position.set(x + Math.sin(t * 1.3 + s.lot * 7) * 0.5, s.y - 1);
      streak.scale.set(lamp.streak / 24, 0.32 + 0.03 * Math.sin(t * 2.1 + s.lot * 5));
      streak.alpha = 0.95 * burn;
    }
    for (const s of this.spots.wisps) {
      const on = s.key >= 0 && light > 0.02,
        a = t * (0.16 + 0.12 * s.lot) + s.lot * 40,
        x = s.x + Math.sin(a) * 15 + Math.sin(a * 2.3) * 6,
        y = s.y + Math.cos(a * 1.4) * 6,
        up = 12 + 4 * Math.sin(a * 3.1),
        // it breathes, and now and then it is almost gone
        burn = light * (0.62 + 0.26 * Math.sin(a * 7) + 0.12 * Math.sin(a * 17)),
        [halo, heart, gleam] = s.parts;
      for (const p of s.parts) p.visible = on;
      if (!on) continue;
      halo.position.set(x, y - up);
      heart.position.set(x, y - up);
      gleam.position.set(x, y);
      halo.scale.set(0.55, 0.95);
      heart.scale.set(0.12, 0.26);
      gleam.scale.set(1.5);
      halo.alpha = 0.85 * burn;
      heart.alpha = Math.min(1, 1.3 * burn);
      gleam.alpha = 0.8 * burn;
    }
  }
}
