import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('\n}', at));
};

describe('the title in the top bar', () => {
  it('stands still and ends in an ellipsis where it is wider than its room', () => {
    const r = rule('.np-title');
    expect(r).toContain('text-overflow: ellipsis');
    expect(r).toContain('white-space: nowrap');
    expect(r).toContain('overflow: hidden');
  });

  it('never moves: a title that rolls is cut mid-word at every moment', () => {
    expect(css).not.toMatch(/np-roll|\.np-title\.roll/);
  });
});
