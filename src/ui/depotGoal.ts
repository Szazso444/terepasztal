/**
 * The Depot's side of the train loop (src/sim/trainLoop.ts): the draft as a wish list, what it
 * still needs, the saved consists and where to get what is missing. The screen is `depot.ts`; its
 * rules without a page are in `depotView.ts`.
 */
import { content, type Gauge } from '../data/content';
import type { AtlasRegistry } from '../engine/atlas';
import { itemDef, itemKind, type Item } from '../gacha/items';
import type { TrainLoop } from '../sim/trainLoop';
import type { Blocker, GoalPlan, TrainGoal } from '../sim/trainGoal';
import { stationDef } from '../sim/stations';
import { STR } from '../strings';
import { daysToEnough } from './depotView';
import { el } from './dom';
import { vehicleArt } from './economyParts';
import { actionButton, spriteSlot } from './kit';
import { resMark, resName } from './resIcon';
import { rosterCard, rosterCardTip } from './rosterView';
import type { Tool } from './toolbar';
import type { CardTip } from './vehicleRow';

/** A vehicle still to be built, as a copy the lists and the strip can read. */
export function newCopy(uid: number, defId: string): Item {
  return { uid, defId, kind: itemKind(defId), level: 1, assigned: null, obtainedAt: 0 };
}

/** The card of a vehicle still to be built. */
export function ghostTip(defId: string): CardTip {
  return {
    key: `new-${defId}`,
    doc: () => rosterCardTip(rosterCard(newCopy(0, defId), null, 0)),
  };
}

/** The tool that places the depot of a gauge. */
export function depotTool(gauge: Gauge): Tool | null {
  const def = content.stations.defs.find((d) => d.depot && (d.gauge ?? 'regular') === gauge);
  return def ? { kind: 'station', defId: def.id } : null;
}

/** The sign that the depot of the draft's gauge comes first, or null when one stands. */
export function depotFirst(blockers: readonly Blocker[]): string | null {
  const b = blockers.find((b) => b.kind === 'depot');
  if (b?.kind !== 'depot') return null;
  const tool = depotTool(b.gauge);
  return tool?.kind === 'station' ? STR.sendStep.depotFirst(stationDef(tool.defId).name) : null;
}

/** The words for the first thing in the way, when the game's own refusal says less. */
export function blockerText(b: Blocker | undefined): string | null {
  if (!b) return null;
  if (b.kind === 'recipe') return STR.depotGoal.noRecipe(itemDef(b.defId).name);
  if (b.kind === 'age') return STR.depotGoal.needsAge(itemDef(b.defId).name, b.tier);
  if (b.kind === 'mixed') return STR.fleet.mixedGauge;
  if (b.kind === 'room') return STR.goalCard.longTrack(b.tiles);
  if (b.kind === 'heavy') return STR.fleet.tooHeavy(Math.round(b.weight), Math.round(b.haul));
  return null;
}

/** One line under the strip: how many to build, what that takes, and when it will be there. */
export function materialsLine(atlas: AtlasRegistry, loop: TrainLoop, plan: GoalPlan): HTMLElement {
  const short = plan.rows.filter((r) => r.short > 0);
  const advice = short.map((r) => ({ id: r.id, days: loop.advice(r.id, r.need).daysLeft }));
  const days = daysToEnough(advice.map((a) => a.days));
  const stuck = advice.find((a) => a.days === null);
  const shed = depotFirst(plan.blockers);
  const when = shed
    ? shed
    : !short.length
      ? STR.depotGoal.enoughNow
      : days === null
        ? STR.depotGoal.notComing(resName(stuck!.id))
        : STR.depotGoal.enoughIn(days);
  return el(
    'div',
    { class: 'dp-need' },
    el('b', { text: STR.depotGoal.toBuild(plan.toBuild.length) }),
    ...plan.rows.map((r) =>
      el(
        'span',
        { class: `dp-mat ${r.short > 0 ? 'short' : 'ok'}`, title: resName(r.id) },
        resMark(atlas, r.id),
        el('span', { text: `${Math.floor(r.have)}/${Math.ceil(r.need)}` }),
      ),
    ),
    plan.rows.length ? el('small', { class: short.length ? 'wait' : 'ok', text: when }) : null,
  );
}

/** The saved consists as small picture strips: a press loads one, the × drops it. */
export function savedStrip(
  atlas: AtlasRegistry,
  saved: readonly TrainGoal[],
  on: { load(goal: TrainGoal): void; remove(goal: TrainGoal): void },
): HTMLElement {
  return el(
    'div',
    { class: 'dp-saved', title: STR.depotGoal.savedHead },
    ...saved.map((g) => {
      const name = g.name ?? '';
      const load = el(
        'button',
        { type: 'button', class: 'dp-save-load', title: name },
        el(
          'span',
          { class: 'dp-save-art' },
          ...[...g.locos, ...g.wagons].slice(0, 6).map((id) => spriteSlot(vehicleArt(atlas, id))),
        ),
        el('small', { text: name }),
      );
      load.addEventListener('click', () => on.load(g));
      return el(
        'div',
        { class: 'dp-save' },
        load,
        actionButton('×', () => on.remove(g), {
          cls: 'small dp-save-x',
          title: STR.depotGoal.deleteSaved(name),
        }),
      );
    }),
  );
}
