import { BEAM_RIDE } from '../art/trackIllustrated';
import { UP } from '../art/tubeArt';
import {
  BufferImageSource,
  Container,
  Graphics,
  Matrix,
  Rectangle,
  Sprite,
  Texture,
} from 'pixi.js';
import { STEAM_PUFFS, steamFrame } from '../art/steam';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey, Dir, DIR_DX, DIR_DY, tileToWorld } from '../engine/iso';
import { doorsOf, type Door } from '../sim/doors';
import { stationSpan, type Station } from '../sim/stations';
import type { Train } from '../sim/trains';
import { lineDepth } from './lineDepth';
import { layerSlices } from './slices';

/** One matrix for every lamp's placing: `setFromMatrix` reads it into the sprite and keeps none. */
const SCRATCH = new Matrix();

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

/** The evening and the dawn under rain or snow clouds, per channel. */
const CLOUDED = [0.76, 0.79, 0.88] as const;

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
      // clouds hide the low sun: the evening of a rainy or snowy day is grey-blue, not orange
      tone = dusk.map((v, i) => {
        const clear = v + (dawn[i] - v) * m;
        return clear + (CLOUDED[i] - clear) * 0.85 * rain;
      });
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

/** A headlamp's light: pale warm white. */
export const LAMP_TINT = 0xfff0cc;
/** The beam a headlamp throws along the rails from the nose: its length and far width, tiles. */
export const BEAM = { long: 2.8, wide: 1.7, alpha: 0.55 };
/** The cone of air from the lamps down to the rails: how far ahead of the nose it lands, tiles. */
const CONE = { reach: 1.3, wide: 0.9, alpha: 0.32 };
/** The beam's warm light, and its picture's size. */
const BEAM_TINT = 0xffd9a0;
const BEAM_TEXELS = { long: 128, wide: 64 };
/** The beam on the rails is laid in this many lengths, each at the depth of the ground it is on. */
const POOL_PARTS = 4;
/** How far over the line it lies on a length of the beam sorts: over its rails, under the trains. */
const ON_RAILS = 1.5;
/** How far over its own tile a lamp and its cone sort: over the engine's body. */
const LAMP_LAYER = 16;
/** And a station's lantern: over the station's picture. */
const LANTERN_LAYER = 22;
/** How far it hangs from the middle of its door's tile towards the door, in tiles, and how high. */
const LANTERN_OUT = 0.55;
const LANTERN_UP = 12;

/** The door of a station that shows, with the place it was worked out for. */
const lanternDoors = new WeakMap<Station, { x: number; y: number; rot: number; door?: Door }>();
/**
 * The door a station's lantern hangs over: the one on a side that faces the camera, as a light on
 * a side turned away would lie on the roof. None for a depot, which has no lamp.
 */
export function lanternDoor(st: Station): Door | undefined {
  const known = lanternDoors.get(st);
  if (known && known.x === st.x && known.y === st.y && known.rot === st.rot) return known.door;
  const door =
    st.def && !st.def.depot
      ? doorsOf(st.def, st.x, st.y, st.rot).find((d) => d.side === Dir.E || d.side === Dir.S)
      : undefined;
  lanternDoors.set(st, { x: st.x, y: st.y, rot: st.rot, door });
  return door;
}
let beamTexture: Texture | null = null;
let poolTextures: Texture[] | null = null;
/** The beam's picture, length by length from the lamp. */
function poolParts(): Texture[] {
  const { source } = softBeam(),
    long = BEAM_TEXELS.long / POOL_PARTS;
  return (poolTextures ??= Array.from(
    { length: POOL_PARTS },
    (_, k) => new Texture({ source, frame: new Rectangle(k * long, 0, long, BEAM_TEXELS.wide) }),
  ));
}
/** A white beam from the left edge: narrow at the lamp, widening and fading, soft all round. */
function softBeam(): Texture {
  if (beamTexture) return beamTexture;
  const { long, wide } = BEAM_TEXELS,
    data = new Uint8Array(long * wide * 4);
  for (let y = 0; y < wide; y++)
    for (let x = 0; x < long; x++) {
      const u = (x + 0.5) / long,
        v = Math.abs((y + 0.5) / wide - 0.5) * 2,
        side = v / (0.4 + 0.6 * u),
        a = Math.round(
          255 * Math.min(1, u * 24) * (1 - u) ** 1.2 * Math.max(0, 1 - side * side) ** 1.5,
        );
      // premultiplied white
      data.fill(a, (y * long + x) * 4, (y * long + x) * 4 + 4);
    }
  return (beamTexture = new Texture({
    source: new BufferImageSource({
      resource: data,
      width: long,
      height: wide,
      scaleMode: 'linear',
      alphaMode: 'premultiplied-alpha',
    }),
  }));
}
/** The side of the lamp's soft disc, texels. */
const DISC = 64;
let disc: Texture | null = null;
/** A white disc, soft to its edge. */
function softDisc(): Texture {
  if (disc) return disc;
  const data = new Uint8Array(DISC * DISC * 4);
  for (let y = 0; y < DISC; y++)
    for (let x = 0; x < DISC; x++) {
      const r = Math.hypot(x + 0.5 - DISC / 2, y + 0.5 - DISC / 2) / (DISC / 2),
        a = Math.round(255 * Math.max(0, 1 - r) ** 1.6);
      // premultiplied white
      data.fill(a, (y * DISC + x) * 4, (y * DISC + x) * 4 + 4);
    }
  return (disc = new Texture({
    source: new BufferImageSource({
      resource: data,
      width: DISC,
      height: DISC,
      scaleMode: 'linear',
      alphaMode: 'premultiplied-alpha',
    }),
  }));
}

/** `over` of the lamps and the smoke: see `Glows`. */
export type Over = (
  x: number,
  y: number,
  of: PartAt,
  axis?: 'x' | 'y',
) => { body: number; front: number } | null;

/**
 * Additive lantern glows on stations and locomotive headlamps, visible at night. They stand among
 * the things on the map, each at the depth of what it shines from, so that a house before a train
 * hides its lamps with the train.
 */
export class Glows {
  private stationGlows = new Map<number, Sprite>();
  private trainGlows = new Map<number, Sprite[]>();
  /** the beam of each train's headlamps on the rails ahead */
  private pools = new Map<number, Sprite[]>();
  /** and the cone that joins it to the lamps */
  private cones = new Map<number, Sprite>();
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    /**
     * Screen offset of the rail under a tile position (negative is up), with `axis` that of the
     * line along it, wherever it stands over another; level when absent.
     */
    private readonly rail: (x: number, y: number, axis?: 'x' | 'y', of?: PartAt) => number = () =>
      0,
    /**
     * The depth of the bridge or the raised guideway an engine is on, at a tile position: its body,
     * and its front, which goes over what is on it; null where it is on neither.
     */
    private readonly over: Over = () => null,
  ) {}
  /** The engine whose lamps are being lit. */
  private of: PartAt | undefined;
  /** The train whose lamps are being lit rides a guideway's beam. */
  private onBeam = false;
  /** and runs along this axis */
  private axis: 'x' | 'y' = 'x';
  private railDz(x: number, y: number) {
    return (
      this.rail(x, y, this.onBeam ? this.axis : undefined, this.of) -
      (this.onBeam ? BEAM_RIDE * UP : 0)
    );
  }
  /** `own`, or the depth of what is `above` the bridge or the raised guideway the engine is on. */
  private depth(x: number, y: number, own: number, above = 2) {
    const on = this.of && this.over(x, y, this.of, this.onBeam ? this.axis : undefined);
    return on ? Math.max(own, on.body + above) : own;
  }
  private light(texture: Texture, tint = 0xffffff) {
    const s = new Sprite({ texture, tint, blendMode: 'add', cullable: true, label: 'emissive' });
    return this.layer.addChild(s);
  }
  private lamp() {
    const s = this.light(softDisc(), LAMP_TINT);
    s.anchor.set(0.5);
    return s;
  }
  private make(frame: string) {
    const f = this.atlas.get(frame),
      s = this.light(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    return s;
  }
  update(stations: Station[], trains: Train[], night: number) {
    const seenS = new Set<number>(),
      slices = layerSlices.get(this.layer);
    for (const st of stations) {
      const door = lanternDoor(st);
      if (!door) continue;
      seenS.add(st.id);
      let s = this.stationGlows.get(st.id);
      const made = !s;
      if (!s) {
        s = this.make('fx/glow');
        this.stationGlows.set(st.id, s);
      }
      const p = this.surface(door.tile.x, door.tile.y),
        out = tileToWorld(DIR_DX[door.side] * LANTERN_OUT, DIR_DY[door.side] * LANTERN_OUT),
        x = p.x + out.x,
        y = p.y + out.y - LANTERN_UP;
      if (made || s.x !== x || s.y !== y) {
        // cut where the station's picture is: each part lies over the wall behind it, under what
        // stands before that wall, however long the building is
        const { w, h } = stationSpan(st.def, st.rot);
        s.position.set(x, y);
        s.zIndex = depthKey(st.x + w - 1, st.y + h - 1, LANTERN_LAYER);
        slices?.set(s, { x0: st.x, y0: st.y, x1: st.x + w, y1: st.y + h });
      }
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
      inside = insideAt.get(this.layer),
      lampLight = lampLightAt.get(this.layer);
    for (const t of trains) {
      // a push-pull set lights the end that leads, whichever way it runs
      const lead = t.leadIndex ?? 0;
      const pose = t.poses[lead];
      // a pod shines into its tube, high over the ground: no beam lies under it
      if (!pose || t.pod) continue;
      this.onBeam = t.locos[0]?.def.gauge === 'maglev';
      this.of = { x: pose.x, y: pose.y, level: t.levelAt?.(lead) ?? 0 };
      seenT.add(t.id);
      const dir = pose.heading + (t.reversed && !lead ? Math.PI : 0);
      // a rendered model says where its lamps are; any other engine glows ahead of its middle
      const spots: { x: number; y: number; up: number; size: number; front: number }[] = [];
      for (const lamp of t.locos[0]?.def.lamps ?? []) {
        const seg = t.vehiclePoses[lead]?.segments.find((g) => g.part === lamp.part);
        if (!seg) continue;
        this.axis = Math.abs(Math.cos(seg.angle)) > 0.7 ? 'x' : 'y';
        const nose = seg.angle + (t.reversed ? Math.PI : 0) + (seg.mirror ? Math.PI : 0);
        const c = Math.cos(nose);
        const sn = Math.sin(nose);
        spots.push({
          x: seg.x + c * lamp.along + sn * lamp.across,
          y: seg.y + sn * lamp.along - c * lamp.across,
          up: lamp.up,
          size: 1,
          // a lamp is on the nose: seen while the nose points at the viewer's half
          front: Math.min(1, Math.max(0, (c + sn) * 2.5 + 0.5)),
        });
      }
      if (!spots.length)
        spots.push({
          x: pose.x + Math.cos(dir) * 0.36,
          y: pose.y + Math.sin(dir) * 0.36,
          up: 8,
          size: 1.5,
          front: 1,
        });
      let glows = this.trainGlows.get(t.id);
      if (!glows) this.trainGlows.set(t.id, (glows = []));
      while (glows.length < spots.length) glows.push(this.lamp());
      // the beam starts at the nose of the head, where a rendered model's length puts it
      const reach = t.locos[0]?.def.spriteGear ? (t.vehicleSpecs[lead]?.L ?? 1) / 2 : 0.5,
        nose = { x: pose.x + Math.cos(dir) * reach, y: pose.y + Math.sin(dir) * reach };
      const lit = night * (lampLight?.(pose, nose, dir, !!t.belowAt?.(lead)) ?? 1);
      this.beam(t, nose, dir, lit, inside);
      // where the lamps that are seen shine from, on the screen
      let sx = 0,
        sy = 0,
        seen = 0;
      glows.forEach((s, i) => {
        const spot = spots[i];
        if (!spot) {
          s.visible = false;
          return;
        }
        const w = tileToWorld(spot.x, spot.y);
        s.position.set(Math.round(w.x), Math.round(w.y - spot.up + this.railDz(spot.x, spot.y)));
        s.zIndex = this.depth(spot.x, spot.y, depthKey(spot.x, spot.y, LAMP_LAYER));
        // 6 world px across at size 1
        s.scale.set((spot.size * 6) / DISC);
        s.alpha = Math.min(night, lit * 3) * 0.95 * spot.front;
        s.visible = lit > 0.02 && spot.front > 0 && !inside?.(spot.x, spot.y);
        sx += s.x * spot.front;
        sy += s.y * spot.front;
        seen += spot.front;
      });
      this.cone(t, nose, dir, lit, seen ? { x: sx / seen, y: sy / seen } : null, seen, inside);
    }
    for (const [id, glows] of this.trainGlows)
      if (!seenT.has(id)) {
        for (const s of glows) s.destroy();
        this.trainGlows.delete(id);
        for (const s of this.pools.get(id) ?? []) s.destroy();
        this.pools.delete(id);
        this.cones.get(id)?.destroy();
        this.cones.delete(id);
      }
  }
  /** A length of light with the lamp at its left edge. */
  private wedge(texture: Texture) {
    const s = this.light(texture, BEAM_TINT);
    s.anchor.set(0, 0.5);
    return s;
  }
  /**
   * From the lamps at screen point `from` down to the rails a little ahead of the nose: it fades
   * out as the nose turns away, where the engine's own body would be in its way.
   */
  private cone(
    t: Train,
    nose: { x: number; y: number },
    dir: number,
    night: number,
    from: { x: number; y: number } | null,
    front: number,
    inside: ((x: number, y: number) => boolean) | undefined,
  ) {
    let s = this.cones.get(t.id);
    if (!s) this.cones.set(t.id, (s = this.wedge(softBeam())));
    s.visible = !!from && night > 0.02 && !inside?.(nose.x, nose.y);
    if (!s.visible) return;
    const x = nose.x + Math.cos(dir) * CONE.reach,
      y = nose.y + Math.sin(dir) * CONE.reach,
      to = tileToWorld(x, y),
      across = tileToWorld(-Math.sin(dir), Math.cos(dir)),
      wide = CONE.wide / BEAM_TEXELS.wide;
    s.setFromMatrix(
      SCRATCH.set(
        (to.x - from!.x) / BEAM_TEXELS.long,
        (to.y + this.railDz(x, y) - from!.y) / BEAM_TEXELS.long,
        across.x * wide,
        across.y * wide,
        from!.x,
        from!.y,
      ),
    );
    s.zIndex = this.depth(x, y, depthKey(x, y, LAMP_LAYER));
    s.alpha = night * CONE.alpha * Math.min(1, front);
  }
  /** The beam on the rails ahead of the leading end's nose, along the way the head points. */
  private beam(
    t: Train,
    nose: { x: number; y: number },
    dir: number,
    night: number,
    inside: ((x: number, y: number) => boolean) | undefined,
  ) {
    let parts = this.pools.get(t.id);
    if (!parts) this.pools.set(t.id, (parts = poolParts().map((part) => this.wedge(part))));
    const visible = night > 0.02 && !inside?.(nose.x, nose.y);
    for (const s of parts) s.visible = visible;
    if (!visible) return;
    const cos = Math.cos(dir),
      sin = Math.sin(dir),
      // the beam lies on the ground: its length and width are tiles, seen as the ground is
      ahead = tileToWorld(cos, sin),
      across = tileToWorld(-sin, cos),
      at = tileToWorld(nose.x, nose.y),
      middle = this.railDz(nose.x + cos * (BEAM.long / 2), nose.y + sin * (BEAM.long / 2)),
      foot = this.railDz(nose.x, nose.y),
      long = BEAM.long / BEAM_TEXELS.long,
      wide = BEAM.wide / BEAM_TEXELS.wide,
      right = ahead.x * long,
      down = ahead.y * long + ((middle - foot) * 2) / BEAM_TEXELS.long,
      step = BEAM_TEXELS.long / POOL_PARTS,
      // the end of each length that is nearer the camera
      near = cos + sin > 0 ? 1 : 0;
    parts.forEach((s, k) => {
      s.setFromMatrix(
        SCRATCH.set(
          right,
          down,
          across.x * wide,
          across.y * wide,
          at.x + right * step * k,
          at.y + foot + down * step * k,
        ),
      );
      const d = (BEAM.long * (k + near)) / POOL_PARTS;
      const bx = Math.round(nose.x + cos * d),
        by = Math.round(nose.y + sin * d);
      s.zIndex = this.depth(bx, by, lineDepth(bx, by) + ON_RAILS, 0.5);
      s.alpha = night * BEAM.alpha;
    });
  }
}

/**
 * Each layer's surface version (`Landscape.surfaceVersion`), by the layer: a ground light stands
 * on the surface of its tile, and stays where it is until this changes.
 */
export const surfaceVersions = new WeakMap<Container, () => number>();
/**
 * How much of the light of an engine's lamps falls on what is ahead, 0 to 1, by the layer the glows
 * are in: its middle, its nose, the way it heads and whether it is below the ground.
 */
export const lampLightAt = new WeakMap<
  Container,
  (at: Spot, nose: Spot, dir: number, below: boolean) => number
>();
/** Where a part of a train is and the level it is on (`Train.levelAt`). */
export interface PartAt {
  x: number;
  y: number;
  level: number;
}
interface Spot {
  x: number;
  y: number;
}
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
    for (const st of stations) {
      const from = lanternDoor(st)?.tile ?? st;
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d > R) continue;
          const x = from.x + dx;
          const y = from.y + dy;
          if (!this.inBounds(x, y)) continue;
          const key = tileKey(x, y);
          const a = night * (1 - d / (R + 1)) * (0.55 + st.level * 0.08);
          const l = lit.get(key);
          if (l) l.alpha = Math.min(1, l.alpha + a * 0.5);
          else lit.set(key, { x, y, alpha: a });
        }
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
  /** the train it left */
  of: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  /** how dense it starts (0..1), how big, and how far it grows over its life */
  a0: number;
  size: number;
  grow: number;
  /** its own colour by day */
  tint: number;
  /** its depth: its chimney's as it left */
  z: number;
}

/** The most puffs alive at once: thirty trains stay cheap. */
const MAX_PUFFS = 720;
/** The most pictures kept for one train's next puffs. */
const MAX_SPARE = 24;
/** Above this many trains each one smokes the thinner, so that the last ones smoke as well. */
const FULL_SMOKE = 24;
/** The share of a puff's life it keeps its body before it thins out. */
const DENSE = 0.35;
/** How much of the evening's and the night's colour the smoke takes. */
const NIGHT_SHARE = 0.88;
/** An engine that moved further than this between two frames, in pixels, was set down elsewhere. */
const LEAP = 90;
/** A steam engine setting off, under this speed, blows its cylinders clear. */
const DRAIN_SPEED = 0.6;

/** What leaves an engine: puffs per second, and what each is like. */
interface Exhaust {
  rate: number;
  alpha: number;
  size: number;
  grow: number;
  life: number;
  rise: number;
}
/** `run` is 0..1 of a fast run: the faster an engine goes, the thicker its smoke. */
const EXHAUST = {
  steam: (speed: number, run: number): Exhaust => ({
    rate: 4 + 5 * Math.min(4, speed),
    alpha: 0.9 + 0.08 * run,
    size: 0.42 + 0.12 * run,
    grow: 1.05 + 0.7 * run,
    life: 2 + 1.2 * run,
    rise: 17 + 5 * run,
  }),
  /** a fire kept in while the engine stands */
  idle: (): Exhaust => ({ rate: 1.6, alpha: 0.55, size: 0.24, grow: 0.5, life: 1.7, rise: 13 }),
  diesel: (speed: number, run: number): Exhaust => ({
    rate: 1.5 + 1.2 * Math.min(4, speed),
    alpha: 0.26 + 0.14 * run,
    size: 0.2 + 0.05 * run,
    grow: 0.4 + 0.15 * run,
    life: 1.0,
    rise: 10,
  }),
} as const;

/** How far over its own tile a puff sorts: over the train it comes from and its wires. */
const SMOKE_LAYER = 60;

/**
 * The smoke of the engines: a plume of painted billows (src/art/steam.ts) over their way. It
 * stands among the things on the map, at the depth of the chimney it left.
 */
export class Smoke {
  private puffs: Puff[] = [];
  /**
   * By train: the pictures of its puffs that have gone, hidden where they were, for its next ones.
   * Taking one out of the layer and putting it in again moves tens of thousands of children by one
   * place each time; one that is used again by the same engine moves past its few neighbours.
   */
  private readonly spare = new Map<number, Sprite[]>();
  /** how many those are, all trains together */
  private spares = 0;
  /** By train: the puff it owes, its next picture, and where its chimney was a frame ago. */
  private stacks = new Map<
    number,
    { owed: number; drain: number; n: number; x: number; y: number }
  >();
  private light = 0xffffff;
  /** The train, by its place in the fleet, that is served first: see `emit`. */
  private turn = 0;
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    /** screen offset of the rail under a tile position (negative is up); level when absent */
    private readonly railDz: (x: number, y: number, of?: PartAt) => number = () => 0,
    private readonly over: Over = () => null,
  ) {}
  /**
   * `wind` carries the puffs downwind. A steam engine's smoke comes thicker and in faster puffs as
   * it runs faster, and rises thinly while it stands; a diesel leaves a thin, small, grey exhaust.
   * `light` is the colour of the hour over the world (`DayNight.color`): the smoke takes its own
   * share of it, so its puffs count as lights (`emissive`) for the colour over the layer.
   */
  update(
    trains: Train[],
    dt: number,
    enabled: boolean,
    wind?: { strength: number; dir: { x: number; y: number } },
    light = 0xffffff,
  ) {
    const wx = wind ? wind.dir.x * (4 + 22 * wind.strength) : 0,
      wy = wind ? wind.dir.y * (2 + 10 * wind.strength) : 0;
    if (light !== this.light) {
      this.light = light;
      for (const p of this.puffs) p.s.tint = this.lit(p.tint);
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      this.age(p, dt, wx, wy);
      if (p.life < p.max) continue;
      this.retire(p);
      this.puffs.splice(i, 1);
    }
    this.clearSpare(trains);
    if (enabled && dt > 0) this.emit(trains, dt, wx, wy);
  }

  private lit(tint: number) {
    return this.light === 0xffffff ? tint : mul(tint, lerpColor(0xffffff, this.light, NIGHT_SHARE));
  }

  private emit(trains: Train[], dt: number, wx: number, wy: number) {
    const inside = insideAt.get(this.layer),
      thin = Math.min(1, FULL_SMOKE / Math.max(1, trains.length));
    // At the cap the trains take turns: the next frame starts with the first one left out, so the
    // end of the fleet smokes as much as its head. Below the cap the turn never moves.
    const n = trains.length,
      first = n ? this.turn % n : 0;
    let left = false;
    for (let j = 0; j < n; j++) {
      const i = (first + j) % n,
        t = trains[i],
        steam = t.hasSteam,
        moving = t.state === 'moving' && t.speed >= 0.05,
        pose = t.poses[0];
      if (!pose || !(steam ? moving || t.coal > 0 : t.hasDiesel && moving)) continue;
      const run = Math.max(0.25, Math.min(1, t.speed / 3)),
        kind = !steam ? 'diesel' : moving ? 'steam' : 'idle',
        out = EXHAUST[kind](t.speed, run),
        at = chimney(t),
        dir = pose.heading + (t.reversed ? Math.PI : 0),
        of = { x: pose.x, y: pose.y, level: t.levelAt?.(0) ?? 0 },
        w = tileToWorld(at.x, at.y),
        x = w.x,
        y = w.y - at.up + this.railDz(at.x, at.y, of),
        z = Math.max(
          depthKey(at.x, at.y, SMOKE_LAYER),
          (this.over(at.x, at.y, of)?.front ?? -Infinity) + 1,
        );
      let stack = this.stacks.get(t.id);
      if (!stack) this.stacks.set(t.id, (stack = { owed: 1, drain: 0, n: t.id, x, y }));
      if (Math.hypot(x - stack.x, y - stack.y) > LEAP) Object.assign(stack, { x, y });
      stack.owed = Math.min(stack.owed + dt * out.rate * thin, 12);
      const count = Math.floor(stack.owed);
      stack.owed -= count;
      const hidden = of.level < 0 || (!of.level && !!inside?.(at.x, at.y)),
        room = MAX_PUFFS - this.puffs.length;
      if (!left && !hidden && count > room) {
        left = true;
        // one that got a part of its puffs has had its turn
        this.turn = room > 0 ? i + 1 : i;
      }
      for (let k = 1; k <= count && !hidden && this.puffs.length < MAX_PUFFS; k++) {
        // a frame that owes several lays them along the way the chimney went in it
        const f = k / count,
          // the beat of the exhaust: a big puff, a small one
          beat = kind === 'steam' ? (stack.n % 2 ? 1.12 : 0.85) : 1,
          p = this.puff(stack.n++, stack.x + (x - stack.x) * f, stack.y + (y - stack.y) * f, {
            of: t.id,
            vx: (Math.random() - 0.5) * 9 + wx * 0.25,
            vy: -out.rise * (0.8 + 0.5 * Math.random()),
            max: out.life * (0.7 + 0.6 * Math.random()),
            a0: out.alpha,
            size: out.size * beat,
            grow: out.grow * beat * (0.7 + 0.6 * Math.random()),
            tint: steam ? STEAM_TINTS[stack.n % STEAM_TINTS.length] : DIESEL_TINT,
            z,
          });
        this.age(p, (1 - f) * dt, wx, wy);
      }
      Object.assign(stack, { x, y });
      if (kind !== 'steam' || t.speed >= DRAIN_SPEED || hidden) continue;
      stack.drain += dt * 7;
      if (stack.drain < 1) continue;
      if (this.puffs.length >= MAX_PUFFS) {
        if (!left) this.turn = i;
        left = true;
        continue;
      }
      stack.drain = 0;
      // out of the cylinders on the viewer's side, low and away from the engine
      const side = Math.cos(dir) >= Math.sin(dir) ? 1 : -1,
        ox = -Math.sin(dir) * side,
        oy = Math.cos(dir) * side,
        q = tileToWorld(at.x + ox * 0.13, at.y + oy * 0.13),
        away = tileToWorld(ox, oy);
      this.puff(stack.n++, q.x, q.y - 3 + this.railDz(at.x, at.y, of), {
        of: t.id,
        vx: away.x * 0.55,
        vy: away.y * 0.55 - 2,
        max: 0.7 + 0.3 * Math.random(),
        a0: 0.7,
        size: 0.2,
        grow: 0.55,
        tint: 0xffffff,
        z,
      });
    }
    if (this.stacks.size > trains.length * 2 + 8) {
      const here = new Set(trains.map((t) => t.id));
      for (const id of this.stacks.keys()) if (!here.has(id)) this.stacks.delete(id);
    }
  }

  private retire({ s, of }: Puff) {
    let kept = this.spare.get(of);
    if (!kept) this.spare.set(of, (kept = []));
    if (kept.length >= MAX_SPARE) s.destroy();
    else {
      s.visible = false;
      kept.push(s);
      this.spares++;
    }
  }
  /** The pictures kept for trains that are gone go too. */
  private clearSpare(trains: readonly Train[]) {
    if (!this.spare.size) return;
    const here = new Set(trains.map((t) => t.id));
    for (const [id, kept] of this.spare)
      if (!here.has(id)) {
        for (const s of kept) s.destroy();
        this.spares -= kept.length;
        this.spare.delete(id);
      }
  }

  /** A picture kept for `id`; at the cap on all pictures, one kept for another train. */
  private reuse(id: number): Sprite | undefined {
    let kept = this.spare.get(id);
    if (!kept?.length && this.spares && this.puffs.length + this.spares >= MAX_PUFFS)
      kept = [...this.spare.values()].find((list) => list.length);
    const s = kept?.pop();
    if (s) this.spares--;
    return s;
  }

  private puff(n: number, x: number, y: number, how: Omit<Puff, 's' | 'life'>): Puff {
    const f = this.atlas.get(steamFrame(Math.abs(n * 5) % STEAM_PUFFS)),
      kept = this.reuse(how.of),
      s = kept ?? new Sprite({ label: 'emissive' }),
      p: Puff = { ...how, s, life: 0 };
    s.texture = f.texture;
    s.zIndex = how.z;
    s.visible = true;
    s.anchor.set(0.5);
    s.position.set(x, y);
    s.scale.set(p.size);
    s.alpha = p.a0;
    s.tint = this.lit(p.tint);
    s.cullable = true;
    if (!kept) this.layer.addChild(s);
    this.puffs.push(p);
    return p;
  }

  /** It goes with the wind, ever more as it rises, swells fast at first and thins out at last. */
  private age(p: Puff, dt: number, wx: number, wy: number) {
    p.life += dt;
    p.vx += (wx - p.vx) * Math.min(1, dt * 0.9);
    p.vy += (wy - 9 - p.vy) * Math.min(1, dt * 0.7);
    p.s.x += p.vx * dt;
    p.s.y += p.vy * dt;
    const k = Math.min(1, p.life / p.max);
    p.s.alpha = p.a0 * (1 - Math.pow(Math.max(0, (k - DENSE) / (1 - DENSE)), 1.2));
    p.s.scale.set(p.size + p.grow * Math.pow(k, 0.7));
  }
}

/** Coal smoke in the steam: some puffs are a little warmer and darker than others. */
const STEAM_TINTS = [0xffffff, 0xf3efe8, 0xffffff, 0xe6e1d9, 0xf9f6f0];
const DIESEL_TINT = 0x8f8f98;

/** Where an engine's smoke leaves it: a tile position, and pixels above the rail there. */
function chimney(t: Train) {
  const flip = t.reversed ? Math.PI : 0,
    // a rendered model says where its chimney is: on its own part, ahead of that part's centre
    outlet = t.locos[0]?.def.smoke?.[0],
    seg = outlet && t.vehiclePoses[0]?.segments.find((g) => g.part === outlet.part);
  if (outlet && seg) {
    const nose = seg.angle + flip + (seg.mirror ? Math.PI : 0);
    return {
      x: seg.x + Math.cos(nose) * outlet.along,
      y: seg.y + Math.sin(nose) * outlet.along,
      up: outlet.up,
    };
  }
  const { x, y, heading } = t.poses[0],
    dir = heading + flip;
  return { x: x + Math.cos(dir) * 0.24, y: y + Math.sin(dir) * 0.24, up: 30 };
}

/** Two colours, channel by channel: `a` towards `b`, and one laid over the other. */
function lerpColor(a: number, b: number, k: number) {
  let out = 0;
  for (const sh of [16, 8, 0]) {
    const p = (a >> sh) & 255,
      q = (b >> sh) & 255;
    out |= Math.round(p + (q - p) * k) << sh;
  }
  return out;
}
function mul(a: number, b: number) {
  let out = 0;
  for (const sh of [16, 8, 0])
    out |= Math.round((((a >> sh) & 255) * ((b >> sh) & 255)) / 255) << sh;
  return out;
}
