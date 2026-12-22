import { describe, it, expect } from 'vitest';
import { generateMap } from '../../world/mapgen';
import { Terrain } from '../../world/tiles';
import { MOUTH_RES, REACH, ROCKS_RES, blankRocks, boxOf, layRocks, mouthsOf } from './shoreFoamMap';
import { LENGTH, surge } from './surge';

describe('the foam at the rocks', () => {
  const stone = { x: 5, y: 6, r: 0.2, kind: 'stone' as const, foot: [0.1, 0.2, -0.2, 0.1] };
  const at = (m: ReturnType<typeof blankRocks>, x: number, y: number) =>
    m.pixels[
      (Math.round((y + 0.5) * ROCKS_RES - 0.5) * m.width +
        Math.round((x + 0.5) * ROCKS_RES - 0.5)) *
        2
    ];

  it('is strongest at the foot and gone a reach away', () => {
    const m = blankRocks({ w: 12, h: 12 });
    layRocks(m, [stone]);
    expect(at(m, 5.1, 6.2)).toBeGreaterThan(220);
    expect(at(m, 5.5, 6.2)).toBeLessThan(at(m, 5.2, 6.2));
    expect(at(m, 5.1 + REACH + 0.2, 6.2)).toBe(0);
  });

  it('goes with its rock, and takes no pile or bird for one', () => {
    const m = blankRocks({ w: 12, h: 12 });
    layRocks(m, [stone]);
    layRocks(m, [{ x: 5, y: 6, r: 0.2, kind: 'pile' }]);
    expect(m.pixels.every((v) => v === 0)).toBe(true);
  });

  it('laid again round what changed is what it is laid whole', () => {
    const map = { w: 24, h: 24 },
      others = [
        { ...stone, x: 6.2, y: 6.4 },
        { ...stone, x: 15, y: 14 },
      ],
      part = blankRocks(map),
      all = blankRocks(map);
    layRocks(part, [stone, ...others]);
    layRocks(part, others, boxOf(part, stone.x, stone.y));
    layRocks(all, others);
    expect(part.pixels).toEqual(all.pixels);
  });

  it('comes once a round, running down the wind, and does not jump when the view moves', () => {
    const wind = { strength: 0.4, tile: { x: 0.6, y: 0.8 } },
      view = { x: 0, y: 0, w: 400, h: 300 };
    surge.blow(view, wind, 0);
    const was = surge.at(3, 4);
    surge.blow({ ...view, x: 900, y: -500 }, wind, 0);
    expect(surge.at(3, 4)).toBeCloseTo(was, 5);
    let struck = 0,
      last = surge.at(3, 4);
    const steps = 200,
      dt = (surge.round * 2.5) / steps;
    for (let n = 0; n < steps; n++) {
      surge.blow(view, wind, dt);
      const t = surge.at(3, 4);
      if (t < last) struck++;
      last = t;
    }
    expect(struck).toBeGreaterThanOrEqual(2);
    expect(struck).toBeLessThanOrEqual(3);
    // the same wave is at a point further down the wind later
    const t = surge.at(3, 4),
      later = surge.at(3 + 0.6, 4 + 0.8);
    expect((t - later + 1) % 1).toBeCloseTo(1 / LENGTH, 4);
  });
});

describe('the mouths of the rivers', () => {
  it('send their water out into the still water before them, and no farther than that', () => {
    for (const seed of [4242, 777, 31337]) {
      const map = generateMap(seed, { w: 96, h: 96 }),
        m = mouthsOf(map),
        at = (x: number, y: number) =>
          m.pixels[
            (Math.floor((y + 0.5) * MOUTH_RES) * m.width + Math.floor((x + 0.5) * MOUTH_RES)) * 4
          ];
      let mouths = 0,
        dry = 0;
      for (let y = 1; y < map.h - 1; y++)
        for (let x = 1; x < map.w - 1; x++) {
          const i = y * map.w + x;
          if (map.terrain[i] !== Terrain.Water || map.flowDir?.[i]) continue;
          const beside = [1, -1, map.w, -map.w].some(
            (d) => map.terrain[i + d] === Terrain.Water && map.flowDir?.[i + d],
          );
          if (beside) {
            mouths++;
            let most = 0;
            for (let v = Math.max(0, y - 3); v <= Math.min(map.h - 1, y + 3); v++)
              for (let u = Math.max(0, x - 3); u <= Math.min(map.w - 1, x + 3); u++)
                if (map.terrain[v * map.w + u] === Terrain.Water && !map.flowDir?.[v * map.w + u])
                  most = Math.max(most, at(u, v));
            expect(most, `${seed}: ${x}, ${y}`).toBeGreaterThan(80);
          } else if (at(x, y) === 0) dry++;
        }
      expect(mouths).toBeGreaterThan(0);
      expect(dry).toBeGreaterThan(0);
    }
  });
});
