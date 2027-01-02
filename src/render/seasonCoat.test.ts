import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEASONS } from '../sim/weather';
import { SEASON_LOOK, coatFrames, coatOf, coatVertices, hueOf } from './seasonCoat';

type Frames = Record<string, { x: number; y: number; w: number; h: number }>;
const page = (name: string) =>
  JSON.parse(readFileSync(`public/assets/${name}.json`, 'utf8')).frames as Frames;
/** A PNG's size, from its header. */
const sizeOf = (name: string) => {
  const png = readFileSync(`public/assets/${name}.png`);
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
};

describe('what a season does to a picture', () => {
  it('goes by what is on it', () => {
    expect(coatOf('props/oak_1')).toBe('leaf');
    expect(coatOf('props/spruce_0')).toBe('evergreen');
    expect(coatOf('props/apple_2')).toBe('bloom');
    expect(coatOf('props/cactus_0')).toBe('none');
    expect(coatOf('banks/reed_grass')).toBe('grass');
    expect(coatOf('banks/lilies_white')).toBe('gone');
    expect(coatOf('searocks/reeds_x')).toBe('grass');
    expect(coatOf('searocks/wet_run_x3')).toBe('stone');
    expect(coatOf('searocks/wet_run_x3_under')).toBe('none');
    expect(coatOf('searocks/stack')).toBe('none');
    expect(coatOf('dressing/hedge_A')).toBe('evergreen');
    expect(coatOf('dressing/fence_A')).toBe('built');
    expect(coatOf('structures/station_1')).toBe('built');
    expect(coatOf('rolling/load_logs_f0')).toBe('none');
  });

  it('leaves the shades and the foam under the banks’ pieces alone', () => {
    for (const key of Object.keys(page('banks')))
      if (/_(shade|foam)$/.test(key)) expect(coatOf(key), key).toBe('none');
  });

  it('knows every tree: none stands green in winter', () => {
    const trees =
      /^props\/(tree|beech|birch|maple|oak|poplar|willow|larch|apple|pine|spruce|mangrove)_/;
    for (const key of Object.keys(page('props')))
      if (trees.test(key)) expect(['leaf', 'evergreen', 'bloom'], key).toContain(coatOf(key));
  });

  it('gives a picture the same autumn colour every time, and the trees different ones', () => {
    const hues = Object.keys(page('props'))
      .filter((key) => coatOf(key) === 'leaf')
      .map(hueOf);
    expect(new Set(hues).size).toBeGreaterThanOrEqual(3);
    for (const hue of hues) expect([0, 1, 2, 3]).toContain(hue);
    expect(hueOf('props/oak_1')).toBe(hueOf('props/oak_1'));
  });

  it('leaves no flower patch of a clearing in autumn or winter, and a wood in all its colours', () => {
    for (const key of [
      'banks/oxeyes',
      'banks/anemones',
      'banks/bluebells',
      'land_forest/garlic',
      'land_forest/garlic_c',
    ])
      expect(coatOf(key)).toBe('summer');
    const hues = Object.keys(page('land_forest-2'))
      .filter((key) => /\/(oak|beech|maple)_[a-z]+$/.test(key))
      .map(hueOf);
    for (const hue of [0, 1, 2, 3, 4]) expect(hues).toContain(hue);
  });

  it('has a look for every season, and summer is as painted', () => {
    for (const season of SEASONS) expect(SEASON_LOOK[season]).toHaveLength(3);
    expect(SEASON_LOOK.summer).toEqual([0, 0, 0]);
  });
});

describe('the pass over a sheet', () => {
  it('draws each box once, though several names share it', () => {
    const box = { x: 4, y: 8, w: 16, h: 32 },
      frames = { 'structures/farm_1': box, 'structures/farm_2': { ...box } };
    expect(coatFrames(frames, 64, 64, true)).toHaveLength(1);
  });

  it('lets snow lie in caps on the crowns set from single leaves, and on no other', () => {
    for (const [name, mark] of [
      ['land_forest-2', 2],
      ['land_forest', null],
      ['props', null],
    ] as const) {
      const { w, h } = sizeOf(name);
      for (const f of coatFrames(page(name), w, h, false).filter((f) => f.coat !== 'none'))
        expect(f.mask?.[0] ?? null).toBe(mark);
    }
  });

  it('no two boxes of a sheet overlap, so none draws over another', () => {
    for (const name of ['props', 'banks', 'dressing', 'searocks']) {
      const { w, h } = sizeOf(name),
        used = new Uint8Array(w * h);
      for (const f of coatFrames(page(name), w, h, false).filter((f) => f.coat !== 'none'))
        for (let y = f.y; y < f.y + f.h; y++) {
          const row = used.subarray(y * w + f.x, y * w + f.x + f.w);
          expect(row.includes(1), `${name} at ${f.x},${f.y}`).toBe(false);
          row.fill(1);
        }
    }
  });

  it('puts each picture back where it was, with its own box and mask', () => {
    const [frame] = coatFrames(
        { 'structures/shed': { x: 10, y: 20, w: 30, h: 40 } },
        100,
        200,
        true,
      ),
      { vertices, indices } = coatVertices([frame], 100, 200);
    expect([...indices]).toEqual([0, 1, 2, 0, 2, 3]);
    for (let k = 0; k < 4; k++) {
      const v = vertices.subarray(k * 12, k * 12 + 12);
      // its place on the target is its place on the source, and in the mask
      expect(v[2]).toBeCloseTo(v[0] / 100);
      expect(v[3]).toBeCloseTo(v[1] / 200);
      expect(v[10]).toBeCloseTo(v[2]);
      expect(v[11]).toBeCloseTo(v[3]);
      expect([...v.subarray(4, 8)].map((n) => +n.toFixed(4))).toEqual([0.1, 0.1, 0.4, 0.3]);
    }
  });
});

describe('the mask of the roofs', () => {
  it('was made from the sheet of buildings that ships: run roof_snow.py again when it changes', () => {
    const sheet = readFileSync('public/assets/structures.png'),
      mask = readFileSync('public/assets/structures-snow.png'),
      size = sizeOf('structures');
    expect(sizeOf('structures-snow')).toEqual({
      w: Math.ceil(size.w / 4),
      h: Math.ceil(size.h / 4),
    });
    expect(mask.toString('latin1')).toContain(
      `Sheet\0${createHash('sha256').update(sheet).digest('hex')}`,
    );
  });
});
