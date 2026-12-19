import { describe, expect, it } from 'vitest';
import { STR } from '../strings';
import { chipToken, stripRich } from './resTokens';
import { plain, richText } from './tooltipDoc';

/** Every string STR can show, each function called on stand-in arguments, with its path. */
function walk(node: unknown, path: string, out: [string, string][] = []) {
  if (typeof node === 'string') out.push([path, node]);
  else if (typeof node === 'function') {
    const tries: unknown[][] = [
      [3, 4, 5, 6],
      ['x', 3, 4, 'y'],
      // a locomotive's tanks, as `roster.fuelLine` reads them
      [{ type: 'steam', fuelCap: 3, waterCap: 4, powerPerTile: 5 }],
    ];
    for (const args of tries) {
      try {
        const r = (node as (...a: unknown[]) => unknown)(...args);
        if (typeof r === 'string') out.push([`${path}()`, r]);
      } catch {
        // a function that wants other arguments shows nothing here
      }
    }
  } else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`, out);
  return out;
}

/** a number, then a resource named in words: what a chip (amount and icon) is for */
const AMOUNT_IN_WORDS =
  /\d+(?:[.,]\d+)?\s+(wheat|wood|stone|iron|coal|food|water|oil|diesel|sand|wire|power|crude|copper)\b/i;

/** Texts that match without counting a resource: a number of power supplies, a recipe in a tip. */
const NOT_AN_AMOUNT = new Set(['STR.ages.arrived.electric()', 'STR.res.info.wheat']);

describe('a resource with a quantity', () => {
  it('is never written as a number and a name in the tables: an amount carries its icon', () => {
    const found = walk(STR, 'STR')
      .filter(([path, s]) => AMOUNT_IN_WORDS.test(s) && !NOT_AN_AMOUNT.has(path))
      .map(([path, s]) => `${path}: ${s}`);
    expect(found).toEqual([]);
  });

  it('stays an amount and an icon through a tooltip line, whose numbers are cut out as bold', () => {
    const line = `Waiting for material: ${chipToken({ id: 'wood', amount: '12', short: false })}, ${chipToken({ id: 'stone', amount: '4', short: false })}`;
    const parts = richText(line);
    // the digits of a token are not numbers to cut out of it: each is one number and one icon
    expect(parts.filter((p) => typeof p !== 'string' && 'icon' in p)).toHaveLength(2);
    expect(parts.filter((p) => typeof p !== 'string' && 'num' in p)).toEqual([
      { num: '12' },
      { num: '4' },
    ]);
    // and read as plain words it is what the words said
    expect(plain(parts)).toBe(stripRich(line));
    expect(stripRich(line)).toBe('Waiting for material: 12 wood, 4 stone');
  });

  it('is its name with the icon when no amount goes with it', () => {
    const parts = richText(`Takes ${chipToken({ id: 'wheat', amount: '', short: false })} in`);
    expect(parts.some((p) => typeof p !== 'string' && 'res' in p)).toBe(true);
  });
});
