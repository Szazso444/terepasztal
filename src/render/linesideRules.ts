/**
 * What stands along the player's lines: telegraph poles with their wires, distance stones, a
 * platelayers' hut with sleepers and rails beside it, a buffer stop where a line ends, a keeper's box
 * at a level crossing and a water crane by a depot or a station. Pure rules, as `dressingRules.ts`:
 * the same track always gives the same things, nothing is saved, and a thing gives way to whatever
 * the player builds on its tile.
 *
 * Whatever is tall stands on the far side of its line (north of one along x, west of one along y).
 * A wagon is sorted by its middle, so a mast on the near side would be drawn over a long one that is
 * in fact in front of it.
 */
import { Dir, DIR_DX, DIR_DY, depthKey } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import type { GameMap } from '../world/tiles';
import type { TrackClass } from '../world/track';
import { SHADOW_WIDTH, alongAxis, dressingKey } from './dressingKit';
import { staticBlock, type DressingSite, type Piece, type Tile } from './dressingRules';

/** A tile of plain straight track and the axis it runs along. */
export interface RailTile extends Tile {
  axis: 'x' | 'y';
  cls: TrackClass;
}
export interface LinesideEnv {
  map: GameMap;
  /** the straight track on the map */
  rails: Iterable<RailTile>;
  /** any track at all on the tile */
  track(x: number, y: number): boolean;
  road?(x: number, y: number): boolean;
  /** a contact wire hangs over the tile: its masts stand there, and no telegraph pole */
  wired?(x: number, y: number): boolean;
}

/** Tiles between two telegraph poles, and the shortest stretch of line that gets them. */
export const POLE_STEP = 4;
const POLE_RUN = 7;
/** The longest span a wire hangs over, in tiles. */
const WIRE_MAX = 6;
/** How far from the middle of the line each thing stands (tiles). */
const POLE_OFF = 0.82,
  STONE_OFF = 0.62,
  /** beyond where the masts of a wired line stand */
  STONE_CLEAR = 1.15,
  HUT_OFF = 1.05,
  CRANE_OFF = 0.62,
  BOX_OFF = 0.8,
  STOP_OFF = 0.74;
/** A hut to this many tiles of line, a stone to this many, and where along them they stand. */
const HUT_EVERY = 28,
  HUT_AT = 9,
  STONE_EVERY = 10,
  STONE_AT = 3;
/** Two keepers' boxes stand at least this far apart, and a crane at most this far from its place. */
const BOX_APART = 6,
  CRANE_REACH = 5;
/** The lines with a telegraph beside them; a beam or a tube has none. */
const WIRED: ReadonlySet<TrackClass> = new Set<TrackClass>(['narrow', 'branch', 'main', 'trunk']);
/** The lines a buffer stop is made for, by its gauge. */
const STOPPED: ReadonlySet<TrackClass> = new Set<TrackClass>(['branch', 'main', 'trunk']);
const CROSSED: ReadonlySet<TrackClass> = new Set<TrackClass>(['narrow', 'branch', 'main']);

/**
 * A thing on the far side is drawn as if it stood this much further back (tiles down the screen):
 * it is behind any wagon on the line beside it, even one whose middle is that far up the line.
 */
const FAR_BACK = 1.8;

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** A stretch of straight track of one line, from its lower end. */
interface Run {
  axis: 'x' | 'y';
  cls: TrackClass;
  x: number;
  y: number;
  n: number;
}

/** The axis of the straight track that shows this frame, sound or worn, and its line; or null. */
export function straightOf(frame: string): Pick<RailTile, 'axis' | 'cls'> | null {
  const m = /^track\/straight_([a-z]+)_(\d)/.exec(frame);
  return m && { cls: m[1] as TrackClass, axis: Number(m[2]) % 2 === 0 ? 'y' : 'x' };
}

function runsOf(rails: Iterable<RailTile>): Run[] {
  const at = new Map<string, RailTile>();
  for (const r of rails) at.set(`${r.x},${r.y}`, r);
  const like = (r: RailTile, x: number, y: number) => {
    const q = at.get(`${x},${y}`);
    return !!q && q.axis === r.axis && q.cls === r.cls;
  };
  const out: Run[] = [];
  for (const r of at.values()) {
    const dx = r.axis === 'x' ? 1 : 0,
      dy = 1 - dx;
    if (like(r, r.x - dx, r.y - dy)) continue;
    let n = 1;
    while (like(r, r.x + dx * n, r.y + dy * n)) n++;
    out.push({ axis: r.axis, cls: r.cls, x: r.x, y: r.y, n });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x || (a.axis < b.axis ? -1 : 1));
}

/**
 * Everything along the lines. `also` are the pieces that stand round the places already; no two
 * things share a tile.
 */
export function planLineside(
  env: LinesideEnv,
  sites: readonly DressingSite[],
  also: Iterable<Piece>,
): Piece[] {
  const { map } = env,
    runs = runsOf(env.rails),
    out: Piece[] = [],
    taken = new Set<string>();
  /** the tiles something stands up on, and not only lies */
  const standing = new Set<string>();
  for (const p of also)
    for (const t of p.tiles) {
      taken.add(`${t.x},${t.y}`);
      if (p.layer === 'object') standing.add(`${t.x},${t.y}`);
    }
  for (const s of sites) {
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) {
        taken.add(`${x},${y}`);
        standing.add(`${x},${y}`);
      }
    for (const door of [s.street, s.platform])
      if (door) taken.add(`${door.reach.x},${door.reach.y}`);
  }
  const key = (t: Tile) => `${t.x},${t.y}`,
    free = (t: Tile, level: number) =>
      !taken.has(key(t)) &&
      !env.track(t.x, t.y) &&
      !env.road?.(t.x, t.y) &&
      staticBlock(map, t.x, t.y, { ground: 'any', scatter: false, level }) === null,
    /** Something stands right behind the tile: what is drawn `FAR_BACK` would show behind it. */
    backed = (t: Tile) =>
      [
        [1, 0],
        [0, 1],
        [1, 1],
      ].some(([dx, dy]) => standing.has(`${t.x - dx},${t.y - dy}`));
  /** Stands `name` at (tx, ty) if tile `t` is free; the pole that a wire hangs from is given back. */
  const stand = (
    name: string,
    t: Tile,
    tx: number,
    ty: number,
    level: number,
    kind: string,
    back = 0,
  ) => {
    if (!free(t, level) || (back > 0 && backed(t))) return null;
    taken.add(key(t));
    const p: Piece = {
      id: `line|${t.x + map.originX},${t.y + map.originY}|${kind}`,
      frame: dressingKey(name),
      layer: 'object',
      tx,
      ty,
      tiles: [t],
      level,
      depth: depthKey(tx - back / 2, ty - back / 2, 9),
      shadow: SHADOW_WIDTH[name],
      site: 'lineside',
      paved: true,
    };
    out.push(p);
    return p;
  };
  /** Tile `i` of a run, moved `off` tiles away from the viewer across the line (nearer if < 0). */
  const beside = (r: Run, i: number, off: number) =>
    r.axis === 'x' ? { x: r.x + i, y: r.y - off } : { x: r.x - off, y: r.y + i };
  const levelOf = (r: Run, i: number) => {
    const t = beside(r, i, 0);
    return levelAt(map, t.x, t.y);
  };
  /** Where a run's tile `i` lies on the map as it grows, for what stands at regular places. */
  const along = (r: Run, i: number) => (r.axis === 'x' ? r.x + map.originX : r.y + map.originY) + i;
  /** Puts `name` beside tile `i` of a run, `off` from the middle of the line. */
  const put = (r: Run, i: number, off: number, name: string, kind: string) => {
    const t = beside(r, i, Math.sign(off) * Math.max(1, Math.round(Math.abs(off)))),
      p = beside(r, i, off);
    return stand(name, t, p.x, p.y, levelOf(r, i), kind, off > 0 ? FAR_BACK : 0);
  };
  const cross = (axis: 'x' | 'y') => (axis === 'x' ? 'y' : 'x');

  // a buffer stop at a far end, where the viewer sees its face; a heap of ballast at a near one
  for (const r of runs) {
    if (r.n < 3 || !STOPPED.has(r.cls)) continue;
    for (const [i, step] of [
      [0, -1],
      [r.n - 1, 1],
    ]) {
      const dx = r.axis === 'x' ? step : 0,
        dy = r.axis === 'y' ? step : 0,
        end = beside(r, i, 0);
      stand(
        step < 0 ? alongAxis('buffer_stop', r.axis) : 'ballast_heap',
        { x: end.x + dx, y: end.y + dy },
        end.x + dx * STOP_OFF,
        end.y + dy * STOP_OFF,
        levelOf(r, i),
        'stop',
      );
    }
  }
  // the keeper's box, in a far corner of a level crossing
  const boxes: Tile[] = [];
  for (const r of runs) {
    if (!CROSSED.has(r.cls)) continue;
    for (let i = 0; i < r.n; i++) {
      const c = beside(r, i, 0);
      if (!env.road?.(c.x, c.y)) continue;
      if (boxes.some((b) => Math.max(Math.abs(b.x - c.x), Math.abs(b.y - c.y)) < BOX_APART))
        continue;
      for (const s of [-1, 1]) {
        const t = beside(r, i + s, 1),
          p = beside(r, i + s * BOX_OFF, BOX_OFF);
        if (
          !stand(
            alongAxis('keepers_box', cross(r.axis)),
            t,
            p.x,
            p.y,
            levelOf(r, i),
            'box',
            FAR_BACK,
          )
        )
          continue;
        boxes.push(c);
        break;
      }
    }
  }
  /** Is tile `i` of a run, or its pole's tile or one beside that, under a contact wire? */
  const besideWire = (r: Run, i: number) => {
    if (!env.wired) return false;
    const rail = beside(r, i, 0),
      pole = beside(r, i, 1);
    return [rail, pole, ...DIR_DX.map((dx, d) => ({ x: pole.x + dx, y: pole.y + DIR_DY[d] }))].some(
      (t) => env.wired!(t.x, t.y),
    );
  };
  // a water crane by each depot and station, on the nearest line
  for (const s of [...sites].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    if (s.kind !== 'depot' && s.kind !== 'station') continue;
    const near: { r: Run; i: number; d: number }[] = [];
    for (const r of runs) {
      if (!STOPPED.has(r.cls)) continue;
      for (let i = 0; i < r.n; i++) {
        const t = beside(r, i, 0),
          d = Math.max(s.x - t.x, t.x - (s.x + s.w - 1), s.y - t.y, t.y - (s.y + s.h - 1));
        if (d >= 1 && d <= CRANE_REACH) near.push({ r, i, d });
      }
    }
    const by = (q: (typeof near)[number]) => {
      const t = beside(q.r, q.i, 0);
      return hash2(t.x + map.originX, t.y + map.originY, map.seed + 951);
    };
    near.sort((a, b) => Math.abs(a.d - 2) - Math.abs(b.d - 2) || by(a) - by(b));
    // nor under a contact wire, whose masts it would tangle with
    for (const { r, i } of near)
      if (
        !besideWire(r, i) &&
        put(r, i, CRANE_OFF, alongAxis('water_crane', cross(r.axis)), 'crane')
      )
        break;
  }
  const wiredBetween = (r: Run, from: number, to: number) => {
    for (let i = from + 1; i < to; i++) if (besideWire(r, i)) return true;
    return false;
  };
  // the poles, every fourth tile or the one beside it, and a wire from each to the next; one that
  // no wire reaches is left out
  for (const r of runs) {
    if (r.n < POLE_RUN || !WIRED.has(r.cls)) continue;
    let last: { p: Piece; i: number; hung: boolean } | null = null;
    const drop = (end: typeof last) => {
      if (!end || end.hung) return;
      out.splice(out.indexOf(end.p), 1);
      taken.delete(key(end.p.tiles[0]));
    };
    for (let i = 0; i < r.n; i++) {
      if (mod(along(r, i), POLE_STEP) !== 0) continue;
      for (const k of [i, i + 1, i - 1]) {
        if (k < 0 || k >= r.n || besideWire(r, k)) continue;
        const p = put(r, k, POLE_OFF, alongAxis('telegraph_pole', r.axis), 'pole');
        if (!p) continue;
        const hung: boolean =
          !!last &&
          k - last.i <= WIRE_MAX &&
          last.p.level === p.level &&
          !wiredBetween(r, last.i, k);
        if (last && hung) {
          out.push(wire(map, r.axis, last.p, p, (t) => free(t, p.level)));
          last.hung = true;
        } else drop(last);
        last = { p, i: k, hung };
        break;
      }
    }
    drop(last);
  }
  for (const r of runs)
    for (let i = 0; i < r.n; i++) {
      const at = along(r, i);
      if (WIRED.has(r.cls) && mod(at, STONE_EVERY) === STONE_AT && r.n >= POLE_RUN)
      {
        const rail = beside(r, i, 0),
          off = env.wired?.(rail.x, rail.y) ? STONE_CLEAR : STONE_OFF;
        put(r, i, -off, 'distance_stone', 'stone');
      }
      // the platelayers' hut, and what they work with on the next tile
      if (r.n < HUT_AT || mod(at, HUT_EVERY) !== HUT_AT || i + 1 >= r.n) continue;
      const c = beside(r, i, 0),
        what = hash2(c.x + map.originX, c.y + map.originY, map.seed + 952);
      if (!WIRED.has(r.cls) || what < 0.25) continue;
      if (put(r, i, HUT_OFF, alongAxis('track_hut', cross(r.axis)), 'hut'))
        put(r, i + 1, HUT_OFF, alongAxis(what < 0.6 ? 'sleepers' : 'rail_pile', r.axis), 'store');
      // and the cabbages they grow
      if (i + 2 < r.n) put(r, i + 2, HUT_OFF, alongAxis('cabbage_bed', r.axis), 'garden');
    }
  return out;
}

/** The wire from one pole to the next: it shows while no building stands under it. */
function wire(
  map: GameMap,
  axis: 'x' | 'y',
  a: Piece,
  b: Piece,
  free: (t: Tile) => boolean,
): Piece {
  const tx = (a.tx + b.tx) / 2,
    ty = (a.ty + b.ty) / 2,
    [from, to] = [a.tiles[0], b.tiles[0]],
    d = axis === 'x' ? Dir.E : Dir.S,
    under: Tile[] = [];
  for (let t = from; t.x !== to.x || t.y !== to.y;) {
    t = { x: t.x + DIR_DX[d], y: t.y + DIR_DY[d] };
    // a road or another line passes under it
    if (free(t)) under.push(t);
  }
  return {
    id: `line|${from.x + map.originX},${from.y + map.originY}|wire`,
    frame: dressingKey('wire'),
    layer: 'object',
    tx,
    ty,
    tiles: [from, to, ...under],
    level: a.level,
    depth: depthKey(tx - FAR_BACK / 2, ty - FAR_BACK / 2, 9),
    wire: { axis, span: Math.max(b.tx - a.tx, b.ty - a.ty) },
    site: 'lineside',
    paved: true,
  };
}
