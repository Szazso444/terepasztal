import { readFileSync } from 'node:fs';
import { Matrix } from 'pixi.js';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import atlas from '../../../public/assets/land_mesa.json';
import { levelAt } from '../../world/elevation';
import { generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { BankContext } from '../riverBank';
import { coatOf } from '../seasonCoat';
import { cloudAt } from './dustDrift';
import { mesaPicture, mixTint, redStone, stoneTint } from './mesaProps';
import { atFoot, inMesa, inWash, lushAt, wallsBehind, washBeside } from './mesaLush';
import { mesaSnow } from './mesaSnow';
import { minesIn } from './mesaSites';
import { MESA_SITES } from './places/mesa';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { stripOf } from '../cutout';
import { lonely, placeAt, placesFor, tiedToTile } from './places';
import { wheelMatrix } from './windWheel';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };

describe('what stands in the red country', () => {
  const map = generateMap(777, { w: 160, h: 160 }),
    red: [number, number][] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++)
      if (climateAtIndex(map, y * map.w + x) === Biome.Mesa) red.push([x, y]);

  it('shows none of the grey stones, dead trees or small cacti of the other lands', () => {
    expect(red.length).toBeGreaterThan(300);
    for (const [x, y] of red) {
      for (const p of map.props.get(y * map.w + x) ?? []) {
        if (!['cactus', 'boulder', 'rock', 'deadtree', 'dryshrub'].includes(p.kind)) continue;
        expect(atlas.frames, p.kind).toHaveProperty([mesaPicture(map, x, y, p)!.key]);
      }
      for (const p of placesFor(map, x, y, open))
        expect(p.id).toMatch(/^(land_mesa|dressing|isle)\//);
    }
  });

  it('takes hoar and no autumn, and the little snow in the shade is there in winter alone', () => {
    for (const key of Object.keys(atlas.frames))
      expect(['none', 'rime', 'stone', 'winter'], key).toContain(coatOf(key));
    expect(coatOf('land_mesa/snow_lee_a')).toBe('winter');
    // the stones are no whiter than the ground beside them
    expect(coatOf('land_mesa/blocks_a')).toBe('rime');
    expect(coatOf('land_mesa/adit_x')).toBe('rime');
  });

  it('has pieces of snow only in the lee of something', () => {
    let lee = 0;
    for (const [x, y] of red) {
      const here = placesFor(map, x, y, open);
      for (const p of here) {
        if (!/snow_/.test(p.id)) continue;
        lee++;
        expect(p.flat).toBe(true);
        expect(here.some((q) => !q.flat && Math.hypot(q.x - p.x, q.y - p.y) < 0.4)).toBe(true);
      }
    }
    expect(lee).toBeGreaterThan(10);
  });

  it('lays the snow of its ground at shaded walls and on terraces, next to none on open floor', () => {
    const relief = buildRelief(map, new Set()),
      sum = { shade: [0, 0], table: [0, 0], floor: [0, 0] };
    for (const [x, y] of red) {
      if (x < 3 || y < 3 || x > map.w - 4 || y > map.h - 4) continue;
      const up = levelAt(map, x, y),
        near = [-2, -1, 0, 1, 2].flatMap((a) =>
          [-2, -1, 0, 1, 2].map((b) => levelAt(map, x + a, y + b) - up),
        ),
        kind =
          levelAt(map, x - 1, y) > up + 1
            ? 'shade'
            : near.some((l) => l !== 0)
              ? null
              : up > 0
                ? 'table'
                : 'floor';
      if (!kind) continue;
      for (const [a, b] of [
        [-0.2, 0],
        [0.2, 0.2],
        [0, -0.3],
      ]) {
        const z = reliefHeight(map, relief, x + a, y + b),
          much = mesaSnow(map, relief, x + a, y + b, z, 0);
        expect(much).toBeGreaterThanOrEqual(0);
        expect(much).toBeLessThan(0.95);
        sum[kind][0] += much;
        sum[kind][1]++;
      }
    }
    const [shade, table, floor] = [sum.shade, sum.table, sum.floor].map(([m, n]) => {
      expect(n).toBeGreaterThan(20);
      return m / n;
    });
    expect(shade).toBeGreaterThan(0.15);
    expect(shade).toBeGreaterThan(3 * table);
    expect(floor).toBeLessThan(0.02);
  });

  it('lets no cactus of a drift stand before a juniper, nor the other way round', () => {
    const tall: { x: number; y: number; id: string }[] = [];
    for (const [x, y] of red)
      for (const p of placesFor(map, x, y, open))
        if (/saguaro|juniper/.test(p.id) && !p.shadow && near(x, y, p) === 0) tall.push(p);
    let covered = 0,
      pairs = 0;
    for (const p of tall)
      for (const q of tall) {
        if (/saguaro/.test(p.id) === /saguaro/.test(q.id)) continue;
        pairs++;
        const across = Math.abs(p.x - p.y - q.x + q.y),
          deep = p.x + p.y - q.x - q.y;
        if (across < 0.4 && deep > 0 && deep < 2) covered++;
      }
    expect(pairs).toBeGreaterThan(20);
    expect(covered).toBe(0);
  });

  it('keeps every cactus off the water', () => {
    for (const [x, y] of red) {
      const wet = [-1, 0, 1].some((a) =>
        [-1, 0, 1].some((b) => map.terrain[(y + b) * map.w + x + a] === Terrain.Water),
      );
      if (!wet) continue;
      for (const p of placesFor(map, x, y, open))
        if (near(x, y, p) === 0) expect(p.id).not.toMatch(/saguaro/);
      for (const p of map.props.get(y * map.w + x) ?? [])
        if (p.kind === 'cactus' && map.terrain[y * map.w + x] === Terrain.Sand)
          expect(lonely(map, x, y, p)).toBe(true);
    }
  });

  it('sets its places in its own country alone', () => {
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        const i = y * map.w + x;
        if (climateAtIndex(map, i) === Biome.Mesa) continue;
        for (const p of placesFor(map, x, y, open))
          if (!p.shadow) expect(p.id).not.toMatch(/^land_mesa/);
      }
  });

  it('leaves the props of every other land as they are', () => {
    for (const [i, list] of map.props)
      if (climateAtIndex(map, i) !== Biome.Mesa)
        for (const p of list) expect(mesaPicture(map, i % map.w, (i / map.w) | 0, p)).toBeNull();
  });

  it('gives a prop its shadow where the prop shows, and none where it does not', () => {
    for (const [x, y] of red) {
      const shown = (map.props.get(y * map.w + x) ?? []).filter(
          (p) => !lonely(map, x, y, p) && mesaPicture(map, x, y, p),
        ),
        shadows = placesFor(map, x, y, open).filter((p) => p.shadow);
      if (shadows.length) expect(shadows.length).toBe(shown.length);
    }
  });

  it('puts nothing tall in front of a track, and no broad thicket beside one', () => {
    const tall = /hoodoo|tower|arch|rockfall|windpump|adit|wagon|juniper|blocks/;
    let seen = 0;
    for (const [x, y] of red) {
      const here = placesFor(map, x, y, open).filter((p) => !p.shadow);
      if (!here.some((p) => tall.test(p.id) || /sage|prickly|yucca/.test(p.id))) continue;
      seen++;
      const built = { ...open, occupied: (a: number, b: number) => a === x - 1 && b === y },
        left = placesFor(map, x, y, built).filter((p) => !p.shadow && !p.flat);
      expect(left.some((p) => tall.test(p.id))).toBe(false);
      const own = placeAt(map, x, y) ?? [];
      expect(
        left.some(
          (p) => /sage|prickly|yucca/.test(p.id) && !p.flat && !own.length && near(x, y, p) === 0,
        ),
      ).toBe(false);
      const far = { ...open, occupied: (a: number, b: number) => a === x - 2 && b === y - 1 };
      expect(placesFor(map, x, y, far).some((p) => /hoodoo|towers|arch|water/.test(p.id))).toBe(
        false,
      );
    }
    expect(seen).toBeGreaterThan(20);
  });
  /** How many pieces of places round (x, y) are the piece `p`. */
  function near(x: number, y: number, p: { id: string; x: number; y: number }) {
    let n = 0;
    // near the red country's rim the next tiles are another land's
    if (!inMesa(map, x, y)) return 1;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        if (inMesa(map, x + dx, y + dy))
          n += (placeAt(map, x + dx, y + dy) ?? []).filter(
            (q) => q.x === p.x && q.y === p.y,
          ).length;
    return n;
  }

  it('has only low things in the bed of a dry wash, and no cactus or tree on its rim', () => {
    let beds = 0,
      rims = 0;
    for (const [x, y] of red) {
      const bed = inWash(map, x, y);
      if (!bed && !washBeside(map, x, y)) continue;
      if (bed) beds++;
      else rims++;
      const own = (placeAt(map, x, y) ?? []).length;
      for (const p of placesFor(map, x, y, open)) {
        if (bed) expect(p.id).toMatch(/isle\/(trunk|sticks)|tuft_|snow_/);
        else if (!own && near(x, y, p) === 0) expect(p.id).not.toMatch(/saguaro|juniper/);
      }
      if (bed)
        for (const p of map.props.get(y * map.w + x) ?? []) expect(lonely(map, x, y, p)).toBe(true);
    }
    expect(beds).toBeGreaterThan(5);
    expect(rims).toBeGreaterThan(5);
  });

  it('grows thick at walls and water and leaves most of the country bare', () => {
    const on = (list: [number, number][]) =>
      list.filter(([x, y]) =>
        placesFor(map, x, y, open).some((p) =>
          /sage|prickly|yucca|agave|juniper|saguaro/.test(p.id),
        ),
      ).length / list.length;
    const sand = red.filter(([x, y]) => map.terrain[y * map.w + x] === Terrain.Sand),
      foot = sand.filter(([x, y]) => atFoot(map, x, y)),
      off = sand.filter(([x, y]) => lushAt(map, x, y) === 0);
    expect(off.length / sand.length).toBeGreaterThan(0.5);
    // a loose group of the plain here and there
    expect(on(off)).toBeLessThan(0.03);
    expect(on(foot)).toBeGreaterThan(on(sand));
  });

  it('never sets the same thicket on two tiles side by side', () => {
    for (const [x, y] of red) {
      const ids = (a: number, b: number) =>
          placesFor(map, a, b, open)
            .filter(
              (p) =>
                /sage|prickly|yucca|agave|barrel|ocotillo/.test(p.id) &&
                near(a, b, p) === 0 &&
                !p.shadow,
            )
            .map((p) => p.id),
        mine = ids(x, y);
      if (!mine.length || map.props.get(y * map.w + x)?.length) continue;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ]) {
        if (map.props.get((y + dy) * map.w + x + dx)?.length) continue;
        const scrub = (l: string[]) =>
          l.filter((q) => /sage|prickly|yucca|agave|barrel|ocotillo/.test(q));
        for (const id of scrub(ids(x + dx, y + dy))) expect(scrub(mine)).not.toContain(id);
      }
    }
  });

  it('has a mine only in the foot of a wall, and one of a kind to a square of country', () => {
    let mines = 0;
    for (const seed of [777, 181, 387]) {
      const m = seed === 777 ? map : generateMap(seed, { w: 160, h: 160 }),
        count = new Map<string, number>();
      for (let y = 0; y < m.h; y++)
        for (let x = 0; x < m.w; x++)
          for (const p of placeAt(m, x, y) ?? []) {
            if (/\/adit_/.test(p.id)) {
              mines++;
              expect(atFoot(m, x, y)).toBe(true);
              expect(placesFor(m, x, y, open).some((q) => q.id === p.id)).toBe(true);
            }
            if (
              !/\/(adit_.|water_tower|wagon_wreck|camp|hoodoos|towers_.|pole_stub|rock_arch)$/.test(
                p.id,
              )
            )
              continue;
            if (climateAtIndex(m, y * m.w + x) !== Biome.Mesa) continue;
            const key = `${p.id} ${x >> 5} ${y >> 5}`;
            count.set(key, (count.get(key) ?? 0) + 1);
          }
      for (const [key, n] of count) expect(n, key).toBe(1);
    }
    expect(mines).toBeGreaterThan(0);
  });

  it('tells who draws the cliffs where a mine is, and gives the mine room for its track', () => {
    // not the file's own map: since the canyons seed 777 holds no mine at this size, 387 does
    const mined = generateMap(387, { w: 160, h: 160 }),
      found = minesIn(mined, MESA_SITES, 0, 0, mined.w, mined.h);
    expect(found.length).toBeGreaterThan(0);
    for (const { x, y, turned } of found) {
      const back = wallsBehind(mined, x, y);
      expect(turned ? back.x : back.y).toBe(true);
      const ahead = {
        ...open,
        occupied: (a: number, b: number) =>
          turned ? a === x + 1 && b === y : a === x && b === y + 1,
      };
      expect(placesFor(mined, x, y, ahead).some((p) => /adit/.test(p.id))).toBe(false);
    }
  });

  it('draws every picture whole, along its outline', () => {
    const png = PNG.sync.read(readFileSync('public/assets/land_mesa.png'));
    type Frame = { x: number; y: number; w: number; h: number; cut?: number[] };
    for (const [key, f] of Object.entries(atlas.frames as Record<string, Frame>)) {
      if (!f.cut) continue;
      const { positions } = stripOf(f.cut, f.w, f.h, 0, 0),
        bands = f.cut.length / 2;
      for (let y = 0; y < f.h; y++) {
        const v = ((y + 0.5) / f.h) * bands,
          j = Math.min(bands - 1, Math.floor(v)),
          at = (q: number) =>
            positions[j * 4 + q] * (1 - v + j) + positions[j * 4 + 4 + q] * (v - j);
        for (let x = 0; x < f.w; x++)
          if (png.data[((f.y + y) * png.width + f.x + x) * 4 + 3])
            if (x < at(0) || x + 1 > at(2)) throw Error(`${key}: ${x},${y} is cut off`);
      }
    }
  });

  it('strings a line of poles one way, and a wire gives way to what is built under it', () => {
    let wires = 0;
    for (const seed of [387, 181]) {
      const land = generateMap(seed, { w: 160, h: 160 });
      for (let y = 0; y < land.h; y++)
        for (let x = 0; x < land.w; x++)
          for (const p of placeAt(land, x, y) ?? []) {
            if (!p.needs) continue;
            wires++;
            expect(
              placesFor(land, Math.round(p.x), Math.round(p.y), open).some((q) => q.id === p.id),
              `${p.id} ${x},${y}`,
            ).toBe(true);
            for (const n of p.needs) {
              const a = n % land.w,
                b = Math.floor(n / land.w);
              expect(tiedToTile(land, a, b)).toContain(y * land.w + x);
              const built = { ...open, occupied: (c: number, d: number) => c === a && d === b };
              expect(placesFor(land, x, y, built).some((q) => q.id === p.id)).toBe(false);
            }
          }
    }
    expect(wires).toBeGreaterThan(1);
  });

  it('turns grey bank stones red here and nowhere else, the wet ones by their tint alone', () => {
    const [x, y] = red[0],
      other = [...Array(map.w * map.h).keys()].find((i) => climateAtIndex(map, i) !== Biome.Mesa)!,
      ox = other % map.w,
      oy = Math.floor(other / map.w);
    expect(redStone(map, { id: 'rock_m', x, y, foam: false }).id).toMatch(/^land_mesa\/red_/);
    expect(redStone(map, { id: 'rock_m', x, y, foam: true }).id).toBe('rock_m');
    expect(stoneTint(map, x, y, 'rock_m')).not.toBe(0xffffff);
    expect(stoneTint(map, x, y, 'reed_grass')).toBe(0xffffff);
    expect(redStone(map, { id: 'rock_m', x: ox, y: oy, foam: false }).id).toBe('rock_m');
    expect(mixTint(0xffffff, 0x123456)).toBe(0x123456);
    expect(mixTint(0x808080, 0x808080)).toBe(0x404040);
  });
});

describe('what moves there', () => {
  it('turns the wheel in its own plane: every blade stays on one ellipse', () => {
    const m = new Matrix(),
      top = wheelMatrix(0, 0, 0, m).clone();
    for (let turn = 0; turn < 6.3; turn += 0.4) {
      wheelMatrix(turn, 0, 0, m);
      // back through the plane's own matrix it is a circle again
      const p = top.applyInverse(m.apply({ x: 1, y: 0 }));
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 6);
      expect(Math.atan2(Math.sin(turn), Math.cos(turn))).toBeCloseTo(Math.atan2(p.y, p.x), 6);
    }
  });

  it('lifts a cloud of dust from nothing and lets it go again', () => {
    expect(cloudAt(0).cover).toBe(0);
    expect(cloudAt(1).cover).toBeCloseTo(0, 9);
    expect(cloudAt(0.35).cover).toBeGreaterThan(0.9);
    for (let k = 0; k < 0.98; k += 0.02) {
      expect(Math.abs(cloudAt(k + 0.02).cover - cloudAt(k).cover)).toBeLessThan(0.15);
      expect(cloudAt(k + 0.02).size).toBeGreaterThan(cloudAt(k).size);
    }
  });
});
