import { describe, it, expect } from 'vitest';
import { emptyMap, generateMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { buildRelief, reliefHeight } from './terrainRelief';
import { BASE_HIDDEN, hiddenBy, ledgeAt, RockFaces, tuftShows, type RockSample } from './cliffFace';
import { onWall, scatterFor, type ScatterContext } from './scatter';
import { levelAt } from '../world/elevation';

/** A 40 x 40 map whose level climbs in steps of four along x: 0 below x = 12, then 4, 8, 12, 12... */
function stair(rise = 4) {
  const map = emptyMap(7412, 40, 40);
  const levels = new Uint8Array(40 * 40);
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 40; x++) {
      const k = Math.max(0, Math.min(3, x - 11));
      levels[y * 40 + x] = k * rise;
      if (k) map.terrain[y * 40 + x] = Terrain.Mountain;
    }
  map.generatedLevel = levels;
  return map;
}

describe('the level treads of a rock wall', () => {
  it('counts the tread between two banks that keep climbing as wall, and no other flat ground', () => {
    const map = stair(),
      relief = buildRelief(map, new Set());
    // tile 13 stands at level 8 between a bank up from 4 and a bank up to 12: flat, but in the wall
    expect(reliefHeight(map, relief, 13, 20)).toBeCloseTo(8 * relief.style.step, 5);
    expect(reliefHeight(map, relief, 13.05, 20)).toBeCloseTo(8 * relief.style.step, 5);
    expect(ledgeAt(map, relief, 13, 20)).toBeGreaterThan(0.9);
    // the plain below the wall, the top of it, and the foot of the first bank are not
    expect(ledgeAt(map, relief, 5, 20)).toBe(0);
    expect(ledgeAt(map, relief, 20, 20)).toBe(0);
    expect(ledgeAt(map, relief, 11, 20)).toBe(0);
    // the same wall seen along y is the same wall
    const flipped = emptyMap(7412, 40, 40),
      levels = new Uint8Array(40 * 40);
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 40; x++) levels[y * 40 + x] = Math.max(0, Math.min(3, y - 11)) * 4;
    flipped.generatedLevel = levels;
    const r2 = buildRelief(flipped, new Set());
    expect(ledgeAt(flipped, r2, 20, 13)).toBeGreaterThan(0.9);
  });

  it('keeps no grass tuft on a bank, on a ledge in the wall or on ground a bank hides', () => {
    const map = stair(),
      relief = buildRelief(map, new Set());
    // open ground away from the wall
    expect(tuftShows(map, relief, 5, 20)).toBe(true);
    // the top of the wall is level ground in view
    expect(tuftShows(map, relief, 20, 20)).toBe(true);
    // the bank between tiles 11 and 12, and the tread inside the wall
    expect(tuftShows(map, relief, 11.5, 20)).toBe(false);
    expect(tuftShows(map, relief, 13, 20)).toBe(false);
    // ground at the wall's foot: the bank rises in front of it, nearer the camera, and hides it
    expect(tuftShows(map, relief, 11, 20)).toBe(false);
    expect(tuftShows(map, relief, 10.6, 20)).toBe(false);
  });
});

describe('scatter and walls', () => {
  const free: ScatterContext = { occupied: () => false, city: () => false, steep: () => true };
  it('puts nothing on a tile whose side neighbour is more than a level above or below it', () => {
    let walls = 0,
      near = 0;
    for (const seed of [4242, 1494166033, 7412]) {
      const map = generateMap(seed, { w: 96, h: 96 });
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          const here = levelAt(map, x, y),
            steep = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([dx, dy]) => Math.abs(levelAt(map, x + dx, y + dy) - here) > 1);
          expect(onWall(map, x, y)).toBe(steep);
          if (steep) {
            walls++;
            expect(scatterFor(map, x, y, free)).toEqual([]);
          } else if (scatterFor(map, x, y, free).length) near++;
        }
    }
    // the rule is tested on real walls, and scatter still grows elsewhere
    expect(walls).toBeGreaterThan(50);
    expect(near).toBeGreaterThan(50);
  }, 30_000);
});

describe('the ground a tree stands on', () => {
  it('is in view on open ground and on a level top, and hidden at the foot of a high wall', () => {
    const map = stair(),
      relief = buildRelief(map, new Set());
    // the camera looks from the low side (x, y grow towards it): a wall rising along x hides what lies
    // just behind its crest, not its foot, so look for the hidden ground up the bank, behind the lip
    expect(hiddenBy(map, relief, 5, 20)).toBeLessThan(BASE_HIDDEN);
    expect(hiddenBy(map, relief, 20, 20)).toBeLessThan(BASE_HIDDEN);
    let worst = 0;
    for (let x = 9; x < 15; x += 0.1) worst = Math.max(worst, hiddenBy(map, relief, x, 20));
    expect(worst).toBeGreaterThan(BASE_HIDDEN);
  });
});

/** A 24 x 24 map of the given ground, at level `at(x, y)`. */
function stepped(terrain: number, at: (x: number, y: number) => number) {
  const map = emptyMap(7412, 24, 24);
  const levels = new Uint8Array(24 * 24);
  for (let y = 0; y < 24; y++)
    for (let x = 0; x < 24; x++) {
      levels[y * 24 + x] = at(x, y);
      map.terrain[y * 24 + x] = terrain;
    }
  map.generatedLevel = levels;
  return map;
}

/** The rock and its light at each point of a line along x through row `y`, `step` tiles apart. */
function along(map: ReturnType<typeof stepped>, x0: number, x1: number, y = 12, step = 1 / 64) {
  const rocks = new RockFaces(map, buildRelief(map, new Set()));
  const out: (RockSample & { x: number })[] = [];
  for (let x = x0; x <= x1; x += step) {
    const s: RockSample = { rock: 0, light: 1, edge: -1 };
    rocks.sample(x, y, x, y, s);
    out.push({ x, ...s });
  }
  return out;
}

const share = (points: RockSample[], test: (rock: number) => boolean) =>
  points.filter((p) => test(p.rock)).length / points.length;

describe('where the terraces show rock', () => {
  it('makes a two-level step of a hill a solid face between clean ground', () => {
    const map = stepped(Terrain.Hill, (x) => (x < 12 ? 0 : 2));
    // the middle of the bank, over many rows so the ragged outline averages out
    for (let y = 4; y < 20; y++)
      for (const p of along(map, 11.4, 11.6, y)) expect(p.rock, `bank ${p.x},${y}`).toBe(1);
    for (let y = 4; y < 20; y++)
      for (const p of [...along(map, 9, 10.7, y), ...along(map, 12.3, 14, y)])
        expect(p.rock, `plateau ${p.x},${y}`).toBe(0);
  });

  it('leaves a one-level bank of a hill grass, and makes one of a mountain rock', () => {
    const one = (x: number) => (x < 12 ? 0 : 1);
    for (let y = 4; y < 20; y++) {
      for (const p of along(stepped(Terrain.Hill, one), 9, 14, y)) expect(p.rock).toBe(0);
      expect(along(stepped(Terrain.Mountain, one), 11.45, 11.55, y)[0].rock).toBe(1);
    }
  });

  it('is rock or ground, hardly ever a half-clear wash', () => {
    const map = stepped(Terrain.Mountain, (x, y) => Math.min(8, Math.floor((x + y) / 4)));
    const points = [6, 9, 12, 15].flatMap((y) => along(map, 3, 20, y));
    expect(share(points, (r) => r > 0.1 && r < 0.9)).toBeLessThan(0.08);
  });

  it('is rock all over a wide ledge inside a mountain wall, with no green patch on it', () => {
    // two tiles of level treads at 2 between a wall up from 0 and a wall up to 4
    const map = stepped(Terrain.Mountain, (x) => (x < 10 ? 0 : x < 12 ? 2 : 4));
    for (let y = 4; y < 20; y++)
      for (const p of along(map, 9.6, 11.4, y)) expect(p.rock, `${p.x},${y}`).toBeGreaterThan(0.9);
  });

  it('turns a face falling to +x away from the light and one falling to +y into it', () => {
    const east = along(
      stepped(Terrain.Hill, (x) => (x < 12 ? 2 : 0)),
      11.45,
      11.55,
    );
    const south = stepped(Terrain.Hill, (_, y) => (y < 12 ? 2 : 0));
    const rocks = new RockFaces(south, buildRelief(south, new Set()));
    const s: RockSample = { rock: 0, light: 1, edge: -1 };
    rocks.sample(8, 11.5, 8, 11.5, s);
    for (const p of east) expect(p.light).toBeLessThan(0.95);
    expect(s.light).toBeGreaterThan(1.02);
  });

  it('shades the rim of a drop turned from the camera, which would else draw a bright line', () => {
    // ground rising two levels toward +x falls away from the camera
    const rise = stepped(Terrain.Hill, (x) => (x < 12 ? 0 : 2)),
      away = along(rise, 9, 15).filter((p) => p.rock > 0.9);
    expect(away.length).toBeGreaterThan(5);
    for (const p of away) expect(p.light).toBeLessThanOrEqual(1);
    expect(Math.min(...away.map((p) => p.light))).toBeLessThan(0.85);
  });

  it('changes by degrees from point to point, with no seam where faces meet', () => {
    // a corner of a wall: faces to +x and to +y, and the diagonal where one takes over
    const map = stepped(Terrain.Hill, (x, y) => (x < 12 && y < 12 ? 4 : 0));
    const rocks = new RockFaces(map, buildRelief(map, new Set()));
    const at = (x: number, y: number) => {
      const s: RockSample = { rock: 0, light: 1, edge: -1 };
      rocks.sample(x, y, x, y, s);
      return s;
    };
    const d = 1 / 256;
    let worstRock = 0,
      worstLight = 0;
    for (let y = 10.2; y < 12.2; y += 1 / 32)
      for (let x = 10.2; x < 12.2; x += 1 / 32)
        for (const [dx, dy] of [
          [d, 0],
          [0, d],
        ]) {
          const a = at(x, y),
            b = at(x + dx, y + dy);
          worstRock = Math.max(worstRock, Math.abs(a.rock - b.rock));
          worstLight = Math.max(worstLight, Math.abs(a.light - b.light));
        }
    expect(worstRock).toBeLessThan(0.2);
    expect(worstLight).toBeLessThan(0.12);
  });
});

describe('the outline of a face', () => {
  /** Where, along +x from the middle of a bank at `x0`, the rock gives out on the plateau side. */
  const rimAt = (map: ReturnType<typeof stepped>, y: number, x0: number, past: number) => {
    const rocks = new RockFaces(map, buildRelief(map, new Set())),
      s: RockSample = { rock: 0, light: 1, edge: -1 };
    for (let x = x0; x < x0 + past; x += 1 / 64) {
      rocks.sample(x, y, x, y, s);
      if (s.rock < 0.5) return x;
    }
    return x0 + past;
  };

  it('wanders along a long straight wall, over a tile or two, so no ruler line is left', () => {
    const map = stepped(Terrain.Hill, (x) => (x < 12 ? 2 : 0));
    // the wall falls to +x at x = 11.5; rows over 18 tiles of it
    const rims: number[] = [];
    for (let y = 3; y < 21; y += 1 / 4) rims.push(rimAt(map, y, 11.5, 1));
    expect(Math.max(...rims) - Math.min(...rims)).toBeGreaterThan(0.3);
    // slowly, not as a saw: neighbouring rows, a quarter tile apart, stay close
    let step = 0;
    for (let i = 1; i < rims.length; i++) step = Math.max(step, Math.abs(rims[i] - rims[i - 1]));
    expect(step).toBeLessThan(0.3);
  });

  it('keeps the middle of every face rock whatever its outline does', () => {
    for (const terrain of [Terrain.Hill, Terrain.Mountain]) {
      const map = stepped(terrain, (x) => (x < 12 ? 4 : 0));
      for (let y = 3; y < 21; y += 1 / 8)
        for (const p of along(map, 11.46, 11.54, y, 1 / 32)) expect(p.rock, `${p.x},${y}`).toBe(1);
    }
  });

  it('says how far inside the rock a point is: negative outside it, positive well inside', () => {
    const map = stepped(Terrain.Hill, (x) => (x < 12 ? 2 : 0));
    const rocks = new RockFaces(map, buildRelief(map, new Set())),
      s: RockSample = { rock: 0, light: 1, edge: -1 };
    for (let y = 4; y < 20; y += 0.5) {
      rocks.sample(11.5, y, 11.5, y, s);
      expect(s.edge, `bank ${y}`).toBeGreaterThan(0);
      rocks.sample(8, y, 8, y, s);
      expect(s.edge, `plain ${y}`).toBeLessThan(0);
      rocks.sample(15, y, 15, y, s);
      expect(s.edge, `foot ${y}`).toBeLessThan(0);
    }
    // it agrees with the rock itself: where the rock shows, the outline is inside it
    const rim = rimAt(map, 12.5, 11.5, 1);
    rocks.sample(rim - 0.03, 12.5, rim - 0.03, 12.5, s);
    expect(s.edge).toBeGreaterThan(-0.1);
    rocks.sample(rim + 0.1, 12.5, rim + 0.1, 12.5, s);
    expect(s.edge).toBeLessThan(0.1);
  });

  it('is the same every time it is asked, and for every copy of the map', () => {
    const map = stepped(Terrain.Hill, (x) => (x < 12 ? 2 : 0));
    const a = along(map, 10.5, 13.5, 9, 1 / 16),
      b = along(map, 10.5, 13.5, 9, 1 / 16);
    expect(a).toEqual(b);
  });

  it('thins a one-level face of loose rock into outcrops, with gaps of grass between them', () => {
    // a one-level bank between rock tiles is a low face; between mountain tiles it is never thinned
    const low = stepped(Terrain.Rock, (x) => (x < 12 ? 1 : 0)),
      rocks = new RockFaces(low, buildRelief(low, new Set())),
      s: RockSample = { rock: 0, light: 1, edge: -1 };
    let rows = 0,
      shown = 0;
    for (let y = 2; y < 22; y += 1 / 8) {
      rocks.sample(11.5, y, 11.5, y, s);
      rows++;
      if (s.rock > 0.5) shown++;
    }
    expect(shown / rows).toBeGreaterThan(0.25);
    expect(shown / rows).toBeLessThan(0.95);
  });
});
