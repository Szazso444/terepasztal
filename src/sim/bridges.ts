import type { Building } from './buildings';
import { BUILDING_DEFS, buildingDef, buildingLevel } from './buildings';
import type { Builder } from './build';
import type { BuildingDef } from '../data/content';
import { Dir, DIR_DX, DIR_DY, DIRS, opposite } from '../engine/iso';
import { STR } from '../strings';
import { hasResearch } from './researchEffects';
import { levelAt } from '../world/elevation';
import { passingOver } from '../world/overpass';
import { LINES, type TrackClass, type TrackPiece } from '../world/track';

export type BridgeMaterial = 'wood' | 'stone';
/** The highest level a deck can be raised to; `Building.deck` is the height, not `level`. */
export const MAX_DECK_HEIGHT = 4;
/** Share of a platform's price that raising it one height costs, per platform. */
export const RAISE_SHARE = 0.5;
/**
 * Share of a bridge's capacity a consist may weigh and still cross at full speed. Anything
 * heavier (strictly above `capacity * BRIDGE_SLOW_SHARE`) slows to `BRIDGE_SLOW_FACTOR`, both
 * under the span and on the approach to it. Above the capacity itself the bridge is closed.
 */
export const BRIDGE_SLOW_SHARE = 0.8;
/** Speed multiplier for a consist heavier than `BRIDGE_SLOW_SHARE` of a bridge's capacity. */
export const BRIDGE_SLOW_FACTOR = 0.5;
/** What the card Braced Bridges multiplies a bridge's capacity by. */
export const BRACED_CAPACITY_MUL = 1.5;
/** Whether a consist of `mass` tonnes crosses a bridge of `capacity` tonnes at the slow factor. */
export function slowsOnBridge(mass: number, capacity: number): boolean {
  return !hasResearch('braced_bridges') && mass > capacity * BRIDGE_SLOW_SHARE;
}
/**
 * Whether a bridge carries a line of track. A bridge names the heaviest line of the standard
 * network it carries (`maxLine`, a `TrackClass` id): the lines of that network above it are
 * refused, a line of any other network is not limited by it, and a bridge that names none (or
 * names what is no line) carries every line.
 */
export function bridgeCarries(bridge: BuildingDef['bridge'], cls: TrackClass): boolean {
  const limit = bridge?.maxLine ? LINES[bridge.maxLine as TrackClass] : undefined;
  const line = LINES[cls];
  return !limit || line.network !== limit.network || line.tier <= limit.tier;
}

/** Whether bridge `a` carries more than bridge `b`: heavier trains, on every line `b` carries. */
export function strongerBridge(a: BuildingDef, b: BuildingDef): boolean {
  const heavier = (a.bridge?.capacity ?? Infinity) > (b.bridge?.capacity ?? Infinity);
  return (
    heavier &&
    (Object.keys(LINES) as TrackClass[]).every(
      (c) => bridgeCarries(a.bridge, c) || !bridgeCarries(b.bridge, c),
    )
  );
}

/** The bridges that carry a line, in the order of the data. */
export function bridgesCarrying(cls: TrackClass): BuildingDef[] {
  return BUILDING_DEFS.filter((b) => b.bridge && bridgeCarries(b.bridge, cls));
}

/**
 * Why a piece of track of these lines (a crossing has two) may not stand on the bridge platform
 * `deck`, or null when it may: the line is above what the platform's bridge carries. The message
 * names the bridges that do carry it.
 */
export function bridgeRefusal(deck: Building, lines: readonly TrackClass[]): string | null {
  const def = buildingDef(deck.id);
  const heavy = lines.find((c) => !bridgeCarries(def.bridge, c));
  if (!heavy) return null;
  const needs = bridgesCarrying(heavy).map((b) => b.name);
  return STR.build.bridgeLine(STR.toolbar.trackClass[heavy], def.name, needs);
}

/** What a bridge of the kind carries, in tonnes, at a level; null for what is no bridge. */
export function capacityOf(def: BuildingDef, level = 1): number | null {
  const base = def.bridge?.capacity;
  if (!base) return null;
  const braced = hasResearch('braced_bridges') ? BRACED_CAPACITY_MUL : 1;
  return base * (1 + (level - 1) * 0.25) * braced;
}
export function bridgeCapacity(b: Building): number | null {
  return capacityOf(buildingDef(b.id), buildingLevel(b));
}
/**
 * The track the platform on (x, y) carries: none of a guideway or a tube that passes over it, which
 * stands on piers of its own.
 */
export function onDeck(
  builder: Builder,
  x: number,
  y: number,
): Pick<TrackPiece, 'kind' | 'rot' | 'form' | 'links' | 'cls' | 'cls2' | 'unit'> | undefined {
  const p = builder.track.get(x, y),
    pass = passingOver(p, builder.roads.has(x, y));
  if (!p || !pass || !builder.overpasses().decks.has(builder.track.key(x, y))) return p;
  if (pass.lower === 'road') return undefined;
  // what stays on the deck of a crossing is the straight of the lower line
  const links = p.links.filter((_, i) => i !== pass.link);
  return { kind: 'straight', rot: links[0][0] % 2, cls: pass.lower, links };
}

/**
 * The span a platform belongs to: its material, its axis (1 runs east to west, 0 north to south),
 * its place along the span and the span's length. Straight, connected rail unifies consecutive
 * platforms into a span, regardless of class. A platform carrying a road and no rail joins the
 * road platforms of its material beside it along its axis (`roadSpan`, #493); a platform with
 * neither is a span of one.
 */
export function bridgeSpan(builder: Builder, b: Building) {
  const material = buildingDef(b.id).bridge?.material ?? 'wood';
  const p = onDeck(builder, b.x, b.y);
  if (!p && builder.roads.has(b.x, b.y)) return roadSpan(builder, b, material);
  const link = p?.links.find(([a, c]) => opposite(a) === c);
  const axis = link?.includes(Dir.E) ? 1 : 0;
  const dx = axis ? 1 : 0,
    dy = axis ? 0 : 1;
  const joins = (x: number, y: number, nx: number, ny: number) => {
    const n = builder.buildingAt(nx, ny);
    const np = onDeck(builder, nx, ny);
    return (
      !!n &&
      buildingDef(n.id).bridge?.material === material &&
      !!np?.links.some(
        ([a, c]) =>
          opposite(a) === c && (axis ? a === Dir.E || a === Dir.W : a === Dir.N || a === Dir.S),
      ) &&
      builder.track.connected(x, y, nx > x ? Dir.E : nx < x ? Dir.W : ny > y ? Dir.S : Dir.N)
    );
  };
  let before = 0,
    after = 0;
  if (link) {
    while (
      joins(b.x - before * dx, b.y - before * dy, b.x - (before + 1) * dx, b.y - (before + 1) * dy)
    )
      before++;
    while (
      joins(b.x + after * dx, b.y + after * dy, b.x + (after + 1) * dx, b.y + (after + 1) * dy)
    )
      after++;
  }
  return { material, axis, index: before, length: before + after + 1 };
}

/** The platforms joined edge to edge with `b`, itself first: the bridge a raise lifts whole. */
export function connectedPlatforms(builder: Builder, b: Building): Building[] {
  const seen = new Set([b]),
    all = [b];
  for (const p of all)
    for (const d of DIRS) {
      const n = builder.platformAt(p.x + DIR_DX[d], p.y + DIR_DY[d]);
      if (n && !seen.has(n)) {
        seen.add(n);
        all.push(n);
      }
    }
  return all;
}

/**
 * The level `span` stands at, as a raise counts from it: the highest of its stored decks, the
 * ground and water under it, and the rail it meets off the bridge (which an automatic deck carries).
 * Without `stored`, the level it stands at once automatic again: as low as a span can go.
 */
export function spanLevel(builder: Builder, span: readonly Building[], stored = true) {
  const { map, track } = builder,
    on = new Set(span);
  let level = 0;
  for (const p of span) {
    level = Math.max(level, (stored && p.deck) || 0, levelAt(map, p.x, p.y));
    for (const d of new Set(track.get(p.x, p.y)?.links.flat())) {
      const nx = p.x + DIR_DX[d],
        ny = p.y + DIR_DY[d],
        n = builder.platformAt(nx, ny);
      if ((!n || !on.has(n)) && track.opensTo(nx, ny, opposite(d)))
        level = Math.max(level, levelAt(map, nx, ny));
    }
  }
  return level;
}

/** A bridge platform with no rail on it stands on (x, y). */
function bareDeck(builder: Builder, x: number, y: number) {
  return !!builder.bridgeAt(x, y) && !builder.track.has(x, y);
}

/**
 * The axis of a road on the platform at (x, y), as the road reads (#493): the way along which it
 * runs on to a road or to a platform with no rail on both sides; else the way it runs on to one
 * side; north to south (0) where both ways or neither do, as for a rail platform with no straight.
 */
export function roadDeckAxis(builder: Builder, x: number, y: number): 0 | 1 {
  const on = (nx: number, ny: number) => builder.roads.has(nx, ny) || bareDeck(builder, nx, ny);
  const ns = +on(x, y - 1) + +on(x, y + 1),
    ew = +on(x - 1, y) + +on(x + 1, y);
  if (ns === 2 || ew === 2) return ew === 2 && ns < 2 ? 1 : 0;
  return ew > ns ? 1 : 0;
}

/**
 * `bridgeSpan` of a platform that carries a road and no rail: the run of such platforms of its
 * material beside it along its axis, every one of them on that axis too, so the span is the same
 * from each of its platforms.
 */
function roadSpan(builder: Builder, b: Building, material: BridgeMaterial) {
  const axis = roadDeckAxis(builder, b.x, b.y);
  const dx = axis ? 1 : 0,
    dy = axis ? 0 : 1;
  const joins = (x: number, y: number) => {
    const n = builder.buildingAt(x, y);
    return (
      !!n &&
      buildingDef(n.id).bridge?.material === material &&
      !onDeck(builder, x, y) &&
      builder.roads.has(x, y) &&
      roadDeckAxis(builder, x, y) === axis
    );
  };
  let before = 0,
    after = 0;
  while (joins(b.x - (before + 1) * dx, b.y - (before + 1) * dy)) before++;
  while (joins(b.x + (after + 1) * dx, b.y + (after + 1) * dy)) after++;
  return { material, axis, index: before, length: before + after + 1 };
}

/**
 * What a walk reads of the road bridges (#502): the platforms that carry a road and no rail, the
 * only bridge tiles a walker sets foot on (`walkable`, `findWalk` in people.ts).
 */
export interface RoadDecks {
  /** the axis of the road deck on (x, y), as `roadDeckAxis` reads it; null where there is none */
  axis(x: number, y: number): 0 | 1 | null;
  /** the length of the span of the road deck on (x, y) (`bridgeSpan`); 0 where there is none */
  length(x: number, y: number): number;
}

/** The road decks of what `builder` has built, read as it stands at each call. */
export function roadDecks(builder: Builder): RoadDecks {
  const deck = (x: number, y: number) =>
    builder.roads.has(x, y) && !builder.track.has(x, y) ? builder.bridgeAt(x, y) : undefined;
  return {
    axis: (x, y) => (deck(x, y) ? roadDeckAxis(builder, x, y) : null),
    length: (x, y) => {
      const b = deck(x, y);
      return b ? bridgeSpan(builder, b).length : 0;
    },
  };
}
