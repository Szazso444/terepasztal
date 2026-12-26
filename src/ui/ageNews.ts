/**
 * What each age brings, worked out from the data so it cannot go stale: the lines of `LINES`, the
 * stations, works and contracts by their `tier`, the rolling stock by its age (`craftPool`) and the
 * building level the age opens. The era tooltip (ageTooltip.ts) and the Guide (guideContent.ts) read
 * it. DOM-free, so Node tests read it.
 */
import {
  content,
  type BuildingDef,
  type ContractTemplate,
  type DecorDef,
  type LocoDef,
  type StationDef,
  type WagonDef,
} from '../data/content';
import { craftPool } from '../gacha/crafting';
import { locoDef, wagonDef } from '../gacha/items';
import { AGE_DEFS } from '../sim/ages';
import { DECOR_DEFS } from '../sim/build';
import { BUILDING_DEFS } from '../sim/buildings';
import { SUPPLY_KINDS, type SupplyKind } from '../sim/catenary';
import { levelCap } from '../sim/levels';
import { rules } from '../sim/rules';
import { STATION_DEFS } from '../sim/stations';
import { inSupplyMode } from '../sim/supply';
import { inGame, opensIn, type UnlockKey } from '../sim/unlocks';
import { offeredSwitches, type OfferedSwitch } from './recipeView';
import { needAge, shownNeeds } from './needsView';
import type { NeedDef } from '../sim/needs';
import { BUILDABLE_CLASSES, type TrackClass } from '../world/track';

/**
 * The picture of each age, a path under `public/`; null shows the age's icon. Each is a painted
 * scene of its age at 640 × 360 (16:9), made from the 1024 × 576 paintings described in
 * `assets/source/age-pictures-2026-10-31/README.md`. Three places show it: the era tooltip at
 * 96 × 54, the Guide's Ages page at 320 × 180 and the screen where the age is entered
 * (`ageScreen.ts`) at about 390 × 220.
 */
export const AGE_PICTURE: Record<string, string | null> = {
  steam: 'assets/age-steam.webp',
  diesel: 'assets/age-diesel.webp',
  electric: 'assets/age-electric.webp',
  nuclear: 'assets/age-nuclear.webp',
  magnetic: 'assets/age-magnetic.webp',
  hyper: 'assets/age-hyper.webp',
};

/** The URL of an age's picture, null with none. */
export function agePictureUrl(id: string, base: string = import.meta.env.BASE_URL): string | null {
  const path = AGE_PICTURE[id];
  return path ? `${base}${path}` : null;
}

/** What opens with one age, in the running production chain and under the running rules. */
export interface AgeNews {
  id: string;
  /** track lines with pieces to build */
  lines: TrackClass[];
  /** bridges, which are listed with the track */
  bridges: BuildingDef[];
  stations: StationDef[];
  /** services and town buildings: listed in the first age */
  decor: DecorDef[];
  /** what the bar's Tools list has: on the track, of the first age; a pylon, of the age it opens in */
  tools: DecorDef[];
  works: BuildingDef[];
  /** recipes that a level of a works opens in this age */
  recipes: (OfferedSwitch & { works: BuildingDef })[];
  supplies: SupplyKind[];
  locos: LocoDef[];
  wagons: WagonDef[];
  contracts: ContractTemplate[];
  /** what homes start to ask for in this age */
  needs: NeedDef[];
  /** the level a building of the first age may rise to in this age */
  level: number;
}

/** The age a line opens in as the game plays it: tuning can open every line from the start. */
export function lineOpens(c: TrackClass): number {
  return opensIn(`line:${c}`);
}

/** The news of the age at `index` of `AGE_DEFS`. */
export function ageNews(index: number): AgeNews {
  const openLine = (c: TrackClass) => c !== 'narrow' || !!rules.narrowUnlocked;
  const openStation = (d: StationDef) => d.gauge !== 'narrow' || !!rules.narrowUnlocked;
  const here = (key: UnlockKey) => opensIn(key) === index && inGame(key);
  const works = BUILDING_DEFS.filter((b) => here(`works:${b.id}`) && inSupplyMode(b));
  return {
    id: AGE_DEFS[index]?.id ?? '',
    lines: BUILDABLE_CLASSES.filter(
      (c) => lineOpens(c) === index && openLine(c) && inGame(`line:${c}`),
    ),
    bridges: works.filter((b) => b.bridge),
    stations: STATION_DEFS.filter(
      (d) => here(`station:${d.id}`) && inSupplyMode(d) && openStation(d),
    ),
    decor: index === 0 ? DECOR_DEFS.filter((d) => !d.onTrack && !d.highVoltage) : [],
    tools: DECOR_DEFS.filter((d) =>
      d.highVoltage ? here(`decor:${d.id}`) : index === 0 && d.onTrack,
    ),
    works: works.filter((b) => !b.bridge),
    recipes: BUILDING_DEFS.filter((b) => inSupplyMode(b) && inGame(`works:${b.id}`)).flatMap((b) =>
      offeredSwitches(b)
        .filter((s) => s.fromLevel > 1 && here(`recipe:${b.id}:${s.id}`))
        .map((s) => ({ ...s, works: b })),
    ),
    supplies: SUPPLY_KINDS.filter((k) => here(`supply:${k}`)),
    locos: craftPool('loco', index)
      .filter((id) => inGame(`loco:${id}`))
      .map(locoDef),
    wagons: craftPool('wagon', index)
      .filter((id) => inGame(`wagon:${id}`))
      .map(wagonDef),
    contracts: content.contracts.templates.filter((t) => here(`contract:${t.id}`)),
    needs: shownNeeds(rules.needsMul > 0).filter((d) => needAge(d) === index),
    level: levelCap(0, index),
  };
}
