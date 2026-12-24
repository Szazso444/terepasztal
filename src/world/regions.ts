import { startRegion, type GameMap } from './tiles';
import { rules } from '../sim/rules';

/**
 * Ring of each chunk around the start chunk (`startRegion`, ring 0): the Chebyshev distance in
 * whole chunks, so exactly one chunk is ring 0 on every grid, even or odd.
 */
export function regionTierMap(map: GameMap): number[] {
  const out: number[] = [];
  const { rx: cx, ry: cy } = startRegion(map);
  for (let ry = 0; ry < map.regionsY; ry++)
    for (let rx = 0; rx < map.regionsX; rx++)
      out.push(Math.max(Math.abs(rx - cx), Math.abs(ry - cy)));
  return out;
}

/** The ring a new game owns out to: 1 is the start chunk and the eight round it, nine chunks. */
export const START_RING = 1;

/**
 * Chunk ownership. The player starts with the start land (every chunk within `startRing` rings of
 * the start chunk: nine in a new game, `START_RING`) and buys neighbours; a chunk is
 * *revealed* (drawn as Uncharted, purchasable) when it touches an owned one, and hidden
 * otherwise. `tiers` holds each chunk's ring distance from the start, which drives the price.
 */
export class RegionState {
  readonly tiers: number[];
  unlocked: boolean[];
  /** how many chunks the start land holds: what a game owns before it buys any */
  readonly startCount: number;
  constructor(
    readonly map: GameMap,
    readonly startRing = 0,
  ) {
    this.tiers = regionTierMap(map);
    this.unlocked = this.tiers.map((t) => t <= startRing);
    this.startCount = this.ownedCount();
  }
  /** Own every chunk within `tier` rings of the start (levels, editor, legacy saves). */
  applyTier(tier: number): number[] {
    const newly: number[] = [];
    this.tiers.forEach((t, i) => {
      if (t <= tier && !this.unlocked[i]) {
        this.unlocked[i] = true;
        newly.push(i);
      }
    });
    return newly;
  }
  own(i: number) {
    if (!Number.isInteger(i) || i < 0 || i >= this.unlocked.length || this.unlocked[i])
      return false;
    this.unlocked[i] = true;
    return true;
  }
  regionIndex(x: number, y: number) {
    const rs = this.map.regionSize;
    return Math.floor(y / rs) * this.map.regionsX + Math.floor(x / rs);
  }
  isTileUnlocked(x: number, y: number) {
    return this.unlocked[this.regionIndex(x, y)] ?? false;
  }
  isTileRevealed(x: number, y: number) {
    return this.isRevealed(this.regionIndex(x, y));
  }
  /** Owned, or edge-adjacent to an owned chunk. */
  isRevealed(i: number) {
    if (!Number.isInteger(i) || i < 0 || i >= this.unlocked.length) return false;
    if (this.unlocked[i]) return true;
    return this.neighbours(i).some((n) => this.unlocked[n]);
  }
  /** All eight surrounding chunks (diagonals included). */
  neighbours(i: number): number[] {
    const rx = i % this.map.regionsX;
    const ry = Math.floor(i / this.map.regionsX);
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = rx + dx;
        const ny = ry + dy;
        if (nx < 0 || ny < 0 || nx >= this.map.regionsX || ny >= this.map.regionsY) continue;
        out.push(ny * this.map.regionsX + nx);
      }
    return out;
  }
  /** Number of chunks the player owns. */
  ownedCount() {
    let n = 0;
    for (const u of this.unlocked) if (u) n++;
    return n;
  }
  /**
   * The land the rules count that grow with it (depots, contracts): the start land as one, plus
   * every chunk owned beyond it. A save from before the start land was nine chunks owns fewer
   * than `startCount` and counts as the start land alone.
   */
  landCount() {
    return Math.max(1, this.ownedCount() - this.startCount + 1);
  }
  /**
   * Price of a chunk: the first ring beyond the start land costs `chunkCost`; each ring further
   * adds (mul − 1) of it, and every chunk bought makes the next `chunkCostStep` dearer.
   */
  price(i: number) {
    const ring = Math.max(1, this.tiers[i] - this.startRing);
    const far = 1 + (ring - 1) * (rules.chunkCostMul - 1);
    return Math.round(rules.chunkCost * far * (1 + rules.chunkCostStep) ** (this.landCount() - 1));
  }
  /** Bounding rectangle (tiles) of every revealed chunk. */
  revealedBounds() {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < this.unlocked.length; i++) {
      if (!this.isRevealed(i)) continue;
      const r = this.regionRect(i);
      x0 = Math.min(x0, r.x);
      y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w);
      y1 = Math.max(y1, r.y + r.h);
    }
    if (x0 === Infinity) return { x: 0, y: 0, w: this.map.w, h: this.map.h };
    return { x: x0, y: y0, w: Math.min(this.map.w, x1) - x0, h: Math.min(this.map.h, y1) - y0 };
  }
  regionRect(i: number) {
    const rs = this.map.regionSize;
    const rx = i % this.map.regionsX;
    const ry = Math.floor(i / this.map.regionsX);
    return { x: rx * rs, y: ry * rs, w: rs, h: rs };
  }
  toJSON() {
    return [...this.unlocked];
  }
  load(owned: boolean[]) {
    if (owned.length === this.unlocked.length) this.unlocked = [...owned];
  }
}
