import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { RAIN_DEPTHS, SNOW_DEPTHS, Skyfall, rainVelocity, snowVelocity, wrapped } from './skyfall';

const calm = { strength: 0, dir: { x: 0 } },
  view = { x: 10, y: 20, zoom: 1.5 },
  W = 1600,
  H = 900;
const make = () => {
  const sky = new Skyfall();
  sky.setWorld(400, 300);
  return sky;
};
const children = (sky: Skyfall, field: 2 | 3) => (sky.root.children[field] as Container).children;

describe('the rain in the wind', () => {
  it('falls straight down in a calm, slants with the wind and falls harder as it blows', () => {
    expect(rainVelocity(0, 1).vx).toBe(0);
    expect(rainVelocity(0.7, 1).vx).toBeGreaterThan(0);
    expect(rainVelocity(0.7, -1).vx).toBeLessThan(0);
    expect(rainVelocity(1, 1).vy).toBeGreaterThan(rainVelocity(0.2, 1).vy);
  });

  it('a streak lies along its fall, its head below', () => {
    for (const x of [-1, -0.4, 0.4, 1]) {
      const sky = make();
      sky.update(0.02, 1, W, H, { strength: 1, dir: { x } }, view);
      const v = rainVelocity(1, x);
      for (const s of children(sky, 2)) {
        // the picture's foot looks along (−sin, cos) of its turn
        expect(-Math.sin(s.rotation) * v.vy - Math.cos(s.rotation) * v.vx).toBeCloseTo(0, 6);
        expect(Math.cos(s.rotation)).toBeGreaterThan(0);
      }
    }
  });

  it('snow falls far slower than rain, and the wind carries it further than it falls', () => {
    expect(snowVelocity(0, 1).vy).toBeLessThan(rainVelocity(0, 1).vy / 5);
    const storm = snowVelocity(1, 1);
    expect(storm.vx).toBeGreaterThan(storm.vy);
  });
});

describe('what falls', () => {
  it('has three depths that share all of it, the near ones larger and faster', () => {
    for (const depths of [RAIN_DEPTHS, SNOW_DEPTHS]) {
      expect(depths.reduce((n, d) => n + d.share, 0)).toBeCloseTo(1);
      for (let k = 1; k < depths.length; k++) {
        expect(depths[k].long).toBeGreaterThan(depths[k - 1].long);
        expect(depths[k].pace).toBeGreaterThan(depths[k - 1].pace);
      }
    }
  });

  it('is rain, and in winter snow; the one turns to the other as the season does', () => {
    const sky = make();
    sky.update(0.05, 1, W, H, calm, view);
    expect(sky.falling.drops).toBeGreaterThan(100);
    expect(sky.falling.flakes).toBe(0);
    sky.update(0.05, 1, W, H, calm, view, true);
    expect(sky.falling.drops).toBeGreaterThan(100);
    for (let i = 0; i < 200; i++) sky.update(0.05, 1, W, H, calm, view, true);
    expect(sky.falling.drops).toBe(0);
    expect(sky.falling.flakes).toBeGreaterThan(100);
    // where nothing falls the next fall starts as what it is
    for (let i = 0; i < 20; i++) sky.update(0.05, 0, W, H, calm, view, true);
    expect(sky.root.visible).toBe(false);
    sky.update(0.05, 1, W, H, calm, view, false);
    sky.update(0.05, 1, W, H, calm, view, false);
    expect(sky.falling.flakes).toBe(0);
    expect(sky.falling.drops).toBeGreaterThan(100);
  });

  it('goes with the weather: more when it is heavier, nothing when it is clear', () => {
    const count = (k: number) => {
      const sky = make();
      sky.update(0.05, k, W, H, calm, view);
      return sky.falling.drops;
    };
    expect(count(1)).toBeGreaterThan(count(0.4));
    expect(count(0)).toBe(0);
  });

  it('wraps round the screen, so that it fills it at every wind and after any pan', () => {
    for (const v of [-5000, -61, 0, 899, 5000]) {
      const at = wrapped(v, 900, 60);
      expect(at).toBeGreaterThanOrEqual(-60);
      expect(at).toBeLessThan(960);
      expect((((at - v) % 1020) + 1020) % 1020).toBeCloseTo(0, 6);
    }
    const sky = make();
    for (let i = 0; i < 40; i++)
      sky.update(0.05, 1, W, H, { strength: 1, dir: { x: 1 } }, { ...view, x: 10 + i * 30 });
    const xs = children(sky, 2).map((s) => s.x);
    for (let q = 0; q < 4; q++)
      expect(
        xs.filter((x) => x >= (q * W) / 4 && x < ((q + 1) * W) / 4).length,
        `quarter ${q}`,
      ).toBeGreaterThan(xs.length / 9);
  });

  it('slides with the world when the camera moves', () => {
    const sky = make();
    sky.update(0, 1, W, H, calm, view, true);
    const before = children(sky, 3).map((s) => s.x);
    sky.update(0, 1, W, H, calm, { ...view, x: view.x + 10 }, true);
    const moved = children(sky, 3).map((s, i) => s.x - before[i]);
    // 10 world px at zoom 1.5: about 15 px to the left, less for the far ones
    const kept = moved.filter((d) => Math.abs(d) < 100);
    expect(kept.length).toBeGreaterThan(moved.length * 0.9);
    for (const d of kept) {
      expect(d).toBeLessThan(-9);
      expect(d).toBeGreaterThan(-24);
    }
  });
});

/** Counts how often a Graphics is cleared, and what it holds each time it is. */
function spyClear(g: Graphics) {
  const state = { clears: 0 },
    clear = g.clear.bind(g);
  g.clear = () => {
    state.clears++;
    return clear();
  };
  return state;
}
const dump = (g: Graphics) =>
  JSON.stringify(g.context.instructions, (k, v) =>
    k === 'texture' || k === 'uid' ? undefined : v,
  );

describe('the rain’s clip', () => {
  const clipOf = (sky: Skyfall) => sky.root.children[0] as Graphics;

  it('is drawn once while the world and the view stand still', () => {
    const sky = make(),
      spy = spyClear(clipOf(sky));
    sky.update(0.1, 0.5, 800, 600, calm, view);
    const first = dump(clipOf(sky));
    for (let i = 0; i < 5; i++) sky.update(0.1, 0.5, 800, 600, calm, { ...view });
    expect(spy.clears).toBe(1);
    expect(dump(clipOf(sky))).toBe(first);
  });

  it('is drawn again when the view, the screen or the world changes, to what a fresh draw gives', () => {
    const sky = make(),
      spy = spyClear(clipOf(sky)),
      moved = { x: 11, y: 20, zoom: 1.5 };
    sky.update(0.1, 0.5, 800, 600, calm, view);
    sky.update(0.1, 0.5, 800, 600, calm, moved);
    sky.update(0.1, 0.5, 800, 601, calm, moved);
    sky.setWorld(41, 30);
    sky.update(0.1, 0.5, 800, 601, calm, moved);
    expect(spy.clears).toBe(4);
    const fresh = new Skyfall();
    fresh.setWorld(41, 30);
    fresh.update(0.1, 0.5, 800, 601, calm, moved);
    expect(dump(clipOf(sky))).toBe(dump(clipOf(fresh)));
  });
});
