/**
 * What a new train brought, told once, in the goal card's place: the train, what it delivered, what
 * the fleet brings a day before and after, and the next two trains to choose from. It closes by
 * itself; its time runs only while it can be seen, so it is never spent under a screen.
 */
import type { AtlasRegistry } from '../engine/atlas';
import type { TrainReward } from '../sim/trainReward';
import type { TrainLoop } from '../sim/trainLoop';
import { STR } from '../strings';
import { btn, el, fmtMoney } from './dom';
import { vehicleArt } from './economyParts';
import type { NextGoals } from './goalCard';
import { costChips } from './resIcon';
import { rewardView } from './goalCardView';

export interface RewardCardHost {
  loop: TrainLoop;
  atlas: AtlasRegistry;
  next: NextGoals;
}

export class RewardCard {
  readonly root = el('div', { id: 'reward-card', class: 'panel' });
  private readonly waiting: TrainReward[] = [];
  private shown = false;
  private left = 0;
  private total = 0;
  private last = 0;
  /** rewards shown so far: from the third on the card is small and short */
  private count = 0;
  private readonly timer = el('i', { class: 'gc-timer' });

  constructor(private readonly h: RewardCardHost) {
    this.root.style.display = 'none';
  }

  get active() {
    return this.shown || this.waiting.length > 0;
  }

  push(r: TrainReward) {
    this.waiting.push(r);
  }

  update(visible: boolean) {
    const now = performance.now();
    const passed = this.last ? now - this.last : 0;
    this.last = now;
    if (!this.shown && visible && this.waiting.length) this.draw(this.waiting.shift()!);
    this.root.style.display = this.shown && visible ? '' : 'none';
    if (!this.shown || !visible) return;
    // a pointer resting on it keeps it up
    if (!this.root.matches(':hover, :focus-within')) this.left -= Math.min(passed, 1000);
    this.timer.style.width = `${Math.max(0, (this.left / this.total) * 100)}%`;
    if (this.left <= 0) this.dismiss();
  }

  private dismiss() {
    this.shown = false;
    this.root.style.display = 'none';
  }

  private draw(r: TrainReward) {
    const { loop, atlas, next } = this.h;
    const train = loop.deps.fleet.byId(r.trainId);
    if (!train) return;
    const view = rewardView(r, this.count++);
    const S = STR.reward;
    const engine = train.locos[0]?.def;
    const close = btn('×', () => this.dismiss(), 'panel-x gc-x');
    close.title = S.close;
    close.setAttribute('aria-label', S.close);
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
      view.after > view.before
        ? el(
            'div',
            { class: 'rw-day' },
            el('span', { class: 'rw-label', text: S.aDay }),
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
