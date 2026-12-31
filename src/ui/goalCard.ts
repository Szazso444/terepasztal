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
import { cargoName } from '../sim/cargo';
import { sendDepot, type GoalPlan, type TrainGoal } from '../sim/trainGoal';
import { daySeconds } from '../sim/rules';
import { depotSpot, goalStop } from '../sim/stopSpots';
import type { TrainLoop } from '../sim/trainLoop';
import { nextGoals } from '../sim/suggestTrain';
import { STR } from '../strings';
import { adviceWords, fuelWords, type AdviceDoer } from './adviceLine';
import { saleForMoney, type FuelTrouble } from '../sim/supplyAdvice';
import { btn, el, fmtInt } from './dom';
import { vehicleArt } from './economyParts';
import {
  blockerWords,
  ownLineButton,
  cardStep,
  changeLine,
  consistCells,
  deliveries,
  figures,
  goalKey,
  putAway,
  materials,
  stepBlocker,
  swapGain,
  type BlockerNames,
  type CardButton,
  type CardStep,
  type ConsistCell,
} from './goalCardView';
import { fmtMoney } from './numberFormat';
import { costChips, linkRes, linkThing, resIcon, setRich } from './resIcon';
import { loopOffer, sendStep, trackClassOf, type LoopOffer, type SendStep } from './sendView';
import { ageName } from './saveSlots';
import { ttAttach, ttText } from './tooltip';
import './goalCard.css';

/** How long a row shows what has just come in, ms. */
const PULSE_MS = 1500;
/** A first train, or a reached goal, has this long in view before trains are proposed, game s. */
const OFFER_AFTER = 12;
/** The proposed trains are worked out again no oftener than this, ms: it weighs many consists. */
const NEXT_MS = 3000;
/** How long offers stand before they are looked over, ms, and how long none at all does. */
const OFFER_MS = 30_000;
const EMPTY_MS = 12_000;
/** How often the gate and the line are asked, ms: it looks for a route. */
const SEND_MS = 500;
/** How often the fleet's fuel is looked at, ms: it looks for a way to more of it. */
const FUEL_MS = 700;

export interface GoalCardHost {
  loop: TrainLoop;
  atlas: AtlasRegistry;
  act: AdviceDoer;
  toast(m: string, k?: 'info' | 'warn' | 'good'): void;
  /** a train sent from the card: what was built is shown, then the camera goes with it */
  sent(train: Train, built: string[]): void;
  /** run a change of the world so that it can be undone (`Commands.act`) */
  run<T>(fn: () => T): T;
}

/** What the words about a goal's next step are filled in from. */
export function goalNames(loop: TrainLoop): BlockerNames {
  const { crafting, builder } = loop.deps;
  return {
    age: ageName,
    station: (id) => builder.stationById(id) ?? null,
    recipe: (defId) => {
      const kind = itemKind(defId);
      const tier = craftTier(defId);
      const off = crafting.drawOff(kind, tier);
      const price = crafting.unlockPrice(kind, tier);
      const goal = loop.goal;
      return {
        off,
        price,
        free: crafting.freeDraws > 0,
        sale:
          off === 'funds'
            ? saleForMoney(price, loop.deps, goal ? loop.plan(goal).cost : {}, true)
            : null,
        have: loop.deps.economy.money,
      };
    },
    stop: (goal) => {
      const stop = goalStop(loop, goal);
      return { defId: stop.defId, name: stationDef(stop.defId).name, at: stop.spots[0] };
    },
    gateLine: (goal) => loop.gateLine(goal),
    depotSpot: (defId) => depotSpot(loop, defId),
    needsTrack: (goal) => !goalStop(loop, goal).spots.length,
    line: (cls) => STR.toolbar.trackClass[cls],
  };
}

interface CellParts {
  root: HTMLElement;
  fill: HTMLElement;
  count: HTMLElement;
  added: HTMLElement;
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
      linkThing(cell, 'vehicle', c.defId);
      return cell;
    }),
  );
}

/**
 * The train a goal takes the place of, small, an arrow, then the new one; and in words what the new
 * one does better. Null when the goal takes no train's place, or it has gone.
 */
export function swapView(
  loop: TrainLoop,
  atlas: AtlasRegistry,
  goal: TrainGoal,
): { old: HTMLElement; said: string } | null {
  const train = goal.replaces === undefined ? null : loop.deps.fleet.byId(goal.replaces);
  if (!train) return null;
  const was = {
    locos: train.locos.map((l) => l.def.id),
    wagons: train.wagons.map((w) => w.def.id),
  };
  const old = el(
    'span',
    { class: 'gc-old', title: train.name },
    consistStrip(atlas, consistCells({ ...was, depotId: null }, [])),
    el('span', { class: 'gc-arrow', text: '→' }),
  );
  const gain = swapGain(figures(was), figures(goal));
  return { old, said: STR.goalCard.insteadOf(itemDef(goal.locos[0]).name, train.name, gain) };
}

/** The trains the game proposes, each a button that makes it the goal (the card and the reward). */
export class NextGoals {
  private goals: TrainGoal[] = [];
  private key = '';
  private at = -Infinity;

  constructor(private readonly h: Pick<GoalCardHost, 'loop' | 'atlas'>) {}

  private asked = -Infinity;

  /** The proposals now; worked out again when what they are made from has changed, or in a while. */
  get(now: number): TrainGoal[] {
    if (now - this.at < NEXT_MS) return this.goals;
    const { deps } = this.h.loop;
    const key = JSON.stringify([
      [...deps.crafting.recipes],
      deps.inventory.items.map((i) => `${i.defId}${i.assigned === null ? '' : '*'}`),
      deps.economy.tier,
      deps.builder.stations.length,
      deps.fleet.trains.map((t) => t.id),
    ]);
    this.at = now;
    // what the store holds decides too: asked again now and then, sooner while nothing is offered
    const old = now - this.asked > (this.goals.length ? OFFER_MS : EMPTY_MS);
    if (key !== this.key || old) {
      this.key = key;
      this.asked = now;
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
      const swap = swapView(loop, atlas, goal);
      const price = costChips(atlas, plan.cost);
      const more = alsoNeeds(goal, loop);
      b.replaceChildren(
        ...(swap ? [swap.old] : []),
        consistStrip(atlas, consistCells(goal, plan.toBuild)),
        el('span', { class: 'gc-engine', text: swap ? swap.said : said.engine }),
        ...(swap ? [] : [el('span', { class: 'gc-change', text: said.brings })]),
        ...(price.length
          ? [el('span', { class: 'gc-price' }, el('span', { text: STR.sendStep.costs }), ...price)]
          : []),
        ...(more ? [el('span', { class: 'gc-needs', text: more })] : []),
      );
      const label = swap ? swap.said : `${said.engine}. ${said.brings}`;
      b.setAttribute('aria-label', `${STR.goalCard.pick}: ${label}`);
      return b;
    });
  }
}

/** What a goal takes besides material: "+ recipe $4,000 · Depot · track". Empty when nothing. */
function alsoNeeds(goal: TrainGoal, loop: TrainLoop): string {
  const { crafting } = loop.deps;
  const name = STR.sendStep.stepName;
  const steps = (goalSteps(goal, loop.deps) ?? []).filter((s) => !s.done);
  const out = new Set<string>();
  for (const s of steps) {
    if (s.kind === 'materials') continue;
    if (s.kind === 'stop' && !goalStop(loop, goal).spots.length) out.add(name.track);
    if (s.kind !== 'recipe') out.add(name[s.kind]);
    else {
      const price = crafting.unlockPrice(itemKind(s.defId), craftTier(s.defId));
      out.add(crafting.freeDraws > 0 ? name.recipe : `${name.recipe} ${fmtMoney(price)}`);
    }
  }
  if (!steps.length)
    for (const b of loop.plan(goal).blockers)
      if (b.kind === 'stop') {
        if (!goalStop(loop, goal).spots.length) out.add(name.track);
        out.add(name.stop);
      } else if (b.kind === 'yard') out.add(stationDef(b.defId).name);
  return out.size ? `+ ${[...out].join(' · ')}` : '';
}

export class GoalCard {
  readonly root = el('div', { id: 'goal-card', class: 'panel' });
  readonly next: NextGoals;

  private readonly train = el('button', { class: 'gc-train', type: 'button' });
  private readonly summary = el('span', { class: 'gc-summary' });
  private readonly title = el('span', { class: 'gc-title' });
  private readonly caption = el('span', { class: 'gc-caption' });
  private readonly close: HTMLButtonElement;
  private readonly cells = el('div', { class: 'gc-cells' });
  private readonly more = el('span', { class: 'gc-more' });
  private readonly say = el('div', { class: 'gc-say' });
  private readonly main: HTMLButtonElement;
  private readonly second: HTMLButtonElement;
  private step: CardStep | null = null;
  /** when trains could first be proposed, game time; null while they cannot */
  private since: number | null = null;
  private sendCache: { key: string; at: number; value: SendStep | null } | null = null;
  private offerCache: { key: string; at: number; value: LoopOffer | null } | null = null;
  private fuelCache: { at: number; value: FuelTrouble | null } | null = null;
  /** the store as last shown */
  private seen = new Map<string, number>();
  /** what has just come in, shown on its cell until `until` */
  private readonly came = new Map<string, { n: number; until: number }>();
  private readonly goalBody: HTMLElement;
  private readonly nextBody = el('div', { class: 'gc-body gc-nexts' });
  private readonly stepBox: HTMLElement;

  private readonly parts = new Map<string, CellParts>();
  private stripKey = '';
  private nextKey = '';
  /** the goal shown, by its vehicles */
  private key = '';
  private have = new Map<string, number>();
  private wasReady: boolean | null = null;
  /** the goal "ready" has been told for */
  private told = '';
  /** when the player put the proposals away, game time (`putAway`); null while they did not */
  private dismissedAt: number | null = null;
  /** the fuel trouble put away while there is no goal, until it changes */
  private quietFuel = '';

  constructor(private readonly h: GoalCardHost) {
    this.next = new NextGoals(h);
    this.close = btn('×', () => this.drop(), 'panel-x gc-x');
    this.main = btn('', () => this.press(this.step?.button), 'gc-gold');
    this.second = btn('', () => this.press(this.step?.second), 'small gc-second');
    ttAttach(this.say, 'goal-gates', () => {
      const report = this.report();
      return report ? [ttText(report)] : [];
    });
    this.train.addEventListener('click', () => h.act({ kind: 'depot' }));
    ttAttach(this.train, 'goal-train', () => [ttText(STR.goalCard.openHint)]);
    this.stepBox = el('div', { class: 'gc-step' }, this.say, this.main, this.second);
    this.goalBody = el('div', { class: 'gc-body' }, this.cells);
    this.root.append(
      el('div', { class: 'gc-head' }, this.title, this.caption, this.summary, this.close),
      this.train,
      this.goalBody,
      this.stepBox,
      this.nextBody,
    );
    this.root.style.display = 'none';
  }

  private drop() {
    if (this.h.loop.goal) this.h.loop.setGoal(null);
    else if (this.fuelCache?.value) this.quietFuel = fuelKey(this.fuelCache.value);
    else this.dismissedAt = this.h.loop.now();
    this.update(true);
  }

  private press(b: CardButton | undefined) {
    if (!b || b.disabled) return;
    if (b.press === 'send') this.send();
    else if (b.press === 'layLoop') {
      const goal = this.h.loop.goal;
      const offer = goal && this.offerNow(goal);
      if (offer) offer.lay();
    } else this.h.act(b.press.act);
    this.sendCache = null;
    this.offerCache = null;
    this.fuelCache = null;
    this.update(true);
  }

  /** the goal whose train goes as soon as its gate is clear */
  private queued: string | null = null;

  /** A replacement whose gate another train stands on. */
  private waiting(goal: TrainGoal): SendStep | null {
    const depot = sendDepot(goal, this.h.loop.deps);
    return (
      depot && {
        kind: 'busy',
        depot,
        insteadOf: null,
        other: null,
        cls: trackClassOf(goal),
        report: null,
      }
    );
  }

  private send() {
    const goal = this.h.loop.goal;
    if (!goal) return;
    const taken =
      goal.replaces === undefined
        ? this.sendNow(goal)?.kind === 'busy'
        : this.h.loop.waitsForGate(goal);
    if (taken) {
      this.queued = goalKey(goal);
      return;
    }
    const res = this.h.loop.buildAndSend(goal);
    // a refusal is not said again here: the card asks the gate and shows what is in the way.
    // A replacement's gate is not asked beforehand, so its refusal is said
    if (res.kind === 'refused' && goal.replaces !== undefined) this.h.toast(res.reason, 'warn');
    if (res.kind === 'sent') this.h.sent(res.train, res.built);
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
    const value = loopOffer(this.h.loop, goal, (fn) => this.h.run(fn));
    this.offerCache = { key, at: now, value };
    return value;
  }

  private fuelNow(): FuelTrouble | null {
    const now = performance.now();
    if (this.fuelCache && now - this.fuelCache.at < FUEL_MS) return this.fuelCache.value;
    const value = this.h.loop.fuelTrouble();
    this.fuelCache = { at: now, value };
    return value;
  }

  /** The game's own words, gate by gate, with the gates named by their side. */
  private report(): string | null {
    const step = this.sendCache?.value;
    if (!step?.report) return null;
    return gateWords(step.report, gateSpots(step.depot, step.depot.gateTiles()));
  }

  /** The one sentence and its buttons. */
  private drawStep(step: CardStep | null) {
    this.step = step;
    this.stepBox.style.display = step ? '' : 'none';
    const text = step?.text ?? '';
    if (this.say.dataset.said !== text) {
      this.say.dataset.said = text;
      this.say.textContent = '';
      delete this.say.dataset.rich;
      if (text) setRich(this.say, text);
    }
    this.say.className = `gc-say ${step?.tone ?? ''}`;
    const draw = (b: HTMLButtonElement, spec: CardButton | undefined) => {
      b.style.display = spec ? '' : 'none';
      if (!spec) return;
      if (b.dataset.said !== spec.label) {
        b.dataset.said = spec.label;
        setRich(b, spec.label);
      }
      b.disabled = !!spec.disabled;
    };
    draw(this.main, step?.button);
    draw(this.second, step?.second);
  }

  /**
   * Arrivals since the card was last looked at, after a screen or a fast-forward too: each stands
   * at its cell for a moment. `seen` is the store as last shown, updated here.
   */
  private lookAt(rows: GoalPlan['rows'], visible: boolean, now: number) {
    if (!visible) return;
    for (const r of rows) {
      const had = this.seen.get(r.id);
      const n = had === undefined ? 0 : Math.floor(r.have) - Math.floor(had);
      if (n > 0 && had! < r.need) this.came.set(r.id, { n, until: now + PULSE_MS });
    }
    this.seen = new Map(rows.map((r) => [r.id, r.have]));
  }

  private arrival(id: string, now: number): string {
    const c = this.came.get(id);
    return c && now < c.until ? `+${fmtInt(c.n)}` : '';
  }

  /** Look at the goal and write what differs; `hidden` keeps the card away (not the field view). */
  update(visible: boolean) {
    const goal = this.h.loop.goal;
    const trains = this.h.loop.deps.fleet.trains.length > 0;
    let trouble: FuelTrouble | null = null;
    if (goal) this.drawGoal(goal, visible);
    else {
      this.forget();
      trouble = visible && trains ? this.fuelNow() : null;
      if (trouble && fuelKey(trouble) === this.quietFuel) trouble = null;
    }
    const offering = !goal && !this.isPutAway() && trains;
    if (!offering) this.since = null;
    else this.since ??= this.h.loop.now();
    const proposals = offering && this.h.loop.now() - this.since! >= OFFER_AFTER;
    const offered = proposals && visible && !trouble ? this.next.get(performance.now()) : [];
    if (!goal) {
      this.drawNext(offered, !!trouble);
      this.drawStep(trouble ? fromFuel(trouble) : null);
    }
    this.goalBody.style.display = goal ? '' : 'none';
    this.nextBody.style.display = goal || trouble ? 'none' : '';
    this.train.style.display = goal ? '' : 'none';
    this.title.style.display = goal || trouble ? 'none' : '';
    this.caption.style.display = goal ? '' : 'none';
    this.summary.style.display = goal ? '' : 'none';
    this.root.classList.toggle('proposals', !goal && !trouble);
    this.root.classList.toggle('trouble', !!trouble);
    this.root.style.display = visible && (goal || trouble || offered.length) ? '' : 'none';
  }

  private isPutAway(): boolean {
    const away = putAway(this.dismissedAt, this.h.loop.now(), daySeconds());
    if (!away) this.dismissedAt = null;
    return away;
  }

  private forget() {
    this.key = '';
    this.wasReady = null;
    this.have.clear();
    this.seen.clear();
    this.came.clear();
    this.sendCache = null;
    this.root.classList.remove('ready');
  }

  private drawNext(goals: readonly TrainGoal[], trouble: boolean) {
    this.title.textContent = STR.goalCard.nextTitle;
    this.close.title = STR.goalCard.notNow;
    this.close.setAttribute('aria-label', STR.goalCard.notNow);
    if (trouble) return;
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
      this.stripKey = '';
      for (const r of this.parts.values()) r.root.remove();
      this.parts.clear();
      restart(this.root, 'arrived');
    }
    this.close.title = STR.goalCard.drop;
    this.close.setAttribute('aria-label', STR.goalCard.drop);
    const plan = loop.plan(goal);
    const ready = plan.ready && goal.locos.length > 0;
    const swap = goal.replaces !== undefined;

    const cells = consistCells(goal, plan.toBuild);
    const stripKey = JSON.stringify(cells);
    if (stripKey !== this.stripKey) {
      this.stripKey = stripKey;
      const old = swapView(loop, atlas, goal);
      this.train.replaceChildren(...(old ? [old.old] : []), consistStrip(atlas, cells));
      this.train.dataset.said = old?.said ?? '';
    }

    const all = loop.allRows(goal);
    const came = deliveries(this.have, all);
    this.have = new Map(all.map((r) => [r.id, r.have]));
    // a model never owned is reached step by step; the materials are the last step
    const steps = goalSteps(goal, loop.deps);
    const at = steps?.findIndex((s) => !s.done) ?? -1;
    const step: GoalStep | null = at >= 0 ? steps![at] : null;
    const early = !!step && step.kind !== 'materials';
    // the title line: what this is, and where on the way the player stands
    this.caption.textContent =
      this.train.dataset.said ||
      (goal.locos.length
        ? `${STR.goalCard.caption}: ${itemDef(goal.locos[0]).name}`
        : STR.goalCard.caption);

    const mats = materials({ rows: all });
    this.lookAt(all, visible, now);
    const shown = [...mats.rows, ...mats.done].map((r) => {
      const p = this.parts.get(r.id) ?? this.addCell(r.id);
      const short = r.short > 0;
      p.root.classList.toggle('short', short);
      // what is there needs no more figures than what the train takes of it
      p.count.textContent = short
        ? `${fmtInt(Math.floor(r.have))}/${fmtInt(Math.ceil(r.need))}`
        : `✓ ${fmtInt(Math.ceil(r.need))}`;
      p.fill.style.width = `${Math.min(100, (r.have / r.need) * 100)}%`;
      const add = this.arrival(r.id, now);
      if (add && p.added.textContent !== add) restart(p.root, 'tick');
      p.added.textContent = add;
      return p.root;
    });
    this.more.textContent = mats.more ? STR.goalCard.more(mats.more) : '';
    if (this.more.textContent) shown.push(this.more);
    if (
      shown.some((r, i) => this.cells.children[i] !== r) ||
      shown.length !== this.cells.childElementCount
    )
      this.cells.replaceChildren(...shown);

    const names = goalNames(loop);
    const next = step ? stepBlocker(step) : null;
    const blocked = next
      ? blockerWords(goal, { blockers: [next] }, names)
      : blockerWords(goal, plan, names);
    // on the way to a first engine the step is said, not the material
    const first = early || blocked ? undefined : mats.rows[0];
    // a replacement has the old train's place on the line: the gate is not in its way
    const waits = swap && ready && loop.waitsForGate(goal);
    const send = waits ? this.waiting(goal) : early || swap ? null : this.sendNow(goal);
    if (this.queued !== null && this.queued !== key) this.queued = null;
    if (this.queued && ready && send?.kind !== 'busy') {
      this.queued = null;
      this.send();
      return;
    }
    // every line has its train and only that stands in the way: a passing loop is the other way out
    const crowded =
      !ready &&
      !mats.rows.length &&
      plan.blockers.length > 0 &&
      plan.blockers.every((b) => b.kind === 'stop' && b.own);
    const offer = (ready || crowded) && send?.kind === 'jam' ? this.offerNow(goal) : null;
    // gathered at any time: it has its own button beside the step
    const lack = mats.rows[0];
    const trouble = visible ? this.fuelNow() : null;
    this.drawStep(
      cardStep({
        trouble: trouble ? fuelWords(trouble) : null,
        blocked: ready ? null : blocked,
        ready,
        send,
        offer,
        own:
          send?.kind === 'jam' && !offer
            ? ownLineButton(goal, send.depot.id, send.cls, names)
            : null,
        crowded,
        advice: lack ? adviceWords(loop.advice(lack.id, lack.need)) : null,
        stop: names.stop(goal),
        swap,
        queued: this.queued === key,
      }),
    );
    this.root.classList.toggle('ready', ready);
    this.summary.removeAttribute('title');
    delete this.summary.dataset.rich;
    if (ready) {
      this.summary.className = 'gc-summary good';
      this.summary.textContent = STR.goalCard.ready;
    } else if (first) {
      this.summary.className = 'gc-summary short';
      this.summary.replaceChildren(
        el('b', { text: fmtInt(Math.ceil(first.short)) }),
        resIcon(atlas, first.id),
      );
      this.summary.title = STR.goalCard.short(Math.ceil(first.short), cargoName(first.id));
    } else {
      // the card without its body: what is to be done, not a mark
      this.summary.className = 'gc-summary wait';
      setRich(this.summary, this.step?.text ?? '');
    }

    // "ready" is told once, on the change to it: a goal that was ready when set says nothing
    if (ready && this.wasReady === false && this.told !== key) {
      this.told = key;
      this.h.toast(STR.goalCard.readyToast, 'good');
      sfx('milestone.first');
      restart(this.root, 'arrived');
    } else if (came.some((c) => c.filled)) sfx('train.goods');
    this.wasReady = ready;
  }

  private addCell(id: string): CellParts {
    const fill = el('i');
    const count = el('span', { class: 'gc-count' });
    const added = el('span', { class: 'gc-added' });
    const root = el(
      'div',
      { class: 'gc-cell' },
      resIcon(this.h.atlas, id),
      count,
      el('span', { class: 'gc-bar' }, fill),
      added,
    );
    linkRes(root, id);
    const parts = { root, fill, count, added };
    this.parts.set(id, parts);
    return parts;
  }
}

/** The same trouble, for the player who put it away. */
function fuelKey(t: FuelTrouble) {
  return `${t.good}:${t.trains.join()}`;
}

/** A fuel trouble as the card's step, with no goal. */
function fromFuel(t: FuelTrouble): CardStep | null {
  return cardStep({
    trouble: fuelWords(t),
    blocked: null,
    ready: false,
    send: null,
    offer: null,
    crowded: false,
    advice: null,
    stop: { defId: '', name: '' },
    swap: false,
  });
}

/** Play an element's animation of a class from the start again. */
function restart(e: HTMLElement, cls: string) {
  e.classList.remove(cls);
  void e.offsetWidth;
  e.classList.add(cls);
}
