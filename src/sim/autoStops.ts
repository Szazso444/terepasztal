/** How long a train on an automatic route waits at its stops. */
import { rules } from './rules';
import type { StopPlan } from './trains';

/** What a train just sent out waits at a stop on its first round before it takes what it has, s. */
export const FIRST_ROUND_DWELL = 45;
/** The least a stop is given on a long route, s. */
const LEAST_DWELL = 20;

/**
 * The stops of an automatic route: none waits a whole day for full wagons, so that something
 * arrives soon, and none longer than its train ever waits (`Train.fullWait`). The first round is
 * shorter still. A stop with a limit of its own keeps it.
 */
export function quickStops(stops: readonly StopPlan[], fullWait = Infinity): StopPlan[] {
  const later = Math.min(rules.firstTrainWaitSeconds, fullWait);
  return stops.map((s) =>
    s.waitFull && !(s.maxDwell && s.maxDwell > 0)
      ? { ...s, maxDwell: later, firstDwell: Math.min(FIRST_ROUND_DWELL, later) }
      : { ...s },
  );
}

/**
 * The same route as it grows: the stops where the train loads share one stop's wait between them,
 * so a line with six yards is not six times slower to go round.
 */
export function pacedStops(stops: readonly StopPlan[], fullWait = Infinity): StopPlan[] {
  const later = Math.min(rules.firstTrainWaitSeconds, fullWait);
  const loading = stops.filter((s) => s.waitFull && s.load !== 'none').length;
  const each = Math.max(LEAST_DWELL, later / Math.max(1, loading));
  return stops.map((s) =>
    s.waitFull
      ? { ...s, maxDwell: each, firstDwell: Math.min(s.firstDwell ?? FIRST_ROUND_DWELL, each) }
      : { ...s },
  );
}
