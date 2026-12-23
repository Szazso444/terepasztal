/** The train the player is putting together, as far as the save keeps it. */
export interface TrainGoal {
  /** model ids, one entry per vehicle, in consist order */
  locos: string[];
  wagons: string[];
  /** the depot it is meant to roll out of; null picks by gauge (`Fleet.depotFor`) */
  depotId: number | null;
  name?: string;
}
