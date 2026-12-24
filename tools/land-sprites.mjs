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
    { sheets } = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const items = sheets.flatMap(({ file, cells, pieces }) =>
    finishSheet(
      PNG.sync.read(readFileSync(join(dir, file))),
      cells,
      pieces.map(([id, width, foot, kind]) => {
        if (!KINDS.includes(kind)) throw Error(`${biome}/${id}: no kind '${kind}'`);
        return { id, width, foot, kind };
      }),
      group,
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
