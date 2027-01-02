// A save text as storage holds it: compressed, so that more saves fit under the browser's quota,
// which counts characters. `packText` and `unpackText` are exact: any string comes back code unit
// for code unit, lone surrogates included.
//
// A packed text is the mark, eight hex digits of a CRC-32 of all that follows them, the head and
// the body. The head is the length of a note in four hex digits and the note, which is read without
// unpacking the body (`packedNote`). The body is characters of 15 bits each, offset by 0x20 (0x0020 to 0x801F, so no surrogate and nothing a
// store may alter). The bits of the body, lowest first, are the number of bytes of the text
// (32 bits) and then blocks until that many bytes are out. The bytes are the text's code units,
// each written as UTF-8 writes a code point of its value. A block is the code lengths of its two
// Huffman codes (4 bits a symbol) and its symbols up to the end symbol: a byte, or a copy of
// bytes already out as a length and a distance back. Every block but the last is full, and the
// text has at most MAX_BYTES bytes: together they bound what reading a damaged or made-up text
// costs.

/** What a packed text starts with; no JSON text starts with it. The digit is the layout's. */
const MARK = '~tz1';
const CRC_CHARS = 8;
const LENGTH_CHARS = 4;
/** Where the head starts. */
const HEAD = MARK.length + CRC_CHARS;
const CHAR_BITS = 15;
const CHAR_OFFSET = 0x20;

/** The most bytes a packed text holds; `packText` leaves a longer text as it is. */
const MAX_BYTES = 1 << 24;
/** What the buffer a text is unpacked into starts at; it grows as bytes come out. */
const FIRST_BUFFER = 1 << 16;

const MIN_MATCH = 4;
const MAX_MATCH = MIN_MATCH + 4095;
/** How far back a copy may reach. */
const WINDOW = 1 << 18;
const HASH_BITS = 16;
/** How many earlier places of the same four bytes a match is looked for at. */
const CHAIN_DEPTH = 24;
/** A match at least this long is taken without looking further. */
const GOOD_MATCH = 64;
/** The most symbols a block holds: each block has codes of its own. */
const BLOCK_SYMBOLS = 1 << 15;

const END = 256;
/** Bytes, the end symbol, and the 24 length buckets of 0 to 4095. */
const LIT_SYMBOLS = 257 + 24;
/** The distance buckets of 0 to WINDOW - 1. */
const DIST_SYMBOLS = 36;
const MAX_CODE = 15;

/**
 * The bucket of a number: 0 to 3 are their own, and from there each power of two has two, told
 * apart by the bit below the top one. The bits under those two follow the symbol as they are.
 */
function bucket(v: number) {
  if (v < 4) return v;
  const extra = 30 - Math.clz32(v);
  return 2 * extra + 2 + ((v >>> extra) & 1);
}
const extraBits = (b: number) => (b < 4 ? 0 : (b >> 1) - 1);
const bucketBase = (b: number) => (b < 4 ? b : (2 + (b & 1)) << extraBits(b));

const CRC_TABLE = Int32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
/** CRC-32 of the characters of `text` from `from` on, low byte first. */
function crc(text: string, from: number) {
  let c = -1;
  for (let i = from; i < text.length; i++) {
    const u = text.charCodeAt(i);
    c = CRC_TABLE[(c ^ u) & 0xff] ^ (c >>> 8);
    c = CRC_TABLE[(c ^ (u >>> 8)) & 0xff] ^ (c >>> 8);
  }
  return ((c ^ -1) >>> 0).toString(16).padStart(CRC_CHARS, '0');
}

function toBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 3);
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const u = text.charCodeAt(i);
    if (u < 0x80) out[n++] = u;
    else if (u < 0x800) {
      out[n++] = 0xc0 | (u >> 6);
      out[n++] = 0x80 | (u & 63);
    } else {
      out[n++] = 0xe0 | (u >> 12);
      out[n++] = 0x80 | ((u >> 6) & 63);
      out[n++] = 0x80 | (u & 63);
    }
  }
  return out.subarray(0, n);
}

/** A string of these code units, made in pieces short enough to pass as arguments. */
function fromUnits(units: Uint16Array): string {
  const parts: string[] = [];
  // `apply` reads the typed array as it is; spreading it is several times slower
  for (let i = 0; i < units.length; i += 8192)
    parts.push(String.fromCharCode.apply(null, units.subarray(i, i + 8192) as unknown as number[]));
  return parts.join('');
}

function fromBytes(bytes: Uint8Array): string {
  const units = new Uint16Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    if (b < 0x80) units[n++] = b;
    else if (b < 0xe0) units[n++] = ((b & 31) << 6) | (bytes[i++] & 63);
    else {
      units[n++] = ((b & 15) << 12) | ((bytes[i] & 63) << 6) | (bytes[i + 1] & 63);
      i += 2;
    }
  }
  return fromUnits(units.subarray(0, n));
}

class BitWriter {
  private chars = new Uint16Array(1024);
  private length = 0;
  private acc = 0;
  private held = 0;
  /** `n` is at most 16, and `v` under 2^n. */
  put(v: number, n: number) {
    this.acc |= v << this.held;
    this.held += n;
    while (this.held >= CHAR_BITS) {
      this.push(this.acc);
      this.acc >>>= CHAR_BITS;
      this.held -= CHAR_BITS;
    }
  }
  private push(bits: number) {
    if (this.length === this.chars.length) {
      const next = new Uint16Array(this.length * 2);
      next.set(this.chars);
      this.chars = next;
    }
    this.chars[this.length++] = (bits & 0x7fff) + CHAR_OFFSET;
  }
  text() {
    if (this.held) this.push(this.acc);
    this.held = this.acc = 0;
    return fromUnits(this.chars.subarray(0, this.length));
  }
}

class BitReader {
  private acc = 0;
  private held = 0;
  private left: number;
  constructor(
    private text: string,
    private at: number,
  ) {
    this.left = (text.length - at) * CHAR_BITS;
  }
  /** Have more bits been taken than the text holds? */
  get past() {
    return this.left < 0;
  }
  /** The next `n` (at most 16) bits without taking them; zeros past the end. */
  peek(n: number) {
    while (this.held < n) {
      const c = this.at < this.text.length ? this.text.charCodeAt(this.at) - CHAR_OFFSET : 0;
      this.at++;
      this.acc |= c << this.held;
      this.held += CHAR_BITS;
    }
    return this.acc & ((1 << n) - 1);
  }
  skip(n: number) {
    this.acc >>>= n;
    this.held -= n;
    this.left -= n;
  }
  take(n: number) {
    const v = this.peek(n);
    this.skip(n);
    return v;
  }
}

/** Huffman code lengths for these frequencies, none above MAX_CODE; 0 for an unused symbol. */
function codeLengths(freq: Uint32Array): Uint8Array {
  const lengths = new Uint8Array(freq.length);
  const used = [...freq.keys()].filter((s) => freq[s] > 0);
  if (used.length === 1) lengths[used[0]] = 1;
  if (used.length < 2) return lengths;
  for (let weights = used.map((s) => freq[s]); ; weights = weights.map((w) => (w >> 1) | 1)) {
    // two queues: the leaves by weight, and the joined nodes in the order they were made
    const order = used.map((_, i) => i).sort((a, b) => weights[a] - weights[b]);
    const weight = order.map((i) => weights[i]);
    const parent: number[] = [];
    let leaf = 0;
    let node = used.length;
    const least = () =>
      node >= weight.length || (leaf < used.length && weight[leaf] <= weight[node])
        ? leaf++
        : node++;
    while (weight.length < 2 * used.length - 1) {
      const a = least();
      const b = least();
      parent[a] = parent[b] = weight.length;
      weight.push(weight[a] + weight[b]);
    }
    const depth = new Array<number>(weight.length).fill(0);
    for (let i = weight.length - 2; i >= 0; i--) depth[i] = depth[parent[i]] + 1;
    if (order.every((_, k) => depth[k] <= MAX_CODE)) {
      order.forEach((i, k) => (lengths[used[i]] = depth[k]));
      return lengths;
    }
  }
}

/** The canonical codes of these lengths, bits reversed so that they are written lowest first. */
function codes(lengths: Uint8Array): Uint16Array {
  const count = new Array<number>(MAX_CODE + 1).fill(0);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  const next = [0];
  for (let l = 1; l <= MAX_CODE; l++) next[l] = (next[l - 1] + count[l - 1]) << 1;
  const out = new Uint16Array(lengths.length);
  for (let s = 0; s < lengths.length; s++) {
    let code = lengths[s] ? next[lengths[s]]++ : 0;
    let reversed = 0;
    for (let i = 0; i < lengths[s]; i++, code >>= 1) reversed = (reversed << 1) | (code & 1);
    out[s] = reversed;
  }
  return out;
}

/**
 * A table from the next MAX_CODE bits to `symbol << 4 | length`; 0 where no code starts them.
 * False for lengths that ask for more codes than there are.
 */
function decodeTable(lengths: Uint8Array, table: Int32Array): boolean {
  let taken = 0;
  for (const l of lengths) if (l) taken += 1 << (MAX_CODE - l);
  if (taken > table.length) return false;
  table.fill(0);
  const code = codes(lengths);
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s];
    if (!l) continue;
    for (let i = code[s]; i < table.length; i += 1 << l) table[i] = (s << 4) | l;
  }
  return true;
}

/** The symbols of one block: a byte with distance 0, or a match's length and distance. */
class Block {
  private value = new Uint16Array(BLOCK_SYMBOLS);
  private dist = new Int32Array(BLOCK_SYMBOLS);
  private count = 0;
  private lit = new Uint32Array(LIT_SYMBOLS);
  private far = new Uint32Array(DIST_SYMBOLS);

  constructor(private out: BitWriter) {}

  literal(byte: number) {
    this.add(byte, 0);
    this.lit[byte]++;
  }
  match(length: number, distance: number) {
    this.add(length - MIN_MATCH, distance);
    this.lit[END + 1 + bucket(length - MIN_MATCH)]++;
    this.far[bucket(distance - 1)]++;
  }
  private add(value: number, distance: number) {
    if (this.count === BLOCK_SYMBOLS) this.flush();
    this.value[this.count] = value;
    this.dist[this.count++] = distance;
  }

  flush() {
    const { out } = this;
    this.lit[END]++;
    const litLen = codeLengths(this.lit);
    const farLen = codeLengths(this.far);
    for (const l of litLen) out.put(l, 4);
    for (const l of farLen) out.put(l, 4);
    const litCode = codes(litLen);
    const farCode = codes(farLen);
    const symbol = (s: number) => out.put(litCode[s], litLen[s]);
    /** the bits of `v` under its bucket's two; over 16 of them go in two writes */
    const extra = (v: number, b: number) => {
      const n = extraBits(b);
      const rest = v - bucketBase(b);
      if (n > 8) {
        out.put(rest & 0xff, 8);
        out.put(rest >>> 8, n - 8);
      } else if (n) out.put(rest, n);
    };
    for (let i = 0; i < this.count; i++) {
      const v = this.value[i];
      const d = this.dist[i];
      if (!d) {
        symbol(v);
        continue;
      }
      const lb = bucket(v);
      symbol(END + 1 + lb);
      extra(v, lb);
      const db = bucket(d - 1);
      out.put(farCode[db], farLen[db]);
      extra(d - 1, db);
    }
    symbol(END);
    this.count = 0;
    this.lit.fill(0);
    this.far.fill(0);
  }
}

/**
 * `text` compressed, with `note` (under 65536 characters) kept readable in its head; `text` itself
 * when it has more than MAX_BYTES bytes.
 */
export function packText(text: string, note = ''): string {
  // a code unit is at least a byte, so a longer text needs no bytes made to be told
  if (text.length > MAX_BYTES) return text;
  const data = toBytes(text);
  const n = data.length;
  if (n > MAX_BYTES) return text;
  const out = new BitWriter();
  out.put(n & 0xffff, 16);
  out.put(n >>> 16, 16);
  const block = new Block(out);

  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const prev = new Int32Array(WINDOW);
  const hash = (i: number) =>
    Math.imul(
      data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24),
      0x9e3779b1,
    ) >>>
    (32 - HASH_BITS);
  const insert = (i: number) => {
    if (i + MIN_MATCH > n) return;
    const h = hash(i);
    prev[i & (WINDOW - 1)] = head[h];
    head[h] = i;
  };

  let i = 0;
  while (i < n) {
    let best = 0;
    let distance = 0;
    if (i + MIN_MATCH <= n) {
      const most = Math.min(MAX_MATCH, n - i);
      let at = head[hash(i)];
      for (let depth = 0; depth < CHAIN_DEPTH && at >= 0 && i - at < WINDOW; depth++) {
        if (data[at + best] === data[i + best]) {
          let len = 0;
          while (len < most && data[at + len] === data[i + len]) len++;
          if (len > best) {
            best = len;
            distance = i - at;
            if (len >= GOOD_MATCH || len === most) break;
          }
        }
        const before = prev[at & (WINDOW - 1)];
        if (before >= at) break;
        at = before;
      }
    }
    // a short copy from far back costs more bits than the bytes it stands for
    const least = distance > 16384 ? MIN_MATCH + 2 : distance > 1024 ? MIN_MATCH + 1 : MIN_MATCH;
    if (best >= least) {
      block.match(best, distance);
      for (const end = i + best; i < end; i++) insert(i);
    } else {
      block.literal(data[i]);
      insert(i++);
    }
  }
  block.flush();

  const rest = note.length.toString(16).padStart(LENGTH_CHARS, '0') + note + out.text();
  return MARK + crc(rest, 0) + rest;
}

/** Where the body of a packed text starts; null when the text is not as it was packed. */
function bodyStart(stored: string): number | null {
  if (stored.slice(MARK.length, HEAD) !== crc(stored, HEAD)) return null;
  return HEAD + LENGTH_CHARS + parseInt(stored.slice(HEAD, HEAD + LENGTH_CHARS), 16);
}

function inflate(stored: string): string | null {
  const start = bodyStart(stored);
  if (start === null) return null;
  const bits = new BitReader(stored, start);
  const n = (bits.take(16) | (bits.take(16) << 16)) >>> 0;
  if (bits.past || n > MAX_BYTES) return null;
  let data = new Uint8Array(Math.min(n, FIRST_BUFFER));
  let at = 0;
  /** Make room for `more` bytes; false when the text declares no room for them. */
  const room = (more: number) => {
    if (at + more > n) return false;
    if (at + more > data.length) {
      const next = new Uint8Array(Math.min(n, Math.max(2 * data.length, at + more)));
      next.set(data);
      data = next;
    }
    return true;
  };
  const litLen = new Uint8Array(LIT_SYMBOLS);
  const farLen = new Uint8Array(DIST_SYMBOLS);
  const lit = new Int32Array(1 << MAX_CODE);
  const far = new Int32Array(1 << MAX_CODE);
  const symbol = (table: Int32Array) => {
    const entry = table[bits.peek(MAX_CODE)];
    if (!entry) return -1;
    bits.skip(entry & 15);
    return entry >> 4;
  };
  const number = (b: number) => {
    const extra = extraBits(b);
    if (extra <= 8) return bucketBase(b) + bits.take(extra);
    const low = bits.take(8);
    return bucketBase(b) + low + (bits.take(extra - 8) << 8);
  };
  do {
    for (let s = 0; s < LIT_SYMBOLS; s++) litLen[s] = bits.take(4);
    for (let s = 0; s < DIST_SYMBOLS; s++) farLen[s] = bits.take(4);
    if (bits.past || !decodeTable(litLen, lit) || !decodeTable(farLen, far)) return null;
    for (let count = 0; ; count++) {
      const s = symbol(lit);
      // whatever was read from past the end is nothing the packer wrote
      if (s < 0 || bits.past) return null;
      if (s === END) {
        if (at < n && count !== BLOCK_SYMBOLS) return null;
        break;
      }
      if (s < END) {
        if (!room(1)) return null;
        data[at++] = s;
        continue;
      }
      const length = MIN_MATCH + number(s - END - 1);
      const b = symbol(far);
      if (b < 0) return null;
      const distance = 1 + number(b);
      if (bits.past || distance > at || !room(length)) return null;
      for (let k = 0; k < length; k++, at++) data[at] = data[at - distance];
    }
  } while (at < n);
  return fromBytes(data);
}

/** Is this a text `packText` made, whole or damaged? */
export function isPacked(stored: string): boolean {
  return stored.startsWith(MARK);
}

/**
 * The note in a packed text's head ('' for none), checked against the checksum but not unpacked;
 * null for a text that is not packed, or is damaged or cut short.
 */
export function packedNote(stored: string): string | null {
  if (!isPacked(stored)) return null;
  const start = bodyStart(stored);
  return start === null ? null : stored.slice(HEAD + LENGTH_CHARS, start);
}

/**
 * The text a stored text holds: what was packed, or the stored text itself when it is not a packed
 * one; null for a packed text that is damaged or cut short.
 */
export function unpackText(stored: string): string | null {
  if (!isPacked(stored)) return stored;
  try {
    return inflate(stored);
  } catch {
    return null;
  }
}
