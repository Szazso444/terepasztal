import type { SituationPlaceKind } from '../data/content';
import type { Builder } from '../sim/build';
import { connectedPlatforms } from '../sim/bridges';
import type { PlaceCandidate, SituationMap, Tile } from '../sim/situations';
import { DIRS } from './iso';

/** Tiles of rail a flood reaches past each end of its bridge. */
export const BRIDGE_APPROACH = 1;

/**
 * Where a situation can happen, read from the built world: a working station with rail (`line`), a
 * bridge run with rail (`bridge`, named by its lowest tile key), a depot. Nothing is kept between
 * calls, so a place demolished since is gone at the next question.
 */
export class WorldSituationMap implements SituationMap {
  constructor(private readonly ground: () => Builder) {}

  get width() {
    return this.ground().track.w;
  }

  candidates(kind: SituationPlaceKind): PlaceCandidate[] {
    const b = this.ground();
    if (kind === 'depot')
      return b.stations
        .filter((s) => s.def.depot && !s.closed)
        .map((s) => ({ id: s.id, focus: { x: s.x, y: s.y } }));
    if (kind === 'line')
      return b.stations
        .filter((s) => !s.def.depot && !s.closed && b.platformTiles(s).length > 0)
        .map((s) => ({ id: s.id, focus: { ...b.platformTiles(s)[0] } }));
    return this.bridges(b).map((run) => {
      const mid = run[run.length >> 1];
      return { id: run[0], focus: this.tileOf(b, mid) };
    });
  }

  /**
   * Is the place still there? A bridge stays itself while the platform it is named by carries rail,
   * also when the player builds it longer, which would give the run another name.
   */
  exists(kind: SituationPlaceKind, id: number): boolean {
    const b = this.ground();
    if (kind === 'bridge') {
      const t = this.tileOf(b, id);
      return !!b.platformAt(t.x, t.y) && b.track.has(t.x, t.y);
    }
    const s = b.stations.find((x) => x.id === id);
    if (!s || s.closed || !!s.def.depot !== (kind === 'depot')) return false;
    return kind === 'depot' || b.platformTiles(s).length > 0;
  }

  tiles(kind: SituationPlaceKind, id: number, radius: number): number[] {
    const b = this.ground();
    if (kind === 'depot') return [];
    if (kind === 'line') {
      const s = b.stations.find((x) => x.id === id);
      return s
        ? this.along(
            b,
            b.platformTiles(s).map((t) => b.track.key(t.x, t.y)),
            radius,
          )
        : [];
    }
    const run = this.bridges(b).find((r) => r.includes(id));
    return run ? this.along(b, run, BRIDGE_APPROACH) : [];
  }

  private tileOf(b: Builder, key: number): Tile {
    const x = key % b.track.w;
    return { x, y: (key - x) / b.track.w };
  }

  /** The bridge runs with rail, each as its rail tiles' keys in rising order. */
  private bridges(b: Builder): number[][] {
    const seen = new Set<object>();
    const runs: number[][] = [];
    for (const p of b.buildings.values()) {
      if (seen.has(p) || !b.platformAt(p.x, p.y)) continue;
      const all = connectedPlatforms(b, p);
      for (const q of all) seen.add(q);
      const keys = all.filter((q) => b.track.has(q.x, q.y)).map((q) => b.track.key(q.x, q.y));
      if (keys.length) runs.push(keys.sort((m, n) => m - n));
    }
    return runs.sort((m, n) => m[0] - n[0]);
  }

  /** The track tiles within `steps` joined tiles of the seeds, the seeds first. */
  private along(b: Builder, seeds: readonly number[], steps: number): number[] {
    const out = new Set(seeds);
    let edge = [...out];
    for (let i = 0; i < steps && edge.length; i++) {
      const next: number[] = [];
      for (const k of edge) {
        const { x, y } = this.tileOf(b, k);
        for (const d of DIRS) {
          if (!b.track.connected(x, y, d)) continue;
          const to = b.track.next(x, y, d),
            n = b.track.key(to.x, to.y);
          if (out.has(n)) continue;
          out.add(n);
          next.push(n);
        }
      }
      edge = next;
    }
    return [...out];
  }
}
