import { STR } from '../strings';
import { el } from './dom';
import { ttAttach, ttText } from './tooltip';
import { setRich, withIcons } from './resIcon';
import { fmtDaysAbout } from './numberFormat';
import { paintedIcon } from './paintedIcon';

/**
 * The goal line: one line under the top bar that names the next step of a new game, from "lay track
 * out of the depot" to the first contract, driven by what the game holds and never by a timer.
 * When the six steps are done it hands over to the advisor's first tip, or the next age. The model
 * (`goalView`) is plain data in, plain data out, so it is tested under Node; `GoalLine` draws it.
 */

export const GOAL_STEPS = ['track', 'station', 'train', 'sell', 'town', 'contract'] as const;
export type GoalStepId = (typeof GOAL_STEPS)[number];

/** The least track, past the depot's gates, that counts as laid: room for a station beside it. */
export const GOAL_MIN_TRACK = 3;

/** The part of the track graph the steps read. */
export interface GoalTrack {
  key(x: number, y: number): number;
  has(x: number, y: number): boolean;
  reach(seeds: number[]): Set<number>;
}

/**
 * The tiles of track joined to a depot's rails: everything `reach` finds from the gates that carry
 * a piece. A piece laid alone on open ground is not in it, so it proves nothing.
 */
export function depotNetwork(track: GoalTrack, gates: readonly { x: number; y: number }[]) {
  const seeds = gates.filter((g) => track.has(g.x, g.y)).map((g) => track.key(g.x, g.y));
  return seeds.length ? track.reach(seeds) : new Set<number>();
}

/** Whether a network holds `GOAL_MIN_TRACK` tiles of track beyond the depots' own gates. */
export function trackBeyondGates(network: ReadonlySet<number>, gates: ReadonlySet<number>) {
  let n = 0;
  for (const k of network) if (!gates.has(k) && ++n >= GOAL_MIN_TRACK) return true;
  return false;
}

/** What the game holds, as far as the steps care. */
export interface GoalState {
  /** a stretch of track joined to a depot's rails, long enough for a station beside it, lies beyond its gates */
  trackLaid: boolean;
  /** a station that produces goods stands on track that is joined to a depot's rails */
  harvester: boolean;
  /** a train was dispatched (one stands in the fleet) */
  trainSent: boolean;
  /** goods reached a depot or town store since the game began */
  delivered: boolean;
  /** money earned in all (a sale, a contract) */
  earned: number;
  /** a producer and a station that takes its goods stand on track: a contract can be offered */
  contractPossible: boolean;
  /** open contract offers */
  offers: number;
  /** a contract is accepted, or was finished or failed */
  contractTaken: boolean;
  /** the active contract the line follows (the soonest to run out), when there is one */
  contract?: GoalContract | null;
}

/** The active contract, as far as the goal line speaks of it. */
export interface GoalContract {
  amount: number;
  delivered: number;
  cargo: string;
  from: string;
  to: string;
  payout: string;
  /** game days until it fails */
  daysLeft: number;
  /** the name of the train that holds it, null when none does */
  train: string | null;
  /** the quick-delivery bonus still open: what it adds (a money chip) and the game days it stays */
  quick?: { bonus: string; days: number } | null;
}

/** The words and keys the sentences are built from, read from the game by the caller. */
export interface GoalWords {
  keys: {
    track: string;
    works: string;
    buildings: string;
    depot: string;
    market: string;
    contracts: string;
    overview: string;
  };
  categories: { track: string; works: string; buildings: string };
  /** the harvesting station the line suggests (Farm Halt), the town station, the cargo of the first */
  harvesterName: string;
  townName: string;
  cargoName: string;
  marketName: string;
  contractsName: string;
  dispatchLabel: string;
}

/** What follows the last step: the advisor's first tip, else the next age. */
export interface GoalHandover {
  /** the first purchase that grows the network, until it is made (first contract done, a chunk on offer) */
  grow?: string | null;
  tip: string | null;
  /** what the town asks for (`townStep`), beside whatever else the line says */
  town?: GoalTown | null;
  /** `need` is the sentence of what it asks for first (`needText`), when there is one to say */
  nextAge: { name: string; percent: number; need?: string } | null;
}

/** The town's own step: a sentence, and the tool that does it where one does. */
export interface GoalTown {
  text: string;
  button?: { label: string; tool: { kind: 'decor' | 'station'; defId: string } };
}

export interface GoalView {
  /** the steps done, whatever order they were done in (a step done implies those before it) */
  done: readonly GoalStepId[];
  /** the step to do now; null once all are done */
  current: GoalStepId | null;
  /** the sentence on the line; empty when there is nothing to say */
  text: string;
  /** where the step is done: the control that shows it (`goalPoint`), absent when it only waits */
  points?: GoalPoint;
  /** the full sentence for the line's tooltip, when the line is the short form of it */
  detail?: string;
  /**
   * The next age, compact, on a line of its own under the sentence: where its nearest goal stands
   * and what moves it. Present once the first steps are done, also while a contract runs; absent
   * when the sentence is that line itself.
   */
  age?: string;
  /** what to do next while a contract runs, on a line of its own under it: the contract never hides it */
  next?: string;
  /** the town's step, once the first steps are done: something to do while a train is saved up for */
  town?: GoalTown;
  /** how far the contract is, 0 to 1, for the thin bar under the line; absent when it is not about a contract */
  progress?: number;
}

/** A step is done when its own condition holds or any later step is: a recalled train stays a train sent. */
export function stepsDone(s: GoalState): GoalStepId[] {
  const own: Record<GoalStepId, boolean> = {
    track: s.trackLaid,
    station: s.harvester,
    train: s.trainSent,
    sell: s.earned > 0,
    town: s.contractPossible,
    contract: s.contractTaken,
  };
  let latest = -1;
  GOAL_STEPS.forEach((id, i) => {
    if (own[id]) latest = i;
  });
  return GOAL_STEPS.filter((_, i) => i <= latest);
}

/** The control a step is done with: a category of the build bar, or a row of a top bar menu. */
export type GoalPoint = 'track' | 'works' | 'buildings' | 'depot' | 'market' | 'contracts';

/** Where the player goes for the step at hand; null while there is only something to wait for. */
export function goalPoint(s: GoalState, current: GoalStepId | null): GoalPoint | null {
  if (s.contract) return s.contract.train ? null : 'depot';
  switch (current) {
    case 'track':
      return 'track';
    case 'station':
      return 'works';
    case 'train':
      return 'depot';
    case 'sell':
      return s.delivered ? 'market' : null;
    case 'town':
      return 'buildings';
    default:
      return s.offers > 0 ? 'contracts' : null;
  }
}

export function goalView(s: GoalState, w: GoalWords, over: GoalHandover): GoalView {
  const G = STR.goal;
  const done = stepsDone(s);
  const current = GOAL_STEPS.find((id) => !done.includes(id)) ?? null;
  let text = '';
  const ageLine = over.nextAge
    ? (over.nextAge.need ?? G.nextAge(over.nextAge.name, over.nextAge.percent))
    : '';
  const at = goalPoint(s, current);
  const points = at ? { points: at } : {};
  const town = current === null && over.town ? { town: over.town } : {};
  if (s.contract) {
    // with the town's step there too, land waits: the line stays short enough to read
    const next = over.town ? over.tip : (over.grow ?? over.tip);
    return {
      ...contractView(done, current, s.contract, w),
      ...(next ? { next } : {}),
      ...town,
      ...ageOf(ageLine),
      ...points,
    };
  }
  switch (current) {
    case 'track':
      text = G.track(w.keys.track, w.categories.track);
      break;
    case 'station':
      text = G.station(w.keys.works, w.categories.works, w.harvesterName);
      break;
    case 'train':
      text = G.train(w.keys.depot, w.cargoName, w.dispatchLabel);
      break;
    case 'sell':
      text = (s.delivered ? G.sellNow : G.sellWait)(w.keys.market, w.marketName);
      break;
    case 'town':
      text = G.town(w.keys.buildings, w.categories.buildings, w.townName);
      break;
    case 'contract':
      text = s.offers > 0 ? G.contractOffer(w.keys.contracts, w.contractsName) : G.contractWait;
      break;
    default:
      // a contract offer that waits is the thing to do now: it outranks the purchase to grow with
      text =
        s.offers > 0
          ? G.contractOffer(w.keys.contracts, w.contractsName)
          : (over.grow ?? over.tip ?? ageLine);
  }
  // the steps are done: the next age stays in view, unless the sentence is already about it
  const age = current === null && text !== ageLine ? ageOf(ageLine) : {};
  return { done, current, text, ...town, ...age, ...points };
}

const ageOf = (line: string): { age?: string } => (line ? { age: line } : {});

/**
 * The contract as one short line with a thin bar: what is hauled, how far, to where, how long, what it
 * pays. The how-to joins the line only when the player has to act (no train holds the contract);
 * the full sentence is the tooltip.
 */
function contractView(
  done: GoalStepId[],
  current: GoalStepId | null,
  c: GoalContract,
  w: GoalWords,
): GoalView {
  const G = STR.goal;
  const line = G.contractLine({
    delivered: Math.min(c.amount, Math.floor(c.delivered)),
    amount: c.amount,
    cargo: c.cargo,
    to: c.to,
    left: fmtDaysAbout(c.daysLeft),
    payout: c.payout,
  });
  const act = c.train ? '' : ' ' + G.trainNoneShort(w.keys.depot, c.cargo, w.dispatchLabel);
  return {
    done,
    current,
    text: line + act,
    detail: contractText(c, w),
    progress: Math.max(0, Math.min(1, c.delivered / Math.max(1, c.amount))),
  };
}

/** The active contract as the goal: what and where, how far, how long, and what the train is doing. */
export function contractText(c: GoalContract, w: GoalWords): string {
  const G = STR.goal;
  const head = G.contractNow({
    amount: c.amount,
    cargo: c.cargo,
    from: c.from,
    to: c.to,
    delivered: Math.min(c.amount, Math.floor(c.delivered)),
    left: fmtDaysAbout(c.daysLeft),
    payout: c.payout,
  });
  const tail = !c.train
    ? G.trainNone(w.keys.depot, c.cargo, w.dispatchLabel, c.to)
    : c.delivered > 0
      ? G.trainWorking(c.train)
      : G.trainOn(c.train, c.from, c.to);
  // the quick-delivery bonus is said in the tooltip only: the line itself stays as short as it was
  const quick = c.quick ? ' ' + G.quickGoal(c.quick.bonus, fmtDaysAbout(c.quick.days)) : '';
  return head + quick + ' ' + tail;
}

/** How long a finished step's "done" note stands before the next step's sentence, ms. */
export const DONE_NOTE_MS = 2600;

/** Whether events wait: before the first contract is done, until the hold's last day. */
export function holdsEvents(f: {
  hold: number;
  maxDays: number;
  days: number;
  contractsDone: number;
}): boolean {
  return f.hold > 0 && f.contractsDone === 0 && f.days < f.maxDays;
}

/** What the clock does when the first train of a new game is sent out (`Game.startClockOnFirstTrain`). */
export interface FirstTrainClock {
  armed: boolean;
  trains: number;
  playing: boolean;
  /** a screen or menu holds the clock: the speed it will give back is `heldSpeed` */
  held: boolean;
  speed: number;
  heldSpeed: number;
}

/**
 * The Depot is a screen, so the first Dispatch happens with the clock held at 0 and the held speed
 * is what comes back when the screen closes: that speed must become 1x, or closing the Depot undoes
 * the start. A player who already started the clock is left alone and told nothing.
 */
export function firstTrainClock(c: FirstTrainClock): {
  armed: boolean;
  speed: number;
  heldSpeed: number;
  note: boolean;
} {
  const same = { armed: c.armed, speed: c.speed, heldSpeed: c.heldSpeed, note: false };
  if (!c.armed || c.trains === 0) return same;
  const was = c.held ? c.heldSpeed : c.speed;
  if (!c.playing || was !== 0) return { ...same, armed: false };
  return c.held
    ? { ...same, armed: false, heldSpeed: 1, note: true }
    : { ...same, armed: false, speed: 1, note: true };
}

/**
 * Whether the first goods in a store earn the "sell them" toast: once a game, for a good that sells,
 * and not for a player who has sold something already (money earned) or is not playing a game.
 */
export function offersSale(f: {
  prompted: boolean;
  earned: number;
  playing: boolean;
  price: number;
}): boolean {
  return !f.prompted && f.earned <= 0 && f.playing && f.price > 0;
}

/**
 * The line on screen: a pip per step (ticked when done), the sentence, and a button that hides it.
 * Hiding is the player's choice and a setting (`Settings.goalLine`); the View menu brings it back.
 */
export class GoalLine {
  readonly root = el('div', { id: 'goal-line', class: 'panel' });
  private pips = new Map<GoalStepId, HTMLElement>();
  private text = el('span', { class: 'goal-text' });
  private next = el('span', { class: 'goal-next' });
  private townText = el('span');
  private townBtn = el('button', { class: 'btn small goal-do', type: 'button' });
  private town = el('span', { class: 'goal-town' }, this.townText, this.townBtn);
  private townTool: NonNullable<GoalTown['button']>['tool'] | null = null;
  private age = el('span', { class: 'goal-age' });
  private barFill = el('i');
  private bar = el('span', { class: 'goal-bar' }, this.barFill);
  private shown = new Set<GoalStepId>();
  private first = true;
  private note: { text: string; until: number } | null = null;
  /** a line said for a while over everything else: a contract finished or failed */
  private said: { text: string; until: number; bad: boolean } | null = null;
  private lastKey = '';
  /** the player hid the line: the game reads this to write the setting */
  onHide: (() => void) | null = null;
  /** take up the tool of the town's step */
  onTool: ((tool: NonNullable<GoalTown['button']>['tool']) => void) | null = null;
  visible = true;

  constructor() {
    const pips = el('span', { class: 'goal-pips' });
    for (const id of GOAL_STEPS) {
      const pip = el('span', { class: 'goal-pip', title: STR.goal.pips[id] });
      this.pips.set(id, pip);
      pips.append(pip);
    }
    const close = el('button', {
      class: 'goal-x',
      type: 'button',
      title: STR.goal.hide,
      text: '×',
    });
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onHide?.();
    });
    this.townBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.townTool) this.onTool?.(this.townTool);
    });
    this.bar.style.display = 'none';
    this.root.append(
      pips,
      el('span', { class: 'goal-col' }, this.text, this.next, this.town, this.age),
      close,
      this.bar,
    );
    this.root.style.display = 'none';
  }

  /**
   * Take over the lines the replaced one had up, said again by `say` (null: the line goes). The
   * time they stay is in wall-clock seconds, so it carries as it is.
   */
  inherit(from: GoalLine, say: (text: string) => string | null) {
    const said = from.said && say(from.said.text);
    this.said = said ? { ...from.said!, text: said } : null;
    const note = from.note && say(from.note.text);
    this.note = note ? { ...from.note!, text: note } : null;
    this.lastKey = '';
  }

  /** Say a line over the rest for `ms`: the end of a contract, good or bad. */
  say(text: string, bad: boolean, ms: number, now: number) {
    this.said = { text, until: now + ms, bad };
    this.lastKey = '';
  }

  /** The overview shows the whole map: the line stays off it, and comes back as it was. */
  private away = false;
  setAway(on: boolean) {
    if (on === this.away) return;
    this.away = on;
    this.lastKey = '';
    if (on) this.root.style.display = 'none';
  }

  setVisible(on: boolean) {
    this.visible = on;
    this.lastKey = '';
    if (!on) this.root.style.display = 'none';
  }

  /**
   * Show a view. A step that has just become done says so for a moment (`DONE_NOTE_MS`) before the
   * next sentence; the first view of a game, or of a loaded one, shows the state as it is, silently.
   */
  update(v: GoalView, now: number) {
    if (!this.visible || this.away) return;
    // the control the step is done with is lit while the line asks for it (style.css)
    const points = v.points ?? '';
    if (this.root.dataset.points !== points) this.root.dataset.points = points;
    for (const id of v.done)
      if (!this.shown.has(id)) {
        this.shown.add(id);
        if (!this.first)
          this.note = { text: `✓ ${STR.goal.didStep[id]}`, until: now + DONE_NOTE_MS };
      }
    this.first = false;
    if (this.note && now >= this.note.until) this.note = null;
    if (this.said && now >= this.said.until) this.said = null;
    const text = this.said?.text ?? this.note?.text ?? v.text;
    const bar = this.said || this.note ? undefined : v.progress;
    const next = this.said || this.note ? '' : (v.next ?? '');
    const town = this.said || this.note ? undefined : v.town;
    const age = this.said || this.note ? '' : (v.age ?? '');
    const key = `${v.done.join(',')}|${v.current}|${text}|${next}|${town?.text ?? ''}|${age}|${this.note ? 1 : 0}|${this.said ? (this.said.bad ? 2 : 1) : 0}|${bar === undefined ? '' : Math.round(bar * 100)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const [id, pip] of this.pips) {
      const done = v.done.includes(id);
      const now = v.current === id;
      pip.classList.toggle('done', done);
      pip.classList.toggle('now', now);
      const icon = done ? 'done' : now ? 'current' : 'open';
      if (pip.dataset.icon === icon) continue;
      pip.dataset.icon = icon;
      const none = () => document.createTextNode('');
      pip.replaceChildren(paintedIcon(icon, now ? 20 : 17, none));
      pip.classList.toggle('painted', !!pip.firstElementChild);
    }
    setRich(this.text, text);
    setRich(this.next, next);
    this.next.style.display = next ? '' : 'none';
    setRich(this.townText, town?.text ?? '');
    this.town.style.display = town ? '' : 'none';
    this.townTool = town?.button?.tool ?? null;
    this.townBtn.style.display = town?.button ? '' : 'none';
    if (town?.button) this.townBtn.textContent = town.button.label;
    setRich(this.age, age);
    this.age.style.display = age ? '' : 'none';
    // the full sentence on hover, in the game's tooltip so its goods are drawn as icons
    const detail = !this.said && !this.note ? v.detail : undefined;
    ttAttach(this.root, 'goal-line', detail ? () => [ttText(...withIcons(detail))] : null);
    this.bar.style.display = bar === undefined ? 'none' : '';
    this.barFill.style.width = `${Math.round((bar ?? 0) * 100)}%`;
    this.root.classList.toggle('with-bar', bar !== undefined);
    this.root.classList.toggle(
      'note',
      (this.note !== null && !this.said) || this.said?.bad === false,
    );
    this.root.classList.toggle('bad', this.said?.bad === true);
    this.root.style.display = text ? '' : 'none';
  }
}
