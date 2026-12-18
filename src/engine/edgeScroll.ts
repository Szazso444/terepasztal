/** The pointer must rest at the screen edge this long before the camera starts to follow it. */
export const EDGE_DWELL_S = 0.3;
/** After the dwell the speed climbs from `EDGE_START_GAIN` to full over this long. */
export const EDGE_RAMP_S = 0.5;
export const EDGE_START_GAIN = 0.2;

/**
 * Edge scrolling that cannot run away: a pointer that only passes the edge, or rests there for a
 * click on a panel, moves nothing; one that stays scrolls slowly at first and then at full speed.
 * `step` is called once a frame with whether the pointer is at an edge now, and returns the share
 * (0 to 1) of the camera's pan speed the edge may use this frame.
 */
export class EdgeScroll {
  private held = 0;

  step(dt: number, atEdge: boolean): number {
    if (!atEdge) {
      this.held = 0;
      return 0;
    }
    this.held += Math.min(dt, 0.1);
    if (this.held < EDGE_DWELL_S) return 0;
    const ramp = Math.min(1, (this.held - EDGE_DWELL_S) / EDGE_RAMP_S);
    return EDGE_START_GAIN + (1 - EDGE_START_GAIN) * ramp;
  }
}
