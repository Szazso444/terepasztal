import type { Bore } from './below';
import type { GameMap } from './tiles';
import { TRACK_ITEMS, nearForm, type TrackTuple } from './track';
import { DEFAULT_SUPPLY, type SupplyMode } from '../sim/supply';
import { decorateProps, placeOilFields, emptyMap } from './mapgen';

/** A station in a level; `rot` is the turn of a multi-tile one (missing: the default way). */
export interface LevelStation {
  defId: string;
  x: number;
  y: number;
  level: number;
  name: string;
  rot?: number;
}
/** A works in a level: where, what, and its turn 0 to 3 (missing, as in an older file: 0). */
export type LevelBuilding = [x: number, y: number, id: string, rot?: number];
/** A hand-made map: terrain plus pre-placed track, stations and decor, and the starting economy. */
export interface LevelData {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  w: number;
  h: number;
  /** seed used for prop placement and any generated content */
  seed: number;
  /** base64 of one byte per tile */
  terrain: string;
  variant: string;
  /** base64 biome ids (missing: plains everywhere) */
  biome?: string;
  track: TrackTuple[];
  /** 2: wide curves and switches are 2×2 (missing: an older level with one-tile ones) */
  trackFormat?: 2;
  stations: LevelStation[];
  /** the bridges and tunnels, whole, as a save holds them (`Builder.boresToJSON`) */
  bores?: Bore[];
  decor: [number, number, string, number][];
  /** processing buildings */
  buildings?: LevelBuilding[];
  start: {
    money: number;
    /** a level file from before the tickets left may hold this: read past, never written */
    tickets?: number;
    /** age the level starts in (0 steam, 1 diesel, 2 electric) */
    tier: number;
    /** multiplier on the default starting goods (1 = normal) */
    stockMul?: number;
    /** production chain the level is played in (missing: simple) */
    supply?: SupplyMode;
  };
}

export const LEVELS_KEY = 'terepasztal.levels';
export const EDITOR_DRAFT_KEY = 'terepasztal.editorDraft';

export function packBytes(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000)
    s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unpackBytes(b64: string, len: number): Uint8Array {
  const out = new Uint8Array(len);
  try {
    const s = atob(b64);
    for (let i = 0; i < len && i < s.length; i++) out[i] = s.charCodeAt(i);
  } catch {
    /* corrupt string: leave zeros (grass) */
  }
  return out;
}

export function newLevelId() {
  return `lvl_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * Terrain and props of a level as a GameMap. `supply` is the production chain the game will run;
 * only the full chain gets oil fields.
 */
export function mapFromLevel(level: LevelData, supply: SupplyMode = DEFAULT_SUPPLY): GameMap {
  const map = emptyMap(level.seed, level.w, level.h);
  map.terrain.set(unpackBytes(level.terrain, level.w * level.h));
  map.variant.set(unpackBytes(level.variant, level.w * level.h));
  if (level.biome) map.biome.set(unpackBytes(level.biome, level.w * level.h));
  decorateProps(map, level.seed);
  placeOilFields(map, level.seed, supply);
  return map;
}

/** A level's stretches, laid into a world whose track is down, as a save's are. */
export function loadLevelStretches(
  world: { builder: { loadBores(saved: unknown): void } },
  level: Pick<LevelData, 'bores'>,
) {
  world.builder.loadBores(level.bores);
}

/** A level without the tickets an older file's start block holds. */
function withoutTickets(level: LevelData): LevelData {
  const start = { ...level.start };
  delete start.tickets;
  return { ...level, start };
}

export function listLevels(): LevelData[] {
  try {
    const raw = localStorage.getItem(LEVELS_KEY);
    const list = raw ? (JSON.parse(raw) as LevelData[]) : [];
    return Array.isArray(list) ? list.filter(isLevel).map(withoutTickets) : [];
  } catch {
    return [];
  }
}
export function getLevel(id: string): LevelData | null {
  return listLevels().find((l) => l.id === id) ?? null;
}
export function saveLevel(level: LevelData): boolean {
  const list = listLevels().filter((l) => l.id !== level.id);
  list.push(withoutTickets(level));
  list.sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    localStorage.setItem(LEVELS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
export function deleteLevel(id: string) {
  try {
    localStorage.setItem(LEVELS_KEY, JSON.stringify(listLevels().filter((l) => l.id !== id)));
  } catch {
    /* ignore */
  }
}
/**
 * A level's track as this build can lay it. A bridge piece of an older file becomes a straight over
 * a bridge, as an old save does; a piece with no picture here stays out, because drawing it would
 * stop the level from opening.
 */
export function layableTrack(track: TrackTuple[], buildings: LevelBuilding[] = []) {
  const laid: TrackTuple[] = [];
  const out = [...buildings];
  for (const [x, y, stored, rot, line, line2, , near] of track) {
    const kind = stored === 'bridge' ? 'straight' : stored;
    const cls = line ?? 'branch';
    const has = TRACK_ITEMS.some(
      (i) => i.kind === kind && i.cls === cls && (kind !== 'crossing' || i.cls2 === (line2 ?? cls)),
    );
    if (!has) continue;
    if (nearForm(kind, line, near)) laid.push([x, y, kind, rot, line, null, 1, near]);
    else laid.push([x, y, kind, rot, line, line2]);
    if (stored === 'bridge' && !out.some((b) => b[0] === x && b[1] === y))
      out.push([x, y, 'bridge_wood', 0]);
  }
  return { track: laid, buildings: out };
}

export function isLevel(v: unknown): v is LevelData {
  const l = v as LevelData;
  return (
    !!l &&
    typeof l === 'object' &&
    typeof l.id === 'string' &&
    typeof l.w === 'number' &&
    typeof l.h === 'number' &&
    typeof l.terrain === 'string' &&
    Array.isArray(l.track) &&
    Array.isArray(l.stations) &&
    !!l.start
  );
}

/** Wrap a map (and optional content) as a level; terrain and variant are packed. */
export function levelFromMap(map: GameMap, name: string, id = newLevelId()): LevelData {
  const now = Date.now();
  return {
    id,
    name,
    description: '',
    createdAt: now,
    updatedAt: now,
    w: map.w,
    h: map.h,
    seed: map.seed,
    terrain: packBytes(map.terrain),
    variant: packBytes(map.variant),
    biome: packBytes(map.biome),
    track: [],
    stations: [],
    decor: [],
    buildings: [],
    start: { money: 25000, tier: 0, stockMul: 1 },
  };
}
