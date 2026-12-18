import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AGE_DEFS } from '../sim/ages';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { DEFAULT_SUPPLY, setSupplyMode } from '../sim/supply';
import { STR } from '../strings';
import { ageNews } from './ageNews';
import { ageNewsSentence, ageUpText } from './ageUpText';

describe('the toast that tells an age was entered', () => {
  beforeEach(() => Object.assign(rules, DEFAULT_RULES));
  afterEach(() => {
    Object.assign(rules, DEFAULT_RULES);
    setSupplyMode(DEFAULT_SUPPLY);
  });

  for (const mode of ['simple', 'full'] as const) {
    it(`names exactly what the age data opens, in the ${mode} chain`, () => {
      setSupplyMode(mode);
      const A = STR.ages.arrived;
      AGE_DEFS.forEach((def, i) => {
        const n = ageNews(i);
        const s = ageNewsSentence(i);
        const counted: [number, (c: number) => string, string][] = [
          [n.lines.length + n.bridges.length, A.track, A.place.build],
          [n.stations.length, A.stations, A.place.build],
          [n.decor.length, A.services, A.place.build],
          [n.tools.length, A.tools, A.place.build],
          [n.works.length, A.works, A.place.build],
          [n.supplies.length, A.electric, A.place.build],
          [n.locos.length, A.engines, A.place.craft],
          [n.wagons.length, A.wagons, A.place.craft],
          [n.contracts.length, A.contracts, A.place.contracts],
        ];
        for (const [count, text, place] of counted) {
          if (count > 0) {
            expect(s, `${def.id}: ${text(count)}`).toContain(text(count));
            expect(s, `${def.id}: where ${place}`).toContain(place);
          }
        }
        const opens = counted.some(([c]) => c > 0);
        if (!opens) {
          // nothing but the level: said as that, never as new works or stock
          expect(s, def.id).toBe(n.level > 1 ? A.levelOnly(n.level) : '');
        } else if (n.level > 1) expect(s, def.id).toContain(A.level(n.level));
        // a kind with nothing in it is not claimed, and a place without a kind is not sent to
        for (const [, , place] of counted)
          if (!counted.some(([c, , p]) => c > 0 && p === place)) expect(s).not.toContain(place);
        expect(ageUpText(i), def.id).toContain(STR.hud.ageUp(i));
      });
    });
  }

  it('says exactly that for an age that opens nothing but the next level', () => {
    // true of the data as it stands (Nuclear, Hyper); if content arrives, the test above holds
    for (const id of ['nuclear', 'hyper']) {
      const i = AGE_DEFS.findIndex((a) => a.id === id);
      const n = ageNews(i);
      if (n.lines.length + n.stations.length + n.works.length + n.locos.length > 0) continue;
      expect(ageNewsSentence(i)).toBe(STR.ages.arrived.levelOnly(n.level));
      expect(ageUpText(i)).not.toMatch(/stations and rolling stock/);
    }
  });
});
