import type { Station } from '../sim/stations';
import type { Train } from '../sim/trains';
import { STR } from '../strings';
import type { ConfirmOptions } from './kit';

/**
 * The trains a station's removal takes something from: a depot's own, and every train that stops
 * there, is bound there or stands there.
 */
export function trainsNaming(s: Station, trains: readonly Train[]): Train[] {
  const at = (stops: readonly { stationId: number }[]) => stops.some((p) => p.stationId === s.id);
  return trains.filter(
    (t) =>
      t.depotId === s.id ||
      t.detour === s.id ||
      t.atStation?.id === s.id ||
      at(t.schedule) ||
      at(t.program),
  );
}

type Confirm = (title: string, text: string, o: ConfirmOptions) => Promise<boolean>;

/**
 * Take a station down: at once when no train names it, else only on a yes to a question that
 * names them. True when it asked, and `remove` waits for the answer.
 */
export function askDemolish(
  s: Station,
  trains: readonly Train[],
  question: Confirm,
  remove: () => void,
): boolean {
  const named = trainsNaming(s, trains);
  if (!named.length) return false;
  void question(
    STR.station.demolishAsk(s.name),
    STR.station.demolishTrains(named.map((t) => t.name).join(' · ')),
    { yes: STR.station.demolish, danger: true },
  ).then((ok) => {
    if (ok) remove();
  });
  return true;
}
