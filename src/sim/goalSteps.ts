/**
 * The way to a train with a model the player has never had, as steps to take in order: draw the
 * engine's recipe, put up a depot of its gauge, draw the wagons' recipes, lay track at its gate, give the line a stop, gather the
 * materials. A goal of models already owned is only a matter of materials and has no steps.
 */
import type { Gauge } from '../data/content';
import { goalDepot, goalPlan, type Blocker, type GoalDeps, type TrainGoal } from './trainGoal';
import { consistGauge } from './compat';
import { BASIC_WAGONS } from '../gacha/crafting';
import { itemDef, itemKind } from '../gacha/items';

export type GoalStep = { done: boolean } & (
  | { kind: 'recipe'; defId: string }
  | { kind: 'depot'; gauge: Gauge }
  | { kind: 'track'; gauge: Gauge; depotId: number | null; short?: Blocker }
  /** `own`: the depot's other lines have their trains, this one needs a gate of its own */
  | { kind: 'stop'; depotId: number | null; own?: boolean }
  | { kind: 'materials' }
);

/**
 * The steps of the goal and which are done, or null for a goal that needs none. A step after one
 * not done yet is not done either, the materials apart: they are gathered at any time.
 */
export function goalSteps(goal: TrainGoal, deps: GoalDeps): GoalStep[] | null {
  const models = [...goal.locos, ...goal.wagons];
  const fresh = [...new Set(models)].filter(
    (id) => !deps.inventory.items.some((i) => i.defId === id),
  );
  const gauge = consistGauge(models.map(itemDef));
  if (!fresh.length || !gauge || gauge === 'mixed' || !goal.locos.length) return null;
  const plan = goalPlan(goal, deps);
  const blocked = (kind: string) => plan.blockers.some((b) => b.kind === kind);
  const depot = goalDepot(goal, deps);
  const depotId = depot?.id ?? null;
  const track = !!depot && !blocked('gate') && !blocked('room');
  // the basic wagons come with the first standard depot: they are never drawn for
  const drawn = fresh.filter((id) => !(BASIC_WAGONS as readonly string[]).includes(id));
  const recipes = (kind: 'loco' | 'wagon') =>
    drawn
      .filter((id) => itemKind(id) === kind)
      .map((defId): GoalStep => ({ kind: 'recipe', defId, done: deps.crafting.knows(defId) }));
  return [
    ...recipes('loco'),
    { kind: 'depot', gauge, done: !!depot },
    ...recipes('wagon'),
    {
      kind: 'track',
      gauge,
      depotId,
      done: track,
      // there is track, but the train is longer than it
      short: blocked('gate') ? undefined : plan.blockers.find((b) => b.kind === 'room'),
    },
    {
      kind: 'stop',
      depotId,
      done: track && !blocked('stop'),
      own: plan.blockers.some((b) => b.kind === 'stop' && !!b.own),
    },
    { kind: 'materials', done: plan.rows.every((r) => r.short <= 0) },
  ];
}
