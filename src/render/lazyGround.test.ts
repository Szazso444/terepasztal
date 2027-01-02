// The tile ground under the painted landscape has sprites only where they are drawn. A twin world
// holds a sprite for every built tile, hidden where the paint covers it, as the renderer did: after
// any run of changes to the landscape and the world the two must draw the same ground.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rectangle, Sprite, Texture, TextureSource, type Container } from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { tileToWorld } from '../engine/iso';
import { Rng } from '../engine/rng';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { WorldRenderer } from './worldRenderer';

const SOURCE = new TextureSource({ width: 1024, height: 1024 });
/** An atlas with a frame of its own for every name, so a sprite tells which it shows. */
const FRAMES = new Map<string, FrameInfo>();
const NAMES = new Map<Texture, string>();
const ATLAS = {
  has: () => true,
  get: (name: string) => {
    let f = FRAMES.get(name);
    if (!f) {
      const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) });
      f = { image: undefined as never, texture, anchorX: 0.5, anchorY: 0.5, w: 64, h: 32 };
      FRAMES.set(name, f);
      NAMES.set(texture, name);
    }
    return f;
  },
} as unknown as AtlasRegistry;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Inside = any;

/** A paint worker that answers one message a `step`, as landscape.worker.ts does. */
class Painter {
  static all: Painter[] = [];
  onerror: unknown = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  private queue: Record<string, unknown>[] = [];
  private version = -1;
  private dead = false;
  constructor() {
    Painter.all.push(this);
  }
  postMessage(m: Record<string, unknown>) {
    this.queue.push(m);
  }
  terminate() {
    this.dead = true;
  }
  step() {
    const m = this.dead ? undefined : this.queue.shift();
    if (!m) return false;
    if ('url' in m) this.onmessage!({ data: { loaded: true } });
    else if ('map' in m) this.version = m.version as number;
    else
      this.onmessage!({
        data:
          m.version === this.version
            ? {
                id: m.id,
                version: m.version,
                scale: m.scale,
                left: 0,
                top: 0,
                width: 2,
                height: 2,
                pixels: new Uint8ClampedArray(16),
                grass: new Float32Array(0),
                tint: 0xffffff,
                ms: 1,
              }
            : { stale: true, id: m.id, scale: m.scale, version: m.version },
      });
    return true;
  }
}

/** The renderer as it was: a sprite for every built tile, shown and hidden. */
const EagerRenderer = class extends (WorldRenderer as unknown as new (...a: unknown[]) => Inside) {
  showTile(i: number) {
    let s: Sprite | undefined = this.groundSprites[i];
    if (!s) {
      const f: FrameInfo = this.groundFrames[i],
        p = tileToWorld(i % this.map.w, Math.floor(i / this.map.w)),
        block: Container = this.groundBlockOf[i];
      s = new Sprite(f.texture);
      s.anchor.set(f.anchorX, f.anchorY);
      s.position.set(p.x, p.y);
      s.tint = this.groundWater.has(i) || this.city.has(i) ? 0xffffff : this.groundTint;
      block.addChild(s);
      this.groundSprites[i] = s;
    }
    s.visible = !!this.groundShown[i];
  }
} as unknown as typeof WorldRenderer;

const SIDE = 48;

function world(Renderer: typeof WorldRenderer) {
  const map = emptyMap(3, SIDE, SIDE);
  const rng = new Rng(17);
  for (let k = 0; k < SIDE * SIDE; k++)
    map.terrain[k] = rng.pick([Terrain.Grass, Terrain.Grass, Terrain.Water, Terrain.Hill]);
  const regions = new RegionState(map, 0);
  const first = Painter.all.length;
  const w = new Renderer(ATLAS, map, regions);
  // this world's own pool: a later world starts painters of its own
  const own = Painter.all.slice(first),
    painters = () => own;
  const canvas = new EventTarget();
  w.landscape.attach({
    type: 1,
    canvas,
    texture: { initSource: () => {} },
  } as unknown as Parameters<typeof w.landscape.attach>[0]);
  return { w, r: w as Inside, map, regions, painters, canvas };
}
type World = ReturnType<typeof world>;

/** `n` answers from the painters, in turn. */
function paint(w: World, n: number) {
  for (let done = true; n > 0 && done;) {
    done = false;
    for (const p of w.painters())
      if (n > 0 && p.step()) {
        n--;
        done = true;
      }
  }
}

function render(w: World, at: { x: number; y: number; zoom: number }) {
  w.w.root.position.set(at.x, at.y);
  w.w.root.scale.set(at.zoom);
  w.w.root.onRender!({ screen: new Rectangle(0, 0, 800, 600) } as never);
}

/** What of the ground the next draw takes: nothing hidden, nothing culled, in draw order. */
function drawn({ w }: World) {
  if (!w.ground.visible) return [];
  return w.ground.children
    .filter((block) => !block.culled)
    .map((block) =>
      (block.children as Sprite[])
        .filter((s) => s.visible)
        .map(
          (s) =>
            `${s.x},${s.y} ${NAMES.get(s.texture)} ${s.anchor.x},${s.anchor.y} ${s.tint.toString(16)}`,
        )
        .join(';'),
    )
    .filter(Boolean);
}

const held = ({ w }: World) => w.ground.children.reduce((n, b) => n + b.children.length, 0);

/** One random change, made alike to both worlds: each draws the same numbers. */
function change(rng: Rng, w: World, camera: { x: number; y: number; zoom: number }) {
  const x = rng.int(8, 39),
    y = rng.int(8, 39),
    op = rng.int(0, 13),
    pick = rng.int(0, 1_000_000);
  const landscape = w.w.landscape as Inside;
  if (op <= 2) paint(w, pick % 40);
  else if (op === 3 && pick % 3 === 0) paint(w, 10_000);
  else if (op === 4) w.canvas.dispatchEvent(new Event('webglcontextlost'));
  else if (op === 5) w.canvas.dispatchEvent(new Event('webglcontextrestored'));
  else if (op === 6 && pick % 12 === 0) landscape.fail('broken');
  else if (op === 7) {
    w.map.terrain[y * SIDE + x] = [Terrain.Grass, Terrain.Water, Terrain.Hill, Terrain.Sand][
      pick % 4
    ];
    w.w.retile(x, y);
  } else if (op === 8) w.w.setFlattened(x, y, pick % 2 === 0);
  else if (op === 9) {
    const city = new Set<number>();
    for (let i = 0; i < pick % 8; i++) city.add((y + (i % 5)) * SIDE + x + Math.floor(i / 5));
    w.w.setCity(city);
  } else if (op === 10) w.w.setSeasonTint([0xffffff, 0x80a040, 0xc0d0ff][pick % 3], 0xffffff, 0);
  else if (op === 11) w.w.waterLife = pick % 4 ? 1 : 0;
  else if (op === 12) {
    if (w.regions.own(pick % w.regions.unlocked.length)) w.w.rebuildFog();
  } else if (op === 13) {
    Object.assign(camera, {
      x: (pick % 3000) - 1500,
      y: -(pick % 2900),
      zoom: [0.1, 0.5, 1, 2][pick % 4],
    });
  }
}

beforeEach(() => {
  Painter.all = [];
  vi.stubGlobal('Worker', Painter);
  vi.stubGlobal('location', { href: 'http://localhost/', search: '' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ground sprites made only where they are drawn', () => {
  it(
    'draw what a sprite for every tile draws, through any run of changes',
    { timeout: 200000 },
    () => {
      let compared = 0,
        lost = 0,
        failed = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const lazy = world(WorldRenderer),
          eager = world(EagerRenderer),
          rngs = [new Rng(seed), new Rng(seed)],
          cameras = [
            { x: 400, y: -300, zoom: 1 },
            { x: 400, y: -300, zoom: 1 },
          ];
        for (let step = 0; step < 90; step++) {
          const n = rngs[0].int(0, 2);
          rngs[1].int(0, 2);
          for (let i = 0; i < n; i++) {
            change(rngs[0], lazy, cameras[0]);
            change(rngs[1], eager, cameras[1]);
          }
          const dt = step % 3 ? 0.05 : 0.3;
          for (const [w, camera] of [
            [lazy, cameras[0]],
            [eager, cameras[1]],
          ] as const) {
            w.w.animate(dt);
            render(w, camera);
          }
          const a = drawn(lazy);
          expect(a, `seed ${seed}, step ${step}`).toEqual(drawn(eager));
          compared += a.length;
          if (a.length && lazy.r.landscape.contextLost) lost++;
          if (a.length && lazy.w.landscape.failed) failed++;
        }
      }
      // the runs do draw this ground, in each of the states that show it
      expect(compared).toBeGreaterThan(350);
      expect(lost).toBeGreaterThan(10);
      expect(failed).toBeGreaterThan(10);
    },
  );

  it(
    'holds none once the landscape is painted, and brings back what a lost context shows',
    { timeout: 60000 },
    () => {
      const lazy = world(WorldRenderer),
        camera = { x: 400, y: -300, zoom: 1 };
      const frame = () => {
        lazy.w.animate(0.016);
        render(lazy, camera);
      };
      const tiles = () => lazy.r.groundFrames.filter(Boolean).length;
      frame();
      // at boot nothing is painted: every built tile is there to be drawn
      expect(held(lazy)).toBe(tiles());
      for (let i = 0; i < 50; i++) {
        paint(lazy, 1000);
        frame();
      }
      expect(lazy.w.landscape.ready).toBe(true);
      expect(held(lazy)).toBe(0);
      // edits, a season and a new region revealed leave none behind once painted
      lazy.map.terrain[20 * SIDE + 20] = Terrain.Water;
      lazy.w.retile(20, 20);
      lazy.w.setSeasonTint(0x80a040, 0xffffff, 0);
      lazy.regions.own(lazy.regions.unlocked.findIndex((u, i) => !u && lazy.regions.isRevealed(i)));
      lazy.w.rebuildFog();
      for (let i = 0; i < 50; i++) {
        paint(lazy, 1000);
        frame();
      }
      expect(held(lazy)).toBe(0);
      lazy.canvas.dispatchEvent(new Event('webglcontextlost'));
      frame();
      frame();
      // only the blocks in view are brought back
      expect(held(lazy)).toBeGreaterThan(0);
      expect(held(lazy)).toBeLessThan(tiles() / 2);
    },
  );

  it('brings a water tile back at the step of the waves it was at', { timeout: 60000 }, () => {
    const worlds = [world(WorldRenderer), world(EagerRenderer)],
      here = { x: 400, y: -300, zoom: 1 },
      there = { x: 400, y: -1000, zoom: 1 };
    const each = (act: (w: World) => void) => worlds.forEach(act);
    const frame = (dt: number, camera: typeof here) =>
      each((w) => {
        w.w.animate(dt);
        render(w, camera);
      });
    frame(0.016, here);
    for (let i = 0; i < 50; i++) {
      each((w) => paint(w, 1000));
      frame(0.016, here);
    }
    each((w) => w.canvas.dispatchEvent(new Event('webglcontextlost')));
    frame(0.016, here);
    frame(0.3, here);
    frame(0.3, here);
    const [lazy] = worlds;
    while (!lazy.r.waterFrame) frame(0.3, here);
    // water drawn anew after the last step of the waves, out of view: every water tile of a patch
    // that was water already, so that only its frame starts again
    let anew = 0;
    for (let y = 18; y < 40; y++)
      for (let x = 18; x < 40; x++) {
        if ((x + y) % 2 || lazy.map.terrain[y * SIDE + x] !== Terrain.Water) continue;
        each((w) => w.w.retile(x, y));
        anew++;
      }
    expect(anew).toBeGreaterThan(50);
    let first = 0,
      later = 0;
    for (const y of [-700, -1000, -1300]) {
      frame(0.016, { ...there, y });
      const [a, b] = worlds.map(drawn);
      expect(a, `camera ${y}`).toEqual(b);
      first += a.join().split('_f0 ').length - 1;
      later += a.join().split(`_f${lazy.r.waterFrame} `).length - 1;
    }
    // both the tiles drawn anew and the ones that kept waving are in what was compared
    expect(first).toBeGreaterThan(5);
    expect(later).toBeGreaterThan(5);
  });
});

describe('a paved tile whose sprite is made after a season', () => {
  it('is white', () => {
    const lazy = world(WorldRenderer),
      camera = { x: 400, y: -300, zoom: 1 };
    const frame = () => {
      lazy.w.animate(0.016);
      render(lazy, camera);
    };
    const k = 20 * SIDE + 20;
    lazy.map.terrain[k] = Terrain.Grass;
    frame();
    lazy.w.setCity(new Set([k]));
    lazy.w.setSeasonTint(0x80a040, 0xffffff, 0);
    for (let i = 0; i < 50; i++) {
      paint(lazy, 1000);
      frame();
    }
    expect(held(lazy)).toBe(0);
    lazy.canvas.dispatchEvent(new Event('webglcontextlost'));
    frame();
    frame();
    expect(lazy.r.groundSprites[k]?.tint).toBe(0xffffff);
  });
});
