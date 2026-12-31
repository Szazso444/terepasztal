// What a first start asks of the network for its pictures, in bytes: the file pair of every atlas
// group that ships one (its shared and numbered pages with it), one loading picture, the ground's
// and the bridges' surfaces and the sound track materials. A vehicle's own pages are asked when it
// is first drawn and are not counted, nor are sounds.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATLAS_GROUPS } from '../src/art/index';
import { BRIDGE_SURFACE_FILES } from '../src/render/bridgeMeshes';
import { LOADING_PICTURES } from '../src/ui/loadingMath';
import { staysPng } from './webp-assets.mjs';

const ASSETS = 'public/assets';
const MiB = 1 << 20;
/**
 * The budget, without the models' own shared pages: 41.8 MiB as the pictures are. A connection of
 * 20 Mbit/s takes about 18 s for that; a new picture group, or one saved as PNG again, shows here
 * first.
 */
const BUDGET = 43.8 * MiB;
/**
 * A vehicle model's own shared page, asked at boot for every model there is, so each is budgeted
 * by itself and a new model takes no room from the rest: 66 KiB at most (the Little Joe).
 */
const MODEL_BUDGET = 96 * 1024;
const MODEL_PAGE = /^rolling-shared-(loco|wagon)_/;

const size = (file) => statSync(`${ASSETS}/${file}`).size;
const json = (file) => JSON.parse(readFileSync(`${ASSETS}/${file}`, 'utf8'));
/** The picture of `stem`: the PNG where there is one, as `pictureFile` chooses. */
const picture = (stem) => (existsSync(`${ASSETS}/${stem}.png`) ? `${stem}.png` : `${stem}.webp`);

/** The pictures a group loads at boot, as `AtlasRegistry.registerFile` asks for them. */
function groupPictures(name) {
  if (!existsSync(`${ASSETS}/${name}.json`)) return [];
  const own = json(`${name}.json`);
  const pages = Array.from({ length: (own.pages ?? 1) - 1 }, (_, i) => `${name}-${i + 2}`);
  const further = [...(own.shared ?? []), ...pages].filter((n) =>
    existsSync(`${ASSETS}/${n}.json`),
  );
  return [name, ...further].map((stem) => picture(stem));
}

function trackMaterials() {
  const { lines } = json('track-materials/materials.json');
  return Object.entries(lines).flatMap(([line, set]) =>
    ['bed', 'edge', 'sleeper', 'tufts', 'post']
      .filter((name) => name in set)
      .map((name) => `track-materials/${line}/${name}.png`),
  );
}

describe('the weight of a first start', () => {
  const loading = Array.from({ length: LOADING_PICTURES }, (_, i) => picture(`loading-${i + 1}`));
  const files = [
    ...ATLAS_GROUPS.flatMap((g) => groupPictures(g.name)),
    // one loading picture is shown: the heaviest is counted
    loading.sort((a, b) => size(b) - size(a))[0],
    ...['terrain-surfaces', 'wild-surfaces'].map(picture),
    ...Object.values(BRIDGE_SURFACE_FILES).map((n) => picture(`bridge-surface-${n}`)),
    ...trackMaterials(),
  ];

  it('keeps the pictures asked for at boot under the budget', () => {
    expect(files.length).toBeGreaterThan(50);
    const rest = files.filter((f) => !MODEL_PAGE.test(f));
    const total = rest.reduce((sum, f) => sum + size(f), 0);
    const largest = [...rest]
      .sort((a, b) => size(b) - size(a))
      .slice(0, 5)
      .map((f) => `${f} ${(size(f) / MiB).toFixed(1)}`);
    expect(
      total / MiB,
      `pictures of public/assets asked at boot (ATLAS_GROUPS in src/art/index.ts); the largest, MiB: ${largest.join(', ')}. Run node tools/webp-assets.mjs, or make a group load when first wanted`,
    ).toBeLessThanOrEqual(BUDGET / MiB);
  });

  it('keeps each vehicle model’s page asked at boot under its budget', () => {
    const own = files.filter((f) => MODEL_PAGE.test(f));
    expect(own.length).toBeGreaterThan(20);
    for (const f of own)
      expect(
        size(f) / 1024,
        `${f}, asked at every start (rolling.json "shared"): fewer or smaller frames in it`,
      ).toBeLessThanOrEqual(MODEL_BUDGET / 1024);
  });

  it('ships no PNG that would be smaller as a WebP', () => {
    // a PNG whose WebP came out no smaller would be listed here by name
    const keep = [];
    const left = readdirSync(ASSETS, { recursive: true, encoding: 'utf8' })
      .map((f) => f.split(sep).join('/'))
      .filter((f) => f.endsWith('.png') && !staysPng(f) && !keep.includes(f));
    expect(left, 'run node tools/webp-assets.mjs and commit what it leaves').toEqual([]);
  });
});
