import {
  AlphaFilter,
  Assets,
  Container,
  Sprite,
  Rectangle,
  Graphics,
  Mesh,
  MeshGeometry,
  Text,
  Texture,
} from 'pixi.js';
import type { AtlasGenerator, AtlasRegistry, FrameInfo } from '../engine/atlas';
import {
  tileToWorld,
  worldToTile,
  worldToTileInt,
  depthKey,
  DIRS,
  Dir,
  DIR_DX,
  DIR_DY,
  ELEV_PX,
  HALF_W,
  HALF_H,
  TILE_H,
  type Vec2,
} from '../engine/iso';
import {
  Terrain,
  Biome,
  type GameMap,
  type PropInstance,
  type PropKind,
  idx,
  inBounds,
  terrainAt,
} from '../world/tiles';
import { EDGE_STRIP_TILES } from '../world/edgeStrip';
import type { RegionState } from '../world/regions';
import type { Camera } from '../engine/camera';
import { MATERIAL_COLORS, Material, materialAt } from './landscapeModel';
import { scaleReference, TREE_SCALE, isTree, type ScaleReference } from './assetScale';
import { SurfaceAssets, fieldFrames, fieldTexture, windowSprite } from './surfaceAssets';
import { sunLight } from './sunLight';
import { footGround, footScatter, type Foot } from './groundFit';
import { hash2 } from '../engine/rng';
import { Landscape } from './landscape';
import { BASE_HIDDEN } from './cliffFace';
import { depositTiles } from './depositMarks';
import { DirMarks } from './dirMarks';
import {
  footprintIndices,
  landmarkPlacement,
  LANDMARK_LAYER,
  treatmentOf,
  type DrawnLandmark,
} from './landmarkDraw';
import { landmarkDef } from '../data/content';
import { standOnGround, LEVEL_GROUND, type Ground } from './slope';
import { clearedByPaving, scatterFor } from './scatter';
import { ReefView } from './reefs';
import { RiverBanks } from './riverBankView';
import { palmAt } from './isle';
import type { Harbour } from '../sim/harbour';
import { levelAt, tileLevels } from '../world/elevation';
import { WaterMotion, lagsOf, type WaterWind } from './waterMotion';
import { ICE_BEARS, ICE_STEPS, icedAt, iceMoved, iceOf, NEVER } from '../sim/ice';
import { IceLife, RINKS, THIN_ICE, thawOf } from './iceLife';
import { LANE_TILE } from './water/lane';
import type { ShoreLight, WaterFrame } from './water/parts';
import { lightWater } from './water/shoreLights';
import { editedShore } from './water/shore';
import { surge } from './water/surge';
import { WaterMesh } from './water/waterMesh';
import { isRiver } from './waterPaint';
import { bedFor, railLevel, type RailBed } from '../world/railProfile';
import { DEFAULT_RELIEF, heightFactor, RELIEF_MAX } from './terrainRelief';
import { underPaintedWater } from './terrainMaterials';
import { doorstepChanges, pavingDoorsteps, type PavingDoor } from './townPaving';
import { PAL, type RGB } from '../art/palette';
import type { WearState } from '../sim/wear';
import type { Season } from '../sim/weather';
import type { WindState } from '../sim/wind';
import type { JoinSet, WornState } from '../art/trackIllustrated';
import {
  boreColumns,
  frameLine,
  tileVariant,
  joinedFrame,
  wornFrame,
  type TrackClass,
  type TrackGraph,
} from '../world/track';
import BRIDGE_KIT_JSON from './bridgeKit.json';
import {
  bridgeTileMeshes,
  destroyBridgeParts,
  GROUND_BOX,
  prepareSurface,
  SEAMS_FROM,
  WATER_TILES,
  WATERLINE,
  type BridgeSurfaces,
  BRIDGE_SURFACE_FILES,
  type BridgeParts,
} from './bridgeMeshes';
import {
  bridgeFaces,
  bridgeJoins,
  ACROSS,
  BALLAST_FALL,
  bridgePlan,
  linkedDecks,
  steppedDecks,
  trimmedDecks,
  deckAtOffset,
  deckSamples,
  NARROW,
  roadDeckSamples,
  type BridgeCarries,
  type BridgeSite,
  type Faces,
  type Joins,
} from './bridgeLayout';
import { multiplyTint } from './ghostTint';
import { HarvestHighlight } from './harvestHighlight';
import { groundOf as groundDataOf, type FrameGround } from '../art/buildingGround';
import { windowPanes } from '../art/buildingWindows';
import { buildingYard, footprintTiles, sameYard, yardTiles, type Yard } from './buildingYard';
import { plinthColour, plinthOf, plinthShapes } from './plinth';
import {
  CELL_BLOCKED,
  CELL_FIELD,
  CELL_OPEN,
  RUN_S,
  RUN_W,
  readSite,
  type FieldCell,
  type FieldFrame,
  type FieldPicture,
} from './wheatField';
import { FIELD_BUDGET_MS, WheatFields, type WheatHost } from './wheatFields';
import { BuildingLife } from './buildingLife';
import { DesertWind } from './desertWind';
import { Puddles } from './puddles';
import { TreeSway } from './treeSway';
import { LeafFall } from './leafFall';
import { AmbientLife } from './ambientLife';
import { Wildlife } from './wildlife';
import { doorSides, edgeOffset, roadCode, roadSides } from './roadShape';
import { paintedRoads } from './roadPaint';
import { RoadWalk, roadWalks } from './roadWalk';
import { crossingAxis, levelCrossingFrame } from './levelCrossing';
import { straightOf, type RailTile } from './linesideRules';
import {
  AtmosphereTint,
  keepTinted,
  setOwnTint,
  shareOf,
  steelNight,
  steelShare,
  writeTint,
} from './atmosphere';
import { wholePixel } from './pixelGrid';
import { cullByChunk } from './chunkCull';
import { Dressing } from './dressing';
import type { DressingSite } from './dressingRules';
import { blockOfTile, type StripMesh } from './edgeStripMesh';
import { EdgeStripView } from './edgeStripView';
import { CALM_TILES, COAST_TILES, paintCoast, seaCovers } from './edgeCoast';
import { treeStands } from './treeGround';
import { insideAt, lampLightAt, surfaceVersions, type TileRect } from './fx';
import { isPost } from './seasonCoat';
import type { SupplyKind } from '../sim/catenary';
import { NOTHING_DUG, TunnelGlass, type DugView } from './tunnelGlass';
import { canvasPortalArt } from './tunnelPortalArt';
import { layerPortals, TunnelPortals } from './tunnelPortals';
import { tieOffsets, type Footprint } from './depthTies';
import { Slices } from './slices';
import { lineDepth, ON_LINE, PARAPET_LAYER } from './lineDepth';
import { keepOrderIncrementally } from './incrementalSort';
import { tubeUnheld, underBeam, underTube } from '../art/tubeArt';
import { GuidewayExtras } from './guidewayExtras';
import { beamSprite, RaisedBeams, type BeamSite } from './raisedBeam';
import { BoreView } from './boreView';
import { UP_TILE_PX } from '../sim/body';
import { bothBelow, CAR_OVER } from './rideDepth';
import { SpanView } from './spanView';
import { trackTile, type TrackTile } from './trackLay';
import { dropOf } from './belowPath';
import { tileLines, type StretchHold } from './overheadPlan';
import { ABOVE, isOff, offsetOf, onRampOf, rampOf, type Bore } from '../world/below';
import { deckUnder, LEVEL_TILES } from '../world/clearance';
import { bedAlong, bedBelow } from './raisedRail';
import {
  HyperTubes,
  tubeCrosses,
  tubeDir,
  type TubeDir,
  hallLayer,
  onPylon,
  terminalLayer,
  tubeSprites,
  type TubeSite,
} from './hyperTube';
import type { ShedRail } from './shedRails';
import { pictureFile } from '../engine/pictureFile';
import { TITLE_FONT } from './mapMarkers';

/** The alpha of the veil over an uncharted chunk beside the land: the usual, and the see-through one. */
const VEIL_DARK = 0.62;
const VEIL_LIGHT = 0.18;
/** Tiles a hill or a treetop at a chunk's upper edges may stand up past it (`fogHem`). */
const HEM_TILES = 3;
/** The brightness of a peak's bare rock, which its light is rolled off for (sunLight.ts). */
const ROCK_LUMA = 150;

export type BridgeStyle = 'textured' | 'kit' | 'procedural';
/** One bridge tile as the game knows it, for the textured style (setTexturedBridges). */
export type TexturedBridge = Omit<BridgeSite, 'deck'> & {
  /** The height stored for the deck, in levels; absent where it is automatic. */
  height?: number;
  /** Rail, or a road where the platform has a road and no rail (bridgeSpan's road case). */
  carries: BridgeCarries;
  /** Over water: supports stand in it, and the deck never sinks below the waterline's. */
  water: boolean;
  /** The bridge's upgrade level. */
  level: number;
};

/**
 * Tile offsets at which a textured bridge tile notices the ground under it and in front of it
 * (toward +x +y, as far as bridgeMeshes.ts looks for ground hiding its supports).
 */
const GROUND_AT = [-0.45, 0, 0.45, 0.55, 1, 1.5, 1.95],
  GROUND_SAMPLES = GROUND_AT.flatMap((a) => GROUND_AT.map((b) => [a, b]));

/** Measured kit geometry in world px (tools/bridge-kit.mjs). */
const BRIDGE_KIT = BRIDGE_KIT_JSON as Record<
  string,
  { thickness?: number; height?: number; length?: number; along?: number }
>;

const CHUNK = 8;
/**
 * The depth layer (`setStructure`) from which a structure is a marker floating over the ground,
 * a notice or a warning: nothing is built under it, so no nature gives way to it.
 */
const MARKER_LAYER = 45;
/** How far (tiles) from a stretch's columns a road still changes how it is drawn. */
const ROAD_REACH = 3;
/** How far (world px) past the view's edge a water ripple is still drawn. */
const RIPPLE_MARGIN = 20;

/** Do two lists hold the same numbers in the same order? */
function sameNumbers(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * The tiles of a `w` x `h` map whose centres can lie in `view` grown by `margin` world px on
 * every side, as rows: `y0` to `y1`, and in row y from `x0(y)` to `x1(y)` (an empty row has
 * `x0(y) > x1(y)`). Each bound reaches one tile further than the exact edge, so a caller that
 * tests the centre itself sees every tile that passes in the same order as a scan of the whole
 * map, row by row.
 */
export function viewTileRows(
  view: { x: number; y: number; w: number; h: number },
  margin: number,
  w: number,
  h: number,
) {
  // a tile centre is at ((x - y) * HALF_W, (x + y) * HALF_H)
  const u0 = (view.x - margin) / HALF_W,
    u1 = (view.x + view.w + margin) / HALF_W,
    s0 = (view.y - margin) / HALF_H,
    s1 = (view.y + view.h + margin) / HALF_H;
  return {
    y0: Math.max(0, Math.floor((s0 - u1) / 2) - 1),
    y1: Math.min(h - 1, Math.ceil((s1 - u0) / 2) + 1),
    x0: (y: number) => Math.max(0, Math.floor(Math.max(y + u0, s0 - y)) - 1),
    x1: (y: number) => Math.min(w - 1, Math.ceil(Math.min(y + u1, s1 - y)) + 1),
  };
}
/** How far off a road deck's run (tiles) the bank's ground it meets is read (`roadDeckProfile`). */
const BANK_READ = 0.02;

/**
 * Props a railway cuts instead of pushing aside. A wheat field lies over its whole tile, so
 * moved beside the rails it would land half on the next tile and over the sleepers; the track
 * cuts it, and the field shows again when the track goes.
 */
const CUT_BY_TRACK: ReadonlySet<PropKind> = new Set<PropKind>(['wheat']);

/** An illustrated picture: more texels than world pixels (an atlas `resolution` above 1). */
function illustrated(f: FrameInfo) {
  return f.texture.frame.width / f.w > 1;
}

/** The structure id of a landmark's picture. */
const LANDMARK_PREFIX = 'landmark:';
const landmarkId = (id: number) => `${LANDMARK_PREFIX}${id}`;

/** The `?` over a spotted landmark: a dark disc with the glyph, shining at its own colour at night. */
function questionMark() {
  const c = new Container({ cullable: true, label: 'emissive' });
  c.addChild(
    new Graphics()
      .circle(0, 0, 9)
      .fill({ color: 0x000000, alpha: 0.72 })
      .circle(0, 0, 9)
      .stroke({ color: 0xf2d27a, width: 1.5 }),
  );
  const glyph = new Text({
    text: '?',
    style: { fontFamily: TITLE_FONT, fontSize: 14, fontWeight: 'bold', fill: 0xf2d27a },
  });
  glyph.anchor.set(0.5);
  c.addChild(glyph);
  return c;
}
/**
 * The structures that stand on a rail: signals and catenary. On a dug tile they are inside the
 * mountain, where the Drill's glass shows them; anything else stays over the surface (a notice).
 */
const ON_THE_RAIL = /^(decor|supply|building):/;
/** How many tiles from a cutting or a portal no peak picture stands. */
const PEAK_CLEAR = 2;

/** What fits one building to the ground, beside its picture (`setStructure`). */
interface GroundFitSprites {
  /** it stands over water, whose shader throws its shade on the bottom (water/boats.ts) */
  overWater: boolean;
  /** The soft shadow it casts, in the contact ground layer. */
  shadow: Sprite;
  /** The shade over its picture's foot, drawn right after the picture. */
  foot: Sprite;
  /** Weeds and pebbles over the front of its base, in its depth. */
  weeds: Sprite;
  /** The texture they are drawn on, the building's own; null when nothing grows. */
  weedsTexture: Texture | null;
  /** The picture's anchor in tiles. */
  anchor: { x: number; y: number };
  /** The picture's feet and the tile it stands on, which the weeds grow from. */
  feet: readonly Foot[];
  x: number;
  y: number;
  /** What the weeds were last drawn for: the feet, and the tile with its ground. */
  drawn: { feet: readonly Foot[]; on: string } | null;
}

/**
 * Show `texture` as a building's weeds and free the one shown before: each building has its own
 * (the shadow's and the foot's are shared by every building with the same picture).
 */
function showWeeds(fit: GroundFitSprites, texture: Texture | null, slices: Slices) {
  const old = fit.weedsTexture;
  fit.weedsTexture = texture;
  if (!fit.weeds.destroyed) fit.weeds.texture = texture ?? Texture.EMPTY;
  slices.redraw(fit.weeds);
  old?.destroy(true);
}

/** What a building's yard was worked out from, besides its footing's own site. */
interface YardRead {
  sandy: boolean;
  /** the street doors of the places in its footprint */
  doors: readonly PavingDoor[];
  /** the tiles asked whether a path can run on to them, and the answers */
  probes: { x: number; y: number; open: boolean }[];
}

/**
 * What fits one building to the ground under it beyond its ground fit (#436): its yard, which the
 * painter wears into the ground, and the plinth under its picture where the ground drops away.
 */
interface Footing {
  frame: string;
  ground: FrameGround;
  scale: number;
  /** its anchor, the footprint's centre, in map tile coordinates */
  x: number;
  y: number;
  /** the tile it was placed on (`setStructure`), whose ground height its picture stands at */
  tx: number;
  ty: number;
  yard: Yard;
  /** what `yard` read of the world (`yardStands`) */
  read?: YardRead;
  /** the colour of its walls' base (`baseColour`), which its plinth is built in */
  wall: RGB | null;
  /** how far (world px) its picture is lifted onto the highest ground under its foot */
  lift: number;
  /** the plinth, drawn just under its picture; null where the ground under it is level */
  plinth: Graphics | null;
  /** what the plinth was last drawn for */
  drawn: string;
}

/** Put a building's ground fit where its picture `s` stands, at its scale and depth. */
function placeGroundFit(fit: GroundFitSprites, s: Sprite) {
  fit.shadow.position.copyFrom(s.position);
  fit.foot.position.copyFrom(s.position);
  fit.foot.scale.copyFrom(s.scale);
  fit.foot.zIndex = s.zIndex + 0.005;
  fit.weeds.position.copyFrom(s.position);
  fit.weeds.zIndex = s.zIndex + 0.02;
}

/** What stands in for worn frames not drawn yet: a rust that multiplies the ballast's colour. */
const WEAR_TINT: Record<WornState, number> = {
  degraded: 0xd8b070,
  unusable: 0xb05040,
};
/** Two colours multiplied channel by channel, as a tint does. */
function multiplyColour(a: number, b: number): number {
  const ch = (shift: number) => Math.round((((a >> shift) & 255) * ((b >> shift) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The tile and frame each structure's sprite was last stood with. */
const stoodAs = new WeakMap<Sprite, string>();

/**
 * Isometric world view. Ground tiles live in chunked static containers (culled per chunk);
 * everything with height lives in one depth-sorted object layer so trains can pass behind trees.
 */
/** The frames of a line on a beam (`onBeam`): they stand over the ground. */
const STANDING_TRACK = /_maglev(_|$)/;
/** How many tiles toward the camera a tree, and a house, reaches up over a line on the ground. */
const FAINT_TILES = { tree: 2, house: 1 };
/** Two tubes on a tile. */
const TUBE_OVER_TUBE = /^track\/crossing_hyperloop_hyperloop_/;
/**
 * What lies on the ground of a tile whose sound track shows `frame` and whose beds are `tile`: the
 * lines that stand off it are drawn on their own, and leave their shadows.
 */
export function onGround(frame: string, tile: RailBed | undefined): string {
  const m = /^track\/crossing_([a-z]+)_([a-z]+)_(\d)$/.exec(frame);
  if (!m) return tile?.raised ? underBeam(frame) : underTube(frame);
  const [, upper, lower, rot] = m,
    up = (cls: string, alongX: boolean) =>
      cls === 'hyperloop' || !!bedAlong(tile, alongX ? 'x' : 'y')?.raised,
    x = Number(rot) % 2 === 1;
  return up(upper, x) ? underBeam(frame, up(lower, !x)) : frame;
}
/** Where along its tile the height of a line off the ground is read. */
const BEAM_STEPS = Array.from({ length: 9 }, (_, i) => i / 8 - 0.5);
/** Rows of tiles from a far edge that a crest over the sea lies in, and its height, world px. */
const CREST_TILES = 1.6,
  CREST_DROP = 14;
/** Where each prop and scatter picture stands, in tiles. */
const PROP_BASE = new WeakMap<Sprite, { x: number; y: number }>();
/** The props no taller than a wagon's wheels, and their sprites. */
const LOW_PROPS: ReadonlySet<PropKind> = new Set([
  'flowers',
  'bush',
  'stump',
  'log',
  'fern',
  'mushrooms',
  'heather',
  'dryshrub',
]);
const LOW = new WeakSet<Sprite>();
/** Tree sprites whose base lies on painted water or bare rock (treeGround.ts): never drawn. */
const OFF_GROUND = new WeakSet<Sprite>();

export class WorldRenderer {
  readonly root = new Container();
  readonly ground = new Container();
  readonly track = new Container();
  /**
   * The level-crossing decks (#309, #329) laid over the track where a road crosses it: over the
   * track and under the ground lights, the harvest highlight and everything that stands.
   */
  readonly crossings = new Container();
  /** Snow lies on the bridges' parapets. */
  private snowy = false;
  /** The shapes of the bridges, which the water's light over the night leaves out. */
  private readonly waterCover = new Container({ eventMode: 'none' });
  /** The boards and rails of timber decks: over the track piece, under what crosses it. */
  private readonly plankings = Object.assign(new Container(), { sortableChildren: true });
  /** The trains' shadows (trainShadow.ts), over the rails and under everything that stands. */
  readonly trainShade = new Container();
  readonly platforms = new Container();
  /** Piers of bridges carried over land, standing on the ground under their decks. */
  private piers = new Container();
  private pierGraphics = new Map<number, Graphics>();
  private platformSprites = new Map<number, Sprite>();
  private platformMasks = new Map<number, Graphics>();
  readonly objects = new Container();
  /** The night and season colour over the objects (`setAtmosphereTint`). */
  private readonly atmosphere = new AtmosphereTint(this.objects);
  /** The pictures of buildings wider than a tile, each tile's part at its own depth. */
  private readonly slices = new Slices(this.objects);
  readonly overlay = new Container(); // cursors, ghosts – drawn over objects
  /** arrows over the ghosts: which way a signal governs, where a piece is open */
  readonly dirMarks = new DirMarks(this.overlay);
  readonly fog = new Container();
  /** additive ground lights (per-tile lighting), drawn over track and under objects */
  readonly lights = new Container();
  /**
   * The tiles a harvest station counts, lit over the ground and its lights and under objects; no
   * night darkens it.
   */
  readonly harvest: HarvestHighlight;
  /** chimney smoke, the crane's load and the windmills' sails */
  readonly buildingLife: BuildingLife;
  /** the trees in the wind */
  readonly treeSway = new TreeSway();
  /** leaves, blossom and powder snow on the wind */
  readonly leafFall = new LeafFall();
  /** birds over the forest, animals by the farms, a flag and figures on the stations */
  readonly ambient: AmbientLife;
  /** skaters and fishermen on frozen water; the game says where people live */
  readonly iceLife: IceLife;
  /** which harbours keep a tug that breaks the ice; the game says (game.ts) */
  tugAt: (harbour: Harbour) => boolean = () => false;
  /** the birds and the wild animals */
  readonly wildlife: Wildlife;
  /** the puddles the rain leaves */
  readonly puddles: Puddles;
  /** tumbleweeds and drifting sand */
  readonly desertWind: DesertWind;
  /** the coast along the map's edges (edgeCoast.ts), painted again when the ground there moves */
  private readonly coast = new Graphics();
  private coastStale = false;
  /** out-of-map void ring */
  readonly border = new Container();
  /** The edge strip behind the map, under the ground, and before it, over all that stands. */
  readonly stripBack = new Container();
  readonly stripFront = new Container();
  /** The rocks in the strip's sea, behind the map and before it (reefs.ts), once it is there. */
  private readonly reefBack = new Container();
  private readonly reefFront = new Container();
  private reefs: ReefView | null = null;
  /** The strip's blocks, each shown while the region beside it is revealed. */
  private readonly strip = new EdgeStripView(this.stripBack, this.stripFront, (region) =>
    this.regions.isRevealed(region),
  );
  /** Hears what tiles past the map the strip stands on now, whenever that changes. */
  onStripReach: ((reach: TileRect[]) => void) | null = null;
  /** The void ring's sprites by the strip block that stands on them (`ringKey`). */
  private ringBlocks = new Map<number, Sprite[]>();
  private trackSprites = new Map<number, Sprite>();
  /** rails on the floors of depots (`shedRails`), by tile */
  private shedSprites = new Map<number, Sprite>();
  /** The Hyperloop Tube's pieces over its tiles, in the objects layer. */
  readonly tubes = new HyperTubes(this.objects);
  /** The guideway's beam where it stands off the ground, in the objects layer. */
  readonly beams = new RaisedBeams(this.objects);
  /** What lies over the guideway's pictures on the ground: its ends, and snow. */
  private readonly guideway = new GuidewayExtras(this.objects);
  /**
   * Where the guideway on tile (x, y) stops: the sides it has a port on with no guideway beyond, a
   * depot's included. The game says; without it a guideway shows no end.
   */
  guidewayEnds: (x: number, y: number) => readonly Dir[] = () => [];
  private beamEnds(x: number, y: number, along: boolean) {
    const ends = this.guidewayEnds(x, y);
    return { down: ends.includes(along ? Dir.E : Dir.S), up: ends.includes(along ? Dir.W : Dir.N) };
  }
  /** The tube's tiles inside a terminal, and the depth of its hall's picture (`setShedRails`). */
  private readonly tubeHalls = new Map<number, number>();
  /** The tube a terminal shows on tiles without track of the player's: their frames. */
  private readonly shedTubes = new Map<number, string>();
  /** The frame each track sprite shows (`setTrack`): a plain straight takes a level crossing. */
  private trackFrames = new Map<number, string>();
  /** moves when a track or a road does: what stands along the lines follows it (dressing.ts) */
  private lineVersion = 0;
  /** The level-crossing decks by tile, and the meshes of those on a climbing straight. */
  private decks = new Map<number, Sprite>();
  private deckMeshes = new Map<number, Mesh>();
  private structures = new Map<string, Sprite>();
  /**
   * The tile ground under the painted landscape. A built tile is its frame (`groundFrames`) and
   * whether it shows (`groundShown`); it has a sprite only while it shows, made when its block is
   * in view (`showTile`) and kept, in view or not, until the paint covers the tile. Under the
   * painted landscape none shows, so none is held.
   */
  private groundSprites: (Sprite | undefined)[] = [];
  private groundFrames: (FrameInfo | undefined)[] = [];
  private groundShown = new Uint8Array(0);
  /** The block each built tile's sprite goes in. */
  private groundBlockOf: Container[] = [];
  /** the tiles of each block of ground, and the blocks a season change has not yet tinted */
  private readonly groundBlocks = new Map<Container, number[]>();
  private readonly staleGround = new Set<Container>();
  private fogShapes = new Map<number, Graphics>();
  /**
   * The veil over what stands up past a chunk's upper edges where nothing beyond them is known. It
   * shows as the map's rim goes (`showRim`): the sea there needs no veil.
   */
  readonly fogHem = new Graphics({ visible: false });
  /** regions whose ground and props have been built */
  private builtRegions = new Set<number>();
  /** The built water tiles: the frame name each one's animation goes by. */
  private readonly groundWater = new Map<number, string>();
  /** The water tiles drawn anew since the last step of the animation: they show its first frame. */
  private readonly freshWater = new Set<number>();
  private waterPhase = 0;
  private waterFrame = 0;
  /** number of void tiles drawn around the playable map */
  static readonly BORDER = 8;
  private propSprites = new Map<number, Sprite[]>();
  /** The prop sprites that track cuts rather than displaces (CUT_BY_TRACK). */
  private cutSprites = new WeakSet<Sprite>();
  /** The prop sprites of deposits (coal, oil): a road hides no deposit, as the player needs it. */
  private deposits = new WeakSet<Sprite>();
  /** The prop sprites that town paving hides (`clearedByPaving`): bushes, flowers, rocks. */
  private paveCleared = new WeakSet<Sprite>();
  /** The tree sprites: one whose base a bank covers is not drawn (`baseCovered`). */
  private trees = new WeakSet<Sprite>();
  /** Visual-only nature (scatter.ts) per tile, with each sprite's offset inside its tile. */
  private scatterSprites = new Map<number, { s: Sprite; ox: number; oy: number }[]>();
  /** Stations, buildings and placed decor, as the game knows them; scatter keeps clear. */
  occupied: (x: number, y: number) => boolean = () => false;
  /** Tiles that must render flat (track / station on hill). */
  private flattened = new Set<number>();
  /** The Drill's work as the game keeps it; handed in before anything is placed on it. */
  underground: DugView = NOTHING_DUG;
  /** The store and its version as what stands on it last followed them (`followDug`). */
  private followed = { under: NOTHING_DUG as DugView, version: 0 };
  /** The portals in the ordinary view; the glass shows them as outlines. */
  readonly portals: TunnelPortals;
  /** The Drill's view of the mountains (`setGlass`), under the track and all that stands. */
  private readonly glassLayer = new Container();
  /** Its part that stands in front of a rail: over the track, under the objects. */
  private readonly glassOver = new Container();
  private glass: TunnelGlass | null = null;
  private glassOn = false;
  /** Whether the Drill's glass shows the mountains now. */
  get glassShown() {
    return this.glassOn;
  }
  /** Whether a contact wire hangs over tile (x, y): no telegraph pole stands beside it. */
  wired: (x: number, y: number) => boolean = () => false;
  /** A wire was hung or taken down: what stands along the lines is planned again. */
  wiresChanged() {
    this.lineVersion++;
  }
  /**
   * The ghost of the wire tool: the wires and masts a drag would hang over `tiles`, none for an
   * empty list. The game sets it.
   */
  wireGhost: ((tiles: readonly { x: number; y: number }[], kind: SupplyKind) => void) | null = null;
  private glassFloor = 0;
  /** The tiles' levels while none moves: the sheet reads each of them several times. */
  private glassLevels: Uint8Array | null = null;
  /** Counts what the glass follows of the ground: a level moved, a tile flattened, a cut carved. */
  private sheetMoves = 0;
  /** The landscape's state when the portals last read the ground: failed, it stands differently. */
  private portalsFailed = false;
  /** Rail profile over each straight track tile (world/railProfile.ts). */
  private railBeds = new Map<number, RailBed>();
  /** Track tiles whose rail bends or climbs: the piece is a mesh that follows the profile. */
  private trackMeshes = new Map<number, Mesh>();
  readonly landscape: Landscape;
  private summitSprites = new Map<number, Sprite>();
  private terrainVisibilityVersion = -1;
  private structureAnchors = new Map<
    string,
    { x: number; y: number; dx: number; dy: number; marker: boolean }
  >();
  readonly surfaces = new SurfaceAssets();
  private windowLights = new Map<string, Sprite>();
  /** seconds until the windows by the water are looked for again */
  private shoreLit = 0;
  /** The warm pool of light each lit building throws on the ground at night, by structure. */
  private lightPools = new Map<string, Sprite>();
  /** The landmarks as the game last handed them in (`setLandmarks`). */
  private landmarkItems: readonly DrawnLandmark[] = [];
  /** Per landmark id: its window light and its `?` marker, which the picture's structure keeps. */
  private landmarkLights = new Map<number, Sprite>();
  private landmarkMarks = new Map<number, Container>();
  /** The tiles under a drawn landmark: no vegetation shows there and no scatter grows. */
  private landmarkCover = new Set<number>();
  /** Each building's fit to the ground (groundFit.ts), keyed like its structure. */
  private groundFits = new Map<string, GroundFitSprites>();
  /** The buildings' cast shadows: on the ground, under the track and everything that stands. */
  private contactGround = new Container({ cullableChildren: true });
  /** The terrain dressing's flat pieces: paths and crops, over the ground and under the track. */
  private readonly dressingGround = new Container();
  /** Fences, hedges, paths, crops and small goods round the places (dressing.ts); picture only. */
  readonly dressing: Dressing;
  /** The places that are dressed, as the game has them (dressingSites.ts); the game sets it. */
  dressingSites: () => readonly DressingSite[] = () => [];
  /** Each building's yard and plinth, keyed like its structure. */
  private footings = new Map<string, Footing>();
  /** Whether a road lies on tile (x, y) (src/sim/roads.ts): a door path runs on to it. */
  roadAt: (x: number, y: number) => boolean = () => false;
  /** The street doors of every place (`setCity`), by the tile they are in. */
  private doorsByTile = new Map<number, PavingDoor[]>();
  /** The same doors by the tile each reaches: a road there runs an arm to its door. */
  private doorsByReach = new Map<number, PavingDoor[]>();
  /** The road tiles as the renderer last heard of them (`setRoads`, `roadChanged`). */
  private roads = new Set<number>();
  /** The code of each road tile as the painter was last handed it (`roadCode`, roadShape.ts). */
  private roadCodes = new Map<number, number>();
  /**
   * The tiles a bridge deck is drawn on, in any style, as last drawn (`setTexturedBridges`): a
   * road there is the deck, and the painter is handed it as such (`paintedRoads`).
   */
  private bridgeDecks = new Set<number>();
  /**
   * Where walkers are drawn on the roads (#477), by the codes the painter was handed; the people
   * renderer finds it by this renderer's object layer (`roadWalks`).
   */
  readonly roadWalk = new RoadWalk(
    () => this.map,
    (x, y) => {
      const k = y * this.map.w + x;
      // no road is painted on the town paving
      return this.city.has(k) ? -1 : (this.roadCodes.get(k) ?? -1);
    },
  );
  private waterDetails = new Graphics();
  private waterClock = 0;
  private rippleRefresh = 0;
  /** Whether all water moves (the setting); off, the still water of before #365. */
  movingWater = true;
  /** the water's own drawing; null under Node or without WebGL, where the painted water shows */
  readonly water: WaterMesh | null = null;
  private lags: ((i: number) => number) | null = null;
  private readonly forWater: WaterFrame & { tint: [number, number, number] } = {
    dt: 0,
    clock: 0,
    view: { x: 0, y: 0, w: 0, h: 0 },
    zoom: 1,
    wind: { strength: 0, tile: { x: 1, y: 0 } },
    rain: 0,
    night: 0,
    tint: [1, 1, 1],
    life: 1,
    afloat: [],
    afloatCount: 0,
    standing: [],
    standingVersion: 0,
    lanterns: [],
    harbours: [],
    ice: { frost: 0, thaw: 0, snow: 0, rinks: new Float32Array(4 * RINKS) },
    shoreLights: [],
  };
  /** The game is paused: the boats and the swans stay where they are. */
  paused = false;
  /**
   * How much of the water's small life shows, 0 to 1: the far view fades it out, where a ripple is
   * thinner than a pixel and the whole land's would be drawn at once.
   */
  waterLife = 1;
  /** The veil over an uncharted chunk beside the land: dark, or (the setting) a light one. */
  private veil = VEIL_DARK;
  /** The chunks not yet bought show through a light veil (the setting). */
  set chunkPreview(on: boolean) {
    const veil = on ? VEIL_LIGHT : VEIL_DARK;
    if (veil === this.veil) return;
    this.veil = veil;
    this.rebuildFog();
  }
  /** The wind the water moves in (`Weather`); the game sets it each frame. */
  wind: WaterWind | undefined;
  /** How much rain shows, 0 to 1, for the rings on the water; the game sets it each frame. */
  rain = 0;
  private waterMotion: WaterMotion | undefined;
  private view: { x: number; y: number; w: number; h: number } | null = null;
  /** The wheat fields' pictures (#444), one per field tile's sprite. */
  private wheat: WheatFields;
  /** What the fields' pictures read of the world (`fieldSite`). */
  private wheatHost: WheatHost;
  /**
   * The variants' pictures the fields are coloured from: undefined before they are asked for,
   * 'wait' while they are read, null where none can be.
   */
  private fieldFrames: readonly (FieldFrame | null)[] | null | 'wait' | undefined = undefined;
  /**
   * The footprint tiles of the buildings with ground data, with the sides a field runs up to
   * (RUN_W, RUN_S); worked out again after a building or its door paths change.
   */
  private fieldRuns: Map<number, number> | null = null;
  /**
   * How the fields' pictures read the variants' atlas frames (0 to 2, null for one the atlas lacks)
   * and are made into textures: through a canvas, which Node has none of, so there the sprites
   * keep their atlas frames. Tests hand in their own.
   */
  fieldArt: {
    frames(
      frames: readonly (FrameInfo | null)[],
    ): Promise<(FieldFrame | null)[]> | (FieldFrame | null)[] | null;
    texture(p: FieldPicture): Texture;
  } = {
    frames: (frames) =>
      typeof document === 'undefined' || typeof createImageBitmap === 'undefined'
        ? null
        : fieldFrames(frames),
    texture: (p) => fieldTexture(p),
  };

  constructor(
    readonly atlas: AtlasRegistry,
    readonly map: GameMap,
    readonly regions: RegionState,
  ) {
    if (WaterMesh.possible())
      this.water = new WaterMesh({
        map,
        elevation: (x, y) => this.elevationOf(x, y),
        line: (x, y) => this.railBeds.get(idx(map, x, y))?.axis,
        revealed: (x, y) => this.isBuilt(x, y),
        lag: (i) => (this.lags ??= lagsOf(map))(i),
        lost: () => {
          this.coast.renderable = true;
          this.landscape.paintWater();
          this.waterMotion?.drawLayers();
          for (const f of this.groundFits.values()) if (f.overWater) f.shadow.visible = true;
        },
      });
    this.landscape = new Landscape(
      map,
      this.flattened,
      this.railBeds,
      undefined,
      this.water !== null,
    );
    this.harvest = new HarvestHighlight(map, (x, y) => this.surfacePoint(x, y));
    this.buildingLife = new BuildingLife(this.atlas, this.objects, this.surfaces);
    this.buildingLife.roofed = (x, y) => this.spans.covers(x, y);
    this.ambient = new AmbientLife(this.atlas, this.objects, map, (x, y) => {
      const i = y * map.w + x;
      return this.trackFrames.has(i) || this.roads.has(i);
    });
    this.wildlife = new Wildlife(this.atlas, this.objects, map, {
      clear: (x, y) => {
        if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
        const i = idx(map, x, y);
        return (
          this.isBuilt(x, y) &&
          !this.trackFrames.has(i) &&
          !this.trackSprites.has(i) &&
          !this.roads.has(i) &&
          !this.landmarkCover.has(i) &&
          !this.city.has(i) &&
          !this.occupied(x, y) &&
          !this.dressing.covers(x, y) &&
          !map.props.get(i)?.some((p) => p.kind === 'wheat')
        );
      },
      town: (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h && this.city.has(idx(map, x, y)),
      elevation: (x, y) => this.elevationOf(x, y),
    });
    this.desertWind = new DesertWind(
      this.objects,
      (x, y) => {
        const tx = Math.round(x),
          ty = Math.round(y);
        if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return false;
        const i = idx(map, tx, ty);
        return (
          map.biome[i] === Biome.Desert &&
          map.terrain[i] === Terrain.Sand &&
          this.isBuilt(tx, ty) &&
          !map.props.has(i) &&
          !this.occupied(tx, ty) &&
          !this.trackSprites.has(i) &&
          !this.roads.has(i)
        );
      },
      (x, y) => this.surfacePoint(x, y),
    );
    this.puddles = new Puddles(
      map,
      this.contactGround,
      (x, y) => this.surfacePoint(x, y),
      (x, y) => {
        const i = idx(map, x, y);
        return (
          this.isBuilt(x, y) &&
          !this.occupied(x, y) &&
          !this.trackSprites.has(i) &&
          !this.scatterSprites.has(i) &&
          !this.roads.has(i) &&
          !this.paved(i)
        );
      },
    );
    this.waterMotion = new WaterMotion(
      this.map,
      (x, y) => this.elevationOf(x, y),
      (x, y) => this.isBuilt(x, y),
    );
    this.waterMotion.layered = this.water === null;
    this.waterMotion.iced = (x, y) => this.closed(x, y);
    this.wheat = new WheatFields(map.w, map.h);
    this.wheatHost = {
      site: (x, y) => this.fieldSite(x, y),
      frames: () => this.readFieldFrames(),
      texture: (p) => this.fieldArt.texture(p),
      view: () => this.view,
    };
    this.landscape.root.visible = false;
    this.root.on('destroyed', () => {
      this.surfaces.destroy();
      for (const fit of this.groundFits.values()) showWeeds(fit, null, this.slices);
      this.wheat.destroy();
      this.portals.destroy();
    });
    roadWalks.set(this.objects, this.roadWalk);
    // the ground lights stand on the surface, and move only when it does
    surfaceVersions.set(this.lights, () => this.landscape.surfaceVersion);
    this.objects.sortableChildren = true;
    this.bores = new BoreView({
      objects: this.objects,
      levelAt: (x, y) => levelAt(map, x, y),
      levelPx: () => this.levelPx,
      water: (x, y) =>
        x >= 0 && y >= 0 && x < map.w && y < map.h && map.terrain[idx(map, x, y)] === Terrain.Water,
      tint: (x, y) => this.nightColour(idx(map, x, y)),
      track: (frame, x, y, level) => this.stretchTrack(frame, x, y, level),
      decked: (x, y) =>
        inBounds(map, x, y) &&
        (this.trackFrames.has(idx(map, x, y)) || this.builtOn(x, y) || this.hasRoad(x, y)),
    });
    this.spans = new SpanView({
      objects: this.objects,
      shade: this.spanShade,
      levelAt: (x, y) => (inBounds(map, x, y) ? levelAt(map, x, y) : 0),
      levelPx: () => this.levelPx,
      water: (x, y) => inBounds(map, x, y) && map.terrain[idx(map, x, y)] === Terrain.Water,
      tint: (x, y) => this.nightColour(idx(map, x, y)),
      track: (frame, x, y, level) => this.stretchTrack(frame, x, y, level),
      stone: () => {
        const s = this.bridgeSurfaces;
        if (!s) return null;
        const image = (t: Texture) => t.source.resource as CanvasImageSource;
        return { top: image(s.stoneTop), wall: image(s.stoneWall), trim: image(s.stoneTrim) };
      },
      under: (x, y, tier) => {
        const i = idx(map, x, y),
          bed = this.railBeds.get(i);
        if (tier > 1 && this.spanTiles[0].has(i)) return 'raised';
        if (bed?.raised || this.tubes.has(x, y) || bed?.bridge) return 'raised';
        if (this.trackFrames.has(i) || this.hasRoad(x, y)) return 'line';
        return this.builtOn(x, y) ? 'built' : 'open';
      },
      lines: (x, y, tier) => this.linesUnder(x, y, tier),
      below: (x, y) => {
        const raised = bothBelow(this.tubes.below(x, y), this.beams.below(x, y));
        if (raised || !(this.trackFrames.has(idx(map, x, y)) || this.hasRoad(x, y))) return raised;
        return { z: depthKey(x, y) + CAR_OVER, bed: levelAt(map, x, y) * this.levelPx };
      },
    });
    this.bores.bridges = this.spans;
    keepOrderIncrementally(this.objects);
    this.piers.sortableChildren = true;
    this.track.sortableChildren = true;
    this.portals = new TunnelPortals({
      layer: this.objects,
      under: () => this.underground,
      glass: () => this.glassOn,
      levelPx: () => this.levelPx,
      lift: (x, y) => -this.groundAt(x, y).dz,
      rail: (x, y) => (inBounds(map, x, y) ? this.trackSprites.get(idx(map, x, y)) : undefined),
      railMesh: (x, y) => (inBounds(map, x, y) ? this.trackMeshes.get(idx(map, x, y)) : undefined),
      bare: (x, y) => !inBounds(map, x, y) || !this.trackSprites.has(idx(map, x, y)),
    });
    if (typeof document !== 'undefined') this.portals.art = canvasPortalArt(atlas);
    this.slices.lines = {
      stands: (x, y) => inBounds(map, x, y) && this.standing.has(idx(map, x, y)),
      fenced: (x, y) =>
        inBounds(map, x, y) && !!this.texturedParts.get(idx(map, x, y))?.near.children.length,
    };
    // the cars, and what follows them, find the portals by the layer they stand in
    layerPortals.set(this.objects, this.portals);
    const inside = (x: number, y: number) => this.portals.inside(x, y);
    insideAt.set(this.objects, inside);
    lampLightAt.set(this.objects, (at, nose, dir, below) => this.bores.light(at, nose, dir, below));
    insideAt.set(this.lights, inside);
    this.root.addChild(
      this.border,
      this.stripBack,
      this.reefBack,
      this.landscape.root,
      this.ground,
      ...(this.water ? [this.water.root] : []),
      this.waterDetails,
      this.waterMotion!.root,
      this.dressingGround,
      this.paintCoast(),
      this.bores.wet,
      this.contactGround,
      this.glassLayer,
      this.piers,
      this.platforms,
      this.track,
      this.plankings,
      this.crossings,
      this.bores.under,
      this.spanShade,
      this.trainShade,
      this.glassOver,
      this.lights,
      this.harvest.layer,
      this.objects,
      this.leafFall.root,
      this.bores.over,
      this.fog,
      this.fogHem,
      this.stripFront,
      ...(this.water ? [this.water.front, this.waterCover] : []),
      this.reefFront,
      this.overlay,
    );
    this.water?.light.setMask({ mask: this.waterCover, inverse: true });
    // the water's own drawing has the coast in it
    this.coast.renderable = !this.water?.drawn;
    // Pixi's culler measured every child of these layers each frame; they are culled by chunk
    // instead (chunkCull.ts), keeping their children, and so the depth order, as they are
    const culls = cullByChunk(this.root, [
      this.border,
      this.stripBack,
      this.reefBack,
      this.landscape.root,
      this.ground,
      this.contactGround,
      this.piers,
      this.platforms,
      this.track,
      this.plankings,
      this.crossings,
      this.lights,
      this.objects,
      this.fog,
      this.stripFront,
      this.reefFront,
      this.overlay,
    ]);
    // a new colour of the hour writes the objects that are shown; the others as they are uncovered
    const cullOf = (layer: Container) => culls.find((c) => c.layer === layer)!;
    this.atmosphere.follow(cullOf(this.objects));
    // and so do a step of the night over the track, and a season over the ground
    cullOf(this.track).onShown = cullOf(this.crossings).onShown = (s) => this.uncoverTrack(s);
    cullOf(this.ground).onShown = (block) => {
      for (const i of this.groundBlocks.get(block) ?? []) this.showTile(i);
      this.tintGroundBlock(block);
    };
    this.banks = new RiverBanks({
      atlas,
      map,
      objects: this.objects,
      ground: this.contactGround,
      lights: this.lights,
      revealed: (x, y) => this.isBuilt(x, y),
      context: {
        occupied: (x, y) => this.tileTaken(x, y),
        paved: (x, y) => this.city.has(idx(map, x, y)),
        deck: (x, y) => {
          const i = idx(map, x, y);
          return (
            map.terrain[i] === Terrain.Water &&
            (this.trackSprites.has(i) || this.roads.has(i) || this.bridgeDecks.has(i))
          );
        },
      },
      surface: (x, y) => this.surfacePoint(x, y),
      tint: () => this.propTint,
      behindRails: (x, y) => this.behindRails(Math.round(x), Math.round(y)),
      foams: () => this.water?.drawn === true,
      hidden: (x, y) => this.beamOver(x, y),
      shaded: () => (this.landscape.failed ? null : (this.water?.shore ?? null)),
      iced: (x, y) => this.iced(x, y),
      frost: () => this.frostSeen,
      tug: (h) => this.tugAt(h),
      // an island's palm fades before a train too, as the map's own trees do
      sway: (s, kind, key) =>
        key.startsWith('isle/palm')
          ? this.treeSway.add(s, 'palm', (level) => this.surfaces.faded(key, atlas.get(key), level))
          : this.treeSway.add(s, kind, null, key),
    });
    this.iceLife = new IceLife({
      atlas,
      map,
      objects: this.objects,
      ground: this.contactGround,
      surface: (x, y) => this.surfacePoint(x, y),
      tint: () => this.propTint,
      bears: (x, y) => this.bears(x, y),
      // the ice breaks up from the middle long before its frost is gone
      frost: () => (this.forWater.ice.thaw < THIN_ICE ? this.frostSeen : 0),
    });
    this.dressing = new Dressing({
      sway: (s, kind) => this.treeSway.add(s, kind, null, `dressing/${kind}`),
      atlas,
      map,
      objects: this.objects,
      ground: this.dressingGround,
      lights: this.lights,
      sites: () => this.dressingSites(),
      regrow: (x, y) => {
        const i = idx(map, x, y);
        this.showProps(i);
        if (!map.props.has(i)) this.buildScatterAt(x, y);
      },
      env: () => ({
        revealed: (x, y) => this.isBuilt(x, y),
        track: (x, y) => this.trackSprites.has(idx(map, x, y)) || this.spans.covers(x, y),
        road: (x, y) => this.roads.has(idx(map, x, y)),
        occupied: (x, y) => this.occupied(x, y),
        landmark: (x, y) => this.landmarkCover.has(idx(map, x, y)),
        city: (x, y) => this.city.has(idx(map, x, y)),
      }),
      surface: (x, y) => this.surfacePoint(x, y),
      tints: () => ({ ground: this.groundTint, props: this.propTint }),
      shadowOf: (frame) =>
        atlas.has(frame) ? this.surfaces.groundFit(frame, atlas.get(frame), 1).shadow : null,
      crossAxis: (x, y) => {
        const i = idx(map, x, y),
          frame = this.trackFrames.get(i);
        return frame !== undefined && this.trackSprites.has(i) ? crossingAxis(frame) : null;
      },
      setCrossings: (tiles) => this.setPathCrossings(tiles),
      setRoadJoins: (tiles) => {
        const was = this.pathJoins;
        this.pathJoins = tiles;
        this.updateRoads(new Set([...was.keys(), ...tiles.keys()]));
      },
      lines: {
        version: () => this.lineVersion,
        rails: () => this.groundRails(),
        wired: (x, y) => this.wired(x, y) || this.spans.covers(x, y),
      },
    });
    if (
      import.meta.env.DEV &&
      typeof location !== 'undefined' &&
      new URLSearchParams(location.search).get('dressing') === 'off'
    )
      this.dressing.enabled = false;
    this.buildBorder();
    this.buildGround();
    this.buildProps();
    this.rebuildFog();
  }

  private readonly banks: RiverBanks;
  private city = new Set<number>();
  /** The doorsteps the painter lays (`pavingDoorsteps`), four numbers each. */
  private doorsteps: readonly number[] = [];
  /** The doors of the last `setCity`, three numbers each: the tile and the side. */
  private doorList: readonly number[] | undefined;
  /**
   * The towns' paved tiles (`cityTiles`, src/sim/city.ts) and the street doors of the places that
   * stand among them (src/sim/doors.ts): the painter paves the tiles and lays a doorstep in front
   * of each door on a paved tile. The game calls this on a timer, so what a call does is bounded
   * by what changed since the last one.
   */
  setCity(tiles: Set<number>, doors: Iterable<PavingDoor> = []) {
    const { w, h } = this.map;
    const old = this.city,
      list = [...doors],
      oldSteps = this.doorsteps,
      steps = pavingDoorsteps(list, (k) => tiles.has(k), w, h);
    let paved = old.size !== tiles.size;
    if (!paved) for (const k of old) if (!tiles.has(k)) paved = true;
    const changed = paved ? new Set([...old, ...tiles]) : [];
    this.city = tiles;
    this.doorsteps = steps;
    this.landscape.setCity(tiles, steps);
    for (const k of changed)
      if (old.has(k) !== tiles.has(k)) {
        // the painter paves a town's tiles over their water too (refreshGround tells bridges)
        this.refreshGround(k % w, Math.floor(k / w));
        this.refreshScatter(k % w, Math.floor(k / w), 0);
        // the map's own bushes and the like hide under the paving, or show again
        this.showProps(k);
        // a field ends short of paving
        this.wheat.near(k % w, Math.floor(k / w));
      }
    // a doorstep laid or taken up is painted again where it reaches
    if (!sameNumbers(oldSteps, steps))
      for (const k of doorstepChanges(oldSteps, steps, w, h))
        this.refreshGround(k % w, Math.floor(k / w));
    // nothing grows at a building's foot on paving; a building whose ground (paving, material,
    // season) is what its weeds were drawn for keeps them
    for (const fit of this.groundFits.values()) this.growWeeds(fit);
    const moved = this.setDoors(list);
    // a building's yard also follows the ground, the roads and the rails at its paths' ends, which
    // not every change reports: only the yards whose readings changed are worked out again
    this.refreshYards(() => true);
    // and a road on a door's reach runs an arm to it
    this.updateRoads(moved);
  }
  /**
   * A door's path follows the doors the places have now. Returns the tiles whose doors changed on
   * their reach, the only road codes a new list of doors can change.
   */
  private setDoors(list: readonly PavingDoor[]): number[] {
    const { w, h } = this.map,
      flat: number[] = [];
    for (const d of list) flat.push(d.tile.x, d.tile.y, d.side);
    const before = this.doorList;
    if (before && sameNumbers(before, flat)) return [];
    this.doorList = flat;
    const was = this.doorsByReach;
    this.doorsByTile = new Map();
    this.doorsByReach = new Map();
    for (const d of list) {
      const k = d.tile.y * w + d.tile.x,
        at = this.doorsByTile.get(k);
      if (at) at.push(d);
      else this.doorsByTile.set(k, [d]);
      const rx = d.tile.x + DIR_DX[d.side],
        ry = d.tile.y + DIR_DY[d.side];
      if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue;
      const to = this.doorsByReach.get(ry * w + rx);
      if (to) to.push(d);
      else this.doorsByReach.set(ry * w + rx, [d]);
    }
    // the sides the doors come from are all a road reads of them
    const sides = (doors: readonly PavingDoor[] = []) =>
      doors.reduce((bits, d) => bits | (1 << d.side), 0);
    const moved: number[] = [];
    for (const k of new Set([...was.keys(), ...this.doorsByReach.keys()]))
      if (sides(was.get(k)) !== sides(this.doorsByReach.get(k))) moved.push(k);
    return moved;
  }
  /**
   * A road was laid on tile (x, y) or taken off it (`roadAt` says which): the yards of the
   * buildings beside it take their door paths on to it, or back to their own edge; the tile and
   * its four neighbours are painted again with the road's new shape, a level crossing's deck is
   * laid or lifted, and the nature on the tile hides under the road or comes back.
   */
  roadChanged(x: number, y: number) {
    const { w, h } = this.map;
    this.lineVersion++;
    if (x >= 0 && y >= 0 && x < w && y < h) {
      const k = y * w + x;
      if (this.roadAt(x, y)) this.roads.add(k);
      else this.roads.delete(k);
      // a road under a bridge moves its piers, one over the water darkens a line's light
      if (this.nearStretch.has(k)) this.builtChanged();
      this.roadShown(x, y);
      const around = [k];
      for (const d of DIRS) {
        const nx = x + DIR_DX[d],
          ny = y + DIR_DY[d];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) around.push(ny * w + nx);
      }
      this.updateRoads(around, around);
    }
    this.refreshYards((f) => Math.abs(f.x - x) < 3 && Math.abs(f.y - y) < 3);
    // a field ends short of a road
    this.wheat.near(x, y);
  }
  /**
   * The roads a save holds (`Roads.list`), in place of any the renderer knew: every road tile is
   * painted (none on the paving), every level crossing gets its deck, and the nature on each tile
   * hides under its road; where a road it knew is gone, the ground is painted again without it.
   */
  setRoads(tiles: Iterable<{ x: number; y: number }>) {
    const { w, h } = this.map,
      old = this.roads;
    this.roads = new Set();
    for (const { x, y } of tiles)
      if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < w && y < h)
        this.roads.add(y * w + x);
    const touched = new Set([...old, ...this.roads]);
    for (const k of touched) {
      if (this.nearStretch.has(k) && old.has(k) !== this.roads.has(k)) this.builtChanged();
      this.roadShown(k % w, Math.floor(k / w));
      this.wheat.near(k % w, Math.floor(k / w));
    }
    this.updateRoads(touched, touched);
    this.refreshYards(() => true);
  }
  /** What stands on tile (x, y) follows its road: nature hides under it, a deck lies over track. */
  private roadShown(x: number, y: number) {
    this.showProps(idx(this.map, x, y));
    this.refreshScatter(x, y, 0);
    this.refreshDeck(x, y);
    // no pylon stands on a road
    if (this.tubes?.has(x, y)) this.standTube(x, y);
    if (this.beams?.has(x, y)) this.standBeam(x, y);
  }
  /** Is there a road on tile (x, y), as the renderer last heard? False off the map. */
  private hasRoad(x: number, y: number) {
    const { w, h } = this.map;
    return x >= 0 && y >= 0 && x < w && y < h && this.roads.has(y * w + x);
  }
  /**
   * The axis the road on tile (x, y) runs along where it is a level crossing: a road on a plain
   * straight of a line with level crossings, square to it. Null for any other tile.
   */
  private crossingAt(x: number, y: number) {
    if (!this.hasRoad(x, y)) return null;
    const frame = this.trackFrames.get(idx(this.map, x, y));
    return frame === undefined ? null : crossingAxis(frame);
  }
  /**
   * The code of the road on tile (x, y) (`roadCode`, roadShape.ts), -1 for none: the sides it
   * joins (its road neighbours and its street doors), the sides it meets in the middle (an edge it
   * shares with a level crossing, and a door's), and whether it is a level crossing itself.
   */
  private roadCodeAt(x: number, y: number) {
    if (!this.hasRoad(x, y)) return -1;
    const i = idx(this.map, x, y),
      doors = this.doorsByReach.get(i) ?? [],
      // a dressing path that ends here is met as a door is
      paths = this.pathJoins.get(i) ?? 0,
      sides = roadSides((rx, ry) => this.hasRoad(rx, ry), doors, x, y) | paths;
    let pinned = doorSides(doors, x, y) | paths;
    for (const d of DIRS)
      if (sides & (1 << d) && this.crossingAt(x + DIR_DX[d], y + DIR_DY[d])) pinned |= 1 << d;
    return roadCode(sides, pinned, this.crossingAt(x, y));
  }
  /**
   * Work out again the codes of the road tiles among `tiles`; if any changed, the painter is handed
   * the roads and repaints those tiles, and the tiles `also` lists.
   */
  private updateRoads(tiles: Iterable<number>, also: Iterable<number> = []) {
    const { w } = this.map,
      repaint = new Set(also);
    for (const k of tiles) {
      const code = this.roadCodeAt(k % w, Math.floor(k / w));
      if ((code < 0 ? undefined : code) === this.roadCodes.get(k)) continue;
      if (code < 0) this.roadCodes.delete(k);
      else this.roadCodes.set(k, code);
      repaint.add(k);
    }
    if (repaint.size) this.handRoads(repaint);
  }
  /** Hands the painter the roads, a road on a bridge deck as the deck's, and repaints `tiles`. */
  private handRoads(tiles: Iterable<number>) {
    const { w } = this.map;
    this.landscape.setRoads(paintedRoads(this.roadCodes, (k) => this.bridgeDecks.has(k)));
    for (const k of tiles) this.landscape.repaint(k % w, Math.floor(k / w));
  }
  /**
   * The tiles bridge decks are drawn on now: the textured style's `drawn` and the platforms of the
   * others. Where a road tile went on to a deck or came off one, it and the tiles beside it are
   * painted again: no road on the deck, and the road beside it run up to its edge or on over it.
   */
  private refreshDecks(drawn: Iterable<number>) {
    const { w, h } = this.map,
      decks = new Set(drawn);
    for (const key of this.platformSprites.keys()) if (key < w * h) decks.add(key);
    const old = this.bridgeDecks,
      repaint = new Set<number>();
    this.bridgeDecks = decks;
    // what floats or grows makes way for a platform with nothing on it yet, and comes back after it
    // (a line or a road clears its own tiles)
    for (const k of new Set([...old, ...decks]))
      if (old.has(k) !== decks.has(k) && !this.trackSprites.has(k) && !this.roads.has(k))
        this.refreshScatter(k % w, Math.floor(k / w), 1);
    for (const k of new Set([...old, ...decks]))
      if (old.has(k) !== decks.has(k))
        for (const n of [k - 1, k + 1, k - w, k + w])
          if (this.trackSprites.has(n) && this.propSprites.has(n)) this.showProps(n);
    for (const k of this.roads) {
      if (old.has(k) === decks.has(k)) continue;
      const x = k % w,
        y = Math.floor(k / w);
      repaint.add(k);
      for (const d of DIRS) {
        const nx = x + DIR_DX[d],
          ny = y + DIR_DY[d];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) repaint.add(ny * w + nx);
      }
    }
    if (repaint.size) this.handRoads(repaint);
  }
  private groundFrame(x: number, y: number): string {
    if (this.city.has(y * this.map.w + x)) return 'terrain/city_' + (x % 3) + '_' + (y % 3);
    const i = idx(this.map, x, y);
    const t = this.map.terrain[i] as Terrain;
    const v = this.map.variant[i];
    const b = this.map.biome[i] as Biome;
    switch (t) {
      case Terrain.Grass:
        return b === Biome.Plains
          ? `terrain/plains_${v}`
          : b === Biome.Taiga
            ? `terrain/taiga_${v}`
            : b === Biome.Swamp
              ? `terrain/swamp_${v}`
              : b === Biome.Desert
                ? `terrain/desert_${v}`
                : `terrain/grass_${v}`;
      case Terrain.Forest:
        return b === Biome.Swamp ? `terrain/swamp_${v}` : `terrain/forest_${v}`;
      case Terrain.Hill:
        return this.flattened.has(i) ? `terrain/hillcut_${v}` : `terrain/hill_${v % 3}`;
      case Terrain.Water:
        return isRiver(this.map, i) ? `terrain/river_${v % 3}_f0` : `terrain/water_${v % 3}_f0`;
      case Terrain.Rock:
        return `terrain/rock_${v}`;
      case Terrain.Mountain:
        return `terrain/mountain_${v % 3}`;
      case Terrain.Sand:
        return b === Biome.Desert
          ? `terrain/desert_${v}`
          : b === Biome.Beach
            ? `terrain/beach_${v}`
            : `terrain/sand_${v}`;
      case Terrain.Ice:
        return `terrain/glacier_${v}`;
      default:
        // a terrain with no frame of its own yet reads as the high ground it lies on
        return `terrain/mountain_${v % 3}`;
    }
  }

  /** Ground for every revealed region; hidden regions are built when they get revealed. */
  private buildGround() {
    const { w, h } = this.map;
    this.groundSprites = new Array(w * h);
    this.groundFrames = new Array(w * h);
    this.groundShown = new Uint8Array(w * h);
    this.groundBlockOf = new Array(w * h);
    this.ground.sortableChildren = true;
    for (let i = 0; i < this.regions.unlocked.length; i++)
      if (this.regions.isRevealed(i)) this.buildRegion(i);
  }
  /** Build ground sprites (in culled CHUNK blocks) and props of one region once. */
  private buildRegion(ri: number) {
    if (this.builtRegions.has(ri)) return;
    this.builtRegions.add(ri);
    this.water?.reveal();
    this.marksStale = true;
    const r = this.regions.regionRect(ri);
    const { w, h } = this.map;
    const x1 = Math.min(w, r.x + r.w);
    const y1 = Math.min(h, r.y + r.h);
    for (let cy0 = r.y; cy0 < y1; cy0 += CHUNK)
      for (let cx0 = r.x; cx0 < x1; cx0 += CHUNK) {
        const chunk = new Container();
        chunk.cullable = true;
        chunk.cullableChildren = false;
        const tiles: { x: number; y: number }[] = [];
        for (let y = cy0; y < Math.min(y1, cy0 + CHUNK); y++)
          for (let x = cx0; x < Math.min(x1, cx0 + CHUNK); x++) tiles.push({ x, y });
        tiles.sort((a, b) => a.x + a.y - (b.x + b.y));
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        this.groundBlocks.set(
          chunk,
          tiles.map((t) => idx(this.map, t.x, t.y)),
        );
        for (const t of tiles) {
          this.groundBlockOf[idx(this.map, t.x, t.y)] = chunk;
          this.makeGroundTile(t.x, t.y);
          const p = tileToWorld(t.x, t.y);
          minX = Math.min(minX, p.x - HALF_W);
          maxX = Math.max(maxX, p.x + HALF_W);
          minY = Math.min(minY, p.y - HALF_H - 2 * ELEV_PX);
          maxY = Math.max(maxY, p.y + HALF_H);
        }
        chunk.cullArea = new Rectangle(minX, minY, maxX - minX, maxY - minY);
        // draw order: blocks with smaller (x+y) first so hill faces layer correctly
        chunk.zIndex = Math.floor(cx0 / CHUNK) + Math.floor(cy0 / CHUNK);
        this.ground.addChild(chunk);
        this.landscape.add(cx0, cy0, Math.min(CHUNK, x1 - cx0), Math.min(CHUNK, y1 - cy0));
      }
    this.ground.sortChildren();
    for (let y = r.y; y < y1; y++)
      for (let x = r.x; x < x1; x++) {
        const i = idx(this.map, x, y);
        const list = this.map.props.get(i);
        if (list && !this.propSprites.has(i)) this.buildPropsAt(i, list);
        else if (!list) this.buildScatterAt(x, y);
        if (list) this.banks.build(x, y);
      }
    this.applyTintTo(r.x, r.y, x1, y1);
  }
  /** Is this tile's region built (revealed)? */
  isBuilt(x: number, y: number) {
    return this.builtRegions.has(this.regions.regionIndex(x, y));
  }

  private makeGroundTile(x: number, y: number) {
    const i = idx(this.map, x, y);
    this.setGroundFrame(x, y);
    this.groundShown[i] = !this.landscape.active || !this.landscape.covers(x, y) ? 1 : 0;
    this.showTile(i);
  }
  /** What tile (x, y) shows now, on its sprite too where it has one. */
  private setGroundFrame(x: number, y: number) {
    const i = idx(this.map, x, y),
      frame = this.groundFrame(x, y),
      f = this.atlas.get(frame);
    this.groundFrames[i] = f;
    if (this.map.terrain[i] === Terrain.Water) {
      this.groundWater.set(i, frame.slice(0, -3));
      this.freshWater.add(i);
    } else {
      this.groundWater.delete(i);
      this.freshWater.delete(i);
    }
    const s = this.groundSprites[i];
    if (!s) return;
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
  }
  /**
   * Give built tile `i` the sprite it is to be drawn with, or drop the one it is not. A tile of a
   * culled block gets its sprite when the block is uncovered (`onShown`), before it is drawn.
   */
  private showTile(i: number) {
    let s = this.groundSprites[i];
    if (!this.groundShown[i]) {
      if (!s) return;
      s.destroy();
      this.groundSprites[i] = undefined;
      return;
    }
    const block = this.groundBlockOf[i];
    if (s || block.culled) return;
    const f = this.groundFrames[i]!,
      water = this.groundWater.get(i);
    s = new Sprite(
      water === undefined || this.freshWater.has(i)
        ? f.texture
        : this.atlas.get(`${water}_f${this.waterFrame}`).texture,
    );
    s.anchor.set(f.anchorX, f.anchorY);
    const p = tileToWorld(i % this.map.w, Math.floor(i / this.map.w));
    s.position.set(p.x, p.y);
    s.tint = water !== undefined || this.city.has(i) ? 0xffffff : this.groundTint;
    // in the block's draw order, among the tiles of it that have a sprite
    let at = 0;
    for (const k of this.groundBlocks.get(block)!) {
      if (k === i) break;
      if (this.groundSprites[k]) at++;
    }
    block.addChildAt(s, at);
    this.groundSprites[i] = s;
  }

  /** Re-texture a ground tile (after flattening a hill, etc). */
  refreshGround(x: number, y: number) {
    if (editedShore(this.map, x, y)) {
      iceMoved(this.map);
      this.lags = null;
      this.water?.shoreMoved();
      this.waterMotion?.shoreMoved();
    }
    this.marksStale = true;
    this.landscape.invalidate(x, y, 'ground');
    this.portals.touch(x, y);
    this.moveCoast(x, y);
    // the water painted there may have moved under a bridge: it is drawn again (animate)
    if (!this.bridgeWaterChanged && this.nearTexturedBridge(x, y)) this.bridgeWaterChanged = true;
    const i = idx(this.map, x, y);
    if (!this.groundFrames[i]) return;
    this.makeGroundTile(x, y);
    const s = this.groundSprites[i];
    if (s) s.tint = this.groundWater.has(i) || this.city.has(i) ? 0xffffff : this.groundTint;
  }

  /**
   * Track was laid on the tile: push its trees and bushes to the sides of the rails (straight
   * pieces) or clear them (curves, switches, crossings need the whole tile). A field is neither
   * moved nor cleared: it stays in the map at its own place and is not drawn while track lies on
   * the tile (CUT_BY_TRACK).
   */
  displaceProps(x: number, y: number, links: [number, number][]) {
    const i = idx(this.map, x, y);
    const list = this.map.props.get(i);
    if (!list?.length) return;
    const ns = links.length === 1 && links[0].includes(0) && links[0].includes(2);
    const ew = links.length === 1 && links[0].includes(1) && links[0].includes(3);
    // curves, switches and crossings clear everything but a field
    const kept = ns || ew ? list : list.filter((p) => CUT_BY_TRACK.has(p.kind));
    if (!kept.length) {
      this.map.props.delete(i);
      this.removeProps(x, y);
      return;
    }
    if (kept.length < list.length) this.map.props.set(i, kept);
    for (const p of kept) {
      if (CUT_BY_TRACK.has(p.kind)) {
        // the field is only cut, never moved: one a save kept pushed aside is put back
        p.ox = 0;
        p.oy = 0;
      } else if (ns) {
        p.ox = p.ox >= 0 ? 0.4 : -0.4;
        p.oy = Math.max(-0.3, Math.min(0.3, p.oy));
      } else {
        p.oy = p.oy >= 0 ? 0.4 : -0.4;
        p.ox = Math.max(-0.3, Math.min(0.3, p.ox));
      }
    }
    this.rebuildProps(x, y);
    // the track sprite follows this call: the tile counts as railed from here
    this.showProps(i, true);
    this.wheat.near(x, y);
  }
  /** Re-create the prop sprites of one tile from the map data (after terrain edits). */
  rebuildProps(x: number, y: number) {
    this.removeProps(x, y);
    const i = idx(this.map, x, y);
    const list = this.map.props.get(i);
    if (list) this.buildPropsAt(i, list);
    else this.buildScatterAt(x, y);
    this.wheat.near(x, y);
  }

  /** Re-tile after terrain edits: ground texture, props, and objects standing on the tile. */
  retile(x: number, y: number) {
    this.retileMany([{ x, y }]);
  }
  /**
   * Re-tile every tile of `tiles` (`retile`). The ground of all of them is invalidated before any
   * prop or track sprite reads the height, so the relief is built once and not once for each tile
   * that has something standing on it.
   */
  retileMany(tiles: readonly { x: number; y: number }[]) {
    this.noteLevels(tiles);
    for (const t of tiles) this.dressing.touch(t.x, t.y);
    const built = tiles.filter((t) => this.isBuilt(t.x, t.y));
    for (const t of built) this.refreshGround(t.x, t.y);
    for (const { x, y } of built) {
      this.rebuildProps(x, y);
      const t = this.trackSprites.get(idx(this.map, x, y));
      if (t) this.placeTrackSprite(t, x, y);
      const shed = this.shedSprites.get(idx(this.map, x, y));
      if (shed) this.placeShedRail(shed, x, y);
    }
  }

  setFlattened(x: number, y: number, flat: boolean) {
    const i = idx(this.map, x, y);
    if (this.flattened.has(i) === flat) return;
    if (flat) this.flattened.add(i);
    else this.flattened.delete(i);
    this.sheetMoves++;
    this.refreshGround(x, y);
    this.showProps(i);
    this.wheat.near(x, y);
  }
  isFlattened(x: number, y: number) {
    return this.flattened.has(idx(this.map, x, y));
  }
  /** Ground-level y offset for objects standing on a tile (raised hills lift them). */
  elevationOf(x: number, y: number) {
    if (!this.landscape.failed) return this.landscape.elevation(x, y);
    // Props and people pass fractional tile coordinates; elevation belongs to their tile.
    const tx = Math.round(x),
      ty = Math.round(y);
    if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) return 0;
    const i = idx(this.map, tx, ty);
    // high ground stands at the levels the rail profile reads, so track sits at its own height
    const t = this.map.terrain[i];
    if (t === Terrain.Mountain || t === Terrain.Rock) return -levelAt(this.map, tx, ty) * ELEV_PX;
    return t === Terrain.Hill && !this.flattened.has(i) ? -ELEV_PX : 0;
  }

  private buildProps() {
    for (const [i, list] of this.map.props)
      if (this.isBuilt(i % this.map.w, Math.floor(i / this.map.w))) this.buildPropsAt(i, list);
  }
  private buildPropsAt(i: number, list: PropInstance[]) {
    if (this.propSprites.has(i) || this.overgrown(i)) return;
    {
      const x = i % this.map.w;
      const y = Math.floor(i / this.map.w);
      if (!this.isBuilt(x, y)) return;
      const sprites: Sprite[] = [];
      for (const p of list) {
        const s = this.propSprite(x, y, p);
        if (!s) continue;
        if (CUT_BY_TRACK.has(p.kind)) this.cutSprites.add(s);
        if (p.kind === 'coal' || p.kind === 'oil') this.deposits.add(s);
        if (clearedByPaving(p.kind)) this.paveCleared.add(s);
        if (isTree(p.kind)) this.trees.add(s);
        // a field shows its picture once it is painted (#444)
        if (p.kind === 'wheat' && !this.wheat.sprite(i)) this.wheat.set(i, s);
        sprites.push(s);
      }
      if (sprites.length) {
        this.propSprites.set(i, sprites);
        this.showProps(i);
      }
    }
  }
  /**
   * Show or hide the prop sprites of tile `i`: all of them are hidden on flattened ground, those
   * track cuts while track lies on the tile (`railed`, by default whether it has a sprite), and all
   * but a deposit while a road does, and those that give way to paving (`clearedByPaving`) while
   * the tile is paved. The map's props stay as they are, so they show again when the paving goes.
   */
  /**
   * A guideway beam stands over (x, y) or so close in front of it that a thing there would show
   * through: a beam is sorted by its tile, and what grows by the point it grows from.
   */
  private beamOver(x: number, y: number) {
    for (const d of [0, 0.35, 0.7]) {
      const tx = Math.round(x + d),
        ty = Math.round(y + d);
      if (tx < 0 || ty < 0 || tx >= this.map.w || ty >= this.map.h) continue;
      const frame = this.trackFrames.get(idx(this.map, tx, ty));
      if (frame && STANDING_TRACK.test(frame)) return true;
    }
    return false;
  }
  /** A beam came or went on (x, y): the things on it and behind it hide or come back. */
  private beamChanged(x: number, y: number) {
    for (const [dx, dy] of [
      [0, 0],
      [-1, 0],
      [0, -1],
      [-1, -1],
    ]) {
      const xx = x + dx,
        yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= this.map.w || yy >= this.map.h) continue;
      const k = idx(this.map, xx, yy);
      this.showProps(k);
      for (const { s, ox, oy } of this.scatterSprites.get(k) ?? [])
        s.visible =
          !this.beamOver(xx + ox, yy + oy) &&
          !this.offShore(xx + ox, yy + oy) &&
          !OFF_GROUND.has(s);
    }
  }
  /**
   * What stands at (x, y) would stand in the sea past the map: the coast covers the place, or it is
   * the crest of a cliff that falls to one of the two far edges, whose foot the ground hides, so
   * that a tree there grows out of the water.
   */
  private offShore(x: number, y: number) {
    const { w, h } = this.map,
      here = this.elevationOf(x, y),
      crest =
        (y < CREST_TILES && this.elevationOf(x, 0) - here > CREST_DROP) ||
        (x < CREST_TILES && this.elevationOf(0, y) - here > CREST_DROP);
    return crest || seaCovers(x, y, w, h);
  }
  private showProps(i: number, railed = this.trackSprites.has(i)) {
    const flat = this.flattened.has(i),
      road = this.roads.has(i),
      tx = i % this.map.w,
      ty = Math.floor(i / this.map.w),
      paved = this.paved(i) || this.dressing.covers(tx, ty),
      covered = this.landmarkCover.has(i),
      felled = this.dressing.clears(tx, ty);
    for (const s of this.propSprites.get(i) ?? [])
      s.visible =
        !flat &&
        !covered &&
        !(felled && this.trees.has(s)) &&
        !(railed && this.cutSprites.has(s)) &&
        !(road && !this.deposits.has(s)) &&
        !(paved && this.paveCleared.has(s)) &&
        !this.underBeam(s) &&
        !this.baseCovered(s) &&
        !this.inTheSea(s) &&
        !(railed && this.besideDeck(s, tx, ty)) &&
        !OFF_GROUND.has(s);
  }
  /**
   * What a line pushed to the side of its tile (tx, ty) (displaceProps) has no room there when the
   * tile on that side carries a bridge deck: it would stand in the ballast between the two.
   */
  private besideDeck(s: Sprite, tx: number, ty: number) {
    const at = PROP_BASE.get(s);
    if (!at) return false;
    const side = (d: number) => (Math.abs(d) > 0.3 ? Math.sign(d) : 0),
      x = tx + side(at.x - tx),
      y = ty + side(at.y - ty);
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
    return this.bridgeDecks.has(idx(this.map, x, ty)) || this.bridgeDecks.has(idx(this.map, tx, y));
  }
  /** A prop whose base lies under the sea of the map's coast (edgeCoast.ts) would stand in the water. */
  private inTheSea(s: Sprite) {
    const at = PROP_BASE.get(s);
    return !!at && this.offShore(at.x, at.y);
  }
  /**
   * A tree's trunk would stand on the face of a bank in front of it, not on ground, when that bank
   * covers the ground point it grows from: the sprite is not drawn then.
   */
  private baseCovered(s: Sprite) {
    const at = PROP_BASE.get(s);
    return (
      !!at &&
      this.trees.has(s) &&
      !this.landscape.failed &&
      this.landscape.hiddenBy(at.x, at.y) > BASE_HIDDEN
    );
  }
  private underBeam(s: Sprite) {
    const at = PROP_BASE.get(s);
    return !!at && this.beamOver(at.x, at.y);
  }

  /**
   * Whether an oil seep is drawn on tile (x, y). A field has a seep on most of its tiles, which
   * is the deposit the Derrick needs but not how oil lies in the ground: only the tile with the
   * lowest hash within two tiles is drawn, so a field shows one or two seeps and a lone seep (the
   * start's own) always shows. The other tiles are still deposits: hover and building read the map.
   */
  private seepShown(x: number, y: number) {
    const mine = hash2(x + this.map.originX, y + this.map.originY, this.map.seed + 1423);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= this.map.w || ny >= this.map.h) continue;
        if (!this.map.props.get(ny * this.map.w + nx)?.some((q) => q.kind === 'oil')) continue;
        const other = hash2(nx + this.map.originX, ny + this.map.originY, this.map.seed + 1423);
        if (other < mine || (other === mine && ny * this.map.w + nx < y * this.map.w + x))
          return false;
      }
    return true;
  }
  /** Every tile of a deposit `kind` marked while a tool that needs one is in hand; null clears. */
  markDeposits(kind: string | null) {
    const picked = this.markedDeposit !== kind;
    if (picked || this.marksStale) this.drawDeposits(kind, picked);
    if (this.depositMarks.visible)
      this.depositMarks.alpha = 0.65 + 0.3 * Math.sin(performance.now() / 260);
  }
  private drawDeposits(kind: string | null, picked: boolean) {
    this.markedDeposit = kind;
    this.marksStale = false;
    const g = this.depositMarks;
    g.clear();
    g.visible = kind !== null;
    if (!kind) return;
    if (picked) this.overlay.addChild(g);
    for (const { x, y } of depositTiles(this.map, kind, (x, y) => this.isBuilt(x, y))) {
      const c = tileToWorld(x, y),
        dz = this.elevationOf(x, y);
      g.poly([c.x, c.y + dz - 16, c.x + 32, c.y + dz, c.x, c.y + dz + 16, c.x - 32, c.y + dz])
        .fill({ color: 0xf2c24a, alpha: 0.28 })
        .stroke({ width: 2, color: 0xffd866, alpha: 0.95 });
    }
  }
  private markedDeposit: string | null = null;
  /**
   * What the marks show may have changed since they were drawn: a region was built, a tile's props
   * went or came back, or the ground moved.
   */
  private marksStale = false;
  private readonly depositMarks = new Graphics();
  private propSprite(x: number, y: number, p: PropInstance) {
    if (p.kind === 'oil' && !this.seepShown(x, y)) return null;
    // a palm has the islands' picture, which leans out over the water it stands by (isle.ts)
    const isle = p.kind === 'palm' && this.atlas.has('isle/hut'),
      key = isle ? `isle/${palmAt(this.map, x + p.ox, y + p.oy)}` : `props/${p.kind}_${p.variant}`;
    if (!this.atlas.has(key)) return null;
    const f = this.atlas.get(key);
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    if (isTree(p.kind) && !isle) s.scale.set(TREE_SCALE);
    // a seep is mirrored and sized by its place, so a field of them is not a lattice of one stamp
    if (p.kind === 'oil') {
      const q = hash2(x + this.map.originX, y + this.map.originY, this.map.seed + 1409);
      s.scale.set((q < 0.5 ? -1 : 1) * (0.78 + 0.4 * ((q * 7) % 1)), 0.8 + 0.3 * ((q * 13) % 1));
    }
    s.renderable = !(this.glassOn && levelAt(this.map, x, y) > 0);
    const wp = tileToWorld(x + p.ox, y + p.oy);
    s.position.set(Math.round(wp.x), Math.round(wp.y + this.elevationOf(x + p.ox, y + p.oy)));
    s.zIndex = depthKey(x + p.ox, y + p.oy, 10);
    PROP_BASE.set(s, { x: x + p.ox, y: y + p.oy });
    // a tree the wandering shore or a cliff has reached would stand on water or rock: not drawn
    if (isTree(p.kind) && !treeStands(this.map, x + p.ox, y + p.oy)) OFF_GROUND.add(s);
    s.cullable = true;
    s.tint = this.propTint;
    if (LOW_PROPS.has(p.kind)) LOW.add(s);
    this.lay(s, x, y);
    this.treeSway.add(s, p.kind, (level) => this.surfaces.faded(key, f, level), key);
    return s;
  }
  /** Rebuild the visual-only nature on one tile from its current surroundings. */
  private buildScatterAt(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return;
    const i = idx(this.map, x, y);
    for (const { s } of this.scatterSprites.get(i) ?? []) s.destroy();
    this.scatterSprites.delete(i);
    this.banks.drop(i);
    if (this.overgrown(i)) return;
    if (!this.isBuilt(x, y)) return;
    this.banks.build(x, y);
    const list = scatterFor(this.map, x, y, {
      banks: this.banks.ready,
      occupied: (xx, yy) => this.tileTaken(xx, yy),
      city: (xx, yy) => this.city.has(idx(this.map, xx, yy)),
      // A stacked bank passes through: one neighbour a level up, another a level down.
      steep: (xx, yy) => {
        const here = levelAt(this.map, xx, yy),
          around = [
            levelAt(this.map, xx + 1, yy),
            levelAt(this.map, xx - 1, yy),
            levelAt(this.map, xx, yy + 1),
            levelAt(this.map, xx, yy - 1),
          ];
        return around.some((l) => l > here) && around.some((l) => l < here);
      },
    });
    const sprites = [];
    for (const p of list) {
      const s = this.propSprite(x, y, p);
      if (!s) continue;
      s.visible =
        !this.beamOver(x + p.ox, y + p.oy) &&
        !this.offShore(x + p.ox, y + p.oy) &&
        !OFF_GROUND.has(s);
      sprites.push({ s, ox: p.ox, oy: p.oy });
    }
    if (sprites.length) this.scatterSprites.set(i, sprites);
  }
  /**
   * Puts a prop on the map: among the standing things, or on the ground if it is low and rails run
   * just in front of it. A long wagon is sorted by its middle, so a bush beside its front half would
   * be drawn over its deck.
   */
  private lay(s: Sprite, x: number, y: number) {
    const layer = LOW.has(s) && this.behindRails(x, y) ? this.contactGround : this.objects;
    if (s.parent !== layer) layer.addChild(s);
  }
  /** Do rails run on a tile just in front of (x, y), the camera's side? */
  private behindRails(x: number, y: number) {
    return [
      [1, 0],
      [0, 1],
      [1, 1],
    ].some(([dx, dy]) => this.trackSprites.has(idx(this.map, x + dx, y + dy)));
  }
  /** Track, a road, a building, a landmark or dressing stands on the tile. */
  private tileTaken(x: number, y: number) {
    const i = idx(this.map, x, y);
    return (
      this.trackSprites.has(i) ||
      this.roads.has(i) ||
      this.bridgeDecks.has(i) ||
      this.landmarkCover.has(i) ||
      this.dressing.covers(x, y) ||
      this.occupied(x, y)
    );
  }
  /** Something was built or cleared near (x, y): scatter there follows. */
  private refreshScatter(x: number, y: number, radius: number) {
    // a busy neighbour thins a tile's scatter (clusters.ts), so the ring round it follows too
    radius = Math.max(radius, 1);
    this.dressing.touch(x, y, radius);
    this.puddles.invalidate(x, y);
    this.desertWind.invalidate();
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const xx = x + dx,
          yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < this.map.w && yy < this.map.h)
          if (!this.map.props.has(idx(this.map, xx, yy))) this.buildScatterAt(xx, yy);
          else {
            this.banks.build(xx, yy);
            for (const s of this.propSprites.get(idx(this.map, xx, yy)) ?? []) this.lay(s, xx, yy);
          }
      }
  }

  removeProps(x: number, y: number) {
    this.marksStale = true;
    const i = idx(this.map, x, y);
    for (const s of this.propSprites.get(i) ?? []) s.destroy();
    this.propSprites.delete(i);
    if (this.wheat.sprite(i)) this.wheat.set(i, null);
    this.wheat.near(x, y);
  }

  /** One translucent diamond per revealed-but-unowned region; hidden regions draw nothing. */
  rebuildFog() {
    for (const g of this.fogShapes.values()) g.destroy();
    this.fogShapes.clear();
    this.fogHem.clear();
    const known = (x: number, y: number) =>
      inBounds(this.map, x, y) && this.regions.isRevealed(this.regions.regionIndex(x, y));
    for (let i = 0; i < this.regions.unlocked.length; i++) {
      if (!this.regions.isRevealed(i)) continue;
      this.buildRegion(i);
      if (this.regions.unlocked[i]) continue;
      const r = this.regions.regionRect(i);
      const x1 = Math.min(this.map.w, r.x + r.w);
      const y1 = Math.min(this.map.h, r.y + r.h);
      const a = tileToWorld(r.x, r.y);
      const b = tileToWorld(x1, r.y);
      const c = tileToWorld(x1, y1);
      const d = tileToWorld(r.x, y1);
      const g = new Graphics();
      g.poly([a.x, a.y - HALF_H, b.x, b.y - HALF_H, c.x, c.y - HALF_H, d.x, d.y - HALF_H]).fill({
        color: 0x08080c,
        alpha: this.veil,
      });
      g.cullable = true;
      this.fog.addChild(g);
      this.fogShapes.set(i, g);
      // straight up from an edge lies HEM_TILES off both ways, so by the top corner the hem is cut
      // short where it would come over the chunk across it
      const cut = known(r.x - 1, r.y - 1) ? HEM_TILES : 0;
      const hem = (px: number, py: number, qx: number, qy: number, tx: number, ty: number) => {
        const up = (x: number, y: number) => tileToWorld(x - HEM_TILES, y - HEM_TILES);
        const shape = [tileToWorld(px, py), up(px, py), up(tx, ty), tileToWorld(qx, qy)];
        this.fogHem
          .poly(shape.flatMap((v) => [v.x, v.y - HALF_H]))
          .fill({ color: 0x08080c, alpha: this.veil });
      };
      if (!known(r.x - 1, r.y)) hem(r.x, y1, r.x, r.y, r.x, r.y + cut);
      if (!known(r.x, r.y - 1)) hem(x1, r.y, r.x, r.y, r.x + cut, r.y);
    }
    // a region just revealed brings its landmarks' pictures
    this.syncLandmarks();
    this.showEdgeStrip();
  }

  /** Whether the seams between the boards of timber bridges are wide enough to be seen. */
  private seamsShown = true;
  private showSeams({ seams, afar }: BridgeParts) {
    for (const s of seams) s.visible = this.seamsShown;
    for (const s of afar) s.visible = !this.seamsShown;
  }
  /** Apply camera transform. */
  applyCamera(cam: Camera) {
    this.view = cam.viewRect();
    const z = cam.zoom;
    if (z >= SEAMS_FROM !== this.seamsShown) {
      this.seamsShown = z >= SEAMS_FROM;
      for (const t of this.texturedParts.values()) this.showSeams(t);
    }
    this.root.scale.set(z);
    this.root.position.set(
      wholePixel(cam.viewW / 2 - cam.x * z),
      wholePixel(cam.viewH / 2 - cam.y * z),
    );
    // Same resolution cap as the renderer in game.ts.
    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    this.landscape.focus(this.view, z * resolution, cam.targetZoom * resolution);
  }
  /** The tiles the landscape changed since the last call; null for the whole map. */
  private changedTiles(): ReadonlySet<number> | null {
    const boxes = this.landscape.takeChanged(),
      { w, h } = this.map;
    if (!boxes) return null;
    const tiles = new Set<number>();
    for (const b of boxes) {
      for (let y = Math.max(0, b.y0); y <= Math.min(h - 1, b.y1); y++)
        for (let x = Math.max(0, b.x0); x <= Math.min(w - 1, b.x1); x++) tiles.add(y * w + x);
      // past a quarter of the map the plain walk is the cheaper one
      if (tiles.size > (w * h) / 4) return null;
    }
    return tiles;
  }
  /**
   * The fallback ground shows where nothing is painted yet, and where paint leaves it a hole (see
   * `Landscape.covers`); a peak stands only on painted ground.
   */
  private showGround(tiles: ReadonlySet<number> | null) {
    const { w } = this.map;
    for (const i of tiles ?? this.groundFrames.keys()) {
      if (!this.groundFrames[i]) continue;
      this.groundShown[i] =
        !this.landscape.active || !this.landscape.covers(i % w, Math.floor(i / w)) ? 1 : 0;
      this.showTile(i);
    }
    if (tiles) for (const i of tiles) this.refreshSummit(i % w, Math.floor(i / w));
    else this.refreshSummits();
  }
  private paintCoast() {
    const lift = (x: number, y: number) => this.elevationOf(x, y);
    const { w, h, terrain } = this.map,
      water = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < w && y < h && terrain[y * w + x] === Terrain.Water;
    return paintCoast(this.coast, w, h, lift, water);
  }
  /** The ground at (x, y) may move: if the coast lies over it, it is painted again (animate). */
  private moveCoast(x: number, y: number) {
    // the coast reaches COAST_TILES in from each edge at most, the calm of open water CALM_TILES
    const n = Math.max(COAST_TILES, CALM_TILES + 1);
    if (x < n || y < n || x >= this.map.w - n || y >= this.map.h - n) this.coastStale = true;
  }

  /** The ground of `tiles` (null: of any tile) moved: what stands on it goes with it. */
  private followGround(tiles: ReadonlySet<number> | null) {
    const { w } = this.map;
    if (tiles?.size !== 0) this.marksStale = true;
    this.showGround(tiles);
    this.water?.touch(tiles);
    this.harvest.refresh();
    for (const i of tiles ?? this.trackSprites.keys()) {
      const s = this.trackSprites.get(i);
      if (s) this.placeTrackSprite(s, i % w, Math.floor(i / w));
    }
    for (const [i, s] of this.shedSprites)
      if (!tiles || tiles.has(i)) this.placeShedRail(s, i % w, Math.floor(i / w));
    for (const i of tiles ?? this.scatterSprites.keys()) {
      const x = i % w,
        y = Math.floor(i / w);
      for (const { s, ox, oy } of this.scatterSprites.get(i) ?? []) {
        s.y = Math.round(tileToWorld(x + ox, y + oy).y + this.elevationOf(x + ox, y + oy));
        this.treeSway.moved(s);
      }
    }
    for (const i of tiles ?? this.propSprites.keys()) {
      const sprites = this.propSprites.get(i);
      if (!sprites) continue;
      const x = i % w,
        y = Math.floor(i / w);
      (this.map.props.get(i) ?? []).forEach((p, j) => {
        const s = sprites[j];
        if (!s) return;
        s.y = Math.round(tileToWorld(x + p.ox, y + p.oy).y + this.elevationOf(x + p.ox, y + p.oy));
        this.treeSway.moved(s);
      });
      // the ground moved: a bank may now cover a trunk's base, or no longer
      this.showProps(i);
    }
    // a building stands on more than its own tile, and there are few of them
    for (const [id, a] of this.structureAnchors) {
      const s = this.structures.get(id);
      if (!s) continue;
      const p = this.standPoint(id, a.x, a.y);
      s.position.set(p.x + a.dx, p.y + a.dy);
      const footing = this.footings.get(id);
      if (footing) this.fitPlinth(footing, s);
      const fit = this.groundFits.get(id);
      if (fit) placeGroundFit(fit, s);
      this.windowLights.get(id)?.position.copyFrom(s.position);
    }
    for (const l of this.landmarkItems) this.placeLandmarkDressing(l);
  }

  animate(dt: number) {
    if (this.spansStale && this.spansOf.length) {
      this.bores.sync(this.spansOf);
      this.setSpans(this.spansOf);
    }
    this.strip.update(dt);
    this.reefs?.update(dt, this.waterClock, this.movingWater);
    this.dressing.update(this.view, dt);
    if (this.wind) surge.blow(this.view, this.wind, this.movingWater ? dt : 0);
    this.banks.update(dt, this.waterClock, this.waterLife > 0, this.movingWater, this.view);
    this.banks.floaters.update(
      this.paused ? 0 : dt,
      dt,
      this.waterClock,
      this.waterLife > 0,
      this.movingWater,
      this.view,
    );
    this.followDug();
    this.followLines();
    this.glass?.update(this.view);
    if (this.landscape.flush()) this.followGround(this.changedTiles());
    if (this.coastStale) {
      this.coastStale = false;
      this.paintCoast();
    }
    if (this.portalsFailed !== this.landscape.failed) {
      this.portalsFailed = this.landscape.failed;
      this.marksStale = true;
      this.portals.mark();
    }
    this.portals.update();
    // Bridges follow the water painted round them: a tile whose water changed is drawn again.
    if (this.bridgeWaterChanged || this.texturedFailed !== this.landscape.failed)
      this.setTexturedBridges(this.texturedTiles);
    this.landscape.root.visible = this.landscape.active;
    this.ground.visible = !this.landscape.active || !this.landscape.ready;
    if (this.ground.visible) this.tintShownGround();
    if (
      this.landscape.active &&
      this.terrainVisibilityVersion !== this.landscape.visibilityVersion
    ) {
      this.terrainVisibilityVersion = this.landscape.visibilityVersion;
      this.showGround(this.changedTiles());
    }
    this.waterClock += dt;
    this.rippleRefresh += dt;
    if (this.rippleRefresh > 0.12 && this.view) {
      this.rippleRefresh = 0;
      this.waterDetails.clear();
    }
    this.waterDetails.alpha = this.waterLife;
    if (this.rippleRefresh === 0 && this.waterLife > 0 && this.view) {
      const view = this.view,
        rows = viewTileRows(view, RIPPLE_MARGIN, this.map.w, this.map.h);
      for (let y = rows.y0; y <= rows.y1; y++)
        for (let x = rows.x0(y), x1 = rows.x1(y); x <= x1; x++) {
          if (this.map.terrain[y * this.map.w + x] !== Terrain.Water || !this.isBuilt(x, y))
            continue;
          const h = hash2(x + this.map.originX, y + this.map.originY, this.map.seed + 95);
          if (h > 0.28) continue;
          const p = tileToWorld(x, y);
          if (
            p.x < view.x - RIPPLE_MARGIN ||
            p.x > view.x + view.w + RIPPLE_MARGIN ||
            p.y < view.y - RIPPLE_MARGIN ||
            p.y > view.y + view.h + RIPPLE_MARGIN
          )
            continue;
          const phase = this.waterClock * 0.7 + h * 71,
            drift = Math.sin(phase) * 2;
          this.waterDetails
            .moveTo(p.x - 4 + drift, p.y)
            .quadraticCurveTo(p.x + drift, p.y + 0.7, p.x + 5 + drift, p.y - 0.2)
            .stroke({ color: 0xb7d1be, width: 0.6, alpha: 0.04 + 0.055 * (1 + Math.sin(phase)) });
        }
    }
    if (this.waterMotion)
      this.waterMotion.root.alpha = this.waterLife * (1 - 0.65 * this.forWater.night);
    this.waterMotion?.update(
      dt,
      this.waterClock,
      this.movingWater && this.waterLife > 0 ? this.view : null,
      () => viewTileRows(this.view!, RIPPLE_MARGIN, this.map.w, this.map.h),
      this.builtRegions.size,
      this.wind,
      this.rain,
    );
    this.drawWater(dt);
    this.waterPhase += dt;
    if (this.waterPhase > 0.28 && this.waterLife > 0) {
      this.waterPhase = 0;
      this.waterFrame = (this.waterFrame + 1) % 4;
      for (const [i, base] of this.groundWater) {
        const s = this.groundSprites[i];
        if (s) s.texture = this.atlas.get(`${base}_f${this.waterFrame}`).texture;
      }
      this.freshWater.clear();
    }
    this.updateFields();
  }

  /** The lit windows by the water, looked for again once a second while it is dark. */
  private lightShore(dt: number) {
    this.shoreLit -= dt;
    if (this.shoreLit > 0 || this.forWater.night <= 0.02) return;
    this.shoreLit = 1;
    const out: ShoreLight[] = [];
    for (const [id, { texture, anchor, position, scale }] of this.windowLights) {
      const spots = this.surfaces.windowSpots.get(texture),
        on = this.structureAnchors.get(id);
      if (!spots?.length || !on || !this.structures.get(id)?.visible) continue;
      const width = texture.width * scale.x,
        height = texture.height * scale.y;
      lightWater(
        this.map,
        (x, y) => this.elevationOf(x, y),
        {
          left: position.x - anchor.x * width,
          top: position.y - anchor.y * height,
          width,
          height,
          ground: this.elevationOf(on.x, on.y),
        },
        spots,
        out,
      );
    }
    this.forWater.shoreLights = out;
  }

  /** The frost in steps, so that what stands in the ice is not looked at every frame. */
  private frostSeen = 0;
  /**
   * The frost the waters freeze by (weather.ts), what it does a day, and the snow that falls, 0 to
   * 1; `days` have passed since the last call. Only the water's own drawing has ice.
   */
  setFrost(frost: number, aDay: number, falls: number, days: number) {
    const { ice } = this.forWater,
      ease = (from: number, to: number, pace: number) =>
        from + Math.max(-pace * days, Math.min(pace * days, to - from));
    ice.frost = this.water?.drawn ? frost : 0;
    ice.thaw = ease(ice.thaw, thawOf(aDay), 2);
    // the wind sweeps some of it off again, and a thaw takes it all
    ice.snow =
      ice.thaw > 0.5
        ? ease(ice.snow, 0, 1.2)
        : ease(ice.snow, falls ? 1 : 0.4, falls ? 3 * falls : 0.2);
    if (frost === 0) ice.snow = 0.4;
    this.frostSeen = Math.ceil(ice.frost * 50) / 50;
  }
  /** The water of tile (x, y) is closed by ice that holds. */
  iced(x: number, y: number) {
    return icedAt(this.map, this.frostSeen, x, y);
  }
  /** Still water closed well enough for people to go on it, with nothing in the way. */
  private bears(x: number, y: number) {
    const { map } = this;
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
    const i = idx(map, x, y);
    if (map.terrain[i] !== Terrain.Water || map.flowDir?.[i]) return false;
    const need = iceOf(map)[i];
    return (
      need !== NEVER &&
      this.frostSeen > need / ICE_STEPS + ICE_BEARS &&
      !((this.banks.floaters.lane?.[i] ?? 0) > LANE_TILE) &&
      this.isBuilt(x, y) &&
      !this.trackSprites.has(i) &&
      !this.roads.has(i) &&
      !this.occupied(x, y) &&
      !this.banks.blocks(x, y)
    );
  }
  /** A river is closed down to its middle, where it holds out longest (water/ice.ts). */
  private closed(x: number, y: number) {
    if (this.frostSeen <= 0) return false;
    const need = iceOf(this.map)[y * this.map.w + x];
    return need !== NEVER && this.frostSeen > need / ICE_STEPS + 0.24;
  }

  /** Hands the water's shader the frame (water/parts.ts). */
  private drawWater(dt: number) {
    const { water, forWater: f, view } = this;
    if (!water || !view) return;
    // the painted ground has gone for good: the per-tile ground has its own water
    if (this.landscape.failed) {
      water.root.visible = false;
      return;
    }
    const { floaters } = this.banks;
    f.dt = this.movingWater ? dt : 0;
    f.clock += f.dt;
    f.view = view;
    f.zoom = this.root.scale.x;
    if (this.wind) f.wind = this.wind;
    f.rain = this.rain;
    f.life = this.waterLife;
    f.afloat = floaters.afloat;
    f.afloatCount = floaters.afloatCount;
    f.standing = this.banks.standing;
    f.standingVersion = this.banks.standingVersion;
    f.lanterns = floaters.lanterns;
    f.harbours = floaters.harbours;
    this.iceLife.writeRinks(f.ice.rinks);
    if (f.ice.lane !== floaters.lane) {
      f.ice.lane = floaters.lane;
      // nobody stays on the ice a tug has broken
      this.iceLife.relook();
    }
    this.lightShore(dt);
    water.update(f);
    floaters.drawWater(f);
  }

  /**
   * Paint the wheat fields' pictures (#444) for at most `budget` ms, the tiles in view first; a
   * picture that takes longer goes on in the next call, and is made into its texture in a call of
   * its own. With no limit (`Infinity`), every picture there is to paint.
   */
  updateFields(budget = FIELD_BUDGET_MS) {
    if (!this.wheat.busy) return;
    const end = performance.now() + budget,
      more = () => performance.now() < end;
    do this.wheat.update(this.wheatHost, more);
    while (budget === Infinity && this.wheat.busy && this.fieldFrames !== 'wait');
  }
  /** The variants' pictures, read once; 'wait' while they are read, null where none can be. */
  private readFieldFrames() {
    if (this.fieldFrames === undefined) {
      const usable = (frames: readonly (FieldFrame | null)[] | null) =>
        frames?.some((f) => f) ? frames : null;
      let read: ReturnType<typeof this.fieldArt.frames> = null;
      try {
        read = this.fieldArt.frames(
          [0, 1, 2].map((v) => {
            const key = `props/wheat_${v}`;
            return this.atlas.has(key) ? this.atlas.get(key) : null;
          }),
        );
      } catch {
        read = null;
      }
      if (read && 'then' in read) {
        this.fieldFrames = 'wait';
        read.then(
          (frames) => (this.fieldFrames = usable(frames)),
          () => (this.fieldFrames = null),
        );
      } else this.fieldFrames = usable(read);
    }
    return this.fieldFrames;
  }
  /**
   * The site of the field tile at (x, y) (wheatField.ts), or null where its sprite shows no field:
   * gone, hidden under track or on flattened ground, or on a tile that is no field to its
   * neighbours either.
   */
  private fieldSite(x: number, y: number) {
    const s = this.wheat.sprite(idx(this.map, x, y));
    if (!s || s.destroyed || !s.visible || this.fieldCell(x, y).kind !== CELL_FIELD) return null;
    const { originX, originY } = this.map;
    return readSite(x + originX, y + originY, (wx, wy) =>
      this.fieldCell(wx - originX, wy - originY),
    );
  }
  /**
   * What tile (x, y) is to a wheat field beside it: a building's footprint, and off the map, are
   * blocked; a field where its wheat is drawn (not under track, not on flattened ground, its
   * sprite not taken away, as under a station; in a region not built yet, where it will be drawn);
   * blocked by track, a road, paving, water and anything standing there; otherwise open land. Each
   * with its level. It reads the map and what stands on it, never which regions were built first.
   */
  private fieldCell(x: number, y: number): FieldCell {
    const { w, h } = this.map;
    if (x < 0 || y < 0 || x >= w || y >= h)
      return { kind: CELL_BLOCKED, variant: 0, level: 0, run: 0 };
    const i = y * w + x,
      level = levelAt(this.map, x, y),
      run = this.footprintRuns().get(i);
    if (run !== undefined) return { kind: CELL_BLOCKED, variant: 0, level, run };
    const wheat =
      this.flattened.has(i) || this.trackSprites.has(i) || this.roads.has(i)
        ? undefined
        : this.map.props.get(i)?.find((p) => p.kind === 'wheat');
    if (wheat && (!this.isBuilt(x, y) || this.wheat.sprite(i)))
      return { kind: CELL_FIELD, variant: wheat.variant, level, run: 0 };
    if (
      this.trackSprites.has(i) ||
      this.city.has(i) ||
      this.map.terrain[i] === Terrain.Water ||
      this.roadAt(x, y) ||
      this.roads.has(i) ||
      this.occupied(x, y)
    )
      return { kind: CELL_BLOCKED, variant: 0, level, run: 0 };
    return { kind: CELL_OPEN, variant: 0, level, run: 0 };
  }
  /**
   * The footprint tiles of the buildings with ground data (the ones with a yard, #436), each with
   * the sides of it a wheat field runs up to: W and S (screen NW and SW), but not a side the
   * building's yard has a door path on.
   */
  private footprintRuns() {
    if (this.fieldRuns) return this.fieldRuns;
    const { w, h } = this.map,
      runs = new Map<number, number>();
    for (const f of this.footings.values()) {
      const open = (dx: number, dy: number) =>
          !f.yard.paths.some((p) => p.dx === dx && p.dy === dy),
        run = (open(-1, 0) ? RUN_W : 0) | (open(0, 1) ? RUN_S : 0);
      for (const t of footprintTiles(f.ground, f.x, f.y))
        if (t.x >= 0 && t.y >= 0 && t.x < w && t.y < h) {
          const k = t.y * w + t.x;
          runs.set(k, (runs.get(k) ?? RUN_W | RUN_S) & run);
        }
    }
    this.fieldRuns = runs;
    return runs;
  }

  /** Void ring outside the playable area so zooming out never shows raw background. */
  private buildBorder() {
    const B = WorldRenderer.BORDER;
    const { w, h } = this.map;
    const CH = 16;
    const chunks = new Map<
      string,
      { c: Container; minX: number; minY: number; maxX: number; maxY: number }
    >();
    for (let y = -B; y < h + B; y++)
      for (let x = -B; x < w + B; x++) {
        if (x >= 0 && y >= 0 && x < w && y < h) continue;
        const key = `${Math.floor(x / CH)},${Math.floor(y / CH)}`;
        let ch = chunks.get(key);
        if (!ch) {
          ch = {
            c: new Container(),
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity,
          };
          ch.c.cullable = true;
          ch.c.cullableChildren = false;
          chunks.set(key, ch);
          this.border.addChild(ch.c);
        }
        const f = this.atlas.get(`terrain/void_${(((x * 7 + y * 13) % 3) + 3) % 3}`);
        const sp = new Sprite(f.texture);
        sp.anchor.set(f.anchorX, f.anchorY);
        const pt = tileToWorld(x, y);
        sp.position.set(pt.x, pt.y);
        // fade towards the outside so the edge reads as deep water
        const d = Math.max(-x, -y, x - (w - 1), y - (h - 1));
        sp.alpha = 1;
        const k = Math.max(0.22, 1 - d * 0.11);
        const v = Math.round(255 * k);
        sp.tint = (v << 16) | (v << 8) | Math.min(255, Math.round(v * 1.1));
        ch.c.addChild(sp);
        const block = this.ringKey(
          blockOfTile(x, y, w, h, (tx, ty) => this.regions.regionIndex(tx, ty)),
        );
        const under = this.ringBlocks.get(block);
        if (under) under.push(sp);
        else this.ringBlocks.set(block, [sp]);
        ch.minX = Math.min(ch.minX, pt.x - HALF_W);
        ch.maxX = Math.max(ch.maxX, pt.x + HALF_W);
        ch.minY = Math.min(ch.minY, pt.y - HALF_H);
        ch.maxY = Math.max(ch.maxY, pt.y + HALF_H);
      }
    for (const ch of chunks.values())
      ch.c.cullArea = new Rectangle(ch.minX, ch.minY, ch.maxX - ch.minX, ch.maxY - ch.minY);
  }

  /** One number for a strip block: its region and its layer. */
  private ringKey({ region, front }: { region: number; front: boolean }) {
    return region * 2 + (front ? 1 : 0);
  }
  /**
   * Takes in the ground past the map (edgeStripView.ts). A block stands in place of the void ring
   * under it, which stays until the block has faded in, and for as long as it does not show.
   */
  setEdgeStrip(meshes: StripMesh[]) {
    this.strip.onCover = (region, front, covered) => {
      for (const sp of this.ringBlocks.get(this.ringKey({ region, front })) ?? [])
        sp.visible = !covered;
    };
    this.strip.set(meshes);
    this.reefs ??= new ReefView(this.atlas, this.map, this.reefBack, this.reefFront, (x, y) =>
      this.isBuilt(x, y),
    );
    this.reportStripReach();
  }
  /** The strip goes on from the regions in view and from no others. */
  private showEdgeStrip() {
    this.strip.refresh();
    this.reefs?.refresh();
    this.reportStripReach();
  }
  /** Tells what stands past the map now: each region in view, out to the strip's far edge. */
  private reportStripReach() {
    if (!this.onStripReach) return;
    const { w, h } = this.map;
    const W = EDGE_STRIP_TILES;
    const reach = [...this.strip.regions()].map((i): TileRect => {
      const r = this.regions.regionRect(i);
      const x1 = r.x + r.w,
        y1 = r.y + r.h;
      return {
        x0: r.x > 0 ? r.x : -W,
        y0: r.y > 0 ? r.y : -W,
        x1: x1 < w ? x1 : w + W,
        y1: y1 < h ? y1 : h + W,
      };
    });
    this.onStripReach(reach);
  }

  /** Multiply-tint every ground and prop sprite (seasons). Water and void are left alone. */
  private groundTint = 0xffffff;
  private propTint = 0xffffff;
  private refreshSummits() {
    for (let y = 0; y < this.map.h; y++)
      for (let x = 0; x < this.map.w; x++) this.refreshSummit(x, y);
  }
  /** The summit of tile (x, y): a peak gives way to track, and comes back when the track goes. */
  private refreshSummit(x: number, y: number) {
    if (!this.isBuilt(x, y)) return;
    const k = idx(this.map, x, y),
      show =
        !this.trackFrames.has(k) &&
        this.landscape.active &&
        this.landscape.isPainted(x, y) &&
        this.landscape.summit(x, y);
    let s = this.summitSprites.get(k);
    if (!show) {
      s?.destroy();
      this.summitSprites.delete(k);
      return;
    }
    const key = `terrain/mountain_${this.map.variant[k] % 3}`,
      f = this.atlas.get(key),
      style = this.landscape.style,
      matched = style.summitMatch !== undefined,
      // With a match set, its rock lit like the ground it stands on (the painter's height
      // light) and the season's tint baked in, snow taking its share of it as the ground's
      // snow does, so a cap is no brighter than the snow round it.
      texture = this.surfaces.summit(
        key,
        f,
        style.summitMatch ?? 0,
        matched
          ? sunLight(heightFactor(levelAt(this.map, x, y), style.heightLight ?? 0), ROCK_LUMA)
          : 1,
        matched ? this.groundTint : 0xffffff,
      );
    if (s) s.texture = texture;
    else {
      s = new Sprite({ texture, cullable: true });
      s.anchor.set(f.anchorX, f.anchorY);
      s.scale.set(1.05 + hash2(x + this.map.originX, y + this.map.originY, 27) * 0.3);
      s.zIndex = depthKey(x, y, 2);
      s.renderable = !this.glassOn;
      this.objects.addChild(s);
      this.summitSprites.set(k, s);
    }
    const p = this.surfacePoint(x, y);
    s.position.set(p.x, p.y);
    setOwnTint(s, this.summitTint());
    s.visible = !this.peakCleared(x, y);
  }
  /** No peak picture stands in a cutting or right beside a portal. */
  private clearPeaks() {
    const { w } = this.map;
    for (const [k, s] of this.summitSprites)
      s.visible = !this.peakCleared(k % w, Math.floor(k / w));
  }
  /** Whether a cut or a portal lies within PEAK_CLEAR tiles of tile (x, y). */
  private peakCleared(x: number, y: number) {
    const under = this.underground;
    for (let dy = -PEAK_CLEAR; dy <= PEAK_CLEAR; dy++)
      for (let dx = -PEAK_CLEAR; dx <= PEAK_CLEAR; dx++)
        if (under.isCut(x + dx, y + dy)) return true;
    return under
      .portals()
      .some((p) => Math.abs(p.x - x) <= PEAK_CLEAR && Math.abs(p.y - y) <= PEAK_CLEAR);
  }
  /** What a summit sprite is tinted by: nothing when its picture has the season baked in. */
  private summitTint() {
    return this.landscape.style.summitMatch === undefined ? this.groundTint : 0xffffff;
  }
  /**
   * `dt` seconds on for what the wind moves in `view`: trees, plants, grass and what it takes off
   * them. 0 while the game is paused.
   */
  blow(
    dt: number,
    wind: WindState,
    season: Season,
    view: { x: number; y: number; w: number; h: number },
  ) {
    this.treeSway.update(dt, wind, view);
    this.landscape.blow(dt, wind);
    this.leafFall.root.visible = true;
    this.leafFall.update(dt, wind, season, this.treeSway.inView(view));
  }
  /** Seen from far off nothing sways, and no leaf is seen. */
  rest() {
    this.leafFall.root.visible = false;
  }
  /** The season over the ground and what stands on it; `snow` is how much of the ground it covers. */
  setSeasonTint(ground: number, props: number, snow = 0) {
    this.groundTint = ground;
    this.landscape.setTint(ground, snow);
    // a summit picture has the season baked in, so it is made again
    this.refreshSummits();
    this.propTint = props;
    this.tubes.setSnow(Math.min(1, snow * 1.5));
    this.beams.setSnow(Math.min(1, snow * 1.5));
    this.guideway.setSnow(Math.min(1, snow * 1.5));
    this.bores.setSnow(snow > 0.3);
    this.spans.setSnow(Math.min(1, snow * 1.5));
    this.banks.setTint(props);
    this.dressing.setTint(ground, props);
    for (const block of this.groundBlocks.keys()) this.staleGround.add(block);
    this.tintShownGround();
    this.snowy = snow > 0;
    if (this.snowy && !this.trackTurns) {
      this.trackTurns = true;
      for (const i of this.trackFrames.keys())
        this.showWear(i % this.map.w, Math.floor(i / this.map.w));
    }
    for (const t of this.texturedParts.values()) for (const s of t.snow) s.visible = this.snowy;
    for (const list of this.propSprites.values()) for (const s of list) setOwnTint(s, props);
    for (const list of this.scatterSprites.values()) for (const { s } of list) setOwnTint(s, props);
    for (const fit of this.groundFits.values()) setOwnTint(fit.weeds, props);
  }
  /** Tint the blocks of ground that are drawn and still wear the season before. */
  private tintShownGround() {
    for (const block of this.staleGround) if (!block.culled) this.tintGroundBlock(block);
  }
  /**
   * The season's tint over the ground sprites of `block`, if it waits for it and the ground is
   * drawn: under the painted landscape it is not, and nothing is written until it is again.
   */
  private tintGroundBlock(block: Container) {
    if (!this.ground.visible || !this.staleGround.delete(block)) return;
    for (const i of this.groundBlocks.get(block)!) {
      const s = this.groundSprites[i];
      if (s && this.map.terrain[i] !== Terrain.Water)
        s.tint = this.city.has(i) ? 0xffffff : this.groundTint;
    }
  }
  /** Apply the current season tint to a freshly built region. */
  private applyTintTo(x0: number, y0: number, x1: number, y1: number) {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = idx(this.map, x, y);
        const s = this.groundSprites[i];
        if (s && this.map.terrain[i] !== Terrain.Water)
          s.tint = this.city.has(i) ? 0xffffff : this.groundTint;
        for (const p of this.propSprites.get(i) ?? []) setOwnTint(p, this.propTint);
        for (const p of this.scatterSprites.get(i) ?? []) setOwnTint(p.s, this.propTint);
      }
  }

  /** Show a track piece sprite on a tile (or clear it). Flat: lives in the track layer under objects. */
  /** Highlight colour per tile (path tracing); 0xffffff clears. Night shading is applied on top. */
  private trackHighlight = new Map<number, number>();
  private trackNight = 0;
  setTrackTint(x: number, y: number, color: number) {
    const i = idx(this.map, x, y);
    if (color === 0xffffff) this.trackHighlight.delete(i);
    else this.trackHighlight.set(i, color);
    this.retintTrack(i);
  }
  /** The wear state of the track piece on tile `i`; the game sets it (`TrackWear`). */
  trackWearAt: (i: number) => WearState = () => 'healthy';
  /** The groups of a line's worn frames (`wornTrackGroups`); the game sets it. None: the tint stays. */
  wornTrackGroups:
    ((line: TrackClass, state: WornState) => { name: string; generate: AtlasGenerator }[]) | null =
    null;
  /** The group of two joined switches (`joinTrackGroup`); the game sets it, as `wornTrackGroups`. */
  joinTrackGroup: ((set: JoinSet) => { name: string; generate: AtlasGenerator }) | null = null;
  /** A track frame under the season's snow (`SeasonCoat.track`); the game sets it. None: as drawn. */
  trackCoat: ((key: string, f: FrameInfo) => Texture) | null = null;
  /** It has been winter: from then on track lies in pictures that turn with the season. */
  private trackTurns = false;
  /** Track frame `key` as it shows on tile `i`: under the season, but for the desert, where no snow falls. */
  private trackTexture(key: string, f: FrameInfo, i: number) {
    const { w } = this.map;
    if (!this.trackTurns || !this.trackCoat) return f.texture;
    return materialAt(this.map, i % w, Math.floor(i / w)) === Material.Desert
      ? f.texture
      : this.trackCoat(key, f);
  }
  /** the lines and states already asked for */
  private wornAsked = new Set<string>();
  /** The frames the track tool shows on standing track in place of its own (`previewTrack`). */
  private trackPreview = new Map<number, string | null>();
  /**
   * Show standing track as it would be after the piece in the player's hand is laid: each listed
   * tile takes `frame`, in the ghost's `tint`, until a call no longer lists it; null leaves it bare.
   */
  previewTrack(tiles: readonly { x: number; y: number; frame: string | null }[], tint: number) {
    const next = new Map(tiles.map((t) => [idx(this.map, t.x, t.y), t.frame]));
    this.previewTint = tint;
    for (const i of [...this.trackPreview.keys()])
      if (!next.has(i)) {
        this.trackPreview.delete(i);
        this.showWear(i % this.map.w, Math.floor(i / this.map.w));
      }
    for (const [i, frame] of next) {
      if (this.trackPreview.get(i) === frame) continue;
      this.trackPreview.set(i, frame);
      this.showWear(i % this.map.w, Math.floor(i / this.map.w));
    }
  }
  private previewTint = 0xffffff;
  /** The wear of the pieces on these tiles changed. */
  wearChanged(tiles: readonly { x: number; y: number }[]) {
    for (const t of tiles) this.showWear(t.x, t.y);
    if (tiles.some((t) => isOff(t.y) || this.spanRamps.has(idx(this.map, t.x, t.y))))
      this.builtChanged();
  }
  /** Tile (x, y) as its wear says: the track piece, the deck over it, and how they are tinted. */
  private showWear(x: number, y: number) {
    const i = idx(this.map, x, y),
      held = this.trackPreview.get(i),
      frame = held ?? this.trackFrames.get(i),
      s = this.trackSprites.get(i);
    if (frame === undefined || !s) return;
    if (held === null) {
      s.texture = Texture.EMPTY;
      return;
    }
    const key = this.wornOr(frame, x, y),
      f = this.atlas.get(key);
    s.texture = this.trackTexture(key, f, i);
    s.anchor.set(f.anchorX, f.anchorY);
    this.paintTrack(s, this.trackColour(i));
    this.placeTrackSprite(s, x, y);
    this.refreshDeck(x, y);
  }
  /** The frame `frame` is worn to on tile (x, y), named whether the atlas has it yet or not. */
  private wornName(frame: string, state: WearState, x: number, y: number) {
    return wornFrame(frame, state, tileVariant(frame, x, y));
  }
  /**
   * What tile (x, y) shows for `frame`: its worn frame, once the piece's line and state are drawn.
   * Until then the sound one, which `trackColour` tints, and the set is asked for.
   */
  private wornOr(frame: string, x: number, y: number) {
    const state = this.trackWearAt(idx(this.map, x, y));
    if (state === 'healthy') {
      return onGround(this.drawnTrack(frame), this.railBeds.get(idx(this.map, x, y)));
    }
    const worn = this.wornName(frame, state, x, y);
    if (this.atlas.has(worn)) return worn;
    const joined = joinedFrame(frame);
    if (joined) this.askJoin(joined, state);
    else this.askWorn(frameLine(frame), state);
    return this.drawnTrack(frame);
  }
  /** Have the track of `line` drawn worn to `state`, once. */
  private askWorn(line: TrackClass, state: WornState) {
    if (this.wornTrackGroups && !this.wornAsked.has(`${line}_${state}`)) {
      this.wornAsked.add(`${line}_${state}`);
      for (const group of this.wornTrackGroups(line, state))
        void this.atlas.drawLate(group, () => this.wornCameIn(line, state));
    }
  }
  /**
   * The sound track frame to show for `frame`: a joined switch's is drawn when one is first asked
   * for, and until it is in the switch shows as it turns alone.
   */
  drawnTrack(frame: string) {
    if (this.atlas.has(frame)) return frame;
    const joined = joinedFrame(frame);
    if (!joined) return frame;
    this.askJoin(joined);
    return joined.turn;
  }
  /** Have a switch of `line` at turn `rot` drawn joined to one `span` tiles over, and that one. */
  askJoin(of: { line: TrackClass; rot: number; span: number }, state: WearState = 'healthy') {
    // two that face each other differ by half a turn: one set, named by the lower turn
    const { line, span } = of,
      rot = of.rot & ~2,
      key = `${line}_join${span}_${rot}_${state}`;
    if (!this.joinTrackGroup || this.wornAsked.has(key)) return;
    this.wornAsked.add(key);
    const group = this.joinTrackGroup({ line, state, join: span, rot });
    // a sound one before the worn sets: until it is in, the two switches show loose ends
    void this.atlas.drawLate(group, () => this.wornCameIn(line, state), {
      first: state === 'healthy',
    });
  }
  /** A page of late frames is in: the tiles it has a frame for and that show another turn to it. */
  private wornCameIn(line: TrackClass, state: WearState) {
    this.builtChanged();
    for (const [i, own] of this.trackFrames) {
      const frame = this.trackPreview.get(i) ?? own;
      if (this.trackWearAt(i) !== state || frameLine(frame) !== line) continue;
      const x = i % this.map.w,
        y = Math.floor(i / this.map.w),
        worn = this.wornName(frame, state, x, y);
      if (
        this.atlas.has(worn) &&
        this.trackSprites.get(i)?.texture !== this.trackTexture(worn, this.atlas.get(worn), i)
      )
        this.showWear(x, y);
    }
  }
  private retintTrack(i: number) {
    for (const s of [
      this.trackSprites.get(i),
      this.trackMeshes.get(i),
      this.decks.get(i),
      this.deckMeshes.get(i),
    ])
      if (s) this.paintTrack(s, this.trackColour(i));
  }
  /**
   * The colours a night step owes to culled pieces of track and crossings: each is what the step
   * would have written, and is written as the piece is uncovered.
   */
  private readonly owedTrack = new Map<Container, number>();
  /** Give a track piece the tint `colour` now; nothing older is owed to it then. */
  private paintTrack(s: Sprite | Mesh, colour: number) {
    if (this.owedTrack.size) this.owedTrack.delete(s);
    setOwnTint(s, colour);
  }
  /**
   * `paintTrack` for a night step, which a culled piece does not have to take yet.
   * One among the things that stand is told at once: their atmosphere waits by itself.
   */
  private nightTrack(s: Sprite | Mesh, colour: number) {
    if (s.culled && s.parent !== this.objects && s.tint !== colour) this.owedTrack.set(s, colour);
    else this.paintTrack(s, colour);
  }
  private uncoverTrack(s: Container) {
    const colour = this.owedTrack.get(s);
    if (colour !== undefined) this.paintTrack(s as Sprite, colour);
  }
  private trackColour(i: number) {
    const hl = this.trackHighlight.get(i);
    if (hl !== undefined) return hl;
    if (this.trackPreview.has(i)) return this.previewTint;
    const colour = this.nightColour(i);
    const state = this.trackWearAt(i),
      frame = this.trackFrames.get(i);
    if (state === 'healthy' || frame === undefined) return colour;
    const x = i % this.map.w,
      y = Math.floor(i / this.map.w);
    return this.atlas.has(this.wornName(frame, state, x, y))
      ? colour
      : multiplyColour(colour, WEAR_TINT[state]);
  }
  private nightColour(i: number) {
    // ballast is light; darken it with the night so the line does not glow through the dark, and
    // hold back its blue: grey stone and steel under the night's colour read violet in the grass
    const k = 1 - 0.12 * this.trackNight;
    const local = MATERIAL_COLORS[materialAt(this.map, i % this.map.w, Math.floor(i / this.map.w))];
    const r = Math.round((225 + local[0] * 0.1) * k);
    const g = Math.round((225 + local[1] * 0.1) * k);
    // the night's own light is blue enough: more here turned the lines violet beside the stone
    const b = Math.round((225 + local[2] * 0.1) * k + 0x08 * this.trackNight);
    return (r << 16) | (g << 8) | Math.min(255, b);
  }
  /** Darken every track sprite with the night (0 day .. 1 deep night). */
  setTrackNight(night: number) {
    if (Math.abs(night - this.trackNight) < 0.04) return;
    this.trackNight = night;
    // every piece is told anew what it is owed; pieces gone since the last step are forgotten
    this.owedTrack.clear();
    for (const pieces of [this.trackSprites, this.trackMeshes, this.decks, this.deckMeshes])
      for (const [i, s] of pieces) this.nightTrack(s, this.trackColour(i));
    for (const [i, s] of this.shedSprites) this.nightTrack(s, this.nightColour(i));
    this.tubes.setNight(night);
    this.bores.setNight(night);
    this.spans.setNight(night);
    this.guideway.tint((i) => this.nightColour(i));
    this.beams.tint((x, y) => this.nightColour(idx(this.map, x, y)));
    // the pylons and poles take the night as steel does
    for (const s of this.structures?.values() ?? [])
      if (s.label === 'post') setOwnTint(s, steelNight(night), steelShare(night));
  }
  /**
   * Piers for a bridge platform over land: each stands on the ground under it and reaches up to
   * the deck (`deck` world pixels up, 4 px thick), so none is longer than the drop it spans and
   * none sinks into the terrain. Straight spans (`axis` 0 along y, 1 along x) get a pair of
   * piers (stone) or a braced trestle (wood); curves and switches (`axis` null) a pier per
   * corner. `material` null removes them; `water` stands them in the water under a raised deck,
   * and a `narrow` deck's pull in with it.
   */
  setBridgePiers(
    x: number,
    y: number,
    material: 'wood' | 'stone' | null,
    axis: 0 | 1 | null = null,
    deck = 0,
    water = false,
    narrow = false,
  ) {
    const k = idx(this.map, x, y);
    let g = this.pierGraphics.get(k);
    if (!material) {
      g?.destroy();
      this.pierGraphics.delete(k);
      return;
    }
    if (!g) {
      g = new Graphics();
      this.piers.addChild(g);
      this.pierGraphics.set(k, g);
    }
    g.clear();
    const stone = material === 'stone',
      side = stone ? PAL.stone : PAL.timber,
      hex = (c: RGB, f: number) =>
        (Math.min(255, Math.round(c[0] * f)) << 16) |
        (Math.min(255, Math.round(c[1] * f)) << 8) |
        Math.min(255, Math.round(c[2] * f)),
      top = deck - 4,
      pull = narrow ? NARROW.deck / ACROSS.deck : 1,
      // (along, across) in the span's own axes -> tile offsets.
      at = (l: number, w: number) => (axis === 0 ? { dx: w, dy: l } : { dx: l, dy: w });
    const posts: { dx: number; dy: number; hx: number; hy: number }[] = [];
    if (axis === null)
      for (const cx of [-0.34, 0.34])
        for (const cy of [-0.34, 0.34])
          posts.push({ dx: cx, dy: cy, hx: stone ? 0.09 : 0.04, hy: stone ? 0.09 : 0.04 });
    else if (stone)
      for (const l of [-0.38, 0.38]) {
        const o = at(l, 0);
        const wide = 0.3 * pull;
        posts.push({ ...o, hx: axis ? 0.07 : wide, hy: axis ? wide : 0.07 });
      }
    else
      for (const l of [-0.4, 0.4])
        for (const w of [-0.26 * pull, 0.26 * pull])
          posts.push({ ...at(l, w), hx: 0.035, hy: 0.035 });
    // Far posts first, so nearer ones cover them.
    posts.sort((a, b) => a.dx + a.dy - (b.dx + b.dy));
    const screen = (tx: number, ty: number, z: number) => {
      const p = tileToWorld(tx, ty);
      return { x: p.x, y: p.y - z };
    };
    const feet: { x: number; y: number; ground: number }[] = [];
    for (const p of posts) {
      const fx = x + p.dx,
        fy = y + p.dy,
        ground = water ? this.waterDeck(fx, fy) + WATERLINE : -this.elevationOf(fx, fy);
      feet.push({ x: fx, y: fy, ground });
      if (top - ground < 1) continue;
      const corner = (sx: number, sy: number, z: number) =>
          screen(fx + sx * p.hx, fy + sy * p.hy, z),
        face = (a: [number, number], b: [number, number], c: number) => {
          const pa = corner(a[0], a[1], ground),
            pb = corner(b[0], b[1], ground),
            qb = corner(b[0], b[1], top),
            qa = corner(a[0], a[1], top);
          g!.poly([pa.x, pa.y, pb.x, pb.y, qb.x, qb.y, qa.x, qa.y]).fill(c);
        };
      // The two faces toward the camera: +y lit from the upper left, +x in shade.
      face([-1, 1], [1, 1], hex(side[1], 0.9));
      face([1, 1], [1, -1], hex(side[2], 0.72));
      // A darker band where the pier meets the ground reads as contact, not as a cut.
      const a = corner(-1, 1, ground),
        b = corner(1, 1, ground),
        c = corner(1, -1, ground);
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .lineTo(c.x, c.y)
        .stroke({ width: 1.5, color: hex(side[2], 0.45), alpha: 0.6 });
    }
    // Timber trestles brace their near pair of posts with a cross.
    if (!stone && axis !== null) {
      const near = feet.filter((_, i) => {
        const o = posts[i];
        return (axis ? o.dy : o.dx) > 0;
      });
      if (near.length === 2) {
        const [p, q] = near,
          lo = Math.max(p.ground, q.ground),
          span = top - lo;
        if (span > 4) {
          const a = screen(p.x, p.y, lo + 1),
            b = screen(q.x, q.y, top - 1),
            c = screen(q.x, q.y, lo + 1),
            d = screen(p.x, p.y, top - 1);
          g.moveTo(a.x, a.y)
            .lineTo(b.x, b.y)
            .moveTo(c.x, c.y)
            .lineTo(d.x, d.y)
            .stroke({
              width: 1.5,
              color: hex(side[0], 0.85),
            });
        }
      }
    }
  }
  /**
   * How bridges draw: `textured` the procedural shapes wearing the kit's surfaces
   * (bridgeMeshes.ts), merged with their neighbours into wide bridges; `kit` the illustrated kit
   * pieces; `procedural` the generated spans. Setting it redraws the bridges (onBridgeStyle).
   */
  get bridgeStyle() {
    return this.style;
  }
  set bridgeStyle(style: BridgeStyle) {
    if (style === this.style) return;
    this.style = style;
    this.onBridgeStyle();
  }
  private style: BridgeStyle = 'textured';
  /** Called when the bridge style changes; the game redraws its bridges. */
  onBridgeStyle: () => void = () => {};
  /** The style bridges draw in: the chosen one, or the next whose assets are there. */
  get bridgeMode(): BridgeStyle {
    if (this.style === 'textured' && this.bridgeSurfaces) return 'textured';
    if (this.style !== 'procedural' && this.atlas.has('bridgekit/stone-deck-x')) return 'kit';
    return 'procedural';
  }
  private bridgeSurfaces: BridgeSurfaces | null = null;
  /** Loads the kit's repeating surfaces (public/assets/bridge-surface-*). */
  async loadBridgeSurfaces() {
    if (this.bridgeSurfaces) return true;
    const base = `${import.meta.env.BASE_URL}assets/`;
    try {
      const surfaces = Object.fromEntries(
        await Promise.all(
          Object.entries(BRIDGE_SURFACE_FILES).map(async ([key, n]) => [
            key,
            await Assets.load<Texture>(`${base}${pictureFile(`bridge-surface-${n}`)}`),
          ]),
        ),
      ) as unknown as BridgeSurfaces;
      for (const t of Object.values(surfaces)) prepareSurface(t.source, t === surfaces.moss);
      this.bridgeSurfaces = surfaces;
      return true;
    } catch {
      return false;
    }
  }
  private texturedParts = new Map<number, BridgeParts & { key: string }>();
  /**
   * Tiles whose line stands over the ground: a guideway, a bridge high over what is under it, and the
   * ramps up to one. All of it is drawn among the things that stand, at `lineDepth`, so what is
   * behind it is hidden by it; any other line lies on the ground, under them all.
   */
  private standing = new Set<number>();
  /** The bridge tiles of those, and the ramps. */
  private highDecks = new Set<number>();
  private highRamps = new Set<number>();
  /** Tiles behind a raised deck, on which nothing that grows is drawn (`setRaisedDecks`). */
  private behindDecks = new Set<number>();
  /** The top of each raised deck in world px up, by tile: what the pointer and ghosts stand on. */
  private deckTops = new Map<number, number>();
  /**
   * The raised decks now, each with its top in world px up. Decks are drawn under what stands on
   * the map, so what grows behind one would stand on it: each clears the tiles behind it, as far
   * as it stands over its ground (`TILE_H` px a tile along both axes), of trees and scatter.
   */
  setRaisedDecks(decks: readonly { x: number; y: number; top: number }[]) {
    const { w, h } = this.map,
      was = this.behindDecks,
      now = new Set<number>();
    this.deckTops = new Map(decks.map((d) => [idx(this.map, d.x, d.y), d.top]));
    for (const d of decks) {
      const reach = Math.ceil((d.top - this.bridgeGround(d.x, d.y)) / TILE_H);
      for (let a = 0; a <= reach; a++)
        for (let b = 0; a + b <= reach; b++)
          if (d.x - a >= 0 && d.y - b >= 0 && d.x - a < w && d.y - b < h)
            now.add(idx(this.map, d.x - a, d.y - b));
    }
    this.behindDecks = now;
    for (const k of now)
      if (!was.has(k)) {
        this.removeProps(k % w, Math.floor(k / w));
        this.buildScatterAt(k % w, Math.floor(k / w));
      }
    for (const k of was) if (!now.has(k)) this.rebuildProps(k % w, Math.floor(k / w));
  }
  /** The bridge tiles last drawn, drawn again when the water painted round them may change. */
  private texturedTiles: readonly TexturedBridge[] = [];
  /** A town's paving or a terrain edit came near a textured bridge since it was drawn. */
  private bridgeWaterChanged = false;
  /** Whether the landscape had failed when the bridges were drawn (bridgeGround). */
  private texturedFailed = false;
  /**
   * Every bridge tile in the textured style (none in the others): supports, deck and far
   * parapets under the trains, near parapets over them. Tiles merge with their neighbours
   * (bridgeLayout.ts); a tile whose parts did not change keeps its meshes.
   */
  setTexturedBridges(tiles: readonly TexturedBridge[]) {
    this.texturedTiles = tiles;
    this.bridgeWaterChanged = false;
    this.texturedFailed = this.landscape.failed;
    const surfaces = this.bridgeMode === 'textured' ? this.bridgeSurfaces : null;
    const sites = surfaces ? this.bridgeSitesOf(tiles) : [],
      joins = bridgeJoins(sites, this.map.w),
      faces = bridgeFaces(sites, joins, this.map.w, (s) => this.onWalls(s)),
      ground = (tx: number, ty: number) => this.bridgeGround(tx, ty),
      keep = new Set<number>();
    for (const site of sites) {
      const k = idx(this.map, site.x, site.y),
        j = joins.get(k)!,
        // Everything the meshes depend on, to a tenth of a pixel: the ground is sampled under
        // the tile and in front of it, where it can hide the tile's faces, and the water painted
        // there is given by what it is painted from.
        key = JSON.stringify([
          site.material,
          site.carries,
          site.axis,
          site.water,
          site.raised,
          site.narrow,
          site.level,
          site.open,
          site.line,
          site.piece,
          site.beside,
          site.below,
          site.above,
          site.onward,
          site.cut,
          site.stops,
          site.bow,
          site.flanks,
          site.turns,
          site.mixes,
          site.bare,
          site.posts,
          site.room,
          site.lane,
          site.loose,
          j,
          faces.get(k),
          site.deck.map((z) => Math.round(z * 10)),
          GROUND_SAMPLES.map(([dx, dy]) => Math.round(ground(site.x + dx, site.y + dy) * 10)),
          this.bridgeWaterKey(site.x, site.y),
        ]);
      keep.add(k);
      const old = this.texturedParts.get(k);
      if (old?.key === key) continue;
      if (old) this.destroyBridgeTile(old);
      const parts = this.bridgeParts(site, j, faces.get(k)!, surfaces!);
      this.texturedParts.set(k, { key, ...parts });
    }
    this.highDecks = new Set();
    for (const site of sites) if (this.standsHigh(site)) this.markHigh(site);
    this.restand();
    for (const [k, old] of this.texturedParts)
      if (!keep.has(k)) {
        this.destroyBridgeTile(old);
        this.texturedParts.delete(k);
      }
    this.refreshDecks(keep);
  }
  private destroyBridgeTile(t: BridgeParts) {
    for (const c of [t.under, t.near, t.planking, t.shadow, t.cover]) if (c) destroyBridgeParts(c);
    for (const { part } of t.approaches) destroyBridgeParts(part);
  }
  /** The sites of bridge tiles: each tile with the deck profile it stands on (a road deck's from its run). */
  private bridgeSitesOf(tiles: readonly TexturedBridge[]) {
    const roadDecks = new Map<number, TexturedBridge>(),
      bridged = new Set([...tiles, ...this.texturedTiles].map((t) => idx(this.map, t.x, t.y)));
    for (const t of tiles)
      if (t.carries === 'road' && t.axis !== null) roadDecks.set(idx(this.map, t.x, t.y), t);
    const sites = tiles.map((t) => {
      const site = roadDecks.has(idx(this.map, t.x, t.y))
        ? {
            ...t,
            open: this.roadDeckEnds(t),
            deck: this.roadDeckProfile(t, roadDecks),
            lane: DIRS.map((d) =>
              edgeOffset(
                t.x + this.map.originX + DIR_DX[d] / 2,
                t.y + this.map.originY + DIR_DY[d] / 2,
                DIR_DX[d] !== 0,
              ),
            ),
          }
        : { ...t, deck: this.deckProfile(t.x, t.y, t.axis, t.water, t.height) };
      return {
        ...site,
        beside: this.linesBeside(site, bridged),
        above: this.linesBelow(site, bridged),
        loose: DIRS.map((d) => {
          const x = t.x + DIR_DX[d],
            y = t.y + DIR_DY[d];
          if (!site.open?.[d] || x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
          const k = idx(this.map, x, y);
          return (
            this.map.terrain[k] === Terrain.Water && !bridged.has(k) && !this.trackFrames.has(k)
          );
        }),
      };
    });
    const w = this.map.w;
    return linkedDecks(trimmedDecks(steppedDecks(sites, w), w), w);
  }
  /**
   * The edges of a bridge tile (N, E, S, W) with rail on the ground beside them at the deck's
   * height: a line beside this one whose bridge (`bridged`, every bridge tile) starts further on.
   */
  private linesBeside(site: BridgeSite, bridged: ReadonlySet<number>) {
    return DIRS.map((d) => {
      const x = site.x + DIR_DX[d],
        y = site.y + DIR_DY[d];
      if (site.axis === null || (site.axis === 1 ? DIR_DX[d] : DIR_DY[d]) !== 0) return false;
      if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
      const k = idx(this.map, x, y);
      if (bridged.has(k) || !this.trackFrames.has(k)) return false;
      const rail = this.deckProfile(x, y, site.axis, false);
      return [0, rail.length - 1].every(
        (i) => Math.abs(rail[i] - site.deck[i && site.deck.length - 1]) <= 1,
      );
    });
  }
  /**
   * How far below a stone deck (its edges N, E, S, W) a line on the ground beside it lies at the
   * start, the middle and the end of the edge, where it parts from this one: it comes down to land
   * sooner. Null: none, or one that is level or further below.
   */
  private linesBelow(site: BridgeSite, bridged: ReadonlySet<number>) {
    if (site.axis === null || site.material !== 'stone' || site.carries === 'road')
      return undefined;
    const falls = DIRS.map((d) => {
      const x = site.x + DIR_DX[d],
        y = site.y + DIR_DY[d];
      if ((site.axis === 1 ? DIR_DX[d] : DIR_DY[d]) !== 0) return null;
      if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return null;
      const k = idx(this.map, x, y);
      if (bridged.has(k) || !this.trackFrames.has(k)) return null;
      const rail = this.deckProfile(x, y, site.axis, false),
        last = site.deck.length - 1;
      if (rail.length <= last) return null;
      const fall = [0, last / 2, last].map((i) => site.deck[i] - rail[i]);
      return fall.every((f) => f > -1) && Math.max(...fall) > 1 && Math.min(...fall) <= BALLAST_FALL
        ? fall.map((f) => Math.max(0, f))
        : null;
    });
    return falls.some((f) => f) ? falls : undefined;
  }
  /** Whether a bridge tile stands on walls (arches, trestles) and not on piers cut to the ground. */
  private onWalls(site: BridgeSite & { water: boolean }) {
    return site.material === 'wood' || site.water || !!site.raised || this.overValley(site);
  }
  /** The meshes of one bridge tile, added to the piers and the objects where the trains pass between them. */
  private bridgeParts(
    site: ReturnType<WorldRenderer['bridgeSitesOf']>[number],
    joins: Joins,
    faces: Faces,
    surfaces: BridgeSurfaces,
  ): BridgeParts {
    const [from, to] = GROUND_BOX,
      parts = bridgeTileMeshes(
        {
          ...site,
          waterline: this.waterDeck(site.x, site.y) + WATERLINE,
          ground: (tx: number, ty: number) => this.bridgeGround(tx, ty),
          top: this.groundTop(site.x + from, site.y + from, site.x + to, site.y + to),
          rail: (tx: number, ty: number) => -this.railAt(tx, ty).dz,
        },
        // stone over a valley stands on arches as it does over water
        bridgePlan(site, joins, site.water || this.overValley(site), faces),
        surfaces,
      );
    const high = this.standsHigh(site),
      line = lineDepth(site.x, site.y);
    parts.under.zIndex = high ? line + ON_LINE.walls : site.x + site.y;
    parts.near.zIndex = depthKey(site.x, site.y, PARAPET_LAYER);
    (high ? this.objects : this.piers).addChild(parts.under);
    for (const { part, ahead, over } of parts.approaches) {
      const tile = Math.floor(ahead);
      // among the standing things it sorts within the tile it lies on, under the track there
      part.zIndex = high
        ? line + tile * 100 + (over ? ON_LINE.boards : ON_LINE.walls) + (ahead - tile) * 0.1
        : site.x + site.y + ahead;
      (high ? this.objects : over ? this.plankings : this.piers).addChild(part);
    }
    if (parts.shadow) {
      // under every tile's piers
      parts.shadow.zIndex = -1;
      this.piers.addChild(parts.shadow);
    }
    for (const s of parts.snow) s.visible = this.snowy;
    this.showSeams(parts);
    if (parts.cover && this.water) this.waterCover.addChild(parts.cover);
    this.objects.addChild(parts.near);
    if (parts.planking) {
      // nearer tiles later: a rail stands up over the boards of the tile behind it
      parts.planking.zIndex = high ? line + ON_LINE.boards : site.x + site.y;
      (high ? this.objects : this.plankings).addChild(parts.planking);
    }
    return parts;
  }
  /** Whether a bridge tile's deck is high over what is under it: raised, or over a valley. */
  private standsHigh(site: BridgeSite & { water: boolean }) {
    return (
      !!site.raised ||
      (!site.water && site.deck[site.deck.length >> 1] - this.bridgeGround(site.x, site.y) > 10)
    );
  }
  /** A bridge tile that stands high, with the line beside its ends, which its walls run on under. */
  private markHigh({ x, y, axis }: BridgeSite) {
    const { w, h } = this.map;
    this.highDecks.add(idx(this.map, x, y));
    for (const d of DIRS) {
      const tx = x + DIR_DX[d],
        ty = y + DIR_DY[d];
      if (axis !== null && (axis === 1 ? DIR_DX[d] : DIR_DY[d]) === 0) continue;
      if (tx >= 0 && ty >= 0 && tx < w && ty < h) this.highDecks.add(idx(this.map, tx, ty));
    }
  }
  /** Is the guideway of tile `i` on its low beam there? A raised one is not drawn with the track. */
  private guidewayStands(i: number, frame: string | null) {
    return frame !== null && STANDING_TRACK.test(frame) && !this.railBeds.get(i)?.raised;
  }
  /** Work out again which lines stand, and draw the track of those that changed where it belongs. */
  private restand() {
    const was = this.standing,
      now = new Set([...this.highDecks, ...this.highRamps]);
    for (const [i, frame] of this.trackFrames) if (this.guidewayStands(i, frame)) now.add(i);
    this.standing = now;
    for (const set of [was, now])
      for (const i of set)
        if (was.has(i) !== now.has(i)) {
          const s = this.trackSprites.get(i);
          if (s) this.layTrack(s, i % this.map.w, Math.floor(i / this.map.w));
        }
  }
  /** A stone span with the ground far enough under its deck for an arch. */
  private overValley(site: BridgeSite) {
    return (
      site.material === 'stone' &&
      site.axis !== null &&
      site.deck[2] - this.bridgeGround(site.x, site.y) > 10
    );
  }
  private bridgeGhostParts: BridgeParts[] = [];
  /** The ghost's one group: its alpha is applied to the whole picture, not to each mesh. */
  private bridgeGhostRoot: Container | null = null;
  /**
   * The ghost of bridge tiles about to be placed: drawn by the very code that draws a placed bridge
   * (`bridgeTileMeshes`), from the same `TexturedBridge` the game gives it, joined with the bridges
   * beside it as the placed ones will be. Every mesh keeps its own face shading (`tintOf` only
   * multiplies it, so a bridge that can be built keeps its colours and one that cannot goes red),
   * and the whole group is blended see-through once (a filter), so overlapping faces do not show
   * through each other. `rails` is the rail a drag lays on each tile: its straight, drawn on the
   * deck. Returns false when bridges are not drawn as meshes (the kit and procedural styles),
   * where the caller shows a sprite.
   */
  setBridgeGhost(
    tiles: readonly TexturedBridge[],
    tintOf: (i: number) => number,
    rails: readonly ({ cls: string; rot: number } | null)[] = [],
    alpha = 0.85,
  ): boolean {
    this.clearBridgeGhost();
    const surfaces = this.bridgeMode === 'textured' ? this.bridgeSurfaces : null;
    if (!surfaces || !tiles.length) return false;
    const at = new Set(tiles.map((t) => idx(this.map, t.x, t.y))),
      // the placed bridges the ghost would merge with, so its walls and parapets meet theirs
      beside = this.texturedTiles.filter(
        (t) =>
          !at.has(idx(this.map, t.x, t.y)) &&
          tiles.some((g) => Math.abs(g.x - t.x) <= 1 && Math.abs(g.y - t.y) <= 1),
      ),
      sites = this.bridgeSitesOf([...tiles, ...beside]),
      joins = bridgeJoins(sites, this.map.w),
      faces = bridgeFaces(sites, joins, this.map.w, (s) => this.onWalls(s)),
      root = Object.assign(new Container(), { sortableChildren: true }),
      drawn: (BridgeParts & { rail: Sprite | null; depth: number })[] = [];
    // a tile no track needs has no deck, so the sites are found by their place
    const own = new Map(tiles.map((t, i) => [idx(this.map, t.x, t.y), i]));
    for (const site of sites) {
      const k = idx(this.map, site.x, site.y),
        i = own.get(k);
      if (i === undefined) continue;
      const parts = this.bridgeParts(site, joins.get(k)!, faces.get(k)!, surfaces);
      const tint = tintOf(i),
        shade = (n: Container) => {
          if ('tint' in n) {
            const m = n as unknown as { tint: number };
            m.tint = multiplyTint(m.tint, tint);
          }
          n.children.forEach((k) => shade(k as Container));
        };
      shade(parts.under);
      shade(parts.near);
      for (const { part } of parts.approaches) shade(part);
      let rail: Sprite | null = null;
      // a timber deck carries its own rails, over the track piece
      const r = parts.planking ? null : rails[i];
      if (parts.planking) shade(parts.planking);
      if (r) {
        const frame = `track/straight_${r.cls}_${r.rot % 2}`;
        if (this.atlas.has(frame)) {
          const p = tileToWorld(site.x, site.y);
          rail = this.makeOverlaySprite(frame);
          rail.position.set(p.x, p.y - deckAtOffset(site, 0, 0));
          rail.tint = tint;
        }
      }
      this.bridgeGhostParts.push(parts);
      drawn.push({ ...parts, rail, depth: site.x + site.y });
    }
    // Far tiles first: every deck, then the rails on them, then each tile's near parapets.
    drawn.sort((a, b) => a.depth - b.depth);
    // (the parts carry the zIndex the placed bridge sorts by, which would put the rails first)
    const n = drawn.length;
    drawn.forEach((d, k) => {
      d.under.zIndex = k;
      d.near.zIndex = 2 * n + k;
      root.addChild(d.under, d.near);
      for (const { part, ahead, over } of d.approaches) {
        part.zIndex = (over ? n : 0) + k + ahead * 0.5;
        root.addChild(part);
      }
      for (const rail of [d.rail, d.planking])
        if (rail) {
          rail.zIndex = n + k;
          root.addChild(rail);
        }
      if (d.shadow) root.addChild(d.shadow);
    });
    root.filters = [new AlphaFilter({ alpha })];
    // Like every other ghost, over the objects (a tree beside the stretch must not hide it), but
    // under the cursor marks the overlay already holds.
    this.overlay.addChildAt(root, 0);
    this.bridgeGhostRoot = root;
    return true;
  }
  clearBridgeGhost() {
    for (const p of this.bridgeGhostParts) this.destroyBridgeTile(p);
    this.bridgeGhostParts = [];
    if (this.bridgeGhostRoot) {
      // the filter and the rail sprites go with the group; its meshes are already destroyed above
      this.bridgeGhostRoot.destroy({ children: true });
      this.bridgeGhostRoot = null;
    }
  }
  /**
   * The edges of road deck `t` its road leaves through (N, E, S, W): its ends along its axis where
   * a road runs on. Over water each rests on the bank's abutment there, as a rail deck's does
   * where its track runs on (`bridgePlan`).
   */
  private roadDeckEnds(t: TexturedBridge) {
    return DIRS.map(
      (d) =>
        (t.axis === 1 ? DIR_DX[d] !== 0 : DIR_DY[d] !== 0) &&
        this.hasRoad(t.x + DIR_DX[d], t.y + DIR_DY[d]),
    );
  }
  /**
   * Road deck `t`'s top in world px up at DECK_SAMPLES along its axis (`roadDeckSamples`): straight
   * from the ground where its run of road decks (`decks`, by tile, on one axis) meets the bank at
   * one end to the ground at the other. Over water it never sinks below the waterline's deck.
   */
  private roadDeckProfile(t: TexturedBridge, decks: ReadonlyMap<number, TexturedBridge>) {
    const alongX = t.axis === 1,
      { w, h } = this.map,
      inRun = (k: number) => {
        const x = alongX ? t.x + k : t.x,
          y = alongX ? t.y : t.y + k;
        return (
          x >= 0 && y >= 0 && x < w && y < h && decks.get(idx(this.map, x, y))?.axis === t.axis
        );
      };
    let back = 0,
      on = 0;
    while (back < w + h && inRun(-back - 1)) back++;
    while (on < w + h && inRun(on + 1)) on++;
    const centre = alongX ? t.x : t.y,
      start = centre - back - 0.5,
      end = centre + on + 0.5,
      // the ground just off the run's end, on the bank
      bank = (l: number) => -(alongX ? this.groundAt(l, t.y) : this.groundAt(t.x, l)).dz,
      floor = t.water ? Math.max(0, -this.groundAt(t.x, t.y).dz) : -Infinity;
    return roadDeckSamples(
      centre,
      start,
      bank(start - BANK_READ),
      end,
      bank(end + BANK_READ),
      floor,
    );
  }
  /**
   * A bridge deck's top (the rail level) in world px up at DECK_SAMPLES along its axis; one level
   * for a pad. Over water it never sinks below the waterline's deck, and it never sinks below the
   * `height` stored for it, in levels, where no rail runs along it: a raised deck stands there too.
   */
  private deckProfile(
    x: number,
    y: number,
    axis: 0 | 1 | null,
    water: boolean,
    height = 0,
  ): number[] {
    const tile = this.railBeds.get(idx(this.map, x, y)),
      dir = axis === 1 ? 'x' : 'y',
      bed = tile?.axis === dir ? tile : tile?.cross?.axis === dir ? tile.cross : undefined,
      over = water ? this.waterDeck(x, y) : -Infinity,
      least = Math.max(over, height * this.levelPx),
      floor = (z: number) => Math.max(least, z);
    if (axis === null || !bed || this.landscape.failed) return [floor(-this.railAt(x, y).dz)];
    // the rail knows the stored height, and comes down from it over the bridge's last tile
    return deckSamples(bed, axis === 1 ? x : y, this.levelPx).map((z) => Math.max(over, z));
  }
  /**
   * Ground under a bridge, world px up: the terrain, or the waterline where the landscape paints
   * water (`underPaintedWater`, the painter's own waterline inside the tile). With the landscape
   * off for the session the per-tile ground shows instead, its water a whole tile.
   */
  private bridgeGround(tx: number, ty: number) {
    let water: boolean;
    if (!this.landscape.failed) water = underPaintedWater(this.map, tx, ty, this.paved);
    else {
      const x = Math.round(tx),
        y = Math.round(ty);
      water =
        x >= 0 &&
        y >= 0 &&
        x < this.map.w &&
        y < this.map.h &&
        this.map.terrain[idx(this.map, x, y)] === Terrain.Water;
    }
    return water ? this.waterDeck(tx, ty) + WATERLINE : -this.elevationOf(tx, ty);
  }
  /** World px up a deck at the water's level stands over (tx, ty): 0 at level 0. */
  waterDeck(tx: number, ty: number) {
    const x = Math.max(0, Math.min(this.map.w - 1, Math.round(tx))),
      y = Math.max(0, Math.min(this.map.h - 1, Math.round(ty)));
    return (this.map.waterSurface?.[idx(this.map, x, y)] ?? 0) * this.levelPx;
  }
  /** A height (world px up) the ground under bridges never exceeds in the box given. */
  private groundTop(x0: number, y0: number, x1: number, y1: number) {
    // The per-tile ground stands a mountain's two steps up at most (elevationOf).
    return this.landscape.failed ? 2 * ELEV_PX : this.landscape.heightTop(x0, y0, x1, y1);
  }
  /** A town's tile, paved by the painter (`setCity`). */
  private readonly paved = (tile: number) => this.city.has(tile);
  /**
   * What the water painted round bridge tile (x, y) is made from: per tile of WATER_TILES (the
   * painter's blend reads no others for the points the tile's faces are cut to), whether it is
   * water and whether it is paved, and whether the per-tile ground stands in for the landscape.
   * Off the map, the edge tile, as the painter reads it.
   */
  private bridgeWaterKey(x: number, y: number) {
    const { w, h } = this.map,
      [from, to] = WATER_TILES;
    let key = this.landscape.failed ? 'tiles:' : 'painted:';
    for (let ty = y + from; ty <= y + to; ty++)
      for (let tx = x + from; tx <= x + to; tx++) {
        const k = Math.max(0, Math.min(h - 1, ty)) * w + Math.max(0, Math.min(w - 1, tx));
        key += (this.map.terrain[k] === Terrain.Water ? 1 : 0) + (this.city.has(k) ? 2 : 0);
      }
    return key;
  }
  /** Is tile (x, y) among the tiles whose water a textured bridge tile is cut to (WATER_TILES)? */
  private nearTexturedBridge(x: number, y: number) {
    const [from, to] = WATER_TILES;
    for (const k of this.texturedParts.keys()) {
      const dx = x - (k % this.map.w),
        dy = y - Math.floor(k / this.map.w);
      if (dx >= from && dx <= to && dy >= from && dy <= to) return true;
    }
    return false;
  }
  private kitParts = new Map<number, Container>();
  /**
   * Everything under a kit bridge deck on one tile, in the pier layer: piers or trestle posts cut
   * to the ground (or into the water) under each one, timber braces between the posts, and over
   * water stone arches or timber trusses hung from both deck edges. `axis` 0 runs along y, 1
   * along x, null is a pad under a curve or switch; `deck` is the rail level in world px. A
   * `raised` deck stands on piers or posts in the water too, and over land on the ground. A
   * `narrow` deck's supports pull in with it (`NARROW`).
   */
  setBridgeKit(
    x: number,
    y: number,
    material: 'wood' | 'stone' | null,
    axis: 0 | 1 | null = null,
    deck = 0,
    water = false,
    raised = false,
    narrow = false,
  ) {
    const k = idx(this.map, x, y);
    this.kitParts.get(k)?.destroy({ children: true });
    this.kitParts.delete(k);
    if (!material) return;
    const c = new Container(),
      stone = material === 'stone',
      dir = axis === 1 ? 'x' : 'y',
      slab = `${material}-${axis === null ? 'pad' : `deck-${dir}${narrow ? '-narrow' : ''}`}`,
      pull = narrow ? NARROW.deck / ACROSS.deck : 1,
      underside = deck - BRIDGE_KIT[slab].thickness!,
      at = (l: number, w: number) => (axis === 0 ? { dx: w, dy: l } : { dx: l, dy: w }),
      screen = (tx: number, ty: number, z: number) => {
        const p = tileToWorld(tx, ty);
        return { x: p.x, y: p.y - z };
      },
      ground = (tx: number, ty: number) =>
        water ? this.waterDeck(tx, ty) - 30 : -this.elevationOf(tx, ty);
    // Walls hung under both long edges, over water: the far one first.
    if ((water || raised) && axis !== null) {
      const key = `${material}-${stone ? 'arch' : 'truss'}-${dir}`,
        f = this.atlas.get(`bridgekit/${key}`),
        h = BRIDGE_KIT[key].height!;
      for (const far of [true, false]) {
        const s = new Sprite(f.texture),
          // Drawn on the near tile edge: its own width off that edge, in by what a narrow deck pulls.
          reach = (far ? -1 : 0) + ((far ? 1 : -1) * (1 - pull)) / 2,
          o = axis === 1 ? { dx: 0, dy: reach } : { dx: reach, dy: 0 },
          // Tucked a few px up behind the deck, so no water shows between them.
          p = screen(x + o.dx, y + o.dy, underside - h + 4);
        s.anchor.set(f.anchorX, f.anchorY);
        s.position.set(p.x, p.y);
        c.addChild(s);
      }
    }
    // Piers (stone) or posts (wood), far ones first so nearer ones cover them.
    const shaft = stone ? 'stone-pier' : 'wood-post',
      f = this.atlas.get(`bridgekit/${shaft}`),
      half = (stone ? 0.2 : 0.07) * 32,
      spots: { dx: number; dy: number }[] = [];
    if (axis === null)
      for (const a of [-0.36, 0.36]) for (const b of [-0.36, 0.36]) spots.push({ dx: a, dy: b });
    else if (!water || !stone || raised)
      for (const l of [-0.4, 0.4]) for (const w of [-0.3, 0.3]) spots.push(at(l, w * pull));
    spots.sort((a, b) => a.dx + a.dy - (b.dx + b.dy));
    const feet = new Map<string, number>();
    for (const o of spots) {
      const gx = x + o.dx,
        gy = y + o.dy,
        g = ground(gx, gy),
        length = underside - g;
      feet.set(`${o.dx},${o.dy}`, g);
      if (length < 1) continue;
      const cut = this.surfaces.shaft(`bridgekit/${shaft}`, f, length, half, water ? 6 : 0),
        s = new Sprite(cut.texture),
        p = screen(gx, gy, underside);
      s.anchor.set(f.anchorX, cut.anchorY);
      s.position.set(p.x, p.y);
      c.addChild(s);
    }
    // Timber braces across each pair of posts along the span.
    if (!stone && axis !== null) {
      const key = `wood-brace-${dir}`,
        bf = this.atlas.get(`bridgekit/${key}`),
        bh = BRIDGE_KIT[key].height!;
      for (const w of [-0.3 * pull, 0.3 * pull]) {
        const a = at(-0.4, w),
          b = at(0.4, w),
          lo = Math.max(feet.get(`${a.dx},${a.dy}`) ?? 0, feet.get(`${b.dx},${b.dy}`) ?? 0),
          span = underside - lo;
        if (span < 5) continue;
        // The brace is drawn on the near tile edge; move it onto this post line, 0.8 tile long.
        const edge = at(0, 0.5),
          line = at(0, w),
          // A raised trestle stands in storeys, each brace about as tall as it was painted.
          storeys = raised ? Math.max(1, Math.round(span / bh)) : 1;
        for (let n = 0; n < storeys; n++) {
          const s = new Sprite(bf.texture),
            p = screen(x + line.dx - edge.dx, y + line.dy - edge.dy, lo + (n * span) / storeys);
          s.anchor.set(bf.anchorX, bf.anchorY);
          s.scale.set(BRIDGE_KIT[key].along ?? 0.8, span / storeys / bh);
          s.position.set(p.x, p.y);
          c.addChild(s);
        }
      }
    }
    this.piers.addChild(c);
    this.kitParts.set(k, c);
  }
  /** `lift` raises the platform above the ground plane: a bridge deck carried over land. */
  setPlatform(
    x: number,
    y: number,
    frame: string | null,
    layer = 0,
    clipToWater = false,
    lift = 0,
  ) {
    const key = y * this.map.w + x + layer * this.map.w * this.map.h;
    let s = this.platformSprites.get(key);
    if (!frame) {
      this.platformMasks.get(key)?.destroy();
      this.platformMasks.delete(key);
      s?.destroy();
      this.platformSprites.delete(key);
      return;
    }
    if (!s) {
      s = new Sprite();
      this.platforms.addChild(s);
      this.platformSprites.set(key, s);
    }
    const f = this.atlas.get(frame);
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
    const p = tileToWorld(x, y);
    s.position.set(p.x, p.y - lift);
    if (clipToWater) {
      let mask = this.platformMasks.get(key);
      if (!mask) {
        mask = new Graphics();
        this.platforms.addChild(mask);
        this.platformMasks.set(key, mask);
      }
      mask.clear();
      // Below-deck masonry must disappear behind the bank. Its screen-space height
      // can otherwise put the foot of a pier over a completely different land tile.
      for (let ty = Math.max(0, y - 3); ty <= Math.min(this.map.h - 1, y + 3); ty++)
        for (let tx = Math.max(0, x - 3); tx <= Math.min(this.map.w - 1, x + 3); tx++) {
          if (this.map.terrain[idx(this.map, tx, ty)] !== Terrain.Water) continue;
          const q = tileToWorld(tx, ty);
          mask
            .poly([q.x, q.y - HALF_H, q.x + HALF_W, q.y, q.x, q.y + HALF_H, q.x - HALF_W, q.y])
            .fill(0xffffff);
        }
      s.mask = mask;
    } else if (this.platformMasks.has(key)) {
      s.mask = null;
      this.platformMasks.get(key)!.destroy();
      this.platformMasks.delete(key);
    }
  }
  /** The straight track that lies on the ground: not on a bridge, a ramp or in a tunnel. */
  private *groundRails(): Iterable<RailTile> {
    for (const [i, frame] of this.trackFrames) {
      const s = straightOf(frame);
      if (!s) continue;
      const x = i % this.map.w,
        y = Math.floor(i / this.map.w);
      if (this.deckTops?.has(i) || this.spanRamps.has(i)) continue;
      if (Math.abs(this.railAt(x, y).dz - this.elevationOf(x, y)) < 1) yield { x, y, ...s };
    }
  }

  setTrack(x: number, y: number, frame: string | null) {
    const i = idx(this.map, x, y);
    if (this.trackFrames.get(i) !== (frame ?? undefined)) {
      this.lineVersion++;
      this.builtChanged();
    }
    let s = this.trackSprites.get(i);
    const beam =
      STANDING_TRACK.test(this.trackFrames.get(i) ?? '') || STANDING_TRACK.test(frame ?? '');
    if (frame) this.trackFrames.set(i, frame);
    else this.trackFrames.delete(i);
    if (beam)
      if (this.guidewayStands(i, frame) || this.highDecks.has(i) || this.highRamps.has(i))
        this.standing.add(i);
      else this.standing.delete(i);
    this.refreshSummit(x, y);
    this.standTube(x, y);
    if (!frame) {
      this.beams.remove(x, y);
      this.guideway.remove(i);
      if (s) {
        s.destroy();
        this.trackSprites.delete(i);
      }
      this.trackMeshes.get(i)?.destroy();
      this.trackMeshes.delete(i);
      this.showProps(i);
      this.refreshScatter(x, y, 0);
      this.wheat.near(x, y);
      this.trackUnderRoad(x, y);
      this.portals.touch(x, y);
      if (beam) this.beamChanged(x, y);
      if (beam) this.endsChanged(x, y);
      return;
    }
    const key = this.wornOr(frame, x, y),
      f = this.atlas.get(key),
      texture = this.trackTexture(key, f, i);
    if (!s) {
      s = new Sprite(texture);
      s.cullable = true;
      this.trackSprites.set(i, s);
    } else s.texture = texture;
    s.anchor.set(f.anchorX, f.anchorY);
    this.layTrack(s, x, y);
    this.showProps(i);
    this.refreshScatter(x, y, 0);
    this.wheat.near(x, y);
    this.trackUnderRoad(x, y);
    this.portals.touch(x, y);
    if (beam) this.beamChanged(x, y);
    if (beam) this.endsChanged(x, y);
  }
  /** Put the track piece `s` of tile (x, y) where its line is drawn: high up, or on the ground. */
  private layTrack(s: Sprite, x: number, y: number) {
    const i = idx(this.map, x, y),
      high = this.standing.has(i),
      layer = high ? this.objects : this.track;
    if (s.parent !== layer) {
      layer.addChild(s);
      this.trackMeshes.get(i)?.destroy();
      this.trackMeshes.delete(i);
    }
    s.zIndex = high ? lineDepth(x, y) + ON_LINE.track : x + y;
    this.paintTrack(s, this.trackColour(i));
    this.placeTrackSprite(s, x, y);
  }
  /**
   * The rails a depot on `tiles` shows on its floor (`shedRails`), in the track layer under its
   * building, in place of those it showed; none when it is gone.
   */
  setShedRails(tiles: readonly { x: number; y: number }[], rails: readonly ShedRail[]) {
    for (const { x, y } of tiles) {
      const i = idx(this.map, x, y);
      this.shedSprites.get(i)?.destroy();
      this.shedSprites.delete(i);
      this.shedTubes.delete(i);
      this.tubeHalls.delete(i);
    }
    for (const { x, y, frame } of rails) {
      const i = idx(this.map, x, y),
        f = this.atlas.get(underTube(frame)),
        s = new Sprite(f.texture);
      s.cullable = true;
      this.track.addChild(s);
      this.shedSprites.set(i, s);
      if (tubeDir(frame) !== undefined) this.shedTubes.set(i, frame);
      s.anchor.set(f.anchorX, f.anchorY);
      s.zIndex = x + y;
      this.paintTrack(s, this.nightColour(i));
      this.placeShedRail(s, x, y);
    }
    // the tube through a terminal, laid by the player or not, stands over the hall's picture, which
    // is sorted from the first of these tiles (`terminalLayer`)
    const inHall = tiles.filter(({ x, y }) => this.tubeFrame(x, y) !== undefined);
    if (inHall.length) {
      const first = (of: readonly { x: number; y: number }[]) =>
        Math.min(...of.map(({ x, y }) => depthKey(x, y)));
      const hall = first(inHall) + hallLayer(first(inHall) === first(tiles));
      for (const { x, y } of inHall) this.tubeHalls.set(idx(this.map, x, y), hall);
    }
    for (const { x, y } of tiles) {
      this.standTube(x, y);
      this.endsChanged(x, y);
    }
  }
  /** The tube's frame on tile (x, y), the player's or a terminal's; undefined without one. */
  private tubeFrame(x: number, y: number) {
    const i = idx(this.map, x, y),
      frame = this.trackFrames.get(i) ?? this.shedTubes.get(i);
    return tubeDir(frame) === undefined ? undefined : frame;
  }
  /** Stand the tube on tile (x, y) as its frame, the road and the water there ask, or take it off. */
  private standTube(x: number, y: number) {
    const frame = this.tubeFrame(x, y);
    if (frame === undefined || this.spans.ramp(x, y)) return this.tubes.remove(x, y);
    const dir = tubeDir(frame)!,
      tile = this.railBeds.get(idx(this.map, x, y)),
      across = (1 - dir) as TubeDir;
    this.tubes.set(x, y, tileToWorld(x, y), this.tubeSite(x, y, frame, dir, tile));
    const shape = this.bores.shapeAt(x, y);
    if (shape) this.tubes.window(x, y, dir, shape);
    if (TUBE_OVER_TUBE.test(frame))
      this.tubes.set(x, y, tileToWorld(x, y), this.tubeSite(x, y, frame, across, tile));
    else this.tubes.remove(x, y, across);
  }
  /** What the tube along `dir` on tile (x, y), whose track shows `frame`, is drawn from. */
  private tubeSite(
    x: number,
    y: number,
    frame: string,
    dir: TubeDir,
    tile: RailBed | undefined,
  ): TubeSite {
    const i = idx(this.map, x, y),
      bed = this.landscape.failed ? undefined : bedAlong(tile, dir ? 'x' : 'y'),
      other = this.landscape.failed ? undefined : bedAlong(tile, dir ? 'y' : 'x'),
      centre = dir ? x : y,
      twice = TUBE_OVER_TUBE.test(frame),
      // of two tubes that cross, the one that is up passes over the other
      over = tubeCrosses(frame) && (!twice || dir === tubeDir(frame)),
      ground = -this.groundAt(x, y).dz;
    return {
      dir,
      below: over
        ? twice || other?.raised
          ? 'raised'
          : 'line'
        : twice || this.hasRoad(x, y)
          ? 'road'
          : undefined,
      wet: this.map.terrain[i] === Terrain.Water,
      hall: this.tubeHalls.get(i),
      heights: bed ? BEAM_STEPS.map((t) => railLevel(bed, centre + t) * this.levelPx) : [ground],
      foot: bed?.raised ? ground : undefined,
    };
  }
  /** Lay its end and its snow over the guideway on tile (x, y), where it is on the ground. */
  private dressGuideway(x: number, y: number) {
    const i = idx(this.map, x, y),
      frame = this.trackFrames.get(i);
    if (!frame || !STANDING_TRACK.test(frame) || this.railBeds.get(i)?.raised)
      return this.guideway.remove(i);
    const ends = this.guidewayEnds(x, y);
    this.guideway.set(
      i,
      frame,
      ([1, 0] as const).filter((dir) => ends.includes(dir ? Dir.E : Dir.S)),
      this.map.terrain[i] === Terrain.Water && !this.railBeds.get(i)?.bridge,
      lineDepth(x, y) + ON_LINE.track,
      this.nightColour(i),
      (s) => this.seated(s, x, y),
    );
  }
  /**
   * A picture over the track of tile (x, y) in its place: `s` itself where the line runs level, else
   * a mesh of it that follows the climbing rail, in place of `s`.
   */
  private seated(s: Sprite, x: number, y: number): Container {
    const p = tileToWorld(x, y),
      tile = this.railBeds.get(idx(this.map, x, y)),
      bed = tile && bedBelow(tile);
    if (!bed || bed.flat || this.landscape.failed) {
      standOnGround(s, p.x, p.y, { ...LEVEL_GROUND, dz: this.railAt(x, y).dz });
      return s;
    }
    const mesh = new Mesh({ geometry: this.trackGeometry(s, x, y, bed), texture: s.texture });
    mesh.position.set(p.x, p.y);
    s.destroy();
    return mesh;
  }
  /** The guideway beside tile (x, y) may end there now, or go on: its tiles are drawn again. */
  private endsChanged(x: number, y: number) {
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const s = this.trackSprites.get((y + dy) * this.map.w + x + dx);
      if (!s || !STANDING_TRACK.test(this.trackFrames.get((y + dy) * this.map.w + x + dx) ?? ''))
        continue;
      this.standBeam(x + dx, y + dy);
      this.dressGuideway(x + dx, y + dy);
    }
  }
  /** Stand each guideway on tile (x, y) whose bed is off the ground, and take off any other. */
  private standBeam(x: number, y: number) {
    const i = idx(this.map, x, y),
      tile = this.railBeds.get(i);
    for (const dir of [0, 1] as const) {
      const bed = bedAlong(tile, dir ? 'x' : 'y');
      if (bed?.raised !== 'maglev' || this.landscape.failed) this.beams.remove(x, y, dir);
      else
        this.beams.set(
          x,
          y,
          tileToWorld(x, y),
          this.beamSite(x, y, tile!, bed),
          this.nightColour(i),
        );
      const shape = bed && this.bores.shapeAt(x, y);
      if (shape) this.beams.window(x, y, dir, shape);
    }
  }
  /** What the beam on bed `bed` of tile (x, y), whose beds are `tile`, is drawn from. */
  private beamSite(x: number, y: number, tile: RailBed, bed: RailBed): BeamSite {
    const along = bed.axis === 'x',
      centre = along ? x : y,
      other = bedAlong(tile, along ? 'y' : 'x'),
      // of two guideways that are up, the higher passes over the other
      over = other && !(other.raised && railLevel(other, along ? y : x) > railLevel(bed, centre)),
      below = bedBelow(tile),
      ground = railLevel(below, below.axis === 'x' ? x : y) * this.levelPx;
    return {
      dir: along ? 1 : 0,
      heights: BEAM_STEPS.map((t) => railLevel(bed, centre + t) * this.levelPx),
      ground,
      over: !!over && (other.raised ? 'raised' : true),
      foot: this.hasRoad(x, y) || other?.raised ? undefined : ground,
      ends: this.beamEnds(x, y, along),
      wet: this.map.terrain[idx(this.map, x, y)] === Terrain.Water,
    };
  }
  private readonly overpassGhosts: (Sprite | Mesh)[] = [];
  private overpassGhostKey = '';
  /**
   * The ghost of what the pieces in hand would raise or hold up: under `sprites`, the ghosts of
   * `tiles`, a guideway piece that would stand off the ground shows what lies on the ground there,
   * and its beam stands over it, the ramps on standing guideway too (`beds`); a piece of tube has
   * its pylon only where the laid line has one. `key` says when the beams are to be made anew.
   */
  setOverpassGhost(
    key: string,
    tiles: readonly { x: number; y: number; frame: string }[],
    sprites: readonly Sprite[],
    beds: () => ReadonlyMap<number, RailBed>,
  ) {
    if (key !== this.overpassGhostKey) {
      for (const s of this.overpassGhosts) s.destroy();
      this.overpassGhosts.length = 0;
      this.overpassGhostKey = key;
      this.ghostBeds = key ? beds() : new Map();
      for (const [k, bed] of [...this.ghostBeds].sort(
        ([a], [b]) =>
          (a % this.map.w) +
          Math.floor(a / this.map.w) -
          (b % this.map.w) -
          Math.floor(b / this.map.w),
      )) {
        const x = k % this.map.w,
          y = Math.floor(k / this.map.w),
          p = tileToWorld(x, y),
          frame = tiles.find((t) => t.x === x && t.y === y)?.frame ?? this.trackFrames.get(k) ?? '';
        // the lower of two that are up first, a tube last
        const isTube = (b: RailBed) =>
            // a tube is never on the ground, whatever else on its tile is up
            b.raised === 'hyperloop' ||
            tubeDir(frame) === (b.axis === 'x' ? 1 : 0) ||
            TUBE_OVER_TUBE.test(frame),
          both = [...(bed.cross ? [bed.cross] : []), bed];
        if (bed.cross && isTube(bed.cross) && !isTube(bed)) both.reverse();
        for (const one of both) {
          const dir = one.axis === 'x' ? 1 : 0,
            tube = isTube(one),
            now = bedAlong(this.railBeds.get(k), one.axis),
            centre = dir ? x : y;
          if (!one.raised && !tube) continue;
          // what stands there already as it will is to be seen
          if (one.raised && now?.raised === one.raised)
            if (Math.abs(railLevel(now, centre) - railLevel(one, centre)) < 0.01) continue;
          const site = tube ? this.tubeSite(x, y, frame, dir, bed) : null,
            made = site
              ? tubeSprites(site, onPylon(x, y, site), p)
              : [beamSprite(this.beamSite(x, y, bed, one), p)];
          for (const s of made) {
            if (!s) continue;
            s.alpha = 0.75;
            this.overlay.addChild(s);
            this.overpassGhosts.push(s);
          }
        }
      }
    }
    tiles.forEach(({ x, y, frame }, i) => {
      const sprite = sprites[i],
        dir = tubeDir(frame);
      if (!sprite) return;
      const bed = this.ghostBeds.get(idx(this.map, x, y));
      if (bed) this.setSpriteFrame(sprite, onGround(frame, bed));
      else if (
        dir !== undefined &&
        !onPylon(x, y, {
          dir,
          below: tubeCrosses(frame) || this.hasRoad(x, y) ? 'line' : undefined,
        })
      )
        this.setSpriteFrame(sprite, tubeUnheld(frame));
    });
    // the beams are of the colour of the pieces in hand: blue, or red where they cannot be laid
    const tint = sprites.find((s, i) => i < tiles.length && s.visible)?.tint ?? 0xffffff;
    for (const s of this.overpassGhosts) s.tint = tint;
  }
  private ghostBeds: ReadonlyMap<number, RailBed> = new Map();
  private placeShedRail(s: Sprite, x: number, y: number) {
    const p = tileToWorld(x, y);
    standOnGround(s, p.x, p.y, { ...LEVEL_GROUND, dz: this.groundAt(x, y).dz });
  }
  /**
   * The track on tile (x, y) changed: where a road lies on it, its level crossing's deck follows,
   * and the road there and beside it is painted again where its shape changed (a level crossing's
   * road runs straight through the middle, and so its neighbours meet it there).
   */
  private trackUnderRoad(x: number, y: number) {
    this.refreshDeck(x, y);
    if (!this.hasRoad(x, y)) return;
    const { w, h } = this.map,
      around = [y * w + x];
    for (const d of DIRS) {
      const nx = x + DIR_DX[d],
        ny = y + DIR_DY[d];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h) around.push(ny * w + nx);
    }
    this.updateRoads(around);
  }
  /** The road tiles a dressing path ends at, and the sides it comes from. */
  private pathJoins: ReadonlyMap<number, number> = new Map();
  /** The tiles where a dressing path crosses a rail, and the axis it runs along there. */
  private pathCross = new Map<number, 'x' | 'y'>();
  /**
   * The dressing's paths that cross a rail (`Dressing`): each gets the level-crossing deck a road
   * would, so the crossing reads on the rail. A tile whose crossing came or went is drawn again.
   */
  private setPathCrossings(tiles: ReadonlyMap<number, 'x' | 'y'>) {
    const was = this.pathCross,
      w = this.map.w;
    this.pathCross = new Map(tiles);
    for (const k of new Set([...was.keys(), ...tiles.keys()]))
      if (was.get(k) !== tiles.get(k)) this.refreshDeck(k % w, Math.floor(k / w));
  }
  /**
   * The level-crossing deck on tile (x, y) (#309): its frame over a plain straight of a line with
   * level crossings where a road lies on it, at the place and with the transform of the track piece
   * under it, tinted as the piece is. None where the road or the track is gone, nor where the
   * atlas lacks the frame.
   */
  private refreshDeck(x: number, y: number) {
    const i = idx(this.map, x, y),
      track = this.trackFrames.get(i),
      // a road lies on it, or a dressing path crosses it square to the track
      crossed =
        this.roads.has(i) || (track !== undefined && this.pathCross.get(i) === crossingAxis(track)),
      frame =
        crossed && track !== undefined && this.trackSprites.has(i)
          ? levelCrossingFrame(track)
          : null;
    let s = this.decks.get(i);
    if (!frame || !this.atlas.has(frame)) {
      s?.destroy();
      this.decks.delete(i);
      this.deckMeshes.get(i)?.destroy();
      this.deckMeshes.delete(i);
      return;
    }
    const f = this.atlas.get(this.wornOr(frame, x, y));
    if (!s) {
      s = new Sprite(f.texture);
      s.cullable = true;
      this.decks.set(i, s);
    } else s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
    this.layCrossing(s, x, y);
  }
  /** Put the crossing deck `s` of tile (x, y) over the track there, high up or on the ground. */
  private layCrossing(s: Sprite, x: number, y: number) {
    const i = idx(this.map, x, y),
      high = this.standing.has(i),
      layer = high ? this.objects : this.crossings;
    if (s.parent !== layer) {
      layer.addChild(s);
      this.deckMeshes.get(i)?.destroy();
      this.deckMeshes.delete(i);
    }
    s.zIndex = high ? lineDepth(x, y) + ON_LINE.crossing : 0;
    this.paintTrack(s, this.trackColour(i));
    this.seat(s, x, y, this.deckMeshes, layer);
  }
  /** The lines below the ground (`boreView.ts`). */
  readonly bores: BoreView;
  /** What the stretches below are now; `setRailBeds` after it lays their ramps. */
  setBores(bores: readonly Bore[]) {
    this.bores.sync(bores);
    this.fadeAbove(true);
    this.setSpans(bores);
  }
  /** The bridges of the lines (`spanView.ts`), and their shadows on the ground. */
  readonly spans: SpanView;
  private readonly spanShade = new Container({ label: 'span shade' });
  /** The columns under the bridges of each tier. */
  private spanTiles: [ReadonlySet<number>, ReadonlySet<number>] = [new Set(), new Set()];
  /** The ramps of every stretch, whose track lies in the stretch's own picture. */
  private spanRamps: ReadonlySet<number> = new Set();
  private spansOf: readonly Bore[] = [];
  /** Something was built or taken down under a bridge: its pieces are asked again. */
  private spansStale = false;
  /**
   * The tiles a stretch reads the roads of: those within ROAD_REACH of its columns. The pieces of a
   * bridge look a tile or two round their own, the light of a line through water a tile past that.
   */
  private nearStretch = new Set<number>();
  /** Does a house, a works or a thing the player put stand on the tile? */
  builtOn: (x: number, y: number) => boolean = () => false;
  /** The network, for what runs along under a bridge. */
  network: TrackGraph | null = null;
  /** Something was built or taken down: it may stand under a bridge. */
  builtChanged() {
    this.spansStale = true;
  }
  private setSpans(bores: readonly Bore[]) {
    this.spansOf = bores;
    this.spansStale = false;
    const tiers: [Set<number>, Set<number>] = [new Set(), new Set()],
      ramps = new Set<number>(),
      was = new Set([...this.spanTiles[0], ...this.spanTiles[1]]),
      had = this.spanRamps;
    for (const b of bores)
      boreColumns(b).forEach((tiles, i) => {
        const ramp = onRampOf(i, b.path.length, rampOf(b));
        for (const t of tiles)
          if (ramp) ramps.add(idx(this.map, t.x, t.y));
          else if (b.way === 'over') tiers[(b.tier ?? 1) - 1].add(idx(this.map, t.x, t.y));
      });
    this.spanTiles = tiers;
    this.spanRamps = ramps;
    this.spans.sync(bores);
    const { w } = this.map,
      now = new Set([...tiers[0], ...tiers[1]]);
    this.nearStretch = new Set();
    for (const b of bores)
      for (const t of boreColumns(b).flat())
        for (let y = t.y - ROAD_REACH; y <= t.y + ROAD_REACH; y++)
          for (let x = t.x - ROAD_REACH; x <= t.x + ROAD_REACH; x++)
            if (inBounds(this.map, x, y)) this.nearStretch.add(y * w + x);
    // nothing that grows stands through a bridge
    for (const k of now)
      if (!was.has(k)) {
        this.removeProps(k % w, Math.floor(k / w));
        this.buildScatterAt(k % w, Math.floor(k / w));
      }
    for (const k of was) if (!now.has(k)) this.rebuildProps(k % w, Math.floor(k / w));
    for (const k of new Set([...ramps, ...had])) {
      if (ramps.has(k) === had.has(k)) continue;
      const s = this.trackSprites.get(k);
      if (s) this.placeTrackSprite(s, k % w, Math.floor(k / w));
      this.lineVersion++;
    }
    if (was.size !== now.size) this.lineVersion++;
  }
  private overgrown(i: number) {
    return this.behindDecks.has(i) || this.spanTiles.some((t) => t.has(i));
  }
  /** The track `frame` of a stretch on `level` as it lies in the atlas, worn as its piece is. */
  private stretchTrack(frame: string, x: number, y: number, level: number): TrackTile | null {
    const state = this.trackWearAt(idx(this.map, x, y + offsetOf(level)));
    if (state !== 'healthy') {
      const worn = this.wornName(frame, state, x, y);
      if (this.atlas.has(worn)) return trackTile(worn, x, y, this.atlas.get(worn));
      this.askWorn(frameLine(frame), state);
    }
    return this.atlas.has(frame) ? trackTile(frame, x, y, this.atlas.get(frame)) : null;
  }
  /** The middle lines of what runs along tile (x, y) under a bridge of `tier`. */
  private linesUnder(x: number, y: number, tier: number): readonly (readonly Vec2[])[] {
    const track = this.network;
    if (!inBounds(this.map, x, y)) return [];
    const out: (readonly Vec2[])[] = track ? [...tileLines(track, x, y)] : [];
    if (track && tier > 1)
      for (const line of tileLines(track, x, y + ABOVE))
        out.push(line.map((p) => ({ x: p.x, y: p.y - ABOVE })));
    if (this.hasRoad(x, y))
      for (const d of DIRS)
        if (this.hasRoad(x + DIR_DX[d], y + DIR_DY[d]))
          out.push(
            [0, 0.17, 0.34, 0.5].map((k) => ({ x: x + DIR_DX[d] * k, y: y + DIR_DY[d] * k })),
          );
    return out;
  }
  /** How a stretch holds the line of `level` at (x, y), for its wire (`OverheadSource.stretch`). */
  stretchHold(x: number, y: number, level: number): StretchHold | undefined {
    const deck = this.spans.deckAt(x, y, level);
    if (deck !== undefined) return { deck, ...this.spans.depthsAt(x, y, level) };
    if (level) return undefined;
    const bed = this.bores.bedAt(x, y, 0);
    return bed === undefined
      ? undefined
      : {
          sunk: Math.max(
            0,
            (levelAt(this.map, Math.round(x), Math.round(y)) * this.levelPx - bed) / UP_TILE_PX,
          ),
        };
  }
  /** The lowest bridge over the line of `level` on tile (x, y) (`OverheadSource.under`). */
  bridgeOver(x: number, y: number, level: number) {
    const low = this.spans
      .over(x, y)
      .filter((b) => b.tier > level)
      .sort((a, b) => a.tier - b.tier)[0];
    if (!low || level < 0) return undefined;
    const rail = -this.railOn(x, y, level);
    return {
      room: (low.bed - rail) / UP_TILE_PX + deckUnder(low.cls),
      body: this.spans.depthsAt(x, y, low.tier)?.body ?? Infinity,
    };
  }
  /**
   * The rail of `level` at (x, y): 0 the ground and the ramps, -1 below it, 1 and 2 the bridges
   * (`levelOf`). Heights as `railAt` has them.
   */
  railOn(x: number, y: number, level: number, axis?: 'x' | 'y'): number {
    const bed = this.spans.bedAt(x, y, level) ?? this.bores.bedAt(x, y, level);
    return bed === undefined ? this.railAt(x, y, axis).dz : -bed;
  }
  /** The rail at (x, y) as it runs on from the train part at `of`, over the mouth of a stretch too. */
  railFrom(of: { x: number; y: number; level: number }, x: number, y: number, axis?: 'x' | 'y') {
    let dz: number | undefined;
    for (const view of [this.spans, this.bores]) {
      view.enter(of.x, of.y, of.level);
      dz ??= view.ground(x, y)?.dz;
      view.leave();
    }
    return dz ?? this.railAt(x, y, axis).dz;
  }
  /**
   * The depth at (x, y) of the bridge the train part at `of` is on, or of the raised guideway along
   * `axis`: of its body, and of its front, which goes over the train. Null where it is on neither.
   */
  depthOver(x: number, y: number, of: { level: number }, axis?: 'x' | 'y') {
    const bridge = of.level > 0 ? this.spans.depthsAt(x, y, of.level) : undefined;
    if (bridge) return bridge;
    if (!axis) return null;
    const z = this.beams.ride(x, y, axis === 'x' ? 0 : Math.PI / 2, 0, -Infinity);
    return z === -Infinity ? null : { body: z, front: z };
  }
  /** Which stretches show through what stands over them. */
  revealBores(of: (bore: Bore) => boolean) {
    this.bores.reveal(of);
    this.fadeAbove();
  }
  /** `beds` with the ramps that go below sunk into the ground: the rules know no height there. */
  private withRamps(beds: ReadonlyMap<number, RailBed>): ReadonlyMap<number, RailBed> {
    if (!this.bores.paths.length) return beds;
    const out = new Map(beds);
    for (const { path } of this.bores.paths) {
      const { cls } = path;
      // a railway's track lies in the trough's own picture
      if (cls !== 'maglev' && cls !== 'hyperloop') continue;
      for (const k of path.ramps.keys()) {
        const [x, y] = k.split(',').map(Number),
          bed = out.get(idx(this.map, x, y)),
          ramp = this.bores.rampAt(x, y);
        if (!bed || !ramp) continue;
        out.set(idx(this.map, x, y), {
          ...bed,
          flat: false,
          raised: cls,
          sink: {
            at: ramp.at,
            out: ramp.out,
            levels: dropOf(cls) / LEVEL_TILES,
            ramp: ramp.ramp,
          },
        });
      }
    }
    return out;
  }
  /** What stands over a revealed line is faint: each such picture and its own alpha. */
  private readonly faint = new Map<Sprite, number>();
  private fadedFor = '';
  private fadeAbove(again = false) {
    const shown = this.bores.shown;
    if (shown === this.fadedFor && !again) return;
    this.fadedFor = shown;
    for (const [s, alpha] of this.faint) if (!s.destroyed) s.alpha = alpha;
    this.faint.clear();
    const above = this.bores.look.above;
    if (!shown || above === 1) return;
    // the tiles whose pictures reach up over the line: its own, and those before it
    const over = { tree: new Set<number>(), house: new Set<number>() };
    for (const { path, revealed } of this.bores.paths) {
      if (!revealed) continue;
      for (const k of path.columns.keys()) {
        if (path.ramps.has(k)) continue;
        const [x, y] = k.split(',').map(Number);
        for (const kind of ['tree', 'house'] as const)
          for (let d = 0; d <= FAINT_TILES[kind]; d++)
            for (const [dx, dy] of [
              [d, d],
              [d + 1, d],
              [d, d + 1],
            ])
              over[kind].add((y + dy) * this.map.w + x + dx);
      }
    }
    const fade = (s: Sprite) => {
      this.faint.set(s, s.alpha);
      s.alpha *= above;
    };
    for (const k of over.tree) for (const s of this.propSprites.get(k) ?? []) fade(s);
    for (const [id, s] of this.structures) {
      const at = /:(\d+),(\d+)$/.exec(id),
        // what takes more than a tile stands where its picture does
        px = Math.round((s.x / HALF_W + s.y / HALF_H) / 2),
        py = Math.round((s.y / HALF_H - s.x / HALF_W) / 2);
      if (
        (at && over.house.has(Number(at[2]) * this.map.w + Number(at[1]))) ||
        over.house.has(py * this.map.w + px)
      )
        fade(s);
    }
  }
  /**
   * New rail profile after a track or bridge change. Tiles whose bed changed repaint their ground
   * and re-seat their track piece, so a line conforms as its neighbours are laid.
   */
  setRailBeds(rules: ReadonlyMap<number, RailBed>) {
    const beds = this.withRamps(rules);
    const changed: number[] = [];
    for (const [k, bed] of beds)
      if (JSON.stringify(this.railBeds.get(k)) !== JSON.stringify(bed)) changed.push(k);
    for (const k of this.railBeds.keys()) if (!beds.has(k)) changed.push(k);
    for (const k of changed) {
      const bed = beds.get(k),
        was = this.railBeds.get(k)?.raised,
        x = k % this.map.w,
        y = Math.floor(k / this.map.w);
      if (bed) this.railBeds.set(k, bed);
      else this.railBeds.delete(k);
      this.landscape.invalidate(x, y);
      this.portals.touch(x, y);
      this.moveCoast(x, y);
      // the relief carves a cut under its rail; an ordinary bed leaves the sheet as it is
      if (this.underground.isCut(x, y)) this.sheetMoves++;
      if (bed && this.onHighRamp(x, y)) this.highRamps.add(k);
      else this.highRamps.delete(k);
      const s = this.trackSprites.get(k);
      // a guideway that rose or came down leaves another picture on the ground
      if (s && was !== bed?.raised) this.showWear(x, y);
      else if (s) this.placeTrackSprite(s, x, y);
    }
    // a guideway that rose or came down may do so under a bridge
    if (changed.length) this.builtChanged();
    if (changed.length) this.restand();
    return changed.length;
  }
  /** World pixels one level rises. */
  get levelPx() {
    return this.landscape.failed ? DEFAULT_RELIEF.step : this.landscape.step;
  }
  /**
   * The rail under (x, y): on a straight line, its profile height and grade along the axis (a
   * bridge deck included); elsewhere the ground. Trains and track pieces stand on this. Where the
   * line stands off the ground it is what lies under it; with `axis` it is the line along that,
   * wherever it stands.
   */
  railAt(x: number, y: number, axis?: 'x' | 'y'): Ground {
    const tile = this.railBeds.get(idx(this.map, Math.round(x), Math.round(y)));
    if (!tile || this.landscape.failed) return this.groundAt(x, y);
    const bed =
      (axis && bedAlong(tile, axis)) ?? (tile.raised ? bedBelow(tile) : bedFor(tile, x, y));
    const t = bed.axis === 'x' ? x : y,
      d = 0.05,
      step = this.levelPx,
      grade = ((railLevel(bed, t + d) - railLevel(bed, t - d)) / (2 * d)) * -step;
    return {
      dz: -railLevel(bed, t) * step,
      sgx: bed.axis === 'x' ? grade : 0,
      sgy: bed.axis === 'y' ? grade : 0,
    };
  }
  /** Whether tile position (x, y) is on a floor dug under the ground, seen or not. */
  underHill(x: number, y: number) {
    return this.underground.floorAt(Math.round(x), Math.round(y)) !== undefined;
  }
  /** Height of a bridge deck above the ground under it, in world pixels (0 off bridges). */
  deckLift(x: number, y: number) {
    const bed = this.railBeds.get(idx(this.map, x, y));
    return bed?.bridge ? -this.railAt(x, y).dz + this.elevationOf(x, y) : 0;
  }
  /** Whether the line on tile (x, y) climbs to a raised bridge, high over the ground beside it. */
  onHighRamp(x: number, y: number) {
    const bed = this.railBeds.get(idx(this.map, x, y));
    if (!bed || bed.bridge) return false;
    const top = -this.railAt(x, y).dz,
      [dx, dy] = bed.axis === 'x' ? [0, 0.49] : [0.49, 0];
    return [-1, 1].some((side) => top + this.elevationOf(x + side * dx, y + side * dy) > 6);
  }
  /**
   * Track rests on the rail profile; a bending or climbing piece is a mesh following it. A level
   * crossing's deck over it goes with it.
   */
  private placeTrackSprite(s: Sprite, x: number, y: number) {
    if (this.spans.ramp(x, y)) {
      // the bridge has its own picture of it
      s.renderable = false;
      const i = idx(this.map, x, y);
      this.trackMeshes.get(i)?.destroy();
      this.trackMeshes.delete(i);
      this.tubes.remove(x, y);
      this.beams.remove(x, y);
      this.guideway.remove(i);
      return;
    }
    this.seat(s, x, y, this.trackMeshes, s.parent ?? this.track);
    this.standTube(x, y);
    this.standBeam(x, y);
    this.dressGuideway(x, y);
    const ramp = this.bores.rampAt(x, y);
    // the trough's own picture shows the ground of an open ramp
    const mesh = this.trackMeshes.get(idx(this.map, x, y));
    if (ramp?.open) for (const p of [s, mesh]) if (p) p.renderable = false;
    const deck = this.decks.get(idx(this.map, x, y));
    if (deck) this.layCrossing(deck, x, y);
  }
  /**
   * Seat picture `s` of tile (x, y) on the rail profile: standing at the rail's height where the
   * line runs level, else hidden behind a mesh of its texture (`meshes`, in `layer` just under it)
   * whose vertices follow the profile.
   */
  private seat(s: Sprite, x: number, y: number, meshes: Map<number, Mesh>, layer: Container) {
    const i = idx(this.map, x, y),
      p = tileToWorld(x, y),
      tile = this.railBeds.get(i),
      bed = tile && bedBelow(tile);
    let mesh = meshes.get(i);
    if (!bed || bed.flat || this.landscape.failed) {
      mesh?.destroy();
      meshes.delete(i);
      s.renderable = !this.railUnder(i);
      standOnGround(s, p.x, p.y, { ...LEVEL_GROUND, dz: this.railAt(x, y).dz });
      return;
    }
    const geometry = this.trackGeometry(s, x, y, bed);
    if (!mesh) {
      mesh = new Mesh({ geometry, texture: s.texture });
      mesh.cullable = true;
      layer.addChildAt(mesh, layer.getChildIndex(s));
      meshes.set(i, mesh);
    } else {
      mesh.geometry.destroy();
      mesh.geometry = geometry;
      mesh.texture = s.texture;
    }
    mesh.zIndex = s.zIndex;
    // from the line's own colour: the sprite may be culled and owed one the mesh has to take
    this.paintTrack(mesh, this.trackColour(i));
    mesh.position.set(p.x, p.y);
    mesh.renderable = !this.railUnder(i);
    s.renderable = false;
  }
  /** Does the rail on tile `i` lie inside a mountain with no glass to show it? */
  private railUnder(i: number) {
    const { w } = this.map;
    return !this.glassOn && this.underground.floorAt(i % w, Math.floor(i / w)) !== undefined;
  }
  /** Show the rails as the glass and the dug tiles say. */
  private showRails() {
    for (const [i, s] of this.trackSprites) {
      const mesh = this.trackMeshes.get(i),
        shown = !this.railUnder(i);
      if (mesh) mesh.renderable = shown;
      else s.renderable = shown;
    }
  }
  /**
   * The piece's texture on a grid whose vertices are lifted to the rail profile under them. Every
   * vertex reads the one line profile, so neighbouring pieces (and their overlaps) coincide.
   */
  private trackGeometry(s: Sprite, x: number, y: number, bed: RailBed) {
    const NX = 16,
      NY = 4,
      w = s.texture.width,
      h = s.texture.height,
      step = this.levelPx,
      centre = bed.axis === 'x' ? x : y,
      positions = new Float32Array((NX + 1) * (NY + 1) * 2),
      uvs = new Float32Array(positions.length),
      indices = new Uint32Array(NX * NY * 6);
    for (let j = 0; j <= NY; j++)
      for (let i = 0; i <= NX; i++) {
        const k = (j * (NX + 1) + i) * 2,
          u = i / NX,
          v = j / NY,
          px = (u - s.anchor.x) * w,
          py = (v - s.anchor.y) * h,
          // Ground offset under this pixel: tx = px/64 + py/32, ty = py/32 - px/64.
          t = centre + (bed.axis === 'x' ? px / 64 + py / 32 : py / 32 - px / 64);
        positions[k] = px;
        positions[k + 1] = py - railLevel(bed, t) * step;
        uvs[k] = u;
        uvs[k + 1] = v;
      }
    for (let j = 0, n = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i,
          b = a + 1,
          c = a + NX + 1,
          d = c + 1;
        indices.set([a, b, c, b, d, c], n);
        n += 6;
      }
    return new MeshGeometry({ positions, uvs, indices });
  }
  /** The surface under (x, y) for sprites standing on it; level ground without the painter. */
  groundAt(x: number, y: number): Ground {
    if (this.landscape.failed) return { ...LEVEL_GROUND, dz: this.elevationOf(x, y) };
    const g = this.landscape.slope(x, y);
    return { dz: -g.z, sgx: -g.gx, sgy: -g.gy };
  }
  /**
   * Rails climb only straight, at most one level per tile; everything else needs level ground.
   * The relief that decides is built on the main thread, so the answer is the same whether the
   * paint workers run or have failed.
   */
  groundAllows(x: number, y: number, need: 'straight' | 'level') {
    return this.landscape.groundAllows(x, y, need);
  }

  /**
   * The buildings that share a depth key, by key, with the tiles each stands on: they are drawn in
   * the order of those tiles, not of the order they were placed in (depthTies.ts).
   */
  private readonly tieGroups = new Map<number, Map<string, Footprint>>();
  private readonly tieKeys = new Map<string, number>();
  /**
   * Building `id` is sorted at `key` and stands on `foot` (none: it takes no part). The others of
   * its key are put in order again; the depth `id` itself is drawn at is returned.
   */
  private sortAmongEquals(id: string, key: number, foot: Footprint | undefined): number {
    const was = this.tieKeys.get(id);
    if (was !== undefined && (was !== key || !foot)) {
      this.tieKeys.delete(id);
      const old = this.tieGroups.get(was);
      old?.delete(id);
      if (old?.size) this.orderTies(was, id);
      else this.tieGroups.delete(was);
    }
    if (!foot) return key;
    let group = this.tieGroups.get(key);
    if (!group) this.tieGroups.set(key, (group = new Map()));
    group.set(id, foot);
    this.tieKeys.set(id, key);
    return key + this.orderTies(key, id);
  }
  /** Raise each building of a depth key to its place among them; `self`'s step is returned, not applied. */
  private orderTies(key: number, self: string | null): number {
    const group = this.tieGroups.get(key);
    if (!group) return 0;
    const ids = [...group.keys()];
    const offsets = tieOffsets([...group.values()]);
    let own = 0;
    ids.forEach((id, i) => {
      if (id === self) own = offsets[i];
      else this.raiseTo(id, key + offsets[i]);
    });
    return own;
  }
  /** Move a building's picture to depth `to`, and what is drawn with it by the same step. */
  private raiseTo(id: string, to: number) {
    const s = this.structures.get(id);
    if (!s) return;
    const by = to - s.zIndex;
    if (by === 0) return;
    s.zIndex = to;
    const fit = this.groundFits.get(id);
    for (const part of [
      this.windowLights.get(id),
      fit?.foot,
      fit?.weeds,
      this.footings.get(id)?.plinth,
    ])
      if (part) part.zIndex += by;
  }

  /** The harbours: their jetties and boats on the water behind them (boatView.ts). */
  setHarbours(harbours: readonly Harbour[]) {
    this.banks.floaters.setHarbours(harbours);
    this.iceLife.setHarbours(harbours);
  }

  /** Place or update a tall structure sprite keyed by id in the depth-sorted object layer. */
  private readonly structureOvers = new Map<string, Sprite>();
  setStructure(
    id: string,
    x: number,
    y: number,
    frame: string,
    layer = 20,
    dy = 0,
    dx = 0,
    foot?: Footprint,
  ) {
    const f = this.atlas.get(frame);
    const marker = layer >= MARKER_LAYER;
    this.structureAnchors.set(id, { x, y, dx, dy, marker });
    let s = this.structures.get(id);
    // (a pylon seen from far off shows another picture of itself, and a semaphore one for every
    // step of its arms: the same thing stands there, and nothing round it gives way anew)
    const stood = `${x},${y},${frame
        .replace('pylon_far_', 'pylon_')
        .replace(/semaphore_m\d+_d\d+$/, 'semaphore')}`,
      // stood again as it was, as every post is when one is added: nothing round it gives way anew
      again = !!s && stoodAs.get(s) === stood;
    if (!again && !marker) this.builtChanged();
    if (!s) {
      s = new Sprite();
      s.cullable = true;
      this.objects.addChild(s);
      this.structures.set(id, s);
    }
    stoodAs.set(s, stood);
    // texture, anchor and size: a reused sprite never keeps the size of the frame it showed
    const building = this.setSpriteFrame(s, frame);
    this.seatOnRail(s, id, x, y, dx, dy);
    s.zIndex = this.sortAmongEquals(id, depthKey(x, y, terminalLayer(frame) ?? layer), foot);
    // the wooden poles are no steel: they take the night as the houses do
    if (isPost(frame) && !frame.startsWith('structures/power_line')) {
      s.label = 'post';
      setOwnTint(s, steelNight(this.trackNight), steelShare(this.trackNight));
    }
    // only a building has window lights and a ground fit; drop those of a building shown before
    // nor has one that stands in a room inside a mountain: no ground to fit, no sky over it
    const underRock = this.floorUnder(id, x, y) !== undefined;
    if (!building || underRock) {
      this.dropBuildingDressing(id);
      // a depot at its own size is a copy too, for the winter's snow on its roof (seasonCoat.ts),
      // and so is a pylon or a pole
      if (
        !marker &&
        !underRock &&
        (/^structures\/(depot|tube_terminal)/.test(frame) || isPost(frame))
      )
        s.texture = this.surfaces.picture(frame, f);
      // the Tube Terminal's hall is glass: lit like a building's windows
      if (!marker && !underRock && windowPanes(frame)) this.lightWindows(id, s, frame, f);
    } else {
      // a copy of its atlas frame, texel for texel, sampled without mipmaps (surfaceAssets.ts)
      s.texture = this.surfaces.picture(frame, f);
      this.buildingLife.place(
        id,
        s,
        frame,
        building.scale,
        foot ?? { x0: x, y0: y, x1: x + 1, y1: y + 1 },
      );
      const art = this.fitToGround(id, s, frame, f, building.scale, x, y, dx, dy);
      this.setFooting(id, s, frame, building.scale, x, y, dx, dy, art.base ?? null);
      this.lightWindows(id, s, frame, f, building.family);
      this.poolOf(id, s);
    }
    if (!marker) {
      this.ambient.place(id, s, frame);
      const fit = this.groundFits.get(id);
      for (const picture of [s, this.windowLights.get(id), fit?.foot, fit?.weeds])
        if (picture) this.slices.set(picture, foot);
    }
    // Stations reach up to two tiles from their anchor; nature there clears away. Nothing gives way
    // to a marker, which stands on nothing, and the game sets its markers again every half second:
    // building the scatter round them each time drew it again at that rate.
    if (!marker && !again) {
      this.refreshScatter(x, y, 2);
      // and a field beside one ends short of it, or runs up to it
      this.fieldRuns = null;
      this.wheat.near(x - 2, y - 2, x + 2, y + 2);
    }
    return s;
  }
  /** Lay the light of its windows over structure `id`, whose picture `s` shows `frame`. */
  private lightWindows(id: string, s: Sprite, frame: string, f: FrameInfo, family?: string) {
    let light = this.windowLights.get(id);
    if (!light) {
      light = windowSprite();
      this.objects.addChild(light);
      this.windowLights.set(id, light);
    }
    light.texture = this.surfaces.window(frame, f, !illustrated(f), family);
    light.blendMode = illustrated(f) && windowPanes(frame) ? 'normal' : 'add';
    light.anchor.set(f.anchorX, f.anchorY);
    light.position.copyFrom(s.position);
    light.scale.copyFrom(s.scale);
    light.zIndex = s.zIndex + 0.01;
  }
  /** Draw structure `id` `k` times as high as its picture: a pole over a crossing. */
  stretchStructure(id: string, k: number) {
    const s = this.structures.get(id);
    if (s) s.scale.y = Math.abs(s.scale.x) * k;
  }
  /**
   * Fit building `id`, picture `s` showing `frame` at `scale` on tile (x, y), to the ground: the
   * soft shadow it casts, the shade over its foot and the weeds and pebbles over its base. They
   * are layers of their own; the picture stays its atlas frame's texels. A picture with its
   * ground shadow baked in (a generated works or station) casts none, so it is not doubled.
   */
  private fitToGround(
    id: string,
    s: Sprite,
    frame: string,
    f: FrameInfo,
    scale: number,
    x: number,
    y: number,
    dx: number,
    dy: number,
  ) {
    const art = this.surfaces.groundFit(frame, f, scale);
    let fit = this.groundFits.get(id);
    if (!fit) {
      fit = {
        overWater: false,
        shadow: new Sprite({ cullable: true }),
        foot: new Sprite({ cullable: true }),
        weeds: new Sprite({ cullable: true }),
        weedsTexture: null,
        anchor: { x, y },
        feet: [],
        x: 0,
        y: 0,
        drawn: null,
      };
      this.contactGround.addChild(fit.shadow);
      this.objects.addChild(fit.foot, fit.weeds);
      this.groundFits.set(id, fit);
    }
    for (const [sprite, layer] of [
      [fit.shadow, art.shadow],
      [fit.foot, art.foot],
    ] as const) {
      sprite.visible = !!layer;
      if (!layer) continue;
      sprite.texture = layer.texture;
      sprite.anchor.set(layer.anchorX, layer.anchorY);
    }
    fit.overWater = /^structures\/harbour_/.test(frame);
    if (fit.overWater && this.water?.drawn) fit.shadow.visible = false;
    fit.feet = art.feet;
    fit.x = Math.round(x);
    fit.y = Math.round(y);
    const off = worldToTile(dx, dy);
    fit.anchor = { x: x + off.x, y: y + off.y };
    // a shadow is fainter on water, which throws the sky back
    const wet = [
      [1, 0],
      [1, 1],
      [0, 1],
    ].filter(([ox, oy]) => terrainAt(this.map, fit.x + ox, fit.y + oy) === Terrain.Water);
    fit.shadow.alpha = 1 - 0.16 * wet.length;
    this.growWeeds(fit);
    setOwnTint(fit.weeds, this.propTint);
    placeGroundFit(fit, s);
    return art;
  }
  /**
   * The yard and plinth of building `id`, picture `s` showing `frame` at `scale`, placed on tile
   * (x, y) and moved (dx, dy) world px from it, as `setStructure` places it: its anchor is the
   * footprint's centre on the ground. A frame without ground data (src/art/buildingGround.json)
   * has neither. `wall` is the colour of its walls' base.
   */
  private setFooting(
    id: string,
    s: Sprite,
    frame: string,
    scale: number,
    x: number,
    y: number,
    dx: number,
    dy: number,
    wall: RGB | null,
  ) {
    const ground = groundDataOf(frame);
    if (!ground) {
      this.dropFooting(id);
      return;
    }
    const off = worldToTile(dx, dy);
    let footing = this.footings.get(id);
    const was = footing?.yard ?? null;
    const site = { frame, ground, scale, x: x + off.x, y: y + off.y, tx: x, ty: y, wall };
    if (footing) Object.assign(footing, site);
    else {
      footing = { ...site, yard: null as unknown as Yard, lift: 0, plinth: null, drawn: '' };
      this.footings.set(id, footing);
    }
    const yard = this.yardOf(footing);
    footing.yard = yard;
    if (!sameYard(was, yard)) this.yardsChanged(was, yard);
    this.fitPlinth(footing, s);
    const fit = this.groundFits.get(id);
    if (fit) placeGroundFit(fit, s);
  }
  /**
   * A building's yard as its footing, the doors and the roads round it stand now; what it read of
   * the world is kept on the footing (`yardStands`).
   */
  private yardOf(f: Footing): Yard {
    const read: YardRead = { ...this.yardSite(f), probes: [] };
    f.read = read;
    return buildingYard(
      f.frame,
      f.ground,
      { x: f.x, y: f.y, scale: f.scale, sandy: read.sandy },
      read.doors,
      (rx, ry) => {
        const open = this.yardRoad(rx, ry);
        read.probes.push({ x: rx, y: ry, open });
        return open;
      },
    );
  }
  /** What a yard reads of the ground and the doors under its footprint. */
  private yardSite(f: Footing) {
    const { w, h } = this.map,
      material = materialAt(this.map, f.tx, f.ty),
      doors: PavingDoor[] = [];
    for (const t of footprintTiles(f.ground, f.x, f.y))
      if (t.x >= 0 && t.y >= 0 && t.x < w && t.y < h)
        doors.push(...(this.doorsByTile.get(t.y * w + t.x) ?? []));
    return { sandy: material === Material.Sand || material === Material.Desert, doors };
  }
  /** A path runs on to a road next door, not on to the rails of a level crossing. */
  private yardRoad(x: number, y: number) {
    const { w, h } = this.map;
    return (
      x >= 0 &&
      y >= 0 &&
      x < w &&
      y < h &&
      this.roadAt(x, y) &&
      !this.trackSprites.has(idx(this.map, x, y))
    );
  }
  /**
   * Is everything `yardOf` read for the footing's yard the same now? The rest it reads is the
   * footing's site, which changes only in `setFooting`, where the yard is worked out anyway.
   */
  private yardStands(f: Footing) {
    const was = f.read;
    if (!was) return false;
    const now = this.yardSite(f);
    return (
      now.sandy === was.sandy &&
      now.doors.length === was.doors.length &&
      now.doors.every((d, i) => {
        const o = was.doors[i];
        return d.tile.x === o.tile.x && d.tile.y === o.tile.y && d.side === o.side;
      }) &&
      was.probes.every((p) => this.yardRoad(p.x, p.y) === p.open)
    );
  }
  /** Work out again the yards of the footings `which` picks; repaint those that changed. */
  private refreshYards(which: (f: Footing) => boolean) {
    for (const f of this.footings.values()) {
      if (!which(f) || this.yardStands(f)) continue;
      const yard = this.yardOf(f);
      if (sameYard(f.yard, yard)) continue;
      const was = f.yard;
      f.yard = yard;
      this.yardsChanged(was, yard);
      // a door path on its W or S side keeps a field there from running up to it
      this.fieldRuns = null;
      this.wheat.near(f.x - 2, f.y - 2, f.x + 2, f.y + 2);
    }
  }
  /** Hand the yards to the painter and repaint where yard `was` gave way to `now`. */
  private yardsChanged(was: Yard | null, now: Yard | null) {
    const { w, h } = this.map;
    this.landscape.setYards([...this.footings.values()].map((f) => f.yard));
    const tiles = new Set<number>();
    for (const yard of [was, now]) if (yard) for (const k of yardTiles(yard, w, h)) tiles.add(k);
    for (const k of tiles) this.landscape.repaint(k % w, Math.floor(k / w));
  }
  /**
   * Stand building `f`'s picture `s` on the ground under its foot, from where its tile's ground
   * puts it: lifted onto the highest ground under its foot, with a plinth from its walls' foot down
   * to the ground wherever that drops away (plinth.ts), drawn just under the picture. Off the
   * painted relief (the per-tile ground) and under machinery measured by its outline, none.
   */
  private fitPlinth(f: Footing, s: Sprite) {
    const plinth =
      this.landscape.failed || f.ground.fit !== 'walls'
        ? null
        : plinthOf(
            f.ground.foot.map(([px, py]) => [px * f.scale, py * f.scale] as const),
            f.x,
            f.y,
            -this.elevationOf(f.tx, f.ty),
            (mx, my) => -this.elevationOf(mx, my),
          );
    f.lift = plinth?.lift ?? 0;
    s.y -= f.lift;
    if (!plinth?.runs.length) {
      f.plinth?.destroy();
      f.plinth = null;
      f.drawn = '';
      return;
    }
    if (!f.plinth) {
      f.plinth = new Graphics({ cullable: true });
      this.objects.addChild(f.plinth);
    }
    const colour = plinthColour(f.wall),
      key = JSON.stringify([colour, plinth.runs]);
    if (key !== f.drawn) {
      f.drawn = key;
      const g = f.plinth.clear();
      for (const shape of plinthShapes(plinth, colour)) {
        g.poly(shape.points, shape.width === undefined);
        if (shape.width === undefined) g.fill({ color: shape.colour, alpha: shape.alpha });
        else g.stroke({ color: shape.colour, alpha: shape.alpha, width: shape.width });
      }
    }
    f.plinth.position.copyFrom(s.position);
    // under the picture and each strip of it (slices.ts): it lies in front of all that is behind
    f.plinth.zIndex = s.zIndex - this.slices.depthUnder(s) - 0.004;
  }
  /** A building's yard and plinth go with it: the ground under its yard is painted again. */
  private dropFooting(id: string) {
    const f = this.footings.get(id);
    if (!f) return;
    this.footings.delete(id);
    f.plinth?.destroy();
    this.yardsChanged(f.yard, null);
  }
  private footSeason: Season = 'summer';
  /** The tufts at the buildings' feet take the season's colours. */
  setFootSeason(season: Season) {
    if (season === this.footSeason) return;
    this.footSeason = season;
    for (const fit of this.groundFits.values()) this.growWeeds(fit);
  }
  /** Draw a building's weeds and pebbles for the ground its tile has now (none on paving). */
  private growWeeds(fit: GroundFitSprites) {
    const { x, y } = fit,
      feet = fit.feet,
      ground = footGround(materialAt(this.map, x, y), this.city.has(idx(this.map, x, y))),
      on = `${x},${y}|${ground}|${this.footSeason}`;
    if (fit.drawn?.feet === feet && fit.drawn.on === on) return;
    fit.drawn = { feet, on };
    // none grows along a wall that stands in the water: a harbour's quay
    const dry = feet.filter((f) => {
      const at = worldToTile(f.x, f.y),
        [ox, oy] = f.right ? [0.15, 0] : [0, 0.15];
      return (
        terrainAt(
          this.map,
          Math.round(fit.anchor.x + at.x + ox),
          Math.round(fit.anchor.y + at.y + oy),
        ) !== Terrain.Water
      );
    });
    const art = this.surfaces.weeds(
      footScatter(dry, x + this.map.originX, y + this.map.originY, ground),
      ground,
      this.footSeason,
    );
    showWeeds(fit, art?.texture ?? null, this.slices);
    fit.weeds.visible = !!art;
    if (art) fit.weeds.anchor.set(art.anchorX, art.anchorY);
  }
  /**
   * Draw the landmarks (spec section 7), as the registry holds them now: the game hands them in on
   * load, when one is placed and whenever a stage changes. Each is one picture in the objects layer
   * at its footprint's centre, sorted with its front tile; a hidden one, or one whose region is not
   * revealed yet, has none. The treatment follows its stage: a `?` over a spotted one, a salvaged
   * one darkened and desaturated, window lights at night on a restored one. The fog already lies
   * over an unowned region's objects, so a spotted landmark there shows under it.
   */
  setLandmarks(items: readonly DrawnLandmark[]) {
    this.landmarkItems = items;
    this.syncLandmarks();
  }
  private syncLandmarks() {
    const live = new Set<number>();
    const cover = new Set<number>();
    const drawn: { l: DrawnLandmark; def: NonNullable<ReturnType<typeof landmarkDef>> }[] = [];
    for (const l of this.landmarkItems) {
      const def = landmarkDef(l.def);
      if (!def || !this.atlas.has(`landmarks/${l.def}`)) continue;
      if (!treatmentOf(l.stage).picture || !this.isBuilt(l.x, l.y)) continue;
      live.add(l.id);
      drawn.push({ l, def });
      for (const i of footprintIndices(l.x, l.y, def.w, def.d, this.map.w)) cover.add(i);
    }
    // the cover first: drawing a picture regrows the scatter around it, which must keep clear
    const before = this.landmarkCover;
    this.landmarkCover = cover;
    for (const { l, def } of drawn) {
      const frame = `landmarks/${l.def}`,
        look = treatmentOf(l.stage),
        f = this.atlas.get(frame),
        at = landmarkPlacement(l.x, l.y, def.w, def.d),
        s = this.setStructure(
          landmarkId(l.id),
          at.front.x,
          at.front.y,
          frame,
          LANDMARK_LAYER,
          at.dy,
          at.dx,
          { x0: l.x, y0: l.y, x1: l.x + def.w, y1: l.y + def.d },
        );
      if (look.worn) s.texture = this.surfaces.landmarkWorn(frame, f);
      let light = this.landmarkLights.get(l.id);
      if (look.lit) {
        if (!light) {
          light = windowSprite();
          this.objects.addChild(light);
          this.landmarkLights.set(l.id, light);
        }
        light.texture = this.surfaces.landmarkWindow(frame, f);
        light.anchor.set(f.anchorX, f.anchorY);
      } else if (light) {
        light.destroy();
        this.landmarkLights.delete(l.id);
      }
      let mark = this.landmarkMarks.get(l.id);
      if (look.marker && !mark) {
        mark = questionMark();
        this.objects.addChild(mark);
        this.landmarkMarks.set(l.id, mark);
      } else if (!look.marker && mark) {
        mark.destroy({ children: true });
        this.landmarkMarks.delete(l.id);
      }
      if (light && look.lit)
        this.slices.set(light, { x0: l.x, y0: l.y, x1: l.x + def.w, y1: l.y + def.d });
      this.placeLandmarkDressing(l);
    }
    for (const [id, light] of this.landmarkLights)
      if (!live.has(id)) {
        light.destroy();
        this.landmarkLights.delete(id);
      }
    for (const [id, mark] of this.landmarkMarks)
      if (!live.has(id)) {
        mark.destroy({ children: true });
        this.landmarkMarks.delete(id);
      }
    for (const key of [...this.structures.keys()])
      if (key.startsWith(LANDMARK_PREFIX) && !live.has(Number(key.slice(LANDMARK_PREFIX.length))))
        this.removeStructure(key);
    // vegetation under a footprint is hidden, not removed: the chunk store keeps it
    const changed = new Set([...before, ...cover]);
    for (const i of changed) {
      this.showProps(i);
      if (cover.has(i)) {
        for (const { s } of this.scatterSprites.get(i) ?? []) s.destroy();
        this.scatterSprites.delete(i);
      } else this.buildScatterAt(i % this.map.w, Math.floor(i / this.map.w));
    }
  }
  /** Put a landmark's window light and marker where its picture stands. */
  private placeLandmarkDressing(l: DrawnLandmark) {
    const s = this.structures.get(landmarkId(l.id));
    if (!s) return;
    const light = this.landmarkLights.get(l.id);
    if (light) {
      light.position.copyFrom(s.position);
      light.scale.copyFrom(s.scale);
      light.zIndex = s.zIndex + 0.01;
    }
    const mark = this.landmarkMarks.get(l.id);
    if (mark) {
      const f = this.atlas.get(`landmarks/${l.def}`);
      mark.position.set(s.x, s.y - f.anchorY * f.h * s.scale.y - 14);
      mark.zIndex = s.zIndex + 26;
    }
  }
  /** The warm pool of building `id`, whose picture is `s`: placed at its foot, made once. */
  private poolOf(id: string, s: Sprite) {
    let pool = this.lightPools.get(id);
    if (!pool) {
      if (!this.atlas.has('fx/glow')) return;
      const f = this.atlas.get('fx/glow');
      pool = new Sprite(f.texture);
      pool.anchor.set(f.anchorX, f.anchorY);
      pool.blendMode = 'add';
      pool.tint = 0xffa347;
      pool.cullable = true;
      pool.eventMode = 'none';
      pool.alpha = 0;
      pool.visible = false;
      this.lights.addChild(pool);
      this.lightPools.set(id, pool);
    }
    pool.position.set(s.x + 6 * s.scale.x, s.y + 2);
    pool.scale.set(1.15 * s.scale.x);
  }
  setWindowNight(night: number) {
    if (this.water) this.forWater.night = night;
    this.dressing.setNight?.(night);
    this.banks.setNight(night);
    for (const [id, pool] of this.lightPools) {
      const owner = this.structures.get(id);
      pool.alpha = night * 0.34;
      pool.visible = night > 0.05 && !!owner?.visible;
      if (owner) pool.position.set(owner.x + 6 * owner.scale.x, owner.y + 2);
    }
    for (const [id, light] of this.windowLights) {
      light.alpha = night * 0.88;
      const owner = this.structures.get(id)!;
      light.visible = owner.visible;
      light.position.copyFrom(owner.position);
      light.scale.copyFrom(owner.scale);
      light.rotation = owner.rotation;
    }
    for (const [id, light] of this.landmarkLights) {
      light.alpha = night * 0.88;
      light.visible = !!this.structures.get(landmarkId(id))?.visible;
    }
  }
  /**
   * Ground is tinted by the multiply layer. Objects tint before their emissive masks: each shows
   * its own tint times `color`. Only a new colour walks the whole layer; otherwise just the
   * objects added since the last call are tinted (atmosphere.ts).
   */
  /**
   * Puts the night overlay over the ground and the water, and the water's own light on that. What
   * stands in the water or lies over it comes after, so the moon's glitter lies on the water alone.
   */
  layNight(overlay: Container) {
    this.root.addChildAt(overlay, this.root.getChildIndex(this.piers));
    if (this.water) this.root.addChildAt(this.water.light, this.root.getChildIndex(this.piers));
  }
  /**
   * What lies flat over the night overlay takes the overlay's colour, as much of it as shows: the
   * same picture as under it, for multiplying a blend is blending what is multiplied.
   */
  tintDecks(color: number, alpha: number) {
    const night = shareOf(color, alpha);
    for (const layer of [
      this.piers,
      this.platforms,
      this.track,
      this.plankings,
      this.crossings,
      this.bores.under,
      this.spanShade,
      this.trainShade,
      this.glassOver,
      this.lights,
    ])
      writeTint(layer, night);
  }
  setAtmosphereTint(color: number) {
    for (let c = 0; c < 3; c++) this.forWater.tint[c] = ((color >> (16 - c * 8)) & 255) / 255;
    this.atmosphere.apply(color);
    this.slices.follow();
    // the front of the edge strip stands over the night overlay, as the objects do; its back lies
    // under it, and the two take the same colour
    this.leafFall.root.tint = color;
    writeTint(this.stripFront, color);
    writeTint(this.reefFront, color);
  }
  /** How much of the map's own rim shows, 0 to 1: the far view hides one that lies out in the dark. */
  showRim(alpha: number) {
    if (this.water) this.water.rimShown = alpha;
    for (const layer of [
      this.border,
      this.coast,
      this.stripBack,
      this.stripFront,
      this.reefBack,
      this.reefFront,
    ]) {
      layer.alpha = alpha;
      layer.visible = alpha > 0;
    }
    this.fogHem.alpha = 1 - alpha;
    this.fogHem.visible = alpha < 1;
  }
  /** A structure's window lights, ground fit, yard and plinth, which only a building has. */
  private dropBuildingDressing(id: string) {
    this.buildingLife.remove(id);
    this.ambient.remove(id);
    this.dropFooting(id);
    const fit = this.groundFits.get(id);
    if (fit) {
      showWeeds(fit, null, this.slices);
      for (const part of [fit.shadow, fit.foot, fit.weeds]) part.destroy();
    }
    this.groundFits.delete(id);
    this.windowLights.get(id)?.destroy();
    this.windowLights.delete(id);
    this.lightPools.get(id)?.destroy();
    this.lightPools.delete(id);
  }
  /**
   * A second picture of a structure, drawn over the trains: what stands before or over a line
   * that runs through it (a platform station's near side and roof). It takes the structure's
   * place and size and sorts with the tile (x, y); null removes it.
   */
  setStructureOver(id: string, x: number, y: number, frame: string | null, layer = 60) {
    const under = this.structures.get(id);
    let s = this.structureOvers.get(id);
    if (!under || !frame || !this.atlas.has(frame)) {
      s?.destroy();
      this.structureOvers.delete(id);
      return;
    }
    if (!s) {
      s = new Sprite();
      s.cullable = true;
      this.objects.addChild(s);
      this.structureOvers.set(id, s);
    }
    const f = this.atlas.get(frame);
    // a glass roof carries the winter's snow as the building under it does (seasonCoat.ts)
    s.texture = this.surfaces.picture(frame, f);
    s.anchor.set(f.anchorX, f.anchorY);
    s.scale.copyFrom(under.scale);
    s.position.copyFrom(under.position);
    s.renderable = under.renderable;
    s.zIndex = depthKey(x, y, layer);
  }
  /**
   * The line through a structure, drawn again over it: track pictures lie under everything that
   * stands, so a station that a line runs through would cover it. Each tile's track picture is
   * copied into the objects, sorted with the tile (x, y) just over the structure and under every
   * train; `followLines` keeps the copies as the track is (a new piece, wear, the season).
   */
  setStructureLine(id: string, tiles: readonly { x: number; y: number }[] | null, x = 0, y = 0) {
    const old = this.structureLines.get(id);
    if (old) for (const s of old.sprites) s.destroy();
    this.structureLines.delete(id);
    if (!tiles?.length) return;
    const sprites = tiles.map(() => {
      const s = new Sprite();
      s.cullable = true;
      s.zIndex = depthKey(x, y, 9);
      this.objects.addChild(s);
      // `followLines` sets its tint straight, as the track's is
      keepTinted(s);
      return s;
    });
    this.structureLines.set(id, { tiles: tiles.map((t) => idx(this.map, t.x, t.y)), sprites });
    this.followLines();
  }
  private readonly structureLines = new Map<string, { tiles: number[]; sprites: Sprite[] }>();
  /** Called every frame: each copy of a track picture over a structure follows its tile's. */
  private followLines() {
    for (const { tiles, sprites } of this.structureLines.values())
      for (let k = 0; k < tiles.length; k++) {
        const own = this.trackSprites.get(tiles[k]),
          from = own ?? this.shedSprites.get(tiles[k]),
          s = sprites[k];
        s.renderable = !!from && from.renderable;
        if (!from) continue;
        if (s.texture !== from.texture) s.texture = from.texture;
        s.anchor.copyFrom(from.anchor);
        s.position.copyFrom(from.position);
        s.scale.copyFrom(from.scale);
        // under the night's colour of the layer it is copied into, on top of its own
        setOwnTint(s, own ? this.trackColour(tiles[k]) : this.nightColour(tiles[k]));
      }
  }
  removeStructure(id: string) {
    this.sortAmongEquals(id, 0, undefined);
    this.setStructureOver(id, 0, 0, null);
    this.setStructureLine(id, null);
    const anchor = this.structureAnchors.get(id);
    this.structureAnchors.delete(id);
    this.dropBuildingDressing(id);
    const s = this.structures.get(id);
    if (s) {
      s.destroy();
      this.structures.delete(id);
    }
    if (anchor && !anchor.marker) {
      this.builtChanged();
      this.refreshScatter(anchor.x, anchor.y, 2);
      this.fieldRuns = null;
      this.wheat.near(anchor.x - 2, anchor.y - 2, anchor.x + 2, anchor.y + 2);
    }
  }
  getStructure(id: string) {
    return this.structures.get(id);
  }

  /** Create a sprite in the overlay layer (ghost previews). */
  makeOverlaySprite(frame: string): Sprite {
    const s = new Sprite();
    this.setSpriteFrame(s, frame);
    this.overlay.addChild(s);
    return s;
  }
  /**
   * Show `frame` on `s` at its anchor and size: a building by its scale reference (a turned
   * frame by its unturned frame's), a tree at tree scale, anything else at 1, so a reused sprite
   * never keeps the size of the frame it showed before. Returns the building's scale reference,
   * or null for a frame without one.
   */
  setSpriteFrame(s: Sprite, frame: string): ScaleReference | null {
    const f = this.atlas.get(frame);
    s.texture = f.texture;
    s.anchor.set(f.anchorX, f.anchorY);
    const building = scaleReference(this.atlas, frame, illustrated(f) ? f.h : undefined);
    s.scale.set(
      building
        ? building.scale
        : frame.startsWith('props/') && isTree(frame.slice(6).replace(/_\d+$/, ''))
          ? TREE_SCALE
          : 1,
    );
    return building;
  }

  /** World pixel position of the top surface of a tile centre (for placing sprites). */
  surfacePoint(x: number, y: number) {
    const p = tileToWorld(x, y),
      top = inBounds(this.map, x, y) ? this.deckTops?.get(idx(this.map, x, y)) : undefined;
    return { x: p.x, y: p.y + (top === undefined ? this.elevationOf(x, y) : -top) };
  }
  /** World pixel position of the Drill's floor under a tile centre: what a room stands on. */
  floorPoint(x: number, y: number) {
    return tileToWorld(x, y);
  }
  /** Where a works on (x, y) stands: on the bed of its room inside a mountain, else on the surface. */
  worksPoint(x: number, y: number) {
    return this.standPoint('building:', x, y);
  }
  /** The floor structure `id` on (x, y) stands on inside the mountain; undefined if it is not. */
  private floorUnder(id: string, x: number, y: number) {
    return ON_THE_RAIL.test(id)
      ? this.underground.floorAt(Math.round(x), Math.round(y))
      : undefined;
  }
  /** Where structure `id` stands on (x, y): on the bed of a dug tile, else on the surface. */
  private standPoint(id: string, x: number, y: number) {
    const floor = this.floorUnder(id, x, y);
    if (floor === undefined) return this.surfacePoint(x, y);
    const p = tileToWorld(x, y);
    return { x: p.x, y: p.y - floor * this.levelPx };
  }
  /** Put structure `id` where it stands, shown or not as the Drill's work and the glass say. */
  private seatOnRail(s: Sprite, id: string, x: number, y: number, dx: number, dy: number) {
    const p = this.standPoint(id, x, y);
    s.position.set(p.x + dx, p.y + dy);
    s.renderable = this.glassOn || this.floorUnder(id, x, y) === undefined;
  }
  /**
   * Called every frame: when the Drill's store changed, what stands on it follows. A tile dug or
   * filled moves no structure by itself, and a dig that moves no ground repaints nothing.
   */
  private followDug() {
    const under = this.underground,
      seen = this.followed;
    if (seen.under === under && seen.version === under.version) return;
    seen.under = under;
    seen.version = under.version;
    for (const [id, a] of this.structureAnchors) {
      const s = this.structures.get(id);
      if (s && ON_THE_RAIL.test(id)) this.seatOnRail(s, id, a.x, a.y, a.dx, a.dy);
    }
    this.showRails();
    this.clearPeaks();
    this.portals.mark();
  }
  private levelsForGlass() {
    return (this.glassLevels ??= tileLevels(this.map));
  }
  /**
   * The tiles of a re-tile: the levels the glass holds go if one of them moved. Paving and rail
   * edits repaint the ground too, and move no level, so they cost the glass nothing.
   */
  private noteLevels(tiles: readonly { x: number; y: number }[]) {
    const held = this.glassLevels;
    if (!held) return;
    if (tiles.every((t) => held[idx(this.map, t.x, t.y)] === levelAt(this.map, t.x, t.y))) return;
    this.glassLevels = null;
    this.sheetMoves++;
  }
  private makeGlass() {
    const { map, atlas } = this;
    const glass = new TunnelGlass({
      atlas,
      under: () => this.underground,
      levelPx: () => this.levelPx,
      level: (x, y) =>
        x < 0 || y < 0 || x >= map.w || y >= map.h ? 0 : this.levelsForGlass()[y * map.w + x],
      cut: (x, y) => this.underground.isCut(x, y),
      shown: (x, y) => this.isBuilt(x, y),
      lift: (x, y) => -this.elevationOf(x, y),
      ground: () =>
        this.sheetMoves * 2 + (this.landscape.failed ? 1 : 0) + this.builtRegions.size * 2 ** 32,
      // a raised tile stands up to RELIEF_MAX px over its place on the ground
      rows: (view) => viewTileRows(view, RELIEF_MAX, map.w, map.h),
    });
    glass.floor = this.glassFloor;
    this.glassLayer.addChild(glass.root);
    this.glassOver.addChild(glass.over);
    return glass;
  }
  /**
   * The Drill's view: `on`, every mountain is glass (tunnelGlass.ts), and `preview` lists the tiles
   * the drag would take. Peaks, props and scatter on raised tiles do not draw while it is on, and
   * rails, signals and catenary on dug tiles draw only then, as they stand inside; a portal is then
   * only an outline, and no car is masked.
   */
  setGlass(on: boolean, preview: readonly { x: number; y: number }[] = []) {
    this.glass ??= this.makeGlass();
    if (on !== this.glassOn) {
      this.glassOn = on;
      this.glass.show(on);
      for (const s of this.summitSprites.values()) s.renderable = !on;
      const levels = on ? this.levelsForGlass() : null,
        hidden = (k: number) => !!levels && levels[k] > 0;
      for (const [k, list] of this.propSprites) for (const s of list) s.renderable = !hidden(k);
      for (const [k, list] of this.scatterSprites)
        for (const { s } of list) s.renderable = !hidden(k);
      for (const [id, a] of this.structureAnchors) {
        const s = this.structures.get(id);
        if (s && this.floorUnder(id, a.x, a.y) !== undefined) s.renderable = on;
      }
      this.showRails();
      this.portals.showAll();
    }
    if (on) this.glass.setPreview(preview);
  }
  /** The floor the glass draws at full strength (the Drill's chosen floor), 0-based. */
  setGlassFloor(floor: number) {
    this.glassFloor = floor;
    this.portals.glassFloor = floor;
    if (this.glass) this.glass.floor = floor;
  }
  tileAtSurface(x: number, y: number) {
    return (
      this.raisedDeckAt(x, y) ??
      (this.landscape.failed ? worldToTileInt(x, y) : this.landscape.tileAtWorld(x, y))
    );
  }
  /** The raised deck drawn over a world point, the nearest to the camera where several are. */
  private raisedDeckAt(wx: number, wy: number) {
    const w = this.map.w;
    let best: { x: number; y: number } | null = null;
    for (const [k, top] of this.deckTops ?? []) {
      const x = k % w,
        y = Math.floor(k / w),
        t = worldToTileInt(wx, wy + top);
      if (t.x === x && t.y === y && (!best || x + y > best.x + best.y)) best = { x, y };
    }
    return best;
  }
  /** The tile of the Drill's floor under a world point: the glass shows the rooms, not the hill. */
  tileAtFloor(x: number, y: number) {
    return worldToTileInt(x, y);
  }
}

export const TILE_PIXEL_H = TILE_H;
