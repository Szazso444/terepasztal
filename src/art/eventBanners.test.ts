import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../data/content';
import { BANNER_IDS, eventBanner, PAINTED_BANNERS, paintedBannerUrl } from './eventBanners';

const IDS = [
  ...DEFAULT_CONTENT.events.events.map((e) => e.id),
  ...DEFAULT_CONTENT.situations.situations.map((s) => s.id),
];

describe('event banners', () => {
  it('every event and situation has a scene of its own, and no scene is left over', () => {
    expect([...BANNER_IDS].sort()).toEqual([...IDS].sort());
    expect(new Set(IDS.map(eventBanner)).size).toBe(IDS.length);
  });
  it('a scene is one closed SVG with sound numbers, the same at each call', () => {
    for (const id of [...IDS, 'no-such-event']) {
      const svg = eventBanner(id);
      expect(svg.startsWith('<svg '), id).toBe(true);
      expect(svg.endsWith('</svg>'), id).toBe(true);
      expect(svg, id).not.toMatch(/NaN|undefined|null/);
      expect(svg.match(/<g[ >]/g)?.length ?? 0, id).toBe(svg.match(/<\/g>/g)?.length ?? 0);
      expect(eventBanner(id)).toBe(svg);
    }
  });
  it('an id from a content edit never reaches the markup', () => {
    for (const id of ['"><script>', 'toString', '__proto__'])
      expect(eventBanner(id)).toBe(eventBanner('no-such-event'));
  });
  it('the painted list is the files on disk', () => {
    const files = readdirSync('public/assets')
      .map((f) => /^event_(.+)\.webp$/.exec(f)?.[1])
      .filter((s) => s !== undefined);
    expect([...PAINTED_BANNERS].sort()).toEqual(files.sort());
    expect(paintedBannerUrl('no-such-event', '/')).toBeNull();
  });
});
