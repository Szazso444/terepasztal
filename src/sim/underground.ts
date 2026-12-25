import { DIR_DX, DIR_DY } from '../engine/iso';
import { STR } from '../strings';
import { MAX_LEVEL, NO_LEVEL, tileLevels, type Elevated } from '../world/elevation';
import { reshape, type Reshape } from '../world/reshape';
import { TERRAIN_NAMES, Terrain, terrainAt, type GameMap } from '../world/tiles';
import type { TrackClass } from '../world/track';
import type { PlacementCheck } from './build';
import { rules } from './rules';

/**
 * The store of what the Drill has made: the tiles dug inside a mountain, the cuttings that lead
 * down from a portal to open ground, and the portals themselves, with the plan of what a drag of
 * the Drill makes (`Underground.plan`). Nothing else writes the store: `Builder` prices a plan and
 * hands it to `apply`. Tiles are map tiles, as the track keys them.
 */

type Tile = { x: number; y: number };

/** The ground over a dug tile stays this many levels above its floor, or higher. */
export const TUNNEL_COVER = 3;

/** Rail levels from one floor to the next: a floor is a cube of 4 levels. */
export const FLOOR_LEVELS = 4;
/** The highest floor the Drill digs on; its rail is at level 12. */
export const MAX_FLOOR = 3;
/** The rail level of floor `n`. */
export function floorLevel(n: number): number {
  return n * FLOOR_LEVELS;
}

/**
 * Tiles in a ramp's run, both room tiles at its ends included: the start room on floor n, the six
 * tiles of the ramp, and the end room on the floor above or below. Rail climbs 4 levels over it,
 * a little over half a level a tile, gentler than the surface's steepest (one level a tile).
 */
export const RAMP_LENGTH = 8;
/** The ramp's own tiles: the run less its two room tiles. */
export const RAMP_TILES = RAMP_LENGTH - 2;
/**
 * How far above the start room the rail is stored on tile `i` of a run (0 is the start room,
 * RAMP_LENGTH - 1 the end room). Levels are whole numbers, so the half level a tile is stored as
 * a step every second tile: 0, 1, 1, 2, 2, 3, 3, 4. The six middle tiles are the only dug tiles
 * whose level is not a multiple of FLOOR_LEVELS, which is how a ramp is known (`Underground.rampAt`);
 * `railProfile` turns the steps into one smooth grade over the whole run. A ramp down is the same
 * run below the start room.
 */
export function rampRise(i: number): number {
  return Math.min(FLOOR_LEVELS, Math.ceil(i / 2));
}

/** The lines the Drill lays inside. The Maglev Guideway and the Hyperloop Tube stay outside. */
export const DRILL_LINES: readonly TrackClass[] = ['narrow', 'branch', 'main', 'trunk'];
/** The age the Drill opens in, as `economy.tier` counts it: the Diesel Age. */
export const DRILL_AGE = 1;
/** Every line of `item` is one the Drill lays inside. */
export function drillLine(item: { cls: TrackClass; cls2?: TrackClass }): boolean {
  return DRILL_LINES.includes(item.cls) && (!item.cls2 || DRILL_LINES.includes(item.cls2));
}

/** The side of a tile a portal looks out of. */
export type Face = 'N' | 'E' | 'S' | 'W';
/** In the order of `Dir`, so a face's place in the list is its direction. */
const FACES: readonly Face[] = ['N', 'E', 'S', 'W'];

/** A portal on tile (x, y), its opening on `face`, the rail inside at level `floor`. */
export interface Portal {
  x: number;
  y: number;
  face: Face;
  floor: number;
}

/** What a dig writes in the store, and what its undo takes out: new things only. */
export interface DigWork {
  /** the rail level the dug tiles and the new portals are at; absent is 0 */
  level?: number;
  /** a ramp's own level for each tile of `dig`, in its order; absent, every tile is at `level` */
  levels?: number[];
  /** the tiles it digs; a tile dug already is not among them */
  dig: Tile[];
  /** the tiles it cuts; a tile cut already is not among them */
  cut: Tile[];
  portals: Portal[];
  /** portals that stood already and would look into a tile this dig digs */
  shut: Portal[];
}

/**
 * What a drag of the Drill would do. `cost` is in money, before `Builder` applies the build price,
 * and `stone` is what the dug tiles bring in. Refused by the plan, it does nothing: every list but
 * `refused` is empty, and `reason` says why the first refused tile refuses. Refused by
 * `Builder.checkDig` for want of money, `ok` is false and every list stays full, with `cost` and
 * `stone` as they would be: the ghost shows what the drag would do and that it cannot be paid.
 */
export interface DigPlan extends PlacementCheck, DigWork {
  /**
   * Every tile the ground under the drag writes, as `Reshape.moved` holds them: a tile that only
   * keeps its level is among them, so a count or a price compares `to` with the level there.
   */
  raise: Reshape['moved'];
  stone: number;
  refused: Tile[];
}

/** What a tile of a line becomes: under cover, in a cutting, or left as open ground. */
type TileKind = 'dug' | 'cut' | 'open';

/**
 * What a save holds of the store: dug tiles [x, y, floor], cut tiles [x, y, floor] (a save from
 * before floors holds [x, y], read as floor 0) and the portals.
 */
export interface UndergroundJSON {
  dug: [number, number, number][];
  cuts: [number, number, number][];
  portals: Portal[];
}

/** What a save holds of `GameMap.groundLevel`: the tiles with a level set, [x, y, level]. */
export type GroundLevelJSON = [number, number, number][];

/**
 * The terrain the ground tools gave some tiles, [x, y, terrain]: stone brought down to Grass and a
 * ridge's Rock. A load reads terrain back from the chunks, which keep the ground as generated.
 */
export type GroundTerrainJSON = [number, number, number][];

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Water on a side or a corner of (x, y), or on the tile itself. */
export function touchesWater(map: GameMap, x: number, y: number) {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if (terrainAt(map, x + dx, y + dy) === Terrain.Water) return true;
  return false;
}

/** A drag cut where it jumps: each list runs from tile to tile by their sides. */
function linesOf(tiles: readonly Tile[]): Tile[][] {
  const out: Tile[][] = [];
  tiles.forEach((t, i) => {
    const b = tiles[i - 1];
    if (b && Math.abs(t.x - b.x) + Math.abs(t.y - b.y) === 1) out[out.length - 1].push(t);
    else out.push([t]);
  });
  return out;
}

/** The tile a portal looks out at. */
function frontOf(p: Portal): Tile {
  const d = FACES.indexOf(p.face);
  return { x: p.x + DIR_DX[d], y: p.y + DIR_DY[d] };
}

/** The face of `from` that looks at the tile beside it, `to`. */
export function faceTo(from: Tile, to: Tile): Face {
  return FACES.find((_, d) => from.x + DIR_DX[d] === to.x && from.y + DIR_DY[d] === to.y)!;
}

/**
 * The raise that brings `tiles` up to the cover: Raise's steps, run until they all stand there.
 * `moved` holds every tile any step wrote, at the last level it got, so the whole of it written
 * leaves the map settled, as one `reshape` does. Refused, one step refused and nothing moves.
 */
function raiseToCover(
  map: GameMap,
  levels: Uint8Array,
  tiles: readonly Tile[],
  fixed: (x: number, y: number) => boolean,
): Reshape {
  const now = Uint8Array.from(levels),
    plane = map.groundLevel
      ? Uint8Array.from(map.groundLevel)
      : new Uint8Array(map.w * map.h).fill(NO_LEVEL),
    ground = { ...map, groundLevel: plane },
    moved = new Map<number, Reshape['moved'][number]>();
  for (;;) {
    const low = tiles.filter((t) => now[t.y * map.w + t.x] < TUNNEL_COVER);
    if (!low.length) break;
    const step = reshape(ground, now, low, 1, fixed, () => 0);
    if (step.refused.length) return step;
    for (const m of step.moved) {
      const k = m.y * map.w + m.x;
      now[k] = plane[k] = m.to;
      moved.set(k, m);
    }
  }
  return { moved: [...moved].sort(([a], [b]) => a - b).map(([, m]) => m), refused: [] };
}

/** A whole number from 0 to `max`, else undefined. */
function levelOf(v: unknown, max: number): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : undefined;
}

export class Underground {
  /** the floor of each dug tile, by tile key (`y * w + x`) */
  private readonly dug = new Map<number, number>();
  /** the floor of each cut tile's bed, by tile key */
  private readonly cuts = new Map<number, number>();
  private list: Portal[] = [];
  /** the portals by tile and face, so adding one does not search the list */
  private readonly portalKeys = new Set<number>();
  /** counts every change, for a reader that keeps something made from the store */
  version = 0;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {}

  private inside(x: number, y: number): boolean {
    return (
      Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < this.w && y < this.h
    );
  }

  isDug(x: number, y: number): boolean {
    return this.inside(x, y) && this.dug.has(y * this.w + x);
  }
  isCut(x: number, y: number): boolean {
    return this.inside(x, y) && this.cuts.has(y * this.w + x);
  }
  /** The rail level inside a dug tile; undefined for a tile that is not dug. */
  floorAt(x: number, y: number): number | undefined {
    return this.inside(x, y) ? this.dug.get(y * this.w + x) : undefined;
  }
  /** The level of the rail in a cut tile; undefined for a tile that is not cut. */
  cutAt(x: number, y: number): number | undefined {
    return this.inside(x, y) ? this.cuts.get(y * this.w + x) : undefined;
  }
  /** The level of the rail on a dug or cut tile; undefined on open ground. */
  bedAt(x: number, y: number): number | undefined {
    return this.floorAt(x, y) ?? this.cutAt(x, y);
  }
  portals(): readonly Portal[] {
    return this.list;
  }
  /** True when nothing is dug, cut or ported. */
  get empty(): boolean {
    return !this.dug.size && !this.cuts.size && !this.list.length;
  }

  /** Dig (x, y) at `floor`, 0 to MAX_LEVEL. A tile is dug or cut, never both: digging takes the cut away. */
  dig(x: number, y: number, floor: number): boolean {
    const f = levelOf(floor, MAX_LEVEL);
    if (!this.inside(x, y) || f === undefined) return false;
    this.cuts.delete(y * this.w + x);
    this.dug.set(y * this.w + x, f);
    this.version++;
    return true;
  }
  /**
   * Mark (x, y) as a cut whose bed is at `floor`, 0 to MAX_LEVEL. A tile is dug or cut, never both:
   * a cut takes the dug floor away.
   */
  cut(x: number, y: number, floor = 0): boolean {
    const f = levelOf(floor, MAX_LEVEL);
    if (!this.inside(x, y) || f === undefined) return false;
    this.dug.delete(y * this.w + x);
    this.cuts.set(y * this.w + x, f);
    this.version++;
    return true;
  }
  /** Make (x, y) neither dug nor cut, and leave the portals be. False when it was neither. */
  private clear(x: number, y: number): boolean {
    if (!this.inside(x, y)) return false;
    const k = y * this.w + x;
    if (!this.dug.delete(k) && !this.cuts.delete(k)) return false;
    this.version++;
    return true;
  }
  /**
   * Back-fill (x, y): it is neither dug nor cut after, and the portals on it and the portal that
   * looks out at it go with it. The answer holds those portals, as a tile open on two sides has
   * two; null when the tile was neither.
   */
  fill(x: number, y: number): { portals: Portal[] } | null {
    const portals = this.portalsOf(x, y);
    if (!this.clear(x, y)) return null;
    this.keepPortals((p) => !portals.includes(p));
    return { portals };
  }
  /** The portals a back-fill of (x, y) takes: those on the tile and those looking out at it. */
  portalsOf(x: number, y: number): Portal[] {
    return this.list.filter((p) => {
      const front = frontOf(p);
      return (p.x === x && p.y === y) || (front.x === x && front.y === y);
    });
  }
  /** The tiles the portals look out at: each has to go on carrying a line out. */
  fronts(): Tile[] {
    return this.list.map(frontOf);
  }
  /** A portal looks out at (x, y): the ground there has to stay as it is. */
  fronted(x: number, y: number): boolean {
    return this.list.some((p) => {
      const front = frontOf(p);
      return front.x === x && front.y === y;
    });
  }
  private portalKey(x: number, y: number, face: Face): number {
    return (y * this.w + x) * FACES.length + FACES.indexOf(face);
  }
  /** A portal stands on (x, y) with its opening on `face`. */
  hasPortal(x: number, y: number, face: Face): boolean {
    return this.inside(x, y) && this.portalKeys.has(this.portalKey(x, y, face));
  }
  /** Add a portal; false for one off the map, with a bad face or floor, or already there. */
  addPortal(p: Portal): boolean {
    const floor = levelOf(p.floor, MAX_LEVEL);
    if (!this.inside(p.x, p.y) || !FACES.includes(p.face) || floor === undefined) return false;
    const key = this.portalKey(p.x, p.y, p.face);
    if (this.portalKeys.has(key)) return false;
    this.portalKeys.add(key);
    this.list.push({ x: p.x, y: p.y, face: p.face, floor });
    this.version++;
    return true;
  }
  /** Take away the portal on one face; false when it was not there. */
  private removePortal(p: Portal): boolean {
    return this.keepPortals((q) => q.x !== p.x || q.y !== p.y || q.face !== p.face);
  }
  private keepPortals(keep: (p: Portal) => boolean): boolean {
    const kept = this.list.filter(keep);
    if (kept.length === this.list.length) return false;
    this.list = kept;
    this.portalKeys.clear();
    for (const q of kept) this.portalKeys.add(this.portalKey(q.x, q.y, q.face));
    this.version++;
    return true;
  }

  /**
   * Whether a line on the floor at `level` comes out at `t`: the ground stands at the bed or lower
   * and nothing is dug there, or it is a cut at that bed: a cut made for another floor is no way out.
   */
  private leadsOut(t: Tile, levels: Uint8Array, level: number): boolean {
    if (!this.inside(t.x, t.y)) return false;
    return (
      this.cutAt(t.x, t.y) === level ||
      (levels[t.y * this.w + t.x] <= level && !this.isDug(t.x, t.y))
    );
  }

  /**
   * `line` with the tile past each end, along the drag, where that tile has a say: it is dug, or
   * it leads out, being level 0 or a cut. These are read and never written. A drag from the foot of
   * a slope, or into the mountain from a tile beside rail, leads out this way. One tile has no
   * direction: it takes one from its four sides when exactly one of them leads out.
   */
  private withEnds(line: readonly Tile[], levels: Uint8Array, level = 0): Tile[] {
    const leadsOut = (t: Tile) => this.leadsOut(t, levels, level);
    const counts = (t: Tile) =>
      (this.isDug(t.x, t.y) && this.floorAt(t.x, t.y) === level) || leadsOut(t);
    const past = (t: Tile, from: Tile) => ({ x: 2 * t.x - from.x, y: 2 * t.y - from.y });
    const [a] = line,
      z = line[line.length - 1];
    let before: Tile | undefined, after: Tile | undefined;
    if (line.length > 1) {
      before = past(a, line[1]);
      after = past(z, line[line.length - 2]);
    } else {
      const open = FACES.map((_, d) => ({ x: a.x + DIR_DX[d], y: a.y + DIR_DY[d] })).filter(
        leadsOut,
      );
      if (open.length !== 1) return [a];
      [before] = open;
      after = past(a, before);
    }
    return [...[before].filter(counts), ...line, ...[after].filter(counts)];
  }

  /**
   * What each tile of `line` becomes. A tile dug already or at rail + 3 or higher is dug. Past the
   * last of these at each end, or along the whole of a line with none, the tiles lead out to open
   * ground when that end comes to level 0 or to a cut: they are cuts, and level 0 stays open
   * ground. An end that does not, and every tile between two dug tiles, level 0 too, is raised and
   * dug: one drag is one tunnel. A cut that stands stays a cut.
   */
  private kindsOf(line: readonly Tile[], levels: Uint8Array, bed = 0): TileKind[] {
    const level = (t: Tile) => levels[t.y * this.w + t.x];
    const covered = (t: Tile) =>
      this.isDug(t.x, t.y) || (!this.isCut(t.x, t.y) && level(t) >= bed + TUNNEL_COVER);
    const first = line.findIndex(covered);
    const last = line.length - 1 - [...line].reverse().findIndex(covered);
    // above floor 0 a drag with nothing to cover it is no tunnel: its tiles are dug, and refuse
    if (first < 0 && bed) return line.map((): TileKind => 'dug');
    const ends = first < 0 ? [line] : [line.slice(0, first), line.slice(last + 1)];
    const leadsOut = new Set(
      ends.filter((end) => end.some((t) => this.leadsOut(t, levels, bed))).flat(),
    );
    return line.map((t) => {
      if (covered(t)) return 'dug';
      if (this.isCut(t.x, t.y)) return 'cut';
      if (!leadsOut.has(t)) return 'dug';
      return level(t) > bed ? 'cut' : 'open';
    });
  }

  /**
   * What the Drill would do with the drag `tiles`, in the order they were dragged, on ground that
   * stands at `levels` (tileLevels(map)). The whole drag refuses if any tile it would dig or cut
   * touches water or has something on the surface (`surfaceFree`), or if a tile the ground would
   * lift may not move. Water and the surface are not asked of a tile the plan leaves as it is: a
   * tile dug or cut already, or open ground, so a drag from rail on open ground starts from that
   * rail. A tile a portal looks out at does not move, unless this dig digs it, and nor does a tile
   * beside a piece that needs level ground (`holdsLevel`, as Raise asks it). A tile on the last
   * row of the map refuses too: a ring the map grows by lies beside it, and may bring water there.
   *
   * A portal stands on the dug tile where a line comes out: beside a cut or open ground, along the
   * drag and the one tile past each of its ends (`withEnds`). The tile a new portal looks at must
   * be able to carry a line out, so anything there but rail (`railOnly`) refuses the drag. A portal
   * costs `portalCost` on top of its tile. A cut costs a tile and brings no stone, and a raise is
   * priced by the levels that really change, at Raise's price.
   */
  plan(
    map: GameMap,
    levels: Uint8Array,
    tiles: readonly Tile[],
    surfaceFree: (x: number, y: number) => boolean,
    railOnly: (x: number, y: number) => boolean,
    holdsLevel: (x: number, y: number) => boolean = () => false,
    floor = 0,
  ): DigPlan {
    const level =
      Number.isInteger(floor) && floor >= 0 && floor <= MAX_FLOOR ? floorLevel(floor) : 0;
    const nothing = { level, dig: [], cut: [], raise: [], portals: [], shut: [], stone: 0 };
    const refused: Tile[] = [],
      seen = new Set<number>(),
      drag: Tile[] = [];
    let reason = '';
    const refuse = (t: Tile, why: string) => {
      refused.push({ x: t.x, y: t.y });
      reason ||= why;
    };
    for (const t of tiles) {
      if (!this.inside(t.x, t.y)) {
        refuse(t, STR.build.offMap);
        continue;
      }
      const k = t.y * this.w + t.x;
      if (seen.has(k)) continue;
      seen.add(k);
      drag.push(t);
    }
    if (refused.length) return { ok: false, cost: {}, reason, ...nothing, refused };

    // one floor to a tile: a tile dug or cut at another level is not dug over
    for (const t of drag)
      if (
        (this.isDug(t.x, t.y) && this.floorAt(t.x, t.y) !== level) ||
        (this.isCut(t.x, t.y) && this.cutAt(t.x, t.y) !== level)
      )
        refuse(t, STR.build.digOtherFloor);
    if (refused.length) return { ok: false, cost: {}, reason, ...nothing, refused };
    const dig: Tile[] = [],
      cut: Tile[] = [],
      low: Tile[] = [],
      portals: Portal[] = [];
    const portal = (at: Tile, out: Tile) => {
      const face = faceTo(at, out);
      if (this.portalKeys.has(this.portalKey(at.x, at.y, face))) return;
      portals.push({ x: at.x, y: at.y, face, floor: this.floorAt(at.x, at.y) ?? level });
    };
    for (const line of linesOf(drag)) {
      const walk = this.withEnds(line, levels, level),
        kinds = this.kindsOf(walk, levels, level);
      walk.forEach((t, i) => {
        const written =
          line.includes(t) && !this.isDug(t.x, t.y) && !this.isCut(t.x, t.y) && kinds[i] !== 'open';
        // above floor 0 the ground is not raised: a tile to dig has to have it already
        if (
          written &&
          level &&
          kinds[i] === 'dug' &&
          levels[t.y * this.w + t.x] < level + TUNNEL_COVER
        )
          refuse(t, STR.build.digGroundTooLow(level + TUNNEL_COVER));
        else if (written && this.onEdge(t)) refuse(t, STR.build.digAtEdge);
        else if (written && touchesWater(map, t.x, t.y)) refuse(t, STR.build.digBesideWater);
        else if (written && !surfaceFree(t.x, t.y)) refuse(t, STR.build.occupied);
        else if (written && kinds[i] === 'cut') cut.push(t);
        else if (written) dig.push(t);
        if (written && !level && kinds[i] === 'dug' && levels[t.y * this.w + t.x] < TUNNEL_COVER)
          low.push(t);
        if (i === walk.length - 1 || (kinds[i] === 'dug') === (kinds[i + 1] === 'dug')) return;
        if (kinds[i] === 'dug') portal(t, walk[i + 1]);
        else portal(walk[i + 1], t);
      });
    }
    for (const front of portals.map(frontOf))
      if (!railOnly(front.x, front.y)) refuse(front, STR.build.occupied);
    if (refused.length) return { ok: false, cost: {}, reason, ...nothing, refused };

    const shut = this.list.filter((p) => {
      const front = frontOf(p);
      return dig.some((t) => t.x === front.x && t.y === front.y);
    });
    // the ground comes up round a tile as a Raise brings it, and leaves lying open a cut and the
    // ground a portal looks out at
    const open = [...this.list.filter((p) => !shut.includes(p)), ...portals].map(frontOf);
    const held = new Set(
      [...cut, ...open].filter((t) => this.inside(t.x, t.y)).map((t) => t.y * this.w + t.x),
    );
    const taken = (x: number, y: number) =>
      this.isCut(x, y) || held.has(y * this.w + x) || !surfaceFree(x, y);
    const stays = (x: number, y: number) => taken(x, y) || holdsLevel(x, y);
    const { moved, refused: stopped } = raiseToCover(map, levels, low, stays);
    if (stopped.length) {
      const [{ x, y }] = stopped;
      const why =
        map.terrain[y * this.w + x] === Terrain.Water
          ? STR.build.groundMovesWater
          : taken(x, y)
            ? STR.build.occupied
            : holdsLevel(x, y)
              ? STR.build.groundBesideLevel
              : STR.build.groundLimit;
      return { ok: false, cost: {}, reason: why, ...nothing, refused: stopped };
    }
    let steps = 0;
    for (const m of moved) steps += m.to - levels[m.y * this.w + m.x];
    const money =
      rules.drillCost * (dig.length + cut.length) +
      rules.portalCost * portals.length +
      rules.groundCost * steps;
    return {
      ok: true,
      cost: { money },
      level,
      dig,
      cut,
      raise: moved,
      portals,
      shut,
      stone: rules.drillStone * dig.length,
      refused: [],
    };
  }

  /**
   * What the Drill would do with a ramp along `run`: RAMP_LENGTH tiles in a straight line, the first
   * a room tile (dug at a multiple of FLOOR_LEVELS), `rise` +1 to climb a floor, -1 to go down one.
   * Its six middle tiles are dug at `rampRise` above or below the start room; the last is the room
   * of the next floor, dug at its level if it is not already. Whole or nothing: a refusal leaves
   * every list empty. A tile already dug at the level the ramp gives it is not dug again, one dug
   * at another level or cut refuses, and so does a tile that touches water, lies on the map's edge,
   * has something on the surface, or is looked at by a portal. The ground over a tile has to stand
   * at its bed + TUNNEL_COVER; it is raised for a tile at bed 0 only, as the Drill does at floor 0,
   * and refuses everywhere else. Priced as the Drill prices a dug tile.
   */
  planRamp(
    map: GameMap,
    levels: Uint8Array,
    run: readonly Tile[],
    rise: number,
    surfaceFree: (x: number, y: number) => boolean,
    holdsLevel: (x: number, y: number) => boolean = () => false,
  ): DigPlan {
    const nothing = { dig: [], cut: [], raise: [], portals: [], shut: [], stone: 0 };
    const refused: Tile[] = [];
    let reason = '';
    const no = (t: Tile, why: string): DigPlan => {
      refused.push({ x: t.x, y: t.y });
      reason ||= why;
      return { ok: false, cost: {}, reason, ...nothing, refused };
    };
    const [a] = run;
    if (!a || run.length !== RAMP_LENGTH) return no(a ?? { x: 0, y: 0 }, STR.build.rampStraight);
    const off = run.find((t) => !this.inside(t.x, t.y));
    if (off) return no(off, STR.build.offMap);
    const dx = run[1].x - a.x,
      dy = run[1].y - a.y;
    if (Math.abs(dx) + Math.abs(dy) !== 1) return no(a, STR.build.rampStraight);
    const bent = run.find((t, i) => t.x !== a.x + dx * i || t.y !== a.y + dy * i);
    if (bent) return no(bent, STR.build.rampStraight);
    const start = this.floorAt(a.x, a.y);
    if (start === undefined || start % FLOOR_LEVELS) return no(a, STR.build.rampStart);
    const end = start + rise * FLOOR_LEVELS;
    if ((rise !== 1 && rise !== -1) || end < 0 || end > floorLevel(MAX_FLOOR))
      return no(a, STR.build.rampRange);

    const bed = (i: number) => start + rise * rampRise(i);
    const at = (t: Tile) => t.y * this.w + t.x;
    // a tile belongs to one ramp at most: the six middle tiles are fresh ground, and only the end
    // room may stand already, at the floor's level; a cut is never dug over
    for (const [i, t] of run.entries()) {
      if (!i) continue;
      const own = i < RAMP_LENGTH - 1;
      if (
        this.isCut(t.x, t.y) ||
        (this.isDug(t.x, t.y) && (own || this.floorAt(t.x, t.y) !== bed(i)))
      )
        return no(t, STR.build.digOtherFloor);
    }
    const dig: Tile[] = [],
      level: number[] = [],
      low: Tile[] = [];
    for (const [i, t] of run.entries()) {
      if (!i || this.isDug(t.x, t.y)) continue;
      if (this.onEdge(t)) return no(t, STR.build.digAtEdge);
      if (touchesWater(map, t.x, t.y)) return no(t, STR.build.digBesideWater);
      if (!surfaceFree(t.x, t.y) || this.fronted(t.x, t.y)) return no(t, STR.build.occupied);
      dig.push(t);
      level.push(bed(i));
    }
    // the ground over each: raised at bed 0 as the Drill raises it, and refused wherever above
    for (const [j, t] of dig.entries()) {
      if (levels[at(t)] >= level[j] + TUNNEL_COVER) continue;
      if (level[j]) return no(t, STR.build.digGroundTooLow(level[j] + TUNNEL_COVER));
      low.push(t);
    }
    const held = new Set(this.list.map(frontOf).map(at));
    const taken = (x: number, y: number) =>
      this.isCut(x, y) || held.has(y * this.w + x) || !surfaceFree(x, y);
    const stays = (x: number, y: number) => taken(x, y) || holdsLevel(x, y);
    const { moved, refused: stopped } = raiseToCover(map, levels, low, stays);
    if (stopped.length) {
      const [{ x, y }] = stopped;
      const why =
        map.terrain[y * this.w + x] === Terrain.Water
          ? STR.build.groundMovesWater
          : taken(x, y)
            ? STR.build.occupied
            : holdsLevel(x, y)
              ? STR.build.groundBesideLevel
              : STR.build.groundLimit;
      return no({ x, y }, why);
    }
    let steps = 0;
    for (const m of moved) steps += m.to - levels[m.y * this.w + m.x];
    const money = rules.drillCost * dig.length + rules.groundCost * steps;
    return {
      ok: true,
      cost: { money },
      level: start,
      levels: level,
      dig,
      cut: [],
      raise: moved,
      portals: [],
      shut: [],
      stone: rules.drillStone * dig.length,
      refused: [],
    };
  }

  /**
   * The ramp that tile (x, y) belongs to, or undefined: its six own tiles, in order from the
   * start room, and the two room tiles. A ramp is a run of RAMP_LENGTH tiles, dug at a room's level
   * at both ends and at `rampRise` steps between; nothing is stored for it, so it is read from the
   * levels. Only the middle tiles belong to it: a room tile is also another room's.
   */
  rampAt(x: number, y: number): { from: Tile; to: Tile; tiles: Tile[] } | undefined {
    const here = this.floorAt(x, y);
    if (here === undefined || here % FLOOR_LEVELS === 0) return undefined;
    for (let d = 0; d < FACES.length; d++)
      for (let j = 1; j < RAMP_LENGTH - 1; j++) {
        const run = Array.from({ length: RAMP_LENGTH }, (_, i) => ({
          x: x + DIR_DX[d] * (i - j),
          y: y + DIR_DY[d] * (i - j),
        }));
        const start = this.floorAt(run[0].x, run[0].y);
        if (start === undefined || start % FLOOR_LEVELS) continue;
        for (const rise of [1, -1])
          if (run.every((t, i) => this.floorAt(t.x, t.y) === start + rise * rampRise(i)))
            return { from: run[0], to: run[RAMP_LENGTH - 1], tiles: run.slice(1, -1) };
      }
    return undefined;
  }

  /** The ramps that end on room tile (x, y): a back-fill of the room would leave them a stub. */
  rampsEndingAt(x: number, y: number): { from: Tile; to: Tile; tiles: Tile[] }[] {
    const here = this.floorAt(x, y);
    if (here === undefined || here % FLOOR_LEVELS) return [];
    const ends: { from: Tile; to: Tile; tiles: Tile[] }[] = [];
    for (let d = 0; d < FACES.length; d++) {
      const ramp = this.rampAt(x + DIR_DX[d], y + DIR_DY[d]);
      if (ramp && [ramp.from, ramp.to].some((t) => t.x === x && t.y === y)) ends.push(ramp);
    }
    return ends;
  }

  private onEdge(t: Tile) {
    return !t.x || !t.y || t.x === this.w - 1 || t.y === this.h - 1;
  }

  /** Write what a dig makes; the ground under it is `Builder.setGround`'s. */
  apply(work: DigWork) {
    for (const p of work.shut) this.removePortal(p);
    work.dig.forEach((t, i) => this.dig(t.x, t.y, work.levels?.[i] ?? work.level ?? 0));
    for (const t of work.cut) this.cut(t.x, t.y, work.level ?? 0);
    for (const p of work.portals) this.addPortal(p);
  }
  /** Take a dig back out, as an undo does: what stood before it stays. */
  unapply(work: DigWork) {
    for (const p of work.portals) this.removePortal(p);
    for (const t of [...work.dig, ...work.cut]) this.clear(t.x, t.y);
    for (const p of work.shut) this.addPortal(p);
  }

  /** In tile order, so the same store always writes the same text. */
  toJSON(): UndergroundJSON {
    const byKey = (a: number[], b: number[]) => a[1] - b[1] || a[0] - b[0];
    const keyed = (k: number): [number, number] => [k % this.w, Math.floor(k / this.w)];
    return {
      dug: [...this.dug]
        .map(([k, floor]): [number, number, number] => [...keyed(k), floor])
        .sort(byKey),
      cuts: [...this.cuts]
        .map(([k, floor]): [number, number, number] => [...keyed(k), floor])
        .sort(byKey),
      portals: [...this.list]
        .map((p) => ({ x: p.x, y: p.y, face: p.face, floor: p.floor }))
        .sort((a, b) => a.y - b.y || a.x - b.x || FACES.indexOf(a.face) - FACES.indexOf(b.face)),
    };
  }

  /**
   * The store a save holds, on a map of w by h tiles. Anything that is not the shape `toJSON`
   * writes loads as an empty store, and so does each entry that is off the map or is not whole
   * numbers (a dug tile with no floor among them), and so does a portal that is not on a dug
   * tile at that tile's floor; a tile listed as both dug and cut stays dug.
   */
  static fromJSON(j: unknown, w: number, h: number): Underground {
    const u = new Underground(w, h);
    if (!isRecord(j)) return u;
    if (Array.isArray(j.dug))
      for (const e of j.dug as unknown[]) {
        if (!Array.isArray(e)) continue;
        const [x, y, floor] = e as unknown[];
        if (typeof x === 'number' && typeof y === 'number') u.dig(x, y, floor as number);
      }
    if (Array.isArray(j.cuts))
      for (const e of j.cuts as unknown[]) {
        if (!Array.isArray(e)) continue;
        const [x, y, floor = 0] = e as unknown[];
        if (typeof x === 'number' && typeof y === 'number' && !u.isDug(x, y))
          u.cut(x, y, floor as number);
      }
    if (Array.isArray(j.portals))
      for (const p of j.portals as unknown[]) {
        if (isRecord(p) && u.floorAt(p.x as number, p.y as number) === p.floor)
          u.addPortal(p as unknown as Portal);
      }
    u.version = 0;
    return u;
  }
}

/**
 * The plane of a loaded map (`map.groundLevel`) as the map settles it, for the load to call once
 * the map and the plane are both in place. A plane has to hold settled levels (`levelAt` trusts
 * them and looks at four sides only), and a save may hold any level from 0 to MAX_LEVEL: a level
 * on a water tile is cleared, and every other is lowered to what `tileLevels` gives the tile. A
 * tile the plane holds down gets its level written: on a grown map the tiles held at the level they
 * had (`src/sim/holdGround.ts`) stand beside ground the new ring frees to rise, and that ground has
 * to stop within a step of them. A settled plane comes back as it was. Undefined when the map has
 * no plane or none of it is left.
 */
export function settleGroundLevel(map: Elevated): Uint8Array | undefined {
  const plane = map.groundLevel;
  if (!plane) return undefined;
  const cleared = Uint8Array.from(plane, (v, i) =>
    map.terrain[i] === Terrain.Water ? NO_LEVEL : v,
  );
  // the levels the map settles to with the water tiles cleared; clamping the plane to them moves no
  // other tile, as they stand under every target already
  const levels = tileLevels({ ...map, groundLevel: cleared });
  let any = false;
  for (let i = 0; i < cleared.length; i++)
    if (cleared[i] !== NO_LEVEL) {
      cleared[i] = Math.min(cleared[i], levels[i]);
      any = true;
    }
  if (!any) return undefined;
  const free = tileLevels({ ...map, groundLevel: undefined });
  for (let i = 0; i < cleared.length; i++)
    if (cleared[i] === NO_LEVEL && levels[i] < free[i] && map.terrain[i] !== Terrain.Water)
      cleared[i] = levels[i];
  return cleared;
}

/**
 * The tiles of a ground level plane (`GameMap.groundLevel`, w tiles wide) that have a level set,
 * in tile order; none for a map without the plane.
 */
export function groundLevelToJSON(plane: Uint8Array | undefined, w: number): GroundLevelJSON {
  const out: GroundLevelJSON = [];
  if (!plane) return out;
  for (let i = 0; i < plane.length; i++)
    if (plane[i] !== NO_LEVEL) out.push([i % w, Math.floor(i / w), plane[i]]);
  return out;
}

/**
 * The plane a save holds, w by h, every other tile at NO_LEVEL; undefined when no entry is
 * usable, as a map without the plane has none. An entry off the map or with a level above
 * MAX_LEVEL, or with anything but whole numbers, is skipped.
 */
export function groundLevelFromJSON(j: unknown, w: number, h: number): Uint8Array | undefined {
  if (!Array.isArray(j)) return undefined;
  let plane: Uint8Array | undefined;
  for (const e of j as unknown[]) {
    if (!Array.isArray(e)) continue;
    const [x, y, level] = e as unknown[];
    const lv = levelOf(level, MAX_LEVEL);
    if (lv === undefined || levelOf(x, w - 1) === undefined || levelOf(y, h - 1) === undefined)
      continue;
    plane ??= new Uint8Array(w * h).fill(NO_LEVEL);
    plane[(y as number) * w + (x as number)] = lv;
  }
  return plane;
}

/** The tiles the ground tools gave another terrain, by key (`y * w + x`), in tile order. */
export function groundTerrainToJSON(
  edits: ReadonlyMap<number, Terrain>,
  w: number,
): GroundTerrainJSON {
  return [...edits]
    .sort(([a], [b]) => a - b)
    .map(([k, terrain]) => [k % w, Math.floor(k / w), terrain]);
}

/**
 * The terrain a save holds, by key, on a map of w by h tiles. An entry off the map, or with
 * anything but a land terrain, is skipped: no tool makes water, or takes a tile out of it.
 */
export function groundTerrainFromJSON(j: unknown, w: number, h: number): Map<number, Terrain> {
  const out = new Map<number, Terrain>();
  if (!Array.isArray(j)) return out;
  for (const e of j as unknown[]) {
    if (!Array.isArray(e)) continue;
    const [x, y, terrain] = e as unknown[];
    const t = levelOf(terrain, TERRAIN_NAMES.length - 1);
    if (t === undefined || t === (Terrain.Water as number)) continue;
    if (levelOf(x, w - 1) === undefined || levelOf(y, h - 1) === undefined) continue;
    out.set((y as number) * w + (x as number), t as Terrain);
  }
  return out;
}

/**
 * Bring the ground a save holds onto `map`, for a load to call before anything reads the levels:
 * the terrain the ground tools changed, then the plane, settled (`settleGroundLevel`). The answer
 * is the terrain it wrote, which the Builder goes on keeping. A tile the chunks came back with as
 * water keeps its water.
 */
export function restoreGround(
  map: GameMap,
  save: { groundLevel?: unknown; groundTerrain?: unknown },
): Map<number, Terrain> {
  const edits = groundTerrainFromJSON(save.groundTerrain, map.w, map.h);
  for (const [k, terrain] of edits) {
    if (map.terrain[k] === Terrain.Water) edits.delete(k);
    else map.terrain[k] = terrain;
  }
  map.groundLevel = groundLevelFromJSON(save.groundLevel, map.w, map.h);
  map.groundLevel = settleGroundLevel(map);
  return edits;
}

/**
 * The tiles of a saved ground level plane or terrain list, `d` tiles further along both axes (map
 * growth).
 */
export function shiftGroundLevel(j: GroundLevelJSON, d: number): GroundLevelJSON {
  if (!Array.isArray(j)) return j;
  return j.map((e) =>
    Array.isArray(e) ? [e[0] + d, e[1] + d, ...e.slice(2)] : e,
  ) as GroundLevelJSON;
}

/**
 * A saved store with every tile `d` tiles further along both axes (map growth). Entries and parts
 * that are not the shape `toJSON` writes are left as they are: the load skips them.
 */
export function shiftUnderground(j: UndergroundJSON, d: number): UndergroundJSON {
  if (!isRecord(j)) return j;
  const tiles = (list: unknown) =>
    Array.isArray(list)
      ? list.map((e: unknown) => (Array.isArray(e) ? [e[0] + d, e[1] + d, ...e.slice(2)] : e))
      : list;
  return {
    ...j,
    dug: tiles(j.dug),
    cuts: tiles(j.cuts),
    portals: Array.isArray(j.portals)
      ? j.portals.map((p: unknown) =>
          isRecord(p) ? { ...p, x: (p.x as number) + d, y: (p.y as number) + d } : p,
        )
      : j.portals,
  } as UndergroundJSON;
}
