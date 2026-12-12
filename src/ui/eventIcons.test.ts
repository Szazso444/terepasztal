import { describe, expect, it } from 'vitest';
import { EVENT_ICON_IDS, eventIcon } from './eventIcons';

describe('eventIcons', () => {
  const ids = [...EVENT_ICON_IDS, 'key'] as const;
  it('has the ids of the notice tokens', () => {
    expect(EVENT_ICON_IDS).toHaveLength(22);
    expect(new Set(EVENT_ICON_IDS).size).toBe(22);
  });
  for (const id of ids)
    it(`${id} is a well-formed 24 by 24 svg in currentColor`, () => {
      const svg = eventIcon(id);
      expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 24 24"[^>]*>.+<\/svg>$/);
      expect(svg).toContain('fill="currentColor"');
      expect(svg.match(/<path /g)).toHaveLength(1);
      expect(svg).not.toMatch(/href|<image|<script/);
      expect(svg.match(/ d="([^"]+)"/)?.[1].length).toBeGreaterThan(10);
    });
});
