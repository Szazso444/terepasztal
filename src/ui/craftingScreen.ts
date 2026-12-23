import './workshop.css';
import { content, dataName, type LocoDef, type WagonDef } from '../data/content';
import {
  CRAFT_CONFIG,
  CRAFT_TIERS,
  craftPool,
  craftRarity,
  craftResources,
  craftTier,
  lineOpen,
  type Crafting,
  type CraftKind,
} from '../gacha/crafting';
import { itemDef, itemKind } from '../gacha/items';
import type { Inventory } from '../gacha/inventory';
import type { Economy } from '../sim/economy';
import { SHOWN_AGES } from '../sim/ages';
import { rules } from '../sim/rules';
import { scaleCost, type ResourceStore, type StoreRegistry } from '../sim/stores';
import { addToGoal, emptyGoal, type GoalPlan, type TrainGoal } from '../sim/trainGoal';
import { vehicleStanding, type VehicleDeps, type VehicleStanding } from '../sim/vehicleValue';
import { cargoWord } from '../sim/cargo';
import { sfx } from '../engine/audio';
import type { AtlasRegistry } from '../engine/atlas';
import { AGE_ORDER, STR } from '../strings';
import { el, fmtMoney } from './dom';
import { ageIcon } from './ageIcon';
import { decorateSegmented, resIcon, ScrollKeep, vehicleArt } from './economyParts';
import { actionButton, lineIcon, segmented, type FootSpec } from './kit';
import { rarityStars } from './labels';
import { lineBadge } from './lineBadge';
import type { Screen } from './modal';
import { rarityClass } from './rarityClass';
import { withIcons } from './resIcon';
import { costRich, stripRich } from './resTokens';
import { lockMark } from './toolbar';
import { ttAttach, ttDim, ttText, ttTitle } from './tooltip';
import { vehicleProperties } from './vehicleProperties';
import {
  ageBringingMore,
  defaultModel,
  goldAction,
  modelState,
  numberLine,
  stockLine,
  wantable,
  type ModelState,
} from './craftView';

const KINDS: CraftKind[] = ['loco', 'wagon'];
/** how long the three cards take to turn over, ms; the delays are in workshop.css */
const TURN_MS = 1200;

/** A model as its card and the side show it. */
interface Model {
  id: string;
  kind: CraftKind;
  owned: number;
  known: boolean;
  affordable: boolean;
  state: ModelState;
  standing: VehicleStanding;
}

/**
 * The workshop: the models of an age side by side, engines and wagons, each saying at a glance
 * whether it is owned, can be built, waits for material, is not known or comes later; the picked
 * one on the side, with what it costs and the button that puts it on a train. A recipe is drawn
 * from the head of a row, and the three cards take the screen until one is kept.
 */
export class CraftingScreen implements Screen {
  readonly id = 'crafting';
  readonly title = STR.craft.title;
  readonly icon = 'factory';
  readonly frameClass = 'wl-frame';
  /** Tab goes round the cards and the buttons */
  readonly formKeys = true;
  readonly root = el('div', { class: 'k-page wl' });
  /** set by the game: show a model in the Inspect 3D screen over this one */
  onInspect: ((defId: string) => void) | null = null;
  /** set by the game: put the model on the train being put together, in the depot */
  /** a card was kept */
  onKept: ((defId: string) => void) | null = null;
  /** the draw on screen was asked for by the goal card */
  forGoal = false;
  onWant: ((defId: string) => void) | null = null;

  private head = el('div', { class: 'wl-head' });
  private rows = el('div', { class: 'wl-rows' });
  private side = el('div', { class: 'wl-side' });
  private main = el('div', { class: 'wl-main' }, this.head, this.rows);
  private drawView = el('div', { class: 'wl-draw' });
  /** how far along each line the player has walked, kept across redraws */
  private along: Record<CraftKind, number> = { loco: 0, wagon: 0 };
  private rowsScroll = new ScrollKeep(this.rows);
  private sideScroll = new ScrollKeep(this.side);
  /** the age on show; null until the player picks one, then the current one */
  private tier: number | null = null;
  private selected: string | null = null;
  /** the player chose the model on the side */
  private picked = false;
  /** what each part last drew, so the same state draws nothing */
  private keys = { head: '', rows: '', side: '', draw: '' };
  private turning: (() => void) | null = null;

  constructor(
    private readonly crafting: Crafting,
    private readonly economy: Economy,
    /** the selected store is the one the workshop builds from and refunds into */
    private readonly stores: StoreRegistry,
    private readonly inventory: Inventory,
    private readonly now: () => number,
    private readonly toast: (m: string, k?: 'info' | 'warn' | 'good') => void,
    private readonly atlas: AtlasRegistry,
    private readonly builder: VehicleDeps['builder'],
    private readonly plan: (goal: TrainGoal) => GoalPlan,
  ) {
    this.root.append(this.main, this.side, this.drawView);
  }

  onOpen() {
    this.keys = { head: '', rows: '', side: '', draw: '' };
    this.render();
  }
  onClose() {
    this.forGoal = false;
    this.turning?.();
  }
  refresh() {
    this.rowsScroll.restore();
    this.sideScroll.restore();
    this.render();
  }
  frameFooter(): FootSpec {
    const have = stockLine(craftResources(), (k) => this.stock.get(k));
    return { note: `${STR.craft.resources(this.stores.label(this.stock))}: ${have}` };
  }

  /** The store the workshop works from: the selected one, else the grid, which holds none. */
  private get stock(): ResourceStore {
    return this.stores.selected ?? this.stores.grid;
  }
  /** The craft age the game is in. */
  private currentTier(): number {
    return [...CRAFT_TIERS].reverse().find((t) => t <= this.economy.tier) ?? 0;
  }

  private model(id: string): Model {
    const kind = itemKind(id);
    const owned = this.inventory.count(id);
    const known = this.crafting.knows(id);
    const affordable = this.crafting.canCraft(id, this.stock);
    const standing = vehicleStanding(id, {
      builder: this.builder,
      inventory: this.inventory,
      economy: this.economy,
    });
    const state = modelState({ owned, known, runsNow: standing.runsNow, affordable });
    return { id, kind, owned, known, affordable, state, standing };
  }

  /** The models of one kind of an age, the common ones first. */
  private line(kind: CraftKind, tier: number): Model[] {
    const stars = ['N', 'R', 'SR', 'SSR', 'L'];
    return craftPool(kind, tier)
      .sort((a, b) => stars.indexOf(craftRarity(a)) - stars.indexOf(craftRarity(b)))
      .map((id) => this.model(id));
  }

  // ---------------------------------------------------------------- drawing
  private render() {
    const focused = this.root.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.k
      : undefined;
    const pending = this.crafting.pending;
    this.root.classList.toggle('drawing', !!pending);
    if (pending) this.renderDraw(pending.cards, pending.kind);
    else {
      this.keys.draw = '';
      this.drawView.replaceChildren();
      this.renderLine();
    }
    if (focused) this.root.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus();
  }

  private renderLine() {
    const tier = this.tier ?? this.currentTier();
    const models = [...this.line('loco', tier), ...this.line('wagon', tier)];
    const chosen = this.picked && models.some((m) => m.id === this.selected);
    if (!chosen) {
      this.picked = false;
      this.selected = defaultModel(models);
    }
    const sel = models.find((m) => m.id === this.selected) ?? null;
    const off = KINDS.map((k) => this.crafting.drawOff(k, tier));
    const gold = goldAction({
      canDraw: off.some((o) => o === null),
      canWant: !!sel && wantable(this.facts(sel)),
      picked: this.picked,
      untried: this.crafting.known().some((id) => !this.inventory.count(id)),
    });
    // a picked model without a recipe has the gold button on the side: the rows' stay quiet
    const wishing = this.picked && !!sel && !wantable(this.facts(sel)) && sel.standing.runsNow;
    const firstTime = this.crafting.stats.unlocks === 0;

    const headKey = JSON.stringify([tier, this.economy.tier, firstTime]);
    if (headKey !== this.keys.head) {
      this.keys.head = headKey;
      this.head.replaceChildren(
        this.ageTabs(tier),
        firstTime ? el('div', { class: 'wl-hint', text: STR.workshop.hint }) : '',
      );
    }
    const rowsKey = JSON.stringify([
      tier,
      this.selected,
      gold,
      wishing,
      off,
      this.crafting.freeDraws,
      models.map((m) => [m.id, m.state, m.owned, m.standing.better, m.standing.first]),
    ]);
    if (rowsKey !== this.keys.rows) {
      this.keys.rows = rowsKey;
      const goldKind = gold === 'draw' && !wishing ? KINDS[off.findIndex((o) => o === null)] : null;
      this.rowsScroll.around(() =>
        this.rows.replaceChildren(
          ...KINDS.map((kind, i) =>
            this.section(
              kind,
              tier,
              models.filter((m) => m.kind === kind),
              off[i],
              goldKind === kind,
            ),
          ),
        ),
      );
    }
    const plan = sel ? this.plan(addToGoal(emptyGoal(), sel.id)) : null;
    const sideKey = JSON.stringify([
      sel?.id,
      sel?.state,
      sel?.owned,
      sel?.affordable,
      sel?.standing,
      gold,
      off,
      this.crafting.freeDraws,
      plan?.toBuild.length,
      plan?.rows.map((r) => [r.id, Math.floor(r.have), r.need]),
    ]);
    if (sideKey !== this.keys.side) {
      this.keys.side = sideKey;
      this.sideScroll.around(() =>
        this.side.replaceChildren(...(sel && plan ? this.detail(sel, plan, gold === 'want') : [])),
      );
    }
  }

  private facts(m: Model) {
    return { owned: m.owned, known: m.known, runsNow: m.standing.runsNow };
  }

  private ageTabs(tier: number): HTMLElement {
    const seg = segmented({
      options: CRAFT_TIERS.map((t) => ({ id: String(t), label: STR.ages.short[AGE_ORDER[t]] })),
      value: String(tier),
      cls: 'wl-ages',
      onChange: (id) => {
        this.tier = Number(id);
        this.picked = false;
        this.rowsScroll.top();
        this.along = { loco: 0, wagon: 0 };
        this.render();
      },
    });
    // a later age is locked until it begins: the lock mark, and what opens it in its title
    decorateSegmented(
      seg,
      CRAFT_TIERS.map((t) => (this.crafting.ageOpen(t) ? ageIcon(AGE_ORDER[t]) : lockMark(t))),
    );
    seg.querySelectorAll('button').forEach((b, i) => {
      const t = CRAFT_TIERS[i];
      b.dataset.k = `age-${t}`;
      if (!this.crafting.ageOpen(t)) {
        b.classList.add('wl-locked');
        b.title = STR.craft.lockedAge(STR.ages.name[AGE_ORDER[t]]);
      }
    });
    return seg;
  }

  private section(
    kind: CraftKind,
    tier: number,
    models: Model[],
    off: ReturnType<Crafting['drawOff']>,
    gold: boolean,
  ): HTMLElement {
    const W = STR.workshop;
    const price = fmtMoney(this.crafting.unlockPrice(kind, tier));
    const free = this.crafting.freeDraws > 0 && off === null;
    const label = free
      ? kind === 'loco'
        ? W.freeEngine
        : W.freeWagon
      : kind === 'loco'
        ? W.drawEngine(price)
        : W.drawWagon(price);
    const draw = actionButton(label, () => this.doDraw(kind, tier), {
      cls: gold ? 'pri' : '',
      disabled: off !== null,
    });
    draw.dataset.k = `draw-${kind}`;
    let why = '';
    if (off === 'locked') why = STR.craft.lockedAge(STR.ages.name[AGE_ORDER[tier]]);
    else if (off === 'funds') why = W.needMoney(price);
    else if (off === 'noPool') why = STR.craft.noPool;
    else if (off === 'noneUseful') {
      const age = ageBringingMore({
        tier,
        now: this.economy.tier,
        ages: SHOWN_AGES,
        pool: (t) => craftPool(kind, t),
        knows: (id) => this.crafting.knows(id),
        lineOpen,
      });
      why = age === null ? W.noMore : W.moreIn(STR.ages.name[AGE_ORDER[age]]);
    }
    return el(
      'section',
      { class: 'wl-section' },
      el(
        'div',
        { class: 'wl-shead' },
        el('h3', { text: kind === 'loco' ? W.engines : W.wagons }),
        el('span', { class: 'wl-why', text: why }),
        draw,
      ),
      this.strip(kind, models),
    );
  }

  /** One line of models, walked along sideways; the wheel over it walks too. */
  private strip(kind: CraftKind, models: Model[]): HTMLElement {
    const strip = el('div', { class: 'wl-strip' }, ...models.map((m) => this.modelCard(m)));
    const from = this.along[kind];
    strip.addEventListener('scroll', () => (this.along[kind] = strip.scrollLeft));
    strip.addEventListener(
      'wheel',
      (e) => {
        const at = strip.scrollLeft;
        strip.scrollLeft += e.deltaX || e.deltaY;
        // at either end the wheel goes on to the page
        if (strip.scrollLeft !== at) e.preventDefault();
      },
      { passive: false },
    );
    // the arrows stand only on a side that holds more, and that side fades out under them
    const arrow = (way: -1 | 1) => {
      const b = el('button', {
        class: way < 0 ? 'wl-arrow prev' : 'wl-arrow next',
        type: 'button',
        text: way < 0 ? '‹' : '›',
      });
      const label = way < 0 ? STR.sendStep.lessCards : STR.sendStep.moreCards;
      b.title = label;
      b.setAttribute('aria-label', label);
      b.dataset.k = `${kind}${way}`;
      b.addEventListener('click', () => (strip.scrollLeft += way * strip.clientWidth * 0.75));
      return b;
    };
    const root = el('div', { class: 'wl-track' }, strip, arrow(-1), arrow(1));
    const edges = () => {
      root.classList.toggle('before', strip.scrollLeft > 2);
      root.classList.toggle('after', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
    };
    strip.addEventListener('scroll', edges);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(edges).observe(strip);
    // it can be scrolled only once it is in the page
    queueMicrotask(() => {
      strip.scrollLeft = from;
      edges();
    });
    return root;
  }

  private stateText(m: Model): string {
    const W = STR.workshop;
    if (m.state === 'owned') return W.owned(m.owned);
    if (m.state === 'later') return W.later(STR.ages.short[AGE_ORDER[this.fromAge(m)]]);
    return W[m.state];
  }
  /** The age a model that cannot run yet waits for. */
  private fromAge(m: Model): number {
    return Math.max(craftTier(m.id), m.standing.opensAt);
  }

  /** A cart for the engine or a maintenance wagon holds no goods: there is no number to compare. */
  private numberText(m: Model): { text: string; tone: string } {
    const W = STR.workshop;
    const { standing } = m;
    if (m.kind === 'wagon' && !(itemDef(m.id) as WagonDef).capacity) return { text: '', tone: '' };
    const n = numberLine(standing);
    if (n.tone === 'first') return { text: W.first, tone: n.tone };
    if (n.tone === 'same') return { text: W.same, tone: n.tone };
    const words = {
      speed: [W.faster, W.slower],
      power: [W.pullsMore, W.pullsLess],
      capacity: [W.carriesMore, W.carriesLess],
    };
    const text = n.parts.map((p) => words[p.stat][p.n > 0 ? 0 : 1](Math.abs(p.n))).join(', ');
    return { text, tone: n.tone };
  }

  private numberEl(m: Model): HTMLElement {
    const { text, tone } = this.numberText(m);
    return el('span', { class: `wl-num ${tone}`, text });
  }

  private art(id: string, cls: string): HTMLElement {
    const art = vehicleArt(this.atlas, id, 3);
    return el('span', { class: `wl-pic ${cls}`.trim() }, art);
  }

  private modelCard(m: Model): HTMLElement {
    const d = itemDef(m.id);
    const hidden = !m.known && !m.owned;
    const card = el(
      'button',
      {
        type: 'button',
        class: `wl-model ${m.state} r-${rarityClass(d.rarity)}${hidden ? ' hidden-model' : ''}${
          m.id === this.selected ? ' sel' : ''
        }`,
        'data-k': `m-${m.id}`,
        'aria-pressed': String(m.id === this.selected),
      },
      this.art(m.id, ''),
      el('b', { class: 'wl-name', text: d.name }),
      el(
        'span',
        { class: 'wl-marks' },
        rarityStars(d.rarity, `rarity-${d.rarity}`),
        lineBadge(m.standing.line),
        el('span', { class: 'wl-state', text: this.stateText(m) }),
      ),
      this.numberEl(m),
    );
    card.addEventListener('click', () => {
      sfx('ui.click');
      this.selected = m.id;
      this.picked = true;
      this.render();
    });
    return card;
  }

  /** The rest about a model: what it is, its data sheet, what a build costs and may lose. */
  private sheet(m: Model): (Node | string)[] {
    const d = itemDef(m.id);
    return [
      ttTitle(el('span', { class: `rarity-${d.rarity}`, text: d.name })),
      ttDim(`${STR.craft.quality[d.rarity] ?? d.rarity} · ${this.stateText(m)}`),
      ...vehicleProperties(m.id).map((line) => ttText(...withIcons(line))),
      ttText(`${STR.workshop.cost}: `, ...withIcons(costRich(this.crafting.instanceCost(m.id)))),
      ttDim(d.era),
    ];
  }

  private statusLine(m: Model): HTMLElement {
    const W = STR.workshop;
    const line = STR.toolbar.trackClass[m.standing.line];
    return m.standing.runsNow
      ? el('div', { class: 'wl-status good', text: W.runsNow(line) })
      : el('div', {
          class: 'wl-status wait',
          text: W.runsFrom(STR.ages.name[AGE_ORDER[this.fromAge(m)]], line),
        });
  }

  /** The depot a model still needs, and what that costs; null when one stands. */
  private depotLine(m: Model): HTMLElement | null {
    const gauge = m.standing.needsDepot;
    if (!gauge) return null;
    const def = content.stations.defs.find((s) => s.depot && (s.gauge ?? 'regular') === gauge);
    if (!def) return null;
    const cost = scaleCost(def.cost, rules.buildCostMul);
    const free = !Object.values(cost).some((v) => v > 0);
    const text = free
      ? STR.workshop.depotFree(dataName(def))
      : STR.workshop.depotCost(dataName(def), costRich(cost));
    return el('div', { class: 'wl-status wait' }, ...withIcons(text));
  }

  /** What a wagon carries, or what an engine does. */
  private statsLine(id: string): HTMLElement {
    const d = itemDef(id);
    if (itemKind(id) === 'loco') {
      const l = d as LocoDef;
      return el('div', {
        class: 'wl-stats',
        text: `${STR.depot.speed} ${l.speed.toFixed(2)} · ${STR.depot.power} ${l.power} t`,
      });
    }
    const w = d as WagonDef;
    const carries = w.maintenance
      ? STR.vehicle.mends(w.mendSpeed ?? 1)
      : w.service
        ? STR.workshop.service[w.service]
        : STR.vehicle.wagon(STR.roster.carries[w.carries] ?? w.carries, w.capacity);
    return el('div', { class: 'wl-stats' }, ...withIcons(carries));
  }

  private inspectButton(id: string): HTMLElement {
    const b = actionButton(STR.craft.inspect, () => this.onInspect?.(id), {
      cls: 'small',
      icon: 'eye',
    });
    b.dataset.k = `inspect-${id}`;
    return b;
  }

  private detail(m: Model, plan: GoalPlan, gold: boolean): Node[] {
    const d = itemDef(m.id);
    const W = STR.workshop;
    const can = wantable(this.facts(m));
    const big = this.art(
      m.id,
      !m.known && !m.owned ? 'wl-big wl-silhouette' : 'wl-big wl-clickable',
    );
    big.addEventListener('click', () => this.onInspect?.(m.id));
    // the full sheet opens from the large portrait: from a card it would cover this side
    ttAttach(big, `wl:${m.id}`, () => this.sheet(m));
    const out: Node[] = [
      big,
      el('h2', { class: `rarity-${d.rarity}`, text: d.name }),
      el(
        'div',
        { class: 'wl-marks' },
        rarityStars(d.rarity, `rarity-${d.rarity}`),
        el('span', { class: `rarity-${d.rarity}`, text: STR.craft.quality[d.rarity] ?? d.rarity }),
        lineBadge(m.standing.line),
      ),
      this.statusLine(m),
    ];
    const depot = this.depotLine(m);
    if (depot) out.push(depot);
    out.push(
      el(
        'div',
        { class: 'wl-versus' },
        this.numberText(m).text && !m.standing.first ? el('small', { text: W.vsBest }) : '',
        this.numberEl(m),
        this.statsLine(m.id),
      ),
      this.costBlock(m, plan),
    );
    const actions = el('div', { class: 'wl-actions' });
    if (can) {
      const want = actionButton(W.want, () => this.onWant?.(m.id), {
        cls: gold ? 'pri wl-want' : 'wl-want',
      });
      want.dataset.k = 'want';
      actions.append(want);
    } else {
      const why = this.wishAction(m, actions);
      if (why) actions.append(el('div', { class: 'wl-nowant', text: why }));
    }
    if (m.known && this.crafting.ageOpen(craftTier(m.id))) {
      const stock = actionButton(W.stock, () => this.doCraft(m.id), {
        cls: 'small',
        disabled: !m.affordable,
        title: m.affordable
          ? undefined
          : stripRich(
              STR.craft.missing(costRich(this.stock.missing(this.crafting.instanceCost(m.id)))),
            ),
      });
      stock.dataset.k = 'stock';
      actions.append(el('div', { class: 'wl-stock' }, stock));
    }
    actions.append(this.inspectButton(m.id));
    out.push(actions);
    return out;
  }

  /**
   * A model without a recipe that could run now: one press draws three cards with it sure to be
   * among them. Returns the words instead when there is nothing to press.
   */
  private wishAction(m: Model, into: HTMLElement): string {
    const W = STR.workshop;
    if (!m.standing.runsNow) return W.waits(STR.ages.name[AGE_ORDER[this.fromAge(m)]]);
    const tier = craftTier(m.id);
    const price = fmtMoney(this.crafting.unlockPrice(m.kind, tier));
    const off = this.crafting.drawOff(m.kind, tier);
    if (off === null) {
      const label = this.crafting.freeDraws > 0 ? W.wishFree : W.wish(price);
      const draw = actionButton(label, () => this.doDraw(m.kind, tier, m.id), {
        cls: 'pri wl-want',
      });
      draw.dataset.k = 'wish';
      into.append(draw);
      return W.wishHint;
    }
    if (off !== 'funds') return W.drawFirst;
    const goal = actionButton(W.wishGoal, () => this.onWant?.(m.id), { cls: 'pri wl-want' });
    goal.dataset.k = 'wish';
    into.append(goal);
    return W.needMoney(price);
  }

  private costBlock(m: Model, plan: GoalPlan): HTMLElement {
    const box = el('div', { class: 'wl-cost' });
    if (!plan.toBuild.length) {
      const free = this.inventory.items.filter((i) => i.defId === m.id && i.assigned === null);
      box.append(el('div', { class: 'wl-status good', text: STR.workshop.freeCopy(free.length) }));
      return box;
    }
    box.append(el('small', { text: STR.workshop.cost }));
    for (const r of plan.rows) {
      box.append(
        el(
          'div',
          { class: r.short > 0 ? 'wl-row short' : 'wl-row' },
          resIcon(this.atlas, r.id),
          el('span', { text: cargoWord(r.id) }),
          el('b', { text: `${Math.floor(r.have)} / ${Math.ceil(r.need)}` }),
        ),
      );
    }
    return box;
  }

  // ---------------------------------------------------------------- the draw
  private doDraw(kind: CraftKind, tier: number, wish?: string) {
    if (!this.crafting.draw(kind, tier, wish)) return;
    sfx('gacha.pull');
    this.render();
    this.turn();
  }

  /** Turn the cards over one after the other; any click or key ends it at once. */
  private turn() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.drawView.classList.add('turning');
    const skip = (e: Event) => {
      // the click that skips must not also keep a card
      if (e.type === 'click') {
        e.stopPropagation();
        e.preventDefault();
      }
      done();
    };
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('click', skip, true);
      window.removeEventListener('keydown', skip, true);
      this.drawView.classList.remove('turning');
      this.turning = null;
    };
    const timer = window.setTimeout(done, TURN_MS);
    window.addEventListener('click', skip, true);
    window.addEventListener('keydown', skip, true);
    this.turning = done;
  }

  private renderDraw(ids: string[], kind: CraftKind) {
    const key = JSON.stringify([ids, kind]);
    if (key === this.keys.draw) return;
    this.keys = { head: '', rows: '', side: '', draw: key };
    this.drawView.replaceChildren(
      el('h2', { text: STR.workshop.pick }),
      el('div', { class: 'wl-cards' }, ...ids.map((id, i) => this.drawCard(id, i))),
    );
  }

  private drawCard(id: string, i: number): HTMLElement {
    const d = itemDef(id);
    const m = this.model(id);
    const W = STR.workshop;
    const keep = actionButton(STR.craft.keep, () => this.doChoose(id), { cls: 'wl-keep' });
    keep.dataset.k = `keep-${id}`;
    const wished = this.crafting.wished(m.kind, craftTier(id)) === id;
    const tag = m.known
      ? W.knownCard(costRich(CRAFT_CONFIG.ownedRefund))
      : wished
        ? W.goalCard
        : W.newCard;
    const big = this.art(id, 'wl-clickable');
    big.addEventListener('click', () => this.onInspect?.(id));
    const depot = this.depotLine(m);
    const face = el(
      'div',
      { class: 'wl-face' },
      el('div', { class: `wl-tag ${m.known ? 'known' : 'new'}` }, ...withIcons(tag)),
      big,
      el('h3', { class: `rarity-${d.rarity}`, text: d.name }),
      el(
        'div',
        { class: 'wl-marks' },
        rarityStars(d.rarity, `rarity-${d.rarity}`),
        lineBadge(m.standing.line),
      ),
      this.statusLine(m),
      depot ?? '',
      this.numberEl(m),
      m.kind === 'wagon' ? this.statsLine(id) : '',
      el('div', { class: 'wl-actions' }, keep, this.inspectButton(id)),
    );
    const card = el(
      'div',
      { class: `wl-card r-${rarityClass(d.rarity)}` },
      face,
      el('div', { class: 'wl-back' }, lineIcon('factory')),
    );
    card.style.setProperty('--i', String(i));
    return card;
  }

  private doChoose(id: string) {
    const pending = this.crafting.pending;
    const res = this.crafting.choose(id, this.stock);
    if (res) {
      const name = itemDef(id).name;
      if (res.owned) this.toast(STR.craft.recipeRefund(name, costRich(res.refund)), 'info');
      else {
        sfx(craftRarity(id) === 'SSR' ? 'gacha.ssr' : 'gacha.reveal');
        this.toast(STR.craft.recipeLearned(name), 'good');
      }
      // the kept model stands on the side, its button next
      this.tier = pending!.tier;
      this.selected = id;
      this.picked = true;
    }
    this.render();
    if (res) this.onKept?.(id);
    // after the strip has its place back
    queueMicrotask(() =>
      this.root
        .querySelector('.wl-model.sel')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );
    this.root.querySelector<HTMLElement>('[data-k="want"]')?.focus();
  }

  // ---------------------------------------------------------------- building into stock
  private doCraft(id: string) {
    const res = this.crafting.craft(id, this.stock, this.now());
    const name = itemDef(id).name;
    if (!res) {
      this.toast(
        STR.craft.missing(costRich(this.stock.missing(this.crafting.instanceCost(id)))),
        'warn',
      );
      return;
    }
    if (res.ok) {
      sfx('gacha.reveal');
      this.toast(STR.craft.crafted(name), 'good');
    }
    this.render();
  }
}
