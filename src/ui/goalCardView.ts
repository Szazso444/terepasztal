/**
 * What the goal card and the reward card show, worked out from the train loop's desk as plain data,
 * so it is tested under Node. The drawing is `goalCard.ts` and `rewardCard.ts`.
 */
import { itemDef, itemKind, wagonDef } from '../gacha/items';
import type { DrawOff } from '../gacha/crafting';
import { consistGauge } from '../sim/compat';
import { cargoWord } from '../sim/cargo';
import type { GoalStep } from '../sim/goalSteps';
import { stationDef, STATION_DEFS } from '../sim/stations';
import type { Blocker, GoalPlan, GoalRow, TrainGoal } from '../sim/trainGoal';
import type { TrainReward } from '../sim/trainReward';
import { STR } from '../strings';
import { fmtMoney } from './numberFormat';
import type { AdviceWords } from './adviceLine';

/** Vehicles of one model that stand side by side in the strip. */
export interface ConsistCell {
  defId: string;
  /** still to be built */
  ghost: boolean;
  count: number;
}

/** The consist as a strip: engines, then wagons; of each model the owned copies stand first. */
export function consistCells(goal: TrainGoal, toBuild: readonly string[]): ConsistCell[] {
  const owned = new Map<string, number>();
  const all = [...goal.locos, ...goal.wagons];
  for (const id of all) owned.set(id, (owned.get(id) ?? 0) + 1);
  for (const id of toBuild) owned.set(id, (owned.get(id) ?? 0) - 1);
  const cells: ConsistCell[] = [];
  for (const defId of all) {
    const left = owned.get(defId) ?? 0;
    owned.set(defId, left - 1);
    const ghost = left <= 0;
    const last = cells[cells.length - 1];
    if (last && last.defId === defId && last.ghost === ghost) last.count++;
    else cells.push({ defId, ghost, count: 1 });
  }
  return cells;
}

export const MAX_ROWS = 4;

export interface Materials {
  /** the short materials, the biggest gap first, at most `MAX_ROWS` */
  rows: GoalRow[];
  /** further short ones */
  more: number;
  /** those that are all there */
  done: GoalRow[];
}

export function materials(plan: Pick<GoalPlan, 'rows'>): Materials {
  const short = plan.rows.filter((r) => r.short > 0);
  return {
    rows: short.slice(0, MAX_ROWS),
    more: Math.max(0, short.length - MAX_ROWS),
    done: plan.rows.filter((r) => r.short <= 0),
  };
}

export interface Delivery {
  id: string;
  /** whole units more than at the last look */
  added: number;
  /** the row has just filled */
  filled: boolean;
}

/**
 * What has come in since the last look (`have` by resource id) for the materials still short then.
 * A material not seen before says nothing: it was not being waited for.
 */
export function deliveries(
  before: ReadonlyMap<string, number>,
  rows: readonly GoalRow[],
): Delivery[] {
  const out: Delivery[] = [];
  for (const r of rows) {
    const had = before.get(r.id);
    if (had === undefined || had >= r.need) continue;
    const added = Math.floor(r.have) - Math.floor(had);
    const filled = r.have >= r.need;
    if (added > 0 || filled) out.push({ id: r.id, added: Math.max(0, added), filled });
  }
  return out;
}

/**
 * The whole units gone from the goal's materials since the last look (`have` by resource id).
 */
export function spent(
  before: ReadonlyMap<string, number>,
  rows: readonly GoalRow[],
): { id: string; used: number }[] {
  return rows.flatMap((r) => {
    const used = Math.floor(before.get(r.id) ?? 0) - Math.floor(r.have);
    return used > 0 ? [{ id: r.id, used }] : [];
  });
}

/** Of what a train set down, how much the goal still lacked before it came. */
export function goalShare(
  units: Readonly<Record<string, number>>,
  rows: readonly GoalRow[],
): { id: string; units: number; share: number }[] {
  return rows.flatMap((r) => {
    const n = units[r.id] ?? 0;
    const before = Math.max(0, Math.floor(r.have) - n);
    const share = Math.min(n, Math.max(0, Math.ceil(r.need) - before));
    return share > 0 ? [{ id: r.id, units: n, share }] : [];
  });
}

/** The key a goal is remembered by: the vehicles, whatever their order. */
export function goalKey(goal: TrainGoal): string {
  return [...goal.locos].sort().join() + '|' + [...goal.wagons].sort().join();
}

/** The depot the build menu offers for a gauge. */
export function depotDefId(gauge: string): string {
  return (
    STATION_DEFS.find((d) => d.depot && (d.gauge ?? 'regular') === gauge)?.id ?? STATION_DEFS[0].id
  );
}

/** What the words of a blocker are filled in from. */
export interface BlockerNames {
  age(tier: number): string;
  station(id: number): { name: string; x: number; y: number } | null;
  /** how a recipe is come by now: the draw's price, or why none can be made */
  recipe(defId: string): { off: DrawOff | null; price: number; free: boolean };
  /** a station worth putting on the goal's line */
  stop(goal: TrainGoal): { defId: string; name: string };
  /** the name of a track line */
  line(cls: string): string;
}

const BLOCKER_ORDER: Blocker['kind'][] = [
  'mixed',
  'recipe',
  'age',
  'depot',
  'gate',
  'room',
  'stop',
  'heavy',
];

/** The blocker a step stands for; the materials have their own rows. */
export function stepBlocker(step: GoalStep): Blocker | null {
  switch (step.kind) {
    case 'recipe':
      return { kind: 'recipe', defId: step.defId };
    case 'depot':
      return { kind: 'depot', gauge: step.gauge };
    case 'track':
      return step.depotId === null
        ? { kind: 'depot', gauge: step.gauge }
        : (step.short ?? { kind: 'gate', depotId: step.depotId });
    case 'stop':
      return step.depotId === null ? null : { kind: 'stop', depotId: step.depotId };
    case 'materials':
      return null;
  }
}

/** The one next step when something other than material stands in the way; null when nothing does. */
export function blockerWords(
  goal: TrainGoal,
  plan: Pick<GoalPlan, 'blockers'>,
  names: BlockerNames,
): AdviceWords | null {
  const S = STR.goalCard;
  const depotButton = { label: S.openDepot, act: { kind: 'depot' as const } };
  const b = [...plan.blockers].sort(
    (x, y) => BLOCKER_ORDER.indexOf(x.kind) - BLOCKER_ORDER.indexOf(y.kind),
  )[0];
  if (!b) {
    return goal.locos.length ? null : { text: S.noEngine, tone: 'wait', button: depotButton };
  }
  switch (b.kind) {
    case 'mixed':
      return { text: S.mixed, tone: 'short', button: depotButton };
    case 'recipe': {
      const name = itemDef(b.defId).name;
      const how = names.recipe(b.defId);
      if (how.off === 'funds')
        return { text: S.recipeCost(name, fmtMoney(how.price)), tone: 'wait' };
      const draw = how.off === null;
      return {
        text: how.off === 'pending' ? S.cardsWait : S.drawRecipe(name),
        tone: 'short',
        button: draw
          ? {
              label: how.free ? S.drawFree : S.drawFor(fmtMoney(how.price)),
              act: { kind: 'draw', defId: b.defId },
            }
          : { label: how.off === 'pending' ? S.seeCards : S.toWorkshop, act: { kind: 'workshop' } },
      };
    }
    case 'age':
      return { text: S.waitsForAge(itemDef(b.defId).name, names.age(b.tier)), tone: 'wait' };
    case 'depot': {
      const defId = depotDefId(b.gauge);
      const name = stationDef(defId).name;
      return {
        text: S.needsDepot(name),
        tone: 'short',
        button: {
          label: STR.supply.buildNamed(name),
          act: { kind: 'build', maker: 'station', defId },
        },
      };
    }
    case 'gate': {
      const d = names.station(b.depotId);
      const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
      const g = gauge && gauge !== 'mixed' ? gauge : 'regular';
      // the smallest line of the gauge
      const cls = g === 'regular' ? 'branch' : g;
      return {
        text: S.layTrack(names.line(cls), d?.name ?? ''),
        tone: 'short',
        button: { label: S.trackButton, act: { kind: 'track', depotId: b.depotId, cls } },
      };
    }
    case 'room': {
      const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
      const cls = gauge === 'narrow' || gauge === 'maglev' ? gauge : 'branch';
      return {
        text: S.longTrack(b.tiles),
        tone: 'short',
        button: { label: S.trackButton, act: { kind: 'track', depotId: b.depotId, cls } },
      };
    }
    case 'stop': {
      const stop = names.stop(goal);
      return {
        text: b.own ? STR.sendStep.ownLine : STR.sendStep.noStation,
        tone: 'short',
        button: {
          label: STR.sendStep.place(stop.name),
          act: { kind: 'build', maker: 'station', defId: stop.defId },
        },
      };
    }
    case 'heavy':
      return {
        text: S.heavy(Math.round(b.weight), Math.round(b.haul)),
        tone: 'short',
        button: depotButton,
      };
  }
}

/**
 * What a proposed train is and brings, in words: its engine, and the goods its wagons would carry
 * (of those the player's stations make, when any does), two at most.
 */
export function changeLine(
  goal: TrainGoal,
  owned: ReadonlySet<string>,
  biggest: number,
  wish = false,
  made: ReadonlySet<string> = new Set(),
): { engine: string; brings: string } {
  const S = STR.sendStep;
  const room = goal.wagons.reduce((a, id) => a + wagonDef(id).capacity, 0);
  const takes = [...new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []))];
  const here = takes.filter((c) => made.has(c));
  const goods = (here.length ? here : takes).slice(0, 2).map(cargoWord).join(S.or);
  const fresh = goal.locos.find((id) => itemKind(id) === 'loco' && !owned.has(id));
  const name = itemDef(fresh ?? goal.locos[0]).name;
  const engine = fresh ? S.newEngineNamed(name) : S.engineNamed(name);
  if (fresh && wish) return { engine, brings: STR.goalCard.needsRecipe };
  const brings =
    biggest > 0 && room > biggest
      ? S.bringsMore(room, goods, room - biggest)
      : S.brings(room, goods);
  return { engine, brings };
}

export const REWARD_MS = 12000;
export const REWARD_SHORT_MS = 6000;

export interface RewardView {
  /** whole units of each good set down; passengers too */
  units: Record<string, number>;
  money: number;
  before: number;
  after: number;
  /** the longer of the two bars */
  top: number;
  /** from the third reward on: smaller, and gone sooner */
  short: boolean;
  ms: number;
}

/** `seen` is how many rewards have been shown before this one. */
export function rewardView(
  r: Pick<TrainReward, 'units' | 'money' | 'perDayBefore' | 'perDayAfter'>,
  seen: number,
): RewardView {
  const units = Object.fromEntries(
    Object.entries(r.units)
      .map(([k, v]) => [k, Math.floor(v)] as const)
      .filter(([, v]) => v > 0),
  );
  const before = Math.round(r.perDayBefore);
  const after = Math.round(r.perDayAfter);
  const short = seen >= 2;
  return {
    units,
    money: Math.round(r.money),
    before,
    after,
    top: Math.max(1, before, after),
    short,
    ms: short ? REWARD_SHORT_MS : REWARD_MS,
  };
}
