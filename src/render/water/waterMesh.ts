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
import { COAST_TILES } from '../edgeCoast';
import { EDGE_SEA, coastSide, rimmed, withoutRim } from './edge';
import { WAY_RES, FIELD_RES, buildField, sightOf, type FieldHost, type WaterField } from './field';
import { NOISE_SIZE, noisePixels } from './noise';
import { WATER_PARTS, type Uniforms, type WaterFrame, type WaterPart } from './parts';
import { COMMON, VERTEX, assemble } from './shader';
import { REACH, keptOff, type WashHost } from './wash';

/**
 * The water's own drawing: one mesh over the water of the map and the ground right beside it, on
 * the level each tile's water lies at, with one shader put together from the parts (shader.ts has
 * their contract). It lies over the painted ground, whose painter goes on with the bottom for a
 * little way under it (bed.ts), and under everything that stands on the map.
 *
 * Where it cannot be drawn (no WebGL, or a shader the machine does not take) it says so through
 * `lost`, and the painted water shows as it did before there was a shader.
 */
export interface WaterMeshHost extends WashHost {
  map: LandscapeMap;
  /** the tile is in sight */
  revealed(x: number, y: number): boolean;
  /** tiles a swell has fallen behind on tile `i` */
  lag(i: number): number;
  /** the drawing cannot be had on this machine: the painter paints the water again */
  lost(): void;
}

/** World pixels the ground a tile may differ from the water beside it and still be its beach. */
const LEVEL = 2;
/** World pixels it may differ and still be drawn, as the bank of a line's bed is (wash.ts). */
const BANK = 9;
/** How far toward the camera a bank can hide water, in tiles, and the steps it is looked for in. */
const SIGHT_REACH = 1.5,
  SIGHT_STEP = 0.15;
/** World pixels of the ground a tile further along the camera's sight lies lower on screen. */
const SIGHT_DROP = 32;
/** Tiles from a fall within which its painted foam shows alone, and where the drawing is whole. */
const FALL_NEAR = 0.6,
  FALL_FAR = 1.1;

/** Tiles the sea takes to come down from the ground's height at the map's outline to its own. */
const EDGE_FALLS = 1;

/** One pass: the water itself, or its light over the night. */
interface Pass {
  mesh: Mesh<MeshGeometry, Shader>;
  parts: {
    part: WaterPart;
    uniforms: Record<string, unknown>;
    pictures: Record<string, TextureSource>;
  }[];
  common: UniformGroup;
}

export class WaterMesh {
  /** under the night overlay, between the painted ground and what lies on it */
  readonly root = new Container({ eventMode: 'none' });
  /** over the night overlay; empty while no part has light */
  readonly light = new Container({ eventMode: 'none' });
  /** the sea past the two lower edges, which lies before the map: over all that stands on it */
  readonly front = new Container({ eventMode: 'none' });
  /** the field with the rim of sea round the map (edge.ts) */
  field: WaterField | null = null;
  private frontMesh: Mesh<MeshGeometry, Shader> | null = null;
  private passes: Pass[] = [];
  private geometry: MeshGeometry | null = null;
  private pictures = new Map<string, TextureSource>();
  /** the names of each part's pictures */
  private readonly samplers = new Map<WaterPart, readonly string[]>();
  private near: BufferImageSource | null = null;
  private lie: BufferImageSource | null = null;
  private way: BufferImageSource | null = null;
  /** how much of the sea past the map's outline shows: the far view takes it away */
  rimShown = 1;
  private failed = false;
  private checked = false;
  /** the field is to be worked out again, the mesh laid again */
  private stale = true;
  private bare = true;
  private readonly fieldHost: FieldHost;

  constructor(private readonly host: WaterMeshHost) {
    this.root.visible = this.light.visible = this.front.visible = false;
    // in tiles of the map with its rim
    const { w, h } = host.map,
      E = EDGE_SEA,
      wide = w + 2 * E;
    this.fieldHost = {
      over: (x, y) => this.over(x - E, y - E),
      screened: (x, y) => this.screened(x - E, y - E),
      lag: (i) => {
        const x = Math.max(0, Math.min(w - 1, (i % wide) - E)),
          y = Math.max(0, Math.min(h - 1, Math.floor(i / wide) - E));
        return host.lag(y * w + x);
      },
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
        rim: EDGE_SEA,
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
    this.root.visible = this.light.visible = this.front.visible = false;
    this.host.lost();
  }
  private drop() {
    this.frontMesh?.destroy();
    this.frontMesh = null;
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
    // (the tile beside it lies on the line's bed as well)
    for (const i of tiles)
      for (let y = Math.floor(i / w) - reach; y <= Math.floor(i / w) + 1; y++)
        for (let x = (i % w) - reach; x <= (i % w) + 1; x++)
          if (x >= 0 && y >= 0 && x < w && y < h) again.add(y * w + x);
    for (const i of tiles) this.bare ||= this.beside(i % w, Math.floor(i / w), REACH);
    for (const i of again)
      if (this.beside(i % w, Math.floor(i / w), REACH)) {
        sightOf(this.field, this.fieldHost, (i % w) + EDGE_SEA, Math.floor(i / w) + EDGE_SEA);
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
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    if (!this.beside(x, y, 0)) return this.dry(x, y);
    if (channelsOf(map, DEFAULT_RELIEF.step).falls.has(y * w + x)) return true;
    const own = elevation(x, y);
    for (let v = y; v <= Math.min(h - 1, y + 2); v++)
      for (let u = x; u <= Math.min(w - 1, x + 2); u++)
        if (Math.abs(u - x - v + y) <= 1 && elevation(u, v) < own - LEVEL) return true;
    return false;
  }
  /** Whether the waves are kept off a part of the land tile (x, y) that they would reach. */
  private dry(x: number, y: number) {
    if (!this.beside(x, y, REACH) || this.coast(x, y)) return false;
    for (const dy of [-0.45, 0, 0.45])
      for (const dx of [-0.45, 0, 0.45])
        if (keptOff(this.host, x + dx, y + dy, x, y) > 0) return true;
    return false;
  }
  private over(x: number, y: number) {
    const { map, elevation } = this.host,
      [tx, ty] = [Math.round(x), Math.round(y)],
      own = -elevation(tx, ty);
    let top = -SIGHT_DROP * SIGHT_STEP;
    for (let t = SIGHT_STEP; t <= SIGHT_REACH; t += SIGHT_STEP)
      top = Math.max(top, -elevation(x + t, y + t) - own - SIGHT_DROP * t);
    const cx = Math.max(0, Math.min(map.w - 1, Math.round(x))),
      cy = Math.max(0, Math.min(map.h - 1, Math.round(y)));
    for (const f of channelsOf(map, DEFAULT_RELIEF.step).falls.get(cy * map.w + cx) ?? []) {
      const away = (Math.hypot(x - f.mx, y - f.my) - FALL_NEAR) / (FALL_FAR - FALL_NEAR);
      top = Math.max(top, 8 - 12 * Math.max(0, away));
    }
    // (the field reads it as gone from half a pixel over the water on: field.ts, shader.ts)
    if (cx === tx && cy === ty && map.terrain[cy * map.w + cx] !== Terrain.Water)
      top = Math.max(top, 1.7 * keptOff(this.host, x, y, tx, ty) - 1);
    return top;
  }

  /** The field, its pictures and the passes, from the terrain as it is now. */
  private make() {
    this.stale = false;
    this.drop();
    const { map } = this.host;
    this.field = buildField(rimmed(map), this.fieldHost, (x, y) =>
      coastSide(x - EDGE_SEA, y - EDGE_SEA, map.w, map.h),
    );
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
  /**
   * The tiles the mesh lies on: the water, the ground at its level within REACH of it, the coast
   * along the map's outline at whatever height, and the sea past it, whose part before the map is a
   * mesh of its own.
   */
  private lay() {
    this.bare = false;
    const { map, elevation, revealed } = this.host,
      { w, h, terrain } = map,
      E = EDGE_SEA,
      main = new Tiles(),
      front = new Tiles(),
      inX = (x: number) => Math.max(0, Math.min(w - 1, x)),
      inY = (y: number) => Math.max(0, Math.min(h - 1, y));
    /** the height the coast and the sea past it have at a tile's corner */
    const shoreLift = (x: number, y: number) => {
      const past = Math.max(-0.5 - x, x + 0.5 - w, -0.5 - y, y + 0.5 - h, 0);
      if (past >= EDGE_FALLS) return 0;
      // water that touches the corner lies level, and the coast runs on from it without a gap
      for (const dy of [-0.5, 0.5])
        for (const dx of [-0.5, 0.5]) {
          const u = inX(Math.round(x + dx)),
            v = inY(Math.round(y + dy));
          if (terrain[v * w + u] === Terrain.Water) return elevation(u, v);
        }
      return elevation(
        Math.max(-0.4999, Math.min(w - 0.5001, x)),
        Math.max(-0.4999, Math.min(h - 0.5001, y)),
      );
    };
    for (let y = -E; y < h + E; y++)
      for (let x = -E; x < w + E; x++) {
        if (!revealed(inX(x), inY(y))) continue;
        if (x < 0 || y < 0 || x >= w || y >= h) {
          (x >= 0 && y >= 0 ? front : main).add(x, y, shoreLift);
          continue;
        }
        const z = elevation(x, y),
          near = this.beside(x, y, REACH);
        const water = terrain[y * w + x] === Terrain.Water;
        // the coast first: a beach on the outline has to meet the sea past it corner for corner
        if (!water && this.coast(x, y)) main.add(x, y, shoreLift);
        else if (near && water) main.add(x, y, () => z);
        else if (near && this.beach(x, y, z)) main.add(x, y, shoreLift);
      }
    const old = this.geometry;
    this.geometry = main.geometry();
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
    this.root.visible = main.count > 0;
    const before = this.frontMesh?.geometry;
    if (this.frontMesh) this.frontMesh.geometry = front.geometry();
    else {
      this.frontMesh = new Mesh({
        geometry: front.geometry(),
        shader: this.passes[0].mesh.shader!,
      });
      this.front.addChild(this.frontMesh);
    }
    before?.destroy();
    this.front.visible = front.count > 0;
  }
  /** Whether the coast along the map's outline comes in over tile (x, y), or near it. */
  private coast(x: number, y: number) {
    const { w, h } = this.host.map;
    if (Math.min(x, y, w - 1 - x, h - 1 - y) > COAST_TILES) return false;
    for (const dy of [-0.5, 0, 0.5])
      for (const dx of [-0.5, 0, 0.5]) if (coastSide(x + dx, y + dy, w, h) > -0.5) return true;
    return false;
  }
  private beach(x: number, y: number, z: number) {
    const { map, elevation, line } = this.host,
      { w, h, terrain } = map,
      // the bed of a line that climbs away from the shore falls off beside it
      low = line?.(x, y)
        ? Math.max(
            z,
            ...[-0.49, 0.49].flatMap((a) => [
              elevation(x + a, y - a),
              elevation(x, y + a),
              elevation(x + a, y),
              elevation(x + a, y + a),
            ]),
          )
        : z;
    for (let v = Math.max(0, y - REACH); v <= Math.min(h - 1, y + REACH); v++)
      for (let u = Math.max(0, x - REACH); u <= Math.min(w - 1, x + REACH); u++)
        if (terrain[v * w + u] === Terrain.Water && Math.abs(elevation(u, v) - low) < BANK)
          return true;
    return false;
  }

  private addPasses(geometry: MeshGeometry) {
    const lit = WATER_PARTS.some((p) => p.light);
    for (const light of lit ? [false, true] : [false]) {
      const samplers = (p: WaterPart) => this.samplers.get(p) ?? [],
        common = new UniformGroup(COMMON()),
        used = WATER_PARTS.filter((p) => !light || p.light || p.mutes),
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
          const pictures = Object.fromEntries(
            samplers(part).map((name) => [name, this.pictures.get(name)!]),
          );
          if (!Object.keys(own).length) return { part, uniforms: {}, pictures };
          const group = new UniformGroup(own);
          resources[`${part.name}Part`] = group;
          return { part, uniforms: group.uniforms as Record<string, unknown>, pictures };
        });
      const { map } = this.host;
      (common.uniforms.uMap as Float32Array).set([map.w, map.h]);
      (common.uniforms.uOrigin as Float32Array).set([originOf(map).originX, originOf(map).originY]);
      const site = { map, field: withoutRim(this.field!), elevation: this.host.elevation };
      for (const { part, uniforms, pictures } of parts) part.site?.(site, uniforms, pictures);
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
      u.uRimShown = this.rimShown;
      for (const { part, uniforms, pictures } of parts) part.update?.(frame, uniforms, pictures);
    }
  }
}

/** Where the map's corner lies in the world, small enough for a shader's numbers. */
const originOf = ({ originX, originY }: LandscapeMap) => ({
  originX: ((originX % 4096) + 4096) % 4096,
  originY: ((originY % 4096) + 4096) % 4096,
});
/** The tiles of a mesh as they are gathered: two triangles each. */
class Tiles {
  private readonly positions: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  get count() {
    return this.indices.length;
  }
  add(x: number, y: number, lift: (x: number, y: number) => number) {
    const k = this.positions.length / 2;
    for (const [a, b] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ]) {
      this.positions.push((x + a - y - b) * 32, (x + a + y + b) * 16 + lift(x + a, y + b));
      this.uvs.push(x + a, y + b);
    }
    this.indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  geometry() {
    return new MeshGeometry({
      positions: Float32Array.from(this.positions),
      uvs: Float32Array.from(this.uvs),
      indices: Uint32Array.from(this.indices),
    });
  }
}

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
