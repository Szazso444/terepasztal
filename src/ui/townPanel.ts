import { el, btn } from './dom';
import { STR, language } from '../strings';
import { TOWN_COLORS, type Town, type TownRegistry } from '../sim/towns';
import type { HouseRegistry } from '../sim/houses';
import type { TownCouncil } from '../sim/council';
import { townRankIndex } from '../sim/townRank';
import { councilLine } from './councilView';
import type { StoreRegistry } from '../sim/stores';
import { gameMode } from '../sim/gameMode';
import type { AtlasRegistry } from '../engine/atlas';
import { resMark } from './resIcon';
import { balanceCells, townBalance, type BalanceRow } from './townRates';
import { goodsList, townNeedsView, type NeedsView } from './needsView';
import { needsBlock } from './needsBlock';

/**
 * A town's weekly balance as rows under Makes, Uses and Net (the caller prints the title): a good's icon and name, what the town
 * makes and uses of it, and the net, red in deficit and green in surplus. The heads show only above
 * rows; a town with none says so instead. The town panel and a Townhouse's station panel print the
 * same rows.
 */
export function balanceTable(
  rows: readonly BalanceRow[],
  atlas: AtlasRegistry | null,
): HTMLElement {
  const T = STR.town;
  const table = el('div', { class: 'tb' });
  if (!rows.length) {
    table.append(el('div', { class: 'dim', text: T.noBalance }));
    return table;
  }
  table.append(
    el(
      'div',
      { class: 'tb-row tb-head' },
      el('span'),
      el('b', { text: T.made }),
      el('b', { text: T.used }),
      el('b', { text: T.net }),
    ),
  );
  for (const r of rows) {
    const c = balanceCells(r);
    table.append(
      el(
        'div',
        { class: 'tb-row' },
        el('span', {}, atlas ? resMark(atlas, r.id) : c.label),
        el('b', { text: c.made }),
        el('b', { text: c.used }),
        el('b', { class: c.tone, text: c.net }),
      ),
    );
  }
  return table;
}

/** How long the needs of the towns stand on the panel before they are counted again. */
const NEEDS_MS = 500;

/**
 * Left-hand list of towns, shown with the survey overview: colour, name, population, housing and
 * growth, how full its store is, its balance of what it makes and uses per good each week, and what
 * it still needs to be founded. Go looks at the town, and shows its store on the top bar where each store has its own.
 */
export class TownPanel {
  readonly root = el('div', { id: 'town-panel', class: 'panel' });
  private body = el('div', { class: 'panel-body' });
  private lastKey = '';
  onGo: ((t: Town) => void) | null = null;
  onRename: ((t: Town) => void) | null = null;

  constructor(
    private readonly towns: TownRegistry,
    private readonly houses: HouseRegistry | null = null,
    private readonly stores: StoreRegistry | null = null,
    private readonly atlas: AtlasRegistry | null = null,
    private readonly council: TownCouncil | null = null,
  ) {
    this.root.append(el('div', { class: 'panel-title', text: STR.town.title }), this.body);
    this.root.style.display = 'none';
  }
  show(v: boolean) {
    this.root.style.display = v ? '' : 'none';
    if (v) this.render(true);
  }
  /** Housing, growth and when the town builds next. */
  private housingLines(t: Town, needs: NeedsView | null): HTMLElement[] {
    const hs = this.houses?.townHousing(t);
    if (!hs || hs.capacity <= 0) return [];
    const T = STR.town;
    const out = [
      el('div', { class: 'sub', text: T.housing(hs.residents, hs.capacity, hs.building) }),
    ];
    const short = needs?.rows.filter((r) => r.warn).map((r) => r.cargo) ?? [];
    const still = short.length ? T.growthShort(goodsList(short)) : T.growthCapped;
    out.push(
      el('div', {
        class: 'sub',
        text: hs.growthPerDay > 0 ? T.growth(Math.round(hs.growthPerDay * 70) / 10) : still,
      }),
    );
    out.push(el('div', { class: 'sub', text: T.capacityHint }));
    return out;
  }
  /** A founded town's rank, and who governs it. */
  private councilLines(t: Town, residents: number, founded: boolean): HTMLElement[] {
    if (!founded) return [];
    const rank = STR.council.ranks[townRankIndex(residents)];
    const who = this.council ? councilLine(this.council, t) : null;
    return [el('div', { class: 'sub', text: who ? `${rank} · ${who}` : rank })];
  }
  /** The store line of a town that has a store. */
  private storeLines(t: Town): HTMLElement[] {
    const sl = this.storeLine(t);
    return sl ? [el('div', { class: 'sub', text: STR.town.store(sl.fullest, sl.cap) })] : [];
  }
  /** How full the town's store is: its fullest good against the cap per good; none without one. */
  private storeLine(t: Town): { fullest: number; cap: number } | null {
    const store = this.stores?.byKey(`town:${t.id}`);
    if (!store) return null;
    let fullest = 0;
    for (const [, n] of store.held()) fullest = Math.max(fullest, Math.floor(n));
    return { fullest, cap: store.cap('wood') };
  }
  private needsAt = 0;
  private needsSeen: (NeedsView | null)[] = [];
  private needs(t: Town): NeedsView | null {
    return this.houses && this.stores ? townNeedsView(this.houses, this.stores, t) : null;
  }
  /** What the town makes and uses of each good in a week, the worst deficit first. */
  private balance(t: Town, m: ReturnType<TownRegistry['members']>): BalanceRow[] {
    return townBalance(this.towns.production(t, m), this.towns.consumption(t, m));
  }
  render(force = false) {
    if (this.root.style.display === 'none') return;
    const list = this.towns.towns;
    // counted over every house for every town, so twice a second and not at every frame
    const now = performance.now();
    if (force || now >= this.needsAt || this.needsSeen.length !== list.length) {
      this.needsAt = now + NEEDS_MS;
      this.needsSeen = list.map((t) => this.needs(t));
    }
    const needs = this.needsSeen;
    const key = list
      .map((t, i) => {
        const m = this.towns.members(t);
        const hs = this.houses?.townHousing(t);
        const hk = hs
          ? `${hs.houses}:${hs.building}:${hs.capacity}:${hs.residents}:${hs.growthPerDay.toFixed(2)}:${hs.mul.toFixed(1)}:${hs.cramped}`
          : '';
        const sl = this.storeLine(t);
        const sk = sl ? `${sl.fullest}:${sl.cap}` : '';
        const bk = this.balance(t, m)
          .map((r) => `${r.id}${Math.round(r.made)}/${Math.round(r.used)}`)
          .join(',');
        const ck = this.council ? (councilLine(this.council, t) ?? '') : '';
        return `${language()}:${ck}:${t.id}:${t.name}:${t.color}:${this.towns.population(t, m)}:${m.houses}:${m.warehouses}:${m.stations.length}:${m.buildings.length}:${hk}:${sk}:${bk}:${JSON.stringify(needs[i])}`;
      })
      .join('|');
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    const b = this.body;
    b.innerHTML = '';
    if (!list.length) {
      b.append(el('div', { class: 'dim', text: STR.town.none }));
      return;
    }
    for (const [i, t] of list.entries()) {
      const m = this.towns.members(t);
      const want = needs[i];
      const founded = this.towns.founded(t, m);
      const col = `#${TOWN_COLORS[t.color % TOWN_COLORS.length].toString(16).padStart(6, '0')}`;
      const card = el(
        'div',
        { class: `town-card ${founded ? '' : 'unfounded'}` },
        el(
          'div',
          { class: 'town-head' },
          el('span', { class: 'town-swatch', style: `background:${col}` }),
          el('span', { class: 'name', text: t.name }),
          el('span', { class: 'num', text: `${this.towns.population(t, m)} ${STR.town.people}` }),
        ),
        ...this.councilLines(t, this.towns.population(t, m), founded),
        el('div', {
          class: 'sub',
          text: founded
            ? STR.town.summary(m.stations.length, m.buildings.length, m.houses)
            : STR.town.needs(m.houses === 0, m.warehouses === 0 && gameMode() !== 'easy'),
        }),
        ...this.housingLines(t, want),
        ...(want
          ? [el('div', { class: 'sub', text: STR.needs.title }), needsBlock(want, this.atlas)]
          : []),
        ...this.storeLines(t),
        el('div', { class: 'sub', text: STR.town.balance }),
        balanceTable(this.balance(t, m), this.atlas),
        el(
          'div',
          { class: 'row', style: 'margin:4px 0 0 0' },
          btn(STR.town.go, () => this.onGo?.(t), 'small'),
          btn(STR.town.rename, () => this.onRename?.(t), 'small'),
        ),
      );
      b.append(card);
    }
  }
}
