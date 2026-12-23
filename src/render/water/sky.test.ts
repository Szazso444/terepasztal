import { describe, expect, it } from 'vitest';
import { DayNight, nightness } from '../fx';
import type { WaterFrame } from './parts';
import { duskOf, sky } from './sky';

const tintAt = (hour: number, rain = 0): [number, number, number] => {
  const d = new DayNight();
  d.setWorld(10, 10, 1);
  d.update(hour / 24, true, rain);
  const c = d.color;
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
};
const dusk = (hour: number, rain = 0) => duskOf(tintAt(hour, rain), nightness(hour / 24));

const frame = (over: Partial<WaterFrame>): WaterFrame => ({
  dt: 0.1,
  clock: 1,
  view: { x: -500, y: 0, w: 1000, h: 600 },
  zoom: 1,
  wind: { strength: 0.3, tile: { x: 1, y: 0 } },
  rain: 0,
  night: 1,
  tint: [0.43, 0.5, 0.75],
  life: 1,
  afloat: [],
  afloatCount: 0,
  standing: [],
  standingVersion: 0,
  lanterns: [],
  harbours: [],
  ice: { frost: 0, thaw: 0, snow: 0, rinks: new Float32Array(20) },
  shoreLights: [],
  ...over,
});
const uniforms = () =>
  Object.fromEntries(Object.entries(sky.uniforms!()).map(([k, v]) => [k, v.value])) as Record<
    string,
    Float32Array & number
  >;

describe('the sky on the water', () => {
  it('reads dusk out of the night overlay, less of it the thicker the clouds, and none at noon or midnight', () => {
    for (const rain of [0, 0.5, 1]) {
      expect(dusk(12, rain), `noon, rain ${rain}`).toBeLessThan(0.03);
      expect(dusk(0, rain), `midnight, rain ${rain}`).toBeLessThan(0.03);
    }
    expect(dusk(19)).toBeGreaterThan(0.5);
    expect(dusk(5.4)).toBeGreaterThan(0.4);
    // clouds hide the low sun: a warm sheen on the sea under a grey evening would have no source
    for (const hour of [5.4, 19]) {
      expect(dusk(hour, 0.5), `hour ${hour}`).toBeLessThan(dusk(hour));
      expect(dusk(hour, 1), `hour ${hour}`).toBeLessThan(dusk(hour, 0.5));
      expect(dusk(hour, 1), `hour ${hour}`).toBeLessThan(0.25);
    }
  });

  it('costs nothing on a fair day', () => {
    const u = uniforms();
    sky.update!(frame({ night: 0, tint: [1, 1, 1] }), u);
    expect(u.uSkyShare[3]).toBe(0);
    for (const over of [{ rain: 0.5 }, { night: 1 }]) {
      sky.update!(frame({ night: 0, tint: [1, 1, 1], ...over }), u);
      expect(u.uSkyShare[3]).toBe(1);
    }
  });

  it('never has more lights than the shader holds, and only those whose light is in view', () => {
    const u = uniforms(),
      many = Array.from({ length: 90 }, (_, k) => ({ x: k * 5 - 200, y: 300, up: 20, bright: 1 }));
    sky.update!(frame({ shoreLights: many }), u);
    expect(u.uSkyLampCount * 4).toBe(u.uSkyLamps.length);
    const off = [
      { x: 0, y: 700, up: 20, bright: 1 },
      { x: 900, y: 300, up: 20, bright: 1 },
      { x: 0, y: -400, up: 20, bright: 1 },
    ];
    sky.update!(frame({ shoreLights: off }), u);
    expect(u.uSkyLampCount).toBe(0);
    // one whose foot lies above the view still reaches down into it
    sky.update!(frame({ shoreLights: [{ x: 0, y: -40, up: 20, bright: 1 }] }), u);
    expect(u.uSkyLampCount).toBe(1);
  });

  it('hands every strip of the view the lights that reach into it, and no other', () => {
    const u = uniforms(),
      strips = u.uSkyStrips as unknown as Int32Array;
    sky.update!(
      frame({
        shoreLights: [
          { x: -480, y: 300, up: 20, bright: 1 },
          { x: 300, y: 300, up: 20, bright: 1 },
        ],
      }),
      u,
    );
    const wide = 1000 / strips.length;
    for (let k = 0; k < strips.length; k++) {
      const from = -500 + k * wide,
        near = (x: number) => x + 26 >= from && x - 26 < from + wide;
      expect(strips[k], `strip ${k}`).toBe((near(-480) ? 1 : 0) | (near(300) ? 2 : 0));
    }
  });

  it('moves the water once a frame, though two passes ask', () => {
    const a = uniforms(),
      b = uniforms();
    sky.update!(frame({ clock: 5 }), a);
    sky.update!(frame({ clock: 5.1 }), a);
    sky.update!(frame({ clock: 5.1 }), b);
    expect([...b.uSkyDrift]).toEqual([...a.uSkyDrift]);
  });
});
