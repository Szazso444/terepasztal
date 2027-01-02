import { afterEach, describe, expect, it, vi } from 'vitest';
import { RendererType, type TextureSource } from 'pixi.js';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { Landscape, type LandscapeGpu, type PainterPool } from './landscape';

afterEach(() => vi.restoreAllMocks());

/** A paint worker that keeps what it is sent and answers when told to. */
class StubWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  sent: Record<string, unknown>[] = [];
  answered = 0;
  postMessage(message: Record<string, unknown>) {
    this.sent.push(message);
  }
  terminate() {}
  /** Paints every job waiting, without a packed copy. */
  paint() {
    while (this.answered < this.sent.length) {
      const job = this.sent[this.answered++];
      if (typeof job.id !== 'string') continue;
      this.onmessage?.({
        data: {
          id: job.id,
          version: job.version,
          scale: job.scale,
          left: -100,
          top: 0,
          width: 16,
          height: 16,
          pixels: new Uint8ClampedArray(1024),
          grass: new Float32Array(0),
          tint: 0xffffff,
          ms: 1,
        },
      });
    }
  }
}

function setup() {
  const now = { ms: 0 };
  vi.spyOn(performance, 'now').mockImplementation(() => now.ms);
  const worker = new StubWorker();
  const painters: PainterPool = {
    size: 1,
    spawn: () => worker as unknown as Worker,
    sheet: () => 'test://sheet',
  };
  const map = emptyMap(1, 16, 16);
  const landscape = new Landscape(map, new Set(), new Map(), painters);
  const levels = new Map<TextureSource, number>();
  const gpu: LandscapeGpu = {
    type: RendererType.WEBGL,
    canvas: new EventTarget(),
    texture: { initSource() {} },
    ground: {
      level: (s) => levels.get(s) ?? -1,
      install: (into, _from, level) => void levels.set(into, level),
      putTop: (into) => void levels.set(into, 0),
      upload: (s) => void levels.set(s, 0),
    },
  };
  landscape.attach(gpu);
  worker.onmessage?.({ data: { loaded: true } });
  for (const x of [0, 8]) for (const y of [0, 8]) landscape.add(x, y, 8, 8);
  const frame = (ms = 16) => {
    now.ms += ms;
    landscape.flush();
  };
  return { landscape, worker, frame, gpu, map };
}

const HERE = { x: -200, y: -50, w: 400, h: 300 };
const AWAY = { x: 90_000, y: 90_000, w: 400, h: 300 };

describe('the landscape and its ground detail', () => {
  it('tracks a chunk with the levels in it, anew after an edit of the ground', () => {
    const { landscape, worker, frame, map } = setup(),
      track = vi.spyOn(landscape.detail, 'track');
    const reliefs = () => track.mock.calls.map((call) => call[5]);
    const paintAll = () => {
      for (let n = 0; n < 8; n++) {
        frame();
        worker.paint();
      }
    };
    paintAll();
    expect(reliefs()).toEqual([0, 0, 0, 0]);
    map.terrain[3 * 16 + 3] = Terrain.Hill;
    landscape.invalidate(3, 3, 'ground');
    track.mock.calls.length = 0;
    paintAll();
    expect(Math.max(...(reliefs() as number[]))).toBeGreaterThan(0);
  });

  it('cuts what is far off and has a picture without a copy painted again when it is near', async () => {
    const { landscape, worker, frame } = setup();
    landscape.focus(HERE, 1);
    for (let i = 0; i < 4; i++) worker.paint();
    frame();
    const whole = landscape.detail.held;
    // with no room to spare what is far off is not kept whole
    const roomy = landscape.detail as unknown as { budget: number; planned: boolean },
      budget = roomy.budget;
    roomy.budget = 1;
    landscape.focus(AWAY, 1);
    frame();
    frame();
    expect(landscape.detail.held).toBeLessThan(whole);

    roomy.budget = budget;
    landscape.focus(HERE, 1);
    let outcome = '';
    void landscape.whenViewPainted(Infinity).then((o) => (outcome = o));
    await Promise.resolve();
    expect(outcome, 'painted, but coarse').toBe('');
    const painted = landscape.paintCount;
    frame();
    for (let i = 0; i < 4; i++) worker.paint();
    frame();
    await Promise.resolve();
    expect(landscape.paintCount).toBe(painted + 4);
    expect(landscape.detail.held).toBe(whole);
    expect(outcome).toBe('painted');
    expect(landscape.ready).toBe(true);
  });

  it('asks for no copy where the browser cannot pack one, and paints again instead', () => {
    vi.stubGlobal('CompressionStream', undefined);
    const { landscape, worker, frame } = setup();
    landscape.focus(HERE, 1);
    for (let i = 0; i < 4; i++) worker.paint();
    frame();
    for (const job of worker.sent.filter((m) => typeof m.id === 'string'))
      expect(job.keep).toBe(false);
    vi.unstubAllGlobals();
  });

  it('holds both pictures of each chunk through a season’s fade, then the new one', () => {
    const { landscape, worker, frame } = setup();
    landscape.focus(HERE, 1);
    for (let i = 0; i < 4; i++) worker.paint();
    frame();
    const one = landscape.detail.held;
    landscape.setTint(0xd8c8a0, 0.5);
    frame();
    for (let i = 0; i < 4; i++) {
      worker.paint();
      frame();
    }
    expect(landscape.detail.held).toBe(2 * one);
    // the fade runs out, and the old pictures with it
    for (let f = 0; f < 4; f++) frame(1000);
    expect(landscape.detail.held).toBe(one);
  });

  it('asks for copies of base pictures only, and forgets all with the context or itself', () => {
    const { landscape, worker, frame, gpu } = setup();
    landscape.focus(HERE, 2);
    for (let i = 0; i < 9; i++) worker.paint();
    frame();
    const jobs = worker.sent.filter((m) => typeof m.id === 'string');
    expect(jobs.filter((j) => j.scale === 2).length).toBeGreaterThan(0);
    for (const job of jobs) expect(job.keep).toBe(job.scale === 1);
    expect(landscape.detail.held).toBeGreaterThan(0);
    gpu.canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(landscape.detail.held).toBe(0);
    gpu.canvas.dispatchEvent(new Event('webglcontextrestored'));
    for (let i = 0; i < 9; i++) worker.paint();
    expect(landscape.detail.held).toBeGreaterThan(0);
    landscape.root.destroy();
    expect(landscape.detail.held).toBe(0);
  });
});
