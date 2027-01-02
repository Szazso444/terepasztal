import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import viteConfig from '../vite.config';
import { BRIDGE_SURFACE_FILES } from '../src/render/bridgeMeshes';
import { LOADING_PICTURES } from '../src/ui/loadingMath';
import { decodeWebp, webpSize } from './sheet.mjs';

const ASSETS = 'public/assets';
const files = readdirSync(ASSETS, { recursive: true, encoding: 'utf8' }).map((f) =>
  f.split(sep).join('/'),
);
const there = (f) => existsSync(`${ASSETS}/${f}`);
/** The WebPs that are lossy on purpose: the rendered vehicles and the pictures of the news. */
const lossy = (f) => /^(rolling|age-|event_)/.test(f);

describe('the pictures of public/assets', () => {
  it('none has both a PNG and a WebP: run node tools/webp-assets.mjs', () => {
    expect(files.filter((f) => f.endsWith('.png') && there(f.replace(/png$/, 'webp')))).toEqual([]);
  });

  it('the build lists every WebP that has no PNG, which is what the game asks by', () => {
    const listed = JSON.parse(viteConfig.define.__WEBP_FILES__);
    const want = files.filter((f) => f.endsWith('.webp') && !there(f.replace(/webp$/, 'png')));
    expect(listed.sort()).toEqual(want.sort());
  });

  it('every frames file has its picture', () => {
    for (const file of files.filter((f) => /^[^/]+\.json$/.test(f))) {
      const name = file.slice(0, -'.json'.length);
      // a WebP serves either format, and the files are large to parse: only the rest are read
      if (there(`${name}.webp`)) continue;
      const json = JSON.parse(readFileSync(`${ASSETS}/${file}`, 'utf8'));
      // terrain-surfaces.json and wild-surfaces.json name their materials, not frames
      if (!json.frames && !json.materials) continue;
      const want = json.format === 'webp' ? ['webp'] : ['webp', 'png'];
      expect(
        want.some((ext) => there(`${name}.${ext}`)),
        name,
      ).toBe(true);
    }
  });

  it('every picture the code loads by its own name is there', () => {
    const index = JSON.parse(readFileSync(`${ASSETS}/track-materials/materials.json`, 'utf8'));
    const stems = [
      'terrain-surfaces',
      'wild-surfaces',
      ...Array.from({ length: LOADING_PICTURES }, (_, i) => `loading-${i + 1}`),
      ...Object.values(BRIDGE_SURFACE_FILES).map((n) => `bridge-surface-${n}`),
    ];
    for (const [line, sound] of Object.entries(index.lines))
      for (const [dir, set] of [
        [line, sound],
        ...['degraded', 'unusable'].map((s) => [`${line}/${s}`, sound[s] ?? {}]),
      ])
        for (const name of ['bed', 'edge', 'sleeper', 'tufts', 'post'])
          if (name in set) stems.push(`track-materials/${dir}/${name}`);
    for (const stem of stems)
      expect(there(`${stem}.webp`) || there(`${stem}.png`), stem).toBe(true);
  });

  it('the converted ones are lossless, and no side is past what WebP holds', () => {
    const converted = files.filter((f) => f.endsWith('.webp') && !lossy(f));
    expect(converted).toContain('wild-surfaces.webp');
    for (const f of converted) {
      const { width, height } = webpSize(readFileSync(`${ASSETS}/${f}`));
      expect(Math.max(width, height), f).toBeLessThanOrEqual(16383);
    }
  });
});

describe('the lossless decoder of tools/sheet.mjs', () => {
  // made with Pillow (lossless, exact) from the texels `texel` gives: colour under alpha 0 too
  const webp = Buffer.from(
    'UklGRiABAABXRUJQVlA4TBMBAAAvF8ADELkyRPQ/dhHR/5A4aiTJkYLC8Yc7biHc0+beLEAVAMCQNe1s27Ztxbt0l2wlNl/3s22115T93hcpattITnpmt8+9iO0EAEpgFHzBOn8AgBiBpPNLQDSQfQbehBkgDqApGiaQ7P0jpQq0AjLZvltIEFOFQHRVcBR7FkhCQgVT9BQ4QArI4lQ1+xNLhQ4V9YyhQgYItgTMpFdhRVdhRFOhFfdCKa4N0JDy6ndXTAUDkMHFCYN4UUO9YKKiiCosmAi2eFYcWDUlhC3hw5pwYS5sBvBoCEHoAQIjpiKEQxEPTw8kIHgHS/xD7d34ChyawuKOJF7Aw1hEcAUEIPg2AY1uKhiYiDheGulmLvL4gAn7CgA=',
    'base64',
  );
  const texel = (x, y) => [
    (x * 11) % 256,
    (y * 17) % 256,
    (x * y * 7) % 256,
    x < 6 ? 0 : (x * 13 + y * 5) % 256,
  ];

  it('gives back every texel', () => {
    const { width, height, data } = decodeWebp(webp);
    expect([width, height]).toEqual([24, 16]);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        expect([...data.subarray(at, at + 4)], `${x},${y}`).toEqual(texel(x, y));
      }
  });

  it('throws on a file cut short, wherever it is cut', () => {
    for (let length = 0; length < webp.length - 1; length++)
      expect(() => decodeWebp(webp.subarray(0, length)), `${length} bytes`).toThrow();
  });

  it('throws on a stream cut short under sizes that say it is whole', () => {
    for (const lost of [2, 8, 40, (webp.length - 20) >> 1]) {
      const short = Buffer.from(webp.subarray(0, webp.length - lost));
      short.writeUInt32LE(short.length - 8, 4);
      short.writeUInt32LE(short.length - 20, 16);
      expect(() => decodeWebp(short), `${lost} bytes short`).toThrow('truncated');
    }
  });

  it('throws on sizes past the file, and refuses a lossy file and a PNG', () => {
    for (const at of [4, 16]) {
      const wrong = Buffer.from(webp);
      wrong.writeUInt32LE(webp.length + 100, at);
      expect(() => decodeWebp(wrong)).toThrow('truncated');
    }
    expect(() => webpSize(readFileSync(`${ASSETS}/rolling.webp`))).toThrow('lossless');
    expect(() => webpSize(PNG.sync.write(new PNG({ width: 1, height: 1 })))).toThrow('WebP');
  });
});
