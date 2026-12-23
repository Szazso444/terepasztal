import { describe, expect, it } from 'vitest';
import type { Harbour } from '../sim/harbour';
import { frostADay, seasonOf, type WeatherKind } from '../sim/weather';
import { placeOnIce, RINKS, skaterAt, thawOf, THIN_ICE } from './iceLife';

const map = { w: 60, h: 60, seed: 4242, originX: 0, originY: 0 },
  /** ice within `r` of (x, y) */
  sheet = (x: number, y: number, r: number) => (u: number, v: number) =>
    Math.hypot(u - x, v - y) <= r,
  homes = [
    { x: 20, y: 28 },
    { x: 22, y: 29 },
    { x: 18, y: 27 },
  ];

describe('people on the ice', () => {
  it('skate near their houses only, and only where it bears', () => {
    const bears = sheet(20, 20, 6),
      { rinks } = placeOnIce(map, bears, homes, []);
    expect(rinks.length).toBeGreaterThan(0);
    expect(placeOnIce(map, bears, [], []).rinks).toEqual([]);
    expect(placeOnIce(map, bears, [{ x: 55, y: 55 }], []).rinks).toEqual([]);
    expect(placeOnIce(map, () => false, homes, []).rinks).toEqual([]);
  });

  it('never leave it: every skater of every rink, all the way round', () => {
    for (const r of [2.5, 4, 6, 9]) {
      const bears = sheet(20, 20, r);
      for (const rink of placeOnIce(map, bears, homes, []).rinks)
        for (let k = 0; k < rink.skaters; k++)
          for (let t = 0; t < 120; t += 0.25) {
            const p = skaterAt(rink, k, map.seed, t);
            expect(bears(Math.round(p.x), Math.round(p.y)), `r ${r}, skater ${k} at ${t}`).toBe(
              true,
            );
          }
    }
  });

  it('leave a puddle alone', () => {
    expect(placeOnIce(map, sheet(20, 24, 1), homes, []).rinks).toEqual([]);
  });

  it('are at most as many rinks as the shader sweeps, and well apart', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 7, y: ((i / 8) | 0) * 12 })),
      { rinks } = placeOnIce(map, () => true, many, []);
    expect(rinks.length).toBeLessThanOrEqual(RINKS);
    for (const a of rinks)
      for (const b of rinks)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(8);
  });

  it('fish by a frozen harbour, off its boats’ water and off the rinks', () => {
    const water = [
        { x: 20, y: 22 },
        { x: 20, y: 21 },
        { x: 20, y: 20 },
      ],
      harbour: Harbour = { x: 20, y: 23, w: 2, h: 1, rot: 0, water },
      { rinks, fishers } = placeOnIce(map, sheet(20, 18, 8), homes, [harbour]);
    expect(fishers.length).toBeGreaterThan(0);
    for (const f of fishers) {
      expect(water.some((t) => t.x === f.x && t.y === f.y)).toBe(false);
      for (const r of rinks) expect(Math.hypot(r.x - f.x, r.y - f.y)).toBeGreaterThanOrEqual(r.r);
    }
    expect(placeOnIce(map, () => false, homes, [harbour]).fishers).toEqual([]);
  });

  it('stay all winter and leave as spring begins to take the ice apart', () => {
    for (let day = 0; day < 48; day++)
      for (const kind of ['clear', 'rain', 'fog'] as WeatherKind[]) {
        const thaw = thawOf(frostADay(day, kind, 0.7)),
          at = `day ${day}, ${kind}`;
        if (seasonOf(day) === 'winter') expect(thaw, at).toBeLessThan(THIN_ICE);
        if (seasonOf(day) === 'spring') expect(thaw, at).toBeGreaterThan(THIN_ICE);
      }
  });

  it('stand where they stood the last time', () => {
    const at = () => placeOnIce(map, sheet(20, 20, 7), homes, []);
    expect(at()).toEqual(at());
  });
});
