/**
 * Life on the ice. When a pond or a lake by some houses is closed well enough to bear people, they
 * come to skate on it by day, round and round in arcs that leave their lines in the ice; and by a
 * harbour that is frozen in the crew sits at a hole and fishes. In the thaw they are off the ice
 * before it opens. Nobody walks on a river or on the sea away from a harbour.
 *
 * Only a picture: nothing here is known to the simulation, or saved. Where they are is worked out
 * from the map, the houses and the frost alone, so it is the same every time.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { hash2 } from '../engine/rng';
import type { Harbour } from '../sim/harbour';
import { nearest } from '../sim/ice';
import type { GameMap } from '../world/tiles';
import { PERSON_PX } from './assetScale';
import { walkerDepth } from './walkerGround';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface At {
  x: number;
  y: number;
}
export interface Rink extends At {
  /** how far from its middle they skate, in tiles */
  r: number;
  skaters: number;
}

/** Rinks there are at most: as many as the water's shader sweeps (water/ice.ts). */
export const RINKS = 5;
/** Tiles a house is from the ice its people skate on, at most. */
const NEAR_HOME = 9;
/** The least and the most ice a rink takes, from its middle, in tiles; and how far two are apart. */
const RINK = { least: 1.6, most: 3.4, apart: 9, edge: 0.6 };
/** Skaters on a rink: at least, for each house near it, and at most. */
const CROWD = { least: 2, aHouse: 0.5, most: 7 };
/** Fishermen by a frozen harbour, and how near they sit to its water and to each other. */
const FISHERS = { count: 2, near: 3, apart: 1.4 };

/**
 * Where people are on the ice. `bears` says the still water of a tile bears them and is free.
 */
export function placeOnIce(
  map: Pick<GameMap, 'w' | 'h' | 'seed' | 'originX' | 'originY'>,
  bears: (x: number, y: number) => boolean,
  homes: readonly At[],
  harbours: readonly Harbour[],
): { rinks: Rink[]; fishers: At[] } {
  const { w, h } = map,
    rinks: Rink[] = [],
    fishers: At[] = [];
  if (homes.length) {
    const lived = new Set(homes.map((p) => Math.round(p.y) * w + Math.round(p.x))),
      shore = nearest(w, h, (i) => !bears(i % w, Math.floor(i / w))).d,
      home = nearest(w, h, (i) => lived.has(i)).d,
      found: (Rink & { worth: number })[] = [];
    for (let i = 0; i < w * h; i++) {
      const x = i % w,
        y = Math.floor(i / w),
        // the map's rim is no shore, but nobody skates off it
        room = Math.min(shore[i], x + 1, y + 1, w - x, h - y);
      if (room < RINK.least || home[i] > NEAR_HOME) continue;
      const r = Math.min(RINK.most, room - RINK.edge);
      found.push({ x, y, r, skaters: 0, worth: r - 0.22 * home[i] });
    }
    found.sort((a, b) => b.worth - a.worth || a.y - b.y || a.x - b.x);
    for (const { x, y, r } of found) {
      if (rinks.length >= RINKS) break;
      if (rinks.some((o) => Math.hypot(o.x - x, o.y - y) < RINK.apart)) continue;
      const houses = homes.filter((p) => Math.hypot(p.x - x, p.y - y) <= NEAR_HOME).length,
        most = Math.min(CROWD.most, Math.floor(r * 3.2));
      rinks.push({
        x,
        y,
        r,
        skaters: Math.min(most, Math.round(CROWD.least + houses * CROWD.aHouse)),
      });
    }
  }
  for (const { water } of harbours) {
    const own = new Set(water.map((t) => t.y * w + t.x)),
      spots: (At & { lot: number })[] = [];
    for (const t of water)
      for (let y = t.y - FISHERS.near; y <= t.y + FISHERS.near; y++)
        for (let x = t.x - FISHERS.near; x <= t.x + FISHERS.near; x++) {
          if (own.has(y * w + x) || !bears(x, y) || spots.some((s) => s.x === x && s.y === y))
            continue;
          // nobody cuts a hole where they skate
          if (rinks.some((r) => Math.hypot(r.x - x, r.y - y) < r.r + 1)) continue;
          spots.push({ x, y, lot: hash2(x + map.originX, y + map.originY, map.seed + 3301) });
        }
    spots.sort((a, b) => a.lot - b.lot);
    let n = 0;
    for (const { x, y } of spots) {
      if (n >= FISHERS.count) break;
      if (fishers.some((o) => Math.hypot(o.x - x, o.y - y) < FISHERS.apart)) continue;
      fishers.push({ x, y });
      n++;
    }
  }
  return { rinks, fishers };
}

/** Where skater `k` of a rink is at time `t` (seconds), and the way it goes, in tiles a second. */
export function skaterAt(rink: Rink, k: number, seed: number, t: number) {
  const lot = (n: number) => hash2(k * 7 + n, Math.round(rink.x * 31 + rink.y * 17), seed + 3307),
    // most go round the same way, as people do
    way = lot(1) < 0.8 ? 1 : -1,
    r = rink.r * (0.42 + 0.46 * lot(2)),
    pace = 0.42 + 0.3 * lot(3),
    turn = (way * pace) / r,
    a = t * turn + lot(4) * Math.PI * 2,
    // no true circle: it swings in and out, once in two rounds of its own
    wave = lot(5) * Math.PI * 2,
    at = (b: number) => {
      const q = r * (1 + 0.13 * Math.sin(1.5 * b + wave));
      return { x: rink.x + q * Math.cos(b), y: rink.y + q * Math.sin(b) };
    },
    p = at(a),
    ahead = at(a + way * 0.02),
    d = Math.max(1e-6, Math.hypot(ahead.x - p.x, ahead.y - p.y));
  return { ...p, hx: ((ahead.x - p.x) / d) * pace, hy: ((ahead.y - p.y) / d) * pace, way };
}

export interface IceHost {
  atlas: AtlasRegistry;
  map: GameMap;
  /** where standing things go (sorted by depth), and the ground layer the lines lie on */
  objects: Container;
  ground: Container;
  surface(x: number, y: number): At;
  tint(): number;
  /** the still water of tile (x, y) bears people, and nothing stands on it */
  bears(x: number, y: number): boolean;
  /** changes when `bears` may have */
  frost(): number;
}

/** Who skates: a picture's stem, whether it has a back, and the colour laid over their clothes. */
const FOLK: readonly { stem: string; back: boolean; tint: number }[] = [
  { stem: 'passenger', back: true, tint: 0xffffff },
  { stem: 'walker_3', back: false, tint: 0xffffff },
  { stem: 'passenger', back: true, tint: 0xffc9c0 },
  { stem: 'railway_worker', back: true, tint: 0xffffff },
  { stem: 'passenger', back: true, tint: 0xbfd2ff },
  { stem: 'walker_2', back: false, tint: 0xffe2b8 },
];
/** Seconds a skater glides on one foot. */
const GLIDE = 0.62;
/** How far they lean into the turn, in radians; how small the children are, and how many. */
const LEAN = 0.09,
  CHILD = { scale: 0.72, share: 0.34 };
/**
 * How far the ice goes into its thaw by what a day does to the frost: a sunny day late in winter
 * leaves a few pools on it, spring takes it apart. Past THIN_ICE nobody is on it any more.
 */
export const thawOf = (aDay: number) => Math.min(1, Math.max(0, -aDay / 0.3));
export const THIN_ICE = 0.25;
/** People come at the first and leave at the second share of the night; a second or two they take. */
const DUSK = { come: 0.35, leave: 0.55 },
  FADE = 1.6;
/** Seconds between two looks at the ice and the houses. */
const LOOK_EVERY = 1.5;

interface Figure {
  sprite: Sprite;
  folk: (typeof FOLK)[number];
  scale: number;
  key: string;
}
interface Party {
  at: At;
  reach: number;
  rink: Rink | null;
  figures: Figure[];
  /** their lines in the ice, or the hole and the rod */
  marks: Graphics;
  rod: Graphics | null;
  shown: number;
  /** how far the snow is swept off the rink */
  swept: number;
  /** the ice no longer bears them: they go */
  gone: boolean;
}

export class IceLife {
  enabled = true;
  /** the houses with people in them; the game says which (game.ts) */
  homes: () => Iterable<At> = () => [];
  private readonly parties = new Map<string, Party>();
  private harbours: readonly Harbour[] = [];
  private t = 0;
  private wait = 0;
  private seen = '';
  private out = true;

  constructor(private readonly host: IceHost) {}

  setHarbours(harbours: readonly Harbour[]) {
    this.harbours = harbours;
    this.seen = '';
  }
  /** People on the ice now, for the tests and the console. */
  get count() {
    let n = 0;
    for (const p of this.parties.values()) n += p.figures.length;
    return n;
  }
  /** The parties and where they are, for the console. */
  get places() {
    return [...this.parties.values()].map((p) => ({ ...p.at, people: p.figures.length }));
  }

  /** `bears` changed with the frost the same: look again. */
  relook() {
    this.seen = '';
  }

  /** The rinks for the water's shader (water/ice.ts), which sweeps the snow off them. */
  writeRinks(out: Float32Array) {
    out.fill(0);
    let n = 0;
    for (const { rink, swept } of this.parties.values()) {
      if (!rink || n + 4 > out.length) continue;
      out.set([rink.x, rink.y, rink.r, swept], n);
      n += 4;
    }
  }

  private look() {
    const { host } = this,
      frost = host.frost(),
      homes = this.enabled && frost > 0 ? [...this.homes()] : [],
      seen = `${this.enabled}|${frost}|${homes.length}`;
    // and when something is built where someone is, which the key does not show
    if (seen === this.seen && !this.covered()) return;
    this.seen = seen;
    const { rinks, fishers } =
        this.enabled && frost > 0
          ? placeOnIce(host.map, (x, y) => host.bears(x, y), homes, this.harbours)
          : { rinks: [], fishers: [] },
      keep = new Set<string>();
    // a rink that is still good stays where it is, though a better place has frozen since
    for (const [key, p] of this.parties)
      if (p.rink && this.enabled && frost > 0 && this.holds(p.rink)) keep.add(key);
    for (const r of rinks) {
      const near = [...keep].some((k) => {
        const o = this.parties.get(k)?.rink;
        return o && Math.hypot(o.x - r.x, o.y - r.y) < RINK.apart;
      });
      if (near) continue;
      const key = `${r.x},${r.y}`;
      keep.add(key);
      const old = this.parties.get(key);
      if (old?.rink && this.holds(old.rink)) continue;
      const party = this.rink(r);
      // a smaller rink about the same middle takes over, as far shown and swept as the old one
      if (old) {
        party.shown = old.shown;
        party.swept = old.swept;
        this.clear(old);
      }
      this.parties.set(key, party);
    }
    for (const f of fishers) {
      const key = `hole:${f.x},${f.y}`;
      keep.add(key);
      if (!this.parties.has(key)) this.parties.set(key, this.fisher(f));
    }
    for (const [key, p] of this.parties) p.gone = !keep.has(key);
  }
  /** Whether anyone who is staying is on ice that no longer bears them. */
  private covered() {
    for (const { gone, rink, at } of this.parties.values())
      if (!gone && !(rink ? this.holds(rink) : this.host.bears(at.x, at.y))) return true;
    return false;
  }
  private holds({ x, y, r }: Rink) {
    for (let v = Math.floor(y - r); v <= Math.ceil(y + r); v++)
      for (let u = Math.floor(x - r); u <= Math.ceil(x + r); u++)
        if (Math.hypot(u - x, v - y) <= r && !this.host.bears(u, v)) return false;
    return true;
  }

  private figure(k: number, x: number, y: number): Figure | null {
    const { atlas, map, objects } = this.host,
      lot = (n: number) =>
        hash2(k * 13 + n, (x + map.originX) * 31 + (y + map.originY) * 17, map.seed + 3313),
      folk = FOLK[Math.floor(lot(1) * FOLK.length)];
    if (!atlas.has(poseOf(folk, false, 0))) return null;
    const sprite = new Sprite({ cullable: true, eventMode: 'none', visible: false });
    objects.addChild(sprite);
    return { sprite, folk, scale: lot(2) < CHILD.share ? CHILD.scale : 1, key: '' };
  }
  private rink(rink: Rink): Party {
    const { map, ground } = this.host,
      marks = new Graphics({ eventMode: 'none' }),
      figures: Figure[] = [];
    for (let k = 0; k < rink.skaters; k++) {
      const f = this.figure(k, rink.x, rink.y);
      if (f) figures.push(f);
      // the lines of its rounds, broken where it changed foot
      const { hx, hy } = skaterAt(rink, k, map.seed, 0),
        lap = (Math.PI * 4 * rink.r) / Math.max(0.1, Math.hypot(hx, hy)),
        steps = 120;
      for (let i = 0; i < steps; i++) {
        if (hash2(i >> 2, k, map.seed + 3319) < 0.3) continue;
        const a = this.place(skaterAt(rink, k, map.seed, (i / steps) * lap)),
          b = this.place(skaterAt(rink, k, map.seed, ((i + 1.15) / steps) * lap));
        marks.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
    marks.stroke({ width: 0.5, color: 0xf4fbff, alpha: 0.5 });
    ground.addChild(marks);
    return {
      at: rink,
      reach: rink.r,
      rink,
      figures,
      marks,
      rod: null,
      shown: 0,
      swept: 0,
      gone: false,
    };
  }
  private fisher(at: At): Party {
    const { ground, objects, map } = this.host,
      p = this.place(at),
      left = hash2(at.x, at.y, map.seed + 3323) < 0.5 ? -1 : 1,
      f = this.figure(0, at.x, at.y),
      figures = f ? [f] : [],
      hole = { x: p.x + left * 6.5, y: p.y + 2.2 },
      marks = new Graphics({ eventMode: 'none' })
        // the snow it was cut out of, the rim, and the water in it
        .ellipse(hole.x - 0.4, hole.y - 0.4, 4.1, 2.2)
        .fill({ color: 0xf2f8fb, alpha: 0.95 })
        .ellipse(hole.x, hole.y, 3, 1.5)
        .fill({ color: 0x174e63 })
        .ellipse(hole.x + 0.3, hole.y + 0.35, 2.4, 1)
        .fill({ color: 0x2b7389 }),
      rod = new Graphics({ eventMode: 'none' })
        .moveTo(p.x + left * 1.6, p.y - 4.6)
        .lineTo(p.x + left * 6.2, p.y - 7.6)
        .stroke({ width: 0.6, color: 0x5b4026 })
        .moveTo(p.x + left * 6.2, p.y - 7.6)
        .lineTo(hole.x, hole.y)
        .stroke({ width: 0.3, color: 0xe8eef0, alpha: 0.8 })
        // a bucket for the catch
        .rect(p.x - left * 4 - 1.2, p.y - 2.2, 2.4, 2.2)
        .fill({ color: 0x7d5a38 })
        .ellipse(p.x - left * 4, p.y - 2.2, 1.2, 0.6)
        .fill({ color: 0xb9c8cc });
    rod.zIndex = walkerDepth(map, at.x, at.y) + 0.001;
    ground.addChild(marks);
    objects.addChild(rod);
    if (f) {
      this.wear(f, poseOf(f.folk, false, 1), left < 0);
      f.sprite.position.set(p.x, p.y);
      f.sprite.zIndex = walkerDepth(map, at.x, at.y);
    }
    return { at, reach: 0.5, rink: null, figures, marks, rod, shown: 0, swept: 0, gone: false };
  }
  private place({ x, y }: At) {
    return this.host.surface(x, y);
  }
  private wear(f: Figure, key: string, mirror: boolean) {
    const { atlas } = this.host,
      a = atlas.get(key),
      scale = (key.startsWith('people/walker_') ? PERSON_PX / a.h : 1) * f.scale;
    if (key !== f.key) {
      f.key = key;
      f.sprite.texture = a.texture;
      f.sprite.anchor.set(a.anchorX, a.anchorY);
    }
    f.sprite.scale.set(mirror ? -scale : scale, scale);
  }

  /** `dt` seconds pass on the ice (0 while the game is paused), in the world's `view`. */
  update(dt: number, night: number, view: Rect, near: boolean) {
    this.t += dt;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = LOOK_EVERY;
      this.look();
    }
    if (night > DUSK.leave) this.out = false;
    else if (night < DUSK.come) this.out = true;
    for (const [key, p] of this.parties) {
      const to = p.gone || !this.out ? 0 : 1;
      p.shown = Math.max(0, Math.min(1, p.shown + Math.sign(to - p.shown) * (dt / FADE)));
      if (p.gone && p.shown === 0) {
        this.clear(p);
        this.parties.delete(key);
        continue;
      }
      const c = this.place(p.at),
        reach = p.reach * 64 + 20,
        seen =
          near &&
          c.x > view.x - reach &&
          c.y > view.y - reach &&
          c.x < view.x + view.w + reach &&
          c.y < view.y + view.h + reach;
      // the rink and its lines stay when they have gone home for the night
      p.swept = p.gone ? p.shown : Math.max(p.shown, p.swept);
      p.marks.visible = seen;
      p.marks.alpha = p.swept;
      if (p.rod) p.rod.visible = seen && p.shown > 0;
      if (p.rod) p.rod.alpha = p.shown;
      p.figures.forEach((f, k) => {
        f.sprite.visible = seen && p.shown > 0;
        if (!f.sprite.visible) return;
        f.sprite.alpha = p.shown;
        f.sprite.tint = both(this.host.tint(), f.folk.tint);
        if (p.rink) this.skate(p.rink, f, k);
      });
    }
  }
  private skate(rink: Rink, f: Figure, k: number) {
    const { map } = this.host,
      s = skaterAt(rink, k, map.seed, this.t),
      right = s.hx - s.hy,
      down = s.hx + s.hy,
      foot = Math.floor(this.t / GLIDE + k * 0.37) % 2,
      at = this.place(s);
    this.wear(f, poseOf(f.folk, f.folk.back && down < 0, foot * 2), right < 0);
    f.sprite.position.set(at.x, at.y);
    f.sprite.rotation = LEAN * s.way * Math.sign(down || 1) * Math.min(1, Math.abs(down) * 2);
    f.sprite.zIndex = walkerDepth(map, s.x, s.y);
  }

  private clear(p: Party) {
    for (const f of p.figures) f.sprite.destroy();
    p.marks.destroy();
    p.rod?.destroy();
  }
}

/** The picture of someone in one of the four poses of a walk. */
function poseOf(folk: (typeof FOLK)[number], back: boolean, pose: number) {
  return folk.stem.startsWith('walker_')
    ? `people/${folk.stem}_f${pose >> 1}`
    : `people/${folk.stem}_${back ? 'back' : 'front'}_walk_f${pose}`;
}
/** Two tints, one over the other. */
function both(a: number, b: number) {
  const part = (s: number) => Math.round((((a >> s) & 255) * ((b >> s) & 255)) / 255) << s;
  return part(16) | part(8) | part(0);
}
