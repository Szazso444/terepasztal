/**
 * The painted villagers and wagon loads ship as partial atlas files over the generators. A frame a
 * file lacks would leave a code-drawn picture among the painted ones, and one the game never asks
 * for is dead weight, so each file has to cover its generator's keys exactly. The loads also have
 * to seat like the generated ones (pixels are not decoded here: only the frame tables are read).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FrameDef } from '../engine/atlas';
import { FACINGS } from '../sim/body';
import { content } from '../data/content';
import cargoFull from '../data/cargo_full.json';
import golden from './atlasFrames.golden.json';
import { CRATE_PILES, loadFrame } from './frames';
import { PAL } from './palette';

interface AtlasFile {
  resolution: number;
  partial: boolean;
  frames: Record<string, FrameDef>;
}

const file = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../public/assets/${name}.json`, import.meta.url), 'utf8'),
  ) as AtlasFile;

/** The ground point is in the frame, and no more than `below` world px of picture lie under it. */
function standsOn(table: AtlasFile, key: string, below: number) {
  const f = table.frames[key],
    under = (f.h - f.ay) / table.resolution;
  expect(f.ax, `${key} ax`).toBeGreaterThan(0);
  expect(f.ax, `${key} ax`).toBeLessThan(f.w);
  expect(under, `${key} under the ground point`).toBeGreaterThanOrEqual(0);
  expect(under, `${key} under the ground point`).toBeLessThanOrEqual(below);
}

describe('the painted villagers', () => {
  const people = file('people');
  const figures = Object.keys(golden.people).filter((k) => !/path_dirt|road_stone/.test(k));

  it('paint every figure the generator draws, and nothing else', () => {
    expect(people.partial).toBe(true);
    expect(Object.keys(people.frames).sort()).toEqual(figures.sort());
  });

  it('stand on their ground point', () => {
    // the soft shadow of a profession's figure reaches a little past the feet
    for (const key of figures) standsOn(people, key, 2);
  });
});

describe('the painted wagon loads', () => {
  const wagons = file('wagons');
  const own = content.wagons.filter((w) => w.load?.own);
  const keys = [
    ...[false, true].flatMap((narrow) =>
      ['heap', 'crates', 'bales', 'logs'].flatMap((kind) =>
        Array.from({ length: FACINGS }, (_, f) => loadFrame(kind, f, narrow)),
      ),
    ),
    // the further piles of crates
    ...Array.from({ length: CRATE_PILES - 1 }, (_, k) => k + 1).flatMap((pile) =>
      Array.from({ length: FACINGS }, (_, f) => loadFrame('crates', f, false, undefined, pile)),
    ),
    // and the heaps made to one wagon's opening
    ...own.flatMap((w) =>
      Array.from({ length: FACINGS }, (_, f) => loadFrame('heap', f, w.gauge === 'narrow', w.id)),
    ),
  ];

  it('paint every load at every heading, so none is mirrored, and nothing else', () => {
    expect(wagons.partial).toBe(true);
    expect(Object.keys(wagons.frames).sort()).toEqual([...keys].sort());
  });

  it('stand at their height over the rail, the same at every heading', () => {
    // where the middle of the picture lies over the rail, world px: a heap up in its hopper, a
    // bundle on a flat wagon's deck
    const middle = (key: string) => {
      const f = wagons.frames[key];
      return (f.ay - f.h / 2) / wagons.resolution;
    };
    for (const [kind, id, over] of [
      ['heap', undefined, 19],
      ['heap', 'steel_hopper', 23],
      ['heap', 'bathtub', 16],
      ['logs', undefined, 13],
      ['bales', undefined, 11],
      ['crates', undefined, 12],
    ] as const)
      for (let f = 0; f < FACINGS; f++)
        for (let pile = 0; pile < (kind === 'crates' ? CRATE_PILES : 1); pile++)
          expect(
            Math.abs(middle(loadFrame(kind, f, false, id, pile)) - over),
            `${kind} ${id ?? ''} ${pile} at heading ${f}`,
          ).toBeLessThan(3);
  });

  it('take their colour from the palette: a cargo it does not know would be white', () => {
    for (const c of [...content.cargo, ...(cargoFull as typeof content.cargo)])
      if (c.class === 'mineral' || c.class === 'bulk')
        expect(Object.keys(PAL), c.id).toContain(c.color);
  });

  it('keep the narrow heap under the rim of the shipped mine tub', () => {
    const tub = file('rolling-wagon_mine_tub-1');
    for (let f = 0; f < FACINGS; f++) {
      // the tub is rendered at 192 headings, four to each of the 48
      const body = tub.frames[`rolling/wagon_mine_tub_body_f${f * 4}`];
      if (!body) continue;
      const heap = wagons.frames[loadFrame('heap', f, true)];
      // as loadSeat.test.ts allows the generated one: a crest of 3 px, never a float
      expect(heap.ay / wagons.resolution, `heading ${f}`).toBeLessThanOrEqual(
        body.ay / tub.resolution + 3,
      );
    }
  });
});
