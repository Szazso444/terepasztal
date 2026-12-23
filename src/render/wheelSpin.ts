/**
 * Turning wheels are drawn as a short cycle of frames (one turn of coupled wheels with their rods,
 * or one step of a plain wheel's symmetry). A layer keeps its place in that cycle as a number in
 * 0..1 and moves on by the track it has rolled.
 */

/** No more than this share of a cycle in one frame: beyond it wheels seem to stand or run back. */
export const SPIN_CAP = 0.34;

/**
 * The layer's place in its cycle after rolling `rolled` tiles towards its own front (negative:
 * backwards), `cycle` tiles of track making one cycle. A fast train's step is held at SPIN_CAP,
 * so its wheels keep turning the way it runs.
 */
export function advanceSpin(u: number, rolled: number, cycle: number): number {
  if (!(cycle > 0) || !Number.isFinite(rolled)) return u;
  const step = Math.max(-SPIN_CAP, Math.min(SPIN_CAP, rolled / cycle));
  const v = (u + step) % 1;
  return v < 0 ? v + 1 : v;
}

/** Which of the cycle's `phases` frames shows at place `u` (0..1). */
export function spinPhase(u: number, phases: number): number {
  return Math.min(phases - 1, Math.max(0, Math.floor(u * phases)));
}

/**
 * The track a train has covered, by the frame rather than by the sim tick. `Train.distance` steps
 * once per tick (a third of the frames at 1×), so rolling the wheels by its change made a frame in
 * three carry the whole tick's turn and the others none: held to `SPIN_CAP` that jerked the wheels
 * and turned them at a third of the true rate at a narrow engine's top speed. Between ticks the
 * distance is glided from the last tick's to this one's by the loop's `alpha`, exactly as the
 * bodies are placed, so the wheels turn with what is seen of the train.
 */
export class DistanceGlide {
  private readonly runs = new Map<number, { prev: number; cur: number; shown: number }>();

  /** Track covered since the previous call for train `id`: signed, 0 on the first call. */
  advance(id: number, distance: number, alpha: number): number {
    const s = this.runs.get(id);
    if (!s || !Number.isFinite(distance)) {
      if (Number.isFinite(distance))
        this.runs.set(id, { prev: distance, cur: distance, shown: distance });
      return 0;
    }
    // a jump (a train set down somewhere else) is not rolled through
    if (Math.abs(distance - s.cur) >= JUMP) {
      s.prev = s.cur = s.shown = distance;
      return 0;
    }
    if (distance !== s.cur) {
      s.prev = s.cur;
      s.cur = distance;
    }
    const a = Math.min(1, Math.max(0, alpha));
    const shown = s.prev + (s.cur - s.prev) * a;
    const moved = shown - s.shown;
    s.shown = shown;
    return moved;
  }

  drop(id: number) {
    this.runs.delete(id);
  }
}

/** A change of distance this large in one tick is a train set down, not run. */
const JUMP = 2;
