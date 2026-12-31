// What a late game asks the graphics card to hold at 1920 x 1080, DPR 1: the painted ground and the
// vehicles' sheets, by the planners the game itself uses (`planLevels`, `levelFor`, `exactLevel`,
// `sheetBytes`) over the pictures it ships. Nothing is drawn: the sizes are those of the chunk
// pictures the paint worker makes and of the files under public/assets.
import { readFileSync } from 'node:fs';
import { RendererType, TextureSource, type Renderer } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import {
  STANDIN_LEVEL,
  exactLevel,
  levelFor,
  sheetBytes,
  vehicleBudget,
} from '../engine/residency';
import { tileToWorld } from '../engine/iso';
import { levelBytes, limitFor, planLevels, type Picture } from './groundLevels';
import { IronTone, isStockPage } from './ironTone';
import { RELIEF_MAX } from './terrainRelief';

const MiB = 1 << 20;
const SCREEN = { w: 1920, h: 1080 };
/** Tiles along a chunk's side, and the close-view copies: as landscape.ts has them. */
const source = readFileSync('src/render/landscape.ts', 'utf8');
function constant(name: string) {
  const found = new RegExp(`const ${name} = ([\\d.]+);`).exec(source);
  if (!found) throw new Error(`landscape.ts has no constant ${name} any more: update this test`);
  return Number(found[1]);
}
const CHUNK = constant('CHUNK'),
  SHARP_SCALE = constant('SHARP_SCALE'),
  SHARP_FROM = constant('SHARP_FROM'),
  SHARP_LIMIT = constant('SHARP_LIMIT');

/** A chunk's picture, as landscape.worker.ts sizes and places it (one texel a world pixel). */
function chunkPicture(x: number, y: number): Picture {
  return {
    left: (x - y - CHUNK) * 32 - 4,
    top: (x + y - 1) * 16 - RELIEF_MAX - 5,
    width: 2 * CHUNK * 32 + 8,
    height: 2 * CHUNK * 16 + RELIEF_MAX + 12,
  };
}

function ground(side: number, zoom: number) {
  const pictures: Picture[] = [];
  for (let y = 0; y < side; y += CHUNK)
    for (let x = 0; x < side; x += CHUNK) pictures.push(chunkPicture(x, y));
  const at = tileToWorld(side / 2, side / 2),
    view = { x: at.x - SCREEN.w / zoom / 2, y: at.y - SCREEN.h / zoom / 2 };
  const gaze = {
    view: { ...view, w: SCREEN.w / zoom, h: SCREEN.h / zoom },
    scale: zoom,
    panX: 0,
    panY: 0,
  };
  const wishes = planLevels(pictures, gaze);
  const base = pictures.reduce(
    (sum, p, i) => sum + levelBytes(p.width, p.height, wishes[i].level),
    0,
  );
  // the double-resolution copies of a close view, with their mipmaps; the most there can be
  const { width, height } = chunkPicture(0, 0),
    close =
      zoom > SHARP_FROM
        ? SHARP_LIMIT * levelBytes(width * SHARP_SCALE, height * SHARP_SCALE, 0)
        : 0;
  return { base, close, limit: limitFor(gaze) };
}

/** A WebP's width and height, from its header. */
function webpSize(file: string) {
  const b = readFileSync(file),
    kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  const bits = b.readUInt32LE(21);
  return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
}

/** Every vehicle's pages: the latest a late game can have, all models at once. */
const index = JSON.parse(readFileSync('public/assets/rolling.json', 'utf8')) as {
  vehicles: Record<string, string[]>;
};
const byStem = new Map(
  Object.entries(index.vehicles).map(([stem, list]) => [stem, list.map(readPage)]),
);
const vehicles = [...byStem.values()];
function readPage(page: string) {
  const [width, height] = webpSize(`public/assets/${page}.webp`),
    { resolution = 1 } = JSON.parse(readFileSync(`public/assets/${page}.json`, 'utf8')) as {
      resolution?: number;
    };
  // stock pages are toned into a sheet read from one level (ironTone.ts); the others are blended
  return { width, height, resolution, blended: !isStockPage(page) };
}
type Page = ReturnType<typeof readPage>;

/** The bytes a page holds drawn at `zoom`, or out of view (`zoom` undefined). */
function pageBytes({ width, height, resolution, blended }: Page, zoom?: number) {
  const level = zoom === undefined ? STANDIN_LEVEL : levelFor(zoom / resolution, blended);
  return sheetBytes(width, height, blended ? exactLevel(level, width, height) : level);
}
const sum = (pages: Page[], zoom?: number) => pages.reduce((s, p) => s + pageBytes(p, zoom), 0);

/**
 * A late station with four trains in view: an electric, a high speed, a nuclear and a maglev
 * engine with a kind of car each. Fixed by name, so that the budget moves only with their pages and
 * the planners.
 */
const STATION = [
  'loco_taurus',
  'loco_ice1',
  'loco_atomic_loco',
  'loco_scmaglev',
  'wagon_steel_coach',
  'wagon_modern_coach',
  'wagon_steel_hopper',
  'wagon_scmaglev_car',
];
const inView = (zoom: number) =>
  STATION.reduce((s, stem) => {
    const pages = byStem.get(stem);
    if (!pages) throw new Error(`no pages of ${stem} in public/assets/rolling.json`);
    return s + sum(pages, zoom);
  }, 0);

/**
 * The budgets, all in one place (MiB). The values beside each are those of the pictures and planners
 * as written.
 */
const BUDGET = {
  /** The painted ground's base pictures: residency.ts counts on 320, and 448 zoomed out. */
  groundClose: 320,
  groundFar: 448,
  /** The close-view copies, which residency.ts's sum leaves out: 48 of 4.95 MiB are 238. */
  closeCopies: 240,
  /**
   * One model out of view, by its pages, so that a new model costs no other its room. Its stock
   * pages are cut to the stand-in level, 1.33 MiB for a full 4096 x 4096 one: at most 4.75, the
   * four pages of the Big Boy.
   */
  standInStock: 5.5,
  /**
   * And its lit page, which is blended and of an odd size, so it stays whole even out of view
   * (`exactLevel`): at most 26.3, the double-deck coach's 4075 x 1268.
   */
  standInLit: 28,
  /** The station's trains drawn, at the zoom: 95, 194, 225 and 624. */
  inView: { 0.5: 105, 0.75: 215, 1: 250, 2: 690 } as Record<number, number>,
  /** The other pictures, measured in a browser's late game (residency.ts); not computed here. */
  others: 420,
  /**
   * The whole card with the vehicles at their budget, or at what the station takes, by zoom: up to
   * 996 up to zoom 1, within the 1 024 residency.ts aims for, and 1 601 at zoom 2, where the
   * close-view copies and sheets read whole take it well past.
   */
  total: { 0.5: 1024, 0.75: 1024, 1: 1024, 2: 1650 } as Record<number, number>,
};

describe('the textures of a late game at 1920 x 1080', () => {
  for (const side of [160, 352])
    for (const zoom of [0.5, 0.75, 1, 2])
      it(`holds the ground and the vehicles within budget, ${side} map at zoom ${zoom}`, () => {
        const g = ground(side, zoom),
          far = zoom <= 0.75;
        expect(
          g.base / MiB,
          'base pictures of the ground: planLevels and BUDGET/AHEAD in groundLevels.ts',
        ).toBeLessThanOrEqual(far ? BUDGET.groundFar : BUDGET.groundClose);
        expect(
          g.close / MiB,
          'close-view copies: SHARP_LIMIT, SHARP_SCALE and SHARP_FROM in landscape.ts',
        ).toBeLessThanOrEqual(BUDGET.closeCopies);
        // the sheets keep what they have made fine while the budget has room
        const stock = Math.max(vehicleBudget(zoom), inView(zoom));
        expect(
          (g.base + g.close + stock) / MiB + BUDGET.others,
          'the whole card: groundLevels.ts, landscape.ts and vehicleBudget in residency.ts',
        ).toBeLessThanOrEqual(BUDGET.total[zoom]);
      });

  it('rests on toned stock sheets being read from one level, so that any size can be cut', () => {
    const iron = new IronTone({
      type: RendererType.WEBGL,
      runners: { contextChange: { add: () => undefined } },
    } as unknown as Renderer);
    vi.spyOn(iron as unknown as { draw(): void }, 'draw').mockImplementation(() => undefined);
    const sheet = new TextureSource({
      width: 4096,
      height: 4085,
      scaleMode: 'linear',
      autoGenerateMipmaps: true,
    });
    // blended between levels, a sheet of an odd size stays whole (`exactLevel`), and most are odd
    expect(
      iron.tone('rolling-loco_j94-1', sheet).style.mipmapFilter,
      'IronTone.tone in ironTone.ts: without this most vehicle sheets cannot be cut to a level',
    ).toBe('nearest');
  });

  it('keeps each vehicle model’s stand-in within budget', () => {
    expect(vehicles.length).toBeGreaterThan(100);
    for (const [stem, pages] of byStem)
      for (const [kind, blended, budget] of [
        ['stock', false, BUDGET.standInStock],
        ['lit', true, BUDGET.standInLit],
      ] as const)
        expect(
          sum(pages.filter((p) => p.blended === blended)) / MiB,
          `${stem}, ${kind} pages out of view: STANDIN_LEVEL in residency.ts, the toned sheets in ironTone.ts, or this model's pages under public/assets`,
        ).toBeLessThanOrEqual(budget);
  });

  it('keeps the trains of a late station within budget at each zoom', () => {
    for (const [zoom, budget] of Object.entries(BUDGET.inView))
      expect(
        inView(Number(zoom)) / MiB,
        `zoom ${zoom}: levelFor and exactLevel in residency.ts, or larger vehicle pages under public/assets`,
      ).toBeLessThanOrEqual(budget);
  });
});
