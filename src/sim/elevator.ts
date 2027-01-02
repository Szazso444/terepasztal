/**
 * The Space Elevator, the goal of the Hyper age: one station (`space_elevator`) built up in the
 * stages of `src/data/elevator.json` from what trains bring to it, and afterwards a service that
 * sells what they bring to space.
 *
 * A delivery goes into the station's yard, which holds only a part of a stage's need, and the
 * yard is worked off at `need / minutes`: a stock cannot be dumped in at once, and when trains
 * stop the work waits with nothing lost. The progress is the project's, not the station's, so a
 * demolished station rebuilt goes on where it was. A minute is a minute of play at 1x.
 */
import data from '../data/elevator.json';

export interface ElevatorStage {
  id: string;
  minutes: number;
  needs: Record<string, number>;
  /** reactors that must be at work on the elevator's grid before this stage goes on */
  reactors?: number;
}
export const ELEVATOR = data as unknown as {
  stages: ElevatorStage[];
  yardShare: number;
  yardMin: number;
  tourists: number;
  service: { cargo: string[]; perMinute: number; cabin: number; yard: number; priceMul: number };
};
/** The stage number once the first cabin has gone up: the regular service. */
export const ELEVATOR_DONE = ELEVATOR.stages.length;
/** From this stage on the lower cable is a lookout that draws tourists. */
export const LOOKOUT_STAGE = ELEVATOR.stages.findIndex((s) => s.id === 'cableLow') + 1;
/** From this stage on the middle cable makes power. */
export const SOLAR_STAGE = ELEVATOR.stages.findIndex((s) => s.id === 'cableMid') + 1;
const EPS = 1e-6;

/** The project as a save holds it. */
export interface ElevatorJSON {
  /** stages finished; `ELEVATOR_DONE` once the service runs */
  stage: number;
  /** worked into the current stage, by cargo */
  done: Record<string, number>;
  /** delivered and not yet worked in, by cargo */
  yard: Record<string, number>;
  /** cargo and passengers the trains have carried to any stop, over the whole game */
  carried: number;
  /** units sent up by the service */
  lifted: number;
  /** the clock's time when the first cabin went up */
  tripAt?: number;
  /** the cabin being filled, not yet paid */
  cabin?: { units: number; money: number };
}

export interface ElevatorDeps {
  /** what one unit of a cargo is worth */
  price: (cargo: string) => number;
  /** reactors at work on the grid of the station at this corner */
  reactors: (x: number, y: number) => number;
  earn: (money: number, at: { x: number; y: number }) => void;
}

export type ElevatorEvent =
  { kind: 'stage'; stage: number } | { kind: 'cabin'; money: number; units: number };

/** The station the project is built at; only what the rules read of it. */
export interface ElevatorSite {
  x: number;
  y: number;
}

const empty = (): ElevatorJSON => ({ stage: 0, done: {}, yard: {}, carried: 0, lifted: 0 });

export class Elevator {
  private s = empty();
  /** what the cabin being filled holds, and what it will be paid */
  private cabin = { units: 0, money: 0 };
  onEvent: ((e: ElevatorEvent) => void) | null = null;

  constructor(private readonly d: ElevatorDeps) {}

  get stage() {
    return this.s.stage;
  }
  get done() {
    return this.s.stage >= ELEVATOR_DONE;
  }
  get carried() {
    return this.s.carried;
  }
  get lifted() {
    return this.s.lifted;
  }
  get tripAt() {
    return this.s.tripAt;
  }
  /** The stage being built; null once the service runs. */
  current(): ElevatorStage | null {
    return ELEVATOR.stages[this.s.stage] ?? null;
  }
  worked(cargo: string) {
    return this.s.done[cargo] ?? 0;
  }
  waiting(cargo: string) {
    return this.s.yard[cargo] ?? 0;
  }
  /** Units the yard holds of a cargo at the most. */
  yardCap(cargo: string) {
    const stage = this.current();
    if (!stage) return ELEVATOR.service.cargo.includes(cargo) ? ELEVATOR.service.yard : 0;
    const need = stage.needs[cargo] ?? 0;
    return need && Math.min(need, Math.max(ELEVATOR.yardMin, need * ELEVATOR.yardShare));
  }
  /** Units of a cargo the station takes now. */
  wants(cargo: string) {
    const stage = this.current();
    const room = this.yardCap(cargo) - this.waiting(cargo);
    const missing = stage
      ? (stage.needs[cargo] ?? 0) - this.worked(cargo) - this.waiting(cargo)
      : room;
    return Math.max(0, Math.min(room, missing));
  }
  /** Take a delivery into the yard; the units taken. */
  credit(cargo: string, amount: number) {
    const n = Math.min(amount, this.wants(cargo));
    if (n <= 0) return 0;
    this.s.yard[cargo] = this.waiting(cargo) + n;
    return n;
  }
  noteCarried(amount: number) {
    this.s.carried += amount;
  }
  /** What of the whole stage is worked in, 0 to 1. */
  stageShare() {
    const stage = this.current();
    if (!stage) return 1;
    let need = 0;
    let have = 0;
    for (const [c, n] of Object.entries(stage.needs)) {
      need += n;
      have += Math.min(n, this.worked(c));
    }
    return need ? have / need : 0;
  }
  /** The height reached, 0 to 1: each stage is an even share of it. */
  height() {
    return Math.min(1, (this.s.stage + (this.done ? 0 : this.stageShare())) / ELEVATOR_DONE);
  }
  /** The stage waits for reactors: how many are at work and how many it asks. */
  reactorsShort(site: ElevatorSite): { have: number; need: number } | null {
    const need = this.current()?.reactors;
    if (!need) return null;
    const have = this.d.reactors(site.x, site.y);
    return have < need ? { have, need } : null;
  }

  /** Work the yard off for `gameSeconds`; nothing happens without a station. */
  tick(gameSeconds: number, site: ElevatorSite | undefined, time: number) {
    if (!site || gameSeconds <= 0) return;
    const stage = this.current();
    if (!stage) return this.serve(gameSeconds, site);
    if (this.reactorsShort(site)) return;
    let complete = true;
    for (const [cargo, need] of Object.entries(stage.needs)) {
      const take = Math.min(
        (need / (stage.minutes * 60)) * gameSeconds,
        this.waiting(cargo),
        need - this.worked(cargo),
      );
      if (take > 0) {
        this.s.done[cargo] = this.worked(cargo) + take;
        this.s.yard[cargo] = this.waiting(cargo) - take;
      }
      if (this.worked(cargo) < need - EPS) complete = false;
    }
    if (!complete) return;
    this.s.stage++;
    this.s.done = {};
    this.s.yard = {};
    if (this.done) this.s.tripAt = time;
    this.onEvent?.({ kind: 'stage', stage: this.s.stage });
  }

  /** The service: the cabin takes the yard up, the dearest first, and is paid when full or last. */
  private serve(gameSeconds: number, site: ElevatorSite) {
    let room = (ELEVATOR.service.perMinute / 60) * gameSeconds;
    for (const cargo of ELEVATOR.service.cargo) {
      const take = Math.min(room, this.waiting(cargo));
      if (take <= 0) continue;
      this.s.yard[cargo] = this.waiting(cargo) - take;
      room -= take;
      this.s.lifted += take;
      this.cabin.units += take;
      this.cabin.money += take * this.d.price(cargo) * ELEVATOR.service.priceMul;
    }
    const left = Object.values(this.s.yard).reduce((a, b) => a + b, 0);
    if (this.cabin.units >= ELEVATOR.service.cabin || (this.cabin.units > EPS && left <= EPS)) {
      const { units, money } = this.cabin;
      this.cabin = { units: 0, money: 0 };
      this.d.earn(money, site);
      this.onEvent?.({ kind: 'cabin', money, units });
    }
  }

  /** The part a save keeps, the cabin not yet paid with it. */
  toJSON(): ElevatorJSON {
    return {
      ...this.s,
      done: { ...this.s.done },
      yard: { ...this.s.yard },
      ...(this.cabin.units > 0 ? { cabin: { ...this.cabin } } : {}),
    };
  }
  load(j?: ElevatorJSON) {
    const { cabin, ...rest } = j ?? empty();
    this.s = { ...empty(), ...rest, done: { ...rest.done }, yard: { ...rest.yard } };
    this.cabin = cabin ? { ...cabin } : { units: 0, money: 0 };
  }
}
