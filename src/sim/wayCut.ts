import type { Station } from './stations';
import type { Train } from './trains';

/**
 * The station a train standing at one can no longer get to, or null. A moving train finds its way
 * cut by itself (`noRoute`); a loading or waiting one asks nothing of the rails until it leaves.
 * On its own stops or a job it is the next of them; choosing as it goes, it is a depot of its
 * gauge, when none is left in reach. `leadsTo` is whether the rails from where it stands join the
 * station's platform.
 */
export function lostStop(
  t: Train,
  stations: readonly Station[],
  leadsTo: (s: Station) => boolean,
): number | null {
  if ((t.state !== 'loading' && t.state !== 'waiting') || t.maintaining) return null;
  if (!t.dynamic || t.job) {
    const at = t.detour !== null && t.detour === t.atStation?.id ? 0 : 1;
    const id = t.route.length ? t.route[(t.routeIndex + at) % t.route.length] : undefined;
    const next = stations.find((s) => s.id === id);
    return next && next !== t.atStation && !leadsTo(next) ? next.id : null;
  }
  const gauge = t.atStation?.def.gauge ?? 'regular';
  const home = stations.find((s) => s.id === t.depotId)?.def.gauge ?? gauge;
  const depots = stations.filter((s) => s.def.depot && (s.def.gauge ?? 'regular') === home);
  return depots.length && !depots.some(leadsTo) ? depots[0].id : null;
}
