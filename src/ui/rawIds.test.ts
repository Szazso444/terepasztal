import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * A panel prints a good through its name and icon (`cargoName`, the resource chip tokens), never
 * the id: an id is English and internal, and in Hungarian "wheat" is not a word. A text built by
 * interpolating a cargo field straight into a string is where an id reaches the screen.
 */
describe('no panel text carries a raw cargo id', () => {
  const dir = new URL('./', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  it('reads some files', () => expect(files.length).toBeGreaterThan(20));

  for (const f of files)
    it(f, () => {
      const src = readFileSync(new URL(f, dir), 'utf8');
      // `${x.cargo}` / `${x.res}` / `${cargoId}` standing alone in a template
      const bare = src.match(/\$\{\s*(?:[\w.]+\.)?(?:cargo|res|cargoId)\s*\}/g) ?? [];
      // an icon's path (`icons/${cargo}`) is a key, not text
      const texts = bare.filter((m) => {
        const at = src.indexOf(m);
        return !/(?:icons|structures|rolling)\/[\w_-]*$/.test(src.slice(Math.max(0, at - 40), at));
      });
      expect(texts).toEqual([]);
    });
});
