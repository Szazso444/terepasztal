import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain } from '../../world/tiles';
import { buildRelief, reliefHeight, slipOf } from '../terrainRelief';
import { lightSlip } from './slipface';

/** A sand desert whose tiles have the levels `of` gives. */
function desert(of: (x: number, y: number) => number, seed = 5) {
  const map = emptyMap(seed, 40, 40);
  map.terrain.fill(Terrain.Sand);
  map.biome.fill(Biome.Desert);
  map.climate = new Uint8Array(1600).fill(Biome.Desert);
  map.generatedLevel = new Uint8Array(1600);
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 40; x++) map.generatedLevel[y * 40 + x] = of(x, y);
  return { map, relief: buildRelief(map, new Set()) };
}
const inner = (x: number, y: number, a: number, b: number) => x >= a && y >= a && x <= b && y <= b;
const FORMS: Record<string, (x: number, y: number) => number> = {
  plateau: (x, y) => (inner(x, y, 12, 27) ? 1 : 0),
  terraces: (x, y) => (inner(x, y, 16, 23) ? 3 : inner(x, y, 13, 26) ? 1 : 0),
  stair: (x, y) => (inner(x, y, 3, 36) && x + y < 40 ? 1 : 0),
  ridge: (x, y) => (y === 20 && x > 9 && x < 30 ? 1 : 0),
  gully: (x, y) => (inner(x, y, 8, 31) && x !== 20 ? 1 : 0),
  'one tile': (x, y) => ((x === 20 && y === 20) || (x === 25 && y === 14) ? 1 : 0),
  pit: (x, y) => (inner(x, y, 8, 31) && !(x === 20 && y === 20) ? 1 : 0),
};

describe('a slip face', () => {
  for (const [name, of] of Object.entries(FORMS))
    it(`leaves every tile of a ${name} at its own level, and has no jump`, () => {
      for (const seed of [5, 71]) {
        const { map, relief } = desert(of, seed),
          step = relief.style.step;
        for (let y = 2; y < 38; y++)
          for (let x = 2; x < 38; x++)
            expect(reliefHeight(map, relief, x, y), `${x},${y}`).toBeCloseTo(
              relief.tiles![y * 40 + x] * step,
              3,
            );
        for (let y = 7.1; y < 33; y += 0.37)
          for (let x = 7; x < 33; x += 0.0173)
            expect(
              Math.abs(reliefHeight(map, relief, x + 0.001, y) - reliefHeight(map, relief, x, y)),
              `${x},${y}`,
            ).toBeLessThan(step * 0.04);
      }
    });

  it('has a crest that swings in bows and not along the tiles', () => {
    const { map, relief } = desert(FORMS.plateau),
      at: number[] = [];
    for (let y = 15; y < 25; y += 0.1) {
      let x = 26.6;
      while (x < 28.4 && reliefHeight(map, relief, x, y) > relief.style.step / 2) x += 0.01;
      at.push(x);
    }
    expect(Math.max(...at) - Math.min(...at)).toBeGreaterThan(0.12);
    for (const x of at) expect(Math.abs(x - 27.5)).toBeLessThan(0.45);
    // no bites: from a tenth of a tile to the next it hardly moves
    for (let k = 1; k < at.length; k++) expect(Math.abs(at[k] - at[k - 1])).toBeLessThan(0.09);
  });

  for (const cold of [0, 1])
    it(`is dark under its crest on both sides the camera sees${cold ? ', in winter too' : ''}`, () => {
      const { relief } = desert(FORMS.plateau),
        ground = [226, 186, 126],
        luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
      for (const axis of [0, 1]) {
        let least = 999;
        // somewhere along the side: a stretch of it may be a ramp (below)
        for (let n = 0; n < 9 * 90; n++) {
          const d = 26.6 + (n % 90) * 0.02,
            along = 15.3 + Math.floor(n / 90) * 1.1,
            [x, y] = axis ? [along, d] : [d, along],
            slip = slipOf(relief, 40, 40, x, y),
            color = ground.slice();
          if (slip) lightSlip(color, slip, 1, x, y, 0.02, 0, cold);
          for (const c of color) expect(c >= 0 && c <= 270).toBe(true);
          least = Math.min(least, luma(color));
        }
        expect(luma(ground) - least).toBeGreaterThan(18);
      }
    });

  it('tells every step by its tone, a ramp and the rear of a hill too', () => {
    const { map, relief } = desert(FORMS.plateau),
      ground = [226, 186, 126],
      luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    let least = 999;
    for (const seed of [5, 71, 9]) {
      map.seed = seed;
      for (const at of [12, 27])
        for (const axis of [0, 1])
          for (let along = 14; along < 26; along += 0.5) {
            let low = 999,
              high = 0;
            for (let d = at - 1.4; d < at + 1.4; d += 0.02) {
              const [x, y] = axis ? [along, d] : [d, along],
                slip = slipOf(relief, 40, 40, x, y),
                color = ground.slice();
              if (slip) lightSlip(color, slip, 1, x, y, 0.02, 0, 0);
              low = Math.min(low, luma(color));
              high = Math.max(high, luma(color));
            }
            least = Math.min(least, high - low);
          }
    }
    expect(least).toBeGreaterThan(9);
  });
});
