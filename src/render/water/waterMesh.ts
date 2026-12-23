import {
  BufferImageSource,
  Container,
  GlProgram,
  Mesh,
  MeshGeometry,
  RendererType,
  Shader,
  UniformGroup,
  type Renderer,
  type TextureSource,
} from 'pixi.js';
import { DEFAULT_RELIEF } from '../terrainRelief';
import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { channelsOf } from '../waterPaint';
import type { Shallows } from './boats';
import { WAY_RES, FIELD_RES, buildField, sightOf, type FieldHost, type WaterField } from './field';
import { NOISE_SIZE, noisePixels } from './noise';
import { WATER_PARTS, type Uniforms, type WaterFrame, type WaterPart } from './parts';
import { COMMON, VERTEX, assemble } from './shader';

/**
 * The water's own drawing: one mesh over the water of the map and the ground right beside it, on
 * the level each tile's water lies at, with one shader put together from the parts (shader.ts has
 * their contract). It lies over the painted ground, whose painter goes on with the bottom for a
 * little way under it (bed.ts), and under everything that stands on the map.
 *
 * Where it cannot be drawn (no WebGL, or a shader the machine does not take) it says so through
 * `lost`, and the painted water shows as it did before there was a shader.
 */
export interface WaterMeshHost {
  map: LandscapeMap;
  /** screen offset of the ground at a map point (negative is up) */
  elevation(x: number, y: number): number;
  /** the tile is in sight */
  revealed(x: number, y: number): boolean;
  /** tiles a swell has fallen behind on tile `i` */
  lag(i: number): number;
  /** the drawing cannot be had on this machine: the painter paints the water again */
  lost(): void;
}

/** Tiles from the water the mesh reaches over the land: what a wave can wet. */
const REACH = 2;
/** World pixels the ground a tile may differ from the water beside it and still be its beach. */
const LEVEL = 2;
/** How far toward the camera a bank can hide water, in tiles, and the steps it is looked for in. */
const SIGHT_REACH = 1.5,
  SIGHT_STEP = 0.15;
/** World pixels of the ground a tile further along the camera's sight lies lower on screen. */
const SIGHT_DROP = 32;
/** Tiles from a fall within which its painted foam shows alone, and where the drawing is whole. */
const FALL_NEAR = 0.6,
  FALL_FAR = 1.1;

/** One pass: the water itself, or its light over the night. */
interface Pass {
  mesh: Mesh<MeshGeometry, Shader>;
  parts: { part: WaterPart; uniforms: Record<string, unknown> }[];
  common: UniformGroup;
}

export class WaterMesh {
  /** under the night overlay, between the painted ground and what lies on it */
  readonly root = new Container({ eventMode: 'none' });
  /** over the night overlay; empty while no part has light */
  readonly light = new Container({ eventMode: 'none' });
  field: WaterField | null = null;
  private passes: Pass[] = [];
  private geometry: MeshGeometry | null = null;
  private pictures = new Map<string, TextureSource>();
  /** the names of each part's pictures */
  private readonly samplers = new Map<WaterPart, readonly string[]>();
  private near: BufferImageSource | null = null;
  private lie: BufferImageSource | null = null;
  private way: BufferImageSource | null = null;
  private failed = false;
  private checked = false;
  /** the field is to be worked out again, the mesh laid again */
  private stale = true;
  private bare = true;
  private readonly fieldHost: FieldHost;

  constructor(private readonly host: WaterMeshHost) {
    this.root.visible = this.light.visible = false;
    this.fieldHost = {
      over: (x, y) => this.over(x, y),
      screened: (x, y) => this.screened(x, y),
      lag: (i) => host.lag(i),
    };
    this.root.on('destroyed', () => {
      this.drop();
      for (const p of this.pictures.values()) p.destroy();
      this.pictures.clear();
    });
  }

  /** Whether a shader can be tried at all: a page with WebGL, not Node. */
  static possible(): boolean {
    return typeof document !== 'undefined' && typeof WebGL2RenderingContext !== 'undefined';
  }
  /** The drawing shows: what it draws need not be drawn otherwise. */
  get drawn() {
    return !this.failed;
  }

  private shoreNow: Shallows | null = null;
  /** What boats.ts and mirror.ts read of the water, once it is drawn; else null. */
  get shore(): Shallows | null {
    if (this.failed || !this.checked || !this.near) return null;
    if (this.shoreNow?.near !== this.near)
      this.shoreNow = {
        near: this.near,
        noise: this.pictures.get('uNoise')!,
        w: this.host.map.w,
        h: this.host.map.h,
        ...originOf(this.host.map),
      };
    return this.shoreNow;
  }

  /** A renderer without WebGL, or one whose driver refuses the shader, gets the painted water. */
  private check(renderer: Renderer) {
    this.checked = true;
    if (this.failed) return;
    if (renderer.type !== RendererType.WEBGL) return this.fail('the renderer is not WebGL');
    const { gl } = renderer as unknown as { gl: WebGL2RenderingContext };
    for (const { mesh } of this.passes) {
      const program = mesh.shader!.glProgram;
      for (const [type, source] of [
        [gl.VERTEX_SHADER, program.vertex],
        [gl.FRAGMENT_SHADER, program.fragment],
      ] as const) {
        const s = gl.createShader(type);
        if (!s) continue;
        gl.shaderSource(s, source!);
        gl.compileShader(s);
        const good = gl.getShaderParameter(s, gl.COMPILE_STATUS) || gl.isContextLost(),
          log = good ? '' : gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        if (!good) return this.fail(`the shader does not compile: ${log}`);
      }
    }
  }
  private fail(reason: string) {
    if (this.failed) return;
    this.failed = true;
    console.error(`Water: ${reason}; the painted water stands in`);
    this.drop();
    this.root.visible = this.light.visible = false;
    this.host.lost();
  }
  private drop() {
    for (const p of this.passes) {
      p.mesh.destroy();
      p.mesh.shader?.destroy();
    }
    this.passes = [];
    this.geometry?.destroy();
    this.geometry = null;
    for (const s of [this.near, this.lie, this.way]) s?.destroy();
    this.near = this.lie = this.way = null;
  }

  /** Land was revealed: the mesh is laid again before the next frame. */
  reveal() {
    this.bare = true;
  }
  /**
   * The ground of `tiles` (null: of any tile) moved: the mesh is laid again, and what hides the
   * water behind them is looked at again.
   */
  touch(tiles: ReadonlySet<number> | null) {
    if (this.failed || !this.field || this.stale) return;
    const { w, h } = this.host.map;
    if (!tiles) {
      this.bare = true;
      return;
    }
    let changed = false;
    const reach = Math.ceil(SIGHT_REACH);
    const again = new Set<number>();
    for (const i of tiles)
      for (let y = Math.floor(i / w) - reach; y <= Math.floor(i / w); y++)
        for (let x = (i % w) - reach; x <= i % w; x++)
          if (x >= 0 && y >= 0 && x < w && y < h) again.add(y * w + x);
    for (const i of tiles) this.bare ||= this.beside(i % w, Math.floor(i / w), REACH);
    for (const i of again)
      if (this.beside(i % w, Math.floor(i / w), 1)) {
        sightOf(this.field, this.fieldHost, i % w, Math.floor(i / w));
        changed = true;
      }
    if (changed) this.lie?.update();
  }
  /** A shore moved (`editedShore`): the whole field is worked out again before the next frame. */
  shoreMoved() {
    this.stale = true;
  }

  private beside(x: number, y: number, r: number) {
    const { w, h, terrain } = this.host.map;
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++)
      for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++)
        if (terrain[v * w + u] === Terrain.Water) return true;
    return false;
  }
  /** Whether something on the camera's side of tile (x, y) can hide its water, or a fall is on it. */
  private screened(x: number, y: number) {
    const { map, elevation } = this.host,
      { w, h } = map;
    if (!this.beside(x, y, 0)) return false;
    if (channelsOf(map, DEFAULT_RELIEF.step).falls.has(y * w + x)) return true;
    const own = elevation(x, y);
    for (let v = y; v <= Math.min(h - 1, y + 2); v++)
      for (let u = x; u <= Math.min(w - 1, x + 2); u++)
        if (Math.abs(u - x - v + y) <= 1 && elevation(u, v) < own - LEVEL) return true;
    return false;
  }
  private over(x: number, y: number) {
    const { map, elevation } = this.host,
      own = -elevation(Math.round(x), Math.round(y));
    let top = -SIGHT_DROP * SIGHT_STEP;
    for (let t = SIGHT_STEP; t <= SIGHT_REACH; t += SIGHT_STEP)
      top = Math.max(top, -elevation(x + t, y + t) - own - SIGHT_DROP * t);
    const cx = Math.max(0, Math.min(map.w - 1, Math.round(x))),
      cy = Math.max(0, Math.min(map.h - 1, Math.round(y)));
    for (const f of channelsOf(map, DEFAULT_RELIEF.step).falls.get(cy * map.w + cx) ?? []) {
      const away = (Math.hypot(x - f.mx, y - f.my) - FALL_NEAR) / (FALL_FAR - FALL_NEAR);
      top = Math.max(top, 8 - 12 * Math.max(0, away));
    }
    return top;
  }

  /** The field, its pictures and the passes, from the terrain as it is now. */
  private make() {
    this.stale = false;
    this.drop();
    const { map } = this.host;
    this.field = buildField(map, this.fieldHost);
    if (!this.field) return;
    const { w, h, near, lie, way } = this.field;
    this.near = picture(near, w * FIELD_RES, h * FIELD_RES);
    this.lie = picture(lie, w * FIELD_RES, h * FIELD_RES);
    this.way = picture(way, w * WAY_RES, h * WAY_RES);
    if (!this.pictures.has('uNoise')) {
      const noise = picture(noisePixels(), NOISE_SIZE, NOISE_SIZE, true);
      this.pictures.set('uNoise', noise);
      for (const part of WATER_PARTS) {
        const made = part.textures?.() ?? {};
        this.samplers.set(part, Object.keys(made));
        for (const name in made) this.pictures.set(name, made[name]);
      }
    }
    this.bare = true;
  }
  /** The tiles the mesh lies on: the water, and the ground at its level within REACH of it. */
  private lay() {
    this.bare = false;
    const { map, elevation, revealed } = this.host,
      { w, h, terrain } = map,
      positions: number[] = [],
      tiles: number[] = [],
      indices: number[] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!revealed(x, y) || !this.beside(x, y, REACH)) continue;
        const z = elevation(x, y);
        if (terrain[y * w + x] !== Terrain.Water && !this.beach(x, y, z)) continue;
        const k = positions.length / 2;
        for (const [a, b] of [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ]) {
          positions.push((x + a - y - b) * 32, (x + a + y + b) * 16 + z);
          tiles.push(x + a, y + b);
        }
        indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    const old = this.geometry;
    this.geometry = new MeshGeometry({
      positions: Float32Array.from(positions),
      uvs: Float32Array.from(tiles),
      indices: Uint32Array.from(indices),
    });
    if (!this.passes.length) {
      this.addPasses(this.geometry);
      // Pixi hands over its renderer on every frame the water is on the stage; the first is enough
      if (!this.checked)
        this.root.onRender = (renderer: Renderer) => {
          this.root.onRender = null;
          this.check(renderer);
        };
    } else for (const p of this.passes) p.mesh.geometry = this.geometry;
    old?.destroy();
    this.root.visible = indices.length > 0;
  }
  private beach(x: number, y: number, z: number) {
    const { map, elevation } = this.host,
      { w, h, terrain } = map;
    for (let v = Math.max(0, y - REACH); v <= Math.min(h - 1, y + REACH); v++)
      for (let u = Math.max(0, x - REACH); u <= Math.min(w - 1, x + REACH); u++)
        if (terrain[v * w + u] === Terrain.Water && Math.abs(elevation(u, v) - z) < LEVEL)
          return true;
    return false;
  }

  private addPasses(geometry: MeshGeometry) {
    const lit = WATER_PARTS.some((p) => p.light);
    for (const light of lit ? [false, true] : [false]) {
      const samplers = (p: WaterPart) => this.samplers.get(p) ?? [],
        common = new UniformGroup(COMMON()),
        used = WATER_PARTS.filter((p) => !light || p.light),
        resources: Record<string, unknown> = {
          water: common,
          uNear: this.near,
          uLie: this.lie,
          uWay: this.way,
          uNoise: this.pictures.get('uNoise'),
        },
        parts = used.map((part) => {
          const own: Uniforms = part.uniforms?.() ?? {};
          for (const name of samplers(part)) resources[name] = this.pictures.get(name);
          if (!Object.keys(own).length) return { part, uniforms: {} };
          const group = new UniformGroup(own);
          resources[`${part.name}Part`] = group;
          return { part, uniforms: group.uniforms as Record<string, unknown> };
        });
      const { map } = this.host;
      (common.uniforms.uMap as Float32Array).set([map.w, map.h]);
      (common.uniforms.uOrigin as Float32Array).set([originOf(map).originX, originOf(map).originY]);
      for (const { part, uniforms } of parts) part.site?.({ map, field: this.field! }, uniforms);
      const shader = new Shader({
          glProgram: GlProgram.from({
            vertex: VERTEX,
            fragment: assemble(WATER_PARTS, samplers, light),
            name: light ? 'water-light' : 'water',
          }),
          resources,
        }),
        mesh = new Mesh({ geometry, shader });
      if (light) mesh.blendMode = 'add';
      (light ? this.light : this.root).addChild(mesh);
      this.passes.push({ mesh, parts, common });
    }
  }
  /** One frame; `frame` is read and not kept. */
  update(frame: WaterFrame) {
    if (this.failed) return;
    try {
      if (this.stale) this.make();
      if (!this.field) return;
      if (this.bare) this.lay();
    } catch (error) {
      this.fail(String(error));
      return;
    }
    this.light.visible = frame.night > 0.02;
    for (const { parts, common } of this.passes) {
      const u = common.uniforms,
        wind = u.uWind as Float32Array;
      u.uTime = frame.clock;
      wind[0] = frame.wind.tile.x;
      wind[1] = frame.wind.tile.y;
      wind[2] = frame.wind.strength;
      u.uRain = frame.rain;
      u.uNight = frame.night;
      (u.uTint as Float32Array).set(frame.tint);
      u.uLife = frame.life;
      u.uZoom = frame.zoom;
      for (let k = 0; k < parts.length; k++) parts[k].part.update?.(frame, parts[k].uniforms);
    }
  }
}

/** Where the map's corner lies in the world, small enough for a shader's numbers. */
const originOf = ({ originX, originY }: LandscapeMap) => ({
  originX: ((originX % 4096) + 4096) % 4096,
  originY: ((originY % 4096) + 4096) % 4096,
});

function picture(pixels: Uint8Array, width: number, height: number, repeats = false) {
  return new BufferImageSource({
    resource: pixels,
    width,
    height,
    format: 'rgba8unorm',
    // the channels are numbers, not a colour with its alpha
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    addressMode: repeats ? 'repeat' : 'clamp-to-edge',
    autoGenerateMipmaps: repeats,
    autoGarbageCollect: false,
  });
}
