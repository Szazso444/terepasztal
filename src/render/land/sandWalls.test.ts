import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain } from '../../world/tiles';
import { buildRelief, surfaceAlongRay } from '../terrainRelief';
import type { StoneSheet } from './laid';
import { SandWalls } from './sandWalls';

const IDS = [
  ...['up', 'down'].flatMap((way) => ['a', 'b', 'c'].map((n) => `face_${way}_${n}`)),
  ...['face_flat_a', 'face_flat_b', 'face_steep_up', 'face_steep_down'],
  ...['blocks', 'fall_l', 'fall_r', 'scree', 'stones', 'dark_boulders', 'dark_stones'],
  ...['left', 'cleft', 'run_r', 'run_l', 'leaning', 'boulders'].map((n) => `crag_${n}`),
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
function painted(
  seed: number,
  area: { x: number; y: number; w: number; h: number },
  cold = false,
  land = () => desert(seed),
) {
  const { map, relief } = land(),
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
    walls.edge.paint(i, j, bx + by + z / 16, z, bx + z / 32, by + z / 32, sand, 1);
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
              Y = p.Y - high * (1 - p.sunk) * (1 - v) + (p.lean + p.fall) * (X - p.X),
              // the sand lies over its back and up its foot
              back = p.back?.[Math.floor(X - p.from)] ?? -Infinity,
              foot = p.Y + (p.lean + p.fall) * (X - p.X) - 6;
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

/** A round hill, or a round hollow, in the middle of a desert of level 1. */
function round(seed: number, up: boolean) {
  const { map } = desert(seed);
  for (let y = 0; y < 48; y++)
    for (let x = 0; x < 48; x++)
      map.generatedLevel![y * 48 + x] = Math.hypot(x - 24, y - 24) < 6 ? (up ? 2 : 0) : 1;
  return { map, relief: buildRelief(map, new Set()) };
}

describe('the step of the sand', () => {
  const cases = [true, false].flatMap((up) => [false, true].map((cold) => [up, cold] as const));
  it.each(cases)(
    'is told on every side of a hill and of a hollow (hill %s, winter %s)',
    (up, cold) => {
      let told = 0,
        all = 0;
      const tones = { front: [] as number[], back: [] as number[] };
      for (const seed of [3, 8, 21]) {
        const { at } = painted(seed, { x: 12, y: 12, w: 24, h: 24 }, cold, () => round(seed, up));
        for (let turn = 0; turn < 72; turn++) {
          const a = (turn / 72) * 2 * Math.PI,
            // out from the middle on the map, as the picture shows it
            dx = Math.cos(a),
            dy = Math.sin(a);
          let dark = 255;
          for (let r = 3.5; r < 9; r += 0.02) {
            const own = at((dx - dy) * 32 * r, (48 + (dx + dy) * r) * 16 - 10);
            if (own) dark = Math.min(dark, own.sand);
          }
          all++;
          if (dark < 222) told++;
          const faces = (dx + dy) * (up ? 1 : -1);
          if (faces > 0.7) tones.front.push(dark);
          else if (faces < -0.9) tones.back.push(dark);
        }
      }
      expect(told / all).toBeGreaterThan(0.9);
      // and which side is the higher is told by it: a face is deeper than the shade behind a step
      const mean = (l: number[]) => l.reduce((s, v) => s + v, 0) / l.length;
      expect(mean(tones.front)).toBeLessThan(mean(tones.back) - 15);
    },
  );
});
