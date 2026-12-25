/**
 * The game's sentences that name a number of the rules. The number is read here, from where the
 * sim keeps it, so the sentence cannot drift from what the game does. DOM-free.
 */
import { content, type BuildingDef } from '../data/content';
import { AGE_CHECKS_PER_DAY } from '../sim/ages';
import { BRIDGE_SLOW_FACTOR, BRIDGE_SLOW_SHARE, bridgeCarries } from '../sim/bridges';
import { CARGO } from '../sim/cargo';
import { hasResearch } from '../sim/researchEffects';
import { rules } from '../sim/rules';
import { HEADWAY, type SignalLevel } from '../sim/signals';
import { inSupplyMode } from '../sim/supply';
import { inGame } from '../sim/unlocks';
import { DRIFT_MAX, DRIFTING } from '../sim/trade';
import { STR } from '../strings';
import { namesRich } from './resTokens';
import { BUILDABLE_CLASSES } from '../world/track';

const HOURS_PER_DAY = 24;
const wholePercent = (share: number) => Math.round(share * 100);

/** The engine modes, with what two engines of different kinds pull together. */
export function modesHint() {
  const doubled = hasResearch('multiple_control')
    ? 100
    : wholePercent(content.track.physics.doubleHeadEfficiency);
  return STR.modes.hint.replace('{doubled}', String(doubled));
}

/** The fuels of this game's chain whose price wanders, and how far. */
export function driftHint() {
  const fuels = CARGO.filter((c) => DRIFTING.includes(c.id) && inSupplyMode(c));
  return STR.market.driftHint(namesRich(fuels.map((c) => c.id)), wholePercent(DRIFT_MAX - 1));
}

/** What a signalling level does: stock without in-cab keeps the gap of an absolute block. */
export function signalHint(level: SignalLevel) {
  return STR.settings.signalHint[level](HEADWAY[level], HEADWAY.absolute_block);
}

/** A bridge's capacity, and the weight from which trains cross it slowly. */
export function bridgeLimit(capacity: number) {
  if (hasResearch('braced_bridges')) return STR.building.bridgeFull(capacity);
  return STR.building.bridgeLimit(
    capacity,
    Math.round(capacity * BRIDGE_SLOW_SHARE),
    wholePercent(BRIDGE_SLOW_FACTOR),
  );
}

/**
 * What lines of track a bridge carries, in words: every line, or the lines it carries and the ones
 * it does not (a wooden bridge does not carry the Trunk Line). Read from the bridge's own data.
 */
export function bridgeCarried(def: BuildingDef): string {
  const lines = BUILDABLE_CLASSES.filter(
    // the tube stands on its own pylons: no bridge carries it
    (c) => c !== 'hyperloop' && (c !== 'narrow' || !!rules.narrowUnlocked) && inGame(`line:${c}`),
  );
  const name = (c: (typeof lines)[number]) => STR.toolbar.trackClass[c];
  const no = lines.filter((c) => !bridgeCarries(def.bridge, c));
  if (!no.length) return STR.building.bridgeAll;
  const yes = lines.filter((c) => bridgeCarries(def.bridge, c));
  return STR.building.bridgeSome(yes.map(name).join(', '), no.map(name).join(', '));
}

/** How an age is ready, how the player enters it, and how often its goals are asked. */
export function ageHint() {
  return STR.ages.hint(HOURS_PER_DAY / AGE_CHECKS_PER_DAY);
}
