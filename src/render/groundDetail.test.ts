import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture, type TextureSource } from 'pixi.js';
import { forAll, SEEDS, shrinkArray } from '../testing/property';
import type { Rng } from '../engine/rng';
import { canCopy, packPixels, unpackPixels, type Unpacker } from './groundCopy';
import { Camera } from '../engine/camera';
import { ending, FRAME_MS, GroundDetail, type GroundCard } from './groundDetail';
import {
  AHEAD,
  BUDGET,
  levelBytes,
  levelSpan,
  neededLevel,
  overlaps,
  SPARE,
  STEEP,
} from './groundLevels';
import { tileLevels } from '../world/elevation';
import { generateMap } from '../world/mapgen';

afterEach(() => vi.restoreAllMocks());

/** The places of the painted pictures of a map `size` tiles square. */
function pictures(size: number) {
  const out: { left: number; top: number; width: number; height: number }[] = [];
  for (let y = 0; y < size; y += 8)
    for (let x = 0; x < size; x += 8)
      out.push({
        left: (x - y - 8) * 32 - 4,
        top: (x + y - 1) * 16 - 205,
        width: 520,
        height: 468,
      });
  return out;
}

/** A texture source stand-in of a chunk's size, holding what picture it is of. */
type Fake = { pixelWidth: number; pixelHeight: number; of: number; destroy(): void };
const source = (of: number): Fake => ({ pixelWidth: 520, pixelHeight: 468, of, destroy() {} });
type FakeTexture = { source: Fake; destroyed: boolean };

/**
 * A card that notes what level of which picture is behind each source, and the time its uploads
 * take on the clock.
 */
function fakeCard() {
  const on = new Map<Fake, { level: number; of: number }>();
  let uploads = 0;
  const made = { tops: 0, wholes: 0 },
    time = { now: 0, anUpload: 0 };
  const card: GroundCard = {
    level: (s) => on.get(s as unknown as Fake)?.level ?? -1,
    putTop: (into, top) => {
      const held = on.get(into as unknown as Fake)!,
        above = on.get(top as unknown as Fake)!;
      // only level 0 is new: the rest are the picture's own, and of the same one
      expect(held.level).toBe(1);
      expect(above.of).toBe(held.of);
      made.tops++;
      held.level = 0;
    },
    install: (into, from, level) => {
      if (into !== from) made.wholes++;
      const read = on.get(from as unknown as Fake)!;
      expect(read.level).toBeLessThanOrEqual(level);
      on.set(into as unknown as Fake, { level, of: read.of });
    },
    upload: (s) => {
      time.now += time.anUpload;
      uploads++;
      const fake = s as unknown as Fake;
      on.set(fake, { level: 0, of: fake.of });
    },
  };
  return { card, on, made, time, uploads: () => uploads };
}

/** An unpacker answering when the test says; a copy is its picture's number. */
function slowUnpacker() {
  const waiting: (() => void)[] = [];
  const unpacker: Unpacker = {
    unpack: (copy) =>
      new Promise((resolve) => {
        waiting.push(() =>
          resolve(new Int32Array([(copy as unknown as { of: number }).of]).buffer),
        );
      }),
    destroy() {},
  };
  return {
    unpacker,
    async answer(count = waiting.length) {
      for (const one of waiting.splice(0, count)) one();
      await Promise.resolve();
    },
  };
}

function world(size: number, copies = true, relief: readonly number[] = []) {
  const card = fakeCard(),
    slow = slowUnpacker(),
    detail = new GroundDetail(
      (pixels) => source(new Int32Array(pixels.buffer)[0]) as unknown as TextureSource,
      slow.unpacker,
      BUDGET,
      () => card.time.now,
    );
  detail.attach({ type: 1, texture: { initSource() {} }, ground: card.card });
  const places = pictures(size);
  let painted = 0;
  const textures: FakeTexture[] = [];
  /** Paints (or paints again) chunk `i`: a new texture over the old one, which `fades` keeps. */
  const paint = (i: number, fades = false) => {
    const fake: FakeTexture = { source: source(++painted), destroyed: false };
    if (textures[i] && !fades) textures[i].destroyed = true;
    textures[i] = fake;
    card.card.upload(fake.source as unknown as TextureSource);
    const copy = copies ? ({ of: painted } as unknown as Blob) : null;
    const { left, top } = places[i];
    detail.track(`${i}`, fake as unknown as Texture, left, top, copy, relief[i]);
  };
  return { card, slow, detail, places, textures, paint };
}

/** What the live textures take on the card. */
const onCard = (w: ReturnType<typeof world>) =>
  w.textures.reduce(
    (sum, t) => (t.destroyed ? sum : sum + levelBytes(520, 468, w.card.on.get(t.source)!.level)),
    0,
  );
const viewAt = (x: number, y: number, zoom: number) => ({
  x: x - 960 / zoom,
  y: y - 540 / zoom,
  w: 1920 / zoom,
  h: 1080 / zoom,
});

async function run(w: ReturnType<typeof world>, view: ReturnType<typeof viewAt>, zoom: number) {
  let time = 1000;
  for (let frame = 0; frame < 200; frame++) {
    w.detail.step(view, zoom, (time += 100));
    await w.slow.answer();
    if (w.detail.settled(view)) return frame;
  }
  throw new Error('never settled');
}

type Step =
  | { do: 'look'; x: number; y: number; zoom: number }
  | { do: 'frames'; count: number }
  | { do: 'answer'; count: number }
  | { do: 'paint'; chunk: number };

const ZOOMS = [0.1, 0.19, 0.37, 0.5, 0.62, 0.75, 1, 2, 4];
function step(rng: Rng): Step {
  const pick = Math.floor(rng.next() * 4);
  if (pick === 0)
    return {
      do: 'look',
      x: (rng.next() - 0.5) * 8000,
      y: rng.next() * 5000,
      zoom: ZOOMS[Math.floor(rng.next() * ZOOMS.length)],
    };
  if (pick === 1) return { do: 'frames', count: 1 + Math.floor(rng.next() * 8) };
  if (pick === 2) return { do: 'answer', count: 1 + Math.floor(rng.next() * 12) };
  return { do: 'paint', chunk: Math.floor(rng.next() * 144) };
}

describe('ground detail', () => {
  it('holds no more than the budget, or than the view takes, and never an old picture', async () => {
    const script = (rng: Rng) => Array.from({ length: 30 }, () => step(rng));
    const cases: Step[][] = [];
    forAll(script, (steps) => void cases.push(steps), {
      seeds: SEEDS.slice(0, 4),
      shrink: (s) => shrinkArray(s),
    });
    for (const steps of cases) {
      const w = world(352);
      let view = viewAt(0, 5600, 1),
        zoom = 1,
        time = 0;
      w.detail.step(view, zoom, time);
      for (let i = 0; i < w.places.length; i++) {
        w.paint(i);
        expect(w.detail.held).toBeLessThanOrEqual(BUDGET + AHEAD);
      }
      for (const s of steps) {
        if (s.do === 'look') view = viewAt(s.x, s.y, (zoom = s.zoom));
        else if (s.do === 'answer') await w.slow.answer(s.count);
        else if (s.do === 'paint') w.paint(s.chunk);
        for (let f = 0; f < (s.do === 'frames' ? s.count : 1); f++) {
          w.detail.step(view, zoom, (time += 400));
          expect(w.detail.held).toBeLessThanOrEqual(BUDGET + AHEAD);
        }
        expect(w.detail.held).toBe(onCard(w));
        for (const t of w.textures)
          if (!t.destroyed) expect(w.card.on.get(t.source)!.of).toBe(t.source.of);
      }
    }
  }, 60_000);

  it('brings every picture in view to the level the zoom reads', async () => {
    const w = world(160);
    w.detail.step(viewAt(0, 2500, 0.1), 0.1, 0);
    w.places.forEach((_, i) => w.paint(i));
    for (const zoom of [0.1, 1, 0.5, 4, 0.26, 0.75]) {
      for (const [x, y] of [
        [0, 2500],
        [-3000, 2000],
        [2000, 3800],
      ]) {
        const view = viewAt(x, y, zoom);
        await run(w, view, zoom);
        w.places.forEach((p, i) => {
          const seen =
            p.left < view.x + view.w &&
            p.left + p.width > view.x &&
            p.top < view.y + view.h &&
            p.top + p.height > view.y;
          if (seen)
            expect(w.card.on.get(w.textures[i].source)!.level).toBeLessThanOrEqual(
              neededLevel(zoom, p),
            );
        });
      }
    }
  });

  it('stops a frame’s restores when its time is up, after one at the least', async () => {
    for (const cost of [1, FRAME_MS - 1, 50]) {
      const w = world(160);
      w.detail.step(viewAt(0, 2500, 0.5), 0.5, 0);
      w.places.forEach((_, i) => w.paint(i));
      w.card.time.anUpload = cost;
      let time = 0;
      for (let frame = 0; frame < 40; frame++) {
        const before = w.detail.restores;
        w.detail.step(viewAt(0, 2500, 1), 1, (time += 16));
        await w.slow.answer();
        const done = w.detail.restores - before;
        expect(done).toBeLessThanOrEqual(Math.ceil(FRAME_MS / cost));
        if (frame === 2) expect(done).toBeGreaterThan(0);
      }
    }
  });

  it('puts level 0 alone back on a picture that has level 1', async () => {
    const w = world(160);
    w.detail.step(viewAt(0, 2500, 0.5), 0.5, 0);
    w.places.forEach((_, i) => w.paint(i));
    await run(w, viewAt(0, 2500, 1), 1);
    expect(w.card.made.tops).toBe(w.detail.restores);
    expect(w.card.made.wholes).toBe(0);
  });

  it('needs no restore at zoom 0.5 or farther on a map whose level 1 fits', async () => {
    const script = (rng: Rng) =>
      Array.from({ length: 40 }, () => ({
        x: (rng.next() - 0.5) * 8000,
        y: rng.next() * 5000,
        zoom: [0.15, 0.19, 0.263, 0.362, 0.5][Math.floor(rng.next() * 5)],
      }));
    const paths: ReturnType<typeof script>[] = [];
    forAll(script, (p) => void paths.push(p), { seeds: SEEDS.slice(0, 4) });
    const w = world(160);
    w.detail.step(viewAt(0, 2500, 0.5), 0.5, 0);
    w.places.forEach((_, i) => w.paint(i));
    let time = 0;
    for (const { x, y, zoom } of paths.flat()) {
      w.detail.step(viewAt(x, y, zoom), zoom, (time += 2000));
      await w.slow.answer();
    }
    expect(w.detail.restores).toBe(0);
    for (const t of w.textures) expect(w.card.on.get(t.source)!.level).toBeLessThanOrEqual(1);
  });

  it('is never more than a level short where level 1 of the map fits, restores or none', () => {
    const w = world(160);
    w.detail.step(viewAt(0, 2500, 0.5), 0.5, 0);
    w.places.forEach((_, i) => w.paint(i));
    let time = 0;
    for (const zoom of [1, 4, 0.75, 2])
      for (let x = -4000; x <= 4000; x += 500) {
        const view = viewAt(x, 2500, zoom);
        // nothing unpacked ever arrives
        w.detail.step(view, zoom, (time += 100));
        for (const t of w.textures) expect(w.card.on.get(t.source)!.level).toBeLessThanOrEqual(1);
      }
  });

  it('leaves nothing on screen more than a level short while the camera pans a big map', async () => {
    const w = world(352),
      cam = new Camera();
    cam.setMapSize(352, 352);
    cam.viewW = 1920;
    cam.viewH = 1080;
    w.detail.step(viewAt(0, 5632, 1), 1, 0);
    w.places.forEach((_, i) => w.paint(i));
    let time = 0;
    const frame = async () => {
      await w.slow.answer();
      w.detail.step(cam.viewRect(), cam.zoom, (time += 1000 / 60), cam.targetZoom);
    };
    const short: string[] = [];
    for (const zoom of [0.263, 0.362, 0.5, 0.75, 1, 1.5, 2])
      // a keyboard's pan with two restores a frame, a hard drag with as many as are unpacked
      for (const speed of [900, 3000])
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
          [-1, -1],
        ]) {
          // the zoom as the camera would have it, the far steps included
          cam.zoomIndex = 0;
          cam.farLevel = zoom < 0.5 ? 1 : 0;
          if (zoom > 0.5) cam.zoomIndex = [0.5, 0.75, 1, 1.5, 2].indexOf(zoom);
          Object.defineProperty(cam, 'targetZoom', { configurable: true, get: () => zoom });
          cam.zoom = zoom;
          cam.centerOn(0, 5632);
          w.card.time.anUpload = 0;
          for (let f = 0; f < 150; f++) await frame();
          w.card.time.anUpload = speed === 900 ? FRAME_MS / 2 : 0;
          let worst = 0;
          for (let f = 0; f < 90; f++) {
            cam.pan((dx * speed) / 60, (dy * speed) / 60);
            await frame();
            const view = cam.viewRect();
            w.places.forEach((p, i) => {
              if (overlaps(p, view))
                worst = Math.max(
                  worst,
                  w.card.on.get(w.textures[i].source)!.level - neededLevel(zoom, p),
                );
            });
          }
          if (worst > 1) short.push(`${zoom} ${speed}px/s ${dx},${dy}: ${worst}`);
        }
    expect(short, short.join('; ')).toEqual([]);
  }, 60_000);

  /** A 1920 x 1080 camera over the map, resting at zoom 0.5, its frames one restore each. */
  async function resting(size: number) {
    const w = world(size),
      cam = new Camera();
    cam.setMapSize(size, size);
    cam.viewW = 1920;
    cam.viewH = 1080;
    cam.zoomIndex = 0;
    cam.zoom = 0.5;
    cam.centerOn(0, size * 16);
    w.detail.step(cam.viewRect(), cam.zoom, 0);
    w.places.forEach((_, i) => w.paint(i));
    let time = 0;
    const frame = async () => {
      cam.update(1 / 60);
      await w.slow.answer();
      w.detail.step(cam.viewRect(), cam.zoom, (time += 1000 / 60), cam.targetZoom);
    };
    const rest = async (frames = 600) => {
      for (let f = 0; f < frames; f++) await frame();
    };
    const short = () => {
      const view = cam.viewRect();
      return w.places.filter(
        (p, i) =>
          overlaps(p, view) &&
          w.card.on.get(w.textures[i].source)!.level > neededLevel(cam.zoom, p),
      ).length;
    };
    w.card.time.anUpload = FRAME_MS;
    return { w, cam, frame, rest, short };
  }
  const ANCHORS: [number | undefined, number | undefined][] = [
    [undefined, undefined],
    [0, 0],
    [1919, 0],
    [0, 1079],
    [1919, 1079],
  ];

  it('shows nothing soft in a zoom from 0.5 to 0.75 after a rest, toward anywhere', async () => {
    for (const size of [160, 352]) {
      const { w, cam, frame, rest, short } = await resting(size);
      for (const [x, y] of ANCHORS) {
        await rest();
        cam.zoomBy(1, x, y);
        for (let f = 0; f < 60; f++) {
          await frame();
          expect(short(), `${size} toward ${x},${y}, frame ${f}`).toBe(0);
        }
        cam.zoomBy(-1);
        cam.centerOn(0, size * 16);
      }
      expect(w.detail.held).toBeLessThanOrEqual(BUDGET + AHEAD);
    }
  }, 60_000);

  it('comes to rest: no further restore or cut while the camera does not move', async () => {
    for (const size of [160, 352]) {
      const { w, cam, rest } = await resting(size);
      let cuts = 0;
      const install = w.card.card.install;
      w.card.card.install = (into, from, level) => {
        if (into === from) cuts++;
        install(into, from, level);
      };
      for (const [step, far] of [
        [0, 1],
        [0, 0],
        [1, 0],
        [2, 0],
        [0, 0],
      ]) {
        cam.zoomIndex = step;
        cam.farLevel = far;
        cam.zoom = cam.targetZoom;
        await rest(2000);
        const restores = w.detail.restores,
          cut = cuts;
        await rest(300);
        expect([w.detail.restores - restores, cuts - cut], `${size} at ${cam.zoom}`).toEqual([
          0, 0,
        ]);
      }
    }
  }, 60_000);

  it('brings no chunk twice for stepping back and forth between 0.5 and 0.75', async () => {
    for (const size of [160, 352]) {
      const { w, cam, rest } = await resting(size);
      await rest();
      // a chunk can only come back twice after a cut: count those
      let cuts = 0;
      const install = w.card.card.install;
      w.card.card.install = (into, from, level) => {
        if (into === from) cuts++;
        install(into, from, level);
      };
      for (let i = 0; i < 6; i++) {
        cam.zoomBy(1);
        await rest(240);
        cam.zoomBy(-1);
        await rest(240);
      }
      expect(cuts, `${size}`).toBe(0);
    }
  }, 60_000);

  it('knows where a zoom about a point of the screen ends', () => {
    // about the point (300, 200), from 1000 wide to 800 wide, ending 500 wide
    const about = (w: number) => ({
      x: 300 - 0.3 * w,
      y: 200 - 0.2 * w,
      w,
      h: 0.5 * w,
    });
    const to = ending(about(800), about(1000), 500 / 800);
    expect(to.x).toBeCloseTo(about(500).x);
    expect(to.y).toBeCloseTo(about(500).y);
    expect([to.w, to.h]).toEqual([500, 250]);
  });

  it('keeps to the frame’s time when the limit drops and pictures arrive', async () => {
    const w = world(352);
    w.detail.step(viewAt(0, 5600, 0.5), 0.5, 0);
    w.places.forEach((_, i) => w.paint(i));
    let time = 0;
    for (let f = 0; f < 400; f++) {
      w.detail.step(viewAt(0, 5600, 0.5), 0.5, (time += 16));
      await w.slow.answer();
    }
    const install = w.card.card.install;
    let cuts = 0;
    // a cut takes a millisecond of the clock
    w.card.card.install = (into, from, level) => {
      if (into === from) {
        cuts++;
        w.card.time.now += 1;
      }
      install(into, from, level);
    };
    expect(w.detail.held).toBeGreaterThan(BUDGET);
    // zoomed in, the room for a zoom-in is not to be had, and three paints come in one frame
    w.detail.step(viewAt(0, 5600, 1), 1, (time += 16));
    cuts = 0;
    let most = 0;
    for (let f = 0; f < 300 && w.detail.held > BUDGET; f++) {
      for (let i = 0; i < 3; i++) w.paint(i);
      w.detail.step(viewAt(0, 5600, 1), 1, (time += 16));
      await w.slow.answer();
      most = Math.max(most, cuts);
      cuts = 0;
    }
    // the time, each new picture's own cut and room, and one restore's room
    expect(most).toBeLessThanOrEqual(FRAME_MS + 3 * 6 + 6);
    expect(w.detail.held).toBeLessThanOrEqual(BUDGET);
  });

  it('drops what was unpacked for a picture painted over meanwhile', async () => {
    const w = world(16);
    w.detail.step(viewAt(0, 100, 1), 1, 0);
    w.places.forEach((_, i) => w.paint(i));
    // cut them all by looking far away
    w.detail.step(viewAt(90000, 90000, 1), 1, 10);
    w.detail.step(viewAt(90000, 90000, 1), 1, 1500);
    w.detail.step(viewAt(0, 100, 1), 1, 1600);
    for (let i = 0; i < w.places.length; i++) w.paint(i);
    const uploads = w.card.uploads();
    await w.slow.answer();
    w.detail.step(viewAt(0, 100, 1), 1, 1700);
    expect(w.card.uploads()).toBe(uploads);
    for (const t of w.textures) expect(w.card.on.get(t.source)!.of).toBe(t.source.of);
  });

  it('asks for a new paint of a picture without a copy', () => {
    const w = world(16, false);
    w.detail.step(viewAt(90000, 90000, 0.1), 0.1, 0);
    w.places.forEach((_, i) => w.paint(i));
    w.detail.step(viewAt(90000, 90000, 0.1), 0.1, 10);
    w.detail.step(viewAt(90000, 90000, 0.1), 0.1, 1500);
    w.detail.step(viewAt(0, 100, 1), 1, 1600);
    expect([...w.detail.repaints.values()].sort()).toEqual(['0', '1', '2', '3']);
    w.places.forEach((_, i) => w.paint(i));
    w.detail.step(viewAt(0, 100, 1), 1, 1700);
    expect(w.detail.repaints.size).toBe(0);
  });

  it('holds two pictures of a chunk through a season’s fade, and asks for the one it has', async () => {
    const w = world(16, false);
    w.detail.step(viewAt(90000, 90000, 0.1), 0.1, 0);
    w.places.forEach((_, i) => w.paint(i));
    // the old pictures stay, fading out under the new ones
    const before = w.textures.slice();
    w.places.forEach((_, i) => w.paint(i, true));
    const tight = w.detail as unknown as { budget: number; planned: boolean };
    const budget = tight.budget;
    tight.budget = 1;
    w.detail.step(viewAt(90000, 90000, 1), 1, 10);
    tight.budget = budget;
    tight.planned = false;
    w.detail.step(viewAt(0, 100, 1), 1, 20);
    const asked = [...w.detail.repaints];
    for (const [i, texture] of w.textures.entries())
      expect(asked, `chunk ${i}`).toContainEqual([texture, `${i}`]);
    for (const texture of before) texture.destroyed = true;
    w.detail.step(viewAt(0, 100, 1), 1, 30);
    expect([...w.detail.repaints.keys()].sort()).toHaveLength(w.textures.length);
    expect(w.detail.held).toBe(onCard(w));
  });

  it('paints again what could not be unpacked, and keeps the slot free for the rest', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const card = fakeCard();
    let asked = 0;
    const detail = new GroundDetail(
      () => source(0) as unknown as TextureSource,
      {
        unpack: () => {
          asked++;
          return Promise.reject(new Error('the copy is gone'));
        },
        destroy() {},
      },
      BUDGET,
      () => 0,
    );
    detail.attach({ type: 1, texture: { initSource() {} }, ground: card.card });
    detail.step(viewAt(90000, 90000, 0.1), 0.1, 0);
    const places = pictures(160);
    places.forEach((p, i) => {
      const texture = { source: source(i), destroyed: false };
      card.card.upload(texture.source as unknown as TextureSource);
      detail.track(`${i}`, texture as unknown as Texture, p.left, p.top, {} as Blob);
    });
    let time = 0;
    detail.step(viewAt(90000, 90000, 1), 1, (time += 16));
    for (let frame = 0; frame < 100; frame++) {
      detail.step(viewAt(0, 2500, 1), 1, (time += 16));
      await Promise.resolve();
      await Promise.resolve();
    }
    // each copy asked for once, more than fit the slots, and each now wants a paint
    expect(asked).toBeGreaterThan(12);
    const view = viewAt(0, 2500, 1);
    for (const [i, p] of places.entries())
      if (overlaps(p, view)) expect([...detail.repaints.values()]).toContain(`${i}`);
  });

  it('releases everything with its pictures and itself', async () => {
    const w = world(160);
    w.detail.step(viewAt(0, 2500, 1), 1, 0);
    w.places.forEach((_, i) => w.paint(i));
    for (const t of w.textures) t.destroyed = true;
    w.detail.step(viewAt(0, 2500, 1), 1, 16);
    expect(w.detail.held).toBe(0);
    w.places.forEach((_, i) => w.paint(i));
    w.detail.destroy();
    expect(w.detail.held).toBe(0);
    await w.slow.answer();
    expect(w.detail.held).toBe(0);
  });

  it('keeps nothing where the renderer is not WebGL', () => {
    const detail = new GroundDetail(() => source(0) as unknown as TextureSource);
    detail.attach({ type: 4, texture: { initSource() {} } });
    detail.track('0,0', Texture.EMPTY, 0, 0, null);
    expect(detail.held).toBe(0);
    expect(detail.wanted).toBe(false);
  });
});

describe('a ground copy', () => {
  it('gives back the painted pixels byte for byte, those behind clear alpha too', async () => {
    expect(canCopy()).toBe(true);
    const pixels = new Uint8ClampedArray(520 * 16 * 4);
    for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7 + (i >> 9)) & 255;
    pixels.fill(0, 3, 4);
    const copy = await packPixels(pixels);
    expect(copy.size).toBeLessThan(pixels.length);
    expect(new Uint8ClampedArray(await unpackPixels(copy))).toEqual(pixels);
  });
});

describe('GroundDetail and the relief of a big map', () => {
  const size = 352,
    across = size / 8;
  let relief: number[];
  const reliefOf = () => {
    const levels = tileLevels(generateMap(4242, { w: size, h: size }));
    return (relief ??= Array.from({ length: across * across }, (_, i) =>
      levelSpan(levels, size, size, {
        x: (i % across) * 8,
        y: Math.floor(i / across) * 8,
        w: 8,
        h: 8,
      }),
    ));
  };

  // A pan of 600 world pixels and back, four times, from a settled camera at 0.75. The planner
  // without relief made 240 restores here, and one that filled the limit with relief 972.
  it('restores little more on a pan than it did without the relief', async () => {
    const w = world(size, true, reliefOf()),
      y = 176 * 32;
    let time = 0;
    const frame = async (x: number) => {
      w.detail.step(viewAt(x, y, 0.75), 0.75, (time += 16));
      expect(w.detail.held).toBeLessThanOrEqual(BUDGET + SPARE);
      await w.slow.answer();
    };
    await frame(0);
    w.places.forEach((_, i) => w.paint(i));
    for (let n = 0; n < 150; n++) await frame(0);
    const before = w.detail.restores;
    for (let cycle = 0; cycle < 4; cycle++)
      for (const back of [false, true]) {
        for (let n = 1; n <= 30; n++) await frame(back ? 600 - n * 20 : n * 20);
        for (let n = 0; n < 60; n++) await frame(back ? 0 : 600);
      }
    expect(w.detail.restores - before).toBeLessThanOrEqual(1.3 * 240);
  }, 60_000);

  // the allowance covers the steep pictures at every zoom that reads level 0
  for (const zoom of [0.75, 1, 1.5, 2])
    it(`shows steep relief at most one level short after a far jump at ${zoom}`, async () => {
      const w = world(size, true, reliefOf());
      let time = 0;
      const frame = (view: ReturnType<typeof viewAt>) => {
        w.detail.step(view, zoom, (time += 16));
        expect(w.detail.held).toBeLessThanOrEqual(BUDGET + SPARE);
      };
      let seed = 7;
      const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      // a spot somewhere on the map
      const somewhere = () => {
        const tx = 20 + random() * (size - 40),
          ty = 20 + random() * (size - 40);
        return viewAt((tx - ty) * 32, (tx + ty) * 16, zoom);
      };
      let view = somewhere();
      frame(view);
      w.places.forEach((_, i) => w.paint(i));
      for (let jump = 0; jump < 6; jump++) {
        // the camera rests until its view is restored
        for (let n = 0; n < 60; n++) {
          frame(view);
          await w.slow.answer();
        }
        expect(w.detail.settled(view)).toBe(true);
        expect(w.detail.held).toBe(onCard(w));
        view = somewhere();
        frame(view);
        w.places.forEach((p, i) => {
          if (relief[i] >= STEEP && overlaps(p, view))
            expect(
              w.card.on.get(w.textures[i].source)!.level - neededLevel(zoom, p),
              `chunk ${i}, difference ${relief[i]}, jump ${jump}`,
            ).toBeLessThanOrEqual(1);
        });
      }
    }, 60_000);
});
