// The Builder's look-ups over its station list, without walking the list: by id, by the tile a
// footprint covers and by the tile a harbour's jetty lies on. Where several stations would match,
// the answer is the one that comes first in the list, as a search from its start finds it.

import { type Station, stationMoves } from './stations';
import { jettyTiles } from './harbour';

/** Array methods that change what a list holds or in which order. */
const MUTATORS = [
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
] as const;

/** A tile as one number. Whole tiles within ±32768 of the origin have keys of their own. */
const tileKey = (x: number, y: number) => (y + 32768) * 65536 + (x + 32768);
const whole = (x: number, y: number) =>
  Number.isInteger(x) && Number.isInteger(y) && Math.abs(x) < 32768 && Math.abs(y) < 32768;

/**
 * Indexes over `list`, a plain array that anyone may write with its array methods or by setting its
 * `length`: the methods are wrapped on this one array to mark the indexes stale, and the length is
 * compared on every look-up. Writing an element by its index (`list[i] = s`) goes unnoticed, so
 * nothing does that. A station that moves or turns marks the tile indexes stale (`stationMoves`).
 * A stale index is built again by the next look-up that needs it.
 */
export class StationIndex {
  private writes = 0;
  /** what each index was built at: the list's writes and length, and for tiles the moves */
  private ids: { writes: number; length: number; map: Map<number, Station> } | null = null;
  private tiles: Tiles | null = null;
  private jetties: Tiles | null = null;

  constructor(private readonly list: Station[]) {
    const written = () => void this.writes++;
    for (const name of MUTATORS) {
      const run = Array.prototype[name] as (this: Station[], ...args: unknown[]) => unknown;
      Object.defineProperty(list, name, {
        configurable: true,
        writable: true,
        value: function (this: Station[], ...args: unknown[]) {
          // marked after it too: a sort's comparator may look a station up in the middle
          written();
          const out = run.apply(this, args);
          written();
          return out;
        },
      });
    }
  }

  byId(id: number): Station | undefined {
    const list = this.list;
    let kept = this.ids;
    if (!kept || kept.writes !== this.writes || kept.length !== list.length) {
      const map = new Map<number, Station>();
      for (const s of list) if (!map.has(s.id)) map.set(s.id, s);
      kept = this.ids = { writes: this.writes, length: list.length, map };
    }
    return kept.map.get(id);
  }

  /** The station whose footprint covers (x, y). */
  covering(x: number, y: number): Station | undefined {
    // a point between tiles is asked of each station itself
    if (!whole(x, y)) return this.list.find((s) => s.covers(x, y));
    if (!this.current(this.tiles))
      this.tiles = this.build((s, put) => {
        for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) put(x, y);
      });
    return this.tiles!.map.get(tileKey(x, y));
  }

  /** The station whose jetty lies on (x, y). */
  jettyOn(x: number, y: number): Station | undefined {
    if (!whole(x, y)) return undefined;
    if (!this.current(this.jetties))
      this.jetties = this.build((s, put) => {
        if (s.def.jetty) for (const t of jettyTiles(s.def, s.x, s.y, s.rot)) put(t.x, t.y);
      });
    return this.jetties!.map.get(tileKey(x, y));
  }

  private current(kept: Tiles | null) {
    return (
      !!kept &&
      kept.writes === this.writes &&
      kept.length === this.list.length &&
      kept.moves === stationMoves()
    );
  }

  private build(tilesOf: (s: Station, put: (x: number, y: number) => void) => void): Tiles {
    const map = new Map<number, Station>();
    for (const s of this.list)
      tilesOf(s, (x, y) => {
        const k = tileKey(x, y);
        if (!map.has(k)) map.set(k, s);
      });
    return { writes: this.writes, length: this.list.length, moves: stationMoves(), map };
  }
}

interface Tiles {
  writes: number;
  length: number;
  moves: number;
  map: Map<number, Station>;
}
