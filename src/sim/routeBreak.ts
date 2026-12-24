// A train that has lost its way is told to the player once, when it happens. The sim keeps the
// train's state; this keeps what has been said, so a break that lasts is one message and the next
// break of the same train is another.

/** What a train must stay out of `noRoute` for before the next time counts as a new break. */
export const BREAK_CLEAR_SECONDS = 20;

/** The two fields of a train this reads. */
export interface RouteFacts {
  id: number;
  state: string;
  /** a standing train's way is cut (`Train.lostStop`) */
  lostStop?: number | null;
}

export class RouteBreaks {
  /** train id -> game time it was last seen out of `noRoute` (absent: not out of it since the break began) */
  private broken = new Map<number, number | null>();

  /**
   * The trains whose route broke since the last call, each once per break. A train that leaves
   * `noRoute` for less than `BREAK_CLEAR_SECONDS` (the state flickers while it looks for a way) is
   * still in the same break.
   */
  update(trains: readonly RouteFacts[], now: number): number[] {
    const fresh: number[] = [];
    const live = new Set<number>();
    for (const t of trains) {
      live.add(t.id);
      const away = this.broken.get(t.id);
      if (t.state === 'noRoute' || t.lostStop != null) {
        if (away === undefined) fresh.push(t.id);
        this.broken.set(t.id, null);
      } else if (away !== undefined) {
        if (away === null) this.broken.set(t.id, now);
        else if (now - away >= BREAK_CLEAR_SECONDS) this.broken.delete(t.id);
      }
    }
    for (const id of [...this.broken.keys()]) if (!live.has(id)) this.broken.delete(id);
    return fresh;
  }
}
