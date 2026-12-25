import { beforeEach, describe, expect, it, vi } from 'vitest';
import { content } from '../data/content';
import { AGE_DEFS, LAST_AGE, LAST_SHOWN_AGE, ageStatus } from '../sim/ages';
import { CARGO } from '../sim/cargo';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { setSupplyMode, type SupplyMode } from '../sim/supply';
import { inGame, unlockKeys, type UnlockKey } from '../sim/unlocks';
import { TERRAIN_NAMES, type PropKind, type Terrain } from '../world/tiles';
import { ageNews } from './ageNews';
import { ageTip } from './ageTooltip';
import { buildCatalog, modeItems, typesInGame } from './buildBar';
import { guidePages, pageWords } from './guideContent';
import { tradable } from './marketView';
import { barGroups, makersOf, RESOURCE_GROUPS, shownCargo, usersOf } from './resourceOrder';
import { PROP_GOOD, tileGoods } from './tileTooltip';

// the hiding machinery, tried with the Hyper Age hidden
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  return { default: real.map((a) => (a.id === 'hyper' ? { ...a, hidden: true } : a)) };
});

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** The names a screen could print for a thing: only goods, works, stations and decor have one. */
const named: Partial<Record<string, { id: string; name: string }[]>> = {
  cargo: content.cargo,
  works: content.buildings,
  station: content.stations.defs,
  decor: content.decor,
};
const nameOf = (key: UnlockKey) => {
  const [kind, id] = key.split(':');
  return named[kind]?.find((d) => d.id === id)?.name;
};

const hidden = () => unlockKeys().filter((k) => !inGame(k));
const hiddenIds = (kind: string) =>
  hidden().flatMap((k) => (k.startsWith(`${kind}:`) ? [k.slice(kind.length + 1)] : []));
const hiddenNames = () => hidden().flatMap((k) => nameOf(k) ?? []);

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

describe.each(['full', 'simple'] as SupplyMode[])('nothing of a hidden age, %s chain', (mode) => {
  beforeEach(() => setSupplyMode(mode));

  it('has hidden things to look for', () => {
    expect(hiddenIds('cargo')).toContain('luxury');
    expect(hiddenIds('works')).toContain('luxury_works');
  });

  it('is on the build bar', () => {
    for (const c of buildCatalog(() => true)) {
      for (const i of modeItems(c))
        if (i.unlock) expect(inGame(i.unlock), `${c.id} ${i.key}`).toBe(true);
      for (const g of typesInGame(c) ?? [])
        if (g.id !== 'bridges' && c.id === 'track')
          expect(inGame(`line:${g.id}` as UnlockKey), g.id).toBe(true);
    }
  });

  it('is traded, on the resource bar or among the makers and users of a good', () => {
    const goods = hiddenIds('cargo');
    expect(CARGO.filter(tradable).map((c) => c.id)).not.toEqual(expect.arrayContaining(goods));
    for (const id of goods) {
      expect(shownCargo([id])).toEqual([]);
      expect(tradable({ id })).toBe(false);
    }
    const bar = barGroups(LAST_AGE, () => 1).flat();
    for (const id of goods) expect(bar).not.toContain(id);
    for (const id of RESOURCE_GROUPS.flat())
      for (const r of [...makersOf(id), ...usersOf(id)])
        expect(hiddenIds(r.kind === 'building' ? 'works' : r.kind), `${id}: ${r.id}`).not.toContain(
          r.id,
        );
  });

  it('comes out of a tile', () => {
    const props = Object.keys(PROP_GOOD) as PropKind[];
    for (const t of TERRAIN_NAMES.map((_, i) => i as Terrain))
      for (const g of tileGoods(t, props)) {
        expect(hiddenIds('cargo')).not.toContain(g.cargo);
        expect(hiddenIds(g.by === 'works' ? 'works' : 'station')).not.toContain(g.id);
      }
  });

  it('is named in the guide or in the news of an age', () => {
    const words = guidePages().map(pageWords).join('\n');
    const tips = JSON.stringify(ageTip(ageStatus(LAST_SHOWN_AGE, NONE, true)));
    for (const name of hiddenNames()) {
      expect(words, `guide: ${name}`).not.toContain(name);
      expect(tips, `age tooltip: ${name}`).not.toContain(name);
    }
    for (let i = 0; i < AGE_DEFS.length; i++) {
      const n = ageNews(i);
      for (const d of [...n.works, ...n.bridges])
        expect(hiddenIds('works'), n.id).not.toContain(d.id);
      for (const r of n.recipes) expect(inGame(`recipe:${r.works.id}:${r.id}`)).toBe(true);
    }
  });
});

const NONE = { depots: 0, population: 0, earned: 0, substations: 0, wires: 0, chunks: 0 };
