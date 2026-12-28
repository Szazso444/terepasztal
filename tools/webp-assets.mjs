/**
 * Turns the PNGs of `public/assets` into lossless WebP, which is about a third smaller and the same
 * texel for texel, and removes the PNGs:
 *
 *   node tools/webp-assets.mjs
 *
 * Run it after any tool that writes a picture there, and commit what it leaves. Until then the game
 * loads the PNG (`src/engine/pictureFile.ts`); `tools/webp-assets.test.mjs` fails while a picture
 * has both files. It encodes with `cwebp` (package `webp`), or with Python's Pillow where there is
 * no `cwebp`, decodes the result again and compares every byte with the PNG's before it removes
 * anything. A picture that would not be smaller stays a PNG.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';
import { isMain } from './is-main.mjs';
import { decodeWebp } from './sheet.mjs';

const ASSETS = 'public/assets';
/**
 * PNGs that stay: the portraits are not part of a start; the track materials are scaled and cut on
 * 2D canvases from an image element, where Chrome premultiplies a WebP's texels otherwise than a
 * PNG's; and a roof mask is small and carries a note in the PNG of the sheet it was made from
 * (assets/source/season-2026-12-23/roof_snow.py).
 */
export const staysPng = (path) =>
  /^(portraits|track-materials)\//.test(path) || path.endsWith('-snow.png');
/** A WebP side holds 14 bits. */
const MAX_SIDE = 16383;

function encode(png, out) {
  try {
    execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-z', '9', png, '-o', out]);
    return;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const script =
    'import sys; from PIL import Image; Image.MAX_IMAGE_PIXELS = None; ' +
    "Image.open(sys.argv[1]).convert('RGBA').save(sys.argv[2], 'WEBP', lossless=True, " +
    'exact=True, quality=100, method=6)';
  for (const python of ['python3', 'python']) {
    try {
      execFileSync(python, ['-I', '-c', script, png, out]);
      return;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  throw new Error('neither cwebp nor Python with Pillow is here (apt install webp)');
}

/** Why the PNG cannot become a WebP that shows the same, or null. */
function refusal(bytes) {
  if (bytes[24] > 8) return 'it has 16 bit channels';
  if (bytes.readUInt32BE(16) > MAX_SIDE || bytes.readUInt32BE(20) > MAX_SIDE)
    return `a side is over ${MAX_SIDE} px`;
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const kind = bytes.toString('latin1', at + 4, at + 8);
    if (['gAMA', 'cHRM', 'iCCP', 'sRGB', 'cICP'].includes(kind))
      return `it has a ${kind} chunk, which would be lost`;
  }
  return null;
}

/** The roof mask beside `sheet` names the sheet's bytes; it goes on naming the WebP's. */
function renameSheet(mask, before, after) {
  if (!existsSync(mask)) return;
  const bytes = readFileSync(mask);
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const at = bytes.indexOf(`Sheet\0${sha(before)}`, 0, 'latin1');
  if (at < 0) return;
  bytes.write(sha(after), at + 6, 'latin1');
  const chunk = at - 8;
  const end = chunk + 8 + bytes.readUInt32BE(chunk);
  bytes.writeUInt32BE(crc32(bytes.subarray(chunk + 4, end)), end);
  writeFileSync(mask, bytes);
}

/** Converts one PNG; returns its new size, or why it stays. */
export function convert(png) {
  const before = readFileSync(png);
  const webp = png.replace(/\.png$/, '.webp');
  const why = refusal(before);
  if (why) {
    rmSync(webp, { force: true });
    return { kept: why };
  }
  const made = `${webp}.tmp`;
  try {
    encode(png, made);
    const after = readFileSync(made);
    const was = PNG.sync.read(before),
      is = decodeWebp(after);
    if (was.width !== is.width || was.height !== is.height || !was.data.equals(is.data))
      throw new Error(`${png}: the WebP does not decode to the PNG's texels`);
    if (after.length >= before.length) {
      rmSync(webp, { force: true });
      return { kept: 'the WebP is not smaller' };
    }
    renameSync(made, webp);
    renameSheet(png.replace(/\.png$/, '-snow.png'), before, after);
    rmSync(png);
    return { from: before.length, to: after.length };
  } finally {
    rmSync(made, { force: true });
  }
}

function main() {
  const files = readdirSync(ASSETS, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => f.endsWith('.png') && !staysPng(f))
    .sort();
  let from = 0,
    to = 0;
  for (const file of files) {
    const got = convert(join(ASSETS, file));
    if (got.kept) console.log(`${file}: stays a PNG, ${got.kept}`);
    else {
      from += got.from;
      to += got.to;
      console.log(`${file}: ${got.from} -> ${got.to}`);
    }
  }
  console.log(`webp-assets: ${files.length} PNGs, ${from} -> ${to} bytes`);
}

if (isMain(import.meta.url)) main();
