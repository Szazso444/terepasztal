/**
 * The ages as the era widget by the date shows them (src/ui/hud.ts): the age the player is in, the
 * progress toward the next one, and a tooltip document with a card for every age: its picture, its
 * goals and what is new in it (`ageNews`). DOM-free, so Node tests read it.
 */
import { STR } from '../strings';
import { cargoName } from '../sim/cargo';
import { goodsAt } from '../sim/needs';
import {
  AGE_DEFS,
  nextAge,
  shownAge,
  unlockAge,
  type AgeStatus,
  type GoalKind,
  type GoalStatus,
} from '../sim/ages';
import { ageNews, agePictureUrl, type AgeNews } from './ageNews';
import { recipeWords } from './recipeView';
import { ageHint } from './ruleText';
import { fmtInt, fmtMoney } from './numberFormat';
import {
  bad,
  dim,
  fill,
  good,
  hint,
  num,
  picture,
  quiet,
  richText,
  row,
  term,
  title,
  type Block,
  type Inline,
  type TipDoc,
} from './tooltipDoc';

/** Display name of an age by data id. */
export function ageName(id: string) {
  return STR.ages.name[id] ?? id;
}

/**
 * An age's goals by entry: a plain goal on its own, the alternatives of one `anyOf` group together
 * (`ageStatus` lists them one after another, each carrying the group's index).
 */
function goalRows(goals: GoalStatus[]): GoalStatus[][] {
  const rows: GoalStatus[][] = [];
  for (const g of goals) {
    const last = rows[rows.length - 1];
    if (g.anyOf !== undefined && last && last[0].anyOf === g.anyOf) last.push(g);
    else rows.push([g]);
  }
  return rows;
}

/** How far one goal is, 0 to 1; a target of 0 is met from the start. */
function goalProgress(g: GoalStatus): number {
  return g.target > 0 ? Math.max(0, Math.min(g.current / g.target, 1)) : 1;
}

/**
 * How far an age is toward opening, 0 to 1: the mean over its entries of each plain goal's share
 * (capped at 1) and each group's best alternative. An age with no goals is complete.
 */
export function ageProgress(s: AgeStatus): number {
  const rows = goalRows(s.goals);
  if (!rows.length) return 1;
  let sum = 0;
  for (const r of rows) sum += Math.max(...r.map(goalProgress));
  return sum / rows.length;
}

/**
 * What the next age asks for first. Every entry of its goals must be met; of the entries still
 * open, the one nearest done (an `anyOf` group counts by its best alternative) is the one to work
 * on, and it comes with the alternative that is nearest. Driven by the goal kinds in the data, so no
 * age and no kind is named here. Null when no age is left, or when every goal is met (the age is
 * ready and waits for the player).
 */
export function nextNeed(ages: AgeStatus[]): { age: AgeStatus; goal: GoalStatus } | null {
  const age = ages.find((a) => !a.hidden && !a.unlocked);
  if (!age) return null;
  let best: GoalStatus | null = null;
  let bestAt = -1;
  for (const r of goalRows(age.goals)) {
    if (r.some((g) => g.done)) continue;
    const near = r.reduce((a, b) => (goalProgress(b) > goalProgress(a) ? b : a));
    if (goalProgress(near) > bestAt) {
      best = near;
      bestAt = goalProgress(near);
    }
  }
  return best ? { age, goal: best } : null;
}

/**
 * The next age in one sentence: where its nearest unmet goal stands and what moves it ("Diesel Age:
 * 40 / 100 residents. Build Houses."), or that it is ready. Empty when no age is left.
 */
export function needText(ages: AgeStatus[]): string {
  const need = nextNeed(ages);
  if (need) {
    const { age, goal: g } = need;
    return STR.ages.need(
      ageName(age.id),
      fmtGoal(g.kind, g.current),
      fmtGoal(g.kind, g.target),
      goalUnit(g),
      goalHow(g),
    );
  }
  const next = ages.find((a) => !a.hidden && !a.unlocked);
  return next?.ready ? STR.hud.ageReady(next.index) : '';
}

/** What the era widget shows: the current age, and the whole percent toward the next one. */
export interface EraView {
  id: string;
  name: string;
  /** rounded down, so it reads 100 only once the age is ready; absent at the last age */
  percent?: number;
  /** the next age waits for the player: the widget shows the button that enters it */
  ready?: { id: string; name: string };
}

export function eraView(ages: AgeStatus[], tier: number): EraView {
  // a game in a hidden age shows as the shown age before it, and looks for the next shown one
  const cur = ages[shownAge(tier)];
  const nextAt = nextAge(tier);
  const next = nextAt === null ? undefined : ages[nextAt];
  const view: EraView = { id: cur?.id ?? '', name: cur ? ageName(cur.id) : String(tier) };
  if (next) view.percent = Math.floor(ageProgress(next) * 100);
  if (next?.ready) view.ready = { id: next.id, name: ageName(next.id) };
  return view;
}

type Goal = Pick<GoalStatus, 'kind' | 'level'>;
/** What a goal counts, as its row is headed. */
export function goalName(g: Goal): string {
  return g.kind === 'served' ? STR.ages.served.name(g.level ?? 1) : STR.ages.goal[g.kind];
}
/** The same behind a number. */
function goalUnit(g: Goal): string {
  return g.kind === 'served' ? STR.ages.served.unit(g.level ?? 1) : STR.ages.goalUnit[g.kind];
}
/** What moves it: for `served`, the level to raise houses to and all that such a house asks for. */
function goalHow(g: Goal): string {
  if (g.kind !== 'served') return STR.ages.goalHow[g.kind];
  const level = g.level ?? 1;
  return STR.ages.served.how(
    level,
    goodsAt(level).map((id) => cargoName(id)),
  );
}

export function fmtGoal(kind: GoalKind, v: number) {
  return kind === 'earned' ? fmtMoney(Math.floor(v)) : fmtInt(Math.floor(v));
}

/**
 * A goal: its name, then `current / target`, the whole row in the good tone once done; an
 * alternative of a group sits indented under the group's line.
 */
function goalRow(g: GoalStatus, indent: boolean): Block {
  return row(
    goalName(g),
    [num(fmtGoal(g.kind, g.current)), ' / ', num(fmtGoal(g.kind, g.target))],
    { tone: g.done ? 'good' : undefined, indent },
  );
}

/**
 * An age's goals: the alternatives of a group sit indented under a "One of these" line, which says
 * so in the good tone once one of them is met.
 */
function goalBlocks(goals: GoalStatus[]): Block[] {
  const out: Block[] = [];
  for (const r of goalRows(goals)) {
    // a group of one is a plain goal
    const group = r.length > 1;
    if (group) out.push(r.some((g) => g.done) ? good(STR.ages.anyOfMet) : dim(STR.ages.anyOf));
    out.push(...r.map((g) => goalRow(g, group)));
  }
  return out;
}

/**
 * What a locked item or type of the build bar waits for: the age it opens in, the goals of that age
 * with their progress and, when another age comes first, which one. `tier` is the age's index.
 */
export function lockTip(ages: AgeStatus[], wanted: number): Block[] {
  // what a hidden age would open opens with the shown age that follows it
  const tier = unlockAge(wanted);
  const waits = ages[tier];
  if (!waits) return [bad(STR.build.tierLocked(tier))];
  const before = ages
    .slice(0, tier)
    .filter((a) => !a.hidden)
    .pop();
  return [
    bad(STR.ages.unlocksIn(ageName(waits.id))),
    ...(before && !before.unlocked ? [dim(STR.ages.reachFirst(ageName(before.id)))] : []),
    ...goalBlocks(waits.goals),
    // its goals are met: only the player's step is left
    ...(waits.ready ? [good(STR.hud.ageReady(tier))] : []),
  ];
}

/** One new thing of an age: its name, and what its own tooltip says. */
export interface NewThing {
  name: string;
  about?: string;
}

/** The most things named one by one; a longer list is a count that opens them in its tooltip. */
const NAMED_AT_MOST = 4;

/** A term for one new thing, its tooltip what the data says of it; with nothing to say, its name. */
function thingTerm(t: NewThing): Inline {
  const about = t.about;
  return about ? term(t.name, () => [title(t.name), dim(...richText(about))]) : t.name;
}

/** A list of new things: named while it is short, a count that lists them when it is not. */
function thingList(things: readonly NewThing[], count: (n: number) => string): Inline[] {
  if (things.length > NAMED_AT_MOST)
    return [
      term(count(things.length), () => [
        title(count(things.length)),
        ...things.map((t) => dim(t.name)),
      ]),
    ];
  return things.flatMap((t, i) => (i ? [', ', thingTerm(t)] : [thingTerm(t)]));
}

/** What a kind of new thing is called on its line, and the things of an age under it. */
export interface NewsLine {
  /** the line's template, with `{list}` for the things */
  label: string;
  things: NewThing[];
  /** the things as a count, for a long list */
  count: (n: number) => string;
}

const named = (d: { name: string; flavor: string }): NewThing => ({
  name: d.name,
  about: d.flavor,
});

/** An age's news by kind, the empty kinds left out. */
export function newsLines(n: AgeNews): NewsLine[] {
  const N = STR.ages.news;
  const lines: NewThing[] = n.lines.map((c) => ({
    name: STR.toolbar.trackClass[c],
    about: STR.toolbar.trackDesc[`straight_${c}`],
  }));
  const supplies: NewThing[] = n.supplies.map((k) => ({
    name: STR.toolbar.supply[k],
    about: STR.toolbar.supplyDesc[k],
  }));
  const all: NewsLine[] = [
    { label: N.track, things: [...lines, ...n.bridges.map(named)], count: N.trackCount },
    { label: N.stations, things: n.stations.map(named), count: N.stationsCount },
    { label: N.services, things: n.decor.map(named), count: N.servicesCount },
    { label: N.tools, things: n.tools.map(named), count: N.toolsCount },
    { label: N.works, things: n.works.map(named), count: N.worksCount },
    {
      label: N.recipes,
      things: n.recipes.map((r) => ({ name: `${r.works.name}: ${recipeWords(r.recipe)}` })),
      count: N.recipesCount,
    },
    { label: N.electric, things: supplies, count: N.electricCount },
    {
      label: N.engines,
      things: n.locos.map((l) => ({ name: l.name, about: l.era })),
      count: N.enginesCount,
    },
    {
      label: N.wagons,
      things: n.wagons.map((w) => ({ name: w.name, about: w.era })),
      count: N.wagonsCount,
    },
    {
      label: N.contracts,
      things: n.contracts.map((t) => ({ name: t.name })),
      count: N.contractsCount,
    },
    // one line each: every need comes with its own house level
    ...n.needs.map((d) => ({
      label: N.need,
      things: [{ name: N.needItem(cargoName(d.good).toLowerCase(), d.fromLevel) }],
      count: N.needsCount,
    })),
  ];
  return all.filter((l) => l.things.length);
}

/** The level the first age's buildings may rise to in an age: later ones start lower. */
export function levelLine(level: number): string {
  return STR.ages.news.level(ageName(AGE_DEFS[0].id), level);
}

/** An age's news as dim lines, then the level its buildings may rise to. */
function newsBlocks(n: AgeNews): Block[] {
  const out = newsLines(n).map((l) =>
    dim(...fill(l.label, { list: thingList(l.things, l.count) })),
  );
  if (n.level > 1) out.push(dim(...richText(levelLine(n.level))));
  return out;
}

/** The news of the age with this id; an age the data does not know has none. */
function newsOf(id: string): Block[] {
  const at = AGE_DEFS.findIndex((a) => a.id === id);
  return at < 0 ? [] : newsBlocks(ageNews(at));
}

/**
 * A card for every age: its picture; its name and state as a heading row (the current one in the
 * accent tone, a reached one dim, one to come with its state dim); its goals; then what is new in
 * it, each thing a term with its own tooltip.
 */
export function ageTip(ages: AgeStatus[]): TipDoc {
  const out: Block[] = [title(STR.ages.title)];
  // the age to come: where its nearest goal stands, and what moves it
  const need = needText(ages);
  if (need) out.push(dim(need));
  for (const a of ages) {
    if (a.hidden) continue;
    const name = ageName(a.id);
    out.push(picture(a.id, agePictureUrl(a.id)));
    if (a.current) out.push(row(name, STR.ages.current, { tone: 'accent' }));
    else if (a.ready) out.push(row(name, STR.ages.ready, { tone: 'good' }));
    else if (a.unlocked) out.push(row(quiet(name), quiet(STR.ages.reached)));
    else out.push(row(name, quiet(STR.ages.locked)));
    if (a.goals.length) out.push(...goalBlocks(a.goals));
    else out.push(dim(STR.ages.start));
    out.push(...newsOf(a.id));
  }
  out.push(hint(ageHint()));
  return out;
}
