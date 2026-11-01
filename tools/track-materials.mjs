#!/usr/bin/env node
/**
 * Packs the painted track materials (specs/codex-track-lines.txt) for the track generator
 * (src/art/trackMaterials.ts): halves every picture from 512 to 256 px per tile, and makes the
 * strips (bed, edge) repeat every tile instead of every two, since one frame of straight track is
 * one tile long and must meet itself: the first tile of the strip is kept, and a narrow band at its
 * start is cross-faded into the strip's continuation past the tile, so the seam is the strip's own.
 * It also notes each strip's solid rows (`solidRows`), so the game can butt the shoulder against
 * the bed where the paint is solid rather than where its fade runs out. A line's worn pictures
 * (`<line>/worn/<name>-<state>.png`) become `<line>/<state>/<name>.png`, and its entry in
 * materials.json gains one set per state.
 *
 * Run: node tools/track-materials.mjs <track-art folder> [out folder]
 * The out folder defaults to public/assets/track-materials.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { isMain } from './is-main.mjs';

const LINES = ['narrow', 'branch', 'main', 'trunk', 'maglev'];
/** Files each line may have; the strips repeat along the track. */
const STRIPS = ['bed', 'edge'];
const SINGLES = ['sleeper', 'tufts', 'post'];
/** The worn sets (specs/codex-track-wear.txt), in `<line>/worn`, and how many sleepers each paints. */
const WORN_SLEEPERS = { degraded: 1, unusable: 3 };
/** px per tile in the painted pictures and in the packed ones */
const SRC_PX = 512;
const OUT_PX = 256;
/** px of the packed strip cross-faded at its seam */
const SEAM = 24;
/** Mean opacity a row of a strip needs to count as painted solid. */
const SOLID = 0.5;

/** Halve a picture with a 2x2 box filter, alpha-weighted so transparent texels lend no colour. */
function half(png) {
  const w = Math.max(1, Math.floor(png.width / 2)),
    h = Math.max(1, Math.floor(png.height / 2));
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(png.width - 1, 2 * x + dx),
            sy = Math.min(png.height - 1, 2 * y + dy);
          const i = (sy * png.width + sx) * 4;
          const al = png.data[i + 3];
          r += png.data[i] * al;
          g += png.data[i + 1] * al;
          b += png.data[i + 2] * al;
          a += al;
        }
      const o = (y * w + x) * 4;
      out.data[o] = a ? Math.round(r / a) : 0;
      out.data[o + 1] = a ? Math.round(g / a) : 0;
      out.data[o + 2] = a ? Math.round(b / a) : 0;
      out.data[o + 3] = Math.round(a / 4);
    }
  return out;
}

/**
 * One tile of a strip that repeats every `period` px: columns 0..period-1 of the strip, the first
 * SEAM columns blended from the strip's continuation past the period (period + x) into the strip
 * itself, so column 0 continues column period - 1 exactly as the painting does.
 */
export function loopStrip(png, period) {
  const out = new PNG({ width: period, height: png.height });
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < period; x++) {
      const w = x < SEAM ? x / SEAM : 1;
      const a = (y * png.width + x) * 4,
        b = (y * png.width + ((period + x) % png.width)) * 4,
        o = (y * period + x) * 4;
      for (let k = 0; k < 4; k++)
        out.data[o + k] = Math.round(w * png.data[a + k] + (1 - w) * png.data[b + k]);
    }
  return out;
}

/**
 * The first and last row of a strip that are painted solid (mean alpha at least SOLID): the bed's
 * edge and the shoulder's inner edge, inside the soft fade the painting runs out with.
 */
export function solidRows(png) {
  const rows = [];
  for (let y = 0; y < png.height; y++) {
    let a = 0;
    for (let x = 0; x < png.width; x++) a += png.data[(y * png.width + x) * 4 + 3];
    if (a / png.width / 255 >= SOLID) rows.push(y);
  }
  return rows.length ? [rows[0], rows[rows.length - 1]] : [0, png.height - 1];
}

/**
 * Halve a sheet of `cells` side-by-side cells one cell at a time: the sheet's own halving would
 * split an odd cell width, and each cell would no longer start on a whole pixel.
 */
export function halfCells(png, cells) {
  const width = png.width / cells;
  const parts = Array.from({ length: cells }, (_, c) => {
    const cell = new PNG({ width, height: png.height });
    PNG.bitblt(png, cell, c * width, 0, width, png.height, 0, 0);
    return half(cell);
  });
  const out = new PNG({ width: parts[0].width * cells, height: parts[0].height });
  parts.forEach((p, c) => PNG.bitblt(p, out, 0, 0, p.width, p.height, c * p.width, 0));
  return out;
}

/** Pack one set of pictures, each file named `<name><suffix>.png` in `from`, into `to`. */
function packSet(from, suffix, to, sleeperCells) {
  const set = {};
  for (const name of [...STRIPS, ...SINGLES]) {
    const file = path.join(from, `${name}${suffix}.png`);
    if (!fs.existsSync(file)) continue;
    const painted = PNG.sync.read(fs.readFileSync(file));
    let png = name === 'sleeper' ? halfCells(painted, sleeperCells) : half(painted);
    if (STRIPS.includes(name)) {
      png = loopStrip(png, OUT_PX);
      (set.solid ??= {})[name] = solidRows(png);
    }
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, `${name}.png`), PNG.sync.write(png));
    set[name] = [png.width, png.height];
  }
  if (sleeperCells > 1) set.sleeperCells = sleeperCells;
  return set;
}

export function packMaterials(src, out) {
  const report = {};
  for (const line of LINES) {
    const dir = path.join(src, line);
    if (!fs.existsSync(dir)) continue;
    report[line] = packSet(dir, '', path.join(out, line), 1);
    for (const [state, cells] of Object.entries(WORN_SLEEPERS)) {
      const set = packSet(path.join(dir, 'worn'), `-${state}`, path.join(out, line, state), cells);
      if (set.bed) report[line][state] = set;
    }
  }
  fs.writeFileSync(
    path.join(out, 'materials.json'),
    JSON.stringify({ pxPerTile: OUT_PX, lines: report }, null, 2) + '\n',
  );
  return report;
}

if (isMain(import.meta.url)) {
  const src = process.argv[2];
  if (!src) {
    console.error('usage: node tools/track-materials.mjs <track-art folder> [out folder]');
    process.exit(1);
  }
  const out = process.argv[3] ?? 'public/assets/track-materials';
  console.log(JSON.stringify(packMaterials(src, out), null, 2));
}
