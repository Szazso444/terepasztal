/**
 * What the goal line's station steps ask for, apart from the game: each ticks on the thing its words
 * name, and on nothing else. A passenger Station is a station but not a Farm Halt, and two of them
 * make a contract possible without there being a town station.
 */
interface StationLike {
  def: { id: string };
}

/** The Farm Halt step: a Farm Halt whose platform stands on the depot's rails. */
export function farmHaltPlaced<S extends StationLike>(
  stations: readonly S[],
  onDepotRails: (s: S) => boolean,
): boolean {
  return stations.some((s) => s.def.id === 'farm' && onDepotRails(s));
}

/** The town step: a town station with a platform. */
export function townStationReady<S extends StationLike>(
  stations: readonly S[],
  platforms: (s: S) => number,
): boolean {
  return stations.some((s) => s.def.id === 'town' && platforms(s) > 0);
}
