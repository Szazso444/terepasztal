/**
 * The waves that break on the shores and the rocks: where in its round the wave at a point is. They run down the
 * wind, a wave every LENGTH tiles, and the water's shader (surf.ts, shoreFoam.ts) and the bursts of spray
 * (spray.ts) read the same one, so the foam leaps up where the drops fly. The place is carried along
 * at the middle of the view, so nothing jumps when the wind turns.
 */
/** Tiles from one wave to the next. */
export const LENGTH = 8.5;
/** The share of a round a rock's burst takes; then the water about it is quiet. */
export const BURST = 0.6;
/** Tiles a second they run, in a calm and what a full wind adds. */
const PACE = 0.95,
  PACE_WIND = 0.5;

class Surge {
  /** the middle of the view, in tiles, and the way the wind blows */
  x = 0;
  y = 0;
  wx = 1;
  wy = 0;
  strength = 0;
  /** where the waves are at the middle, tiles along the wind, within one LENGTH */
  place = 0;
  /** the rounds `place` has been taken back by, which tell one wave from the next */
  rounds = 0;

  blow(
    view: { x: number; y: number; w: number; h: number } | null,
    wind: { strength: number; tile: { x: number; y: number } },
    dt: number,
  ) {
    const { tile, strength } = wind;
    if (view) {
      const cx = view.x + view.w / 2,
        cy = view.y + view.h / 2,
        x = cx / 64 + cy / 32,
        y = cy / 32 - cx / 64;
      this.place += (x - this.x) * tile.x + (y - this.y) * tile.y;
      this.x = x;
      this.y = y;
    }
    this.wx = tile.x;
    this.wy = tile.y;
    this.strength = strength;
    this.place -= dt * (PACE + PACE_WIND * strength);
    const over = Math.floor(this.place / LENGTH);
    this.place -= over * LENGTH;
    this.rounds = (this.rounds + over) % 1024;
  }
  /** Seconds a round takes. */
  get round() {
    return LENGTH / (PACE + PACE_WIND * this.strength);
  }
  /** Where the wave at map point (x, y) is in its round: 0 as it strikes, to 1 before the next. */
  at(x: number, y: number) {
    const t = -((x - this.x) * this.wx + (y - this.y) * this.wy + this.place) / LENGTH;
    return t - Math.floor(t);
  }
}
export const surge = new Surge();
