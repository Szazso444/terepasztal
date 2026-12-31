import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain } from '../../world/tiles';
import { buildRelief, surfaceAlongRay } from '../terrainRelief';
import type { StoneSheet } from './laid';
import { SandWalls } from './sandWalls';

const IDS = [
  ...['crag_left', 'crag_run_l', 'crag_run_r', 'crag_leaning', 'crag_cleft', 'crag_boulders'],
  ...['ledge_mound', 'dark_boulders', 'dark_stones', 'rubble'],
];
/** Every piece is one solid block, so that whatever is missing of it has been cut. */
const sheet: StoneSheet = {
  data: new Uint8ClampedArray(96 * 72 * 4).fill(255),
  width: 96,
  resolution: 1,
  frames: Object.fromEntries(IDS.map((id) => [id, { x: 0, y: 0, w: 96, h: 72, ax: 48, ay: 60 }])),
};
/** A sand desert of terraces with bays and noses. */
function desert(seed: number) {
  const map = emptyMap(seed, 48, 48);
  map.terrain.fill(Terrain.Sand);
  map.biome.fill(Biome.Desert);
  map.climate = new Uint8Array(48 * 48).fill(Biome.Desert);
  map.generatedLevel = new Uint8Array(48 * 48);
  for (let y = 0; y < 48; y++)
    for (let x = 0; x < 48; x++) {
      const far = x + y + 3 * Math.sin((x - y) / 3.1 + seed);
      map.generatedLevel[y * 48 + x] = far < 40 ? 2 : far < 52 ? 1 : 0;
    }
  return { map, relief: buildRelief(map, new Set()) };
}
function painted(seed: number, area: { x: number; y: number; w: number; h: number }, cold = false) {
  const { map, relief } = desert(seed),
    { x, y, w, h } = area,
    pic = {
      ...{ left: (x - y - h) * 32 - 4, top: (x + y - 1) * 16 - 101, scale: 1 },
      ...{ width: (w + h) * 32 + 8, height: (w + h) * 16 + 108 },
    },
    walls = new SandWalls();
  walls.sheet = sheet;
  walls.begin(map, relief, area, pic, () => true, cold);
  /** What the walls make of white ground at a point of the picture, by the ground that is seen there. */
  const at = (X: number, Y: number) => {
    const i = Math.floor(X - pic.left),
      j = Math.floor(Y - pic.top);
    if (i < 0 || j < 0 || i >= pic.width || j >= pic.height) return null;
    const bx = (pic.left + i + 0.5) / 64 + (pic.top + j + 0.5) / 32,
      by = (pic.top + j + 0.5) / 32 - (pic.left + i + 0.5) / 64,
      z = surfaceAlongRay(map, relief, bx, by, 6),
      rock = [0, 0, 0],
      sand = [255, 255, 255];
    walls.over(j * pic.width + i, bx + by + z / 16, z, rock, 1);
    walls.slideOver(j * pic.width + i, bx + by + z / 16, z, sand, 1);
    return { tx: bx + z / 32, ty: by + z / 32, rock: rock[0], sand: sand[0] };
  };
  return { walls, at };
}

describe('the rock in the steps of the sand', () => {
  it('is never cut, whatever tile or chunk its outline crosses', () => {
    let seen = 0;
    for (const seed of [3, 8, 21, 40]) {
      const whole = painted(seed, { x: 12, y: 12, w: 24, h: 24 }),
        parts = [12, 20, 28].flatMap((y) =>
          [12, 20, 28].map((x) => ({ x, y, ...painted(seed, { x, y, w: 8, h: 8 }) })),
        );
      for (const p of whole.walls.pieces) {
        const wide = 96 * p.size,
          high = 72 * p.size;
        for (let u = 0.04; u < 0.97; u += 0.04)
          for (let v = 0.45; v < 0.8; v += 0.08) {
            const X = p.X + (u - 0.5) * wide,
              Y = p.Y - high * (1 - p.sunk) * (1 - v) + p.lean * (X - p.X),
              // the sand lies over its back and up its foot
              back = p.back?.[Math.floor(X - p.from)] ?? -Infinity,
              foot = p.Y + p.lean * (X - p.X) - 6;
            if (Y < back + 2 || Y > foot) continue;
            const own = whole.at(X, Y);
            if (!own) continue;
            expect(own.rock, `${seed} ${p.id} ${X},${Y}`).toBeGreaterThan(120);
            seen++;
            // and the chunk that point is on has it too, the same
            const part = parts.find(
              (q) => own.tx >= q.x && own.tx < q.x + 7.5 && own.ty >= q.y && own.ty < q.y + 7.5,
            );
            if (part) expect(part.at(X, Y)!.rock).toBeCloseTo(own.rock, 0);
          }
      }
    }
    expect(seen).toBeGreaterThan(500);
  });
});

describe('the slide under a crest', () => {
  it.each([false, true])(
    'tells the step along all of it, no two stretches alike (winter: %s)',
    (cold) => {
      const { at } = painted(8, { x: 12, y: 12, w: 24, h: 24 }, cold),
        reach: number[] = [];
      let columns = 0,
        told = 0;
      for (let X = -300; X < 300; X += 3) {
        let dark = 255,
          run = 0;
        for (let Y = 420; Y < 900; Y++) {
          const own = at(X, Y);
          if (!own || own.tx < 14 || own.ty < 14 || own.tx > 34 || own.ty > 34) continue;
          dark = Math.min(dark, own.sand);
          if (own.sand < 246) run++;
        }
        if (!run) continue;
        columns++;
        if (dark < 235) told++;
        reach.push(run);
      }
      expect(columns).toBeGreaterThan(60);
      expect(told / columns).toBeGreaterThan(0.95);
      expect(Math.max(...reach)).toBeGreaterThan(2 * Math.min(...reach));
    },
  );
});
