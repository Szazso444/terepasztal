import { describe, expect, it } from 'vitest';
import { generateMap } from '../../world/mapgen';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { desertAt, newSpot } from './desertLand';
import { crestNear, veilAt } from './duneLife';
import { alongWind, crestAt, duneAt, fromWind, GREAT, LOW, newCrest, newPoint } from './dunes';
import { isOasis, oasesOf } from './oases';

describe('the dunes', () => {
  it('turns a point along the wind and back', () => {
    const [a, b] = alongWind(12.3, -7.1),
      [x, y] = fromWind(a, b);
    expect(x).toBeCloseTo(12.3, 9);
    expect(y).toBeCloseTo(-7.1, 9);
  });

  it('is lit before a crest and in shade behind it, and nothing where no sand is heaped', () => {
    const p = newPoint();
    let lit = 0,
      shaded = 0;
    for (let a = -20; a < 20; a += 0.11)
      for (let b = -20; b < 20; b += 0.37) {
        duneAt(GREAT, a, b, 0, p);
        expect(p.sand).toBe(0);
        duneAt(GREAT, a, b, 1, p);
        expect(p.light).toBeGreaterThanOrEqual(-1.2);
        expect(p.light).toBeLessThanOrEqual(1.2);
        if (p.crest === 9 || p.height < 0.6) continue;
        // the sides near a crest, off its ends
        if (p.crest > 0 && p.crest < 0.1) shaded += p.light < 0 ? 1 : -1;
        if (p.crest <= 0 && p.crest > -0.4) lit += p.light > 0 ? 1 : -1;
      }
    expect(shaded).toBeGreaterThan(100);
    expect(lit).toBeGreaterThan(100);
  });

  it('gives a low ridge a narrower steep side, down to none: no ridge ends in a step', () => {
    const p = newPoint(),
      c = newCrest();
    for (const rows of [GREAT, LOW])
      for (let n = -4; n < 4; n++)
        for (let b = -30; b < 30; b += 0.21) {
          crestAt(rows, n, b, 1, c);
          if (c.height <= 0.05) continue;
          duneAt(rows, c.at + c.height * rows.lee + 0.02, b, 1, p);
          // past its foot this ridge throws no shade
          if (p.crest > 0 && p.crest < 9) expect(p.crest).toBeLessThan(p.height * rows.lee);
        }
  });

  it('goes on without a jump along a row', () => {
    const one = newCrest(),
      two = newCrest();
    for (let n = 0; n < 6; n++)
      for (let b = -20; b < 20; b += 0.05) {
        crestAt(GREAT, n, b, 1, one);
        crestAt(GREAT, n, b + 0.01, 1, two);
        expect(Math.abs(one.at - two.at)).toBeLessThan(0.06);
        expect(Math.abs(one.height - two.height)).toBeLessThan(0.03);
      }
  });

  it('finds high crests only where the dunes stand', () => {
    const spot = newSpot(),
      origin = { x: -13, y: 40 };
    let found = 0;
    for (let k = 0; k < 400; k++) {
      const at = crestNear(origin, (k % 20) * 3.1, Math.floor(k / 20) * 2.9);
      if (!at) continue;
      found++;
      expect(desertAt(at.x + origin.x, at.y + origin.y, 9, spot).dunes).toBeGreaterThan(0.3);
    }
    expect(found).toBeGreaterThan(20);
    expect(veilAt(0).cover).toBe(0);
    expect(veilAt(1).cover).toBe(0);
  });
});

describe('an oasis', () => {
  const maps = [4242, 777, 31337].map((seed) => generateMap(seed, { w: 160, h: 160 }));
  it('lies on level dry desert, far from the next', () => {
    let all = 0;
    for (const map of maps) {
      const found: [number, number][] = [];
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) if (isOasis(map, x, y)) found.push([x, y]);
      all += found.length;
      found.forEach(([x, y], n) => {
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const i = (y + dy) * map.w + x + dx;
            expect(climateAtIndex(map, i)).toBe(Biome.Desert);
            expect(map.terrain[i]).not.toBe(Terrain.Water);
            expect(levelAt(map, x + dx, y + dy)).toBe(levelAt(map, x, y));
          }
        for (const [a, b] of found.slice(n + 1))
          expect(Math.max(Math.abs(a - x), Math.abs(b - y))).toBeGreaterThan(8);
      });
    }
    expect(all).toBeGreaterThan(3);
  });
  it('is where the painter is told, which does not know the generated levels', () => {
    for (const map of maps) {
      const handed = { ...map, terrain: map.terrain.slice(), generatedLevel: undefined };
      expect(oasesOf({ ...handed, oases: oasesOf(map) })).toEqual(oasesOf(map));
      for (const i of oasesOf(map))
        expect(isOasis({ ...handed, oases: oasesOf(map) }, i % map.w, Math.floor(i / map.w))).toBe(
          true,
        );
    }
  });
  it('stays where it is when the player digs beside it', () => {
    const [map] = maps;
    let at = -1;
    for (let i = 0; i < map.w * map.h && at < 0; i++)
      if (isOasis(map, i % map.w, Math.floor(i / map.w))) at = i;
    const dug = {
      ...map,
      terrain: map.terrain.slice(),
      groundLevel: new Uint8Array(map.w * map.h).fill(3),
    };
    expect(isOasis(dug, at % map.w, Math.floor(at / map.w))).toBe(true);
  });
});
