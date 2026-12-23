/**
 * The goal card, under the goal line: the train being put together, what it still needs, and the one
 * next step (`goalCardView.ts` holds the figures). With no goal it offers the next two trains. It
 * folds to its first line by CSS while a panel or the tool card is open (`goalCard.css`).
 */
import { sfx } from '../engine/audio';
import type { AtlasRegistry } from '../engine/atlas';
import { craftTier } from '../gacha/crafting';
import { itemDef, itemKind, wagonDef } from '../gacha/items';
import { goalSteps, type GoalStep } from '../sim/goalSteps';
import { sendDepot } from '../sim/trainGoal';
import { gateSpots, gateWords } from './depotView';
import { STATION_DEFS, stationDef } from '../sim/stations';
import type { Train } from '../sim/trains';
import { cargoName } from '../sim/cargo';
import type { TrainGoal } from '../sim/trainGoal';
import type { TrainLoop } from '../sim/trainLoop';
import { nextGoals } from '../sim/suggestTrain';
import { STR } from '../strings';
import { PlaceSlot, adviceWords, type AdviceDoer } from './adviceLine';
import { btn, el, fmtInt } from './dom';
import { vehicleArt } from './economyParts';
import {
  blockerWords,
  changeLine,
  consistCells,
  deliveries,
  goalKey,
  materials,
  stepBlocker,
  type BlockerNames,
  type ConsistCell,
} from './goalCardView';
import { costChips, resIcon, setRich } from './resIcon';
import { ageName } from './saveSlots';
import { ttAttach, ttText } from './tooltip';
import './goalCard.css';

/** How long a row shows what has just come in, ms. */
const PULSE_MS = 1800;
/** A first train, or a reached goal, has this long in view before trains are proposed, game s. */
const OFFER_AFTER = 12;
/** The proposed trains are worked out again no oftener than this, ms: it weighs many consists. */
const NEXT_MS = 3000;

export interface GoalCardHost {
  loop: TrainLoop;
  atlas: AtlasRegistry;
  act: AdviceDoer;
  toast(m: string, k?: 'info' | 'warn' | 'good'): void;
  /** a train sent from the card: what was built is shown, then the camera goes with it */
  sent(train: Train, built: string[]): void;
}

/** What the words about a goal's next step are filled in from. */
export function goalNames(loop: TrainLoop): BlockerNames {
  const { crafting, builder, economy } = loop.deps;
  return {
    age: ageName,
    station: (id) => builder.stationById(id) ?? null,
    recipe: (defId) => {
      const kind = itemKind(defId);
      const tier = craftTier(defId);
      return {
        off: crafting.drawOff(kind, tier),
        price: crafting.unlockPrice(kind, tier),
        free: crafting.freeDraws > 0,
      };
    },
    stop: (goal) => {
      const takes = new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
      const open = STATION_DEFS.filter((d) => !d.depot && d.tier <= economy.tier);
      const def = open.find((d) => d.produces.some((p) => takes.has(p.cargo))) ?? stationDef('farm');
      return { defId: def.id, name: def.name };
    },
    line: (cls) => STR.toolbar.trackClass[cls],
  };
}

interface RowParts {
  root: HTMLElement;
  fill: HTMLElement;
  count: HTMLElement;
  added: HTMLElement;
  until: number;
}

/** The consist as pictures, ghosts for what is still to build. */
export function consistStrip(atlas: AtlasRegistry, cells: readonly ConsistCell[]): HTMLElement {
  return el(
    'span',
    { class: 'gc-strip' },
    ...cells.map((c) => {
      const cell = el(
        'span',
        { class: c.ghost ? 'gc-car ghost' : 'gc-car' },
        vehicleArt(atlas, c.defId, 1),
        c.count > 1 ? el('b', { text: `×${c.count}` }) : null,
      );
      const name = itemDef(c.defId).name + (c.ghost ? ` · ${STR.goalCard.toBuild}` : '');
      cell.title = c.count > 1 ? `${name} ×${c.count}` : name;
      return cell;
    }),
  );
}

/** The trains the game proposes, each a button that makes it the goal (the card and the reward). */
export class NextGoals {
  private goals: TrainGoal[] = [];
  private key = '';
  private at = -Infinity;

  constructor(private readonly h: Pick<GoalCardHost, 'loop' | 'atlas'>) {}

  /** The proposals now; worked out again only when what they are made from has changed. */
  get(now: number): TrainGoal[] {
    if (now - this.at < NEXT_MS) return this.goals;
    const { deps } = this.h.loop;
    const key = JSON.stringify([
      [...deps.crafting.recipes],
      deps.inventory.items.map((i) => `${i.defId}${i.assigned === null ? '' : '*'}`),
      deps.economy.tier,
      deps.builder.stations.length,
    ]);
    this.at = now;
    if (key !== this.key) {
      this.key = key;
      this.goals = nextGoals(deps);
    }
    return this.goals;
  }

  buttons(goals: readonly TrainGoal[], picked: () => void): HTMLElement[] {
    const { loop, atlas } = this.h;
    const { fleet, inventory } = loop.deps;
    const owned = new Set(inventory.items.map((i) => i.defId));
    const biggest = Math.max(
      0,
      ...fleet.trains.map((t) => t.wagons.reduce((a, w) => a + w.def.capacity, 0)),
    );
    return goals.map((goal, i) => {
      const plan = loop.plan(goal);
      const b = btn(
        '',
        () => {
          loop.setGoal(goal);
          picked();
        },
        'gc-next',
      );
      b.dataset.k = `next${i}`;
      const change = changeLine(goal, owned, biggest, plan.unlearned.length > 0);
      b.replaceChildren(
        consistStrip(atlas, consistCells(goal, plan.toBuild)),
        el('span', { class: 'gc-price' }, ...costChips(atlas, plan.cost)),
        el('span', { class: 'gc-change', text: change }),
      );
      b.setAttribute('aria-label', `${STR.goalCard.pick}: ${change}`);
      return b;
    });
  }
}

export class GoalCard {
  readonly root = el('div', { id: 'goal-card', class: 'panel' });
  readonly next: NextGoals;

  private readonly train = el('button', { class: 'gc-train', type: 'button' });
  private readonly summary = el('span', { class: 'gc-summary' });
  private readonly title = el('span', { class: 'gc-title' });
  private readonly close: HTMLButtonElement;
  private readonly pips = el('div', { class: 'gc-steps' });
  private readonly jam = el('div', { class: 'gc-jam' });
  private readonly rowsBox = el('div', { class: 'gc-rows' });
  private pipsKey = '';
  /** when trains could first be proposed, game time; null while they cannot */
  private since: number | null = null;
  private readonly doneLine = el('div', { class: 'gc-done' });
  private readonly more = el('div', { class: 'gc-more' });
  private readonly slot: PlaceSlot;
  private readonly gold: HTMLButtonElement;
  private readonly refusal = el('div', { class: 'gc-refusal' });
  private readonly goalBody: HTMLElement;
  private readonly nextBody = el('div', { class: 'gc-body gc-nexts' });

  private readonly rows = new Map<string, RowParts>();
  private stripKey = '';
  private doneKey = '';
  private nextKey = '';
  /** the goal shown, by its vehicles */
  private key = '';
  private have = new Map<string, number>();
  private wasReady: boolean | null = null;
  /** the goal "ready" has been told for */
  private told = '';
  /** the player put the proposals away, for this page */
  private dismissed = false;

  constructor(private readonly h: GoalCardHost) {
    this.next = new NextGoals(h);
    this.slot = new PlaceSlot(h.act);
    this.close = btn('×', () => this.drop(), 'panel-x gc-x');
    this.gold = btn(STR.goalCard.buildAndSend, () => this.send(), 'gc-gold');
    this.train.addEventListener('click', () => h.act({ kind: 'depot' }));
    ttAttach(this.train, 'goal-train', () => [ttText(STR.goalCard.openHint)]);
    this.goalBody = el(
      'div',
      { class: 'gc-body' },
      this.pips,
      this.rowsBox,
      this.more,
      this.doneLine,
      this.slot.root,
      this.jam,
      this.gold,
      this.refusal,
    );
    this.root.append(
      el('div', { class: 'gc-head' }, this.train, this.title, this.summary, this.close),
      this.goalBody,
      this.nextBody,
    );
    this.root.style.display = 'none';
  }

  private drop() {
    if (this.h.loop.goal) this.h.loop.setGoal(null);
    else this.dismissed = true;
    this.update(true);
  }

  private send() {
    const goal = this.h.loop.goal;
    if (!goal) return;
    const res = this.h.loop.buildAndSend(goal);
    if (res.kind === 'refused') {
      // a gate is named by its side of the depot, never by its tile
      const depot = sendDepot(goal, this.h.loop.deps);
      this.refusal.textContent = depot
        ? gateWords(res.reason, gateSpots(depot, depot.gateTiles()))
        : res.reason;
    }
    else if (res.kind === 'failed') this.h.toast(STR.goalCard.failed, 'warn');
    else if (res.kind === 'sent') this.h.sent(res.train, res.built);
    this.update(true);
  }

  /** Look at the goal and write what differs; `hidden` keeps the card away (not the field view). */
  update(visible: boolean) {
    const goal = this.h.loop.goal;
    if (goal) this.drawGoal(goal);
    else this.forget();
    const offering = !goal && !this.dismissed && this.h.loop.deps.fleet.trains.length > 0;
    if (!offering) this.since = null;
    else this.since ??= this.h.loop.now();
    const proposals = offering && this.h.loop.now() - this.since! >= OFFER_AFTER;
    const offered = proposals && visible ? this.next.get(performance.now()) : [];
    if (!goal) this.drawNext(offered);
    this.goalBody.style.display = goal ? '' : 'none';
    this.nextBody.style.display = goal ? 'none' : '';
    this.train.style.display = goal ? '' : 'none';
    this.title.style.display = goal ? 'none' : '';
    this.summary.style.display = goal ? '' : 'none';
    this.root.classList.toggle('proposals', !goal);
    this.root.style.display = visible && (goal || offered.length) ? '' : 'none';
  }

  private forget() {
    this.key = '';
    this.wasReady = null;
    this.have.clear();
    this.refusal.textContent = '';
    this.root.classList.remove('ready');
  }

  private drawNext(goals: readonly TrainGoal[]) {
    this.title.textContent = STR.goalCard.nextTitle;
    this.close.title = STR.goalCard.notNow;
    this.close.setAttribute('aria-label', STR.goalCard.notNow);
    const key = JSON.stringify(goals.map((g) => [g, this.h.loop.plan(g).cost]));
    if (key === this.nextKey) return;
    this.nextKey = key;
    this.nextBody.replaceChildren(...this.next.buttons(goals, () => this.update(true)));
  }

  private drawGoal(goal: TrainGoal) {
    const { loop, atlas } = this.h;
    const now = performance.now();
    const key = goalKey(goal);
    if (key !== this.key) {
      this.forget();
      this.key = key;
      for (const r of this.rows.values()) r.root.remove();
      this.rows.clear();
    }
    this.close.title = STR.goalCard.drop;
    this.close.setAttribute('aria-label', STR.goalCard.drop);
    const plan = loop.plan(goal);
    const ready = plan.ready && goal.locos.length > 0;

    const cells = consistCells(goal, plan.toBuild);
    const stripKey = JSON.stringify(cells);
    if (stripKey !== this.stripKey) {
      this.stripKey = stripKey;
      this.train.replaceChildren(
        el('span', { class: 'gc-caption', text: STR.goalCard.caption }),
        consistStrip(atlas, cells),
      );
    }

    const came = deliveries(this.have, plan.rows);
    this.have = new Map(plan.rows.map((r) => [r.id, r.have]));
    // a model never owned is reached step by step; the materials are the last step
    const steps = goalSteps(goal, loop.deps);
    const at = steps?.findIndex((s) => !s.done) ?? -1;
    const step: GoalStep | null = at >= 0 ? steps![at] : null;
    const early = !!step && step.kind !== 'materials';
    this.drawPips(steps, at);
    const mats = materials(plan);
    if (early) mats.rows = [];
    const shown = mats.rows.map((r) => {
      const p = this.rows.get(r.id) ?? this.addRow(r.id);
      p.count.textContent = `${fmtInt(Math.floor(r.have))} / ${fmtInt(r.need)}`;
      p.fill.style.width = `${Math.min(100, (r.have / r.need) * 100)}%`;
      const add = came.find((c) => c.id === r.id);
      if (add?.added) {
        p.added.textContent = `+${fmtInt(add.added)}`;
        p.until = now + PULSE_MS;
        restart(p.root, 'tick');
      }
      if (now >= p.until) p.added.textContent = '';
      return p.root;
    });
    if (
      shown.some((r, i) => this.rowsBox.children[i] !== r) ||
      shown.length !== this.rowsBox.childElementCount
    )
      this.rowsBox.replaceChildren(...shown);
    this.more.textContent = mats.more && !early ? STR.goalCard.more(mats.more) : '';

    const doneKey = early ? '' : mats.done.join();
    if (doneKey !== this.doneKey) {
      this.doneKey = doneKey;
      this.doneLine.replaceChildren(
        ...(mats.done.length && !early
          ? [el('b', { text: '✓' }), ...mats.done.map((id) => resIcon(atlas, id))]
          : []),
      );
    }
    const filled = came.some((c) => c.filled);
    if (filled) restart(this.doneLine, 'tick');

    const names = goalNames(loop);
    const next = step ? stepBlocker(step) : null;
    const blocked = next
      ? blockerWords(goal, { blockers: [next] }, names)
      : blockerWords(goal, plan, names);
    const first = mats.rows[0];
    this.slot.show(
      ready ? null : (blocked ?? (first ? adviceWords(loop.advice(first.id, first.need)) : null)),
    );
    this.jam.textContent = !early && loop.jams(goal) ? STR.goalCard.jam : '';

    this.gold.style.display = ready ? '' : 'none';
    if (!ready) this.refusal.textContent = '';
    this.root.classList.toggle('ready', ready);
    if (ready) {
      setRich(this.summary, STR.goalCard.ready);
      this.summary.className = 'gc-summary good';
      delete this.summary.dataset.rich;
    } else if (early) {
      this.summary.className = 'gc-summary wait';
      this.summary.textContent = `${at + 1}/${steps!.length}`;
      delete this.summary.dataset.rich;
    } else if (first) {
      this.summary.className = 'gc-summary short';
      this.summary.replaceChildren(
        el('b', { text: fmtInt(Math.ceil(first.short)) }),
        resIcon(atlas, first.id),
      );
      this.summary.title = STR.goalCard.short(Math.ceil(first.short), cargoName(first.id));
      delete this.summary.dataset.rich;
    } else {
      this.summary.className = 'gc-summary wait';
      this.summary.textContent = '!';
      delete this.summary.dataset.rich;
    }

    // "ready" is told once, on the change to it: a goal that was ready when set says nothing
    if (ready && this.wasReady === false && this.told !== key) {
      this.told = key;
      this.h.toast(STR.goalCard.readyToast, 'good');
      sfx('milestone.first');
      restart(this.root, 'arrived');
    } else if (filled) sfx('train.goods');
    this.wasReady = ready;
  }

  /** Where the player stands on the way to a new model: a pip a step, and the number. */
  private drawPips(steps: readonly GoalStep[] | null, at: number) {
    const key = steps ? JSON.stringify([steps.map((s) => s.done), at]) : '';
    if (key === this.pipsKey) return;
    this.pipsKey = key;
    this.pips.replaceChildren(
      ...(steps && at >= 0
        ? [
            ...steps.map((s, i) =>
              el('i', { class: s.done ? 'done' : i === at ? 'now' : '' }),
            ),
            el('span', { text: STR.goalCard.step(at + 1, steps.length) }),
          ]
        : []),
    );
  }

  private addRow(id: string): RowParts {
    const fill = el('i');
    const count = el('span', { class: 'gc-count' });
    const added = el('span', { class: 'gc-added' });
    const root = el(
      'div',
      { class: 'gc-row' },
      resIcon(this.h.atlas, id),
      el('span', { class: 'gc-bar' }, fill),
      count,
      added,
    );
    root.title = cargoName(id);
    const parts = { root, fill, count, added, until: 0 };
    this.rows.set(id, parts);
    return parts;
  }
}

/** Play an element's animation of a class from the start again. */
function restart(e: HTMLElement, cls: string) {
  e.classList.remove(cls);
  void e.offsetWidth;
  e.classList.add(cls);
}
