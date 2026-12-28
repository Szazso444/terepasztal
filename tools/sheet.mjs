/**
 * Reads a picture of `public/assets` for a tool or a test, whichever file it ships as: the PNG a
 * tool has just written, else the lossless WebP (`tools/webp-assets.mjs`). Node has no WebP decoder
 * and this adds no dependency, so the lossless kind (`VP8L`) is decoded here, from its specification
 * (https://developers.google.com/speed/webp/docs/webp_lossless_bitstream_specification).
 */
import { existsSync, readFileSync } from 'node:fs';
import { PNG } from 'pngjs';

/** The file `pngPath` stands for: the PNG itself while there is one, else the WebP beside it. */
export function sheetFile(pngPath) {
  const path = String(pngPath);
  return existsSync(path) ? path : path.replace(/\.png$/, '.webp');
}

/** The picture at `pngPath`, or at its WebP, as pngjs gives one: `width`, `height`, RGBA `data`. */
export function readSheet(pngPath) {
  const path = sheetFile(pngPath);
  const bytes = readFileSync(path);
  if (!path.endsWith('.webp')) return PNG.sync.read(bytes);
  const { width, height, data } = decodeWebp(bytes);
  const png = new PNG({ width: 1, height: 1 });
  return Object.assign(png, { width, height, data });
}

const cut = () => new Error('the WebP is truncated');

/**
 * Where the lossless stream lies in a WebP file: its first byte after the signature, and the end of
 * its chunk. Throws on any other kind of file, and on one shorter than its sizes say.
 */
function losslessChunk(bytes) {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP')
    throw new Error('not a WebP file');
  const riffEnd = 8 + bytes.readUInt32LE(4);
  if (riffEnd > bytes.length) throw cut();
  for (let at = 12; at + 8 <= riffEnd;) {
    const kind = bytes.toString('latin1', at, at + 4),
      size = bytes.readUInt32LE(at + 4);
    if (at + 8 + size > riffEnd) throw cut();
    if (kind === 'VP8L') {
      // the signature and the four bytes of the image's size
      if (size < 5 || bytes[at + 8] !== 0x2f) throw new Error('not a lossless stream');
      return { start: at + 9, end: at + 8 + size };
    }
    if (kind === 'VP8 ' || kind === 'ANIM') break;
    at += 8 + size + (size & 1);
  }
  throw new Error('not a lossless WebP');
}

/** The size of a lossless WebP, from its header. Throws when the file is lossy or cut short. */
export function webpSize(bytes) {
  const bits = bytes.readUInt32LE(losslessChunk(bytes).start);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

/* ---------------------------------------------------------------- the decoder */

const ROOT_BITS = 10;
const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
/** The near pixels the short distance codes stand for: x to the left, rows up. */
const NEAR = (
  '0,1 1,0 1,1 -1,1 0,2 2,0 1,2 -1,2 2,1 -2,1 2,2 -2,2 0,3 3,0 1,3 -1,3 3,1 -3,1 2,3 -2,3 ' +
  '3,2 -3,2 0,4 4,0 1,4 -1,4 4,1 -4,1 3,3 -3,3 2,4 -2,4 4,2 -4,2 0,5 3,4 -3,4 4,3 -4,3 5,0 ' +
  '1,5 -1,5 5,1 -5,1 2,5 -2,5 5,2 -5,2 4,4 -4,4 3,5 -3,5 5,3 -5,3 0,6 6,0 1,6 -1,6 6,1 -6,1 ' +
  '2,6 -2,6 6,2 -6,2 4,5 -4,5 5,4 -5,4 3,6 -3,6 6,3 -6,3 0,7 7,0 1,7 -1,7 5,5 -5,5 7,1 -7,1 ' +
  '4,6 -4,6 6,4 -6,4 2,7 -2,7 7,2 -7,2 3,7 -3,7 7,3 -7,3 5,6 -5,6 6,5 -6,5 8,0 4,7 -4,7 7,4 ' +
  '-7,4 8,1 8,2 6,6 -6,6 8,3 5,7 -5,7 7,5 -7,5 8,4 6,7 -6,7 7,6 -7,6 8,5 7,7 -7,7 8,6 8,7'
)
  .split(' ')
  .map((p) => p.split(',').map(Number));

/** Bits of the stream, lowest first. */
function bitReader(bytes, start, end) {
  let pos = start,
    held = 0,
    count = 0,
    left = (end - start) * 8;
  const fill = () => {
    while (count <= 24) {
      held |= (pos < end ? bytes[pos] : 0) << count;
      pos++;
      count += 8;
    }
  };
  // a look past the end sees zeros; taking a bit from there is a stream cut short
  const drop = (n) => {
    left -= n;
    if (left < 0) throw cut();
    held >>>= n;
    count -= n;
  };
  return {
    peek(n) {
      fill();
      return held & ((1 << n) - 1);
    },
    drop,
    read(n) {
      fill();
      const v = held & ((1 << n) - 1);
      drop(n);
      return v;
    },
  };
}

/** A canonical prefix code from its code lengths, as a reader of one symbol. */
function prefixCode(lengths) {
  const used = [];
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) used.push(s);
  if (!used.length) throw new Error('damaged WebP: a code with no symbol');
  if (used.length < 2) {
    const only = used[0];
    return () => only;
  }
  const count = new Array(16).fill(0);
  let room = 1 << 15;
  for (const s of used) {
    count[lengths[s]]++;
    room -= 1 << (15 - lengths[s]);
  }
  if (room !== 0) throw new Error('damaged WebP: the code lengths make no prefix code');
  const first = new Array(16).fill(0),
    offset = new Array(16).fill(0);
  for (let n = 1, code = 0, at = 0; n < 16; n++) {
    code = (code + count[n - 1]) << 1;
    first[n] = code;
    offset[n] = at;
    at += count[n];
  }
  const sorted = used.slice().sort((a, b) => lengths[a] - lengths[b] || a - b);
  const table = new Int32Array(1 << ROOT_BITS).fill(-1);
  const next = first.slice();
  for (const s of sorted) {
    const n = lengths[s],
      code = next[n]++;
    if (n > ROOT_BITS) continue;
    let back = 0;
    for (let i = 0; i < n; i++) back |= ((code >> i) & 1) << (n - 1 - i);
    for (let i = back; i < 1 << ROOT_BITS; i += 1 << n) table[i] = (s << 4) | n;
  }
  return (bits) => {
    const hit = table[bits.peek(ROOT_BITS)];
    if (hit >= 0) {
      bits.drop(hit & 15);
      return hit >> 4;
    }
    for (let n = 1, code = 0; n < 16; n++) {
      code = (code << 1) | bits.read(1);
      if (code - first[n] < count[n]) return sorted[offset[n] + code - first[n]];
    }
    throw new Error('bad prefix code');
  };
}

function readCode(bits, alphabet) {
  const lengths = new Uint8Array(alphabet);
  if (bits.read(1)) {
    const two = bits.read(1);
    lengths[bits.read(bits.read(1) ? 8 : 1)] = 1;
    if (two) lengths[bits.read(8)] = 1;
    return prefixCode(lengths);
  }
  const short = new Uint8Array(19);
  const n = bits.read(4) + 4;
  for (let i = 0; i < n; i++) short[LENGTH_ORDER[i]] = bits.read(3);
  const lengthOf = prefixCode(short);
  let left = bits.read(1) ? 2 + bits.read(2 + 2 * bits.read(3)) : alphabet;
  if (left > alphabet) throw new Error('damaged WebP: more code lengths than symbols');
  for (let s = 0, last = 8; s < alphabet && left > 0; left--) {
    const c = lengthOf(bits);
    if (c < 16) {
      lengths[s++] = c;
      if (c) last = c;
    } else {
      const fill = c === 16 ? last : 0;
      let run = c === 16 ? 3 + bits.read(2) : c === 17 ? 3 + bits.read(3) : 11 + bits.read(7);
      if (s + run > alphabet) throw new Error('damaged WebP: more code lengths than symbols');
      while (run--) lengths[s++] = fill;
    }
  }
  return prefixCode(lengths);
}

/** A length or a distance from its prefix symbol and the extra bits. */
function prefixValue(bits, s) {
  if (s < 4) return s + 1;
  const extra = (s - 2) >> 1;
  return ((2 + (s & 1)) << extra) + bits.read(extra) + 1;
}

const sizeIn = (n, b) => (n + (1 << b) - 1) >> b;

/** One entropy coded picture of ARGB words. */
function readImage(bits, width, height, top) {
  let cacheBits = 0;
  if (bits.read(1)) {
    cacheBits = bits.read(4);
    if (cacheBits < 1 || cacheBits > 11) throw new Error('damaged WebP: a colour cache size');
  }
  let meta = null,
    metaBits = 0,
    groups = 1;
  if (top && bits.read(1)) {
    metaBits = bits.read(3) + 2;
    meta = readImage(bits, sizeIn(width, metaBits), sizeIn(height, metaBits), false);
    for (let i = 0; i < meta.length; i++) {
      meta[i] = (meta[i] >>> 8) & 0xffff;
      groups = Math.max(groups, meta[i] + 1);
    }
  }
  const cacheSize = cacheBits ? 1 << cacheBits : 0;
  const codes = Array.from({ length: groups }, () =>
    [256 + 24 + cacheSize, 256, 256, 256, 40].map((n) => readCode(bits, n)),
  );
  const out = new Uint32Array(width * height),
    cache = new Uint32Array(cacheSize),
    metaWidth = sizeIn(width, metaBits);
  const keep = (argb) => {
    if (cacheSize) cache[Math.imul(0x1e35a7bd, argb) >>> (32 - cacheBits)] = argb;
  };
  for (let at = 0; at < out.length;) {
    const x = at % width,
      y = (at - x) / width;
    const [green, red, blue, alpha, far] =
      codes[meta ? meta[(y >> metaBits) * metaWidth + (x >> metaBits)] : 0];
    const s = green(bits);
    if (s < 256) {
      const r = red(bits),
        b = blue(bits),
        a = alpha(bits);
      out[at] = (a << 24) | (r << 16) | (s << 8) | b;
      keep(out[at++]);
    } else if (s < 280) {
      const length = prefixValue(bits, s - 256),
        code = prefixValue(bits, far(bits));
      let back = code - 120;
      if (code <= 120) {
        const [dx, dy] = NEAR[code - 1];
        back = Math.max(1, dx + dy * width);
      }
      if (back > at || at + length > out.length)
        throw new Error('damaged WebP: a copy from outside the picture');
      for (let i = 0; i < length; i++) {
        out[at] = out[at - back];
        keep(out[at++]);
      }
    } else {
      out[at] = cache[s - 280];
      keep(out[at++]);
    }
  }
  return out;
}

/** Per channel sum of two ARGB words, each modulo 256. */
const add = (a, b) =>
  ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0)) & 0xff00ff00) |
  (((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff);
/** Per channel average, rounded down. */
const half = (a, b) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) | 0;

function perChannel(f) {
  let out = 0;
  for (let shift = 0; shift < 32; shift += 8) {
    const v = f(shift);
    out |= (v < 0 ? 0 : v > 255 ? 255 : v) << shift;
  }
  return out;
}
const channel = (p, shift) => (p >>> shift) & 255;

const PREDICT = [
  () => 0xff000000,
  (l) => l,
  (l, t) => t,
  (l, t, tr) => tr,
  (l, t, tr, tl) => tl,
  (l, t, tr) => half(half(l, tr), t),
  (l, t, tr, tl) => half(l, tl),
  (l, t) => half(l, t),
  (l, t, tr, tl) => half(tl, t),
  (l, t, tr) => half(t, tr),
  (l, t, tr, tl) => half(half(l, tl), half(t, tr)),
  (l, t, tr, tl) => {
    let pl = 0,
      pt = 0;
    for (let shift = 0; shift < 32; shift += 8) {
      pl += Math.abs(channel(t, shift) - channel(tl, shift));
      pt += Math.abs(channel(l, shift) - channel(tl, shift));
    }
    return pl < pt ? l : t;
  },
  (l, t, tr, tl) => perChannel((s) => channel(l, s) + channel(t, s) - channel(tl, s)),
  (l, t, tr, tl) => {
    const a = half(l, t);
    return perChannel((s) => channel(a, s) + (((channel(a, s) - channel(tl, s)) / 2) | 0));
  },
];

const signed = (v) => (v << 24) >> 24;

/** RGBA bytes of a lossless WebP. */
export function decodeWebp(bytes) {
  const { width, height } = webpSize(bytes),
    { start, end } = losslessChunk(bytes);
  const bits = bitReader(bytes, start + 4, end);
  const seen = new Set();
  const undo = [];
  let across = width;
  while (bits.read(1)) {
    const kind = bits.read(2);
    if (seen.has(kind)) throw new Error('damaged WebP: a transform twice');
    seen.add(kind);
    const wide = across;
    if (kind === 0 || kind === 1) {
      const block = bits.read(3) + 2,
        columns = sizeIn(wide, block),
        data = readImage(bits, columns, sizeIn(height, block), false);
      const at = (x, y) => data[(y >> block) * columns + (x >> block)];
      undo.push(
        kind === 0
          ? (px) => {
              for (let y = 0, i = 0; y < height; y++)
                for (let x = 0; x < wide; x++, i++) {
                  let from;
                  if (y === 0) from = x === 0 ? 0xff000000 : px[i - 1];
                  else if (x === 0) from = px[i - wide];
                  else
                    from = PREDICT[(at(x, y) >>> 8) & 15](
                      px[i - 1],
                      px[i - wide],
                      px[i - wide + 1],
                      px[i - wide - 1],
                    );
                  px[i] = add(px[i], from);
                }
              return px;
            }
          : (px) => {
              for (let y = 0, i = 0; y < height; y++)
                for (let x = 0; x < wide; x++, i++) {
                  const m = at(x, y),
                    p = px[i],
                    green = signed(p >>> 8);
                  const red = ((p >>> 16) + ((signed(m) * green) >> 5)) & 255;
                  const blue =
                    (p +
                      ((signed(m >>> 8) * green) >> 5) +
                      ((signed(m >>> 16) * signed(red)) >> 5)) &
                    255;
                  px[i] = (p & 0xff00ff00) | (red << 16) | blue;
                }
              return px;
            },
      );
    } else if (kind === 2) {
      undo.push((px) => {
        for (let i = 0; i < px.length; i++) {
          const green = (px[i] >>> 8) & 255;
          px[i] = add(px[i], (green << 16) | green);
        }
        return px;
      });
    } else {
      const size = bits.read(8) + 1;
      const table = readImage(bits, size, 1, false);
      for (let i = 1; i < size; i++) table[i] = add(table[i], table[i - 1]);
      const pack = size > 16 ? 0 : size > 4 ? 1 : size > 2 ? 2 : 3;
      across = sizeIn(wide, pack);
      const narrow = across,
        each = 8 >> pack;
      undo.push((px) => {
        const out = new Uint32Array(wide * height);
        for (let y = 0, i = 0; y < height; y++)
          for (let x = 0; x < wide; x++, i++) {
            const green = (px[y * narrow + (x >> pack)] >>> 8) & 255;
            const k = (green >> ((x & ((1 << pack) - 1)) * each)) & ((1 << each) - 1);
            out[i] = k < size ? table[k] : 0;
          }
        return out;
      });
    }
  }
  let px = readImage(bits, across, height, true);
  for (let i = undo.length - 1; i >= 0; i--) px = undo[i](px);
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < px.length; i++) {
    const p = px[i];
    data[i * 4] = p >>> 16;
    data[i * 4 + 1] = p >>> 8;
    data[i * 4 + 2] = p;
    data[i * 4 + 3] = p >>> 24;
  }
  return { width, height, data };
}
