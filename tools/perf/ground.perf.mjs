import { test } from 'vitest';
import { encodeMap, chunkKey, buildMap } from '../../src/world/chunks';
import { generateMap } from '../../src/world/mapgen';
test('ground text by map size', () => {
  const rows = [];
  for (const seed of [4242, 7])
    for (const n of [5, 9, 15, 23, 32]) {
      const w = n * 32,
        o = -Math.floor(n / 2) * 32;
      const p = { w, h: w, originX: o, originY: o };
      let t = performance.now();
      const map = generateMap(seed, p, 'simple');
      const gen = performance.now() - t;
      t = performance.now();
      const store = encodeMap(map);
      const enc = performance.now() - t;
      const chars = JSON.stringify(store).length;
      t = performance.now();
      buildMap(seed, p, store, () => {
        throw new Error('none');
      });
      const dec = performance.now() - t;
      rows.push({
        seed,
        side: w,
        chunks: n * n,
        KB: Math.round(chars / 1000),
        perChunk: Math.round(chars / n / n),
        props: map.props?.length ?? 0,
        genMs: Math.round(gen),
        encMs: Math.round(enc),
        decMs: Math.round(dec),
      });
      console.log(JSON.stringify(rows.at(-1)));
    }
}, 0);
