/**
 * What opens everything a player can build, make or upgrade: one table, read by the simulation, the
 * build bar, the tooltips and the age screen. A thing is named by a key (`works:wire_mill`,
 * `line:trunk`, `level:house:3`, `recipe:kiln:power`), the table says what it waits for
 * (`conditionsOf`) and whether that has come (`isOpen`).
 *
 * The only condition today is the age. Another kind (a research, a landmark) joins `UnlockCondition`,
 * `met` and `reasonOf` here, and what it reads joins `UnlockState`; no caller changes.
 *
 * The data keeps saying which age a thing belongs to (`tier`, `minTier`, `LINES[...].age`): this
 * module is the only reader of it that decides anything. The production chain (`inSupplyMode`), the
 * difficulty (`offeredInMode`) and the editor (`Builder.free`) are no unlocks: they stay with the
 * callers.
 *
 * A thing of a hidden age (`AgeDef.hidden`) is not in the game (`inGame`): it opens in no age until
 * that one is shown. The levels of a building fold into the next shown age instead (`ageOfLevel`),
 * and a recipe opens with the level it needs.
 */
import { content, type LocoDef } from '../data/content';
import { STR } from '../strings';
import { BUILDABLE_CLASSES, itemAge, lineAge, type TrackClass } from '../world/track';
import { ageDef, isHiddenAge, LAST_AGE } from './ages';
import { SUPPLY_DEFS, SUPPLY_KINDS, type SupplyKind } from './catenary';
import { MAX_LEVEL, ageOfLevel, levelCap } from './levels';
import { rules } from './rules';
import { DRILL_AGE } from './underground';

/** The kinds of building that rise in levels. */
export type LevelOf = `station:${string}` | `works:${string}` | 'house';
export type UnlockKey =
  | `station:${string}`
  | `works:${string}`
  | `decor:${string}`
  | `loco:${string}`
  | `wagon:${string}`
  | `cargo:${string}`
  | `contract:${string}`
  | `line:${TrackClass}`
  | `supply:${SupplyKind}`
  | `recipe:${string}:${string}`
  | `level:${LevelOf}:${number}`
  | 'tool:drill';

/** What a thing waits for. */
export type UnlockCondition = { kind: 'age'; age: number };
/** What the conditions are measured against; `Economy` is one. */
export interface UnlockState {
  /** the age the player is in (`Economy.tier`) */
  readonly tier: number;
}

/** Houses belong to the first age: their levels open one per age from it. */
const HOUSE_FIRST_AGE = 0;
/** The age of an engine that names none: that of its traction. */
const TRACTION_AGE: LocoDef['type'][] = ['steam', 'diesel', 'electric'];

const find = <T extends { id: string }>(list: T[], id: string, key: string): T => {
  const d = list.find((x) => x.id === id);
  if (!d) throw new Error(`unlocks: nothing is called ${key}`);
  return d;
};

/** The first age of a building that rises in levels. */
function firstAgeOf(of: string, key: string): number {
  if (of === 'house') return HOUSE_FIRST_AGE;
  const at = of.indexOf(':');
  const id = of.slice(at + 1);
  return of.startsWith('station:')
    ? (find(content.stations.defs, id, key).tier ?? 0)
    : (find(content.buildings, id, key).tier ?? 0);
}

/** The age a thing opens in; past `LAST_AGE` when none opens it (a level no age reaches). */
export function opensIn(key: UnlockKey): number {
  if (key === 'tool:drill') return rules.lineAgeLocks ? DRILL_AGE : 0;
  const at = key.indexOf(':');
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  switch (kind) {
    case 'station':
      return find(content.stations.defs, id, key).tier ?? 0;
    case 'works':
      return find(content.buildings, id, key).tier ?? 0;
    case 'decor':
      return find(content.decor, id, key).tier ?? 0;
    case 'loco': {
      const d = find(content.locomotives, id, key);
      return d.tier ?? Math.max(0, TRACTION_AGE.indexOf(d.type));
    }
    case 'wagon':
      return find(content.wagons, id, key).tier ?? 0;
    case 'cargo':
      return find(content.cargo, id, key).tier ?? 0;
    case 'contract':
      return find(content.contracts.templates, id, key).minTier;
    case 'line':
      return rules.lineAgeLocks ? lineAge(id as TrackClass) : 0;
    case 'supply':
      return SUPPLY_DEFS[id as SupplyKind].tier;
    case 'level':
      return ageOfLevel(...levelOf(key));
    case 'recipe': {
      const [works, sw] = id.split(':');
      const d = find(content.buildings, works, key);
      return ageOfLevel(d.tier ?? 0, find(d.switches ?? [], sw, key).fromLevel);
    }
    default:
      throw new Error(`unlocks: nothing is called ${key}`);
  }
}

/** Everything that must have come before the thing opens, all of it. */
export function conditionsOf(key: UnlockKey): UnlockCondition[] {
  return [{ kind: 'age', age: opensIn(key) }];
}
function met(c: UnlockCondition, s: UnlockState): boolean {
  return c.age <= s.tier;
}
/** Is the thing part of the game at all: false while the age it belongs to is hidden. */
export function inGame(key: UnlockKey): boolean {
  if (key.startsWith('level:')) return true;
  // a line of a hidden age stays out with the line age locks off too
  const age = key.startsWith('line:')
    ? lineAge(key.slice('line:'.length) as TrackClass)
    : opensIn(key);
  return !isHiddenAge(age);
}
export function isOpen(key: UnlockKey, s: UnlockState): boolean {
  if (!key.startsWith('level:')) return inGame(key) && opensIn(key) <= s.tier;
  // a hidden age the game stands in has opened its own level already (`levelAge`)
  const [first, level] = levelOf(key);
  return level <= levelCap(first, s.tier);
}
/** The first age of the building a level's key names, and the level. */
function levelOf(key: UnlockKey): [first: number, level: number] {
  const id = key.slice('level:'.length);
  const cut = id.lastIndexOf(':');
  return [firstAgeOf(id.slice(0, cut), key), Number(id.slice(cut + 1))];
}
/** Why a thing is still closed, in the words the player reads; null when it is open. */
export function lockReason(key: UnlockKey, s: UnlockState): string | null {
  if (isOpen(key, s)) return null;
  if (key.startsWith('level:')) return levelLocked(...levelOf(key), s.tier);
  // no text names a hidden age
  if (!inGame(key)) return STR.build.notInGame;
  const c = conditionsOf(key).find((x) => !met(x, s))!;
  return STR.build.tierLocked(c.age);
}
/**
 * Why the age keeps a building that appears in `firstAge` from rising to `level`, or null when it
 * may: the level opens in a later age, named in full, or no age ever opens it.
 */
export function levelLocked(firstAge: number, level: number, age: number): string | null {
  if (level <= levelCap(firstAge, age)) return null;
  const opens = ageOfLevel(firstAge, level);
  if (opens > LAST_AGE) return STR.station.maxed;
  return STR.build.levelOpens(level, STR.ages.name[ageDef(opens).id]);
}

/** The key of a track piece: its line, or the later of a crossing's two. */
export function trackKey(item: { cls: TrackClass; cls2?: TrackClass }): UnlockKey {
  const other = item.cls2;
  return other && itemAge(item) > lineAge(item.cls) ? `line:${other}` : `line:${item.cls}`;
}
export const levelKey = (of: LevelOf, level: number): UnlockKey => `level:${of}:${level}`;

/** Every key there is, levels apart (`levelKey`): what a list of an age's news is made from. */
export function unlockKeys(): UnlockKey[] {
  return [
    ...BUILDABLE_CLASSES.map((c): UnlockKey => `line:${c}`),
    ...content.stations.defs.map((d): UnlockKey => `station:${d.id}`),
    ...content.buildings.map((d): UnlockKey => `works:${d.id}`),
    ...content.decor.map((d): UnlockKey => `decor:${d.id}`),
    ...content.locomotives.map((d): UnlockKey => `loco:${d.id}`),
    ...content.wagons.map((d): UnlockKey => `wagon:${d.id}`),
    ...content.cargo.map((d): UnlockKey => `cargo:${d.id}`),
    ...content.contracts.templates.map((d): UnlockKey => `contract:${d.id}`),
    ...SUPPLY_KINDS.map((k): UnlockKey => `supply:${k}`),
    ...content.buildings.flatMap((d) =>
      (d.switches ?? []).map((sw): UnlockKey => `recipe:${d.id}:${sw.id}`),
    ),
    'tool:drill',
  ];
}
/** The highest level a building may hold in the state: the last that is open. */
export function openLevel(of: LevelOf, s: UnlockState): number {
  let at = 1;
  while (at < MAX_LEVEL && isOpen(levelKey(of, at + 1), s)) at++;
  return at;
}
