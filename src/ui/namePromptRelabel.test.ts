import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * A question stands in one NamePrompt that the in-place language switch does not rebuild, so the
 * switch has to say its words again, or a player who changes language with "This train would run
 * empty" up is left reading English in a Hungarian game.
 */
describe('a prompt open during an in-place language switch', () => {
  const game = readFileSync(new URL('../game.ts', import.meta.url), 'utf8');
  const prompt = readFileSync(new URL('./namePrompt.ts', import.meta.url), 'utf8');

  it('is said again by applyLanguage', () => {
    expect(game).toMatch(/applyLanguage\(to: Language\)[\s\S]{0,900}namePrompt\.relabel\(/);
  });

  it('keeps what the player typed and where the focus goes back to', () => {
    const body = prompt.match(/relabel\([\s\S]*?\r?\n {2}\}\r?\n/)?.[0] ?? '';
    expect(body).toMatch(/this\.input\.value/);
    expect(body).toMatch(/this\.asker = asker/);
  });
});
