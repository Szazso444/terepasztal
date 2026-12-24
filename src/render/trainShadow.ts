/**
 * The shadow a train lays on its track: dark under the cars and thrown along the light, as the
 * buildings' shadows are (groundFit.ts), so that a train stands on its ballast instead of floating
 * over it. A body's shadow is its plan swept along the light, worked out for every pixel (`coverAt`
 * is the same sum as the shader's). All trains share one mesh, a quad per body, drawn over the
 * rails and under everything that stands (`WorldRenderer.trainShade`).
 *
 * Two shadows that meet, as those of coupled cars do in a curve, never darken the ground twice: a
 * body adds only what the ones before it in its train have left light.
 */
import { Buffer, BufferUsage, Geometry, Mesh, Shader } from 'pixi.js';
import { tileToWorld } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import { HEIGHT_PER_TILE, LIGHT, SHADOW_RGB } from './groundFit';
import type { Ground } from './slope';

/** A body that throws a shadow: its middle, heading and size in tiles, and how much of one (0..1). */
export interface ShadowBody {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  height: number;
  strength: number;
}

/** How dark it is under a car by day, and what the deepest night leaves of that. */
export const SHADE_ALPHA = 0.5;
export const SHADE_AT_NIGHT = 0.4;
/** The far end of the shadow against the ground under the car. */
export const THROWN = 0.82;
/** The soft edge, tiles to either side of the line: where the car stands, and at the far end. */
const NEAR_EDGE = 0.05,
  FAR_EDGE = 0.09;
/** The dark reaches this far out from under a car all round, tiles: no light gets to its foot. */
const FOOT = 0.03;
/** A coupled body's shadow runs this far into the gap before it, tiles: the buffers and links. */
const LINK = 0.05;
/** On a bridge nothing is thrown past the deck: half its width, tiles. */
export const DECK_HALF = 0.42;
/** How many bodies before it in the train a body's shadow is weighed against. */
const BEFORE = 2;

/** The shadow of one body: its plan about (x, y) turned to (cos, sin), swept by (along, across). */
export interface Shade {
  x: number;
  y: number;
  cos: number;
  sin: number;
  /** half the plan's length and width */
  long: number;
  wide: number;
  /** the sweep in the body's own frame: along its heading and to the right of it */
  along: number;
  across: number;
  strength: number;
}

/** The shadow each body throws. `onDeck` says where it must stay on a bridge. */
export function shadesOf(
  bodies: readonly ShadowBody[],
  onDeck: (x: number, y: number) => boolean = () => false,
): Shade[] {
  return bodies.map((b) => {
    const cos = Math.cos(b.angle),
      sin = Math.sin(b.angle),
      wide = b.width / 2,
      reach = (b.height * UP_TILE_PX) / HEIGHT_PER_TILE;
    let along = reach * (cos * LIGHT.x + sin * LIGHT.y),
      across = reach * (cos * LIGHT.y - sin * LIGHT.x);
    // one end over the deck is enough: beside it the shadow would fall down the bridge's wall
    if ([0, 0.5, -0.5].some((k) => onDeck(b.x + k * b.length * cos, b.y + k * b.length * sin))) {
      const room = Math.max(0, DECK_HALF - wide - FAR_EDGE - FOOT),
        k = Math.min(1, room / Math.max(1e-6, Math.abs(across)));
      along *= k;
      across *= k;
    }
    return {
      x: b.x,
      y: b.y,
      cos,
      sin,
      long: b.length / 2 + LINK,
      wide,
      along,
      across,
      strength: b.strength,
    };
  });
}

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** How dark (0..1) one body's shadow is at tile (x, y). */
export function coverAt(s: Shade, x: number, y: number): number {
  const a = (x - s.x) * s.cos + (y - s.y) * s.sin,
    c = (y - s.y) * s.cos - (x - s.x) * s.sin,
    reach = Math.max(1e-4, Math.hypot(s.along, s.across)),
    // the swept plan is a hexagon about the middle of the sweep: how far outside its three pairs
    // of sides this lies
    ma = a - s.along / 2,
    mc = c - s.across / 2,
    out = Math.max(
      Math.abs(ma) - s.long - Math.abs(s.along) / 2,
      Math.abs(mc) - s.wide - Math.abs(s.across) / 2,
      (Math.abs(ma * s.across - mc * s.along) -
        s.long * Math.abs(s.across) -
        s.wide * Math.abs(s.along)) /
        reach,
    ),
    // how far along the light it was thrown from the body
    far = Math.min(1, Math.max(0, Math.abs(a) - s.long, Math.abs(c) - s.wide) / reach),
    edge = NEAR_EDGE + (FAR_EDGE - NEAR_EDGE) * far;
  return s.strength * (1 + (THROWN - 1) * far) * smooth((edge + FOOT - out) / (2 * edge));
}

/** What a body lays on ground its train already darkens by `had`, at opacity `alpha`, to reach `most`. */
export function layOver(had: number, own: number, alpha: number): number {
  return 1 - (1 - alpha * Math.max(had, own)) / (1 - alpha * had);
}

/** The corners of a body's quad, in tiles: all that its shadow can reach, edges and all. */
export function reachOf(s: Shade): [x: number, y: number][] {
  const m = FAR_EDGE + FOOT + 0.01,
    a0 = -s.long + Math.min(0, s.along) - m,
    a1 = s.long + Math.max(0, s.along) + m,
    c0 = -s.wide + Math.min(0, s.across) - m,
    c1 = s.wide + Math.max(0, s.across) + m;
  return [
    [a0, c0],
    [a1, c0],
    [a1, c1],
    [a0, c1],
  ].map(([a, c]) => [s.x + a * s.cos - c * s.sin, s.y + a * s.sin + c * s.cos]);
}

/** Numbers of a vertex: its place on the screen and in tiles, then two vec4 a body and strengths. */
const STRENGTHS = 4 + 8 * (BEFORE + 1);
export const STRIDE = STRENGTHS + 4;
const f = (n: number) => n.toFixed(5);
const VERTEX = `#version 300 es
in vec4 aPlace;
in vec4 aStand0, aSweep0, aStand1, aSweep1, aStand2, aSweep2, aStrength;
out vec2 vTile;
flat out vec4 vStand0, vSweep0, vStand1, vSweep1, vStand2, vSweep2, vStrength;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
void main() {
  vec3 at = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPlace.xy, 1.0);
  gl_Position = vec4(at.xy, 0.0, 1.0);
  vTile = aPlace.zw;
  vStand0 = aStand0; vSweep0 = aSweep0;
  vStand1 = aStand1; vSweep1 = aSweep1;
  vStand2 = aStand2; vSweep2 = aSweep2;
  vStrength = aStrength;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vTile;
flat in vec4 vStand0, vSweep0, vStand1, vSweep1, vStand2, vSweep2, vStrength;
out vec4 finalColor;
uniform vec4 uColor;
uniform vec4 uWorldColorAlpha;
// stand: how far the body lies from this quad's own (xy), heading (zw); sweep: half size, light
float cover(vec4 stand, vec4 sweep, float strength) {
  vec2 d = vTile - stand.xy, v = sweep.zw;
  vec2 p = vec2(dot(d, stand.zw), d.y * stand.z - d.x * stand.w), m = p - v * 0.5;
  float reach = max(0.0001, length(v));
  vec2 side = abs(m) - sweep.xy - abs(v) * 0.5;
  float slant = (abs(m.x * v.y - m.y * v.x) - dot(sweep.xy, abs(v.yx))) / reach;
  float outside = max(max(side.x, side.y), slant);
  vec2 from = abs(p) - sweep.xy;
  float far = min(1.0, max(0.0, max(from.x, from.y)) / reach);
  float edge = mix(${f(NEAR_EDGE)}, ${f(FAR_EDGE)}, far);
  return strength * mix(1.0, ${f(THROWN)}, far)
    * smoothstep(0.0, 1.0, (edge + ${f(FOOT)} - outside) / (2.0 * edge));
}
void main() {
  float alpha = uColor.a * uWorldColorAlpha.a;
  float own = cover(vStand0, vSweep0, vStrength.x);
  float had = max(cover(vStand1, vSweep1, vStrength.y), cover(vStand2, vSweep2, vStrength.z));
  float lay = 1.0 - (1.0 - alpha * max(had, own)) / (1.0 - alpha * had);
  finalColor = vec4(vec3(${SHADOW_RGB.map((c) => f(c / 255)).join(', ')}) * lay, lay);
}`;

const ATTRIBUTES = [
  'aPlace',
  'aStand0',
  'aSweep0',
  'aStand1',
  'aSweep1',
  'aStand2',
  'aSweep2',
  'aStrength',
];

/** Room for `n` bodies: a quad each. */
function quads(n: number): { geometry: Geometry; data: Float32Array; buffer: Buffer } {
  const data = new Float32Array(n * 4 * STRIDE),
    buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST }),
    index = new Uint32Array(n * 6);
  for (let i = 0; i < n; i++)
    index.set(
      [0, 1, 2, 0, 2, 3].map((v) => v + i * 4),
      i * 6,
    );
  const geometry = new Geometry({
    attributes: Object.fromEntries(
      ATTRIBUTES.map((name, i) => [
        name,
        { buffer, format: 'float32x4' as const, stride: STRIDE * 4, offset: i * 16 },
      ]),
    ),
    indexBuffer: index,
  });
  return { geometry, data, buffer };
}

/** The opacity of the shadows by day and by night (`night` 0..1). */
export const shadeAlpha = (night: number) => SHADE_ALPHA * (1 - (1 - SHADE_AT_NIGHT) * night);

/** The quads of every train's shadow, written anew each frame into one buffer. */
export class ShadowQuads {
  /** Bodies drawn by the last `end`. */
  count = 0;
  private room = 16;
  private at = quads(this.room);
  private thrown: { shade: Shade; before: Shade[]; ground: Ground }[] = [];

  constructor(private readonly onDeck: (x: number, y: number) => boolean = () => false) {}

  get geometry(): Geometry {
    return this.at.geometry;
  }

  begin() {
    this.thrown.length = 0;
  }

  /** One train, with the rail under each body: its shadow lies along it, up a ramp and down. */
  add(bodies: readonly ShadowBody[], grounds: readonly Ground[]) {
    const shades = shadesOf(bodies, this.onDeck);
    shades.forEach((shade, i) => {
      if (shade.strength > 0.01)
        this.thrown.push({
          shade,
          before: shades.slice(Math.max(0, i - BEFORE), i),
          ground: grounds[i],
        });
    });
  }

  /** Writes the frame. When there was no room, `geometry` is a new one and the old is returned. */
  end(): Geometry | null {
    const n = this.thrown.length,
      had = this.count;
    this.count = n;
    if (!n && !had) return null;
    let old: Geometry | null = null,
      stale = had * 4 * STRIDE;
    if (n > this.room) {
      old = this.at.geometry;
      this.room = n * 2;
      this.at = quads(this.room);
      stale = 0;
    }
    const { data, buffer } = this.at;
    let k = 0;
    for (const { shade, before, ground } of this.thrown)
      for (const [x, y] of reachOf(shade)) {
        const w = tileToWorld(x, y);
        data[k] = w.x;
        data[k + 1] = w.y + ground.dz + ground.sgx * (x - shade.x) + ground.sgy * (y - shade.y);
        // tiles are counted from the body itself: far out on the map they keep their fractions
        data[k + 2] = x - shade.x;
        data[k + 3] = y - shade.y;
        for (let b = 0; b <= BEFORE; b++) {
          const s = b ? before[before.length - b] : shade,
            o = k + 4 + b * 8;
          data[o] = s ? s.x - shade.x : 0;
          data[o + 1] = s ? s.y - shade.y : 0;
          data[o + 2] = s?.cos ?? 1;
          data[o + 3] = s?.sin ?? 0;
          data[o + 4] = s?.long ?? 0;
          data[o + 5] = s?.wide ?? 0;
          data[o + 6] = s?.along ?? 0;
          data[o + 7] = s?.across ?? 0;
          data[k + STRENGTHS + b] = s?.strength ?? 0;
        }
        k += STRIDE;
      }
    // what the last frame drew beyond that folds up into nothing
    data.fill(0, k, Math.max(k, stale));
    buffer.update();
    return old;
  }
}

/** Every train's shadow as one mesh. */
export class TrainShadows {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly quads: ShadowQuads;

  constructor(onDeck?: (x: number, y: number) => boolean) {
    this.quads = new ShadowQuads(onDeck);
    this.mesh = new Mesh({
      geometry: this.quads.geometry,
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'train-shadow' },
        resources: {},
      }),
    });
    this.mesh.eventMode = 'none';
    this.mesh.label = 'train-shadows';
    this.mesh.visible = false;
    this.setNight(0);
  }

  setNight(night: number) {
    this.mesh.alpha = shadeAlpha(night);
  }

  begin() {
    this.quads.begin();
  }

  /** One train, with the rail under each body. */
  add(bodies: readonly ShadowBody[], grounds: readonly Ground[]) {
    this.quads.add(bodies, grounds);
  }

  end() {
    const old = this.quads.end();
    if (old) {
      this.mesh.geometry = this.quads.geometry;
      old.destroy(true);
    }
    this.mesh.visible = this.quads.count > 0;
  }

  destroy() {
    const { shader } = this.mesh;
    this.mesh.destroy();
    this.quads.geometry.destroy(true);
    shader?.destroy();
  }
}
