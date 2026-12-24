/**
 * Ages. The table holds six ages: Steam, Diesel, Electric, Nuclear, Magnetic and Hyper; the player
 * is shown and offered all but Hyper, which carries `"hidden": true` in `src/data/ages.json` until
 * it has content of its own (today a level cap). Ages are known by their index everywhere, in content and in saves, so a hidden
 * age keeps its number; `nextAge`, `shownAge` and `unlockAge` are the only places that know the
 * difference. What a hidden age unlocks (its building level) opens with the shown age that follows
 * it (the last shown age takes the ones after it); a save in a hidden age keeps its number, shows as
 * the shown age before it and looks for the next shown one. Each age is ready when every goal listed for it in `src/data/ages.json` is met, and begins when
 * the player enters it (`Commands.enterNextAge`; `Economy.checkAge` only says it is ready). A goal
 * is a live number to reach (`{ kind, target }`) or a group of alternatives
 * (`{ anyOf: [goal, ...] }`), met
 * once any one of them is. `ages.json` is not a content-editor table; `ageProblems` checks its
 * shape. `economy.tier` holds the index of the current age (0 steam, 1 diesel, 2 electric,
 * 3 nuclear, 4 magnetic, 5 hyper) and gates works, stations, decor and contract templates through
 * their `tier` fields. Stations, works and houses also gain one level per age from the age they
 * appear in (`levelCap` in src/sim/levels.ts).
 *
 * What each age opens is worked out from the data (`ageNews` in src/ui/ageNews.ts), not listed here.
<<<<<<< HEAD
 * Today Hyper opens nothing but the next building level. Every age asks
=======
 * Today Nuclear opens nothing but the next building level; Magnetic opens the maglev guideway,
 * its depot and its two sets with their cars, the Plastics Works and the level; Hyper (hidden) has
 * the tube, its terminal and pods and the Luxury Works. Every age asks
>>>>>>> gameplay/tube-1
 * for `served` residents, at one house level more than the age before; the other goal kinds exist
 * for `ages.json` but no age uses them. Code that picks amounts or
 * payouts by the age number reads it through `railAge`, which stops at Electric.
 */
import agesJson from '../data/ages.json';

/** Every kind of goal: one live number each in the snapshot (`ageSnapshot` in src/sim/step.ts). */
export const GOAL_KINDS = [
  'depots',
  'population',
  'earned',
  'substations',
  'wires',
  'chunks',
  'served',
] as const;
/**
 * `chunks` counts owned chunks (`RegionState.ownedCount`), the start land included, so a goal of
 * 17 is met by buying 8. The HUD shows the chunks bought beyond the start land (`AgeSnapshot.start`).
 *
 * `served` counts the residents of houses of the goal's `level` and above that go without nothing
 * (`Needs.servedByLevel`): the one goal every age asks for, so an age opens when the towns live well
 * on what the age before it makes.
 */
export type GoalKind = (typeof GOAL_KINDS)[number];
/** A live number to reach. */
export interface AgeGoal {
  kind: GoalKind;
  target: number;
  /** `served` only: the lowest house level that counts */
  level?: number;
}
/** Alternatives: met once any one of them is. */
export interface AnyOfGoal {
  anyOf: AgeGoal[];
}
/** One entry of an age's goals; the age opens when every entry is met. */
export type AgeGoalEntry = AgeGoal | AnyOfGoal;
export interface AgeDef {
  id: string;
  goals: AgeGoalEntry[];
  /**
   * Not shown or offered anywhere: no age screen, strip, tooltip, button or guide page names it, and
   * the player never enters it. It keeps its index; its unlocks pass to the next shown age.
   */
  hidden?: boolean;
}
/**
 * The live numbers every goal is measured against. `start` is what the game already held of a
 * number before the player did anything (the start land): the goal is met by the raw number, as
 * ever, but its progress is shown as what the player has made of it beyond `start`.
 */
export type AgeSnapshot = Record<Exclude<GoalKind, 'served'>, number> & {
  /** by house level (index 1 up): the residents of that level and above with every need met */
  served?: readonly number[];
  start?: Partial<Record<Exclude<GoalKind, 'served'>, number>>;
  /** what the game asks of every goal, times this (`rules.ageGoalMul`); absent = 1 */
  goalMul?: number;
};
export interface GoalStatus extends AgeGoal {
  current: number;
  done: boolean;
  /**
   * Set on the alternatives of an `anyOf` entry: that entry's index in the age's goals, the same
   * on every alternative of the group. The group is met once any of them is done.
   */
  anyOf?: number;
}
export interface AgeStatus {
  index: number;
  id: string;
  /** already reached */
  unlocked: boolean;
  /** the one the player is in */
  current: boolean;
  /** the next age, its goals met: it waits for the player to enter it (`Economy.ageReady`) */
  ready?: boolean;
  /** a hidden age (`AgeDef.hidden`): listed here so the array index is the age index, never shown */
  hidden?: boolean;
  goals: GoalStatus[];
}

export const AGE_DEFS: AgeDef[] = agesJson as AgeDef[];
export const AGE_COUNT = AGE_DEFS.length;
export const LAST_AGE = AGE_COUNT - 1;
/** The indexes of the ages the player sees, in order. */
export const SHOWN_AGES: readonly number[] = AGE_DEFS.flatMap((a, i) => (a.hidden ? [] : [i]));
export const LAST_SHOWN_AGE = SHOWN_AGES[SHOWN_AGES.length - 1];
export const isHiddenAge = (index: number) => !!AGE_DEFS[index]?.hidden;
/** The shown age after `tier`, which may itself be hidden (an old save); null at the last. */
export function nextAge(tier: number): number | null {
  return SHOWN_AGES.find((i) => i > tier) ?? null;
}
/** The shown age the player is in at `tier`: the last one at or before it (a hidden tier shows as the one before). */
export function shownAge(tier: number): number {
  let at = SHOWN_AGES[0];
  for (const i of SHOWN_AGES) if (i <= tier) at = i;
  return at;
}
/**
 * The shown age whose entering opens what age `index` unlocks: the age itself when shown, else the
 * next shown one, else (after the last) the last shown.
 */
export function unlockAge(index: number): number {
  return SHOWN_AGES.find((i) => i >= index) ?? LAST_SHOWN_AGE;
}
/**
 * The age whose building level a game in `tier` has reached: the age itself, or further when the
 * hidden ages that fold into the shown age it is in have opened their levels with it (Magnetic
 * opens the level of Hyper too). A game that stands in a hidden age keeps its own.
 */
export function levelAge(tier: number): number {
  let at = Math.max(0, tier);
  for (let i = at + 1; i <= LAST_AGE; i++) if (unlockAge(i) <= tier) at = i;
  return at;
}
/** Checks of the next age's goals per in-game day, in play mode only: once an in-game hour. */
export const AGE_CHECKS_PER_DAY = 24;
/** Ages that bring their own rolling stock, contracts and land: steam, diesel and electric. */
export const RAIL_AGES = 3;

/** The age as trains, contracts and land see it: the ages after Electric count as Electric. */
export function railAge(tier: number): number {
  return Math.min(tier, RAIL_AGES - 1);
}

export function ageDef(index: number): AgeDef {
  return AGE_DEFS[Math.max(0, Math.min(LAST_AGE, index))];
}
/** A goal's target under the game's goal multiplier (`rules.ageGoalMul`), a whole number. */
export function scaleGoal(target: number, mul = 1): number {
  return mul === 1 ? target : Math.max(0, Math.round(target * mul));
}
/** The live number a goal is measured by. */
function liveOf(g: AgeGoal, s: AgeSnapshot): number {
  return g.kind === 'served' ? (s.served?.[g.level ?? 1] ?? 0) : s[g.kind];
}
function reached(g: AgeGoal, s: AgeSnapshot) {
  return liveOf(g, s) >= scaleGoal(g.target, s.goalMul);
}
function entryMet(e: AgeGoalEntry, s: AgeSnapshot) {
  return 'anyOf' in e ? e.anyOf.some((g) => reached(g, s)) : reached(e, s);
}
/**
 * What entering an age asks for: its own goals, or, when hidden ages stand right before it, those of
 * the first of them. A hidden age hands its level on to the next shown one, so the level that one
 * would ask for by its own goals cannot be built yet.
 */
export function goalsOf(index: number): AgeGoalEntry[] {
  let at = Math.max(0, Math.min(LAST_AGE, index));
  if (!isHiddenAge(at)) while (at > 0 && isHiddenAge(at - 1)) at--;
  return AGE_DEFS[at].goals;
}
export function goalsMet(index: number, s: AgeSnapshot): boolean {
  return goalsOf(index).every((e) => entryMet(e, s));
}
function goalStatus(g: AgeGoal, s: AgeSnapshot): GoalStatus {
  // progress is the player's own: what stood from the start does not count toward it
  const base = g.kind === 'served' ? 0 : (s.start?.[g.kind] ?? 0);
  return {
    kind: g.kind,
    ...(g.level === undefined ? {} : { level: g.level }),
    target: Math.max(0, scaleGoal(g.target, s.goalMul) - base),
    current: Math.max(0, liveOf(g, s) - base),
    done: reached(g, s),
  };
}
/**
 * Progress of every age against the snapshot, for the HUD. The goals are flat, in the order
 * `ages.json` lists them; the alternatives of a group follow one another and carry `anyOf`.
 * `ready` says the next age waits for the player (`Economy.ageReady`).
 */
export function ageStatus(tier: number, s: AgeSnapshot, ready = false): AgeStatus[] {
  const here = shownAge(tier);
  const next = nextAge(tier);
  return AGE_DEFS.map((a, i) => ({
    index: i,
    id: a.id,
    unlocked: i <= tier,
    current: i === here,
    ...(ready && i === next ? { ready: true } : {}),
    ...(a.hidden ? { hidden: true } : {}),
    goals: goalsOf(i).flatMap((e, j) =>
      'anyOf' in e ? e.anyOf.map((g) => ({ ...goalStatus(g, s), anyOf: j })) : [goalStatus(e, s)],
    ),
  }));
}

/**
 * Problems with an ages table, as `src/data/ages.json` holds it; empty means valid. Every age needs
 * an id and a list of goals; a goal needs a known kind and a target of zero or more; an `anyOf`
 * needs at least one alternative, each a plain goal (an empty group could never be met).
 */
export function ageProblems(defs: unknown): string[] {
  if (!Array.isArray(defs)) return ['ages: must be a list'];
  const out: string[] = [];
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v);
  const checkGoal = (g: unknown, where: string) => {
    if (!isObj(g)) {
      out.push(`${where}: must be an object`);
      return;
    }
    if (!(GOAL_KINDS as readonly unknown[]).includes(g.kind))
      out.push(`${where}: unknown kind "${String(g.kind)}"`);
    if (typeof g.target !== 'number' || !Number.isFinite(g.target) || g.target < 0)
      out.push(`${where}: target must be a number of 0 or more`);
    const l = g.level;
    if (g.kind === 'served' ? !Number.isInteger(l) || (l as number) < 1 : l !== undefined)
      out.push(
        `${where}: a served goal needs a house level of 1 or more, and no other goal has one`,
      );
  };
  for (const [i, a] of (defs as unknown[]).entries()) {
    const id = isObj(a) && typeof a.id === 'string' && a.id ? a.id : null;
    const where = `age ${id ?? i}`;
    if (!id) out.push(`${where}: needs an id`);
    if (isObj(a) && a.hidden !== undefined && typeof a.hidden !== 'boolean')
      out.push(`${where}: hidden must be true or false`);
    if (isObj(a) && a.hidden === true && i === 0)
      out.push(`${where}: the first age cannot be hidden`);
    const goals = isObj(a) ? a.goals : undefined;
    if (!Array.isArray(goals)) {
      out.push(`${where}: goals must be a list`);
      continue;
    }
    for (const [j, e] of (goals as unknown[]).entries()) {
      if (!isObj(e) || !('anyOf' in e)) checkGoal(e, `${where} goal ${j}`);
      else if (!Array.isArray(e.anyOf) || !e.anyOf.length)
        out.push(`${where} goal ${j}: anyOf needs at least one goal`);
      else
        for (const [k, g] of (e.anyOf as unknown[]).entries())
          checkGoal(g, `${where} goal ${j} anyOf ${k}`);
    }
  }
  return out;
}
