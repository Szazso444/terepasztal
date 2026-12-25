import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { ROCK_SHEET } from '../src/render/land/rock';
import { build } from './rock-blocks.mjs';

describe('the sheet of painted blocks', () => {
  it('is what its painted source gives, in the size the painter reads', () => {
    const shipped = PNG.sync.read(readFileSync('public/assets/rock-blocks.png')),
      built = build();
    expect([shipped.width, shipped.height]).toEqual([...ROCK_SHEET]);
    expect(Buffer.compare(shipped.data, built.data)).toBe(0);
  });
});
