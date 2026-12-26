/**
 * A short signature of plain data, to tell whether a picture built from it must be built again:
 * two 32-bit hashes over its values. It reads the numbers' bits, so no number is turned to text,
 * which costs a big overhead line far more than the rest of the comparison. An object with an `x`
 * is a point: `x`, `y` and, where it has them, `sx` and `sy`, and nothing else.
 */
const float = new Float64Array(1),
  words = new Uint32Array(float.buffer);
let a = 0,
  b = 0;

function word(w: number) {
  a = Math.imul(a ^ w, 0x01000193);
  b = Math.imul(b ^ w, 0x5bd1e995);
  b ^= b >>> 15;
}

function read(v: unknown) {
  if (typeof v === 'number') {
    float[0] = v;
    word(words[0]);
    word(words[1]);
  } else if (Array.isArray(v)) {
    word(0x5b000000 + v.length);
    for (let i = 0; i < v.length; i++) read(v[i]);
  } else if (typeof v === 'string') {
    word(0x22000000 + v.length);
    for (let i = 0; i < v.length; i++) word(v.charCodeAt(i));
  } else if (typeof v === 'object' && v !== null) {
    // points are most of what there is, and reading them by name is far quicker than by key
    const p = v as { x?: unknown; y?: unknown; sx?: unknown; sy?: unknown };
    if (typeof p.x === 'number') {
      read(p.x);
      read(p.y);
      if (p.sx !== undefined) {
        read(p.sx);
        read(p.sy);
      }
      return;
    }
    word(0x7b000000);
    for (const key in v) read((v as Record<string, unknown>)[key]);
    word(0x7d000000);
  } else word(v === true ? 1 : v === false ? 2 : 3);
}

export function signature(values: unknown): string {
  a = 0x811c9dc5;
  b = 0x9747b28c;
  read(values);
  return `${a >>> 0}.${b >>> 0}`;
}
