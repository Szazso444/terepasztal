import type { SituationDef } from '../data/content';
import { ageScale } from '../sim/events';
import type { RunningSituation } from '../sim/situations';
import { STR } from '../strings';
import { approachCards, type ChoiceCard } from './eventCards';
import { effectChips, situationTexts, type EffectChip, type EffectTone } from './eventView';
import { fmtDecimal } from './numberFormat';

/** A running situation as the window and its chip show it. DOM-free, so Node tests read it. */
export interface SituationRow {
  uid: number;
  id: string;
  title: string;
  /** what chained it, or null */
  because: string | null;
  /** "Day 2 of 5" */
  day: string;
  daysLeft: number;
  /** whole days left, never below 1 while it runs: what the chip counts down */
  left: string;
  /** 0 to 100 */
  progress: number;
  stagesDone: number;
  /** when it clears at the chosen pace, or that it will not in time */
  outlook: { text: string; tone: EffectTone };
  /** what it does while it runs, the chosen approach's own effects aside */
  held: EffectChip[];
  approaches: (ChoiceCard & { chosen: boolean })[];
}

export function situationRow(
  run: RunningSituation,
  def: SituationDef,
  today: number,
  tier: number,
  canPay: (cost: number) => boolean,
): SituationRow {
  const S = STR.situations;
  const t = situationTexts(def.id);
  const gone = Math.max(0, today - run.startedDay);
  const daysLeft = Math.max(0, def.deadlineDays - gone);
  const perDay = def.approaches.find((a) => a.id === run.approach)?.perDay ?? 0;
  const need = perDay > 0 ? (100 - run.progress) / perDay : Infinity;
  // rounded up, so the line never promises a day too early
  const days = fmtDecimal(Math.ceil(need * 10 - 1e-9) / 10);
  const before = run.cause === null ? undefined : situationTexts(run.cause)?.title;
  return {
    uid: run.uid,
    id: run.id,
    title: t?.title ?? S.title,
    because: before ? S.because(before) : null,
    day: S.dayOf(
      fmtDecimal(Math.min(def.deadlineDays, Math.floor(gone) + 1)),
      fmtDecimal(def.deadlineDays),
    ),
    daysLeft,
    left: String(Math.max(1, Math.ceil(daysLeft - 1e-9))),
    progress: run.progress,
    stagesDone: run.stagesDone,
    outlook:
      need <= daysLeft
        ? { text: S.clearedIn(days), tone: 'good' }
        : {
            text: Number.isFinite(need) ? S.tooSlow(days) : S.left(fmtDecimal(daysLeft)),
            tone: 'bad',
          },
    held: effectChips(def.while, ageScale(tier)),
    approaches: approachCards(def, tier, canPay, run.paid).map((c) => {
      const chosen = c.id === run.approach;
      return { ...c, chosen, reason: chosen ? null : c.reason };
    }),
  };
}

/** How a situation ended, for the window's list and the toast. */
export interface SituationResult {
  text: string;
  tone: 'good' | 'bad';
  chips: EffectChip[];
}
/** `vanished`: its place was demolished. It ends cleared, with nothing to show for it. */
export function situationResult(
  def: SituationDef,
  outcome: 'clear' | 'fail' | 'vanished',
  tier: number,
  /** money the failure took on top of its effects (a Hard game's fine), in the game's money */
  fine = 0,
): SituationResult {
  const S = STR.situations;
  const title = situationTexts(def.id)?.title ?? S.title;
  if (outcome === 'fail')
    return {
      text: S.results.failed(title),
      tone: 'bad',
      chips: effectChips(
        fine > 0 ? [...def.fail, { kind: 'money', amount: -fine / ageScale(tier) }] : def.fail,
        ageScale(tier),
      ),
    };
  return {
    text: S.results.cleared(title),
    tone: 'good',
    chips: outcome === 'clear' ? effectChips(def.clear, ageScale(tier)) : [],
  };
}
