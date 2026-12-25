#!/usr/bin/env node
/**
 * Packs the painted blocks of rock that the ground painter sets on steep banks (src/render/land/
 * rock.ts) into `public/assets/rock-blocks.png`: a plain grid of cells, one block standing on the
 * middle of each cell's lower edge. They are cut from the same painted sheet as the stones that lie
 * about on high ground (tools/land-sprites.mjs), so a cliff is of the rock at its foot.
 *
 *   node tools/rock-blocks.mjs            # writes the sheet
 *   node tools/rock-blocks.mjs --check    # exits 1 if the shipped sheet differs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { cell, cutCell } from './interface-icons.mjs';
import { isMain } from './is-main.mjs';
import { lanczos } from './resource-icons.mjs';

const SOURCE = 'assets/source/land-stone/plants-a1.png';
const OUT = 'public/assets/rock-blocks.png';
/** The cells of the source (4 x 4) that are rock, in the order of rock.ts. */
const BLOCKS = [0, 1, 2, 3, 6, 7, 5, 4];
/** Texels a side of a cell, how wide a block is in it, and cells in a row. */
const SIDE = 128,
  WIDTH = 120,
  ROW = 4;

export function build() {
  const sheet = PNG.sync.read(readFileSync(SOURCE)),
    out = new PNG({ width: SIDE * ROW, height: (SIDE * BLOCKS.length) / ROW });
  out.data.fill(0);
  BLOCKS.forEach((from, n) => {
    const cut = cutCell(cell(sheet, 4, 4, from)),
      k = Math.min(WIDTH / cut.width, (SIDE - 4) / cut.height),
      w = Math.round(cut.width * k),
      h = Math.round(cut.height * k);
    PNG.bitblt(
      lanczos(cut, w, h),
      out,
      ...[0, 0, w, h],
      (n % ROW) * SIDE + Math.round((SIDE - w) / 2),
      Math.floor(n / ROW) * SIDE + SIDE - 2 - h,
    );
  });
  return out;
}

if (isMain(import.meta.url)) {
  const png = build();
  if (process.argv.includes('--check')) {
    const same = Buffer.compare(PNG.sync.read(readFileSync(OUT)).data, png.data) === 0;
    console.log(same ? 'rock-blocks is up to date' : 'rock-blocks differs from its source');
    process.exit(same ? 0 : 1);
  }
  writeFileSync(OUT, PNG.sync.write(png));
}
