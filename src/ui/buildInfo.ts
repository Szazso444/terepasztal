import { el } from './dom';
import type { AtlasRegistry } from '../engine/atlas';
import { chipEl, costChips, setRich } from './resIcon';
import { placementReason } from './resTokens';
import type { Cost } from '../data/content';
import { controlsHint, type ToolItem } from './buildBar';
import { buildIcon, itemPicture } from './buildIcons';
import type { RunPlan } from './autoCrossing';
import type { Placement } from './buildController';
import type { Builder } from '../sim/build';
import { rules } from '../sim/rules';
import { stationDef } from '../sim/stations';
import { hasGlobalStock } from '../sim/gameMode';
import { STR } from '../strings';
import { footprintOf } from '../world/track';
import { btn } from './dom';
import { sectionHeader } from './kit';

/**
 * Who pays for the work under the pointer, read from the builder's own verdict on it
 * (`BuildController.placement`), so at the price placing it there costs: the paying store, named;
 * or, refused because no store in reach holds that price, the refusal (with the amounts the
 * nearest store lacks) and the goods it is short of. While the mode has a global stock that is the
 * payer, and the store whose shortfall is named.
 */
export interface Payment {
  ok: boolean;
  text: string;
  /** the goods the nearest store lacks; none when a store pays */
  short: string[];
}

/**
 * The payment the build card shows for `p`; null with nothing under the pointer, nothing to pay
 * (free mode, a free piece), or a refusal for another reason than the price, which the status line
 * gives.
 */
export function paymentOf(builder: Builder, p: Placement | null): Payment | null {
  if (!p) return null;
  const { check, at } = p;
  const stores = builder.stores;
  if (check.ok) {
    const payer = check.payer !== undefined ? stores.byKey(check.payer) : undefined;
    return payer ? { ok: true, text: STR.build.paidFrom(stores.label(payer)), short: [] } : null;
  }
  // refused for want of a store only when its price alone is refused at the tile it is paid at
  const paid = builder.affordable(check.cost, at.x, at.y);
  if (paid.ok) return null;
  const near = hasGlobalStock() ? stores.global : stores.nearest(at.x, at.y)[0];
  const short = Object.keys(near ? near.missing(check.cost) : check.cost);
  return { ok: false, text: placementReason(paid) ?? '', short };
}

/** A good free place for a harvester, and what one of level 1 would make there a week. */
export interface BestPlace {
  x: number;
  y: number;
  perWeek: number;
  toBuy: boolean;
}
export function placeLabel(p: BestPlace): string {
  return `${p.toBuy ? '$ ' : ''}+${Math.round(p.perWeek)} →`;
}

/** What the card says of a run being dragged. */
export interface RunView {
  /** the tiles it lays on: a curve counts its footprint */
  tiles: number;
  curves: number;
  cost: Cost;
}

/** The part of `plan` its release would lay, as `layRun` goes through it. */
export function runView(plan: RunPlan): RunView {
  let tiles = 0;
  plan.steps.forEach((s, i) => {
    if (i < plan.end && s.ok && !s.stands)
      tiles += footprintOf(s.x, s.y, s.item.kind, s.rot, s.item.cls).length;
  });
  return { tiles, curves: plan.curves, cost: plan.cost };
}

/** How many times a level 1 works runs its recipe in a week, as tuned (src/sim/buildings.ts). */
export function recipeBatches(perWeek: number): number {
  return Math.round(perWeek * rules.productionMul);
}

/** A heading of the card, with a few words at its right end. */
/**
 * The card over the build bar. For a build item: its picture, name and type with a close mark; its
 * description, cost, what it makes, where it goes and, while it is placed on the field, the store
 * that pays for it there (or why none can); while a run is dragged, its tiles and cost; then how
 * the tool is used.
 */
export class BuildInfo {
  readonly root = el('div', { id: 'build-info', class: 'panel' });
  private shown: ToolItem | null = null;
  /** what the item's card was last drawn from: a refresh leaves its close mark under the pointer */
  private itemKey = '';
  /** the close mark: put the tool down */
  onClose: (() => void) | null = null;
  /** the best free places for the harvester in hand, and the way to one: the map shows only those in view */
  places: ((defId: string) => readonly BestPlace[]) | null = null;
  onPlace: ((p: BestPlace) => void) | null = null;
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly builder: Builder,
    /** the builder's verdict on the work under the pointer (`BuildController.placement`) */
    private readonly placement: () => Placement | null,
    /** the run being dragged (`BuildController.run`): only a straight's tool lays one */
    private readonly run: () => RunPlan | null,
  ) {
    this.root.style.display = 'none';
  }
  show(item: ToolItem | null) {
    this.shown = item;
    if (item) this.renderItem(item, true);
    else this.root.style.display = 'none';
  }
  /** The line that says which store pays, or why none can (its missing goods as red chips). */
  private payLine(pay: Payment) {
    const p = el('p', { class: `bi-p ${pay.ok ? 'bi-pay' : 'red'}` });
    if (pay.ok) {
      // the store that pays is goods in a store: the crate icon leads, the name follows
      const mark = buildIcon('cargo', 14);
      mark.classList.add('bi-pay-i');
      p.append(mark);
    }
    const text = el('span', { class: 'bi-pay-t' });
    setRich(text, pay.text);
    p.append(text);
    return p;
  }
  private amounts(cost: Cost) {
    return costChips(this.atlas, cost);
  }
  /** A recipe in icons: what goes in (or its alternative), an arrow, what comes out. */
  private recipeLine(r: Pick<NonNullable<ToolItem['recipe']>, 'in' | 'out' | 'altIn'>) {
    const line = el('div', { class: 'bi-line' }, ...this.amounts(r.in));
    if (r.altIn) line.append(STR.building.or, ...this.amounts(r.altIn));
    if (Object.keys(r.in).length) line.append('→');
    line.append(...this.amounts(r.out));
    return line;
  }
  /** A button for each place: what a station there would make a week, "$" where the land is for sale. */
  private placeButtons(places: readonly BestPlace[]) {
    return el(
      'div',
      { class: 'bi-line' },
      ...places.map((p) => btn(placeLabel(p), () => this.onPlace?.(p), 'bi-place')),
    );
  }
  private renderItem(item: ToolItem, force: boolean) {
    const harvester = item.tool.kind === 'station' && !!stationDef(item.tool.defId).terrain;
    const places =
      harvester && item.tool.kind === 'station' ? (this.places?.(item.tool.defId) ?? []) : [];
    const cost = Object.entries(item.costNow ? item.costNow() : item.cost).filter(([, v]) => v > 0);
    // red: what the store that would pay lacks; off the field, what the selected store lacks
    const pay = paymentOf(this.builder, this.placement());
    const held = this.builder.stores.selected;
    const short = cost.map(([k, v]) => (pay ? pay.short.includes(k) : (held?.get(k) ?? 0) < v));
    const plan = this.run();
    const run = plan && runView(plan);
    const key = JSON.stringify([item.key, cost, short, pay?.ok, pay?.text, run, places]);
    if (!force && key === this.itemKey) return;
    this.itemKey = key;
    this.root.style.display = '';
    const costs = el('div', { class: 'bi-line' });
    if (item.costText || !cost.length)
      costs.append(el('span', { class: 'dim', text: item.costText ?? STR.build.free }));
    else
      cost.forEach(([k, v], i) =>
        costs.append(chipEl({ id: k, amount: String(Math.ceil(v)), short: short[i] }, this.atlas)),
      );
    const more = el('span', { class: 'bi-more', text: `\u25BC ${STR.toolbar.cardMore}` });
    const close = btn('', () => this.onClose?.(), 'panel-x');
    close.append(buildIcon('close', 14));
    const body = el(
      'div',
      { class: 'panel-body bi-scroll' },
      item.desc ? el('p', { class: 'bi-p', text: item.desc }) : '',
      ...(harvester
        ? [
            sectionHeader(STR.toolbar.secBest),
            places.length
              ? this.placeButtons(places)
              : el('p', { class: 'bi-p', text: STR.toolbar.noBest }),
          ]
        : []),
      // the button and its tooltip already give the price: the card names it only when the store
      // that would pay falls short (red), or when it is words rather than amounts
      ...(short.some(Boolean) || item.costText ? [sectionHeader(STR.toolbar.secCost), costs] : []),
      ...(item.recipe
        ? [
            sectionHeader(
              STR.toolbar.secMakes,
              STR.toolbar.batches(recipeBatches(item.recipe.perWeek)),
            ),
            this.recipeLine(item.recipe),
            ...(item.recipe.switches ?? []).flatMap((s) => [
              sectionHeader(STR.toolbar.secAlso, STR.toolbar.fromLevel(s.fromLevel)),
              this.recipeLine(s.recipe),
            ]),
          ]
        : []),
      ...(item.place
        ? [sectionHeader(STR.toolbar.secWhere), el('p', { class: 'bi-p', text: item.place })]
        : []),
      pay ? this.payLine(pay) : '',
      ...(run
        ? [
            sectionHeader(STR.toolbar.secRun, STR.toolbar.runSize(run.tiles, run.curves)),
            el('div', { class: 'bi-line' }, ...this.amounts(run.cost)),
          ]
        : []),
    );
    this.root.replaceChildren(
      el(
        'div',
        { class: 'panel-title' },
        itemPicture(this.atlas, item, 'bi-ic', 18),
        el('span', { class: 'panel-name', text: item.name, title: item.name }),
        item.typeLabel ? el('span', { class: 'bi-type', text: item.typeLabel }) : '',
        close,
      ),
      body,
      el('div', { class: 'panel-foot' }, el('span', { text: controlsHint(item) }), more),
    );
    // a body taller than the card scrolls: the cue at the foot says there is more below
    const cue = () =>
      more.classList.toggle('on', body.scrollTop + body.clientHeight < body.scrollHeight - 2);
    body.addEventListener('scroll', cue);
    cue();
    requestAnimationFrame(cue);
    // the run being laid stands last, and nothing can scroll a card while the button is down
    if (run) body.scrollTop = body.scrollHeight;
  }
  /**
   * Re-render affordability colours and the paying store as the stores and the pointer move. Not
   * under the pointer: the card stands on its bottom edge, so losing the payment line as the pointer
   * comes off the field would move the close mark from under it.
   */
  refresh() {
    if (this.shown && !this.root.matches(':hover')) this.renderItem(this.shown, false);
  }
}
