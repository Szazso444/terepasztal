/** The frame list the illustrated pack targets is the generators' own, so it cannot go stale. */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ATLAS_GROUPS } from '../src/art/index';
import { generatorFrames, PAINTED_GROUPS } from './generator-frames.mjs';

/** What `src/art` emits for the painted groups, generated here, apart from the tool's loader. */
async function emitted() {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(a, b, c) {
        this.data = typeof a === 'number' ? new Uint8ClampedArray(a * b * 4) : a;
        this.width = typeof a === 'number' ? a : b;
        this.height = typeof a === 'number' ? b : c;
      }
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ putImageData() {} }) }),
  });
  try {
    const rows = [];
    for (const { name, generate } of ATLAS_GROUPS.filter((g) => PAINTED_GROUPS.includes(g.name)))
      for (const [key, f] of Object.entries((await generate()).frames))
        rows.push(`${key} [${name}] ${f.w}x${f.h}@${f.ax},${f.ay}`);
    return rows.sort();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('the frame list of the illustrated pack', () => {
  it('is what the generators emit: every key, size and anchor, and nothing else', async () => {
    const listed = (await generatorFrames()).map(
      (f) => `${f.key} [${f.group}] ${f.width}x${f.height}@${f.anchorX},${f.anchorY}`,
    );
    const want = await emitted();
    expect(want.length).toBeGreaterThan(0);
    expect(listed.sort()).toEqual(want);
  }, 60_000);

  it('is taken from the generators by the packer, not from the saved inventory', () => {
    const tool = readFileSync(new URL('./illustrated-sprites.mjs', import.meta.url), 'utf8');
    expect(tool).toContain('await generatorFrames()');
    expect(tool).not.toContain('frame-inventory');
  });
});
