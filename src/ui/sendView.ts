/**
 * The send step of the train loop as plain data: whether the goal would roll out now, and when not,
 * the one thing that is in the way (`goalCard.ts` and `depot.ts` draw it). The game's own report,
 * gate by gate, comes along for a tooltip.
 */
import type { Cost } from '../data/content';
import { itemDef, wagonDef } from '../gacha/items';
import { consistAccess } from '../sim/compat';
import type { Fleet } from '../sim/fleet';
import { STATION_DEFS, type Station } from '../sim/stations';
import { goalDepot, lineFor, sendDepot, type LoopDeps, type TrainGoal } from '../sim/trainGoal';
import type { RouteMode, StopPlan } from '../sim/trains';

export interface SendDeps {
  builder: LoopDeps['builder'];
  fleet: LoopDeps['fleet'] & Pick<Fleet, 'previewModels' | 'jamsFrom' | 'depotClasses'>;
}

export interface SendHow {
  /** the depot on screen, which is not traded for another */
  depot?: Station | null;
  stops?: StopPlan[];
  mode?: RouteMode;
}

export interface SendStep {
  /**
   * `jam`: it would go, and block or be blocked on a single line. `noTrack`, `noStation`, `busy`,
   * `noWay`: it would not go.
   */
  kind: 'ready' | 'jam' | 'noTrack' | 'noStation' | 'busy' | 'noWay';
  depot: Station;
  /** ready: the depot it was to leave from, when another one is taken instead */
  insteadOf: Station | null;
  /** jam: another depot it can leave from with a clear line */
  other: Station | null;
  /** the track line a way out is laid with */
  cls: string;
  /** the game's own refusal, gate by gate */
  report: string | null;
}

/**
 * The game laying a passing loop by itself. `TrainLoop` is to have these two; until it does, the
 * way out is the switch tool.
 */
export interface LoopLayer {
  passingLoop?(
    goal: TrainGoal,
  ): { cost: Cost; at: { x: number; y: number }; affordable: boolean } | { reason: string };
  layLoop?(goal: TrainGoal): unknown;
}

export interface LoopOffer {
  cost: Cost;
  affordable: boolean;
  lay(): void;
}

/** The passing loop the game would lay for this goal; null when it offers none. */
export function loopOffer(
  loop: object,
  goal: TrainGoal,
  run: (fn: () => unknown) => unknown = (fn) => fn(),
): LoopOffer | null {
  const layer = loop as LoopLayer;
  if (!layer.passingLoop || !layer.layLoop) return null;
  const found = layer.passingLoop(goal);
  if ('reason' in found) return null;
  return {
    cost: found.cost,
    affordable: found.affordable,
    lay: () => void run(() => layer.layLoop!(goal)),
  };
}

/** The line of track a way out of this consist is laid with: the smallest of its gauge. */
export function trackClassOf(goal: TrainGoal): string {
  const gauge = goal.locos.concat(goal.wagons).map((id) => itemDef(id).gauge ?? 'regular')[0];
  return !gauge || gauge === 'regular' ? 'branch' : gauge;
}

export function sendStep(goal: TrainGoal, deps: SendDeps, how: SendHow = {}): SendStep | null {
  if (!goal.locos.length) return null;
  const depot = how.depot ?? sendDepot(goal, deps);
  if (!depot) return null;
  const { fleet } = deps;
  const models = [...goal.locos, ...goal.wagons];
  const stops = how.stops ?? [];
  const mode = how.mode ?? 'schedule';
  const step = (kind: SendStep['kind'], more: Partial<SendStep> = {}): SendStep => ({
    kind,
    depot,
    insteadOf: null,
    other: null,
    cls: trackClassOf(goal),
    report: null,
    ...more,
  });
  const out = fleet.previewModels(goal.locos, goal.wagons, stops, depot.id, mode);
  if (out.reason !== null || !out.gate) {
    const report = out.reason;
    const { classes } = consistAccess(models.map(itemDef));
    if (![...fleet.depotClasses(depot)].some((c) => classes.has(c)))
      return step('noTrack', { report });
    if (mode !== 'maintenance' && stops.length < 2) {
      const line = lineFor(depot, models, fleet);
      if (!line) return step('noStation', { report });
      if (!line.free) return step('busy', { report });
    }
    return step('noWay', { report });
  }
  if (fleet.jamsFrom(out.gate)) {
    const other =
      deps.builder.depotsOf(depot.def.gauge ?? 'regular').find((d) => {
        const line = d !== depot && lineFor(d, models, fleet);
        return !!line && line.free && !line.jams;
      }) ?? null;
    return step('jam', { other });
  }
  const meant = how.depot ? null : goalDepot(goal, deps);
  return step('ready', { insteadOf: meant && meant !== depot ? meant : null });
}

/**
 * The station to put on a line that has none: one that makes what the goal is short of and the
 * wagons carry, else a Farm Halt, else one that makes what they carry.
 */
export function stopFor(goal: TrainGoal, short: readonly string[], tier: number): string {
  const takes = new Set(goal.wagons.flatMap((id) => wagonDef(id).accepts ?? []));
  const open = STATION_DEFS.filter((d) => !d.depot && d.tier <= tier);
  const makes = (good: string) => open.find((d) => d.produces.some((p) => p.cargo === good));
  for (const good of short) {
    const def = takes.has(good) && makes(good);
    if (def) return def.id;
  }
  const farm = open.find((d) => d.id === 'farm');
  if (farm && farm.produces.some((p) => takes.has(p.cargo))) return farm.id;
  return (open.find((d) => d.produces.some((p) => takes.has(p.cargo))) ?? farm ?? open[0]).id;
}
