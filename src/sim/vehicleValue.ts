/**
 * What a model would change for this player: the line it runs on and from which age, whether it
 * can run now, and what it adds over the best vehicle of its kind already owned.
 */
import type { Gauge } from '../data/content';
import { craftTier, lineOpen } from '../gacha/crafting';
import { itemDef, itemKind, levelMul, type LocoDef, type WagonDef } from '../gacha/items';
import { lineAge, type TrackClass } from '../world/track';
import { CLASS_LINE, classOf, gaugeOf } from './compat';
import type { LoopDeps } from './trainGoal';

export type VehicleDeps = Pick<LoopDeps, 'builder' | 'inventory' | 'economy'>;

export interface VehicleStanding {
  /** the smallest line the model runs on */
  line: TrackClass;
  /** index of the age that line is first built in */
  opensAt: number;
  /** its line can be laid and its recipe's age has begun */
  runsNow: boolean;
  /** its gauge, while no depot of it stands */
  needsDepot: Gauge | null;
  /**
   * Against the best owned vehicle of the same kind, stat by stat, a new copy (level 1) against
   * the owned at their levels; all 0 when `first`. `speedPct` and `power` are an engine's (percent
   * faster, tonnes more), `capacity` a wagon's (units more).
   */
  better: { speedPct: number; power: number; capacity: number };
  /** nothing of its kind is owned to compare with */
  first: boolean;
}

/** What a wagon is for: its cargo class, with the carts and maintenance wagons apart. */
function wagonKind(d: WagonDef) {
  return `${d.carries}|${d.service ?? ''}|${d.maintenance ? 'mend' : ''}`;
}

export function vehicleStanding(defId: string, deps: VehicleDeps): VehicleStanding {
  const def = itemDef(defId);
  const loco = itemKind(defId) === 'loco';
  const line = CLASS_LINE[classOf(def)];
  const gauge = gaugeOf(def);
  const owned = deps.inventory.items
    .filter((i) => i.kind === (loco ? 'loco' : 'wagon'))
    .map((i) => ({ def: itemDef(i.defId), mul: levelMul(i.level) }))
    .filter((o) => loco || wagonKind(o.def as WagonDef) === wagonKind(def as WagonDef));
  const best = (stat: (d: LocoDef & WagonDef) => number) =>
    Math.max(...owned.map((o) => stat(o.def as LocoDef & WagonDef) * o.mul));
  const better = { speedPct: 0, power: 0, capacity: 0 };
  if (owned.length) {
    if (loco) {
      const l = def as LocoDef;
      better.speedPct = Math.round((l.speed / best((d) => d.speed) - 1) * 100);
      better.power = Math.round(l.power - best((d) => d.power));
    } else better.capacity = Math.round((def as WagonDef).capacity - best((d) => d.capacity));
  }
  return {
    line,
    opensAt: lineAge(line),
    runsNow: lineOpen(defId, deps.economy.tier) && craftTier(defId) <= deps.economy.tier,
    needsDepot: deps.builder.depotsOf(gauge).length ? null : gauge,
    better,
    first: !owned.length,
  };
}
