import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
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

  it('every frames file has its picture', () => {
    for (const file of files.filter((f) => /^[^/]+\.json$/.test(f))) {
      const json = JSON.parse(readFileSync(`${ASSETS}/${file}`, 'utf8'));
      // terrain-surfaces.json and wild-surfaces.json name their materials, not frames
      if (!json.frames && !json.materials) continue;
      const name = file.slice(0, -'.json'.length);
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
      ...[1, 2, 3].map((n) => `loading-${n}`),
      ...['stone-top', 'stone-wall', 'stone-trim', 'wood-top', 'wood-grain'].map(
        (n) => `bridge-surface-${n}`,
      ),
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
  // the hash of the PNG's RGBA bytes before the conversion
  it('gives back a converted picture’s texels', () => {
    const webp = readFileSync(`${ASSETS}/bridge-surface-stone-trim.webp`);
    const { width, height, data } = decodeWebp(webp);
    expect([width, height]).toEqual([128, 32]);
    expect(createHash('sha256').update(data).digest('hex')).toBe(
      '3e36789fa9bc07ba20bc61d8b2e1762eb1063b148aebdd72f217e990da88e6fb',
    );
  });
  it('refuses a lossy file and a PNG', () => {
    expect(() => webpSize(readFileSync(`${ASSETS}/rolling.webp`))).toThrow('lossless');
    expect(() => webpSize(PNG.sync.write(new PNG({ width: 1, height: 1 })))).toThrow('WebP');
  });
});
