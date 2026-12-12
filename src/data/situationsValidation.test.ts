import { describe, expect, it, vi } from 'vitest';
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
import { DEFAULT_CONTENT, validateContent, type ContentBundle } from './content';

/** An edited copy of the shipped situations, with the first situation's nested lists replaced. */
const withFirst = (patch: Record<string, unknown>) => {
  const c = structuredClone(DEFAULT_CONTENT.situations);
  Object.assign(c.situations[0], patch);
  return { ...DEFAULT_CONTENT, situations: c } as unknown as ContentBundle;
};

describe('situations validation on malformed nested rows', () => {
  const first = () => DEFAULT_CONTENT.situations.situations[0];
  const cases: [string, () => Record<string, unknown>][] = [
    ['approaches', () => ({ approaches: [null, 7, ...first().approaches] })],
    ['stages', () => ({ stages: ['x', ...first().stages] })],
    [
      'stage choices',
      () => ({ stages: first().stages.map((s, i) => (i ? s : { ...s, choices: [null] })) }),
    ],
    ['next', () => ({ next: [null] })],
  ];
  for (const [what, patch] of cases)
    it(`reports a non-object row in ${what} instead of throwing`, () => {
      let errors: string[] = [];
      expect(() => (errors = validateContent(withFirst(patch())))).not.toThrow();
      expect(errors.some((e) => e.includes('every entry must be an object'))).toBe(true);
    });
});
