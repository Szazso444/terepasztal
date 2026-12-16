/**
 * A set of worn frames is drawn only from all the paint it needs: a set drawn from less would be
 * registered and cached as it is, so it fails instead, and the tint goes on standing in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasImage } from '../engine/atlas';
import { wornTrackGroups } from './index';
import { generateTrackInSteps, wornPages } from './trackIllustrated';

vi.mock('./trackIllustrated', async (original) => ({
  ...(await original<typeof import('./trackIllustrated')>()),
  generateTrackInSteps: vi.fn(async (): Promise<AtlasImage> => ({
    image: {} as never,
    frames: {},
  })),
}));

const SET = { bed: [256, 170], edge: [256, 48], sleeper: [120, 15], tufts: [192, 32] };
const INDEX = {
  pxPerTile: 256,
  lines: Object.fromEntries(
    ['narrow', 'branch', 'main', 'trunk'].map((line) => [line, { degraded: SET, unusable: SET }]),
  ),
};
/** The picture that does not load in the current test, as the end of its url. */
let broken = '';

class StubImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(url: string) {
    setTimeout(() => (broken && url.endsWith(broken) ? this.onerror : this.onload)?.());
  }
}

beforeEach(() => {
  broken = '';
  vi.mocked(generateTrackInSteps).mockClear();
  vi.stubGlobal('Image', StubImage);
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(INDEX)));
  // the beds of Narrow Gauge and Branch Line are cut thinner as they load, on a canvas
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('the group of a line in one worn state', () => {
  it('is drawn from the paint of that state', async () => {
    const { name, generate } = wornTrackGroups('main', 'degraded')[1];
    expect(name).toBe('track-main-degraded-1');
    await generate();
    const [materials, worn] = vi.mocked(generateTrackInSteps).mock.calls[0];
    expect(worn).toEqual({ line: 'main', state: 'degraded', page: 1 });
    expect(materials?.lines.main?.bed).toBeInstanceOf(StubImage);
  });

  it('loads its paint once for all its pages, and has a group for each', async () => {
    const list = vi.fn(async () => new Response(JSON.stringify(INDEX)));
    vi.stubGlobal('fetch', list);
    const groups = wornTrackGroups('trunk', 'unusable');
    expect(groups).toHaveLength(wornPages('trunk'));
    expect(groups.length).toBeGreaterThan(1);
    await Promise.all(groups.map((g) => g.generate()));
    expect(list).toHaveBeenCalledOnce();
  });

  it('fails when the list of paint does not come', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(wornTrackGroups('main', 'degraded')[0].generate()).rejects.toThrow(/main/);
    expect(generateTrackInSteps).not.toHaveBeenCalled();
  });

  it.each(['bed', 'edge', 'sleeper', 'tufts'])('fails when its %s does not load', async (name) => {
    broken = `main/unusable/${name}.png`;
    await expect(wornTrackGroups('main', 'unusable')[0].generate()).rejects.toThrow(/main/);
    expect(generateTrackInSteps).not.toHaveBeenCalled();
  });

  it('fails when a line it crosses does not load: a mixed crossing takes both', async () => {
    broken = 'trunk/degraded/bed.png';
    await expect(wornTrackGroups('main', 'degraded')[0].generate()).rejects.toThrow(/trunk/);
    expect(generateTrackInSteps).not.toHaveBeenCalled();
  });

  it('does not mind a line it never meets', async () => {
    broken = 'narrow/degraded/bed.png';
    await wornTrackGroups('trunk', 'degraded')[0].generate();
    expect(generateTrackInSteps).toHaveBeenCalledOnce();
  });
});
