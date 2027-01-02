import type { TextureSource, UniformData } from 'pixi.js';
import type { LandscapeMap } from '../landscapeModel';
import type { WaterField } from './field';
import { bottom } from './bottom';
import { depth } from './depth';
import { ice } from './ice';
import { shoreFoam } from './shoreFoam';
import { shelter } from './shelter';
import { sky } from './sky';
import { surf } from './surf';
import { surface } from './surface';

/** A boat or a bird on the water, as it is drawn this frame. */
export interface AfloatView {
  /** its place, in map tiles */
  x: number;
  y: number;
  /** the way it heads, radians from +x toward +y in tiles; a lighthouse's beam: of the screen,
   * the 2:1 flattening taken out */
  angle: number;
  /** tiles a second through the water, below 0 astern; 0 at a berth, at anchor, for a bird */
  speed: number;
  /** half its length, in tiles; 0 for what is no boat (a bird, a lighthouse) */
  half: number;
  /** world pixels its lantern hangs over the water, 0 without one */
  lamp: number;
  /** how far it has come into sight, 0 to 1 */
  alpha: number;
  /** a phase of its own, radians */
  phase: number;
  /** half its width at the waterline, in tiles */
  beam: number;
  /** how it turns: radians a tile of its way */
  bend: number;
  /** tiles of its way behind it that show a wake */
  wake: number;
  /** how far the ice has closed round it, 0 to 1 */
  ice?: number;
}
/** A harbour on the water: the middle of its house, and the unit vector out along its jetty. */
export interface HarbourAt {
  x: number;
  y: number;
  outX: number;
  outY: number;
  /** its water is closed by ice */
  iced?: boolean;
}
/** A thing that stands in the water: a stone with a foam ring, or a pile. Map tiles. */
export interface StandsInWater {
  x: number;
  y: number;
  /** half its footing at the waterline, in tiles */
  r: number;
  kind: 'stone' | 'pile';
  /** a rock: the points where it meets the water, x and y by turns, in tiles from its place */
  foot?: readonly number[];
}

/** A lantern that hangs over the water: its foot in map tiles, its height in world pixels. */
export interface WaterLamp {
  x: number;
  y: number;
  up: number;
}

/** A lit window by the water, in world pixels: the foot of what it is in, and its height over it. */
export interface ShoreLight {
  x: number;
  y: number;
  up: number;
  /** 0 to 1 */
  bright: number;
}

/** What a frame hands every part. One object, refilled: a part copies what it keeps. */
export interface WaterFrame {
  /** real seconds since the last frame, 0 while the water stands still (the setting) */
  dt: number;
  /** the water's clock in seconds, the one `uTime` has */
  clock: number;
  /** what the camera shows, in world pixels, and screen pixels per world pixel */
  view: { x: number; y: number; w: number; h: number };
  zoom: number;
  /** strength 0 to 1, and the unit vector the wind blows along, in tiles */
  wind: { strength: number; tile: { x: number; y: number } };
  rain: number;
  /** 0 day to 1 deep night, and the colour the night overlay multiplies all of it by, 0 to 1 */
  night: number;
  tint: readonly [number, number, number];
  /** 1 near, falling to 0 in the far view: what moves may fade by it, colours stay */
  life: number;
  /** What floats, `afloatCount` of `afloat`: only those in or near the view. */
  afloat: readonly AfloatView[];
  afloatCount: number;
  /** What stands in the water on the whole map; `standingVersion` changes when it does. */
  standing: readonly StandsInWater[];
  standingVersion: number;
  /** The harbours' lanterns, lit at night; a new list when a harbour comes or goes. */
  lanterns: readonly WaterLamp[];
  /** The harbours themselves; a new list when one comes or goes. */
  harbours: readonly HarbourAt[];
  /** The ice: the frost (src/sim/ice.ts), how far a thaw has come, and the snow on it, 0 to 1;
   * the rinks on it, four numbers each (iceLife.ts); and the tugs' ways through it, a tile each
   * (lane.ts), a new one when they change. */
  ice: { frost: number; thaw: number; snow: number; rinks: Float32Array; lane?: Uint8Array | null };
  /** The lit windows of the buildings by the water; a new list when they change. */
  shoreLights: readonly ShoreLight[];
}

/** What a part is made from; asked for again when the terrain changes. */
export interface WaterSite {
  map: LandscapeMap;
  field: WaterField;
  /** screen offset of the ground or the water at a map point (negative is up) */
  elevation(x: number, y: number): number;
}

/** One uniform as Pixi takes it: `{ value: 0, type: 'f32' }`, `'vec2<f32>'`, ... */
export type Uniforms = Record<string, UniformData>;

/**
 * One part of the water's picture. The contract of `glsl` is in shader.ts. `U` are its uniforms by
 * name; `update` writes `uniforms.uName` of the same names each frame, and nothing allocates there.
 */
export interface WaterPart {
  /** the GLSL function the assembly calls, `void <name>(inout Water w)` */
  readonly name: string;
  readonly glsl: string;
  /**
   * `vec3 <name>Light(in Water w)`: light laid over the night, in a second pass drawn at night
   * only (shader.ts). Left out by a part that has none.
   */
  readonly light?: string;
  /**
   * With `light`: GLSL that comes before it and defines `bool <name>Lit()`, whether any of its light
   * can fall on this point, told from `vPx` alone. Where no part has light nothing else is read.
   */
  readonly lit?: string;
  /**
   * `float <name>Mutes(in Water w)`: how much of all light over the night this part covers here, 0
   * to 1. Read in the second pass, with the same `w` as `light`.
   */
  readonly mutes?: string;
  /** its uniforms, declared in GLSL by the assembly; names start with u and the part's name */
  uniforms?(): Uniforms;
  /** its pictures by sampler name; the assembly declares the samplers, the part makes them once */
  textures?(): Record<string, TextureSource>;
  /** the map was made or its terrain changed; `pictures` are those of `textures`, by name */
  site?(
    site: WaterSite,
    uniforms: Record<string, unknown>,
    pictures: Readonly<Record<string, TextureSource>>,
  ): void;
  update?(
    frame: WaterFrame,
    uniforms: Record<string, unknown>,
    pictures?: Readonly<Record<string, TextureSource>>,
  ): void;
}

/** The parts in the order the shader calls them. A new part is one line here. */
export const WATER_PARTS: readonly WaterPart[] = [
  bottom,
  depth,
  shelter,
  surface,
  surf,
  shoreFoam,
  sky,
  ice,
];
