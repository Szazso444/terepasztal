import { planBore, hasWays, leastRamp, wayTiles, type BorePlan } from './borePlan';
import { BELOW, isOff, levelOfStretch, offsetOf, rampOf } from '../world/below';
import { bridgeLevel } from '../world/railProfile';
import { layGround, planGround, type GroundPlan } from '../sim/groundPlan';
import { overpassAhead } from '../render/overpassGhost';
import type { ReclassDir } from '../world/reclass';
import { sfx } from '../engine/audio';
import { ReclassStroke } from './reclassStroke';
import {
  checkBridgeDrag,
  checkCrossed,
  crossingRoute,
  layRun,
  planRun,
  type RunPlan,
  type RunStep,
} from './autoCrossing';
import { snapSwitch, type SwitchSnap } from '../sim/switchSnap';
import { connectedPlatforms } from '../sim/bridges';
import {
  elbowPath,
  extendTrail,
  lineTiles,
  rampDir,
  setOffAxis,
  settleTrail,
  turnPath,
} from './dragPath';
import { planLine } from '../world/trackPlanner';
import { layRoute, planRoute, type RoutePlan } from './routePlan';
import type { Sprite } from 'pixi.js';
import type { Input } from '../engine/input';
import {
  CLASS_N,
  LINES,
  itemKey,
  footprintOf,
  formTag,
  isUnitKind,
  pieceLinks,
  type TrackClass,
  type TrackItem,
  boreColumns,
  type Bore,
} from '../world/track';
import { isNear, joinSpans, type SwitchForm } from '../world/trackGeom';
import { DIRS, DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import { arrowPolygon, diamondPolygon, edgeMiddle } from './dirArrow';
import type { MarkPolygon } from '../render/dirMarks';
import type { SupplyKind } from '../sim/catenary';
import { inBounds } from '../world/tiles';
import { levelAt } from '../world/elevation';
import type { Builder, GroundCheck, LinePiece, PlacementCheck } from '../sim/build';
import { onRails } from '../sim/mountainTrack';
import { MAX_FLOOR, type DigPlan } from '../sim/underground';
import { jettyBehind, jettyFrames } from '../render/harbourView';
import type { WorldRenderer } from '../render/worldRenderer';
import type { Station } from '../sim/stations';
import type { Tool } from './toolbar';
import { STR } from '../strings';
import { scaleCost } from '../sim/stores';
import { costRich, moneyRich, placementReason } from './resTokens';
import type { Cost } from '../data/content';
import { LAB_REACH } from './researchView';
import {
  buildingDef,
  buildingSpan,
  needsStore,
  standsInside,
  type Building,
} from '../sim/buildings';
import { stationSpan, stationDef } from '../sim/stations';
import type { Decor } from '../sim/build';
import { decorDef } from '../sim/build';
import { lineAxis, powerLinks, powerNodes, type PowerNode } from '../sim/power';
import { spanWires, wireAt, type Wire } from '../render/powerLines';
import type { Editor } from '../editor/editor';
import type { Terrain } from '../world/tiles';
import { structureFrame } from '../art/frames';
import { HALF_H } from '../engine/iso';
import type { LandmarkItem } from '../sim/landmarks';
import { pickAt } from './selectPick';
import { rules } from '../sim/rules';
import { HarvestCells, harvestBreakdown, weeklyOutput } from '../sim/stations';
import { harbourIce, iceMul } from '../sim/ice';
import type { Season } from '../sim/weather';
import {
  facingRotation,
  nextToolRotation,
  toolRotations,
  turnsFrom,
  turnsStation,
} from './toolRotation';
import {
  buildingPicture,
  decorPicture,
  stationPicture,
  supplyFrame,
  bridgeGhostTiles,
  dragDecks,
  type GhostDeck,
  type Picture,
} from './placedPicture';
import { bridgeDrag, bridgePieces, foldCheck, MAX_LANES, withBridges } from './bridgeDrag';
import { pieceName } from './trackGroups';
import { depotReach, nearestDepot, worksSiteWords } from './worksSite';
import { placingTip, yieldLabel } from './placingTooltip';
import type { TipDoc } from './tooltipDoc';
import { tipKey, type Point, type TooltipStack } from './tooltipStack';
import {
  builderJudge,
  hoverStatus,
  judgeStroke,
  strokeStatus,
  strokeTiles,
  type RoadStep,
  type RoadStrokeCheck,
} from './roadStroke';
import { doorReachTiles } from './roadDoors';

export const OK_TINT = 0x9be8ff;
export const BAD_TINT = 0xff6a5a;
/** A bridge keeps its own colours when it can be built: only a trace of the ghost blue. */
const BRIDGE_OK_TINT = 0xe8f4ff;
const REPLACE_TINT = 0xffc860;
/** the track tile a station ghost joins */
const JOIN_TINT = 0xffc21a;
const JOIN_ARROW = 0x3a2400;
/** the tile a route will start from, once it is clicked */
const ROUTE_START = 0x4fd0ff;
/** rail a route lays inside a tunnel it digs by itself */
const TUNNEL_TINT = 0xc9a0ff;
/** rail a route lays on a bridge it builds by itself */
const BRIDGE_TINT = 0x6fb4ff;
/** rail of a route that climbs or comes down */
const SLOPE_TINT = 0xffd27a;
/** the Drill's mark on the tile a portal comes on */
const PORTAL_TINT = 0xffe0a0;
/** the road tool's mark on a street door's reach tile: not the stroke's cyan or red */
const DOOR_TINT = 0xfff08a;
/** frames between two looks at the street doors while the road tool is in hand (#409) */
const DOOR_MARK_FRAMES = 30;
/** frames between two looks at the same Raise or Lower: the ground may have changed under it */
const GROUND_LOOK_FRAMES = 30;
/** diamonds a Raise or Lower keeps beyond the ones it shows; a bigger pool is cut down to this */
const GROUND_POOL_SPARE = 16;

type Tile = { x: number; y: number };
const keyOf = (t: Tile) => `${t.x},${t.y}`;

/**
 * The tools the Drill stays on for: those that work inside, track with its signals and wire, the
 * low works, and Demolish, which back-fills. Any other tool puts it down.
 */
function worksInside(t: Tool) {
  return (
    t.kind === 'track' ||
    t.kind === 'supply' ||
    t.kind === 'remove' ||
    (t.kind === 'decor' && onRails(t.defId)) ||
    // a works low enough for a room inside (the author, 2026-12-09)
    (t.kind === 'building' && standsInside(t.defId))
  );
}

/**
 * Where a harvest station's tool shows what it would make (#336): the placing tooltip as the root
 * of the tooltip stack, and the yield label over the tile. createPlayUi sets it; without it the
 * tool shows neither. `C` is what the stack draws, opaque here.
 */
export interface PlacingOut<C = unknown> {
  readonly stack: TooltipStack<C>;
  /** what the stack shows for a tooltip document */
  content(doc: TipDoc): C;
  /** the label's text over the screen point of a tile's top corner; null hides it */
  label(text: string | null, corner: Point | null): void;
  /** the season the yield is worked out for: the one production runs in */
  season(): Season;
  /** the frost the waters freeze by, as production reads it: a harbour in the ice lands less */
  frost(): number;
}

/**
 * The builder's verdict on the work under the pointer, as the status line shows it, and the tile
 * that work is paid at (`Builder.affordable`): the build card names its payer from it.
 */
export interface Placement {
  check: PlacementCheck;
  at: Tile;
}

/** What a line lays, in words: its straights and curves, and neither where it has none. */
export function laidText(straights: number, kind: TrackItem['kind'], curves: number) {
  return [
    straights ? STR.build.runPieces(straights, pieceName(kind)) : '',
    curves ? STR.build.runCurves(curves) : '',
  ]
    .filter(Boolean)
    .join(' ');
}
/** What is laid and its price; the price alone where only a crossing is. */
export const totalText = (what: string, price: string) =>
  what ? STR.build.lineTotal(what, price) : STR.build.cost(price);

/** Interactive placement: ghost previews, rotation, drag-laying, removal, selection. */
/** The Drill's two-click line: its straights, and `Builder.checkDrillLine`'s verdict on them. */
interface DrillRoute {
  pieces: Extract<LinePiece, { kind: 'track' }>[];
  check: ReturnType<Builder['checkDrillLine']>;
}

/** A line's price as the player reads it: the dig in money first, then the materials. */
function lineCost(cost: Cost): string {
  return costRich(cost);
}

/** The ways a line's straight is laid, in the order B goes round them. */
export const WAYS = ['ground', 'over', 'under'] as const;
export type Way = (typeof WAYS)[number];
/** What the tool in hand offers of the ways: a line all three, Demolish "Tunnel" alone. */
export interface WayChoice {
  offered: 'line' | 'demolish' | null;
  way: Way;
}
const NO_STRETCH = { of: [], ok: false } as const;
/** One ghost of a drag: its tile and picture, `lift` px over the ground. */
type GhostTile = {
  x: number;
  y: number;
  frame: string;
  ok?: boolean;
  tint?: number;
  lift?: number;
};
const NOTHING_PICKED = {
  station: null,
  building: null,
  decor: null,
  landmark: null,
};
export class BuildController {
  tool: Tool = { kind: 'none' };
  rot = 0;
  /** whether the train goal's card leads what is built now (the game sets it) */
  forGoal: (() => boolean) | null = null;
  private ghost: Sprite | null = null;
  private ghostDiamond: Sprite;
  private lineGhosts: Sprite[] = [];
  private reachGhosts: Sprite[] = [];
  /** the road tool's marks, one per distinct street-door reach tile; apart from `lineGhosts` */
  private doorMarks: Sprite[] = [];
  /** the tile diamonds under a station ghost: its footprint, and the track tile it would join */
  private footMarks: Sprite[] = [];
  /** the reach tiles `doorMarks` stand on, as of the last look at the doors */
  private doorTiles: Tile[] = [];
  /** what the last look at the doors saw (counts of places) and how many frames ago it was */
  private doorSeen = '';
  private doorAge = 0;
  /** reach (Chebyshev tiles) highlighted around the cursor while placing; 0 = none */
  reach = 0;
  private dragStart: { x: number; y: number } | null = null;
  /** a straight drag: the axis it set off along, its first leg (R swaps it) */
  private dragAxis: 'x' | 'y' | null = null;
  /** a straight's line drag: the tiles the cursor has passed since the press (`extendTrail`) */
  private dragTrail: Tile[] = [];
  /** a route with two clicks: the tile the first click chose, until the second lays it (`routePlan`) */
  private routeStart: (Tile & { cls?: TrackClass }) | null = null;
  /** the route to the tile under the cursor, and what it was planned for */
  private routeSeen: { key: string; plan: RoutePlan | null } | null = null;
  /** with the Drill on: the straight line to the tile under the cursor, and what it was judged for */
  private drillSeen: { key: string; line: DrillRoute } | null = null;
  private selectSprite: Sprite;
  selected: Station | null = null;
  onSelect: ((s: Station | null) => void) | null = null;
  onStatus: ((text: string) => void) | null = null;
  onToolChanged: ((t: Tool) => void) | null = null;
  /** Upgrade / Downgrade: the stroke under way while the button is held */
  private stroke = new ReclassStroke();
  /** the anchors of the pieces the last Upgrade / Downgrade stroke left as they were, shown red */
  private reclassLeft = new Map<number, { x: number; y: number }>();
  /** the button was down for the Upgrade / Downgrade tool in the last frame */
  private reclassDown = false;
  hoverStation: Station | null = null;
  hoverBuilding: Building | null = null;
  selectedBuilding: Building | null = null;
  onSelectBuilding: ((b: Building | null) => void) | null = null;
  selectedDecor: Decor | null = null;
  onSelectDecor: ((d: Decor | null) => void) | null = null;
  /** the game's rare landmarks, which the Select tool picks after the rest (#548) */
  landmarks: { at(x: number, y: number): LandmarkItem | undefined } | null = null;
  selectedLandmark: LandmarkItem | null = null;
  onSelectLandmark: ((l: LandmarkItem | null) => void) | null = null;
  /** a town station was just placed: the game asks for its name */
  onTownPlaced: ((s: Station) => void) | null = null;
  /** set in editor mode */
  editor: Editor | null = null;
  private lastPaint = '';
  /**
   * Every action of the player goes through this, to become one undo step (`Commands.act`); the
   * game sets it. `stroke` names an action that runs over many frames.
   */
  act: <T>(fn: () => T, stroke?: number) => T = (fn) => fn();
  /** the number of the Upgrade / Downgrade stroke under way, or of the last */
  private reclassStroke = 0;
  /** this frame's Escape closed the tooltip stack (the keymap reads it first): it does nothing here */
  private escapeSpent = false;
  /** the placing tooltip and the yield label's way out, set by createPlayUi */
  placing: PlacingOut | null = null;
  /**
   * This frame's verdict on the work under the pointer, priced and paid as placing it would be;
   * null over a panel, off the map, during a drag of single pieces, or with no tool that builds.
   */
  placement: Placement | null = null;
  /** the run of more than one tile being dragged, as its release would lay it (the build card's) */
  run: RunPlan | null = null;
  /** the tile the placing root stands for, as of the last frame it was not locked */
  private placingRoot: (Tile & { key: string }) | null = null;
  /** the tile of a locked placing root: its label and lit tiles stay there */
  private placingHeld: Tile | null = null;
  /** what Raise or Lower was last judged for (tool, stroke and tiles), and how many frames ago */
  private groundSeen = '';
  private groundAge = 0;
  /** the diamonds and the status line of that look */
  private groundMarks: { x: number; y: number; frame: string }[] = [];
  private groundStatus = '';
  /**
   * The Drill is on: the mountains are glass, the pointer picks on the floor, and track goes inside
   * (`Builder.insideMode`). It stays on past the Drill tool itself (`worksInside`).
   */
  drilling = false;
  /** the marks of the Drill's last look, and what they were for */
  private digMarks: { x: number; y: number; frame: string; tint?: number }[] = [];
  private digSeen = '';
  /** the Drill's floor, 0 to `MAX_FLOOR`: a tool setting, not saved ([ lowers, ] raises) */
  drillFloor = 0;
  onDrillFloor: ((floor: number) => void) | null = null;
  /** the Drill digs a ramp instead of rooms: a tool setting, not saved, off when the Drill is chosen */
  rampMode = false;
  onRampMode: ((on: boolean) => void) | null = null;
  /**
   * The way each line's straight is laid: on the ground, over it or under it. A setting of the
   * tool, kept for the session and never saved.
   */
  private readonly ways = new Map<TrackClass, Way>();
  /** Demolish's "Tunnel": it takes what runs below, by any of its tiles; off with other tools. */
  private demolishBelow = false;
  /** whether the ground drag under way puts bridges in by itself, or tunnels */
  private groundCross: 'over' | 'under' = 'over';
  /** what the ground drag's last plan put in by itself, or null */
  private groundAuto: 'over' | 'under' | null = null;
  onWays: ((ways: WayChoice) => void) | null = null;
  /** the stretch a drag is planning, for the status line and the ghost; null with none */
  borePreview: BorePlan | null = null;
  /** The whole stretches of the drag, for their pictures, and whether it may be built. */
  stretchPreviews: { of: readonly Bore[]; ok: boolean } = NO_STRETCH;
  /** the stretch Demolish would take, under the pointer */
  boreTargeted: Bore | null = null;
  /** the stretch picked by a click on it: a tunnel shows under the ground while it is picked */
  selectedBore: Bore | null = null;
  private digAge = 0;
  private digStatus = '';
  /** the counted tiles of the label's breakdown, kept from frame to frame */
  private readonly placingCells = new HarvestCells();

  constructor(
    private readonly input: Input,
    private readonly builder: Builder,
    private readonly world: WorldRenderer,
    private readonly tileUnderMouse: (at?: { x: number; y: number }) => { x: number; y: number },
  ) {
    turnsFrom(world.atlas);
    this.ghostDiamond = world.makeOverlaySprite('terrain/ghost_ok');
    this.ghostDiamond.visible = false;
    this.selectSprite = world.makeOverlaySprite('terrain/select');
    this.selectSprite.visible = false;
  }

  /** Turn what is in hand, as the turn key does. */
  turnTo(rot: number) {
    this.rot = rot;
  }
  setTool(t: Tool) {
    // the same shape in another type (Q / E) keeps its turn
    const sameShape =
      this.tool.kind === 'track' && t.kind === 'track' && this.tool.item.kind === t.item.kind;
    // a tool picked up (by card or hotkey) ticks; putting one down is silent, and so is the same again
    if (t.kind !== 'none' && (!sameShape || this.tool !== t)) sfx('ui.tool');
    this.tool = t;
    if (!sameShape) this.rot = 0;
    this.stroke.stop();
    this.reclassLeft.clear();
    this.dragStart = null;
    this.dragTrail = [];
    this.groundCross = 'over';
    this.groundAuto = null;
    this.routeStart = null;
    this.routeSeen = null;
    this.groundSeen = '';
    this.digSeen = '';
    if (t.kind === 'drill' && this.rampMode) this.setRampMode(false);
    this.followDrill(t);
    this.followWays();
    this.clearGhost();
    this.dropPlacing();
    if (t.kind !== 'none') this.select(null);
    this.onToolChanged?.(t);
  }

  /**
   * Does the tool in hand go three ways: a line's straight? Not with the Drill, which digs its own
   * way.
   */
  get offersWays() {
    const t = this.tool;
    return !this.drilling && t.kind === 'track' && hasWays(t.item);
  }

  /** Can Demolish be told to take what runs below? */
  private get offersBelow() {
    return this.tool.kind === 'remove';
  }

  /** The way the line in hand is laid. */
  get way(): Way {
    if (!this.offersWays) return 'ground';
    return this.ways.get((this.tool as { item: TrackItem }).item.cls) ?? 'ground';
  }

  /** What the tool offers of the ways and what is chosen, for the toolbar. */
  get wayChoice(): WayChoice {
    if (this.offersWays) return { offered: 'line', way: this.way };
    if (this.offersBelow)
      return { offered: 'demolish', way: this.demolishBelow ? 'under' : 'ground' };
    return { offered: null, way: 'ground' };
  }

  /** Is what runs below to be seen: with "Tunnel" chosen, or tunnels in the drag under way? */
  get below() {
    return this.wayChoice.way === 'under' || this.groundAuto === 'under';
  }

  /** Choose the way; a drag under way goes on and is planned anew. */
  setWay(way: Way) {
    if (this.offersBelow) this.demolishBelow = way === 'under';
    else if (this.offersWays) {
      if (way === this.way) return;
      this.ways.set((this.tool as { item: TrackItem }).item.cls, way);
      if (this.routeStart) this.endRoute();
    } else return;
    this.groundCross = 'over';
    this.groundAuto = null;
    this.borePreview = null;
    this.stretchPreviews = NO_STRETCH;
    this.boreTargeted = null;
    this.onWays?.(this.wayChoice);
  }

  /**
   * The key B: round the ways, Demolish's "Tunnel" on and off. In a ground drag that has put
   * bridges in by itself it first makes those tunnels.
   */
  private pressWays() {
    if (this.offersBelow) this.setWay(this.demolishBelow ? 'ground' : 'under');
    else if (
      this.way === 'ground' &&
      (this.dragStart || this.routeStart) &&
      this.groundAuto === 'over'
    )
      this.groundCross = 'under';
    else if (this.offersWays) this.setWay(WAYS[(WAYS.indexOf(this.way) + 1) % WAYS.length]);
  }

  private followWays() {
    if (this.tool.kind !== 'remove') this.demolishBelow = false;
    this.onWays?.(this.wayChoice);
  }

  /**
   * The tile the pointer is on. A bridge's deck stands over its tile on the screen, so the pointer
   * is on it where the ground under a point that much lower is that tile: the deck's own row then
   * (the ramps are on the ground's), the highest deck first. Elsewhere `t`, the ground's.
   */
  private pointed(t: Tile): Tile {
    const { map, track } = this.builder,
      inp = this.input,
      /** the tile under the pointer's place moved down by so many px, asked once a height */
      lowered = new Map<number, Tile>();
    let best: Tile | null = null,
      top = 0;
    for (const bore of this.builder.bores) {
      if (bore.way !== 'over') continue;
      const off = offsetOf(levelOfStretch(bore));
      for (const at of boreColumns(bore).flat()) {
        const height = bridgeLevel(map, bore, at.x, at.y) - levelAt(map, at.x, at.y),
          px = Math.round(height * this.world.levelPx * this.world.root.scale.y);
        if (px <= 0 || height <= top) continue;
        let hit = lowered.get(px);
        if (!hit) {
          hit = this.tileUnderMouse({ x: inp.mouseX, y: inp.mouseY + px });
          lowered.set(px, hit);
        }
        if (hit.x !== at.x || hit.y !== at.y) continue;
        const deck = track.get(at.x, at.y + off)?.bore === 'over';
        best = { x: at.x, y: deck ? at.y + off : at.y };
        top = height;
      }
    }
    return best ?? t;
  }

  /**
   * The stretch a use of Demolish on (x, y) would take: on a deck or a ramp that one, and with
   * "Tunnel" on a tunnel by any of its tiles.
   */
  private boreTarget(x: number, y: number): Bore | undefined {
    if (isOff(y)) return this.builder.boreAt(x, y);
    if (this.outOfReach(x, y)) return undefined;
    if (this.tool.kind === 'remove' && this.demolishBelow) {
      const under = this.builder.boreAt(x, y + BELOW);
      if (under) return under;
    }
    return this.builder.track.get(x, y)?.bore ? this.builder.boreAt(x, y) : undefined;
  }

  /** How many px the deck or ramp of a bridge stands over the ground on (x, y). */
  private liftAt(bore: Pick<Bore, 'way' | 'path' | 'ramp' | 'rise' | 'cls'>, x: number, y: number) {
    // a drag too short for its two ramps lies on the ground
    if (bore.way !== 'over' || bore.path.length < 2 * rampOf(bore)) return 0;
    const height =
      bridgeLevel(this.builder.map, bore as Bore, x, y) - levelAt(this.builder.map, x, y);
    return height * this.world.levelPx;
  }

  selectBore(b: Bore | null) {
    this.selectedBore = b;
  }

  /** Move the Drill's floor by `dir`, held to 0..MAX_FLOOR. */
  stepDrillFloor(dir: 1 | -1) {
    const f = Math.max(0, Math.min(MAX_FLOOR, this.drillFloor + dir));
    if (f === this.drillFloor) return;
    this.drillFloor = f;
    this.digSeen = '';
    this.onDrillFloor?.(f);
  }

  /** Switch the Drill between rooms and ramps. */
  setRampMode(on: boolean) {
    if (on === this.rampMode) return;
    this.rampMode = on;
    this.dragStart = null;
    this.digSeen = '';
    this.endDigLook();
    this.status('');
    this.onRampMode?.(on);
  }

  /** The Drill goes on with its tool and off with any tool it does not stay on for. */
  private followDrill(t: Tool) {
    const on = t.kind === 'drill' || (this.drilling && worksInside(t));
    if (on || this.drilling) this.world.setGlass(on);
    this.drilling = on;
    this.builder.insideMode = on;
  }

  /**
   * The tile the tool in hand places on, for the harvest layer (`HarvestHighlight.follow`'s
   * `placing`): a locked placing tooltip's tile, else `hover`.
   */
  placingAt(hover: Tile | null): Tile | null {
    return this.placingHeld ?? hover;
  }

  /** This frame's Escape is spent: it closed the tooltips, so the tool and the selection stay. */
  takeEscape() {
    this.escapeSpent = true;
  }

  select(s: Station | null) {
    if (s) this.selectBuilding(null);
    this.selected = s;
    this.selectSprite.visible = !!s;
    if (s) {
      const p = this.world.surfacePoint(s.x, s.y);
      this.selectSprite.position.set(p.x, p.y);
    }
    this.onSelect?.(s);
  }

  private clearGhost() {
    for (const g of this.reachGhosts) g.visible = false;
    for (const g of this.doorMarks) g.visible = false;
    this.hideFootMarks();
    this.doorSeen = '';
    if (this.ghost) {
      this.ghost.destroy();
      this.ghost = null;
    }
    for (const g of this.lineGhosts) g.destroy();
    this.lineGhosts = [];
    this.ghostDiamond.visible = false;
    this.world.wireGhost?.([], 'catenary');
    this.world.setOverpassGhost?.('', [], [], () => new Map());
    this.dropBridgeGhost();
  }

  /**
   * The note beside the cursor: a line's or a route's price, or why it is refused (`note`). Told
   * once a frame, null when the frame has none.
   */
  onNote: ((text: string | null, bad: boolean, x: number, y: number) => void) | null = null;
  /** The switch that would swing its leg to the one held, as `showGhosts` lists tiles. */
  private joined: { x: number; y: number; frame: string | null }[] = [];
  private noteNow: { text: string; bad: boolean } | null = null;
  /** the arrows this frame draws over the ghosts (`DirMarks`); none by default */
  private marks: MarkPolygon[] = [];
  /** a soft word to the player that is no refusal: the game shows it as a toast */
  onTip: ((text: string) => void) | null = null;
  private note(text: string | undefined, bad: boolean) {
    this.noteNow = text ? { text, bad } : null;
  }

  /** Called every frame while the RTS view is active and the pointer is not over UI. */
  update(active: boolean) {
    this.noteNow = null;
    this.marks = [];
    this.joined = [];
    try {
      this.frame(active);
    } finally {
      this.world.previewTrack?.(this.joined, OK_TINT);
      this.world.dirMarks?.set(this.marks);
      const n = this.noteNow as { text: string; bad: boolean } | null;
      this.onNote?.(n?.text ?? null, n?.bad ?? false, this.input.mouseX, this.input.mouseY);
    }
  }

  /**
   * The tile the pointer stood on when the button went down. A flick that presses, moves and lets
   * go inside one frame has left that tile by the time the frame runs, so the press is read at the
   * place `Input` kept for it, not at the pointer now.
   */
  private pressTile(now: Tile): Tile {
    const p = this.input.pressAt;
    return p ? this.tileUnderMouse(p) : now;
  }

  private frame(active: boolean) {
    this.placement = null;
    this.run = null;
    this.borePreview = null;
    this.stretchPreviews = NO_STRETCH;
    this.boreTargeted = null;
    const inp = this.input;
    const t = this.tileUnderMouse();
    const inMap = inBounds(this.builder.map, t.x, t.y);
    this.hoverStation = inMap ? (this.builder.stationAt(t.x, t.y) ?? null) : null;
    this.hoverBuilding = inMap ? (this.builder.buildingAt(t.x, t.y) ?? null) : null;
    const escape = inp.wasPressed('Escape') && !this.escapeSpent;
    this.escapeSpent = false;
    if (escape) {
      // a line being dragged, or a route waiting for its second click, is dropped alone: the tool
      // stays in hand
      if (this.tool.kind === 'track' && this.routeStart) this.endRoute();
      else if (this.tool.kind === 'track' && this.dragTrail.length && this.dragStart)
        this.endLineDrag();
      else if (this.tool.kind !== 'none') this.setTool({ kind: 'none' });
      else this.select(null);
    }
    // track, decor, stations and works turn; anything else keeps its rotation
    // (once a held track drag has set off, R turns the run instead: `updateTrackTool`)
    const turningDrag =
      this.tool.kind === 'track' && this.dragStart && this.dragAxis && inp.buttons.has(0);
    // a fuel building, and a depot with track at some of its sides, turn among the sides that
    // face track (`updateDecorTool`, `updateStationTool`); with none R turns the depot by hand
    const facing =
      (this.tool.kind === 'decor' && decorDef(this.tool.defId).facesTrack) ||
      (this.tool.kind === 'station' &&
        inMap &&
        turnsStation(stationDef(this.tool.defId)) &&
        this.builder.stationFacingRots(this.tool.defId, t.x, t.y).length > 0);
    if (inp.wasPressed('KeyR') && this.turns() && !turningDrag && !facing)
      this.rot = nextToolRotation(this.tool, this.rot);
    if (inp.wasPressed('KeyB')) this.pressWays();
    if (this.tool.kind === 'drill') {
      if (inp.wasPressed('BracketLeft')) this.stepDrillFloor(-1);
      if (inp.wasPressed('BracketRight')) this.stepDrillFloor(1);
    }
    if (inp.wasPressed('Delete') && inMap && active) {
      const on = this.pointed(t);
      this.removeAt(on.x, on.y);
    }
    this.updatePlacing(active, t, inMap);
    if (!active) {
      // over a panel or outside the field: a stroke does not carry on to where the cursor returns,
      // and a drag let go there is dropped
      this.stroke.stop();
      if (this.dragStart && !inp.buttons.has(0)) {
        this.dragStart = null;
        this.dragAxis = null;
      }
      // the marks go with `clearGhostVisibility`; the Drill's preview stands in the glass
      if (this.digSeen) this.endDigLook();
      this.clearGhostVisibility(false);
      // the track tool's note describes the tile under the pointer: over a panel it goes (#777)
      if (this.tool.kind === 'track') this.status('');
      return;
    }
    this.clearGhostVisibility(true);
    this.overpassSeen = false;
    // a route waiting for its second click shows where it starts: a marked tile, the route's own
    if (this.routeStart && this.tool.kind === 'track')
      this.marks.push({
        pts: diamondPolygon(this.spotOf(this.routeStart.x, this.routeStart.y), 0.7),
        color: ROUTE_START,
        alpha: 0.55,
      });
    // right click: remove if something is there, else cancel the tool
    for (const c of inp.clicks) {
      if (c.button === 2) {
        // a route waiting for its second click is dropped, and nothing under the cursor removed
        if (this.routeStart) {
          this.endRoute();
          continue;
        }
        const ct = this.tileUnderMouse();
        if (this.lowerClick(ct)) continue;
        // a stretch with a train in it stays, and the tool with it
        if (this.refusedBore(ct)) continue;
        if (!this.removeAt(ct.x, ct.y) && this.tool.kind !== 'none') this.setTool({ kind: 'none' });
        else if (this.tool.kind === 'none') this.select(null);
      }
    }
    // the Bridge tool's mesh ghost lives only while the Bridge tool is over the map
    if (
      !inMap ||
      this.tool.kind !== 'building' ||
      !buildingDef((this.tool as { defId: string }).defId).bridge
    )
      this.dropBridgeGhost();
    switch (this.tool.kind) {
      case 'track':
        this.updateTrackTool(t, inMap);
        break;
      case 'station':
        this.updateStationTool(t, inMap);
        break;
      case 'supply':
        this.updateSupplyTool(t, inMap);
        break;
      case 'decor':
        this.updateDecorTool(t, inMap);
        break;
      case 'building':
        this.updateBuildingTool(t, inMap);
        break;
      case 'remove':
        this.updateRemoveTool(t, inMap);
        break;
      case 'reclass':
        this.updateReclassTool(t, inMap);
        break;
      case 'repair':
        this.updateRepairTool(t, inMap);
        break;
      case 'road':
        this.updateRoadTool(t, inMap);
        break;
      case 'ground':
        this.updateGroundTool(t, inMap);
        break;
      case 'drill':
        this.updateDrillTool(t, inMap);
        break;
      case 'terrain':
        this.updateTerrainTool(t, inMap);
        break;
      default:
        this.updateSelectTool(t, inMap);
    }
    if (!this.overpassSeen) this.world.setOverpassGhost?.('', [], [], () => new Map());
  }

  private clearGhostVisibility(v: boolean) {
    if (!v) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      for (const g of this.lineGhosts) g.visible = false;
      for (const g of this.reachGhosts) g.visible = false;
      for (const g of this.doorMarks) g.visible = false;
      this.world.wireGhost?.([], 'catenary');
      this.world.setOverpassGhost?.('', [], [], () => new Map());
      this.dropBridgeGhost();
    }
  }
  /**
   * Faint diamonds on every tile within `r` of the cursor (what a service or pole would cover);
   * with `w` and `h`, within `r` of the footprint of that size that stands there.
   */
  private showReach(t: { x: number; y: number }, r: number, w = 1, h = 1) {
    const need = r > 0 ? (2 * r + w) * (2 * r + h) - w * h : 0;
    while (this.reachGhosts.length < need) {
      const g = this.world.makeOverlaySprite('terrain/select');
      g.alpha = 0.35;
      this.reachGhosts.push(g);
    }
    let k = 0;
    for (let dy = -r; dy < r + h && need; dy++)
      for (let dx = -r; dx < r + w; dx++) {
        if (dx >= 0 && dx < w && dy >= 0 && dy < h) continue;
        const g = this.reachGhosts[k++];
        const x = t.x + dx;
        const y = t.y + dy;
        if (!inBounds(this.builder.map, x, y)) {
          g.visible = false;
          continue;
        }
        const p = this.world.surfacePoint(x, y);
        g.position.set(p.x, p.y);
        g.visible = true;
      }
    for (; k < this.reachGhosts.length; k++) this.reachGhosts[k].visible = false;
  }

  private ensureGhost(frame: string): Sprite {
    if (!this.ghost) {
      this.ghost = this.world.makeOverlaySprite(frame);
      this.ghost.alpha = 0.75;
    } else this.world.setSpriteFrame(this.ghost, frame);
    this.ghost.visible = true;
    return this.ghost;
  }

  /** Where the tool in hand shows a tile: with the Drill on, on the floor it picks on. */
  private spotOf(x: number, y: number) {
    return this.drilling ? this.world.floorPoint(x, y) : this.world.surfacePoint(x, y);
  }

  private placeGhostAt(g: Sprite, x: number, y: number, ok: boolean) {
    const p = this.spotOf(x, y);
    g.position.set(p.x, p.y);
    g.tint = ok ? OK_TINT : BAD_TINT;
    g.visible = true;
  }

  private bridgeGhostKey = '';
  /** how many tracks the Bridge tool lays side by side */
  private lanes = 1;
  /**
   * The bridges the tool would lay, drawn as they will stand with the straight that goes on each.
   * False where the world draws no such bridge: the caller shows its own ghosts then.
   */
  private showBridgeGhost(
    decks: readonly GhostDeck[],
    ok: (i: number) => boolean,
    pieces: readonly LinePiece[] = [],
  ): boolean {
    const oks = decks.map((_, i) => ok(i));
    const key = JSON.stringify([
      decks,
      oks,
      this.builder.track.version,
      this.builder.buildings.size,
    ]);
    if (key === this.bridgeGhostKey) return true;
    const drawn = this.world.setBridgeGhost(
      bridgeGhostTiles(this.builder, decks, pieces),
      (i) => (oks[i] ? BRIDGE_OK_TINT : BAD_TINT),
      decks.map((d) => d.rail),
    );
    this.bridgeGhostKey = drawn ? key : '';
    return drawn;
  }
  private dropBridgeGhost() {
    if (!this.bridgeGhostKey) return;
    this.world.clearBridgeGhost();
    this.bridgeGhostKey = '';
  }

  /**
   * The ghost of a thing that will be drawn as `pic` (`placedPicture.ts`): the picture, size and
   * anchor `setStructure` gives it, on the spot it gives it, tinted by whether it may stand there.
   */
  private ghostOfPicture(pic: Picture, ok: boolean): Sprite {
    const g = this.ensureGhost(pic.frame);
    this.placeGhostAt(g, pic.x, pic.y, ok);
    g.position.set(g.position.x + pic.dx, g.position.y + pic.dy);
    return g;
  }

  /** Is (x, y) a stretch Demolish may not take now? It says why. */
  private refusedBore(t: Tile): boolean {
    const bore = this.boreTarget(t.x, t.y),
      why = bore && this.builder.boreHeld(bore);
    if (!why) return false;
    this.status(why);
    this.onTip?.(why);
    return true;
  }

  /**
   * "Bridge" or "Tunnel": press and drag, let go to build the whole stretch (`planBore`). The ramps
   * come by themselves at both ends; the status line has the price and the length, or why it cannot
   * be, with the tile that says so marked.
   */
  private updateBoreTool(t: Tile, inMap: boolean, item: TrackItem, way: 'over' | 'under') {
    const inp = this.input,
      pt = this.pressTile(t);
    if (this.ghost) this.ghost.visible = false;
    if (inp.buttonPressed.has(0) && inBounds(this.builder.map, pt.x, pt.y)) {
      this.dragStart = { x: pt.x, y: pt.y };
      this.dragTrail = [{ x: pt.x, y: pt.y }];
    }
    const released = inp.buttonReleased.has(0);
    if (this.dragStart && (inp.buttons.has(0) || released)) {
      if (inMap) this.dragTrail = extendTrail(this.dragTrail, t);
      const trail = settleTrail(this.dragTrail),
        plan = planBore(this.builder, trail, item.cls, way);
      this.ghostDiamond.visible = false;
      if (released) {
        this.endLineDrag();
        if (plan.ok) {
          this.act(() => this.builder.placeBore(plan.path, plan.cls, plan.way));
          this.status('');
        } else {
          this.status(plan.reason ?? '');
          if (plan.reason) this.onTip?.(plan.reason);
        }
        return;
      }
      this.borePreview = plan;
      this.showBoreGhosts(plan, trail);
      const tell = way === 'over' ? STR.build.bridgeStatus : STR.build.tunnelStatus,
        text = plan.ok ? tell(costRich(plan.cost), plan.tiles, plan.off) : (plan.reason ?? '');
      this.status([text, STR.build.lineEscape].join('   '));
      this.note(plan.ok ? lineCost(plan.cost) : plan.reason, !plan.ok);
      return;
    }
    this.dragStart = null;
    for (const g of this.lineGhosts) g.visible = false;
    if (!inMap) {
      this.ghostDiamond.visible = false;
      this.status('');
      return;
    }
    this.world.setSpriteFrame(this.ghostDiamond, 'terrain/ghost_ok');
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    const hover = way === 'over' ? STR.build.bridgeHover : STR.build.tunnelHover;
    this.status(hover(leastRamp(item.cls, way) * 2 + 1));
  }

  /** A stretch's pieces as ghosts, tile by tile, a bridge's at the height of its bed. */
  private stretchGhosts(bore: Pick<Bore, 'cls' | 'way' | 'path' | 'ramp' | 'rise'>): GhostTile[] {
    return boreColumns(bore).flatMap((tiles, i) =>
      tiles.map((at, m) => {
        const [, , rot, kind] = bore.path[i];
        const frame = `track/${itemKey({ kind, cls: bore.cls })}_${rot}`;
        return {
          ...at,
          frame: tiles.length > 1 ? `${frame}_m${m}` : frame,
          lift: this.liftAt(bore, at.x, at.y),
        };
      }),
    );
  }

  /** The drag as plain straights, for a line no plan could be made of. */
  private trailGhosts(trail: readonly Tile[], cls: TrackClass): GhostTile[] {
    return trail.map((p, i) => {
      const n = trail[i + 1] ?? trail[i - 1] ?? p;
      return { x: p.x, y: p.y, frame: `track/straight_${cls}_${n.x !== p.x ? 1 : 0}` };
    });
  }

  /**
   * The stretch a drag plans: green where it can be, red where not. One long enough for its ramps is
   * drawn as it will stand (`BoreView.ghost`): only the tile that is in the way is marked then.
   */
  private showBoreGhosts(plan: BorePlan, trail: readonly Tile[]) {
    const bad = plan.ok || !plan.at ? [] : [{ ...plan.at, frame: 'terrain/ghost_bad' }],
      whole = plan.path.length >= rampOf(plan) * 2 + 1;
    if (whole) {
      this.stretchPreviews = { of: [plan], ok: plan.ok };
      this.showGhosts(bad, plan.ok);
      if (bad.length) this.lineGhosts[0].tint = 0xffffff;
      return;
    }
    const marks = plan.path.length ? this.stretchGhosts(plan) : this.trailGhosts(trail, plan.cls);
    this.showGhosts([...marks, ...bad], plan.ok, false);
  }

  /**
   * A ground drag that puts stretches in by itself (`planGround`), or has no room for them: shown
   * while dragged, and on release the whole drag built as one step, or nothing.
   */
  private updateAutoStretch(plan: GroundPlan, trail: readonly Tile[], released: boolean) {
    if (!released) return this.showAuto(plan, trail, STR.build.lineEscape);
    this.endLineDrag();
    if (plan.ok) {
      this.act(() => layGround(this.builder, plan));
      this.status('');
    } else {
      this.status(plan.reason ?? '');
      if (plan.reason) this.onTip?.(plan.reason);
    }
  }

  /** The ghosts, price and words of such a drag, or of a route that lays the same. */
  private showAuto(plan: GroundPlan, trail: readonly Tile[], escape: string) {
    const cls = plan.cls,
      cross = this.groundCross;
    if (this.ghost) this.ghost.visible = false;
    this.groundAuto = plan.stretches.length ? cross : null;
    const n = plan.stretches.length,
      first = plan.stretches[0];
    if (!n) {
      const bad = plan.at ? [{ ...plan.at, frame: 'terrain/ghost_bad' }] : [];
      this.showGhosts([...this.trailGhosts(trail, cls), ...bad], false, false);
      const why = plan.at ? STR.build.atTile(plan.reason ?? '', plan.at.x, plan.at.y) : plan.reason;
      this.status([why, escape].join('   '));
      this.note(plan.reason, true);
      return;
    }
    // the stretches are drawn as they will stand (`BoreView.ghost`)
    this.stretchPreviews = {
      of: plan.stretches.map((s) => ({ ...s, cls, wet: [] })),
      ok: plan.ok,
    };
    if (cross === 'under')
      this.borePreview = {
        cls,
        way: 'under',
        path: first.path,
        ramp: first.ramp,
        ok: plan.ok,
        cost: first.cost,
        wet: [],
        tiles: first.path.length,
        off: first.path.length - 2 * first.ramp,
      };
    const ground = plan.ground.flatMap((p) =>
      p.kind === 'track' ? [{ x: p.x, y: p.y, frame: `track/${itemKey(p.item)}_${p.rot}` }] : [],
    );
    this.showGhosts(ground, plan.ok, false);
    this.note(plan.ok ? lineCost(plan.cost) : plan.reason, !plan.ok);
    this.status(
      [
        lineCost(plan.cost),
        cross === 'over' ? STR.build.autoBridges(n) : STR.build.autoTunnels(n),
        cross === 'over' ? STR.build.tunnelInstead : STR.build.bridgeWhole,
        plan.ok ? '' : plan.reason,
        escape,
      ]
        .filter(Boolean)
        .join('   '),
    );
  }

  private updateTrackTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'track'; item: TrackItem };
    const item = tool.item;
    const inp = this.input;
    const way = this.way;
    if (way !== 'ground') return this.updateBoreTool(t, inMap, item, way);
    // drag-laying straights
    if (item.kind === 'straight' || item.kind === 'bridge') {
      if (item.kind === 'straight' && this.updateLineDrag(t, inMap, item)) return;
      if (item.kind === 'straight' && this.routeStart) {
        if (inMap && this.drilling) this.showDrillRoute(t, item);
        else if (inMap) this.showRoute(this.routeTo(t, item), t, item);
        else for (const g of this.lineGhosts) g.visible = false;
        return;
      }
      const pt = this.pressTile(t);
      if (
        item.kind === 'bridge' &&
        inp.buttonPressed.has(0) &&
        inBounds(this.builder.map, pt.x, pt.y)
      ) {
        this.dragStart = { x: pt.x, y: pt.y };
        this.dragAxis = null;
      }
      if (this.dragStart && inp.buttons.has(0)) {
        const a = this.dragStart;
        // before the drag sets off, R turned the tool (`update`); after, it swaps the legs
        const setOff = this.dragAxis;
        this.dragAxis ??= setOffAxis(a, t);
        if (inp.wasPressed('KeyR') && setOff) this.dragAxis = setOff === 'x' ? 'y' : 'x';
        const line = this.runTiles(a, t, item);
        const plan = planRun(this.builder, line, item);
        this.showRunGhosts(plan);
        this.run = line.length > 1 ? plan : null;
        this.status(
          line.length > 1 ? this.runStatus(plan, item) : this.pieceStatus(t, item, plan.steps[0]),
        );
        return;
      }
      if (this.dragStart && inp.buttonReleased.has(0)) {
        const line = this.runTiles(this.dragStart, t, item);
        this.dragStart = null;
        this.dragAxis = null;
        for (const g of this.lineGhosts) g.destroy();
        this.lineGhosts = [];
        this.act(() => layRun(this.builder, planRun(this.builder, line, item)));
        this.status('');
        return;
      }
    } else {
      for (const c of inp.clicks)
        if (c.button === 0 && inMap) {
          const snap = this.snapped(t, item);
          if (snap) {
            this.act(() => this.builder.placeLine(snap.laid));
            continue;
          }
          const waits = this.waitsForPartner(t, item);
          const bridged = this.bridgedPiece(t.x, t.y, item, this.rot);
          const placed = this.act(() =>
            bridged
              ? this.builder.placeLine(bridged.pieces)
              : this.builder.placeTrack(t.x, t.y, item, this.rot),
          );
          // a piece that touches no track is no mistake, but the player should know it stands alone
          if (placed && !this.touchesTrack(t, item)) this.onTip?.(STR.build.pieceAlone);
          else if (placed && waits) this.onTip?.(STR.build.switchWaits);
        }
    }
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      for (const g of this.lineGhosts) g.visible = false;
      // the pointer left the map: the last tile's status does not stay (#777)
      this.status('');
      return;
    }
    // a switch held near an end it could join shows where it would join it
    const snap = this.snapped(t, item);
    if (snap) {
      this.showDecks(
        withBridges(this.builder, snap.pieces).decks.map((d) => ({ ...d, rail: null })),
        () => snap.check.ok,
      );
      return this.showSwitchSnap(snap, item);
    }
    // a straight over a line across it previews the crossing it would lay there
    const step =
      item.kind === 'straight'
        ? planRun(this.builder, [{ ...t, rot: this.rot }], item).steps[0]
        : null;
    const shown = step?.crossing ? step.item : item,
      rot = step?.crossing ? step.rot : this.rot;
    const bridged = step?.crossing ? null : this.bridgedPiece(t.x, t.y, item, this.rot);
    const check = bridged?.check ?? step ?? this.builder.checkTrack(t.x, t.y, item, this.rot);
    this.placement = { check, at: t };
    this.showDecks(
      (bridged?.decks ?? []).map((d) => ({ ...d, rail: null })),
      () => check.ok,
    );
    const key = itemKey(shown);
    if (isUnitKind(item.kind, item.cls)) {
      // one ghost per footprint tile
      if (this.ghost) this.ghost.visible = false;
      this.showGhosts(this.unitGhosts(t.x, t.y, item, this.rot, check.ok), check.ok);
    } else {
      for (const g of this.lineGhosts) g.visible = false;
      const g = this.ensureGhost(`track/${key}_${rot}`);
      this.placeGhostAt(g, t.x, t.y, check.ok);
      if (item.kind !== 'straight' && item.kind !== 'bridge') this.showOpenEnds(t, item);
      const existing = this.builder.track.get(t.x, t.y);
      if (check.ok && existing && !step?.stands) g.tint = REPLACE_TINT;
      this.showOverpass([{ x: t.x, y: t.y, frame: `track/${key}_${rot}` }], [g]);
    }
    this.world.setSpriteFrame(
      this.ghostDiamond,
      check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    this.status(
      this.pieceStatus(
        t,
        item,
        bridged ? { ...bridged.check, x: t.x, y: t.y, item, rot } : (step ?? undefined),
      ),
    );
  }
  /**
   * The ghost of the bridge a line of track brings with it. Gives the pieces whose rail that ghost
   * carries, so they get none of their own; none where the world draws no such bridge.
   */
  private showDecks(
    decks: readonly (GhostDeck & { owner: number })[],
    ok: (i: number) => boolean,
  ): Set<number> {
    if (!decks.length) {
      this.dropBridgeGhost();
      return new Set();
    }
    const shown = decks.map(({ x, y, defId, rail }) => ({ x, y, defId, rail }));
    if (!this.showBridgeGhost(shown, ok)) return new Set();
    return new Set(decks.filter((d) => d.rail).map((d) => d.owner));
  }
  /** One piece of track over water with the platforms it brings, or null where it needs none. */
  private bridgedPiece(x: number, y: number, item: TrackItem, rot: number) {
    if (this.drilling || item.kind === 'bridge') return null;
    const line = withBridges(this.builder, [{ kind: 'track', x, y, item, rot }]);
    return line.decks.length ? { ...line, check: this.builder.checkLine(line.pieces) } : null;
  }

  /** The join a switch held on `t` would make, on its own bridge where it is over water. */
  private snapped(t: Tile, item: TrackItem) {
    return snapSwitch(this.builder, t.x, t.y, item, this.rot, (pieces) =>
      this.drilling ? pieces : withBridges(this.builder, pieces).pieces,
    );
  }

  /** The ghost, price and status line of a switch at the join it snapped to, straights and all. */
  private showSwitchSnap(snap: SwitchSnap, item: TrackItem) {
    const { x, y, check, pieces } = snap;
    this.placement = { check, at: { x, y } };
    if (this.ghost) this.ghost.visible = false;
    this.showGhosts(
      pieces.flatMap((p) => {
        if (isUnitKind(p.item.kind, p.item.cls))
          return this.unitGhosts(p.x, p.y, p.item, p.rot, check.ok);
        return [{ x: p.x, y: p.y, frame: `track/${itemKey(p.item)}_${p.rot}` }];
      }),
      check.ok,
    );
    const straights = pieces.length - 1;
    const price = straights
      ? STR.build.lineTotal(
          `${STR.build.runPieces(1, pieceName(item.kind))} + ${STR.build.runPieces(straights, pieceName('straight'))}`,
          lineCost(check.cost),
        )
      : STR.build.cost(costRich(check.cost));
    if (straights) this.note(check.ok ? lineCost(check.cost) : placementReason(check), !check.ok);
    this.status(
      [check.ok ? price : (placementReason(check) ?? ''), STR.build.rotate]
        .filter(Boolean)
        .join('   '),
    );
  }

  /**
   * The ghosts of a wide piece, one per footprint tile. A switch that can stand there shows in the
   * form it would take, and where it would run into a switch that faces it, that one swings its leg
   * to it as well (`joined`). Beside a close line it shows in its narrow block, and the switch it
   * faces without the tiles it would give up.
   */
  private unitGhosts(x: number, y: number, item: TrackItem, rot: number, ok: boolean) {
    const { track } = this.builder;
    const frames = (ax: number, ay: number, r: number, form?: SwitchForm) =>
      footprintOf(ax, ay, item.kind, r, item.cls, form).map((f, m) => ({
        x: f.x,
        y: f.y,
        frame: `track/${itemKey(item)}_${r}${formTag(form)}_m${m}`,
      }));
    if (item.kind !== 'switch') return frames(x, y, rot);
    // drawn when first asked for: by the time the player finds the place they are in
    const n = CLASS_N[item.cls];
    for (const span of joinSpans(n))
      if (span >= n) this.world.askJoin?.({ line: item.cls, rot, span });
    const drawn = (g: { x: number; y: number; frame: string }) => ({
      ...g,
      frame: this.world.drawnTrack?.(g.frame) ?? g.frame,
    });
    const site = track.switchPlace(x, y, rot, item.cls);
    if (isNear(n, site.form)) {
      const partner = ok ? track.nearPartner(x, y, rot, item.cls) : null;
      if (partner)
        this.joined = [
          ...this.builder.freedBy(x, y, item, rot).map((t) => ({ ...t, frame: null })),
          ...frames(partner.other.x, partner.other.y, partner.other.rot, partner.form).map(drawn),
        ];
      return frames(site.x, site.y, rot, site.form).map(drawn);
    }
    if (!ok) return frames(x, y, rot);
    const other = track.joinAt(x, y, rot, item.cls);
    if (other) this.joined = frames(other.x, other.y, other.rot, other.form);
    return frames(x, y, rot, track.formFor(x, y, rot, item.cls)).map(drawn);
  }

  /** Would a switch laid here stand beside a close line, with no switch there to join yet? */
  private waitsForPartner(t: Tile, item: TrackItem): boolean {
    const { track } = this.builder;
    if (item.kind !== 'switch' || track.nearPartner(t.x, t.y, this.rot, item.cls)) return false;
    return isNear(CLASS_N[item.cls], track.switchPlace(t.x, t.y, this.rot, item.cls).form);
  }

  /** The tiles around a piece's footprint that hold track: what it would join, or does. */
  private touchesTrack(t: Tile, item: TrackItem): boolean {
    const own = footprintOf(t.x, t.y, item.kind, this.rot, item.cls);
    const mine = new Set(own.map((f) => `${f.x},${f.y}`));
    return own.some((f) =>
      DIRS.some((d) => {
        const x = f.x + DIR_DX[d],
          y = f.y + DIR_DY[d];
        return !mine.has(`${x},${y}`) && this.builder.track.has(x, y);
      }),
    );
  }

  /**
   * The open ends of a curve or a switch about to be laid: an arrow out of each edge its rails
   * leave by, green where the track beside it opens to meet it, amber where nothing does yet.
   */
  private showOpenEnds(t: Tile, item: TrackItem) {
    if (isUnitKind(item.kind, item.cls)) return;
    const ends = new Set<Dir>();
    for (const [a, b] of pieceLinks(item.kind, this.rot)) {
      ends.add(a);
      ends.add(b);
    }
    const c = this.spotOf(t.x, t.y);
    for (const d of ends) {
      const joined = this.builder.track.opensTo(t.x + DIR_DX[d], t.y + DIR_DY[d], opposite(d));
      this.marks.push({
        pts: arrowPolygon(edgeMiddle(c, d), d, 22, 4),
        color: joined ? 0x7ac06a : 0xe8aa48,
      });
    }
  }

  /** The status line for one piece; `step` is a straight's tile as a run would lay it. */
  private pieceStatus(t: { x: number; y: number }, item: TrackItem, step?: RunStep) {
    const check = step ?? this.builder.checkTrack(t.x, t.y, item, this.rot);
    const existing = this.builder.track.get(t.x, t.y);
    const replacing = !!existing && check.ok && !step?.crossing;
    const parts = [
      step?.stands
        ? STR.build.standsAlready
        : check.ok
          ? replacing
            ? STR.build.replace(pieceName(existing!.kind), costRich(check.cost))
            : STR.build.cost(costRich(check.cost))
          : (placementReason(check) ?? ''),
      step?.crossing && check.ok && !step.stands ? STR.build.autoCrossings(1) : '',
      STR.build.rotate,
    ];
    if (item.kind === 'straight' || item.kind === 'bridge') parts.push(STR.build.dragHint);
    return parts.filter(Boolean).join('   ');
  }

  /**
   * A straight's drag: the tiles the cursor passes become waypoints (`extendTrail`), `planLine`
   * makes them a line with the class's curve at each turn, and `checkLine` prices and judges it as
   * a whole; release lays it in one go (`placeLine`), or nothing. Escape drops it (`update`).
   * True while a drag is under way or has just ended, so the hover ghost stays out of it.
   */
  private updateLineDrag(t: Tile, inMap: boolean, item: TrackItem): boolean {
    const inp = this.input;
    const pt = this.pressTile(t);
    if (inp.buttonPressed.has(0) && inBounds(this.builder.map, pt.x, pt.y)) {
      this.dragStart = { x: pt.x, y: pt.y };
      this.dragTrail = [{ x: pt.x, y: pt.y }];
      this.groundCross = 'over';
      this.groundAuto = null;
    }
    if (!this.dragStart) return false;
    const released = inp.buttonReleased.has(0);
    if (!inp.buttons.has(0) && !released) return false;
    if (inMap) this.dragTrail = extendTrail(this.dragTrail, t);
    const trail = settleTrail(this.dragTrail);
    const plan = planLine(trail, item.cls);
    let pieces: Extract<LinePiece, { kind: 'track' }>[] = plan.ok
      ? plan.pieces.map((p) => ({
          kind: 'track' as const,
          x: p.x,
          y: p.y,
          item: { kind: p.kind, cls: p.cls },
          // a press let go where it started is one piece at the tool's turn
          rot: trail.length === 1 ? this.rot : p.rot,
        }))
      : [];
    // a press let go on its own tile is a click: the first chooses where a route starts, the second
    // lays it (under the Drill a click stays one piece: a floor has no route)
    // the second click on the tile the first chose is no route: it is that one piece, laid or
    // exchanged for the one in hand, as a click did before routes (the author, 2026-12-09)
    const again =
      !!this.routeStart && this.routeStart.x === trail[0].x && this.routeStart.y === trail[0].y;
    if (again && trail.length === 1 && released) {
      this.endRoute();
      this.endLineDrag();
      const { x, y } = trail[0],
        lies = this.builder.track.get(x, y);
      // a rail of another line keeps the way it runs; one of the same line turns to the tool's
      const rot = lies && lies.kind === 'straight' && lies.cls !== item.cls ? lies.rot : this.rot;
      // a guideway lies on no road: one piece has no room for a bridge's ramps
      const alone =
        this.offersWays && this.builder.roads.has(x, y)
          ? planGround(this.builder, [trail[0]], item.cls)
          : null;
      if (alone?.crosses) {
        this.status(alone.reason ?? '');
        return true;
      }
      const bridged = this.bridgedPiece(x, y, item, rot),
        check = bridged?.check ?? this.builder.checkTrack(x, y, item, rot);
      if (check.ok)
        this.act(() =>
          bridged
            ? this.builder.placeLine(bridged.pieces)
            : this.builder.placeTrack(x, y, item, rot),
        );
      else this.status(placementReason(check) ?? '');
      return true;
    }
    if (trail.length === 1 && this.drilling && !again) {
      if (released) {
        this.endLineDrag();
        if (!this.routeStart) {
          const cls = this.builder.track.get(trail[0].x, trail[0].y)?.cls;
          this.routeStart = { x: trail[0].x, y: trail[0].y, cls };
          this.showDrillRoute(trail[0], item);
          return true;
        }
        const line = this.drillRouteTo(trail[0], item);
        this.endRoute();
        if (line.check.ok) {
          let done = 'none';
          this.act(
            () => (done = this.builder.placeDrillLine(line.pieces, this.drillFloor)) !== 'none',
          );
          if (done === 'noRail') this.status(STR.build.routeTunnelFailed);
          if (done !== 'none') this.rot = line.pieces[0].rot;
        } else this.status(placementReason(line.check) ?? '');
        return true;
      }
      if (this.routeStart) {
        this.showDrillRoute(trail[0], item);
        return true;
      }
    }
    if (trail.length === 1 && !this.drilling && !again) {
      if (released) {
        this.endLineDrag();
        if (!this.routeStart) {
          // a route that sets off from a line that stands carries that line on, whatever is in hand
          const cls = this.builder.track.get(trail[0].x, trail[0].y)?.cls;
          this.routeStart = { x: trail[0].x, y: trail[0].y, cls };
          this.routeSeen = null;
          this.showRoute(this.routeTo(trail[0], item), trail[0], item);
          return true;
        }
        const route = this.planBetween(this.routeStart, trail[0], this.routeStart.cls ?? item.cls);
        this.endRoute();
        if (route?.check.ok) {
          let done = 'none';
          this.act(() => (done = layRoute(this.builder, route)) !== 'none');
          // as after a dragged line: the tool turns to the way the route ends
          const [p, q] = route.path.slice(-2);
          if (done !== 'none' && p && q) this.rot = p.x !== q.x ? 1 : 0;
          // the route is laid: its price and crossing note go with it (#777)
          this.status(done === 'noRail' ? STR.build.routeTunnelFailed : '');
        } else this.status(route ? (placementReason(route.check) ?? '') : STR.build.routeNone);
        return true;
      }
      if (this.routeStart) {
        this.showRoute(this.routeTo(trail[0], item), trail[0], item);
        return true;
      }
    } else if (this.routeStart && !again) this.endRoute();
    // with the Drill on a line digs its own way: cover is dug, the foot is cut, open ground is left
    // a straight over another network's line lays the crossing there (`autoCrossing.ts`); one tile
    // is no line over anything, and the Drill's floors are its own
    const crossed =
      plan.ok && !this.drilling && pieces.length > 1 ? checkCrossed(this.builder, pieces) : null;
    if (crossed) pieces = crossed.pieces;
    // over water the line brings its own bridge
    const bridged = this.drilling ? null : (crossed?.laid ?? withBridges(this.builder, pieces));
    const check = !plan.ok
      ? null
      : !bridged
        ? this.builder.checkDrillLine(pieces, this.drillFloor)
        : (crossed?.check ??
          foldCheck(this.builder.checkLine(bridged.pieces), bridged.owner, pieces.length));
    // where the line may not cross another on the level, the game puts a stretch in, or says why
    // it cannot
    if (this.offersWays && trail.length > 1) {
      const { w } = this.builder.map,
        platforms = new Map(bridged?.decks.map((d) => [d.y * w + d.x, d.defId])),
        auto = planGround(this.builder, trail, item.cls, this.groundCross, platforms);
      if (auto.crosses) {
        this.updateAutoStretch(auto, trail, released);
        return true;
      }
      this.groundAuto = null;
    }
    if (released) {
      this.endLineDrag();
      // the tool turns to the line it has just laid, so the cursor at its end offers the next
      // piece of that line and not a crossing over it
      const end = plan.ok ? plan.pieces[plan.pieces.length - 1] : null;
      if (check?.ok && pieces.length > 1 && end?.kind === 'straight') this.rot = end.rot;
      if (check?.ok && this.drilling) {
        let done = 'none';
        this.act(() => (done = this.builder.placeDrillLine(pieces, this.drillFloor)) !== 'none');
        // the drag is over: its price and crossing note go with it (#777)
        this.status(done === 'noRail' ? STR.build.routeTunnelFailed : '');
      } else if (check?.ok) {
        this.act(() => this.builder.placeLine(bridged?.pieces ?? pieces));
        this.status('');
      } else {
        // a stretch that ends and lays nothing always says why, on the status line and as a toast
        const why =
          (check
            ? placementReason(check)
            : STR.build.lineRefused[plan.ok ? 'empty' : plan.reason]) ||
          STR.build.lineRefused.empty;
        this.status(why);
        this.onTip?.(why);
      }
      return true;
    }
    if (this.ghost) this.ghost.visible = false;
    if (!plan.ok || !check) {
      this.dropBridgeGhost();
      // the path the planner refused, shown red where the cursor has been
      this.showGhosts(
        trail.map((p, i) => {
          const n = trail[i + 1] ?? trail[i - 1] ?? p;
          return { x: p.x, y: p.y, frame: `track/straight_${item.cls}_${n.x !== p.x ? 1 : 0}` };
        }),
        false,
      );
      this.status(
        [STR.build.lineRefused[plan.ok ? 'empty' : plan.reason], STR.build.lineEscape].join('   '),
      );
      this.note(STR.build.lineRefused[plan.ok ? 'empty' : plan.reason], true);
      return true;
    }
    const cls = item.cls;
    // a total the stock cannot pay lays nothing: every piece shows it
    const fine = (i: number) => check.steps[i].ok && (check.ok || check.at !== undefined);
    const decks = bridged?.decks ?? [],
      drawn = this.showDecks(decks, (i) => fine(decks[i].owner));
    this.showGhosts(
      plan.pieces.flatMap((p, i) => {
        const ok = fine(i);
        const piece = pieces[i];
        // the bridge's own ghost carries this rail
        if (drawn.has(i)) return [];
        const frame = `track/${itemKey(piece.item)}_${piece.rot}`;
        if (!isUnitKind(p.kind, cls)) return [{ x: p.x, y: p.y, frame, ok }];
        return footprintOf(p.x, p.y, p.kind, piece.rot, cls).map((f, m) => ({
          x: f.x,
          y: f.y,
          frame: `${frame}_m${m}`,
          ok,
        }));
      }),
      true,
    );
    const curves = plan.pieces.filter((p) => p.kind === 'curve').length;
    const laid = [...(crossed?.crossing ?? [])];
    const straights = plan.pieces.length - curves - laid.length;
    const crossings = laid.filter((i) => !check.steps[i].skip).length;
    // the build card reads the line as a run: what it lays, and nothing at all when it is refused
    if (pieces.length > 1)
      this.run = {
        steps: plan.pieces.map((p, i) => ({
          ...check.steps[i],
          x: p.x,
          y: p.y,
          item: pieces[i].item,
          rot: pieces[i].rot,
          stands: check.steps[i].skip,
          crossing: crossed?.crossing.has(i) || crossed?.refused.has(i),
        })),
        end: check.ok ? pieces.length : (check.at ?? 0),
        cost: check.cost,
        crossings,
        curves,
        straights,
        reason: check.ok ? undefined : check.reason,
      };
    if (pieces.length > 1)
      this.note(check.ok ? lineCost(check.cost) : placementReason(check), !check.ok);
    const what = [
      laidText(straights, 'straight', curves),
      decks.length ? STR.build.routeBridges(decks.length) : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.status(
      [
        totalText(what, lineCost(check.cost)),
        check.ok ? '' : (placementReason(check) ?? ''),
        check.ok && crossings ? STR.build.autoCrossings(crossings) : '',
        STR.build.lineEscape,
      ]
        .filter(Boolean)
        .join('   '),
    );
    return true;
  }

  /** Drop the route waiting for its second click, and its ghosts. */
  private endRoute() {
    this.routeStart = null;
    this.routeSeen = null;
    this.drillSeen = null;
    this.groundCross = 'over';
    this.groundAuto = null;
    for (const g of this.lineGhosts) g.destroy();
    this.lineGhosts = [];
  }

  /**
   * With the Drill on, two clicks lay one straight line that digs its own way (the author,
   * 2026-12-10: the tunnel is its own tool, as simple as a route): from the first click to tile
   * `t`, drawn to the first click's row or column, whichever `t` is further along. Judged again
   * only when the cursor reaches another tile.
   */
  private drillRouteTo(t: Tile, item: TrackItem): DrillRoute {
    const a = this.routeStart!,
      cls = a.cls ?? item.cls;
    const key = `${a.x},${a.y}|${t.x},${t.y}|${cls}|${this.drillFloor}`;
    if (this.drillSeen?.key === key) return this.drillSeen.line;
    const alongX = Math.abs(t.x - a.x) >= Math.abs(t.y - a.y),
      n = alongX ? Math.abs(t.x - a.x) : Math.abs(t.y - a.y),
      step = alongX ? Math.sign(t.x - a.x) : Math.sign(t.y - a.y);
    const pieces = Array.from({ length: n + 1 }, (_, i): DrillRoute['pieces'][number] => ({
      kind: 'track',
      x: a.x + (alongX ? step * i : 0),
      y: a.y + (alongX ? 0 : step * i),
      item: { kind: 'straight', cls },
      rot: n ? (alongX ? 1 : 0) : this.rot % 2,
    }));
    const line = { pieces, check: this.builder.checkDrillLine(pieces, this.drillFloor) };
    this.drillSeen = { key, line };
    return line;
  }

  /** The ghosts, price and status line of the Drill's two-click line: its dug stretch in the Drill's tint. */
  private showDrillRoute(t: Tile, item: TrackItem) {
    if (this.ghost) this.ghost.visible = false;
    const { pieces, check } = this.drillRouteTo(t, item);
    const { map } = this.builder;
    const dug = new Set(
      [...(check.dig?.dig ?? []), ...(check.dig?.cut ?? [])].map((q) => q.y * map.w + q.x),
    );
    this.showGhosts(
      pieces.map((p, i) => ({
        x: p.x,
        y: p.y,
        frame: `track/${itemKey(p.item)}_${p.rot}`,
        ok: (check.steps[i]?.ok ?? true) && (check.ok || check.at !== undefined),
        tint: dug.has(p.y * map.w + p.x) ? TUNNEL_TINT : undefined,
      })),
      true,
    );
    const what = [
      STR.build.runPieces(pieces.length, pieceName('straight')),
      dug.size ? STR.build.routeTunnels(dug.size) : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.note(check.ok ? lineCost(check.cost) : placementReason(check), !check.ok);
    this.status(
      [
        totalText(what, lineCost(check.cost)),
        check.ok ? STR.build.routeGoal : (placementReason(check) ?? ''),
        STR.build.routeEscape,
      ]
        .filter(Boolean)
        .join('   '),
    );
  }

  /**
   * The route from the first click to tile `t`. Planned again only when the cursor reaches another
   * tile or the tool changes: the search is not run every frame.
   */
  private routeTo(t: Tile, item: TrackItem): RoutePlan | null {
    const a = this.routeStart!,
      cls = a.cls ?? item.cls;
    const key = `${a.x},${a.y}|${t.x},${t.y}|${cls}|${this.rot}|${this.groundCross}`;
    if (this.routeSeen?.key !== key) this.routeSeen = { key, plan: this.planBetween(a, t, cls) };
    return this.routeSeen.plan;
  }

  /**
   * The route between two clicks. In one row or column with another line between them it crosses
   * that line (`crossingRoute`); where it may not, or has no room for a bridge's ramps there, a way
   * round is taken if there is one, and else the straight one stays to say why.
   */
  private planBetween(a: Tile, b: Tile, cls: TrackClass): RoutePlan | null {
    const across = crossingRoute(this.builder, a, b, cls),
      passed = across && this.viaPlanner(across, cls);
    if (passed?.check.ok) return passed;
    const around = planRoute(this.builder, a, b, cls, this.rot),
      other = around && this.viaPlanner(around, cls);
    return other?.check.ok ? other : (passed ?? other);
  }

  /**
   * A route that meets a line it may not cross on the level is laid as a drag along the same path
   * lays it (`planGround`), its platforms under the track that stays on the ground.
   */
  private viaPlanner(route: RoutePlan, cls: TrackClass): RoutePlan {
    if (!this.offersWays) return route;
    const { w } = this.builder.map,
      platforms = new Map(
        route.pieces.flatMap((p) =>
          p.kind === 'platform' ? [[p.y * w + p.x, p.defId] as const] : [],
        ),
      ),
      auto = planGround(this.builder, route.path, cls, this.groundCross, platforms);
    if (!auto.crosses) return route;
    // the Drill's digs are not the planner's to lay
    const ok = auto.ok && !route.tunnels.length;
    return {
      ...route,
      auto,
      check: { ok, cost: auto.cost, reason: ok ? undefined : auto.reason, steps: [] },
    };
  }

  /**
   * A route's ghosts, card and status line: green where it would be laid, red where the rules
   * refuse a piece or the stock cannot pay the whole; with no route at all, the two ends in red.
   */
  private showRoute(route: RoutePlan | null, t: Tile, item: TrackItem) {
    if (this.ghost) this.ghost.visible = false;
    const cls = this.routeStart?.cls ?? item.cls;
    if (!route) {
      const frame = `track/straight_${cls}_${this.rot % 2}`;
      const a = this.routeStart!;
      this.showGhosts(
        a.x === t.x && a.y === t.y
          ? [{ ...a, frame }]
          : [
              { ...a, frame },
              { x: t.x, y: t.y, frame },
            ],
        false,
      );
      this.dropBridgeGhost();
      this.status([STR.build.routeNone, STR.build.routeEscape].join('   '));
      this.note(STR.build.routeNone, true);
      return;
    }
    if (route.auto) {
      this.dropBridgeGhost();
      this.showAuto(route.auto, route.path, STR.build.routeEscape);
      return;
    }
    const { pieces, check, decks } = route;
    const drawn = this.showDecks(decks, () => check.ok || check.at !== undefined),
      underRail = new Set([...drawn].map((i) => decks.find((d) => d.owner === i)!).map(keyOf));
    const steps: RunStep[] = [];
    const ghosts: { x: number; y: number; frame: string; ok: boolean; tint?: number }[] = [];
    let curves = 0,
      crossings = 0,
      climbs = 0;
    // what each stretch is, told by its colour: over water, up or down a slope, or plain
    const { map } = this.builder;
    const decked = new Set(
      pieces.filter((p) => p.kind === 'platform').map((p) => p.y * map.w + p.x),
    );
    const sloped = new Set<number>();
    route.path.forEach((q, i) => {
      const next = route.path[i + 1];
      if (!next || levelAt(map, q.x, q.y) === levelAt(map, next.x, next.y)) return;
      sloped.add(q.y * map.w + q.x);
      sloped.add(next.y * map.w + next.x);
    });
    pieces.forEach((p, i) => {
      if (p.kind !== 'track') return;
      const k = p.y * map.w + p.x;
      const tint = decked.has(k) ? BRIDGE_TINT : sloped.has(k) ? SLOPE_TINT : undefined;
      if (tint === SLOPE_TINT) climbs++;
      const step = check.steps[i];
      // a total the stock cannot pay lays nothing: every piece shows it
      const ok = step.ok && (check.ok || check.at !== undefined);
      const frame = `track/${itemKey(p.item)}_${p.rot}`;
      if (p.item.kind === 'curve') curves++;
      const crossing = p.item.kind === 'crossing';
      if (crossing && !step.skip) crossings++;
      steps.push({
        ...step,
        x: p.x,
        y: p.y,
        item: p.item,
        rot: p.rot,
        stands: step.skip,
        crossing,
      });
      if (underRail.has(keyOf(p))) return;
      if (!isUnitKind(p.item.kind, cls)) ghosts.push({ x: p.x, y: p.y, frame, ok, tint });
      else
        footprintOf(p.x, p.y, p.item.kind, p.rot, cls).forEach((f, m) =>
          ghosts.push({ x: f.x, y: f.y, frame: `${frame}_m${m}`, ok }),
        );
    });
    // the rail inside a tunnel the route digs: shown where it will run, in the Drill's tint
    let dug = 0;
    for (const t of route.tunnels)
      for (const p of t.rail) {
        dug++;
        ghosts.push({
          x: p.x,
          y: p.y,
          frame: `track/${itemKey(p.item)}_${p.rot}`,
          ok: check.ok,
          tint: TUNNEL_TINT,
        });
      }
    this.showGhosts(ghosts, true);
    const straights = steps.filter((s) => !s.crossing && s.item.kind !== 'curve').length + dug;
    if (steps.length > 1)
      this.run = {
        steps,
        end: check.ok ? steps.length : 0,
        cost: check.cost,
        crossings,
        curves,
        straights,
        reason: check.ok ? undefined : check.reason,
      };
    const what = [
      laidText(straights, 'straight', curves),
      decks.length ? STR.build.routeBridges(decks.length) : '',
      dug ? STR.build.routeTunnels(dug) : '',
      climbs ? STR.build.routeClimbs(climbs) : '',
    ]
      .filter(Boolean)
      .join(' ');
    this.note(check.ok ? costRich(check.cost) : placementReason(check), !check.ok);
    this.status(
      [
        totalText(what, costRich(check.cost)),
        check.ok ? STR.build.routeGoal : (placementReason(check) ?? ''),
        check.ok && crossings ? STR.build.autoCrossings(crossings) : '',
        STR.build.routeEscape,
      ]
        .filter(Boolean)
        .join('   '),
    );
  }

  /** Let go of a line drag: its waypoints, its ghosts. */
  private endLineDrag() {
    this.dragStart = null;
    this.dragTrail = [];
    this.groundCross = 'over';
    this.groundAuto = null;
    for (const g of this.lineGhosts) g.destroy();
    this.lineGhosts = [];
  }

  /** Ghost sprites for several tiles at once (wide pieces, drag lines). */
  private showGhosts(
    list: GhostTile[],
    ok: boolean,
    /** show what a guideway or tube among them would do at its crossings */
    crossings = true,
  ) {
    this.ghostDiamond.visible = false;
    while (this.lineGhosts.length < list.length) {
      const g = this.world.makeOverlaySprite(list[0].frame);
      g.alpha = 0.75;
      this.lineGhosts.push(g);
    }
    for (let i = 0; i < this.lineGhosts.length; i++) {
      const g = this.lineGhosts[i];
      if (i >= list.length) {
        g.visible = false;
        continue;
      }
      const l = list[i];
      this.world.setSpriteFrame(g, l.frame);
      this.placeGhostAt(g, l.x, l.y, l.ok ?? ok);
      if (l.tint !== undefined && (l.ok ?? ok)) g.tint = l.tint;
      if (l.lift) g.position.y -= l.lift;
    }
    if (crossings) this.showOverpass(list, this.lineGhosts);
  }
  private overpassSeen = false;
  /** Over the ghosts `sprites` of `list`: the guideway that would rise, the tube's own pylons. */
  private showOverpass(
    list: readonly { x: number; y: number; frame: string }[],
    sprites: readonly Sprite[],
    /** the tiles of a road in hand, which a guideway there would rise over */
    roads: readonly { x: number; y: number }[] = [],
    /** the platforms in hand, which a guideway over them would be built under by */
    platforms: readonly { x: number; y: number; defId: string }[] = [],
    /** the tiles of a standing bridge about to be raised */
    raise: readonly { x: number; y: number }[] = [],
  ) {
    // what building under would lift: a guideway or a tube
    const guideway = (t: { x: number; y: number }) => {
        const cls = this.builder.track.get(t.x, t.y)?.cls;
        return cls === 'maglev' || cls === 'hyperloop';
      },
      under = roads.filter(guideway),
      decks = platforms.filter(guideway),
      lifted = raise.some(guideway) ? raise : [];
    const lines = list.some((l) => /_(maglev|hyperloop)_/.test(l.frame));
    if (!under.length && !decks.length && !lifted.length && !lines) return;
    this.overpassSeen = true;
    const key = JSON.stringify([
      this.builder.track.version,
      list.map((l) => [l.x, l.y, l.frame]),
      under.map((r) => [r.x, r.y]),
      decks.map((p) => [p.x, p.y, p.defId]),
      lifted.map((p) => [p.x, p.y]),
    ]);
    this.world.setOverpassGhost?.(key, list, sprites, () =>
      overpassAhead(this.builder, list, under, decks, lifted),
    );
  }

  private lineTiles(a: { x: number; y: number }, b: { x: number; y: number }) {
    return lineTiles(a, b);
  }

  /**
   * The tiles a drag lays from `a` to `b`: a straight run turns through a curve once the cursor
   * leaves its first leg; a press released where it started is one piece at the tool's turn.
   */
  private runTiles(a: { x: number; y: number }, b: { x: number; y: number }, item: TrackItem) {
    const line =
      // a line with no curves is dragged straight
      item.kind === 'straight' && this.dragAxis && LINES[item.cls].curves
        ? turnPath(a, b, this.dragAxis, item.cls)
        : lineTiles(a, b);
    return line.length === 1 ? [{ x: b.x, y: b.y, rot: this.rot }] : line;
  }

  /** A run's status: its pieces and price, the crossings it lays by itself, and where it stops. */
  private runStatus(plan: RunPlan, item: TrackItem) {
    const parts = [
      totalText(laidText(plan.straights, item.kind, plan.curves), costRich(plan.cost)),
    ];
    if (plan.crossings) parts.push(STR.build.autoCrossings(plan.crossings));
    if (plan.reason) parts.push(plan.reason);
    if (plan.steps.some((s) => s.item.kind === 'curve')) parts.push(STR.build.dragTurn);
    return parts.join('   ');
  }

  /**
   * A run's ghosts, one per tile (a curve shows its whole footprint): red where a piece is refused
   * and from where the run stops, amber on its crossings; none over a curve the run joins.
   */
  private showRunGhosts(plan: RunPlan) {
    if (this.ghost) this.ghost.visible = false;
    this.showGhosts(
      plan.steps.flatMap((s, i) => {
        if (s.joins) return [];
        const ok = s.ok && i < plan.end,
          tint = s.crossing && !s.stands ? REPLACE_TINT : undefined,
          frame = `track/${itemKey(s.item)}_${s.rot}`;
        if (!isUnitKind(s.item.kind, s.item.cls)) return [{ x: s.x, y: s.y, frame, ok, tint }];
        return footprintOf(s.x, s.y, s.item.kind, s.rot, s.item.cls).map((f, m) => ({
          x: f.x,
          y: f.y,
          frame: `${frame}_m${m}`,
          ok,
        }));
      }),
      true,
    );
  }

  /**
   * The track tile a station would join: a solid gold diamond with a dark arrow pointing into the
   * station, so it cannot be taken for the green of the tiles the station stands on.
   */
  private markJoin(x: number, y: number, dx: number, dy: number, span: { w: number; h: number }) {
    const c = this.spotOf(x, y);
    this.marks.push({ pts: diamondPolygon(c), color: JOIN_TINT });
    // the way into the station: the track lies on the side the offset names
    const into: Dir = dx === -1 ? 1 : dx === span.w ? 3 : dy === -1 ? 2 : 0;
    this.marks.push({ pts: arrowPolygon(c, into, 26, 5), color: JOIN_ARROW });
  }

  private hideFootMarks() {
    for (const g of this.footMarks) g.visible = false;
  }

  /**
   * Under a station ghost: a bright diamond on every tile it would stand on (green, red where it
   * is refused) and a gold one on each track tile beside it, which is the tile it joins.
   */
  private showFootMarks(t: { x: number; y: number }, span: { w: number; h: number }, ok: boolean) {
    const marks: { x: number; y: number; frame: string; tint: number }[] = [];
    const foot = ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad';
    for (let dx = 0; dx < span.w; dx++)
      for (let dy = 0; dy < span.h; dy++)
        marks.push({ x: t.x + dx, y: t.y + dy, frame: foot, tint: ok ? OK_TINT : BAD_TINT });
    if (ok)
      for (let dx = -1; dx <= span.w; dx++)
        for (let dy = -1; dy <= span.h; dy++) {
          const inX = dx >= 0 && dx < span.w,
            inY = dy >= 0 && dy < span.h;
          if (inX === inY) continue; // inside, or a corner: only the four sides touch
          if (this.builder.track.has(t.x + dx, t.y + dy))
            this.markJoin(t.x + dx, t.y + dy, dx, dy, span);
        }
    while (this.footMarks.length < marks.length) {
      const g = this.world.makeOverlaySprite('terrain/ghost_ok');
      this.footMarks.push(g);
    }
    this.footMarks.forEach((g, i) => {
      const m = marks[i];
      if (!m) {
        g.visible = false;
        return;
      }
      this.world.setSpriteFrame(g, m.frame);
      this.placeGhostAt(g, m.x, m.y, true);
      g.tint = m.tint;
      g.alpha = 0.6;
    });
  }

  private updateStationTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'station'; defId: string };
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      for (const l of this.lineGhosts) l.visible = false;
      this.ghostDiamond.visible = false;
      this.hideFootMarks();
      return;
    }
    const def = stationDef(tool.defId);
    // a depot turns by itself to face the track beside it, as a water tower does; R turns it
    // among the sides that do (`Builder.stationFacingRots`, the rule of `sim/facing.ts`)
    if (turnsStation(def))
      this.rot = facingRotation(
        this.builder.stationFacingRots(tool.defId, t.x, t.y),
        this.rot,
        this.input.wasPressed('KeyR'),
      );
    const check = this.builder.checkStation(t.x, t.y, tool.defId, this.rot);
    this.placement = { check, at: t };
    // the ghost is the placed station's own picture (`stationPicture`, which `Game` draws from)
    const pic = stationPicture(this.world.atlas, {
      def,
      x: t.x,
      y: t.y,
      rot: this.rot,
      spriteLevel: 1,
    });
    const g = this.ghostOfPicture(pic, check.ok);
    // a station on a line that runs through it has its near side drawn over the trains too
    if (pic.over) {
      this.showGhosts(
        [{ x: pic.over.x, y: pic.over.y, frame: pic.over.frame, ok: check.ok }],
        check.ok,
      );
      this.lineGhosts[0].position.copyFrom(g.position);
    } else if (def.jetty) this.showJettyGhost(g, check.ok);
    else for (const l of this.lineGhosts) l.visible = false;
    const span = stationSpan(def, this.rot);
    this.world.setSpriteFrame(
      this.ghostDiamond,
      check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    // the tile diamond shows under a one-tile station only; a wider one's picture covers its tiles
    this.ghostDiamond.visible = false;
    this.showFootMarks(t, span, check.ok);
    // what a harvest station would make is the placing tooltip's (updatePlacing), not the line's
    const parts = [
      check.ok ? STR.build.cost(costRich(check.cost)) : (placementReason(check) ?? ''),
    ];
    if (this.turns()) parts.push(STR.build.rotate);
    this.status(parts.join('   '));
    for (const c of this.input.clicks) {
      if (c.button === 0) {
        const s = this.act(() => this.builder.placeStation(t.x, t.y, tool.defId, this.rot));
        if (s) {
          this.setTool({ kind: 'none' });
          // one put up for the goal: its card says what is next, no panel comes over it
          if (!this.forGoal?.()) this.select(s);
          if (s.def.id === 'town') this.onTownPlaced?.(s);
        }
      }
    }
  }

  /** A harbour's jetty as it will stand, before the ghost `house` or behind it. */
  private showJettyGhost(house: Sprite, ok: boolean) {
    const frames = jettyFrames(this.rot),
      layer = house.parent;
    this.showGhosts(
      frames.map((frame) => ({ x: 0, y: 0, frame })),
      ok,
    );
    for (const l of this.lineGhosts.slice(0, frames.length)) {
      l.position.copyFrom(house.position);
      if (jettyBehind(this.rot)) layer?.addChildAt(l, layer.getChildIndex(house));
      else layer?.addChild(l);
    }
  }

  /** Electrification: drag along a line of track; tiles without track are skipped. */
  private updateSupplyTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'supply'; supply: SupplyKind };
    const inp = this.input;
    // the wire hangs over the line in its own ghost; the rail lies on the tile
    const wire = tool.supply !== 'third_rail';
    const frameOf = (x: number, y: number) =>
      wire
        ? 'terrain/ghost_ok'
        : supplyFrame(tool.supply, this.builder.track.get(x, y)?.links ?? []);
    if (inp.buttonPressed.has(0)) {
      const pt = this.pressTile(t);
      if (inBounds(this.builder.map, pt.x, pt.y)) this.dragStart = { ...pt };
    }
    if (this.dragStart && inp.buttons.has(0)) {
      const line = this.lineTiles(this.dragStart, t).filter((l) =>
        this.builder.track.has(l.x, l.y),
      );
      this.showGhosts(
        line.map((l) => ({
          x: l.x,
          y: l.y,
          frame: frameOf(l.x, l.y),
          ok: this.builder.checkSupply(l.x, l.y, tool.supply).ok,
        })),
        true,
      );
      if (wire) this.world.wireGhost?.(line, tool.supply);
      const cost: Record<string, number> = {};
      for (const l of line) {
        const ch = this.builder.checkSupply(l.x, l.y, tool.supply);
        if (ch.ok) for (const [k, v] of Object.entries(ch.cost)) cost[k] = (cost[k] ?? 0) + v;
      }
      this.status(`${line.length} x ${STR.toolbar.supply[tool.supply]}: ${costRich(cost)}`);
      return;
    }
    if (this.dragStart && inp.buttonReleased.has(0)) {
      const line = this.lineTiles(this.dragStart, t);
      this.dragStart = null;
      for (const g of this.lineGhosts) g.destroy();
      this.lineGhosts = [];
      this.world.wireGhost?.([], tool.supply);
      this.act(() => {
        for (const l of line) this.builder.placeSupply(l.x, l.y, tool.supply);
      });
      return;
    }
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      this.world.wireGhost?.([], tool.supply);
      return;
    }
    const check = this.builder.checkSupply(t.x, t.y, tool.supply);
    if (wire) this.world.wireGhost?.(check.ok ? [t] : [], tool.supply);
    this.placement = { check, at: t };
    const g = this.ensureGhost(frameOf(t.x, t.y));
    this.placeGhostAt(g, t.x, t.y, check.ok);
    this.world.setSpriteFrame(
      this.ghostDiamond,
      check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    this.status(
      [
        check.ok ? STR.build.cost(costRich(check.cost)) : (placementReason(check) ?? ''),
        STR.build.dragHint,
      ].join('   '),
    );
  }

  private updateDecorTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'decor'; defId: string };
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      return;
    }
    const def = decorDef(tool.defId);
    if (def.highVoltage) return this.updatePylonTool(t, inMap);
    this.showReach(t, def.power ? 2 : (def.radius ?? 0));
    if (def.facesTrack)
      this.rot = facingRotation(
        this.builder.trackFacingRots(t.x, t.y),
        this.rot,
        this.input.wasPressed('KeyR'),
      );
    const check = this.builder.checkDecor(t.x, t.y, tool.defId, this.rot);
    this.placement = { check, at: t };
    // the placed decor's own picture and spot (`decorPicture`, which `Game` draws from): a signal
    // is its semaphore, a pole stands beside its tile. A house is shown finished; placed, it
    // starts as a building site and ends as this picture.
    this.ghostOfPicture(
      decorPicture(this.world.atlas, { id: def.id, x: t.x, y: t.y, rot: this.rot }),
      check.ok,
    );
    this.world.setSpriteFrame(
      this.ghostDiamond,
      check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    const parts = [
      check.ok ? STR.build.cost(costRich(check.cost)) : (placementReason(check) ?? ''),
    ];
    if (this.turns()) parts.push(STR.build.rotate);
    if (def.id === 'signal') {
      // R turns the arrow: the signal governs trains that travel the way it points
      const at = parts.indexOf(STR.build.rotate);
      if (at >= 0) parts[at] = STR.signals.turnArrow;
      else parts.push(STR.signals.turnArrow);
      parts.push(STR.signals.governsTravel(STR.signals.directions[this.rot]));
      this.marks.push({
        pts: arrowPolygon(this.spotOf(t.x, t.y), (this.rot % 4) as Dir, 34, 5),
        color: check.ok ? 0xe8aa48 : 0xd8503c,
      });
    }
    this.status(parts.join('   '));
    for (const c of this.input.clicks)
      if (c.button === 0) this.act(() => this.builder.placeDecor(t.x, t.y, tool.defId, this.rot));
  }

  /**
   * A pylon: its ghost hangs the wires it would bring, to the pylons, plants and Batteries it
   * would join. A drag puts a row of them along the line (`Builder.planPylons`).
   */
  private updatePylonTool(t: Tile, inMap: boolean) {
    const inp = this.input;
    this.showReach(t, 0);
    const pressed = inp.buttonPressed.has(0);
    if (pressed) {
      const pt = this.pressTile(t);
      if (inBounds(this.builder.map, pt.x, pt.y)) this.dragStart = { x: pt.x, y: pt.y };
    }
    const a = this.dragStart;
    if (a && inp.buttonReleased.has(0)) {
      this.dragStart = null;
      for (const g of this.lineGhosts) g.destroy();
      this.lineGhosts = [];
      if (a.x === t.x && a.y === t.y) this.act(() => this.builder.placeDecor(t.x, t.y, 'pylon', 0));
      else this.act(() => this.builder.placePylons(a, t));
      return;
    }
    if (a && !inp.buttons.has(0)) this.dragStart = null;
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      for (const g of this.lineGhosts) g.visible = false;
      return;
    }
    const from = this.dragStart;
    const run =
      from && (from.x !== t.x || from.y !== t.y) ? this.builder.planPylons(from, t) : null;
    const nodes = powerNodes(this.builder.decor.values(), this.builder.buildings.values());
    const first = nodes.length;
    const single = this.builder.checkDecor(t.x, t.y, 'pylon', 0);
    for (const s of run ? run.tiles : [t]) nodes.push({ ...s, plant: false, pylon: true });
    const joins = powerLinks(nodes)
      .filter(([i, j]) => i >= first || j >= first)
      .map(([i, j]) => [nodes[i], nodes[j]] as const);
    const reached = (n: PowerNode) =>
      joins.flatMap(([p, q]) => (p === n ? [q] : q === n ? [p] : []));
    const axisOf = (n: PowerNode) => lineAxis(n, reached(n));
    const pylonFrame = (n: PowerNode) =>
      decorPicture(
        this.world.atlas,
        { id: 'pylon', x: n.x, y: n.y, rot: 0 },
        `structures/pylon_${axisOf(n)}`,
      ).frame;
    if (run) {
      if (this.ghost) this.ghost.visible = false;
      const list = nodes.slice(first).map((n) => ({ x: n.x, y: n.y, frame: pylonFrame(n) }));
      if (list.length) this.showGhosts(list, true);
      else for (const g of this.lineGhosts) g.visible = false;
    } else {
      for (const g of this.lineGhosts) g.visible = false;
      const pic = decorPicture(
        this.world.atlas,
        { id: 'pylon', x: t.x, y: t.y, rot: 0 },
        `structures/pylon_${axisOf(nodes[first])}`,
      );
      this.ghostOfPicture(pic, single.ok);
      this.placement = { check: single, at: t };
    }
    this.world.setSpriteFrame(
      this.ghostDiamond,
      run || single.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    const ground = (n: PowerNode) => this.world.surfacePoint(n.x, n.y);
    if (run || single.ok)
      for (const [p, q] of joins) for (const w of spanWires(p, q, ground, axisOf)) this.markWire(w);
    const alone = !joins.length ? STR.build.pylonAlone : '';
    if (run) {
      const cost: Record<string, number> = {};
      for (const s of run.tiles)
        for (const [k, v] of Object.entries(this.builder.checkDecor(s.x, s.y, 'pylon', 0).cost))
          cost[k] = (cost[k] ?? 0) + v;
      this.status(
        [
          STR.build.pylonRun(run.tiles.length, costRich(cost)),
          run.broken ? STR.build.pylonBroken : '',
          alone,
        ]
          .filter(Boolean)
          .join('   '),
      );
      return;
    }
    const names = [...new Set(reached(nodes[first]).map((n) => this.nodeName(n)))];
    this.status(
      [
        single.ok ? STR.build.cost(costRich(single.cost)) : (placementReason(single) ?? ''),
        !single.ok ? '' : names.length ? STR.build.pylonJoins(names.join(', ')) : alone,
        STR.build.dragHint,
      ]
        .filter(Boolean)
        .join('   '),
    );
  }

  /** What the player calls the thing a node is. */
  private nodeName(n: PowerNode): string {
    const b = n.plant || n.battery ? this.builder.buildingAt(n.x, n.y) : undefined;
    return b ? buildingDef(b.id).name : decorDef('pylon').name;
  }

  /** A wire of the ghost, as a run of hair-thin marks along its curve. */
  private markWire(w: Wire) {
    const steps = 8;
    let p = w.from;
    for (let i = 1; i <= steps; i++) {
      const q = wireAt(w, i / steps);
      this.marks.push({
        pts: [p, q, { x: q.x, y: q.y + 1 }, { x: p.x, y: p.y + 1 }],
        color: OK_TINT,
      });
      p = q;
    }
  }

  private updateBuildingTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'building'; defId: string };
    if (!inMap) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostDiamond.visible = false;
      return;
    }
    const def = buildingDef(tool.defId);
    if (def.bridge) return this.updateBridgeTool(t, tool.defId);
    // a bridge platform does not turn: it stays at rotation 0
    const rot = this.turns() ? this.rot : 0;
    // a works that wants a store: the depot's reach, as a service's is shown
    const depot =
      needsStore({ id: tool.defId } as Building) && depotReach()
        ? nearestDepot(this.builder, t.x, t.y)
        : null;
    // a Laboratory's reach is measured from its whole footprint, as research measures it
    if (def.laboratory) {
      const { w, h } = buildingSpan(def, rot);
      this.showReach(t, LAB_REACH, w, h);
    } else if (depot) this.showReach(depot, depotReach());
    else this.showReach(t, def.power ? 2 : 0);
    const check = this.builder.checkBuilding(t.x, t.y, tool.defId, rot);
    this.placement = { check, at: t };
    // the placed works' own picture and spot (`buildingPicture`, which `Game` draws from): a
    // works with a span stands on its footprint's centre
    this.ghostOfPicture(
      buildingPicture(this.world.atlas, { id: def.id, x: t.x, y: t.y, rot, level: 1 }),
      check.ok,
    );
    this.world.setSpriteFrame(
      this.ghostDiamond,
      check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
    );
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    const parts = [
      check.ok ? STR.build.cost(costRich(check.cost)) : (placementReason(check) ?? ''),
    ];
    // said before it is paid for: with no store in reach the works would only stand there
    if (check.ok && needsStore({ id: tool.defId } as Building)) {
      const site =
        worksSiteWords(this.builder, t.x, t.y) ??
        (this.builder.stores.worksSupplier(t.x, t.y)
          ? null
          : { text: STR.sendStep.noWarehouse(rules.buildReach), warn: true });
      if (site) {
        parts.unshift(site.text);
        this.note(site.text, site.warn);
        if (site.warn) this.ghostDiamond.tint = 0xffb040;
      }
    }
    if (this.turns()) parts.push(STR.build.rotate);
    this.status(parts.join('   '));
    for (const c of this.input.clicks)
      if (c.button === 0) this.act(() => this.builder.placeBuilding(t.x, t.y, tool.defId, rot));
  }

  /**
   * The whole bridge at `t` rebuilt in the kind in hand: the pieces, what they cost and how they
   * look. Null where that kind is no stronger than what stands.
   */
  private rebuiltBridge(t: Tile, defId: string) {
    const at = this.builder.platformAt(t.x, t.y);
    if (!at) return null;
    const pieces = connectedPlatforms(this.builder, at).map((b): LinePiece => ({
        kind: 'platform',
        x: b.x,
        y: b.y,
        defId,
      })),
      check = this.builder.checkLine(pieces);
    if (check.steps.every((s) => s.skip)) return null;
    const decks = pieces.map(({ x, y }): GhostDeck => {
      const p = this.builder.track.get(x, y);
      return {
        x,
        y,
        defId,
        rail: p?.kind === 'straight' ? { cls: p.cls, rot: p.rot % 2 } : null,
      };
    });
    return { pieces, check, decks };
  }
  /**
   * The Bridge tool: a drag lays the platforms and the rail on them in one stroke, bank to bank and
   * up to `MAX_LANES` tracks side by side (R; `bridgeDrag`). A click on a bridge that stands
   * rebuilds it in a stronger kind in hand; with Shift it raises it. A click elsewhere stands one
   * bare platform.
   */
  private updateBridgeTool(t: { x: number; y: number }, defId: string) {
    const inp = this.input;
    if (this.ghost) this.ghost.visible = false;
    this.showReach(t, 0);
    if (inp.buttonPressed.has(0)) this.dragStart = { ...this.pressTile(t) };
    if (inp.wasPressed('KeyR')) this.lanes = (this.lanes % MAX_LANES) + 1;
    const shift = () => inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    const line = this.dragStart && lineTiles(this.dragStart, t);
    if (line && inp.buttonReleased.has(0)) {
      this.dragStart = null;
      for (const g of this.lineGhosts) g.visible = false;
      if (line.length > 1) {
        const { pieces, check } = checkBridgeDrag(
          this.builder,
          bridgePieces(bridgeDrag(this.builder, line, this.lanes), defId),
        );
        this.act(() => this.builder.placeLine(pieces));
        // a drag that lays nothing says why, as a line of track does
        if (!check.ok) this.onTip?.(placementReason(check) ?? STR.build.lineRefused.empty);
      } else if (this.builder.platformAt(t.x, t.y)) {
        const rebuilt = this.rebuiltBridge(t, defId);
        // raising spends resources: it takes Shift, so a plain click on a bridge just laid is safe
        if (shift()) this.act(() => this.builder.raiseSpan(t.x, t.y));
        else if (rebuilt) this.act(() => this.builder.placeLine(rebuilt.pieces));
      } else this.act(() => this.builder.placeBuilding(t.x, t.y, defId, 0));
      return;
    }
    if (line && line.length > 1) {
      const tiles = bridgeDrag(this.builder, line, this.lanes),
        { check, pieces } = checkBridgeDrag(this.builder, bridgePieces(tiles, defId)),
        bad = new Set(pieces.flatMap((p, i) => (check.steps[i].ok ? [] : [keyOf(p)]))),
        decks = dragDecks(tiles, defId),
        frame = structureFrame(this.world.atlas, `structures/${defId}`, 0),
        // a total the stock cannot pay lays nothing: every tile shows it
        fine = (p: Tile) => !bad.has(keyOf(p)) && (check.ok || check.at !== undefined);
      this.placement = { check, at: t };
      // each tile is drawn as the placed bridge will be, with the straight track the drag lays on it
      const meshed = this.showBridgeGhost(decks, (i) => fine(decks[i]), pieces);
      // the rail on the banks, and a plain picture of the bridge where the world draws no better
      this.showGhosts(
        tiles.flatMap((l) =>
          l.deck
            ? meshed
              ? []
              : [{ x: l.x, y: l.y, frame, ok: fine(l) }]
            : l.cls
              ? [{ x: l.x, y: l.y, frame: `track/straight_${l.cls}_${l.rot}`, ok: fine(l) }]
              : [],
        ),
        check.ok,
      );
      // what the drag lays over a line that passes over rises with it
      this.showOverpass(
        pieces.flatMap((p) =>
          p.kind === 'track' && p.over
            ? [{ x: p.x, y: p.y, frame: `track/${itemKey(p.item)}_${p.rot}` }]
            : [],
        ),
        [],
        [],
        pieces.flatMap((p) => (p.kind === 'platform' ? [p] : [])),
      );
      this.status(
        [
          check.ok
            ? STR.build.lineTotal(
                STR.build.bridgeRun(decks.length, this.lanes),
                costRich(check.cost),
              )
            : (placementReason(check) ?? ''),
          STR.build.bridgeLanes,
        ].join('   '),
      );
      return;
    }
    for (const g of this.lineGhosts) g.visible = false;
    const raising = this.builder.platformAt(t.x, t.y),
      // a stronger kind in hand over a bridge that stands: a click rebuilds the bridge in it
      rebuilt = raising && !shift() ? this.rebuiltBridge(t, defId) : null,
      check =
        rebuilt?.check ??
        (raising ? this.builder.checkRaise(t.x, t.y) : this.builder.checkBuilding(t.x, t.y, defId)),
      cost = costRich(check.cost);
    this.placement = { check, at: t };
    // the platform drawn as it will stand on this tile: over its track, its water, its neighbours.
    // The model is its own footprint, so no diamond is laid over it.
    const meshed = rebuilt
      ? this.showBridgeGhost(rebuilt.decks, () => check.ok)
      : !raising && this.showBridgeGhost([{ x: t.x, y: t.y, defId, rail: null }], () => check.ok);
    // a guideway over the platform is built under by it, and rises with a deck that is raised
    if (check.ok && !rebuilt)
      if (raising) this.showOverpass([], [], [], [], connectedPlatforms(this.builder, raising));
      else this.showOverpass([], [], [], [{ x: t.x, y: t.y, defId }]);
    if (raising && !rebuilt) this.dropBridgeGhost();
    else if (!meshed && !raising)
      this.placeGhostAt(
        this.ensureGhost(structureFrame(this.world.atlas, `structures/${defId}`, 0)),
        t.x,
        t.y,
        check.ok,
      );
    if (meshed) this.ghostDiamond.visible = false;
    else {
      this.world.setSpriteFrame(
        this.ghostDiamond,
        check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad',
      );
      this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
      this.ghostDiamond.tint = 0xffffff;
    }
    const lowers = !!raising && this.builder.checkLower(t.x, t.y).ok;
    this.status(
      [
        !check.ok
          ? (placementReason(check) ?? '')
          : rebuilt
            ? STR.build.rebuildHint(buildingDef(defId).name, cost)
            : raising
              ? cost
                ? STR.build.raiseHint(cost)
                : STR.build.raiseFree
              : `${STR.build.cost(cost)}   ${STR.build.bridgeDragHint(this.lanes)}`,
        lowers ? STR.build.lowerHint : '',
      ]
        .filter(Boolean)
        .join('   '),
    );
  }

  /**
   * A right click with the Bridge tool on a raised bridge lowers it, and is spent there even when
   * a train refuses it. On a bridge at its lowest it removes, as everywhere.
   */
  private lowerClick(t: { x: number; y: number }) {
    if (this.tool.kind !== 'building' || !buildingDef(this.tool.defId).bridge) return false;
    if (!inBounds(this.builder.map, t.x, t.y) || !this.builder.platformAt(t.x, t.y)) return false;
    const check = this.builder.checkLower(t.x, t.y);
    if (check.reason === STR.build.raise.lowest) return false;
    this.act(() => this.builder.lowerSpan(t.x, t.y));
    return true;
  }

  /** Whether R turns the tool in hand. */
  private turns() {
    return toolRotations(this.tool) > 1;
  }

  /** What lies inside is out of reach with the Drill off: the pointer is on the hill over it. */
  private outOfReach(x: number, y: number) {
    return !this.drilling && this.builder.underground.isDug(x, y);
  }

  private updateRemoveTool(t: { x: number; y: number }, inMap: boolean) {
    if (this.ghost) this.ghost.visible = false;
    if (!inMap || this.outOfReach(t.x, t.y)) {
      this.ghostDiamond.visible = false;
      this.status('');
      return;
    }
    const on = this.pointed(t),
      bore = this.boreTarget(on.x, on.y);
    if (bore) {
      this.ghostDiamond.visible = false;
      this.boreTargeted = bore;
      this.showReclassMarks(
        boreColumns(bore)
          .flat()
          .map((at) => ({
            ...at,
            frame: 'terrain/ghost_bad',
            lift: this.liftAt(bore, at.x, at.y),
          })),
      );
      const tell = bore.way === 'over' ? STR.build.bridgeRemove : STR.build.tunnelRemove;
      this.status(
        this.builder.boreHeld(bore) ??
          tell(costRich(this.builder.boreRefund(bore)), wayTiles(bore.cls, bore.path)),
      );
      for (const c of this.input.clicks)
        if (c.button === 0 && !this.refusedBore(on)) this.removeAt(on.x, on.y);
      return;
    }
    for (const g of this.lineGhosts) g.visible = false;
    const piece = this.builder.track.get(t.x, t.y);
    const st = this.builder.stationAt(t.x, t.y);
    this.world.setSpriteFrame(this.ghostDiamond, 'terrain/ghost_bad');
    this.placeGhostAt(this.ghostDiamond, t.x, t.y, true);
    this.ghostDiamond.tint = 0xffffff;
    const dec = this.builder.decorAt(t.x, t.y);
    const bld = this.builder.buildingAt(t.x, t.y);
    // a bridge platform loses its rail or its road first, as removeAt does
    const bridge = !!bld && !!buildingDef(bld.id).bridge;
    const bridgeRail = bridge && !!piece;
    const bridgeRoad = bridge && !bridgeRail && this.builder.roads.has(t.x, t.y);
    // what removeAt takes off the tile first
    const refund = st
      ? scaleCost(st.def.cost, 0.5)
      : bld
        ? bridgeRoad
          ? this.builder.roadRefund()
          : bridgeRail
            ? this.builder.refundFor(piece!)
            : this.builder.buildingRefund(bld)
        : dec
          ? this.builder.decorRefund(dec)
          : this.builder.roads.has(t.x, t.y)
            ? this.builder.roadRefund()
            : piece
              ? this.builder.refundFor(piece)
              : {};
    const fill = Object.keys(refund).length ? null : this.builder.fillRefund(t.x, t.y);
    this.status(
      fill !== null
        ? STR.build.backFill(moneyRich(fill))
        : Object.keys(refund).length
          ? STR.build.refund(costRich(refund))
          : '',
    );
    for (const c of this.input.clicks) if (c.button === 0) this.removeAt(t.x, t.y);
  }

  /**
   * Roads (#328): press and drag a straight run, let go to lay it, tile by tile, the whole run paid
   * from its first tile (`placeRoads`). The drag shows the build preview's diamond on each tile,
   * red where the release would not lay a road, with the total cost and every reason a tile is
   * refused in the status line. Before the press the one tile under the cursor shows, priced or
   * refused.
   */
  private updateRoadTool(t: Tile, inMap: boolean) {
    const inp = this.input;
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    this.showDoorMarks();
    // a press starts a stroke on the map, none off it
    if (inp.buttonPressed.has(0)) {
      const pt = this.pressTile(t);
      this.dragStart = inBounds(this.builder.map, pt.x, pt.y) ? { ...pt } : null;
    }
    if (this.dragStart && inp.buttons.has(0)) {
      const stroke = this.roadStroke(this.dragStart, t);
      this.showRoadMarks(stroke.steps);
      this.roadPlacement(stroke, this.dragStart);
      this.status(strokeStatus(stroke));
      return;
    }
    if (this.dragStart && inp.buttonReleased.has(0)) {
      const tiles = strokeTiles(this.dragStart, this.roadEnd(t));
      this.dragStart = null;
      for (const g of this.lineGhosts) g.visible = false;
      this.act(() => this.builder.placeRoads(tiles, tiles[0]));
      return;
    }
    // the button is up: a stroke whose release fell over a panel lays nothing, and is over
    this.dragStart = null;
    if (!inMap) {
      for (const g of this.lineGhosts) g.visible = false;
      this.status('');
      return;
    }
    const one = this.roadStroke(t, t);
    this.showRoadMarks(one.steps);
    this.roadPlacement(one, t);
    this.status(hoverStatus(one.steps[0], !!this.builder.bridgeAt(t.x, t.y)));
  }
  /**
   * Raise and Lower: press and drag a straight run, let go to move it; a press let go where it
   * started is one tile. Each tile of the run goes one level, with the neighbours the slope rule
   * takes along, and the whole action refuses if any tile may not move (`Builder.reshapeGround`).
   * The ground shows what the release would do: a diamond on every tile that moves, red on those
   * that refuse, with the tiles, the price and the reason in the status line. Money is not a
   * store's, so no payer is named on the build card (`placement` stays empty).
   */
  private updateGroundTool(t: Tile, inMap: boolean) {
    const tool = this.tool as { kind: 'ground'; delta: 1 | -1 };
    const inp = this.input;
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    // a level keeps no raised or lowered ground
    if (this.editor) return;
    if (inp.buttonPressed.has(0)) {
      const pt = this.pressTile(t);
      this.dragStart = inBounds(this.builder.map, pt.x, pt.y) ? { ...pt } : null;
    }
    if (this.dragStart && inp.buttons.has(0)) {
      this.lookAtGround(strokeTiles(this.dragStart, this.roadEnd(t)), tool.delta);
      return;
    }
    if (this.dragStart && inp.buttonReleased.has(0)) {
      const tiles = strokeTiles(this.dragStart, this.roadEnd(t));
      this.dragStart = null;
      this.groundSeen = '';
      for (const g of this.lineGhosts) g.visible = false;
      this.act(() => this.builder.reshapeGround(tiles, tool.delta));
      return;
    }
    // the button is up: a stroke whose release fell over a panel moves nothing, and is over
    this.dragStart = null;
    if (!inMap) {
      this.groundSeen = '';
      for (const g of this.lineGhosts) g.visible = false;
      this.status('');
      return;
    }
    this.lookAtGround([t], tool.delta);
  }

  /**
   * Show what Raise or Lower of `tiles` would do. `Builder.checkGround` reads the levels of the
   * whole map, so it is asked again only when the tiles change, and every GROUND_LOOK_FRAMES
   * frames for what changed under them (an undo, a build): not on every move of the pointer.
   */
  private lookAtGround(tiles: Tile[], delta: 1 | -1) {
    const first = tiles[0],
      last = tiles[tiles.length - 1];
    const seen = `${delta} ${first.x},${first.y} ${last.x},${last.y}`;
    if (seen !== this.groundSeen || ++this.groundAge >= GROUND_LOOK_FRAMES) {
      this.groundSeen = seen;
      this.groundAge = 0;
      this.judgeGround(this.builder.checkGround(tiles, delta), delta);
      this.layGroundMarks();
    } else {
      // the diamonds stand where the look put them; a pause over a panel only hid them
      for (let i = 0; i < this.groundMarks.length; i++) this.lineGhosts[i].visible = true;
    }
    this.status(this.groundStatus);
  }

  /**
   * Put a diamond on each mark of the look. Their places read the relief, so this runs with a look
   * and not every frame. A pool that a long run grew far past what is shown is cut down.
   */
  private layGroundMarks() {
    const { groundMarks: marks } = this;
    this.showGhosts(marks, true);
    // the frame carries the colour, as the road tool's does
    for (let i = 0; i < marks.length; i++) this.lineGhosts[i].tint = 0xffffff;
    const keep = marks.length + GROUND_POOL_SPARE;
    if (this.lineGhosts.length > 2 * marks.length + GROUND_POOL_SPARE) {
      for (const g of this.lineGhosts.splice(keep)) g.destroy();
    }
  }

  /**
   * The marks and the status line of a check. A pinned tile (in `moved` with `to` equal to the
   * level it has) stays where it is: it is neither marked nor counted.
   */
  private judgeGround(check: GroundCheck, delta: 1 | -1) {
    const { map } = this.builder;
    const marks = new Map<number, { x: number; y: number; frame: string }>();
    const mark = (p: Tile, frame: string) =>
      marks.set(p.y * map.w + p.x, { x: p.x, y: p.y, frame });
    let moving = 0;
    for (const m of check.moved)
      if (levelAt(map, m.x, m.y) !== m.to) {
        moving++;
        mark(m, 'terrain/ghost_ok');
      }
    for (const r of check.refused) mark(r, 'terrain/ghost_bad');
    this.groundMarks = [...marks.values()];
    const money = check.cost.money ?? 0;
    const price = money > 0 ? moneyRich(money) : STR.build.free;
    // `reason` is the first refused tile's: the line counts the tiles and says so
    if (check.refused.length) {
      this.groundStatus = STR.build.groundRefused(check.refused.length, check.reason ?? '');
      return;
    }
    const line = !moving
      ? STR.build.groundStays
      : (delta > 0 ? STR.build.groundUp : STR.build.groundDown)(moving, price);
    // short of funds: the price is shown, with the reason
    this.groundStatus = check.ok ? line : [line, check.reason].join('   ');
  }

  /**
   * The Drill: press and drag a line that may turn once, as track runs (R swaps its legs), let go to
   * dig it. A press let go where it started is one tile. The whole drag goes to `Builder.dig` at
   * once, as cuts and portals are read along it. The drag shows what the release would do, as the
   * glass's preview and a mark on each tile, with what it comes to in the status line.
   */
  private updateDrillTool(t: Tile, inMap: boolean) {
    const inp = this.input;
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    if (inp.buttonPressed.has(0)) {
      const pt = this.pressTile(t);
      this.dragStart = inBounds(this.builder.map, pt.x, pt.y) ? { ...pt } : null;
      this.dragAxis = null;
    }
    if (this.rampMode) {
      this.updateRamp(t);
      return;
    }
    if (this.dragStart && inp.buttons.has(0)) {
      this.lookAtDig(this.digPath(this.dragStart, t));
      return;
    }
    if (this.dragStart && inp.buttonReleased.has(0)) {
      const tiles = this.digPath(this.dragStart, t);
      this.dragStart = null;
      this.dragAxis = null;
      this.endDigLook();
      this.act(() => this.builder.dig(tiles, this.drillFloor));
      return;
    }
    // the button is up: a stroke whose release fell over a panel digs nothing, and is over
    this.dragStart = null;
    if (!inMap) {
      this.endDigLook();
      this.status('');
      return;
    }
    this.lookAtDig([t]);
  }

  /**
   * The Drill's Ramp mode: press on a room tile and drag along the way the ramp runs (the dominant
   * axis of the drag, `rampDir`); it goes up a floor, or down one with Shift held. The ghost shows
   * `Builder.checkRamp`'s run and the release hands it to `Builder.ramp`.
   */
  private updateRamp(t: Tile) {
    const inp = this.input,
      from = this.dragStart;
    const dir = from ? rampDir(from, this.roadEnd(t)) : null,
      rise = inp.keys.has('ShiftLeft') || inp.keys.has('ShiftRight') ? -1 : 1;
    if (from && dir !== null && inp.buttons.has(0)) {
      const seen = `ramp ${from.x},${from.y} ${dir} ${rise}`;
      if (seen !== this.digSeen || ++this.digAge >= GROUND_LOOK_FRAMES) {
        this.digSeen = seen;
        this.digAge = 0;
        const plan = this.builder.checkRamp(from, dir, rise);
        this.judgeDig(plan);
        this.showGhosts(this.digMarks, true);
        for (const [i, m] of this.digMarks.entries()) this.lineGhosts[i].tint = m.tint ?? 0xffffff;
        this.world.setGlass(true, [...plan.dig, ...plan.cut]);
      } else for (let i = 0; i < this.digMarks.length; i++) this.lineGhosts[i].visible = true;
      this.status(this.digStatus);
      return;
    }
    if (from && inp.buttonReleased.has(0)) {
      this.dragStart = null;
      this.endDigLook();
      if (dir !== null) this.act(() => this.builder.ramp(from, dir, rise));
      return;
    }
    // the button is up, or still on the first tile: nothing to show
    if (!inp.buttons.has(0)) this.dragStart = null;
    this.endDigLook();
    // the toolbar's hint row already says how a ramp is drawn; the status line stays clear
    this.status('');
  }

  /** The drag from `a` with the cursor on `t`: its axis is set as a track run's is. */
  private digPath(a: Tile, t: Tile) {
    const b = this.roadEnd(t),
      setOff = this.dragAxis;
    // Shift held: the whole room between the press and the cursor, row by row (#818)
    if (this.input.keys.has('ShiftLeft') || this.input.keys.has('ShiftRight')) {
      const room: Tile[] = [];
      for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++)
        for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) room.push({ x, y });
      return room;
    }
    this.dragAxis ??= setOffAxis(a, b);
    if (this.input.wasPressed('KeyR') && setOff) this.dragAxis = setOff === 'x' ? 'y' : 'x';
    return elbowPath(
      a,
      b,
      this.dragAxis ?? (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'x' : 'y'),
    );
  }

  /** Nothing is being looked at: the marks and the preview go. */
  private endDigLook() {
    this.digSeen = '';
    this.digMarks = [];
    for (const g of this.lineGhosts) g.visible = false;
    this.world.setGlass(true);
  }

  /**
   * Show what the Drill would do with `tiles`. `Builder.checkDig` reads the levels of the whole map,
   * so it is asked again only when the tiles change, and every GROUND_LOOK_FRAMES frames for what
   * changed under them.
   */
  private lookAtDig(tiles: Tile[]) {
    const first = tiles[0],
      last = tiles[tiles.length - 1],
      seen = `${first.x},${first.y} ${last.x},${last.y} ${this.dragAxis}`;
    if (seen !== this.digSeen || ++this.digAge >= GROUND_LOOK_FRAMES) {
      this.digSeen = seen;
      this.digAge = 0;
      const check = this.builder.checkDig(tiles, this.drillFloor);
      this.judgeDig(check);
      this.showGhosts(this.digMarks, true);
      for (const [i, m] of this.digMarks.entries()) this.lineGhosts[i].tint = m.tint ?? 0xffffff;
      this.world.setGlass(true, [...check.dig, ...check.cut]);
    } else for (let i = 0; i < this.digMarks.length; i++) this.lineGhosts[i].visible = true;
    this.status(this.digStatus);
  }

  /**
   * The marks and the status line of a plan: a tile dug, a cut, a tile the ground comes up on, a
   * portal, and red on those that refuse. A tile a raise only holds at its level is not shown.
   */
  private judgeDig(plan: DigPlan) {
    const { map } = this.builder;
    const marks = new Map<number, { x: number; y: number; frame: string; tint?: number }>();
    const mark = (p: Tile, frame: string, tint?: number) =>
      marks.set(p.y * map.w + p.x, { x: p.x, y: p.y, frame, tint });
    const raised = plan.raise.filter((m) => levelAt(map, m.x, m.y) !== m.to);
    for (const m of raised) mark(m, 'terrain/select', OK_TINT);
    for (const t of plan.dig) mark(t, 'terrain/ghost_ok');
    for (const t of plan.cut) mark(t, 'terrain/ghost_ok', REPLACE_TINT);
    for (const p of plan.portals) mark(p, 'terrain/ghost_ok', PORTAL_TINT);
    for (const r of plan.refused) mark(r, 'terrain/ghost_bad');
    this.digMarks = [...marks.values()];
    if (plan.refused.length) {
      this.digStatus = STR.build.digRefused(plan.refused.length, plan.reason ?? '');
      return;
    }
    if (!plan.dig.length && !plan.cut.length && !plan.portals.length) {
      this.digStatus = STR.build.digNothing;
      return;
    }
    const money = plan.cost.money ?? 0,
      line = [
        STR.build.digPlan(
          plan.dig.length,
          plan.cut.length,
          raised.length,
          plan.portals.length,
          money > 0 ? moneyRich(money) : STR.build.free,
        ),
      ];
    if (plan.stone > 0) {
      const taken = this.builder.stoneTaken(plan);
      line.push(costRich({ stone: plan.stone }));
      if (taken < plan.stone) line.push(taken ? STR.build.stoneSome(taken) : STR.build.stoneLost);
    }
    // short of funds: the plan is shown, with the reason
    if (!plan.ok && plan.reason) line.push(plan.reason);
    this.digStatus = line.join('   ');
  }

  /** What the release of a road stroke from `start` would pay, and from where (`placeRoads`). */
  private roadPlacement(stroke: RoadStrokeCheck, start: Tile) {
    if (!stroke.laid) return;
    this.placement = { check: this.builder.affordable(stroke.cost, start.x, start.y), at: start };
  }

  /**
   * A faint marker on the reach tile of each street door, so the player sees where a road meets a
   * building. `streetDoors()` allocates, so the tiles are read again only when the tool was just
   * taken up, the number of stations, works or decor changed, or DOOR_MARK_FRAMES passed (a place
   * turned in place keeps its counts); the markers are the pool's own, never the stroke's.
   */
  private showDoorMarks() {
    const b = this.builder;
    const seen = `${b.stations.length},${b.buildings.size},${b.decor.size}`;
    if (seen !== this.doorSeen || ++this.doorAge >= DOOR_MARK_FRAMES) {
      this.doorSeen = seen;
      this.doorAge = 0;
      this.doorTiles = doorReachTiles(b.streetDoors(), (x, y) => inBounds(b.map, x, y));
    }
    while (this.doorMarks.length < this.doorTiles.length) {
      const g = this.world.makeOverlaySprite('terrain/select');
      g.alpha = 0.7;
      g.tint = DOOR_TINT;
      this.doorMarks.push(g);
    }
    this.doorMarks.forEach((g, i) => {
      const t = this.doorTiles[i];
      g.visible = !!t;
      if (!t) return;
      const p = this.world.surfacePoint(t.x, t.y);
      g.position.set(p.x, p.y);
    });
  }

  /**
   * The tile a road stroke ends on with the cursor on `t`: that tile, kept on the map. The one
   * place a stroke's end is decided.
   */
  private roadEnd(t: Tile): Tile {
    const { w, h } = this.builder.map;
    return { x: Math.max(0, Math.min(w - 1, t.x)), y: Math.max(0, Math.min(h - 1, t.y)) };
  }

  /** The road stroke from `start` to the cursor on `t`, judged as its release would lay it. */
  private roadStroke(start: Tile, t: Tile): RoadStrokeCheck {
    return judgeStroke(strokeTiles(start, this.roadEnd(t)), builderJudge(this.builder, start));
  }

  /** The build preview's tile diamond on each tile of a road stroke: red where it is refused. */
  private showRoadMarks(steps: readonly RoadStep[]) {
    this.showGhosts(
      steps.map((s) => ({
        x: s.x,
        y: s.y,
        frame: s.state === 'refused' ? 'terrain/ghost_bad' : 'terrain/ghost_ok',
      })),
      true,
    );
    // the frame carries the colour, as the one-tile diamond's does
    for (let i = 0; i < steps.length; i++) this.lineGhosts[i].tint = 0xffffff;
    this.showOverpass(
      [],
      [],
      steps.filter((s) => s.state !== 'refused'),
    );
  }

  /**
   * Upgrade / Downgrade: convert the piece under the cursor on a press, and every tile the cursor
   * enters while the button stays down. Each step knows the tile it came from, so a crossing
   * converts the line the stroke runs along. The piece under the cursor is outlined whole, and
   * every piece the stroke had to leave as it was (a curve of the wrong size, a line not open yet)
   * stays red until the next stroke.
   */
  private updateReclassTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'reclass'; dir: ReclassDir };
    const inp = this.input;
    const track = this.builder.track;
    if (this.ghost) this.ghost.visible = false;
    const isCrossing = (p: { x: number; y: number }) => track.get(p.x, p.y)?.kind === 'crossing';
    const key = (p: { x: number; y: number }) => p.y * track.w + p.x;
    const convert = (
      steps: { tile: { x: number; y: number }; from?: { x: number; y: number } }[],
    ) => {
      if (!steps.length) return;
      // a frame of the stroke: the frames of one stroke make one undo step
      this.act(() => {
        for (const s of steps) {
          const check = this.builder.checkReclass([s.tile], tool.dir, s.from);
          for (const a of check.left) this.reclassLeft.set(key(a), a);
          if (check.ok && this.builder.reclassTrack([s.tile], tool.dir, s.from))
            for (const c of check.changes) this.reclassLeft.delete(key(c));
        }
      }, this.reclassStroke);
    };
    const down = inp.buttons.has(0);
    // a new stroke starts with a clean slate
    if (down && !this.reclassDown) {
      this.reclassLeft.clear();
      this.reclassStroke++;
    }
    this.reclassDown = down;
    if (!down) convert(this.stroke.release());
    this.ghostDiamond.visible = false;
    if (!inMap) {
      this.stroke.stop();
      for (const g of this.lineGhosts) g.visible = false;
      return;
    }
    if (down) convert(this.stroke.move(t, isCrossing));
    const what = tool.dir === 'up' ? STR.toolbar.upgrade : STR.toolbar.downgrade;
    const piece = track.get(t.x, t.y);
    const marks: { x: number; y: number; frame: string }[] = [];
    const outline = (a: { x: number; y: number }, frame: string) => {
      for (const u of track.unitTiles(a.x, a.y)) marks.push({ ...u, frame });
    };
    const hovered = piece ? track.anchorOf(t.x, t.y) : null;
    for (const [k, a] of this.reclassLeft) {
      // a piece removed or relaid since is no longer the one that was left
      const p = track.get(a.x, a.y);
      const at = p && track.anchorOf(a.x, a.y);
      if (!at || at.x !== a.x || at.y !== a.y) this.reclassLeft.delete(k);
      else if (!hovered || key(hovered) !== k) outline(a, 'terrain/ghost_bad');
    }
    if (!piece || !hovered) {
      this.showReclassMarks(marks);
      this.status(
        this.reclassLeft.size
          ? STR.build.reclassLeft(what, this.reclassLeft.size)
          : STR.build.reclassIdle(what),
      );
      return;
    }
    const from = down ? this.stroke.entry(t, piece.kind === 'crossing') : undefined;
    const check = this.builder.checkReclass([t], tool.dir, from);
    this.placement = { check, at: t };
    // red only where something stops the conversion; track already converted is fine
    const fine = check.ok || check.reason === STR.build.reclass.nothing;
    outline(hovered, fine ? 'terrain/ghost_ok' : 'terrain/ghost_bad');
    this.showReclassMarks(marks);
    this.status(
      check.changes.length
        ? Object.keys(check.cost).length
          ? `${STR.build.reclassCost(what, costRich(check.cost))}${check.ok ? '' : ` (${placementReason(check)})`}`
          : STR.build.reclassFree(what)
        : (placementReason(check) ?? ''),
    );
  }

  /**
   * Repair: mend the piece under the cursor on a press, and every piece the cursor enters while the
   * button stays down, as the Upgrade tool walks a stroke. The piece under the cursor is outlined
   * whole, green when its price can be paid and red when no store holds it, with the price in the
   * status line. Mending is not an undo step: the price paid is gone for good.
   */
  private updateRepairTool(at: { x: number; y: number }, inMap: boolean) {
    // on a deck the bridge is meant: it is mended whole, from the ramp it starts with
    const on = this.pointed(at),
      over = isOff(on.y) ? this.builder.boreAt(on.x, on.y) : undefined,
      t = over ? { x: over.path[0][0], y: over.path[0][1] } : at;
    const inp = this.input;
    const track = this.builder.track;
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    const mend = (steps: { tile: { x: number; y: number } }[]) => {
      for (const s of steps) this.builder.repairTrack([s.tile]);
    };
    const down = inp.buttons.has(0);
    if (!down) mend(this.stroke.release());
    if (!inMap) {
      this.stroke.stop();
      for (const g of this.lineGhosts) g.visible = false;
      return;
    }
    if (down) mend(this.stroke.move(t, (p) => track.get(p.x, p.y)?.kind === 'crossing'));
    const check = this.builder.checkRepair([t]);
    if (!check.pieces.length) {
      this.showReclassMarks([]);
      this.status(track.get(t.x, t.y) ? STR.build.repairNothing : STR.build.repairIdle);
      return;
    }
    const frame = check.ok ? 'terrain/ghost_ok' : 'terrain/ghost_bad';
    const [anchor] = check.pieces;
    this.showReclassMarks(track.unitTiles(anchor.x, anchor.y).map((u) => ({ ...u, frame })));
    const price = STR.build.repairCost(costRich(check.cost));
    this.status(check.ok ? price : `${price} (${placementReason(check)})`);
  }

  /** The diamonds of the Upgrade, Downgrade and Repair tools: the frame carries the colour. */
  private showReclassMarks(marks: GhostTile[]) {
    if (!marks.length) {
      for (const g of this.lineGhosts) g.visible = false;
      return;
    }
    this.showGhosts(marks, true);
    for (let i = 0; i < marks.length; i++) this.lineGhosts[i].tint = 0xffffff;
  }

  private updateTerrainTool(t: { x: number; y: number }, inMap: boolean) {
    const tool = this.tool as { kind: 'terrain'; terrain: Terrain };
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    if (!inMap || !this.editor) {
      for (const g of this.lineGhosts) g.visible = false;
      return;
    }
    const tiles = this.editor.footprint(t.x, t.y),
      held = this.editor.paintRefusal(t.x, t.y, tool.terrain);
    while (this.lineGhosts.length < tiles.length) {
      const g = this.world.makeOverlaySprite('terrain/ghost_ok');
      g.alpha = 0.8;
      this.lineGhosts.push(g);
    }
    for (let i = 0; i < this.lineGhosts.length; i++) {
      const g = this.lineGhosts[i];
      if (i >= tiles.length) {
        g.visible = false;
        continue;
      }
      this.world.setSpriteFrame(g, 'terrain/ghost_ok');
      this.placeGhostAt(g, tiles[i].x, tiles[i].y, !held);
      g.tint = held ? BAD_TINT : 0xffffff;
    }
    this.status(held ?? STR.editor.brushHint);
    if (this.input.buttons.has(0)) {
      const key = `${t.x},${t.y},${tool.terrain},${this.editor.brushSize}`;
      if (key !== this.lastPaint) {
        this.lastPaint = key;
        this.editor.paint(t.x, t.y, tool.terrain);
      }
    } else this.lastPaint = '';
  }

  private updateSelectTool(t: { x: number; y: number }, inMap: boolean) {
    if (this.ghost) this.ghost.visible = false;
    this.ghostDiamond.visible = false;
    const picked = this.selectedBore;
    this.status(
      picked
        ? (picked.way === 'over' ? STR.build.bridgeSelected : STR.build.tunnelSelected)(
            STR.toolbar.trackClass[picked.cls],
            wayTiles(picked.cls, picked.path),
          )
        : '',
    );
    for (const c of this.input.clicks) {
      if (c.button === 0 && inMap) {
        // a bridge is picked on its deck or a ramp, a tunnel by its ramps
        const on = this.pointed(t),
          deck = isOff(on.y);
        this.selectBore(
          this.builder.track.get(on.x, on.y)?.bore
            ? (this.builder.boreAt(on.x, on.y) ?? null)
            : null,
        );
        // on a deck nothing under it is picked
        const pick = deck ? NOTHING_PICKED : pickAt(this.builder, this.landmarks, t.x, t.y);
        this.select(pick.station);
        this.selectBuilding(pick.building);
        this.selectDecor(pick.decor);
        this.selectLandmark(pick.landmark);
      }
    }
  }
  selectBuilding(b: Building | null) {
    if (this.selectedBuilding === b) return;
    this.selectedBuilding = b;
    this.onSelectBuilding?.(b);
  }
  selectLandmark(l: LandmarkItem | null) {
    if (this.selectedLandmark === l) return;
    this.selectedLandmark = l;
    this.onSelectLandmark?.(l);
  }
  selectDecor(d: Decor | null) {
    if (this.selectedDecor === d) return;
    this.selectedDecor = d;
    this.onSelectDecor?.(d);
  }

  removeAt(x: number, y: number): boolean {
    // what the store holds before and after is what came back: the refund share rounds down, so a
    // small piece can give nothing, and the player is told so rather than left to look at the bar
    // a stretch is refunded where it starts
    const bore = this.boreTarget(x, y),
      [bx, by] = bore ? bore.path[0] : [x, y];
    const store = this.builder.refundStoreAt(bx, by);
    const before = store ? new Map(store.held()) : null;
    const did = this.act(() => this.remove(x, y));
    if (did) {
      const back: Cost = {};
      if (store && before)
        for (const [id, n] of store.held()) {
          const gain = n - (before.get(id) ?? 0);
          if (gain > 0) back[id] = gain;
        }
      this.onRemoved?.(back, store ? this.builder.storeLabel(store) : null);
    }
    return did;
  }
  /** A piece came off the map by the player's hand: what came back, and to which store. */
  onRemoved: ((refund: Cost, store: string | null) => void) | null = null;
  private remove(x: number, y: number): boolean {
    if (this.outOfReach(x, y)) return false;
    const bore = this.boreTarget(x, y);
    if (bore) {
      if (this.selectedBore === bore) this.selectBore(null);
      return this.builder.removeBore(x, y);
    }
    const st = this.builder.stationAt(x, y);
    if (st) {
      if (this.selected === st) this.select(null);
      return this.builder.removeStation(st);
    }
    const bld = this.builder.buildingAt(x, y);
    // a platform comes down only bare: its rail or its road comes off first, the next use takes it
    if (bld && buildingDef(bld.id).bridge && this.builder.track.has(x, y))
      return this.builder.demolishTrack(x, y);
    if (bld && buildingDef(bld.id).bridge && this.builder.roads.has(x, y))
      return this.builder.removeRoad(x, y);
    if (bld) {
      if (this.selectedBuilding === bld) this.selectBuilding(null);
      return this.builder.removeBuilding(x, y);
    }
    const dec = this.builder.decorAt(x, y);
    if (dec) {
      if (this.selectedDecor === dec) this.selectDecor(null);
      return this.builder.removeDecor(x, y);
    }
    // a level crossing loses its road first, and stays plain track
    if (this.builder.roads.has(x, y)) return this.builder.removeRoad(x, y);
    // a tile stays dug when its track goes: the next use fills it
    return this.builder.demolishTrack(x, y) || this.builder.fillDug(x, y);
  }

  /** An undo or a redo changed the world: what was picked may no longer stand. */
  dropGone() {
    const { selected: s, selectedBuilding: b, selectedDecor: d, builder } = this;
    if (s && !builder.stations.includes(s)) this.select(null);
    if (b && builder.buildingAt(b.x, b.y) !== b) this.selectBuilding(null);
    if (d && builder.decorAt(d.x, d.y) !== d) this.selectDecor(null);
    if (this.selectedBore && !builder.bores.includes(this.selectedBore)) this.selectBore(null);
  }

  private status(s: string) {
    this.onStatus?.(s);
  }

  // ---------------------------------------------------------------- the placing tooltip (#336)

  /** The station kind of a harvest station's tool in hand (one with a `terrain`), else null. */
  private harvestTool(): string | null {
    const t = this.tool;
    return t.kind === 'station' && stationDef(t.defId).terrain ? t.defId : null;
  }

  /**
   * With a harvest station's tool in hand, the placing tooltip is the tooltip stack's root: for
   * the hovered tile, or for the tile it locked on, which keeps it while the pointer moves on. The
   * yield label floats over that tile where the station can stand. Over a panel or out of the
   * window the pointer has left the field: an open root closes and its label goes, a locked one
   * after its time. The game leaves the stack
   * alone while a tool is in hand (`Game.updateRtsTooltip`), and any other tool shows no root.
   */
  private updatePlacing(active: boolean, t: Tile, inMap: boolean) {
    const out = this.placing;
    const defId = this.harvestTool();
    this.placingHeld = null;
    if (!out || defId === null) {
      out?.label(null, null);
      return;
    }
    const inp = this.input;
    // as Game.hoverTip tells the stack where the pointer is: out of the window it has left the
    // field like over a panel, though the field stays active and its last place is still a tile
    const onField = active && inp.mouseInside;
    const here =
      onField && inMap
        ? {
            x: t.x,
            y: t.y,
            key: tipKey({ kind: 'tile', x: t.x, y: t.y, tool: `station:${defId}` }),
          }
        : null;
    const season = out.season();
    const build = (at: Tile) => () =>
      out.content(this.placingDoc(at.x, at.y, defId, season, out.frost()));
    if (onField)
      out.stack.hover(
        here?.key ?? null,
        inp.mouseX,
        inp.mouseY,
        here ? build(here) : () => out.content([]),
      );
    else if (!inp.overTips) out.stack.leave();
    const root = out.stack.fieldRoot;
    const kept = this.placingRoot;
    if (kept && root === kept.key && out.stack.isLocked(0)) this.placingHeld = kept;
    else this.placingRoot = here;
    const at = this.placingHeld ? kept : here;
    if (!at) {
      out.label(null, null);
      return;
    }
    // what it says follows the funds, the season and the tuning, a few times a second
    out.stack.update(at.key, build(at));
    const b = this.placingYield(at.x, at.y, defId, season, out.frost());
    out.label(b === null ? null : yieldLabel(b), b === null ? null : this.cornerOnScreen(at));
  }

  /** The placing tooltip of a `defId` on (x, y) in `season`. */
  private placingDoc(x: number, y: number, defId: string, season: Season, frost: number): TipDoc {
    const def = stationDef(defId);
    const check = this.builder.checkStation(x, y, defId, this.rot);
    return placingTip({
      name: def.name,
      // goods a store is short of are chips here, as in the status line (resTokens.ts)
      refusal: check.ok ? null : (placementReason(check) ?? ''),
      breakdown: check.ok
        ? harvestBreakdown(
            this.builder.map,
            x,
            y,
            defId,
            1,
            season,
            rules,
            undefined,
            this.placingIce(x, y, defId, frost),
          )
        : null,
      cargo: def.produces.filter((p) => p.level <= 1).map((p) => p.cargo),
      weeklyAtLevel1: weeklyOutput(1, 1, rules, defId),
    });
  }

  /** Units a week a level 1 `defId` would make on (x, y), null where it cannot stand. */
  private placingYield(
    x: number,
    y: number,
    defId: string,
    season: Season,
    frost: number,
  ): number | null {
    if (!this.builder.checkStation(x, y, defId, this.rot).ok) return null;
    const b = harvestBreakdown(
      this.builder.map,
      x,
      y,
      defId,
      1,
      season,
      rules,
      this.placingCells,
      this.placingIce(x, y, defId, frost),
    );
    return b?.perWeek ?? null;
  }

  /** What the ice would leave of a level 1 `defId` on (x, y), turned as held: 1 but for a harbour. */
  private placingIce(x: number, y: number, defId: string, frost: number): number {
    const site = { def: stationDef(defId), x, y, rot: this.rot };
    return iceMul(harbourIce(this.builder.map, frost, site), 1);
  }

  /** Where a tile's top corner is on the screen, in the canvas's pixels. */
  private cornerOnScreen(t: Tile): Point {
    const p = this.world.surfacePoint(t.x, t.y);
    const r = this.world.root;
    return { x: r.x + p.x * r.scale.x, y: r.y + (p.y - HALF_H) * r.scale.y };
  }

  /** A tool put down: the placing tooltip goes with it, and so does the label. */
  private dropPlacing() {
    if (this.placingRoot || this.placingHeld) this.placing?.stack.closeAll();
    this.placingRoot = null;
    this.placingHeld = null;
    this.placing?.label(null, null);
  }
}
