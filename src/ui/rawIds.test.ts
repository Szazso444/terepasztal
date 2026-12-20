import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * `.tp-note` is a flex column (one line under another), so a note's text and its resource chips
 * must be wrapped in one element: given as separate children, every amount and every comma stands
 * on a line of its own ("Waiting for material: 40 / , / 25 ...").
 */
describe('a station panel note is one line of text with its chips inside', () => {
  const src = readFileSync(new URL('./stationPanel.ts', import.meta.url), 'utf8');
  it('wraps the chips of a note in a span', () => {
    const notes = src.match(/\{ class: [^}]*tp-note[^}]*\},\s*\S+/g) ?? [];
    expect(notes.length).toBeGreaterThan(0);
    for (const n of notes) expect(n).toMatch(/\},\s*el\('span'/);
  });
});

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
