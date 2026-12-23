import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StationNote } from './stationView';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const RULE = /([^{}]+)\{([^{}]*)\}/g;

/** The `color` each selector of the stylesheet ends up with. */
function colours(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(RULE)) {
    const colour = /(?:^|;)\s*color:\s*([^;]+)/.exec(body!)?.[1];
    if (colour) for (const s of selectors!.split(',')) out.set(s.trim(), colour.trim());
  }
  return out;
}

// a station note's class comes from its data: the type makes this list complete
const STATION: Record<StationNote['cls'], true> = { amber: true, red: true, cyan: true };

describe('a coloured note', () => {
  it('has a rule that beats the grey of a plain note', () => {
    const written = readdirSync(new URL('.', import.meta.url))
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .flatMap((f) => [...read(f).matchAll(/tp-note ([a-z]+)/g)].map((m) => m[1]!));
    const sheet = colours(read('./style.css'));
    const grey = sheet.get('.tp-note');
    expect(grey).toBeDefined();
    // a class that is a colour of its own, and another one than a plain note's
    const coloured = [...new Set([...Object.keys(STATION), ...written])].filter(
      (c) => sheet.has(`.${c}`) && sheet.get(`.${c}`) !== grey,
    );
    expect(coloured.length).toBeGreaterThan(0);
    for (const c of coloured) expect(sheet.get(`.tp-note.${c}`), c).toBe(sheet.get(`.${c}`));
  });
});
