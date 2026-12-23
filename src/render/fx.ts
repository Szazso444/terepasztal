import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld } from '../engine/iso';
import type { Station } from '../sim/stations';
import type { Train } from '../sim/trains';

/** 0 = full day, 1 = deep night, from the fraction of the day (0 = midnight). */
export function nightness(dayFraction: number): number {
  const h = dayFraction * 24;
  if (h >= 7 && h <= 18) return 0;
  if (h > 18 && h < 22) return (h - 18) / 4;
  // the night lifts early, so the first light is dawn's colour and not a dim night
  if (h >= 4 && h < 5.2) return 1 - (h - 4) / 1.2;
  if (h >= 5.2 && h < 7) return 0;
  return 1;
}
/** Warm dusk/dawn weight. */
function duskness(dayFraction: number): number {
  return Math.max(dawnness(dayFraction), eveningness(dayFraction));
}
/** The morning's share of it: a rosy, cool light, where the evening's is orange. */
function dawnness(dayFraction: number): number {
  return Math.max(0, 1 - Math.abs(dayFraction * 24 - 5.4) / 1.9);
}
function eveningness(dayFraction: number): number {
  return Math.max(0, 1 - Math.abs(dayFraction * 24 - 19) / 1.8);
}

/** The colour of the deepest night, per channel: what the ground and every object are multiplied by. */
export const NIGHT_TINT = [0.43, 0.5, 0.75] as const;

/**
 * Multiply-blended tint over the world (map plus its void border) that follows the clock and
 * darkens further in rain. Lives inside the world container so only the world is tinted.
 */
export class DayNight {
  readonly overlay = new Graphics();
  private poly: number[] = [];
  private lastColor = -1;
  get color() {
    return this.overlay.visible ? this.lastColor : 0xffffff;
  }
  constructor() {
    this.overlay.blendMode = 'multiply';
  }
  /** Diamond covering the playable map plus `border` tiles around it, in world pixels. */
  setWorld(w: number, h: number, border: number) {
    const b = border + 0.5;
    const pts = [
      tileToWorld(-b, -b),
      tileToWorld(w - 1 + b, -b),
      tileToWorld(w - 1 + b, h - 1 + b),
      tileToWorld(-b, h - 1 + b),
    ];
    this.poly = pts.flatMap((p) => [p.x, p.y]);
    this.lastColor = -1;
  }
  update(dayFraction: number, enabled: boolean, rain = 0) {
    const n = enabled ? nightness(dayFraction) : 0;
    const d = enabled ? duskness(dayFraction) * (1 - n) : 0;
    const day = [1, 1, 1];
    // a floor under the dark, so grass, forest and rock keep three values at night
    const night = NIGHT_TINT;
    const dusk = [1.0, 0.78, 0.6];
    // dawn: pink over a cool blue, not the evening's orange
    const dawn = [1.0, 0.68, 0.72];
    const m = enabled ? dawnness(dayFraction) / Math.max(0.001, duskness(dayFraction)) : 0,
      tone = dusk.map((v, i) => v + (dawn[i] - v) * m);
    const c = day.map((v, i) => v * (1 - n - d) + night[i] * n + tone[i] * d);
    const rainDim = 1 - 0.28 * rain;
    const col =
      (Math.round(c[0] * rainDim * 255) << 16) |
      (Math.round(c[1] * rainDim * 255) << 8) |
      Math.round(c[2] * rainDim * 255);
    this.overlay.visible = n > 0.001 || d > 0.001 || rain > 0.01;
    if (col === this.lastColor || !this.poly.length) return;
    this.lastColor = col;
    this.overlay.clear();
    this.overlay.poly(this.poly).fill({ color: col });
  }
}

/** Additive lantern glows on stations and locomotive headlamps, visible at night. */
export class Glows {
  private stationGlows = new Map<number, Sprite>();
  private trainGlows = new Map<number, Sprite[]>();
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    /** screen offset of the rail under a tile position (negative is up); level when absent */
    private readonly railDz: (x: number, y: number) => number = () => 0,
  ) {}
  private make(frame: string) {
    const f = this.atlas.get(frame);
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    s.blendMode = 'add';
    s.cullable = true;
    this.layer.addChild(s);
    return s;
  }
  update(stations: Station[], trains: Train[], night: number) {
    const seenS = new Set<number>();
    for (const st of stations) {
      seenS.add(st.id);
      let s = this.stationGlows.get(st.id);
      if (!s) {
        s = this.make('fx/glow');
        this.stationGlows.set(st.id, s);
      }
      const p = this.surface(st.x, st.y);
      s.position.set(p.x + 10, p.y - 6);
      s.alpha = night * 0.6;
      s.visible = night > 0.02;
      s.scale.set(0.95 + st.level * 0.06);
    }
    for (const [id, s] of this.stationGlows)
      if (!seenS.has(id)) {
        s.destroy();
        this.stationGlows.delete(id);
      }
    const seenT = new Set<number>(),
      inside = insideAt.get(this.layer);
    for (const t of trains) {
      // a push-pull set lights the end that leads, whichever way it runs
      const lead = t.leadIndex ?? 0;
      const pose = t.poses[lead];
      if (!pose) continue;
      seenT.add(t.id);
      const dir = pose.heading + (t.reversed && !lead ? Math.PI : 0);
      // a rendered model says where its lamps are; any other engine glows ahead of its middle
      const spots: { x: number; y: number; up: number; size: number; front: number }[] = [];
      for (const lamp of t.locos[0]?.def.lamps ?? []) {
        const seg = t.vehiclePoses[lead]?.segments.find((g) => g.part === lamp.part);
        if (!seg) continue;
        const nose = seg.angle + (t.reversed ? Math.PI : 0) + (seg.mirror ? Math.PI : 0);
        const c = Math.cos(nose);
        const sn = Math.sin(nose);
        spots.push({
          x: seg.x + c * lamp.along + sn * lamp.across,
          y: seg.y + sn * lamp.along - c * lamp.across,
          up: lamp.up,
          size: 0.6,
          // a lamp is on the nose: seen while the nose points at the viewer's half
          front: Math.min(1, Math.max(0, (c + sn) * 2.5 + 0.5)),
        });
      }
      if (!spots.length)
        spots.push({
          x: pose.x + Math.cos(dir) * 0.36,
          y: pose.y + Math.sin(dir) * 0.36,
          up: 8,
          size: 1,
          front: 1,
        });
      let glows = this.trainGlows.get(t.id);
      if (!glows) this.trainGlows.set(t.id, (glows = []));
      while (glows.length < spots.length) glows.push(this.make('fx/glow_small'));
      glows.forEach((s, i) => {
        const spot = spots[i];
        if (!spot) {
          s.visible = false;
          return;
        }
        const w = tileToWorld(spot.x, spot.y);
        s.position.set(Math.round(w.x), Math.round(w.y - spot.up + this.railDz(spot.x, spot.y)));
        s.scale.set(spot.size);
        s.alpha = night * 0.9 * spot.front;
        s.visible = night > 0.02 && spot.front > 0 && !inside?.(spot.x, spot.y);
      });
    }
    for (const [id, glows] of this.trainGlows)
      if (!seenT.has(id)) {
        for (const s of glows) s.destroy();
        this.trainGlows.delete(id);
      }
  }
}

/**
 * Each layer's surface version (`Landscape.surfaceVersion`), by the layer: a ground light stands
 * on the surface of its tile, and stays where it is until this changes.
 */
export const surfaceVersions = new WeakMap<Container, () => number>();
/**
 * Is a point of a train under a mountain, where nothing of it shows, by the layer its smoke, its
 * glow or its light would stand in (`TunnelPortals.inside`)? A layer without one has no tunnels.
 */
export const insideAt = new WeakMap<Container, (x: number, y: number) => boolean>();

/** A lit tile: where it is and how bright its light is. */
interface Lit {
  x: number;
  y: number;
  alpha: number;
}

/** One number per tile, for a map up to 65536 tiles across. */
const tileKey = (x: number, y: number) => y * 65536 + x;

/**
 * Additive light diamonds on the tiles around lanterns and in front of locomotives. The lights are
 * worked out again only when what they come from changes: the night, the surface, the stations
 * (where they are and their level) or the tiles in front of the trains. A train moving on to a new
 * tile relights only the tiles it left and entered.
 */
export class GroundLights {
  private pool = new Map<number, Sprite>();
  /** What the station lights were worked out from: x, y and level of each station, in order. */
  private stationsSeen: number[] = [];
  /** The tile in front of each train when the train lights were worked out, x and y each. */
  private trainsSeen: number[] = [];
  private night = -1;
  private surfaceSeen = -1;
  /** The surface version the pooled sprites were placed on. */
  private placedOn = -1;
  /** The tiles the stations light, in the order they were first lit. */
  private stationLit = new Map<number, Lit>();
  /** The tiles the trains light, with what they show there, the stations' light added. */
  private trainLit = new Map<number, Lit>();
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    private readonly inBounds: (x: number, y: number) => boolean,
  ) {}
  private get(key: number, x: number, y: number) {
    let s = this.pool.get(key);
    if (!s) {
      const f = this.atlas.get('fx/light_tile');
      s = new Sprite(f.texture);
      s.anchor.set(f.anchorX, f.anchorY);
      s.blendMode = 'add';
      s.cullable = true;
      const p = this.surface(x, y);
      s.position.set(p.x, p.y);
      this.layer.addChild(s);
      this.pool.set(key, s);
    }
    return s;
  }
  private drop(key: number) {
    this.pool.get(key)?.destroy();
    this.pool.delete(key);
  }
  update(stations: Station[], trains: Train[], night: number) {
    if (!(night > 0.02)) {
      if (this.pool.size || this.stationLit.size) this.clear();
      return;
    }
    const surface = surfaceVersions.get(this.layer)?.() ?? 0;
    const stationsChanged = seeStations(this.stationsSeen, stations);
    if (stationsChanged || night !== this.night || surface !== this.surfaceSeen) {
      this.night = night;
      this.surfaceSeen = surface;
      seeTrains(this.trainsSeen, trains);
      this.lightAll(stations, trains, night, surface);
      return;
    }
    if (seeTrains(this.trainsSeen, trains)) this.lightTrains(trains, night);
  }
  /** Every light worked out again; each sprite placed on the surface as it is now. */
  private lightAll(stations: Station[], trains: Train[], night: number, surface: number) {
    this.stationLit = this.stationLights(stations, night);
    this.trainLit = this.trainLights(trains, night);
    const moved = surface !== this.placedOn;
    this.placedOn = surface;
    for (const [key, s] of this.pool)
      if (!this.stationLit.has(key) && !this.trainLit.has(key)) {
        s.destroy();
        this.pool.delete(key);
      }
    for (const lit of [this.stationLit, this.trainLit])
      for (const [key, l] of lit) {
        const s = this.get(key, l.x, l.y);
        if (moved) {
          const p = this.surface(l.x, l.y);
          s.position.set(p.x, p.y);
        }
        s.alpha = (this.trainLit.get(key) ?? l).alpha;
        s.visible = true;
      }
  }
  /** The trains moved on to other tiles: the tiles they left and entered are lit again. */
  private lightTrains(trains: Train[], night: number) {
    const before = this.trainLit;
    this.trainLit = this.trainLights(trains, night);
    for (const key of before.keys())
      if (!this.trainLit.has(key)) {
        const st = this.stationLit.get(key);
        if (st) this.pool.get(key)!.alpha = st.alpha;
        else this.drop(key);
      }
    for (const [key, l] of this.trainLit) {
      const s = this.get(key, l.x, l.y);
      s.alpha = l.alpha;
      s.visible = true;
    }
  }
  /** Each station lights the tiles within two steps of it, the nearer the brighter. */
  private stationLights(stations: Station[], night: number) {
    const lit = new Map<number, Lit>();
    const R = 2;
    for (const st of stations)
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d > R) continue;
          const x = st.x + dx;
          const y = st.y + dy;
          if (!this.inBounds(x, y)) continue;
          const key = tileKey(x, y);
          const a = night * (1 - d / (R + 1)) * (0.55 + st.level * 0.08);
          const l = lit.get(key);
          if (l) l.alpha = Math.min(1, l.alpha + a * 0.5);
          else lit.set(key, { x, y, alpha: a });
        }
    return lit;
  }
  /** Each train lights the tile in front of it, over what the stations light there. */
  private trainLights(trains: Train[], night: number) {
    const lit = new Map<number, Lit>(),
      inside = insideAt.get(this.layer);
    for (const t of trains) {
      const at = headTile(t);
      if (!at || !this.inBounds(at.x, at.y) || inside?.(at.x, at.y)) continue;
      const key = tileKey(at.x, at.y);
      const l = lit.get(key) ?? this.stationLit.get(key);
      const alpha = l ? Math.min(1, l.alpha + 0.4 * night) : 0.75 * night;
      lit.set(key, { x: at.x, y: at.y, alpha });
    }
    return lit;
  }
  private clear() {
    for (const s of this.pool.values()) s.destroy();
    this.pool.clear();
    this.stationLit.clear();
    this.trainLit.clear();
    this.stationsSeen = [];
    this.trainsSeen = [];
    this.night = -1;
  }
}

/** The tile a train's lamp lights, just in front of it; null for a train not on the map yet. */
function headTile(t: Train) {
  const lead = t.leadIndex ?? 0;
  const pose = t.poses[lead];
  if (!pose) return null;
  const dir = pose.heading + (t.reversed && !lead ? Math.PI : 0);
  // a rendered model's nose is where its measured length puts it; other engines reach a fixed way
  const reach = t.locos?.[0]?.def.spriteGear ? (t.vehicleSpecs[0]?.L ?? 1) / 2 + 0.6 : 1.1;
  return {
    x: Math.floor(pose.x + Math.cos(dir) * reach + 0.5),
    y: Math.floor(pose.y + Math.sin(dir) * reach + 0.5),
  };
}

/**
 * Have the stations changed (in number, order, place or level) since `seen` was taken? `seen`
 * holds x, y and level of each and takes the stations' when they have.
 */
function seeStations(seen: number[], stations: Station[]) {
  let same = seen.length === stations.length * 3;
  for (let i = 0; same && i < stations.length; i++) {
    const st = stations[i];
    same = seen[3 * i] === st.x && seen[3 * i + 1] === st.y && seen[3 * i + 2] === st.level;
  }
  if (same) return false;
  seen.length = 0;
  for (const st of stations) seen.push(st.x, st.y, st.level);
  return true;
}

/**
 * Has any train's lamp tile (`headTile`) changed since `seen` was taken, or a train come or gone?
 * `seen` holds x and y of each (-1 for none) and takes the trains' when they have.
 */
function seeTrains(seen: number[], trains: Train[]) {
  let same = seen.length === trains.length * 2;
  for (let i = 0; same && i < trains.length; i++) {
    const at = headTile(trains[i]);
    same = seen[2 * i] === (at ? at.x : -1) && seen[2 * i + 1] === (at ? at.y : -1);
  }
  if (same) return false;
  seen.length = 0;
  for (const t of trains) {
    const at = headTile(t);
    seen.push(at ? at.x : -1, at ? at.y : -1);
  }
  return true;
}

/** The slant the rain streak is drawn with: across over down. */
const STREAK_SLANT = -3 / 9;
/**
 * A falling drop's speed in screen px a second at wind strength `s`, `across` being the wind's
 * direction over the screen, -1..1: straight down in a calm, slanting further and falling harder
 * as it blows.
 */
/** The least lean of falling rain, as the tangent of 8 degrees. */
const RAIN_LEAN = 0.14;
export function rainVelocity(s: number, across: number) {
  return { vx: across * s * 620, vy: 620 * (1 + 0.35 * s) };
}
/** The rotation that takes the drawn streak to the direction a drop falls in. */
export function streakRotation(vx: number, vy: number) {
  return Math.atan2(STREAK_SLANT, 1) - Math.atan2(vx, vy);
}

/** Screen px a streak is long before its scale, and its texels per px. */
const STREAK_LONG = 26,
  STREAK_RES = 2;
let streak: Texture | null = null;
/**
 * A falling drop drawn smooth, at the atlas streak's slant: a hairline that comes out of nothing
 * and is brightest near its lower end. Null where nothing can be painted (Node).
 */
function smoothStreak(): Texture | null {
  if (streak || typeof document === 'undefined') return streak;
  const canvas = document.createElement('canvas'),
    across = Math.abs(STREAK_SLANT) * STREAK_LONG;
  canvas.width = Math.ceil((across + 4) * STREAK_RES);
  canvas.height = (STREAK_LONG + 4) * STREAK_RES;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(STREAK_RES, STREAK_RES);
  const fade = ctx.createLinearGradient(0, 2, 0, STREAK_LONG + 2);
  fade.addColorStop(0, 'rgba(214, 228, 240, 0)');
  fade.addColorStop(0.75, 'rgba(222, 234, 244, 0.6)');
  fade.addColorStop(1, 'rgba(236, 244, 250, 0.75)');
  ctx.strokeStyle = fade;
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(2 + across, 2);
  ctx.lineTo(2, STREAK_LONG + 2);
  ctx.stroke();
  streak = new Texture({
    source: new CanvasSource({
      resource: canvas,
      resolution: STREAK_RES,
      scaleMode: 'linear',
      autoGenerateMipmaps: true,
    }),
  });
  return streak;
}

/**
 * Screen-space rain streaks, slanted by the wind; density follows the weather intensity. The mask
 * keeps them to the map: none falls on the dark outside it.
 */
export class Rain {
  readonly root = new Container();
  private drops: { s: Sprite; pace: number }[] = [];
  /** Where drops land: tiny splashes. */
  private readonly rings = new Graphics();
  private splashes: { x: number; y: number; age: number }[] = [];
  private readonly clip = new Graphics();
  private corners: { x: number; y: number }[] = [];
  /** What the clip was last drawn from: redrawn only when one of these changes. */
  private clipFor: {
    corners: unknown;
    w: number;
    h: number;
    x: number;
    y: number;
    zoom: number;
  } | null = null;
  constructor(private readonly atlas: AtlasRegistry) {
    this.root.addChild(this.clip);
    this.root.addChild(this.rings);
    this.root.mask = this.clip;
  }
  /** The map's size in tiles: its edge is where the rain stops. */
  setWorld(w: number, h: number) {
    const b = 0.5;
    this.corners = [
      tileToWorld(-b, -b),
      tileToWorld(w - 1 + b, -b),
      tileToWorld(w - 1 + b, h - 1 + b),
      tileToWorld(-b, h - 1 + b),
    ];
  }
  update(
    dt: number,
    intensity: number,
    w: number,
    h: number,
    wind: { strength: number; dir: { x: number } },
    view: { x: number; y: number; zoom: number },
  ) {
    const want = Math.round(intensity * 520);
    while (this.drops.length < want) {
      const f = this.atlas.get('fx/rain'),
        smooth = smoothStreak(),
        s = new Sprite(smooth ?? f.texture);
      if (smooth) s.anchor.set(0.5);
      else s.anchor.set(f.anchorX, f.anchorY);
      s.position.set(Math.random() * (w + 200) - 100, Math.random() * h);
      // near drops are longer, brighter and faster than far ones
      const near = Math.random();
      s.scale.set(smooth ? 0.7 + 0.75 * near : 1.4 + near * 0.8);
      this.root.addChild(s);
      s.alpha = smooth ? 0.45 + 0.55 * near : 0.7 + near * 0.3;
      this.drops.push({ s, pace: 0.85 + near * 0.3 });
    }
    while (this.drops.length > want) this.drops.pop()!.s.destroy();
    this.root.visible = this.drops.length > 0;
    this.root.alpha = Math.min(0.9, intensity * 1.0);
    if (!this.drops.length) return;
    const wv = rainVelocity(wind.strength, wind.dir.x),
      // never straight down: at least an 8 degree lean, with the wind or to the right
      vy = wv.vy,
      vx =
        wv.vx +
        (Math.abs(wv.vx) < vy * RAIN_LEAN ? Math.sign(wv.vx || 1) * vy * RAIN_LEAN - wv.vx : 0),
      rotation = streakRotation(vx, vy),
      // how far a drop drifts across on its way down, so that the screen fills up to its edges
      drift = (vx / vy) * h;
    // splashes: new ones in step with the rain, each over in a third of a second
    this.rings.clear();
    const spawn = Math.min(1, dt * want * 0.1);
    for (let n = Math.floor(spawn) + (Math.random() < spawn % 1 ? 1 : 0); n > 0; n--)
      if (this.splashes.length < 90)
        this.splashes.push({ x: Math.random() * w, y: h * (0.12 + Math.random() * 0.88), age: 0 });
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const p = this.splashes[i];
      p.age += dt;
      const k = p.age / 0.35;
      if (k >= 1) {
        this.splashes.splice(i, 1);
        continue;
      }
      // a few drops thrown up and out; the rings on water are the water's own (water/sky.ts)
      for (let n = 0; n < 3; n++) {
        const out = (n - 1) * (1.5 + 5 * k) + (p.x % 2) - 1,
          up = 7 * k * (1 - k) * (n === 1 ? 2.2 : 1.3);
        this.rings
          .circle(p.x + out, p.y - up, 0.95 - 0.35 * k)
          .fill({ color: 0xdfe9f0, alpha: 0.6 * (1 - k) });
      }
    }
    for (const d of this.drops) {
      d.s.x += vx * d.pace * dt;
      d.s.y += vy * d.pace * dt;
      d.s.rotation = rotation;
      if (d.s.y > h + 12 || d.s.x < -40 - Math.abs(drift) || d.s.x > w + 40 + Math.abs(drift)) {
        d.s.x = Math.random() * (w + Math.abs(drift)) - Math.max(0, drift);
        d.s.y = -12 - Math.random() * 40;
      }
    }
    const k = this.clipFor;
    if (
      k &&
      k.corners === this.corners &&
      k.w === w &&
      k.h === h &&
      k.x === view.x &&
      k.y === view.y &&
      k.zoom === view.zoom
    )
      return;
    this.clipFor = { corners: this.corners, w, h, x: view.x, y: view.y, zoom: view.zoom };
    this.clip.clear();
    if (this.corners.length)
      this.clip
        .poly(
          this.corners.flatMap((p) => [
            (p.x - view.x) * view.zoom + w / 2,
            (p.y - view.y) * view.zoom + h / 2,
          ]),
        )
        .fill(0xffffff);
  }
}

/** World px a second the strongest wind carries fog. */
const FOG_WIND = 46;
/** Whole tiles from (`x0`, `y0`) up to but not including (`x1`, `y1`). */
export interface TileRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Drifting fog patches in world space around the camera plus a light screen haze. */
export class Fog {
  readonly patches = new Container();
  readonly haze = new Graphics();
  private items: { s: Sprite; ox: number; oy: number; vx: number; vy: number; phase: number }[] =
    [];
  private readonly clip = new Graphics();
  /** What the haze was last drawn from. */
  private hazeFor: { w: number; h: number; alpha: number } | null = null;
  constructor(private readonly atlas: AtlasRegistry) {
    this.patches.addChild(this.clip);
    this.patches.mask = this.clip;
  }
  /**
   * Clip fog to the map plus its void ring, and to the tiles of `reach`, the edge strip in view, so
   * patches never float over the page background.
   */
  setWorld(w: number, h: number, border: number, reach: readonly TileRect[] = []) {
    const shape = (r: TileRect) =>
      [
        tileToWorld(r.x0 - 0.5, r.y0 - 0.5),
        tileToWorld(r.x1 - 0.5, r.y0 - 0.5),
        tileToWorld(r.x1 - 0.5, r.y1 - 0.5),
        tileToWorld(r.x0 - 0.5, r.y1 - 0.5),
      ].flatMap((p) => [p.x, p.y]);
    this.clip.clear();
    const map = { x0: -border, y0: -border, x1: w + border, y1: h + border };
    for (const r of [map, ...reach]) this.clip.poly(shape(r)).fill(0xffffff);
  }
  update(
    dt: number,
    intensity: number,
    view: { x: number; y: number; w: number; h: number },
    screenW: number,
    screenH: number,
    wind: { strength: number; dir: { x: number; y: number } },
  ) {
    const want = intensity > 0.02 ? 18 : 0;
    while (this.items.length < want) {
      const f = this.atlas.get(`fx/fog_${this.items.length % 3}`);
      const s = new Sprite(f.texture);
      s.anchor.set(f.anchorX, f.anchorY);
      s.scale.set(3 + Math.random() * 2, 2.5 + Math.random() * 2);
      this.patches.addChild(s);
      this.items.push({
        s,
        ox: Math.random(),
        oy: Math.random(),
        vx: 6 + Math.random() * 8,
        vy: 1 + Math.random() * 2,
        phase: Math.random() * 6.28,
      });
    }
    while (this.items.length > want) this.items.pop()!.s.destroy();
    this.patches.visible = this.items.length > 0;
    this.patches.alpha = Math.min(1, intensity) * 0.6;
    for (const it of this.items) {
      // it drifts on the air as it always has, and the wind carries it along
      const vx = it.vx + wind.dir.x * wind.strength * FOG_WIND,
        vy = it.vy + wind.dir.y * wind.strength * FOG_WIND;
      it.ox = (it.ox + (vx * dt) / Math.max(1, view.w) + 1) % 1;
      it.oy = (it.oy + (vy * dt) / Math.max(1, view.h) + 1) % 1;
      it.phase += dt * 0.4;
      it.s.position.set(view.x + it.ox * view.w, view.y + it.oy * view.h + Math.sin(it.phase) * 8);
    }
    // redrawn only when its size or strength changes, and cleared once when it goes
    const alpha = intensity > 0.02 ? intensity * 0.16 : 0,
      h = this.hazeFor;
    if (!h || h.w !== screenW || h.h !== screenH || h.alpha !== alpha) {
      this.haze.clear();
      if (alpha > 0) this.haze.rect(0, 0, screenW, screenH).fill({ color: 0x9aa4b4, alpha });
      this.hazeFor = { w: screenW, h: screenH, alpha };
    }
    this.haze.visible = intensity > 0.02;
  }
}

interface Puff {
  s: Sprite;
  vx: number;
  vy: number;
  life: number;
  max: number;
  /** how dark it starts (0..1) and how far it grows over its life */
  a0: number;
  grow: number;
}

/** The most puffs alive at once: thirty trains stay cheap. */
const MAX_PUFFS = 480;

/** Smoke puffs from steam locomotives that are moving. */
export class Smoke {
  private puffs: Puff[] = [];
  private acc = new Map<number, number>();
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    /** screen offset of the rail under a tile position (negative is up); level when absent */
    private readonly railDz: (x: number, y: number) => number = () => 0,
  ) {}
  /**
   * `wind` carries the puffs downwind. A steam engine's smoke comes thicker and in faster puffs as
   * it runs faster; a diesel leaves a thin, small, grey exhaust.
   */
  update(
    trains: Train[],
    dt: number,
    enabled: boolean,
    wind?: { strength: number; dir: { x: number; y: number } },
  ) {
    const inside = insideAt.get(this.layer);
    const wx = wind ? wind.dir.x * (4 + 22 * wind.strength) : 0,
      wy = wind ? wind.dir.y * (2 + 10 * wind.strength) : 0;
    if (enabled)
      for (const t of trains) {
        const steam = t.hasSteam;
        if (!(steam || t.hasDiesel) || t.state !== 'moving' || t.speed < 0.05) continue;
        if (this.puffs.length >= MAX_PUFFS) break;
        // 0..1 of a fast run: thicker and bigger puffs the faster it goes
        const sf = Math.max(0.25, Math.min(1, t.speed / 3));
        const acc = (this.acc.get(t.id) ?? 0) + dt * (steam ? 0.6 + t.speed : 0.35 + 0.5 * t.speed);
        if (acc >= (steam ? 0.2 : 0.6)) {
          this.acc.set(t.id, 0);
          const pose = t.poses[0];
          const dir = pose.heading + (t.reversed ? Math.PI : 0);
          let cx = pose.x + Math.cos(dir) * 0.24;
          let cy = pose.y + Math.sin(dir) * 0.24;
          let up = 30;
          // a rendered model says where its chimney is: on its own part, ahead of that part's centre
          const outlet = t.locos[0]?.def.smoke?.[0];
          const seg = outlet && t.vehiclePoses[0]?.segments.find((g) => g.part === outlet.part);
          if (outlet && seg) {
            const nose = seg.angle + (t.reversed ? Math.PI : 0) + (seg.mirror ? Math.PI : 0);
            cx = seg.x + Math.cos(nose) * outlet.along;
            cy = seg.y + Math.sin(nose) * outlet.along;
            up = outlet.up;
          }
          if (inside?.(cx, cy)) continue;
          const w = tileToWorld(cx, cy);
          const f = this.atlas.get(`fx/smoke_${Math.floor(Math.random() * 3)}`);
          const s = new Sprite(f.texture);
          s.anchor.set(0.5);
          s.position.set(w.x, w.y - up + this.railDz(cx, cy));
          const a0 = steam ? 0.45 + 0.4 * sf : 0.22 + 0.12 * sf,
            size = steam ? 1.05 + 0.6 * sf : 0.4 + 0.15 * sf;
          s.alpha = a0;
          s.scale.set(size);
          if (!steam) s.tint = 0x9a9aa2;
          this.layer.addChild(s);
          this.puffs.push({
            s,
            vx: (Math.random() - 0.5) * 6 - 4 + wx * 0.3,
            vy: (steam ? -12 - 10 * sf : -9) - Math.random() * 6,
            life: 0,
            max: (steam ? 1.5 + 0.7 * sf : 1.0) + Math.random() * 0.6,
            a0,
            grow: (steam ? 1.2 + 1.2 * sf : 0.8) * size,
          });
        } else this.acc.set(t.id, acc);
      }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life += dt;
      // it goes with the wind, ever more as it rises and thins out
      p.vx += (wx - p.vx) * Math.min(1, dt * 0.9);
      p.vy += (wy - 14 - p.vy) * Math.min(1, dt * 0.25) * 0.5;
      p.s.x += p.vx * dt;
      p.s.y += p.vy * dt;
      const k = p.life / p.max;
      p.s.alpha = p.a0 * (1 - k) * (1 - k * 0.3);
      p.s.scale.set(p.s.scale.x + (p.grow * dt) / p.max);
      if (k >= 1) {
        p.s.destroy();
        this.puffs.splice(i, 1);
      }
    }
  }
}
