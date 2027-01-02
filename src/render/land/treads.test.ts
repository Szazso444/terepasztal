import { describe, expect, it } from 'vitest';
import { HillForm, earthAt, edgeAt, slopeLight, stepLight, waveAt, withinStep } from './treads';

const W = 60,
  H = 12;
/** Terraces that go down one level a row toward the camera, two rows to a tread. */
const tiles = new Uint8Array(W * H).map((_, k) => 6 - Math.floor(Math.floor(k / W) / 2));
/** The light from the foot to the edge of the step to level `top` at `wx`. */
const across = (top: number, wx: number, wy: number) =>
  Array.from({ length: 50 }, (_, n) => stepLight((n + 1) / 51, 0, top, wx, wy));
const contrast = (list: number[]) => Math.max(...list) - Math.min(...list);

describe('the light of a step on stony ground', () => {
  it('tells every level along its whole length, and is stronger here than there', () => {
    const all: number[] = [];
    for (let wx = 0; wx < 400; wx += 0.7) all.push(contrast(across(4, wx, 5)));
    expect(Math.min(...all)).toBeGreaterThan(0.2);
    expect(Math.max(...all)).toBeLessThan(0.75);
    expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.15);
  });

  it('is not the same on two steps one above the other', () => {
    let apart = 0;
    for (let wx = 0; wx < 200; wx += 1)
      apart += Math.abs(contrast(across(4, wx, 5)) - contrast(across(5, wx, 3)));
    expect(apart / 200).toBeGreaterThan(0.05);
  });

  it('goes over from shade to light within the face, in no hard line', () => {
    for (let wx = 0; wx < 100; wx += 1.3) {
      const list = across(4, wx, 5);
      for (let n = 1; n < list.length; n++)
        expect(Math.abs(list[n] - list[n - 1])).toBeLessThan(0.14);
    }
  });

  it('lies on the tread too, at its edge toward the camera, and fades inward', () => {
    const height = (_x: number, y: number) => (y < 5.2 ? 4 : 3),
      at = (y: number) => edgeAt(height, 9, y, height(9, y));
    expect(at(5.18)).toBeGreaterThan(0.9);
    expect(at(5.05)).toBeLessThan(at(5.18));
    expect(at(4.95)).toBeGreaterThan(0.1);
    expect(at(4.8)).toBe(0);
    expect(at(5.4)).toBe(0);
    expect(stepLight(0, 1, 4, 3, 3)).toBeGreaterThan(1.15);
  });

  it('is on the faces alone, by the levels of the tiles about', () => {
    expect(stepLight(0, 0, 4, 3, 3)).toBe(1);
    for (let x = 3; x < 50; x += 1.1) {
      expect(withinStep(tiles, W, H, x, 4.6, 4)).toBe(0);
      expect(withinStep(tiles, W, H, x, 5.5, 3.5)).toBeCloseTo(0.5);
    }
  });
});

describe('the light of a slope where level follows level', () => {
  /** A plane that climbs two levels a tile along x and one along y, cut into whole levels: all zigzag. */
  const size = 40,
    levels = new Uint8Array(size * size).map((_, k) => 118 - 2 * (k % size) - Math.floor(k / size)),
    form = new HillForm();
  form.begin(levels, size, size, 12, 12, 16, 16);

  it('is told a step by itself from a slope of many', () => {
    form.read(20, 20);
    expect(form.close).toBe(1);
    const one = new Uint8Array(size * size).map((_, k) => (k % size < 20 ? 3 : 2)),
      by = new HillForm();
    by.begin(one, size, size, 12, 12, 16, 16);
    for (let x = 14; x < 26; x += 0.2) {
      by.read(x, 20);
      expect(by.close).toBeLessThan(0.05);
    }
  });

  it('draws each level as one long line that runs straight on, whatever the tiles do', () => {
    const out = { light: 1, shade: 0, bare: 0, patch: 0, open: 0, rim: 0, blue: 0 };
    const line = (x: number, y: number) => {
        form.read(x, y);
        return form.h + waveAt(form, x, y);
      },
      light = (x: number, y: number) => {
        form.read(x, y);
        // (without the blades that hang over it, of unequal length on purpose)
        slopeLight(form, x, y, (x - y) * 32, (x + y) * 16 - form.h * 10, out, 0);
        return out.light;
      };
    for (const at of [58.5, 61.5, 64.5]) {
      let last = NaN;
      for (let y = 14; y < 26; y += 0.25) {
        // along one level of the plane, which falls two along x and one along y: where the line crosses
        let x = (118 - at - y) / 2 - 0.6;
        while (line(x, y) > at && x < 40) x += 0.01;
        const off = x - (118 - at - y) / 2;
        expect(Math.abs(off)).toBeLessThan(0.5);
        // no step in it from tile to tile
        if (!Number.isNaN(last)) expect(Math.abs(off - last)).toBeLessThan(0.12);
        last = off;
        // and it is the lit edge over the shade
        const over = [0.03, 0.06, 0.09].map((d) => light(x - d, y)),
          under = [0.03, 0.06, 0.09].map((d) => light(x + d, y));
        expect(Math.max(...over) - Math.min(...under)).toBeGreaterThan(0.15);
      }
    }
  });

  it('lies bare in short stretches, and grass for the most part', () => {
    let bare = 0,
      all = 0;
    for (let x = 0; x < 300; x += 0.5) {
      all++;
      if (earthAt(4, 1, x, 7) > 0.5) bare++;
    }
    expect(bare / all).toBeGreaterThan(0.03);
    expect(bare / all).toBeLessThan(0.3);
  });
});
