/**
 * What the workshop screen decides, apart from drawing it: what a model's card says at a glance,
 * which number compares it with the best owned, which model the side starts on, which button is
 * the gold one, what an age without a useful draw points to, and the goal "Put it on a train"
 * sets. DOM-free, so it runs under Node.
 */
import { itemDef } from '../gacha/items';
import { consistGauge, gaugeOf } from '../sim/compat';
import { addToGoal, emptyGoal, type TrainGoal } from '../sim/trainGoal';
import type { VehicleStanding } from '../sim/vehicleValue';
import { chipToken } from './resTokens';

/** A model's state on its card. `later`: its line or its recipe waits for a later age. */
export type ModelState = 'owned' | 'ready' | 'short' | 'unknown' | 'later';

export function modelState(s: {
  owned: number;
  known: boolean;
  runsNow: boolean;
  affordable: boolean;
}): ModelState {
  if (s.owned > 0) return 'owned';
  if (!s.runsNow) return 'later';
  if (!s.known) return 'unknown';
  return s.affordable ? 'ready' : 'short';
}

/** Whether a model can be put on a train: one is owned, or one can be built in this age. */
export function wantable(s: { owned: number; known: boolean; runsNow: boolean }): boolean {
  return s.owned > 0 || (s.known && s.runsNow);
}

export interface NumberPart {
  stat: 'speed' | 'power' | 'capacity';
  n: number;
}
/** The one number line against the best owned: what differs, and how it reads. */
export interface NumberLine {
  tone: 'first' | 'good' | 'mixed' | 'bad' | 'same';
  parts: NumberPart[];
}

export function numberLine(s: Pick<VehicleStanding, 'first' | 'better'>): NumberLine {
  if (s.first) return { tone: 'first', parts: [] };
  const all: NumberPart[] = [
    { stat: 'speed', n: s.better.speedPct },
    { stat: 'power', n: s.better.power },
    { stat: 'capacity', n: s.better.capacity },
  ];
  const parts = all.filter((p) => p.n !== 0);
  const up = parts.some((p) => p.n > 0);
  const down = parts.some((p) => p.n < 0);
  return { tone: up && down ? 'mixed' : up ? 'good' : down ? 'bad' : 'same', parts };
}

/**
 * The model the side starts on: one known and not owned yet, else the rarest engine owned, else
 * any owned, else the first. The models come common ones first, engines before wagons.
 */
export function defaultModel(
  models: readonly { id: string; kind: 'loco' | 'wagon'; owned: number; known: boolean }[],
): string | null {
  const owned = [...models].reverse().filter((m) => m.owned > 0);
  return (
    models.find((m) => m.known && !m.owned)?.id ??
    owned.find((m) => m.kind === 'loco')?.id ??
    owned[0]?.id ??
    models[0]?.id ??
    null
  );
}

/**
 * The one gold button. The side's "Put it on a train" once the player has picked a model that can
 * go on one, or a known model still waits to be built; else the draw, when one can be made.
 */
export function goldAction(s: {
  canDraw: boolean;
  canWant: boolean;
  /** the player chose the model on the side */
  picked: boolean;
  /** some model is known and none of it is owned */
  untried: boolean;
}): 'want' | 'draw' | null {
  if (s.canWant && (s.picked || s.untried || !s.canDraw)) return 'want';
  return s.canDraw ? 'draw' : null;
}

/**
 * The age that brings something to draw, when this one holds nothing useful: the first later age
 * in which the pool of the tab's age, or of a newer one, has a model not known whose line is open.
 * Null when no age does.
 */
export function ageBringingMore(s: {
  tier: number;
  now: number;
  /** the ages shown, in order */
  ages: readonly number[];
  pool: (tier: number) => readonly string[];
  knows: (id: string) => boolean;
  lineOpen: (id: string, age: number) => boolean;
}): number | null {
  return (
    s.ages.find(
      (age) =>
        age > s.now &&
        s.ages.some(
          (t) =>
            t >= s.tier && t <= age && s.pool(t).some((id) => !s.knows(id) && s.lineOpen(id, age)),
        ),
    ) ?? null
  );
}

/** The goal with the model in it; a goal of another gauge is left behind for a new one. */
export function wantGoal(goal: TrainGoal | null, defId: string): TrainGoal {
  const held = goal ? [...goal.locos, ...goal.wagons].map(itemDef) : [];
  const fits = held.length > 0 && consistGauge(held) === gaugeOf(itemDef(defId));
  // asked for twice it is still one: more of a model are added in the depot
  if (fits && [...goal!.locos, ...goal!.wagons].includes(defId)) return goal!;
  return addToGoal(fits ? goal! : emptyGoal(), defId);
}

/**
 * The materials line of the foot: each resource and how much of it the store holds, whole, as
 * amount-and-icon chips (`resTokens.ts`; `stripRich` reads it back as "288 iron").
 */
export function stockLine(keys: readonly string[], have: (k: string) => number): string {
  return keys
    .map((k) => chipToken({ id: k, amount: String(Math.floor(have(k))), short: false }))
    .join(' · ');
}
