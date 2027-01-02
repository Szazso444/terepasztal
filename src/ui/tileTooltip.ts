/**
 * The tile tooltip (#337, #360): what a bare tile is and what sits on it. The terrain's name for a
 * title, the biome as a term, the elevation, the snow line on a snow tile, one line about the
 * terrain, what the tile gives, then the game's own lines (what is built on it, what track costs).
 * A pure function over a snapshot, DOM-free; `renderTip` draws the document.
 */
import { biomeAt, biomeDef } from '../sim/biomes';
import { BUILDING_DEFS, buildingRecipe } from '../sim/buildings';
import { inGame } from '../sim/unlocks';
import { CARGO } from '../sim/cargo';
import { STATION_DEFS, harvests } from '../sim/stations';
import { inSupplyMode } from '../sim/supply';
import { STR } from '../strings';
import type { WearState } from '../sim/wear';
import { levelAt } from '../world/elevation';
import {
  TERRAIN_NAMES,
  Terrain,
  climateAt,
  terrainAt,
  type GameMap,
  type PropKind,
} from '../world/tiles';
import { Headwater, MAX_DROP, headwaterAt, waterfallAt } from '../world/waterfalls';
import { biomeTerm, productionLabel } from './biomeTooltip';
import { shownName } from './landmarkView';
import { line } from './tooltipContent';
import {
  dim,
  fill,
  icon,
  num,
  res,
  richText,
  row,
  term,
  text,
  title,
  type Block,
  type Inline,
  type TipDoc,
} from './tooltipDoc';

/**
 * A tile and what is known of it. The map is read only: the terrain, biome and level are read
 * from it here. The rest is what only the game knows.
 */
export interface TileSnapshot {
  map: Readonly<GameMap>;
  x: number;
  y: number;
  /** false: the chunk is still uncharted */
  charted: boolean;
  /** true: the sea of the map's coast covers part of the tile, so nothing can be built on it */
  underSea?: boolean;
  /** the kind of track piece on it, if any */
  track: string | null;
  /** the wear of the track piece on it: health in percent and its state; null without track */
  wear: { percent: number; state: WearState; bedding?: number } | null;
  /** the decor on it: its name and the lines its panel shares with the tooltip (`DecorPanel.lines`) */
  decor: { name: string; lines: readonly string[] } | null;
  /** the kind of each prop on it */
  props: readonly string[];
  powered: boolean;
  /** the stretch below through this tile: its line, and whether a ramp of it stands here */
  below?: { line: string; ramp: boolean } | null;
  /** the lines of the bridges whose deck passes over this tile, the lowest first */
  above?: readonly string[];
  /** the line of the bridge whose ramp stands on this tile */
  bridgeRamp?: string;
  /** the rare landmark whose footprint covers it; the game gives `landmarks.at(x, y)` as it is */
  landmark?: { def: string; stage: string } | null;
  /** what the ground does to the cost of track here (`Builder.terrainMul`): 0 none can be laid */
  trackCostFactor: number;
  /** the same for Narrow Gauge, when research makes it cheaper there */
  narrowCostFactor?: number;
  /** the tuned level 1 weekly output the biome's station tooltips print (`StationSnapshot`) */
  weeklyAtLevel1: number;
  /** its water is closed by ice (`icedAt`) */
  frozen?: boolean;
}

/**
 * The level where snow starts on a tile: the `snowLevel` of its climate (`climateAt`), which is
 * not always the biome it reads as (a mountain keeps the climate it rose from).
 */
export function snowLevelAt(map: Readonly<GameMap>, x: number, y: number): number {
  return biomeDef(climateAt(map, x, y)).snowLevel;
}

/** What a tile gives: a good, and the kind of station or works that gets it out of the ground. */
export interface TileGood {
  cargo: string;
  /** `station`: a harvesting station that counts the tile; `works`: one tied to this ground */
  by: 'station' | 'works';
  id: string;
}

/**
 * What a tile gives in the running production chain: the good of every harvesting station that
 * counts its terrain (`StationDef.terrain`, `harvests`), of every works that must stand on that
 * terrain (`BuildingDef.terrain`), and of every works that needs a deposit lying on it
 * (`BuildingDef.deposit`).
 */
export function tileGoods(terrain: Terrain, props: readonly string[] = []): TileGood[] {
  const out: TileGood[] = [];
  for (const d of STATION_DEFS) {
    const cargo = d.produces[0]?.cargo;
    if (!inSupplyMode(d) || !inGame(`station:${d.id}`)) continue;
    if (cargo && d.terrain && harvests(d.terrain, terrain))
      out.push({ cargo, by: 'station', id: d.id });
  }
  for (const b of BUILDING_DEFS) {
    const tied = b.terrain === TERRAIN_NAMES[terrain] || (!!b.deposit && props.includes(b.deposit));
    if (!tied || !inSupplyMode(b) || !inGame(`works:${b.id}`)) continue;
    for (const cargo of Object.keys(buildingRecipe({ id: b.id, level: 1 }).out))
      out.push({ cargo, by: 'works', id: b.id });
  }
  return out;
}

/** A tile's good: `[icon] wood from lumber yards`, the maker a term with its own tooltip. */
function goodLine(g: TileGood, weeklyAtLevel1: number): Block {
  if (g.by === 'station') return text(...productionLabel(g.id, weeklyAtLevel1));
  const def = BUILDING_DEFS.find((b) => b.id === g.id);
  const name = STR.station.plural[g.id] ?? def?.name ?? g.id;
  return text(
    ...fill(STR.biome.production, {
      res: res(g.cargo),
      station: term(name, () => [title(def?.name ?? g.id), dim(...richText(def?.flavor ?? ''))]),
    }),
  );
}

/** The good a field or a deposit on a tile is made of, by `PropKind`. */
export const PROP_GOOD: Partial<Record<PropKind, string>> = {
  wheat: 'wheat',
  coal: 'coal',
  oil: 'crude',
};

/** The good a prop holds, if it holds one of the running production chain. */
function propGood(kind: string): string | null {
  const id = PROP_GOOD[kind as PropKind];
  const def = id ? CARGO.find((c) => c.id === id) : undefined;
  return def && inSupplyMode(def) && inGame(`cargo:${def.id}`) ? def.id : null;
}

/**
 * The tile's name, by the first that holds: Waterfall, Headwater, the terrain's name (with ", snow"
 * on a snow tile). The Biome row, the Elevation row, the Snow line row on a snow tile, a river's
 * Drop, Source and Flow rows, one dim line about the terrain, what the tile gives, then everything
 * standing on it. The river's planes are the map's: a chunk stored without them shows none of these.
 */
export function tileTip(s: TileSnapshot): TipDoc {
  const { map, x, y } = s;
  const T = STR.tile;
  const terrain = terrainAt(map, x, y);
  const name = TERRAIN_NAMES[terrain];
  const level = levelAt(map, x, y);
  const snowLevel = snowLevelAt(map, x, y);
  const snow = terrain !== Terrain.Water && terrain !== Terrain.Ice && level >= snowLevel;
  const terrainName = T.terrain[name] ?? name;
  const fall = waterfallAt(map, x, y);
  const head = headwaterAt(map, x, y);
  const flow = map.flow?.[y * map.w + x] ?? 0;
  const heading = fall
    ? T.waterfall
    : head
      ? T.headwater
      : snow
        ? T.snow(terrainName)
        : s.frozen
          ? T.frozen(terrainName)
          : terrainName;
  const out: Block[] = [
    title(heading),
    row(T.biome, biomeTerm(biomeAt(map, x, y), s.weeklyAtLevel1)),
    row(T.elevationRow, richText(T.level(level))),
  ];
  if (snow) out.push(row(T.snowLine, richText(T.aboveLevel(snowLevel - 1))));
  if (fall) {
    const about = T.dropAbout(fall.drop, MAX_DROP);
    const tip = () => [title(T.waterfall), dim(...richText(about))];
    out.push(row(T.dropRow, term(T.drop(fall.drop), tip)));
  }
  if (head) out.push(row(T.sourceRow, head === Headwater.Melt ? T.source.melt : T.source.spring));
  if (flow) out.push(row(T.flowRow, richText(T.flow(flow))));
  const water = !fall && head ? T.aboutHeadwater : T.water;
  const about = terrain === Terrain.Water ? water : T.about[name];
  if (about) out.push(dim(...richText(about)));
  if (s.frozen) out.push(dim(...richText(T.aboutFrozen)));
  for (const g of tileGoods(terrain, s.props)) out.push(goodLine(g, s.weeklyAtLevel1));
  if (!s.charted) out.push(line(T.uncharted));
  else if (s.underSea) out.push(line(T.underSea));
  if (s.track) out.push(line(T.track(s.track)));
  if (s.wear) out.push(line(T.wear(s.wear.percent, STR.wear.state[s.wear.state])));
  if (s.wear?.bedding) out.push(line(STR.wear.bedding(s.wear.bedding)));
  if (s.below) out.push(line((s.below.ramp ? T.belowRamp : T.belowLine)(s.below.line)));
  if (s.bridgeRamp) out.push(line(T.aboveRamp(s.bridgeRamp)));
  for (const l of s.above ?? []) out.push(line(T.aboveLine(l)));
  if (s.decor) {
    out.push(text(s.decor.name));
    for (const l of s.decor.lines) out.push(line(l));
  }
  // a hidden landmark is nothing to the player yet; a spotted one is named Unknown
  if (s.landmark && s.landmark.stage !== 'hidden')
    out.push(
      text(
        STR.landmarks.tooltip(
          shownName(s.landmark),
          STR.landmarks.stages[s.landmark.stage] ?? s.landmark.stage,
        ),
      ),
    );
  if (s.props.length) out.push(text(...propsText(s.props)));
  if (s.powered) out.push(line(T.powered));
  if (s.trackCostFactor === 0) out.push(line(T.noTrack));
  else if (s.trackCostFactor !== 1)
    out.push(line(T.trackCost(Math.round(s.trackCostFactor * 100) / 100)));
  if (s.narrowCostFactor !== undefined && s.narrowCostFactor < s.trackCostFactor)
    out.push(line(T.narrowCost(Math.round(s.narrowCostFactor * 100) / 100)));
  return out;
}

/**
 * "2× oak, bush": a count before a kind seen more than once, in the order first seen, by name; a
 * field or a deposit has the icon of its good before its name.
 */
function propsText(kinds: readonly string[]): Inline[] {
  const counts = new Map<string, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  const out: Inline[] = [];
  for (const [k, n] of counts) {
    if (out.length) out.push(', ');
    if (n > 1) out.push(num(`${n}×`), ' ');
    const good = propGood(k);
    if (good) out.push(icon(good));
    out.push(STR.tile.prop[k] ?? k);
  }
  return out;
}
