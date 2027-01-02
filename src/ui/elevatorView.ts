/**
 * The Space Elevator's own pieces of the overlay: its block in the station panel, the height gauge
 * at the side of the screen, and the scene of the first trip with the summary of the game.
 */
import './elevator.css';
import { ELEVATOR, ELEVATOR_DONE, type Elevator, type ElevatorSite } from '../sim/elevator';
import { cargoName } from '../sim/cargo';
import { STR } from '../strings';
import { el, btn, fmtInt } from './dom';

/** What the block shows, so the panel redraws only when it changes. */
export function elevatorKey(lift: Elevator, site: ElevatorSite) {
  const cargo =
    lift.current()?.needs ?? Object.fromEntries(ELEVATOR.service.cargo.map((c) => [c, 0]));
  return JSON.stringify([
    lift.stage,
    lift.reactorsShort(site),
    Math.floor(lift.lifted),
    Object.keys(cargo).map((c) => [Math.floor(lift.worked(c)), Math.floor(lift.waiting(c))]),
  ]);
}

const bar = (share: number) =>
  el('span', { class: 'el-bar' }, el('i', { style: `width:${Math.round(share * 100)}%` }));

export function elevatorBlock(lift: Elevator, site: ElevatorSite, replay: () => void) {
  const E = STR.elevator;
  const box = el('div', { class: 'el-block' });
  const stage = lift.current();
  if (!stage) {
    box.append(
      el('p', { class: 'bi-p', text: E.service }),
      ...ELEVATOR.service.cargo
        .filter((c) => lift.waiting(c) >= 1)
        .map((c) =>
          el('div', { class: 'el-row' }, cargoName(c), el('b', { text: fmtInt(lift.waiting(c)) })),
        ),
      el('p', { class: 'bi-p dim', text: E.lifted(fmtInt(lift.lifted)) }),
      btn(E.replay, replay),
    );
    return box;
  }
  box.append(
    el(
      'div',
      { class: 'el-row el-title' },
      E.stages[lift.stage],
      el('small', { text: E.step(lift.stage + 1, ELEVATOR_DONE) }),
    ),
  );
  for (const [c, need] of Object.entries(stage.needs)) {
    const waiting = Math.floor(lift.waiting(c));
    box.append(
      el(
        'div',
        { class: 'el-row' },
        cargoName(c),
        el('b', { text: `${fmtInt(lift.worked(c))} / ${fmtInt(need)}` }),
      ),
      bar(lift.worked(c) / need),
    );
    if (waiting) box.append(el('small', { class: 'dim', text: E.waiting(waiting) }));
  }
  const short = lift.reactorsShort(site);
  if (short)
    box.append(el('div', { class: 'tp-note warn', text: E.reactors(short.have, short.need) }));
  box.append(el('p', { class: 'bi-p dim', text: E.how }));
  return box;
}

/** The tall gauge at the side: how high the cable has got. Shown while an elevator stands. */
export class ElevatorGauge {
  private readonly fill = el('i');
  private readonly label = el('span');
  readonly root = el(
    'div',
    { class: 'el-gauge', hidden: '' },
    el('div', { class: 'el-track' }, this.fill),
    this.label,
  );
  private shown = '';

  constructor(parent: HTMLElement) {
    for (let i = 1; i < ELEVATOR_DONE; i++)
      this.root.firstElementChild!.append(
        el('u', { style: `bottom:${(i / ELEVATOR_DONE) * 100}%` }),
      );
    parent.append(this.root);
  }

  update(lift: Elevator, standing: boolean) {
    const percent = Math.floor(lift.height() * 100);
    const key = `${standing}:${percent}:${STR.elevator.gauge}`;
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = !standing;
    this.fill.style.height = `${percent}%`;
    this.label.textContent = `${percent}%`;
    this.root.title = STR.elevator.gauge;
  }
}

export interface ElevatorSummary {
  /** pictures of one engine of every age, oldest first */
  trains: string[];
  seconds: number;
  fleet: number;
  carried: number;
  residents: number;
}

/**
 * The first trip, full screen: the engines of the ages roll in, the cabin climbs through the
 * clouds to the upper station, then the summary. `onClose` runs once, when the player leaves it.
 */
export function openElevatorScene(
  parent: HTMLElement,
  summary: ElevatorSummary,
  onClose: () => void,
) {
  const S = STR.elevator.scene;
  const caption = el('div', { class: 'el-caption', text: S.trains });
  const trains = el(
    'div',
    { class: 'el-trains' },
    ...summary.trains.map((src, i) =>
      el('img', { src, alt: '', style: `animation-delay:${i * 0.6}s` }),
    ),
  );
  const world = el(
    'div',
    { class: 'el-world' },
    el('div', { class: 'el-cable' }),
    el('div', { class: 'el-cabin' }),
    ...[0, 1, 2, 3, 4].map((i) => el('div', { class: `el-cloud c${i}` })),
    el('div', { class: 'el-top' }),
    trains,
  );
  const card = el('div', { class: 'el-card', hidden: '' });
  const root = el('div', { class: 'el-scene' }, world, caption, card);
  const timers: number[] = [];
  const close = () => {
    timers.forEach((t) => clearTimeout(t));
    root.remove();
    onClose();
  };
  const finish = () => {
    timers.forEach((t) => clearTimeout(t));
    root.classList.add('arrived');
    caption.textContent = '';
    skip.remove();
    const row = (name: string, value: string) =>
      el('div', { class: 'el-row' }, name, el('b', { text: value }));
    const minutes = Math.round(summary.seconds / 60);
    card.replaceChildren(
      el('h2', { text: S.title }),
      row(S.time, S.hours(Math.floor(minutes / 60), minutes % 60)),
      row(S.fleet, fmtInt(summary.fleet)),
      row(S.carried, fmtInt(summary.carried)),
      row(S.residents, fmtInt(summary.residents)),
      btn(S.goOn, close),
    );
    card.hidden = false;
  };
  const skip = btn(S.skip, finish, 'el-skip');
  root.append(skip);
  parent.append(root);
  timers.push(
    window.setTimeout(() => (caption.textContent = S.climb), 5000),
    window.setTimeout(() => (caption.textContent = S.top), 13000),
    window.setTimeout(finish, 17000),
  );
}
