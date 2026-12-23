import { el } from './dom';
import { STR } from '../strings';
import { RESOURCE_IDS, type ResourceStore } from '../sim/stores';
import type { AtlasRegistry } from '../engine/atlas';
import { chipEl, resIcon } from './resIcon';
import { splitRich } from './resTokens';
import { MIN_DAYS, barNetText, netPerDay, netTone } from './netRate';
import { netMoneyPerDay, type MoneyWindow } from '../sim/moneyLedger';
import { ShownFlows } from '../sim/stats';
import { supplyMode, type SupplyMode } from '../sim/supply';
import { fmtMoney } from './numberFormat';
import { ttTerm, type Tooltip } from './tooltip';
import { tipBuild } from './tooltipRender';
import { resourceTip, type ResourceSnapshot } from './tooltipContent';
import { RESOURCE_GROUPS, barGroups } from './resourceOrder';
import type { TipDoc } from './tooltipDoc';
import { needsCompact } from './fit';
import { countStep, isJump } from './countUp';
import { spendIsShown } from './moneyFeed';

/** How long the money counter keeps its gain or spend colour after a change, ms. */
const GLOW_MS = 900;
/** A drop is a spend worth a colour when the drops of the last second add up to this much. */
const SPEND_WINDOW_MS = 1000;

/** What a store holds: these have a cap and open the market when clicked. */
const STOCKPILED = new Set(RESOURCE_IDS);

/** Nothing is being bought. */
const NOT_BOUGHT = new Map<string, number>();

/**
 * Second row under the top bar: funds first, then what the store it shows holds (`stores.selected`:
 * picked in Fleet or on the map, and named in the cells' tooltips) in its groups
 * (`RESOURCE_GROUPS`), each cell a term whose tooltip links the buildings that make and use it. A
 * resource shows once its age has come or it is in stock (`barGroups`); the famine warning ends it.
 */
/** the bar's own side padding (style.css `#resbar`), which a reserved end comes on top of */
const RIGHT_PAD = 11;

export class ResourceBar {
  readonly root = el('div', { id: 'resbar', class: 'strip' });
  /** the groups and the famine warning: it shrinks and clips, so nothing leaves the screen */
  private cellsBox = el('div', { class: 'res-cells' });
  /** each resource's value, and the term around its cell that is hidden or shown */
  private values = new Map<string, HTMLElement>();
  private cells = new Map<string, HTMLElement>();
  /** the net a day beside a stock: its sign and colour say whether the good is gaining or draining */
  private nets = new Map<string, HTMLElement>();
  /** each group's wrapper, with the separator before it (none before the first) */
  private groups: { root: HTMLElement; sep: HTMLElement | null }[] = [];
  private famine = el('span', { class: 'value red' });
  /** the rolling weekly flows of the store shown, worked out on `refreshFlows` */
  private flows = new ShownFlows(RESOURCE_IDS);
  /** Supplied by the game: residents, and the food they and the crews eat a week. */
  people: (() => { residents: number; foodPerWeek: number }) | null = null;
  /** Supplied by the game: the passengers waiting at the player's stations. */
  passengers: (() => number) | null = null;
  /** Supplied by the game: who makes a good now, and when the player's goal has enough of it. */
  supply: ((id: string) => TipDoc) | null = null;
  private store: ResourceStore | null = null;
  /** the name of the store shown */
  private storeName = '';
  private totals = new Map<string, number>();
  private money = 0;
  /** how the money moved over the last days (`MoneyLedger`): the net beside the funds and its tooltip */
  private moneyWindow: MoneyWindow | null = null;
  /** the counter as drawn: it counts to `money`; null until the first frame, and after a jump */
  private shownMoney: number | null = null;
  private moneyStamp = 0;
  private lastMoney: number | null = null;
  private glow: 'gain' | 'spend' | null = null;
  private glowUntil = 0;
  private dropped = 0;
  private droppedAt = 0;
  /** money a game minute each good being bought costs (`TradeDesk.spending`) */
  private buying: Map<string, number> = NOT_BOUGHT;
  private tier = 0;
  /**
   * What the shown cells were worked out from: the age, the production chain (a load can switch
   * it) and the resources that were in stock.
   */
  private laidTier = -1;
  private laidSupply: SupplyMode | null = null;
  private inStock = new Set<string>();

  constructor(atlas: AtlasRegistry, tooltip: Tooltip, onClick: (resource: string) => void) {
    RESOURCE_GROUPS.forEach((ids, i) => {
      const group = el('div', { class: 'res-group' });
      for (const id of ids) {
        const v = el('span', { class: 'value' });
        const net = el('span', { class: 'net' });
        // a span: the term around it is one
        const cell = el('span', { class: 'res' }, resIcon(atlas, id), v, net);
        const term = ttTerm(
          cell,
          tipBuild(atlas, () => this.tipOf(id)),
        );
        if (STOCKPILED.has(id)) term.addEventListener('click', () => onClick(id));
        this.values.set(id, v);
        if (STOCKPILED.has(id) || id === 'money') this.nets.set(id, net);
        this.cells.set(id, term);
        group.append(term);
      }
      const sep = i ? el('div', { class: 'res-sep' }) : null;
      if (sep) this.cellsBox.append(sep);
      this.cellsBox.append(group);
      this.groups.push({ root: group, sep });
    });
    // the good's icon in the warning, from this bar's own atlas
    this.famine.append(
      ...splitRich(STR.res.famine).map((p) =>
        typeof p === 'string' ? p : 'link' in p ? p.name : chipEl(p, atlas),
      ),
    );
    this.cellsBox.append(this.famine);
    this.root.append(this.cellsBox);
    this.famine.style.display = 'none';
    tooltip.bindTerms(this.root);
    // a window resize changes the room
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => this.fit()).observe(this.root);
  }

  /**
   * Keep `px` of the bar's right end free (the paused pill stands over it): the cells tighten or
   * lose their nets (`fit`) rather than run under it. 0 gives the end back.
   */
  reserve(px: number) {
    this.root.style.paddingRight = px > 0 ? `${px + RIGHT_PAD}px` : '';
    this.fit();
  }

  /**
   * Normal spacing when the cells fit, the `compact` spacing when they would not, and past that
   * the nets a day go (`nonet`) so the stocks stay whole. Measured from the loosest level, so the
   * answer does not depend on the last one. Called only after a relayout, when a value gets
   * longer, and on resize: never every frame.
   */
  private fit() {
    const box = this.cellsBox;
    // a hidden bar measures 0: keep the last answer
    if (!box.clientWidth) return;
    const cls = this.root.classList;
    cls.remove('compact', 'nonet');
    if (!needsCompact(box.scrollWidth, box.clientWidth)) return;
    cls.add('compact');
    if (needsCompact(box.scrollWidth, box.clientWidth)) cls.add('nonet');
  }

  /** What a cell's tooltip shows, read when it opens. */
  /** A resource's own tooltip, wherever its icon stands. */
  tipOf(id: string) {
    return [
      ...resourceTip(this.snapshot(id)),
      ...((STOCKPILED.has(id) && this.supply?.(id)) || []),
    ];
  }

  private snapshot(id: string): ResourceSnapshot {
    const tier = this.tier;
    const st = this.store;
    // nothing counts money, births or passengers in and out: those tooltips show no flows
    if (id === 'money')
      return { id, have: this.money, cap: Infinity, tier, money: this.moneyWindow ?? undefined };
    if (id === 'population') {
      const p = this.people?.() ?? { residents: 0, foodPerWeek: 0 };
      return { id, have: p.residents, cap: Infinity, eats: p.foodPerWeek, tier };
    }
    if (id === 'passengers') return { id, have: this.passengers?.() ?? 0, cap: Infinity, tier };
    const flow = st ? this.flows.of(st)[id] : undefined;
    return {
      id,
      window: st ? this.flows.windowsOf(st)[id] : undefined,
      have: st?.get(id) ?? 0,
      cap: STOCKPILED.has(id) ? (st?.cap(id) ?? Infinity) : Infinity,
      total: this.totals.get(id) ?? 0,
      buying: this.buying.get(id),
      store: this.storeName,
      produced: flow?.produced ?? 0,
      consumed: flow?.consumed ?? 0,
      tier,
    };
  }

  /** Show the cells and groups `barGroups` lists, and hide the rest. */
  private layout(store: ResourceStore) {
    // what is being bought shows, in stock or not
    const shown = new Set(
      barGroups(this.tier, (id) => store.get(id) + (this.buying.get(id) ?? 0)).flat(),
    );
    for (const [id, cell] of this.cells) {
      const on = shown.has(id);
      if ((cell.style.display === 'none') === on) cell.style.display = on ? '' : 'none';
    }
    let before = false;
    RESOURCE_GROUPS.forEach((ids, i) => {
      const { root, sep } = this.groups[i];
      const on = ids.some((id) => shown.has(id));
      root.style.display = on ? '' : 'none';
      if (sep) sep.style.display = on && before ? '' : 'none';
      before ||= on;
    });
  }

  /**
   * Show `store` (with the grid's power beside it), named `label` in the tooltips; `totals` is what
   * every store holds together, for the tooltips; `buying` is the money a game minute each good being
   * bought because it ran out costs, which the bar marks in red.
   */
  update(
    store: ResourceStore,
    label: string,
    totals: Map<string, number>,
    money: number,
    tier: number,
    buying: Map<string, number> = NOT_BOUGHT,
    moneyWindow: MoneyWindow | null = null,
  ) {
    this.moneyWindow = moneyWindow;
    this.store = store;
    this.buying = buying;
    this.storeName = label;
    this.totals = totals;
    this.money = money;
    this.tier = tier;
    // the shown cells change only with the age or the chain, or when a stock crosses zero
    let relayout = tier !== this.laidTier || supplyMode() !== this.laidSupply;
    for (const id of this.cells.keys()) {
      const has = store.get(id) > 0 || (this.buying.get(id) ?? 0) > 0;
      if (has === this.inStock.has(id)) continue;
      if (has) this.inStock.add(id);
      else this.inStock.delete(id);
      relayout = true;
    }
    if (relayout) {
      this.laidTier = tier;
      this.laidSupply = supplyMode();
      this.layout(store);
    }
    // a longer value can push the bar over too: a new digit, not every frame
    let longer = relayout;
    const wins = this.flows.windowsOf(store);
    for (const [id, v] of this.values) {
      if (this.cells.get(id)!.style.display === 'none') continue;
      if (!STOCKPILED.has(id)) {
        const text =
          id === 'money'
            ? fmtMoney(this.countMoney(money))
            : `${Math.floor(id === 'population' ? (this.people?.().residents ?? 0) : (this.passengers?.() ?? 0))}`;
        if (v.textContent !== text) {
          longer ||= text.length !== v.textContent?.length;
          v.textContent = text;
        }
        if (id === 'money') {
          // the net a day beside the funds, as beside a stock; construction is not in it
          const net = moneyWindow ? netMoneyPerDay(moneyWindow, MIN_DAYS) : null;
          const nv = this.nets.get(id)!;
          const nt = barNetText(net);
          if (nv.textContent !== nt) {
            longer ||= nt.length !== nv.textContent?.length;
            nv.textContent = nt;
          }
          const tone = netTone(net);
          for (const t of ['good', 'bad', 'even'] as const) nv.classList.toggle(t, tone === t);
        }
        continue;
      }
      const have = Math.floor(store.get(id));
      const text = `${have}`;
      if (v.textContent !== text) {
        longer ||= text.length !== v.textContent?.length;
        v.textContent = text;
      }
      // what is being bought is red; a full store is amber
      const bought = (buying.get(id) ?? 0) > 0;
      this.cells.get(id)!.classList.toggle('buying', bought);
      v.classList.toggle('red', bought);
      v.classList.toggle('amber', !bought && have >= store.cap(id));
      // the net a day beside it: green, red or plain, and nothing before the first game day
      const net = netPerDay(wins[id]);
      const tone = netTone(net);
      const nv = this.nets.get(id)!;
      const nt = barNetText(net);
      if (nv.textContent !== nt) {
        longer ||= nt.length !== nv.textContent?.length;
        nv.textContent = nt;
      }
      for (const t of ['good', 'bad', 'even'] as const) nv.classList.toggle(t, tone === t);
    }
    const famine = store.famine ? '' : 'none';
    if (this.famine.style.display !== famine) {
      this.famine.style.display = famine;
      longer = true;
    }
    if (longer) this.fit();
  }
  /** The counter takes the money as it is at once (a game was loaded or begun), without counting. */
  snapMoney() {
    this.shownMoney = null;
    this.lastMoney = null;
  }
  /** Where the money counter stands on screen, for the number that floats off it; null while hidden. */
  moneyRect(): DOMRect | null {
    const v = this.values.get('money');
    if (!v || !v.isConnected) return null;
    const r = v.getBoundingClientRect();
    return r.width > 0 ? r : null;
  }
  /**
   * What the counter shows this frame, and its colour: it counts to the money rather than jumping,
   * glows green for a moment after a gain and red after a spend worth showing. Under reduced
   * motion it takes the value at once and only changes colour.
   */
  private countMoney(money: number): number {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.moneyStamp) / 1000));
    this.moneyStamp = now;
    if (this.lastMoney !== null) {
      const d = money - this.lastMoney;
      if (d > 0) {
        this.glow = 'gain';
        this.glowUntil = now + GLOW_MS;
        this.dropped = 0;
      } else if (d < 0) {
        if (now - this.droppedAt > SPEND_WINDOW_MS) this.dropped = 0;
        this.dropped -= d;
        this.droppedAt = now;
        if (spendIsShown(this.dropped)) {
          this.glow = 'spend';
          this.glowUntil = now + GLOW_MS;
        }
      }
    }
    this.lastMoney = money;
    const cell = this.values.get('money');
    if (cell) {
      const on = now < this.glowUntil ? this.glow : null;
      cell.classList.toggle('gain', on === 'gain');
      cell.classList.toggle('spend', on === 'spend');
    }
    const still =
      this.shownMoney === null ||
      isJump(this.shownMoney, money) ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    this.shownMoney = still ? money : countStep(this.shownMoney!, money, dt);
    return this.shownMoney;
  }
  /** The weekly flows are worked out again at the next `update` (the panels' refresh). */
  refreshFlows() {
    this.flows.refresh();
  }
}
