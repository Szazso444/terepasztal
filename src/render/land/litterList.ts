/**
 * The small stones the ground's painter lays down (litter.ts), by the chunk their foot is on. Whoever
 * sets one adds it here instead of making a sprite, and takes it away again when it gives way; the
 * chunks it showed on are painted anew.
 */
import { LITTER_REACH, LITTER_SIZE } from './litter';

/** Tiles to a chunk of the painted ground (landscape.ts). */
const CHUNK = 8;

/** A stone that lies on the ground. */
export interface Lying {
  /** its number in LITTER, its foot in world px, its scale */
  of: readonly [number, number, number, number];
  home: number;
}

export class LitterList {
  private readonly homes = new Map<number, Set<Lying>>();
  /** chunks with a stone that came or went since the last look */
  private readonly changed = new Set<number>();

  constructor(
    /** asked when the stones of the chunk at tile (x, y) are no longer those it was painted with */
    private readonly repaint: (x: number, y: number) => void,
  ) {}

  /** How many lie on the map. */
  get count() {
    let n = 0;
    for (const home of this.homes.values()) n += home.size;
    return n;
  }

  /** Lays stone number `of[0]` on tile (x, y). */
  add(of: Lying['of'], x: number, y: number): Lying {
    const home = Math.floor(y / CHUNK) * 4096 + Math.floor(x / CHUNK),
      one: Lying = { of, home };
    let list = this.homes.get(home);
    if (!list) this.homes.set(home, (list = new Set()));
    list.add(one);
    this.changed.add(home);
    return one;
  }
  remove(one: Lying) {
    if (this.homes.get(one.home)?.delete(one)) this.changed.add(one.home);
  }

  /** The stones that show on the chunk of tiles (x, y, w, h), from the back, `LITTER_SIZE` numbers each. */
  on(x: number, y: number, w: number, h: number): Float32Array | undefined {
    const all: Lying['of'][] = [];
    for (let cy = Math.floor((y - LITTER_REACH) / CHUNK); cy * CHUNK < y + h + LITTER_REACH; cy++)
      for (let cx = Math.floor((x - LITTER_REACH) / CHUNK); cx * CHUNK < x + w + LITTER_REACH; cx++)
        for (const { of } of this.homes.get(cy * 4096 + cx) ?? []) all.push(of);
    if (!all.length) return;
    // in the same order from every chunk, whenever each was laid
    all.sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0]);
    const out = new Float32Array(all.length * LITTER_SIZE);
    all.forEach((of, q) => out.set(of, q * LITTER_SIZE));
    return out;
  }

  /** Once a frame: has the chunks painted anew whose stones changed, and those beside them. */
  update() {
    if (!this.changed.size) return;
    const chunks = new Set<number>();
    for (const home of this.changed)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) chunks.add(home + dy * 4096 + dx);
    this.changed.clear();
    for (const k of chunks) {
      const cx = ((k + 2048) % 4096) - 2048;
      this.repaint(cx * CHUNK, ((k - cx) / 4096) * CHUNK);
    }
  }
}
