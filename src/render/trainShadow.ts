/**
 * The shadow a train lays on its track: dark under the cars and thrown along the light, as the
 * buildings' shadows are (groundFit.ts), so that a train stands on its ballast instead of floating
 * over it. All trains share one mesh: a strip per body, its ends joined to the next body's, drawn
 * over the rails and under everything that stands (`WorldRenderer.trainShade`).
 */
import { BufferImageSource, Mesh, MeshGeometry, Texture } from 'pixi.js';
import { tileToWorld } from '../engine/iso';
import { UP_TILE_PX } from '../sim/body';
import { HEIGHT_PER_TILE, LIGHT, SHADOW_RGB } from './groundFit';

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
/** The thrown part against the part under the car, and what is left in the gap between two cars. */
const THROWN = 0.82,
  GAP = 0.6;
/** The soft edge, tiles: along the lit side, along the thrown side, at a train's two ends. */
const LIT_EDGE = 0.1,
  FAR_EDGE = 0.16,
  END_EDGE = 0.14;
/** Two body ends nearer than this (tiles) are coupled. */
const COUPLED = 0.45;
/** On a bridge nothing is thrown past the deck: half its width, tiles. */
export const DECK_HALF = 0.42;

export const ROWS = 5;
export const COLUMNS = 4;
const POINTS = ROWS * COLUMNS;

/** One point of a strip: where it is (tiles) and how dark (0..1). */
export type ShadePoint = [x: number, y: number, dark: number];

/** The ends of a body, rear and front along its own heading. */
function endsOf(b: ShadowBody) {
  const c = (Math.cos(b.angle) * b.length) / 2,
    s = (Math.sin(b.angle) * b.length) / 2;
  return [
    { x: b.x - c, y: b.y - s },
    { x: b.x + c, y: b.y + s },
  ];
}

/**
 * The strip of each body of one train, `ROWS` points across (from the lit side to the thrown edge)
 * by `COLUMNS` along. The bodies come in the order of the train; where two are coupled, the strips
 * of both end in the middle of the gap. `onDeck` says where the shadow must stay on a bridge.
 */
export function shadowStrips(
  bodies: readonly ShadowBody[],
  onDeck: (x: number, y: number) => boolean = () => false,
): ShadePoint[][] {
  const ends = bodies.map(endsOf),
    joined = bodies.map(() => [false, false]);
  for (let i = 0; i + 1 < bodies.length; i++) {
    let best = COUPLED,
      at: [number, number] | null = null;
    for (const a of [0, 1])
      for (const b of [0, 1]) {
        const d = Math.hypot(ends[i][a].x - ends[i + 1][b].x, ends[i][a].y - ends[i + 1][b].y);
        if (d >= best || joined[i][a]) continue;
        best = d;
        at = [a, b];
      }
    if (!at) continue;
    const p = ends[i][at[0]],
      q = ends[i + 1][at[1]],
      mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    ends[i][at[0]] = mid;
    ends[i + 1][at[1]] = mid;
    joined[i][at[0]] = joined[i + 1][at[1]] = true;
  }
  return bodies.map((b, i) => {
    const c = Math.cos(b.angle),
      s = Math.sin(b.angle),
      // across the track, away from the light
      away = -s * LIGHT.x + c * LIGHT.y >= 0 ? 1 : -1,
      nx = -s * away,
      ny = c * away,
      half = b.width / 2,
      deck = onDeck(b.x, b.y),
      reach = (b.height * UP_TILE_PX) / HEIGHT_PER_TILE,
      thrown = reach * (nx * LIGHT.x + ny * LIGHT.y),
      across = deck ? Math.min(thrown, Math.max(0, DECK_HALF - half - FAR_EDGE / 2)) : thrown,
      // what it runs on along the track goes with how far it is thrown across it
      slip = thrown > 1e-6 ? (across / thrown) * reach * (c * LIGHT.x + s * LIGHT.y) : 0,
      soft = Math.min(FAR_EDGE, across + half),
      rows: [off: number, slip: number, dark: number][] = [
        [-half - LIT_EDGE, 0, 0],
        [-half, 0, 1],
        [half, 0, 1],
        [Math.max(half, half + across - soft / 2), slip, THROWN],
        [half + across + soft / 2, slip, 0],
      ],
      [rear, front] = ends[i],
      columns = [
        { ...rear, push: joined[i][0] ? 0 : -END_EDGE, dark: joined[i][0] ? GAP : 0 },
        { ...rear, push: END_EDGE, dark: 1 },
        { ...front, push: -END_EDGE, dark: 1 },
        { ...front, push: joined[i][1] ? 0 : END_EDGE, dark: joined[i][1] ? GAP : 0 },
      ],
      out: ShadePoint[] = [];
    for (const k of columns)
      for (const [off, along, dark] of rows)
        out.push([
          k.x + c * (k.push + along) + nx * off,
          k.y + s * (k.push + along) + ny * off,
          k.dark * dark * b.strength,
        ]);
    return out;
  });
}

/** The two triangles of each cell of strip number `n`. */
function cells(n: number): number[] {
  const out: number[] = [],
    base = n * POINTS;
  for (let c = 0; c + 1 < COLUMNS; c++)
    for (let r = 0; r + 1 < ROWS; r++) {
      const a = base + c * ROWS + r,
        b = a + ROWS;
      out.push(a, b, b + 1, a, b + 1, a + 1);
    }
  return out;
}

/** Darkness as a picture: clear at the left, the full shadow at the right. */
function ramp(): Texture {
  const N = 64,
    data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1),
      a = k * k * (3 - 2 * k);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(SHADOW_RGB[c] * a);
    data[i * 4 + 3] = Math.round(255 * a);
  }
  return new Texture({
    source: new BufferImageSource({
      resource: data,
      width: N,
      height: 1,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
      addressMode: 'clamp-to-edge',
    }),
  });
}

/** Every train's shadow as one mesh; `lift` is the rail's screen offset at a place (negative is up). */
export class TrainShadows {
  readonly mesh: Mesh<MeshGeometry>;
  private room = 0;
  private drawn = 0;
  private strips: { points: ShadePoint[]; dz: number }[] = [];

  constructor(private readonly onDeck: (x: number, y: number) => boolean = () => false) {
    this.mesh = new Mesh({
      geometry: new MeshGeometry({
        positions: new Float32Array(0),
        uvs: new Float32Array(0),
        indices: new Uint32Array(0),
      }),
      texture: ramp(),
    });
    this.mesh.eventMode = 'none';
    this.mesh.label = 'train-shadows';
    this.setNight(0);
  }

  setNight(night: number) {
    this.mesh.alpha = SHADE_ALPHA * (1 - (1 - SHADE_AT_NIGHT) * night);
  }

  begin() {
    this.strips.length = 0;
  }

  /** One train; `dz` holds the rail's screen offset under each body. */
  add(bodies: readonly ShadowBody[], dz: readonly number[]) {
    shadowStrips(bodies, this.onDeck).forEach((points, i) => {
      if (bodies[i].strength > 0.01) this.strips.push({ points, dz: dz[i] });
    });
  }

  end() {
    const n = this.strips.length;
    this.mesh.visible = n > 0;
    if (!n && !this.drawn) return;
    if (n > this.room) {
      this.room = Math.max(16, n * 2);
      const old = this.mesh.geometry;
      this.mesh.geometry = new MeshGeometry({
        positions: new Float32Array(this.room * POINTS * 2),
        uvs: new Float32Array(this.room * POINTS * 2).fill(0.5),
        indices: new Uint32Array(Array.from({ length: this.room }, (_, i) => cells(i)).flat()),
      });
      old.destroy();
      this.drawn = 0;
    }
    const { positions, uvs } = this.mesh.geometry;
    let k = 0;
    for (const { points, dz } of this.strips)
      for (const [x, y, dark] of points) {
        const w = tileToWorld(x, y);
        positions[k] = w.x;
        positions[k + 1] = w.y + dz;
        uvs[k] = dark;
        k += 2;
      }
    // what the last frame drew beyond that folds up into nothing
    positions.fill(0, k, Math.max(k, this.drawn * POINTS * 2));
    this.drawn = n;
    this.mesh.geometry.positions = positions;
    this.mesh.geometry.uvs = uvs;
  }

  destroy() {
    this.mesh.texture.destroy(true);
    this.mesh.geometry.destroy();
    this.mesh.destroy();
  }
}
