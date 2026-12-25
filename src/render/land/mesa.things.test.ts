import { Matrix } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import atlas from '../../../public/assets/land_mesa.json';
import { levelAt } from '../../world/elevation';
import { generateMap } from '../../world/mapgen';
import { mesaSeed, washAt } from '../../world/mesa';
import { Biome, climateAtIndex } from '../../world/tiles';
import type { BankContext } from '../riverBank';
import { coatOf } from '../seasonCoat';
import { cloudAt } from './dustDrift';
import { mesaPicture, mixTint, redStone, stoneTint } from './mesaProps';
import { PLACE_BOOKS, lonely, pieceNear, placeAt, placesFor } from './places';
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
      for (const p of placesFor(map, x, y, open)) expect(p.id).toMatch(/^(land_mesa|dressing)\//);
    }
    expect(PLACE_BOOKS.mesa.places.length).toBeGreaterThan(10);
  });

  it('takes no snow and no autumn: the ground under it has none', () => {
    for (const key of Object.keys(atlas.frames)) expect(coatOf(key), key).toBe('none');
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

  it('puts nothing tall in front of a track', () => {
    const tall = /hoodoo|arch|rockfall|tower|windpump|mine|wagon/;
    let seen = 0;
    for (const [x, y] of red) {
      if (!placesFor(map, x, y, open).some((p) => tall.test(p.id))) continue;
      seen++;
      const built = { ...open, occupied: (a: number, b: number) => a === x - 1 && b === y };
      expect(placesFor(map, x, y, built).some((p) => tall.test(p.id))).toBe(false);
      const far = { ...open, occupied: (a: number, b: number) => a === x - 2 && b === y - 1 };
      expect(placesFor(map, x, y, far).some((p) => /hoodoo|arch|tower/.test(p.id))).toBe(false);
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('leaves the bed of a dry wash bare', () => {
    let beds = 0;
    for (const [x, y] of red) {
      if (levelAt(map, x, y) || !washAt(x + map.originX, y + map.originY, mesaSeed(map.seed)))
        continue;
      beds++;
      // only the shadow of what the map itself set there
      expect(placesFor(map, x, y, open).filter((p) => !p.shadow)).toEqual([]);
    }
    expect(beds).toBeGreaterThan(5);
  });

  it('keeps together what belongs together: the first pieces of a place have room', () => {
    let seen = 0;
    for (const [x, y] of red) {
      const laid = placeAt(map, x, y);
      if (!laid) continue;
      const place = PLACE_BOOKS.mesa.places.find((p) => p.pieces[0].id === laid[0]?.id);
      for (const q of laid.slice(0, place?.whole ?? 0)) {
        seen++;
        const on = placesFor(map, Math.round(q.x), Math.round(q.y), open);
        expect(
          on.some((o) => o.id === q.id && o.x === q.x && o.y === q.y),
          q.id,
        ).toBe(true);
      }
      expect(pieceNear(map, x, y, new RegExp(laid[0].id))).not.toBeNull();
    }
    expect(seen).toBeGreaterThan(3);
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
