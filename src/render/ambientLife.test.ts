import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld } from '../engine/iso';
import type { GameMap } from '../world/tiles';
import {
  ANIMAL_NIGHT_DIM,
  AmbientLife,
  MAX_ANIMALS,
  animalTint,
  coatOf,
  habitOf,
  lotOf,
  poseAt,
} from './ambientLife';
import { COATS } from '../art/animals';

describe('ambient life', () => {
  it('is derived from the structure and its salt alone, the same on every run', () => {
    for (const id of ['s1', 'farm-7', 'x'.repeat(40)])
      for (let salt = 0; salt < 20; salt++) {
        const a = lotOf(id, salt);
        expect(a).toBe(lotOf(id, salt));
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(1);
      }
    expect(lotOf('a', 1)).not.toBe(lotOf('b', 1));
  });

  it('keeps its counts small', () => {
    expect(MAX_ANIMALS).toBeLessThanOrEqual(40);
  });

  it('never stands an animal on track, a road, water or off the map, on any seed', () => {
    const atlas = {
      has: () => true,
      get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1, w: 14, h: 10 }),
    } as unknown as AtlasRegistry;
    for (let seed = 1; seed <= 12; seed++) {
      const W = 40,
        terrain = new Uint8Array(W * W),
        blocked = new Set<number>(),
        row = 8 + ((seed * 7) % 20),
        col = 5 + ((seed * 11) % 30),
        river = ((seed * 3) % 30) + 4;
      // a line of track, a road and a river, each somewhere else on each seed
      for (let i = 0; i < W; i++) {
        blocked.add(row * W + i);
        blocked.add(i * W + col);
        terrain[river * W + i] = 3;
      }
      const map = { w: W, h: W, seed, terrain } as unknown as GameMap;
      const life = new AmbientLife(atlas, new Container(), map, (x, y) => blocked.has(y * W + x));
      let animals = 0;
      for (let f = 0; f < 40; f++) {
        const id = `farm-${seed}-${f}`,
          at = tileToWorld(3 + ((f * 7 + seed) % 34), 3 + ((f * 5 + seed * 2) % 34)),
          body = new Sprite(Texture.EMPTY);
        body.position.set(at.x, at.y);
        life.place(id, body, 'structures/farm_1');
        for (const [x, y] of life.grazerTiles(id)) {
          animals++;
          expect(x >= 0 && y >= 0 && x < W && y < W).toBe(true);
          expect(blocked.has(y * W + x), id).toBe(false);
          expect(terrain[y * W + x], id).not.toBe(3);
        }
      }
      expect(animals).toBeGreaterThan(0);
    }
  });
});

describe('the herd', () => {
  const atlas = {
    has: () => true,
    get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1, w: 46, h: 31 }),
  } as unknown as AtlasRegistry;
  const open = () => {
    const W = 40;
    return { w: W, h: W, seed: 1, terrain: new Uint8Array(W * W) } as unknown as GameMap;
  };

  it('has coats and a way to face that depend on the id alone, and are not clones', () => {
    const seen = { coat: new Set<number>(), facing: new Set<string>(), habit: new Set<string>() };
    for (let f = 0; f < 60; f++)
      for (let k = 0; k < 5; k++) {
        const id = `farm-${f}`,
          kind = lotOf(id, 2 + k) < 0.55 ? 'sheep' : 'cow',
          a = coatOf(id, k, kind),
          b = coatOf(id, k, kind);
        expect(a).toEqual(b);
        expect(a.coat).toBeGreaterThanOrEqual(0);
        expect(a.coat).toBeLessThan(COATS[kind]);
        expect(habitOf(id, k)).toBe(habitOf(id, k));
        seen.coat.add(a.coat);
        seen.facing.add(a.facing);
        seen.habit.add(habitOf(id, k));
      }
    expect(seen.coat.size).toBe(Math.max(COATS.sheep, COATS.cow));
    expect([...seen.facing].sort()).toEqual(['l', 'r']);
    expect([...seen.habit].sort()).toEqual(['graze', 'lie', 'stand']);
  });

  it('moves its head in a cycle that is the same for the same time, and rests the ones that lie', () => {
    const grazed = new Set<string>();
    for (let t = 0; t < 120; t += 0.25) {
      expect(poseAt('graze', t, 0.3, 3, 77)).toBe(poseAt('graze', t, 0.3, 3, 77));
      expect(poseAt('lie', t, 0.3, 3, 77)).toBe('lie');
      expect(['up', 'flick']).toContain(poseAt('stand', t, 0.3, 3, 77));
      grazed.add(poseAt('graze', t, 0.3, 3, 77));
    }
    // head up, lowered, down, chewing, and now and then a flick of tail and ear
    expect([...grazed].sort()).toEqual(['chew', 'flick', 'graze', 'lower', 'up']);
  });

  it('dims by night in step, and not by day', () => {
    expect(animalTint(0)).toBe(0xffffff);
    expect(animalTint(-1)).toBe(0xffffff);
    let last = 255;
    for (let n = 0; n <= 1.0001; n += 0.05) {
      const v = animalTint(n) & 255;
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    expect(animalTint(1) & 255).toBeCloseTo(255 * ANIMAL_NIGHT_DIM, -0.5);
    expect(animalTint(7)).toBe(animalTint(1));
  });

  it('shows each animal at the building scale, not blown up, and tints it for the night', () => {
    const layer = new Container(),
      life = new AmbientLife(atlas, layer, open());
    for (const scale of [1, 2]) {
      const body = new Sprite(Texture.EMPTY);
      body.position.set(0, 600);
      body.scale.set(scale);
      life.place(`farm-s${scale}`, body, 'structures/farm_1');
    }
    const animals = layer.children as Sprite[];
    expect(animals.length).toBeGreaterThan(0);
    for (const s of animals) expect([1, 2]).toContain(s.scale.x);
    life.update(0.1, 1);
    for (const s of animals) expect(s.tint).toBe(animalTint(1));
    life.update(0.1, 0);
    for (const s of animals) expect(s.tint).toBe(0xffffff);
  });
});

describe('room under the caps', () => {
  // a texture for each kind of thing, so the sprites in the layer can be told apart
  const textures = { animals: new Texture(), people: new Texture(), fx: new Texture() };
  const atlas = {
    has: () => true,
    get: (key: string) => ({
      texture: textures[key.split('/')[0] as keyof typeof textures],
      anchorX: 0.5,
      anchorY: 1,
      w: 46,
      h: 31,
    }),
  } as unknown as AtlasRegistry;
  const W = 80,
    map = { w: W, h: W, seed: 1, terrain: new Uint8Array(W * W) } as unknown as GameMap;
  const make = () => {
    const layer = new Container();
    return { layer, life: new AmbientLife(atlas, layer, map) };
  };
  const bodyAt = (i: number) => {
    const at = tileToWorld(5 + (i % 10) * 7, 5 + Math.floor(i / 10) * 7),
      body = new Sprite(Texture.EMPTY);
    body.position.set(at.x, at.y);
    return body;
  };
  const farm = (life: AmbientLife, i: number, body = bodyAt(i)) =>
    life.place(`farm-${i}`, body, 'structures/farm_1');
  const station = (life: AmbientLife, i: number) =>
    life.place(`station-${i}`, bodyAt(50 + i), 'structures/station_1');
  const sprites = (layer: Container, kind: keyof typeof textures) =>
    (layer.children as Sprite[]).filter((s) => s.texture === textures[kind]);
  /** Where the animals of one farm are drawn, placed alone on an empty board. */
  const alone = (i: number) => {
    const { layer, life } = make();
    farm(life, i);
    return sprites(layer, 'animals').map((s) => [s.x, s.y, s.zIndex, s.scale.x]);
  };
  const shown = (layer: Container) =>
    sprites(layer, 'animals').map((s) => [s.x, s.y, s.zIndex, s.scale.x]);

  it('gives the room a removed farm frees to the farms the cap left short', () => {
    const { layer, life } = make();
    for (let i = 0; i < 14; i++) farm(life, i);
    expect(sprites(layer, 'animals').length).toBe(MAX_ANIMALS);
    expect(life.grazerTiles('farm-13')).toEqual([]);
    for (let i = 0; i < 5; i++) {
      life.remove(`farm-${i}`);
      expect(sprites(layer, 'animals').length).toBeLessThanOrEqual(MAX_ANIMALS);
    }
    expect(life.grazerTiles('farm-13').length).toBeGreaterThan(0);
  });

  it('draws a refilled farm as it would have been with room', () => {
    const { layer, life } = make();
    for (let i = 0; i < 11; i++) farm(life, i);
    for (let i = 0; i < 9; i++) life.remove(`farm-${i}`);
    // what is left is farm 9, then farm 10, which the cap had left empty
    const want = [...alone(9), ...alone(10)];
    expect(shown(layer).sort()).toEqual(want.sort());
  });

  it('refills in the order the farms were first placed', () => {
    const { life } = make();
    for (let i = 0; i < 20; i++) farm(life, i);
    const first = [...Array(20).keys()].find(
      (i) => life.grazerTiles(`farm-${i}`).length < alone(i).length,
    )!;
    life.remove('farm-0');
    expect(life.grazerTiles(`farm-${first}`).length).toBe(alone(first).length);
    expect(life.grazerTiles('farm-19')).toEqual([]);
  });

  it('gives a station the figures a removed one frees', () => {
    const { layer, life } = make();
    for (let i = 0; i < 20; i++) station(life, i);
    const before = sprites(layer, 'people').length;
    for (let i = 0; i < 8; i++) life.remove(`station-${i}`);
    // the twelve figures are all still there, among the stations that are left
    expect(before).toBe(12);
    expect(sprites(layer, 'people').length).toBe(12);
  });

  it('hands on the room of a farm that turns into something else', () => {
    const { life } = make();
    for (let i = 0; i < 14; i++) farm(life, i);
    for (let i = 0; i < 5; i++) life.place(`farm-${i}`, bodyAt(i), 'structures/mine_1');
    expect(life.grazerTiles('farm-13').length).toBeGreaterThan(0);
  });

  it('forgets a short farm whose body was destroyed', () => {
    const { life } = make(),
      gone = bodyAt(13);
    for (let i = 0; i < 13; i++) farm(life, i);
    farm(life, 13, gone);
    gone.destroy();
    for (let i = 0; i < 5; i++) life.remove(`farm-${i}`);
    expect(life.grazerTiles('farm-13')).toEqual([]);
  });

  it('counts exactly what is alive, through any run of placing and removing', () => {
    const { layer, life } = make(),
      counts = life as unknown as { animals: number; figures: number };
    for (let step = 0; step < 600; step++) {
      const i = Math.floor(lotOf('which', step) * 16),
        what = lotOf('what', step);
      if (what < 0.35) farm(life, i);
      else if (what < 0.6) station(life, i);
      else if (what < 0.8) life.remove(`farm-${i}`);
      else life.remove(`station-${i}`);
      expect(counts.animals).toBe(sprites(layer, 'animals').length);
      expect(counts.figures).toBe(sprites(layer, 'people').length);
      expect(counts.animals).toBeLessThanOrEqual(MAX_ANIMALS);
      expect(counts.figures).toBeLessThanOrEqual(12);
    }
  });
});
