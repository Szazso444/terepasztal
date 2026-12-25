#!/usr/bin/env node
/**
 * Cuts a biome's own things (its plants, stones, what people left there) out of painted sheets and
 * packs them into the atlas group `land_<biome>` (`public/assets/land_<biome>.{png,json}`). One
 * folder per biome holds its sheets and says what is on them:
 *
 *   assets/source/land-<biome>/pieces.json
 *     { "sheets": [{ "file": "a1.png", "cells": 4,
 *                    "pieces": [["skull", 9, 0.24, "small"], ["windpump", 34, 0.05, "tall"]] }] }
 *
 * A piece is its id, its width in world px, how far above its lowest point the middle of its footing
 * lies (a share of the width), and its kind: `small` (its contact shadow is in the picture), `tall`
 * (it throws a shadow, `_shade`) or `trunk` (tall, standing on the foot of its trunk). Sheets are
 * `cells` x `cells`, row by row, on a flat backdrop, as tools/isle-sprites.mjs takes them.
 *
 *   node tools/land-sprites.mjs <biome>            # writes the atlas
 *   node tools/land-sprites.mjs <biome> --check    # exits 1 if the shipped atlas differs
 *
 * A sheet whose pieces reach over the lines between its cells says where each of them is:
 * `"boxes": { "hut": [x0, y0, x1, y1] }`, in the sheet's pixels.
 *
 * `"light": [red, green, blue]` brightens a sheet that was painted darker than the others.
 *
 * `"legs": { "elk": [[0.39, 0.51, 0.66], ...] }` in pieces.json gives an animal its steps, `<id>_walk0` to
 * `_walk3`: per leg where it stands in the picture (from, to across, and where it begins from the top,
 * as shares of the picture), and each leg swings about that height.
 *
 * Then: a line `{ name: 'land_<biome>', generate: emptyAtlas }` in src/art/index.ts, and the pieces
 * by `land_<biome>/<id>` in src/render/land/places/<biome>.ts. The season comes over a picture by
 * its name (PLANTS, src/render/seasonCoat.ts).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { packFrames } from './illustrated-sprites.mjs';
import { isMain } from './is-main.mjs';
import { finishSheet, RESOLUTION } from './isle-sprites.mjs';

const KINDS = ['small', 'tall', 'trunk'];

/** Clear texels finishSheet leaves round a picture, and how far a foot swings, a share of the width. */
const PAD = 12,
  SWING = 0.045;
/** The four steps of an animal's walk, out of the one picture `f` of it: its legs swing in turn. */
export function stepsOf(f, legs) {
  const { width, height, data } = f.png,
    w = width - 2 * PAD,
    h = height - 2 * PAD;
  return [0, 1, 2, 3].map((n) => {
    const png = new PNG({ width, height });
    data.copy(png.data);
    const boxes = legs.map(([x0, x1, top], q) => ({
        x0: Math.round(PAD + x0 * w),
        x1: Math.round(PAD + x1 * w),
        top: Math.round(PAD + top * h),
        // the legs of a pair go against each other, and so do the fore and the hind pair
        swing: Math.sin(((n + (q % 4 === 0 || q % 4 === 3 ? 0 : 2)) / 4) * Math.PI * 2 + 0.6) * w,
      })),
      solid = (k) => data[k + 3] > 150;
    for (const { x0, x1, top } of boxes)
      for (let y = top; y < height; y++)
        for (let x = x0; x < x1; x++) {
          // where a leg was, its shadow on the ground is left
          const k = (y * width + x) * 4;
          if (solid(k)) png.data.set([62, 50, 48, y > height - PAD - 0.12 * h ? 70 : 0], k);
        }
    for (const { x0, x1, top, swing } of boxes)
      for (let y = top; y < height; y++) {
        const by = Math.round(((y - top) / (height - PAD - top)) * SWING * swing);
        for (let x = x0; x < x1; x++) {
          const to = x + by,
            k = (y * width + x) * 4;
          if (to < 0 || to >= width || !solid(k)) continue;
          data.copy(png.data, (y * width + to) * 4, k, k + 4);
        }
      }
    return { ...f, key: `${f.key}_walk${n}`, png };
  });
}

/** The sheet with its red, green and blue brightened by `light`, for one that was painted too dark. */
function lit(png, light) {
  if (light)
    for (let i = 0; i < png.data.length; i++)
      if (i % 4 < 3) png.data[i] = Math.min(255, Math.round(png.data[i] * light[i % 4]));
  return png;
}

/** The biomes that have a folder of their own. */
export const biomes = (source = 'assets/source') =>
  readdirSync(source)
    .filter((d) => d.startsWith('land-') && existsSync(join(source, d, 'pieces.json')))
    .map((d) => d.slice(5));

/** Builds one biome's atlas; writes it unless `check` is set. */
export function run(
  biome,
  { source = 'assets/source', assets = 'public/assets', check = false } = {},
) {
  const dir = join(source, `land-${biome}`),
    group = `land_${biome}`,
    { sheets, legs = {} } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const items = sheets.flatMap(({ file, cells, boxes = {}, light, pieces }) => {
    const painted = lit(PNG.sync.read(readFileSync(join(dir, file))), light),
      all = pieces.map(([id, width, foot, kind]) => {
        if (!KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
        return { id, width, foot, kind };
      });
    if (!all.some((p) => boxes[p.id])) return finishSheet(painted, cells, all, group);
    return all.flatMap((piece) => {
      const [x0, y0, x1, y1] = boxes[piece.id],
        own = new PNG({ width: x1 - x0, height: y1 - y0 });
      PNG.bitblt(painted, own, x0, y0, x1 - x0, y1 - y0, 0, 0);
      return finishSheet(own, 1, [piece], group);
    });
  });
  for (const [id, of] of Object.entries(legs))
    items.push(
      ...stepsOf(
        items.find((f) => f.key === `${group}/${id}`),
        of,
      ),
    );
  const { sheet, frames } = packFrames(items, 2048),
    text = JSON.stringify({ resolution: RESOLUTION, frames }, null, 2) + '\n',
    png = join(assets, `${group}.png`),
    json = join(assets, `${group}.json`);
  if (check) {
    const shipped = existsSync(png) && PNG.sync.read(readFileSync(png));
    return {
      items,
      same:
        !!shipped &&
        shipped.width === sheet.width &&
        Buffer.compare(shipped.data, sheet.data) === 0 &&
        readFileSync(json, 'utf8').replaceAll('\r\n', '\n') === text,
    };
  }
  writeFileSync(png, PNG.sync.write(sheet));
  writeFileSync(json, text);
  return { items, same: false };
}

if (isMain(import.meta.url)) {
  const [biome] = process.argv.slice(2).filter((a) => !a.startsWith('--')),
    check = process.argv.includes('--check');
  if (!biome) {
    console.log('which biome? it needs assets/source/land-<biome>/pieces.json');
    process.exit(1);
  }
  const { same, items } = run(biome, { check });
  console.log(
    `land_${biome}: ${items.length} frames${check ? (same ? ', up to date' : ', differs') : ''}`,
  );
  process.exit(check && !same ? 1 : 0);
}
