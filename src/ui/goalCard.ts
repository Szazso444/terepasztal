/**
 * The goal card, under the goal line: the train being put together, what it still needs, and the one
 * next step (`goalCardView.ts` holds the figures). With no goal it offers the next two trains. It
 * folds to its first line by CSS while a panel or the tool card is open (`goalCard.css`).
 */
import { sfx } from '../engine/audio';
import type { AtlasRegistry } from '../engine/atlas';
import { craftTier } from '../gacha/crafting';
import { itemDef, itemKind } from '../gacha/items';
import { goalSteps, type GoalStep } from '../sim/goalSteps';
import { gateSpots, gateWords } from './depotView';
import { stationDef } from '../sim/stations';
import type { Train } from '../sim/trains';
import { cargoName, cargoWord } from '../sim/cargo';
import type { GoalPlan, TrainGoal } from '../sim/trainGoal';
import type { TrainLoop } from '../sim/trainLoop';
import { nextGoals } from '../sim/suggestTrain';
import { STR } from '../strings';
import { PlaceSlot, aboutDays, adviceWords, type AdviceDoer } from './adviceLine';
import { btn, el, fmtInt } from './dom';
import { vehicleArt } from './economyParts';
import {
  blockerWords,
  changeLine,
  consistCells,
  deliveries,
  goalKey,
  materials,
  spent,
  stepBlocker,
  type BlockerNames,
  type ConsistCell,
} from './goalCardView';
import { costChips, resIcon, setRich } from './resIcon';
import { costRich } from './resTokens';
import { loopOffer, sendStep, stopFor, type LoopOffer, type SendStep } from './sendView';
import { ageName } from './saveSlots';
import { ttAttach, ttText } from './tooltip';
import './goalCard.css';

/** How long a row shows what has just come in, ms. */
const PULSE_MS = 1500;
/** A first train, or a reached goal, has this long in view before trains are proposed, game s. */
const OFFER_AFTER = 12;
/** The proposed trains are worked out again no oftener than this, ms: it weighs many consists. */
const NEXT_MS = 3000;
/** How often the gate and the line are asked, ms: it looks for a route. */
const SEND_MS = 500;
/** How long the line about spent material stays, ms. */
const USED_MS = 30000;
/** Goods a train burns under way. */
const FUELS = new Set(['coal', 'oil', 'water']);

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
      const short = loop.plan(goal).rows.flatMap((r) => (r.short > 0 ? [r.id] : []));
      const def = stationDef(stopFor(goal, short, economy.tier));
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
  when: HTMLElement;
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
    const made = new Set(loop.deps.builder.stations.flatMap((s) => s.producedCargo()));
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
      const said = changeLine(goal, owned, biggest, plan.unlearned.length > 0, made);
      const price = costChips(atlas, plan.cost);
      b.replaceChildren(
        consistStrip(atlas, consistCells(goal, plan.toBuild)),
        el('span', { class: 'gc-engine', text: said.engine }),
        el('span', { class: 'gc-change', text: said.brings }),
        ...(price.length
          ? [el('span', { class: 'gc-price' }, el('span', { text: STR.sendStep.costs }), ...price)]
          : []),
      );
      b.setAttribute('aria-label', `${STR.goalCard.pick}: ${said.engine}. ${said.brings}`);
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
  private readonly usedLine = el('div', { class: 'gc-used' });
  private readonly more = el('div', { class: 'gc-more' });
  private readonly slot: PlaceSlot;
  private readonly gold: HTMLButtonElement;
  private readonly anyway: HTMLButtonElement;
  private readonly loopToo: HTMLButtonElement;
  private readonly say = el('div', { class: 'gc-say' });
  private goldAct: () => void = () => this.send();
  private sendCache: { key: string; at: number; value: SendStep | null } | null = null;
  private offerCache: { key: string; at: number; value: LoopOffer | null } | null = null;
  /** the store as last shown, and what has gone from it since the goal was set */
  private seen = new Map<string, number>();
  /** what has just come in, shown on its row or cell until `until` */
  private readonly came = new Map<string, { n: number; until: number }>();
  private days = new Map<string, number | null>();
  private daysAt = -Infinity;
  private readonly used = new Map<string, { n: number; at: number }>();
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
    this.gold = btn(STR.goalCard.buildAndSend, () => this.goldAct(), 'gc-gold');
    this.anyway = btn(STR.sendStep.sendAnyway, () => this.send(), 'small gc-anyway');
    this.loopToo = btn(
      STR.sendStep.layLoop,
      () => {
        const step = this.sendCache?.value;
        if (step) h.act({ kind: 'loop', depotId: step.depot.id, cls: step.cls });
      },
      'small gc-anyway',
    );
    ttAttach(this.say, 'goal-gates', () => {
      const report = this.report();
      return report ? [ttText(report)] : [];
    });
    this.train.addEventListener('click', () => h.act({ kind: 'depot' }));
    ttAttach(this.train, 'goal-train', () => [ttText(STR.goalCard.openHint)]);
    this.goalBody = el(
      'div',
      { class: 'gc-body' },
      this.pips,
      this.rowsBox,
      this.more,
      this.doneLine,
      this.usedLine,
      this.slot.root,
      this.jam,
      this.say,
      this.gold,
      this.anyway,
      this.loopToo,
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
    // a refusal is not said again here: the card asks the gate and shows what is in the way
    if (res.kind === 'sent') this.h.sent(res.train, res.built);
    this.sendCache = null;
    this.update(true);
  }

  private sendNow(goal: TrainGoal): SendStep | null {
    const key = goalKey(goal);
    const now = performance.now();
    const held = this.sendCache;
    if (held && held.key === key && now - held.at < SEND_MS) return held.value;
    const value = sendStep(goal, this.h.loop.deps);
    this.sendCache = { key, at: now, value };
    return value;
  }

  /** The loop the game would lay, asked no oftener than the gate is: it looks for a place. */
  private offerNow(goal: TrainGoal): LoopOffer | null {
    const key = goalKey(goal);
    const now = performance.now();
    const held = this.offerCache;
    if (held && held.key === key && now - held.at < SEND_MS) return held.value;
    const value = loopOffer(this.h.loop, goal);
    this.offerCache = { key, at: now, value };
    return value;
  }

  /** The game's own words, gate by gate, with the gates named by their side. */
  private report(): string | null {
    const step = this.sendCache?.value;
    if (!step?.report) return null;
    return gateWords(step.report, gateSpots(step.depot, step.depot.gateTiles()));
  }

  /** The last step: one sentence at most, and one gold button that is the next thing to do. */
  private drawSend(ready: boolean, step: SendStep | null, offer: LoopOffer | null) {
    const S = STR.sendStep;
    let text = '';
    let gold: string = STR.goalCard.buildAndSend;
    let act = () => this.send();
    const kind = ready ? (step?.kind ?? 'ready') : null;
    if (kind === 'ready') {
      if (step?.insteadOf) text = S.elsewhere(step.depot.name);
    } else if (kind === 'jam') {
      const { depot, cls } = step!;
      text = S.jam;
      gold = offer ? S.layLoopFor(costRich(offer.cost)) : S.layLoop;
      act = offer
        ? () => {
            offer.lay();
            this.sendCache = null;
            this.offerCache = null;
            this.update(true);
          }
        : () => this.h.act({ kind: 'loop', depotId: depot.id, cls });
    } else if (kind === 'busy') text = S.busy;
    else if (kind === 'noStation') {
      text = S.noStation;
      const goal = this.h.loop.goal!;
      const stop = goalNames(this.h.loop).stop(goal);
      gold = S.place(stop.name);
      act = () => this.h.act({ kind: 'build', maker: 'station', defId: stop.defId });
    } else if (kind === 'noTrack' || kind === 'noWay') {
      const { depot, cls } = step!;
      text = kind === 'noTrack' ? S.noTrack : S.noWay;
      gold = STR.goalCard.trackButton;
      act = () => this.h.act({ kind: 'track', depotId: depot.id, cls });
    }
    this.goldAct = act;
    setRich(this.gold, gold);
    this.gold.disabled = kind === 'busy' || (kind === 'jam' && offer?.affordable === false);
    this.gold.style.display = ready ? '' : 'none';
    this.anyway.style.display = kind === 'jam' ? '' : 'none';
    this.say.textContent = text;
    this.say.classList.toggle('calm', kind === 'ready' || kind === 'busy');
  }

  /**
   * Arrivals since the card was last looked at, after a screen or a fast-forward too: each stands
   * at its row for a moment. `seen` is the store as last shown, updated here.
   */
  private lookAt(rows: GoalPlan['rows'], visible: boolean, now: number) {
    if (!visible) return;
    for (const r of rows) {
      const had = this.seen.get(r.id);
      const n = had === undefined ? 0 : Math.floor(r.have) - Math.floor(had);
      if (n > 0 && had! < r.need) this.came.set(r.id, { n, until: now + PULSE_MS });
    }
  }

  private arrival(id: string, now: number): string {
    const c = this.came.get(id);
    return c && now < c.until ? `+${fmtInt(c.n)}` : '';
  }

  /** "about 2 days" for each short material, where it is known. */
  private daysLeft(rows: GoalPlan['rows'], now: number) {
    if (now - this.daysAt < 1000 && rows.every((r) => this.days.has(r.id))) return this.days;
    this.daysAt = now;
    this.days = new Map(
      rows.map((r) => {
        const a = this.h.loop.advice(r.id, r.need);
        return [r.id, a.fix?.kind === 'wait' ? a.fix.days : a.daysLeft];
      }),
    );
    return this.days;
  }

  /** What has gone from the store since it was last shown, said quietly. */
  private drawUsed(rows: GoalPlan['rows'], visible: boolean, now: number) {
    if (visible) {
      for (const { id, used } of spent(this.seen, rows))
        this.used.set(id, { n: (this.used.get(id)?.n ?? 0) + used, at: now });
      this.seen = new Map(rows.map((r) => [r.id, r.have]));
    }
    const said = [...this.used]
      .filter(([, u]) => now - u.at < USED_MS)
      .map(([id, u]) =>
        (FUELS.has(id) ? STR.sendStep.burnt : STR.sendStep.used)(cargoWord(id), u.n),
      );
    this.usedLine.textContent = said.join(' · ');
  }

  /** Look at the goal and write what differs; `hidden` keeps the card away (not the field view). */
  update(visible: boolean) {
    const goal = this.h.loop.goal;
    if (goal) this.drawGoal(goal, visible);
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
    this.seen.clear();
    this.used.clear();
    this.came.clear();
    this.days.clear();
    this.sendCache = null;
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

  private drawGoal(goal: TrainGoal, visible: boolean) {
    const { loop, atlas } = this.h;
    const now = performance.now();
    const key = goalKey(goal);
    if (key !== this.key) {
      this.forget();
      this.key = key;
      for (const r of this.rows.values()) r.root.remove();
      this.rows.clear();
      restart(this.root, 'arrived');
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
    this.lookAt(plan.rows, visible, now);
    const days = this.daysLeft(mats.rows, now);
    const shown = mats.rows.map((r) => {
      const p = this.rows.get(r.id) ?? this.addRow(r.id);
      p.count.textContent = `${fmtInt(Math.floor(r.have))} / ${fmtInt(r.need)}`;
      p.fill.style.width = `${Math.min(100, (r.have / r.need) * 100)}%`;
      const add = this.arrival(r.id, now);
      if (add && p.added.textContent !== add) restart(p.root, 'tick');
      p.added.textContent = add;
      const left = days.get(r.id);
      p.when.textContent = left === null || left === undefined ? '' : aboutDays(left);
      return p.root;
    });
    if (
      shown.some((r, i) => this.rowsBox.children[i] !== r) ||
      shown.length !== this.rowsBox.childElementCount
    )
      this.rowsBox.replaceChildren(...shown);
    this.more.textContent = mats.more && !early ? STR.goalCard.more(mats.more) : '';

    // those that are there, a small cell each with its figures
    const done = early ? [] : mats.done;
    const doneKey = done
      .map((r) => `${r.id} ${Math.floor(r.have)}/${Math.ceil(r.need)} ${this.arrival(r.id, now)}`)
      .join();
    if (doneKey !== this.doneKey) {
      this.doneKey = doneKey;
      this.doneLine.replaceChildren(
        ...done.map((r) => {
          const cell = el(
            'span',
            { class: 'gc-cell' },
            resIcon(atlas, r.id),
            el('span', { text: `${fmtInt(Math.floor(r.have))}/${fmtInt(Math.ceil(r.need))}` }),
          );
          const add = this.arrival(r.id, now);
          if (add) cell.append(el('span', { class: 'gc-added', text: add }));
          cell.title = cargoName(r.id);
          return cell;
        }),
      );
    }
    this.drawUsed(early ? [] : plan.rows, visible, now);
    const filled = came.some((c) => c.filled);
    if (filled) restart(this.doneLine, 'tick');

    const names = goalNames(loop);
    const next = step ? stepBlocker(step) : null;
    const blocked = next
      ? blockerWords(goal, { blockers: [next] }, names)
      : blockerWords(goal, plan, names);
    const first = mats.rows[0];
    const send = early ? null : this.sendNow(goal);
    // every line has its train and only that stands in the way: a passing loop is the other way out
    const crowded =
      !ready &&
      !first &&
      plan.blockers.length > 0 &&
      plan.blockers.every((b) => b.kind === 'stop' && b.own);
    const offer = (ready || crowded) && send?.kind === 'jam' ? this.offerNow(goal) : null;
    const loopFirst = crowded && !!offer;
    this.slot.show(
      ready || loopFirst
        ? null
        : (blocked ?? (first ? adviceWords(loop.advice(first.id, first.need)) : null)),
    );
    // one sentence: a blocker in the way speaks for itself
    this.jam.textContent = !ready && !blocked && send?.kind === 'jam' ? STR.sendStep.jam : '';
    this.drawSend(ready || loopFirst, send, offer);
    this.loopToo.style.display = crowded && !offer && send?.kind === 'jam' ? '' : 'none';
    if (loopFirst) this.anyway.style.display = 'none';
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
    const key = steps ? JSON.stringify([steps.map((s) => [s.kind, s.done]), at]) : '';
    if (key === this.pipsKey) return;
    this.pipsKey = key;
    this.pips.replaceChildren(
      ...(steps && at >= 0
        ? [
            ...steps.map((s, i) => el('i', { class: s.done ? 'done' : i === at ? 'now' : '' })),
            el('span', {
              text: `${STR.goalCard.step(at + 1, steps.length)}: ${STR.sendStep.stepName[steps[at].kind]}`,
            }),
          ]
        : []),
    );
  }

  private addRow(id: string): RowParts {
    const fill = el('i');
    const count = el('span', { class: 'gc-count' });
    const added = el('span', { class: 'gc-added' });
    const when = el('span', { class: 'gc-when' });
    const root = el(
      'div',
      { class: 'gc-row' },
      resIcon(this.h.atlas, id),
      el('span', { class: 'gc-bar' }, fill),
      count,
      added,
      when,
    );
    root.title = cargoName(id);
    const parts = { root, fill, count, added, when };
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
