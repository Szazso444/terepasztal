/**
 * What a new train brought, told once, in the goal card's place: the train, what it delivered, what
 * the fleet brings a day before and after, and the next two trains to choose from. It closes by
 * itself; its time runs only while it can be seen, so it is never spent under a screen.
 */
import type { AtlasRegistry } from '../engine/atlas';
import { itemDef } from '../gacha/items';
import type { TrainReward } from '../sim/trainReward';
import type { TrainLoop } from '../sim/trainLoop';
import { STR } from '../strings';
import { btn, el, fmtMoney } from './dom';
import { vehicleArt } from './economyParts';
import type { NextGoals } from './goalCard';
import { costChips } from './resIcon';
import { goalShare, rewardView, REWARD_MS } from './goalCardView';
import { cargoWord } from '../sim/cargo';

export interface RewardCardHost {
  loop: TrainLoop;
  atlas: AtlasRegistry;
  next: NextGoals;
}

export class RewardCard {
  readonly root = el('div', { id: 'reward-card', class: 'panel' });
  private readonly waiting: (TrainReward | { learned: string[] })[] = [];
  private shown = false;
  /** the note of recipes that stands: what a train brought goes before it */
  private note: { learned: string[] } | null = null;
  private left = 0;
  private total = 0;
  private last = 0;
  /** rewards shown so far: from the third on the card is small and short */
  private count = 0;
  private readonly timer = el('i', { class: 'gc-timer' });

  /** a train that took another's place, and what that one brought a day */
  private readonly swaps = new Map<number, number | null>();

  constructor(private readonly h: RewardCardHost) {
    this.root.style.display = 'none';
  }

  /** A reward is up or waiting: the goal card gives it its place. */
  /** A train's news is up or waiting: the proposals give it their place, a goal's card stays. */
  get active() {
    return (this.shown && !this.note) || this.waiting.some((w) => !('learned' in w));
  }

  push(r: TrainReward) {
    this.waiting.push(r);
  }

  /** `trainId` took another train's place: its news compares the two. */
  swapped(trainId: number, oldPerDay: number | null) {
    this.swaps.set(trainId, oldPerDay);
  }

  /** Recipes that came with a depot, told once. */
  learned(models: string[]) {
    this.waiting.push({ learned: models });
  }

  update(visible: boolean) {
    const now = performance.now();
    const passed = this.last ? now - this.last : 0;
    this.last = now;
    const reward = this.waiting.findIndex((w) => !('learned' in w));
    if (this.shown && this.note && reward >= 0) {
      this.waiting.push(this.note);
      this.shown = false;
    }
    if (!this.shown && visible && this.waiting.length) {
      const next = this.waiting.splice(Math.max(0, reward), 1)[0];
      this.note = 'learned' in next ? next : null;
      this.draw(next);
    }
    this.root.style.display = this.shown && visible ? '' : 'none';
    if (!this.shown || !visible) return;
    // a goal set since it came up: the next one is chosen
    this.root.classList.toggle('has-goal', !!this.h.loop.goal);
    // a pointer resting on it keeps it up
    if (!this.root.matches(':hover, :focus-within')) this.left -= Math.min(passed, 1000);
    this.timer.style.width = `${Math.max(0, (this.left / this.total) * 100)}%`;
    if (this.left <= 0) this.dismiss();
  }

  private dismiss() {
    this.shown = false;
    this.root.style.display = 'none';
  }

  private closeButton() {
    const close = btn('×', () => this.dismiss(), 'panel-x gc-x');
    close.title = STR.reward.close;
    close.setAttribute('aria-label', STR.reward.close);
    return close;
  }

  private drawNote(models: readonly string[]) {
    this.root.replaceChildren(
      el(
        'div',
        { class: 'rw-head' },
        el('span', { class: 'rw-said', text: STR.reward.learned(models.length) }),
        this.closeButton(),
      ),
      el(
        'div',
        { class: 'rw-learned' },
        ...models.map((id) => {
          const cell = el('span', { class: 'rw-new' }, vehicleArt(this.h.atlas, id, 1));
          cell.title = itemDef(id).name;
          return cell;
        }),
      ),
      this.timer,
    );
    this.root.classList.remove('small');
    this.left = this.total = REWARD_MS;
    this.shown = true;
  }

  private draw(r: TrainReward | { learned: string[] }) {
    if ('learned' in r) return this.drawNote(r.learned);
    const { loop, atlas, next } = this.h;
    const train = loop.deps.fleet.byId(r.trainId);
    if (!train) return;
    // a replacement is set against the train it replaced, not against the fleet without it
    const was = this.swaps.get(r.trainId);
    const news =
      was === undefined || was === null
        ? r
        : { ...r, perDayBefore: was, perDayAfter: r.perDayAfter - r.perDayBefore };
    const view = rewardView(news, this.count++);
    const S = STR.reward;
    const engine = train.locos[0]?.def;
    const close = this.closeButton();
    const bar = (label: string, value: number, cls: string) =>
      el(
        'div',
        { class: `rw-bar ${cls}` },
        el('span', { text: label }),
        el('span', { class: 'gc-bar' }, el('i', { style: `width:${(value / view.top) * 100}%` })),
        el('b', { text: fmtMoney(value) }),
      );
    const out: (Node | null)[] = [
      el(
        'div',
        { class: 'rw-head' },
        engine ? el('span', { class: 'rw-picture' }, vehicleArt(atlas, engine.id, 2)) : null,
        el('span', { class: 'rw-said', text: S.brought(engine?.name ?? train.name) }),
        close,
      ),
      el(
        'div',
        { class: 'rw-got' },
        ...costChips(atlas, view.units),
        view.money > 0 ? el('b', { class: 'rw-money', text: fmtMoney(view.money) }) : null,
      ),
      ...(loop.goal ? goalShare(view.units, loop.plan(loop.goal).rows) : []).map((g) =>
        el('div', {
          class: 'rw-goal',
          text: STR.sendStep.forGoal(g.units, cargoWord(g.id), g.share),
        }),
      ),
      view.after > view.before || (was ?? null) !== null
        ? el(
            'div',
            { class: 'rw-day' },
            el('span', { class: 'rw-label', text: was === undefined ? S.aDay : S.trainADay }),
            bar(S.before, view.before, 'before'),
            bar(S.after, view.after, 'after'),
          )
        : null,
    ];
    const goals = view.short || loop.goal ? [] : next.get(performance.now());
    if (goals.length)
      out.push(
        el('div', { class: 'rw-next', text: S.next }),
        el('div', { class: 'gc-nexts' }, ...next.buttons(goals, () => this.dismiss())),
      );
    out.push(this.timer);
    this.root.replaceChildren(...out.filter((n): n is Node => !!n));
    this.root.classList.toggle('small', view.short);
    this.left = this.total = view.ms;
    this.shown = true;
  }
}
