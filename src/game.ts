import {
  Application,
  Container,
  Sprite,
  extensions,
  CullerPlugin,
  RendererType,
  Texture,
  type WebGLRenderer,
} from 'pixi.js';
import { AtlasRegistry, nextFrame } from './engine/atlas';
import { browserAtlasCache } from './engine/atlasCache';
import { onLeave, type LeaveSave } from './engine/leaveGuard';
import type { BootProgressHook } from './engine/boot';
import { Camera, ZOOM_STEPS } from './engine/camera';
import { EdgeScroll } from './engine/edgeScroll';
import { Input } from './engine/input';
import { GameLoop, type LoopPhase } from './engine/loop';
import { AutosavePause } from './engine/autosavePause';
import { bridgeTilesTouched } from './engine/bridgeRefresh';
import { BELOW, isBelow, surfaceY } from './world/below';
import { applyTileRepairs, repairBuiltRoads, repairBuiltTiles } from './engine/loadRepair';
import {
  BrokenNumberWarning,
  StorageRefusalWarning,
  saveOutcome,
  type SaveOutcome,
} from './engine/saveRefusal';
import {
  afterPurchase,
  groundAfterLoad,
  loadStoresGround,
  purchaseGrows,
  type Said,
} from './engine/saveMessages';
import { worldToTile, worldToTileInt, tileToWorld } from './engine/iso';
import { ATLAS_GROUPS, joinTrackGroup, wornTrackGroups } from './art/index';
import { BEAM_RIDE, carriesBeam } from './art/trackIllustrated';
import { TUBE_FLOOR } from './art/tubeArt';
import { layableTrack, loadLevelStretches, mapFromLevel, type LevelData } from './world/level';
import { rules, applyGameRules, applyModeRules, daySeconds } from './sim/rules';
import { setSupplyMode, supplyMode, type SupplyMode } from './sim/supply';
import { gameMode, setGameMode, hasGlobalStock, supplyOfMode, type GameMode } from './sim/gameMode';
import {
  ageDef,
  ageStatus,
  LAST_AGE,
  nextAge,
  railAge,
  shownAge,
  type AgeSnapshot,
} from './sim/ages';
import { setIntentAndReload, testingLevel, setTestingLevel, type LandBought } from './intent';
import { Editor } from './editor/editor';
import { fillAsked, importOver } from './editor/asks';
import { ageUpText } from './ui/ageUpText';
import { EditorPanel } from './ui/editorPanel';
import { moneyRich, namesRich } from './ui/resTokens';
import { removedTip } from './ui/historyControls';
import {
  deleteLevel as dropLevel,
  saveLevel,
  isLevel,
  type LevelData as LevelRecord,
} from './world/level';
import { generateMap as generateMapForEditor } from './world/mapgen';
import { decorateProps, placeOilFields } from './world/mapgen';
import { Terrain as TerrainEnum } from './world/tiles';
import type { WorldSpec } from './sim/save';
import { type GameMap, inBounds, TERRAIN_NAMES, Terrain, terrainAt } from './world/tiles';
import { climbAxes, railProfile } from './world/railProfile';
import { levelAt } from './world/elevation';
import { groundAllowsOn } from './world/slope';
import { RegionState, START_RING } from './world/regions';
import { dressingSites } from './render/dressingSites';
import { tileUnderSea } from './render/edgeCoast';
import { WorldRenderer, type TexturedBridge } from './render/worldRenderer';
import {
  OverviewRenderer,
  ramp,
  overviewBalance,
  type OverviewSource,
  type OverviewTown,
} from './render/overviewRenderer';
import { GameClock, SIM_STEP } from './sim/time';
import { ClockHold } from './sim/clockHold';
import { Tooltip, type TipBuild } from './ui/tooltip';
import { tipKey, type TipTarget } from './ui/tooltipStack';
import { tipBuild } from './ui/tooltipRender';
import { rateLabel, townBalance } from './ui/townRates';
import { nextStopId, trainChip } from './ui/trainView';
import { chipToken, type LinkKind } from './sim/chipToken';
import type { TipDoc } from './ui/tooltipDoc';
import {
  buildingDefTip,
  chunkTip,
  pickTip,
  stationTip,
  trainTip,
  vehicleTip,
  worksTip,
  type PickSnapshot,
  type StationSnapshot,
  type WorkSnapshot,
  type TrainSnapshot,
  type WorksSnapshot,
} from './ui/tooltipContent';
import { siteWaitsLine } from './ui/upgradeView';
import { tileTip, type TileSnapshot } from './ui/tileTooltip';
import { STR, language, setLanguage, retranslate, type Language } from './strings';
import { content, sourceContent, landmarkDef } from './data/content';
import { portClass, TrackGraph, liftLegacyTrack } from './world/track';
import { Builder, boreRampTuples } from './sim/build';
import { stateOf, wearsAtAll } from './sim/wear';
import { Economy } from './sim/economy';
import { BAD_TINT, BuildController, OK_TINT } from './ui/buildController';
import { buildIconSvg } from './ui/buildIcons';
import { Toasts } from './ui/toast';
import { Inventory } from './gacha/inventory';
import { Fleet } from './sim/fleet';
import { IronTone, isStockPage } from './render/ironTone';
import { SeasonCoat } from './render/seasonCoat';
import { TrainRenderer } from './render/trainRenderer';
import { VehicleTextures } from './engine/vehicleTextures';
import { canCutLevels } from './engine/mipLevels';
import { BitmapSheets } from './engine/bitmapSheets';
import { TrainShadows } from './render/trainShadow';
import { trainAt } from './render/trainPick';
import { FollowCamera } from './ui/followCamera';
import { frameShift } from './ui/dockFraming';
import { ScreenManager } from './ui/modal';
import type { DeliveryEvent, Train } from './sim/trains';
import { defaultStop as defaultStopFor } from './sim/trains';
import {
  ContractBoard,
  answerOffer,
  contractTitle,
  type Contract,
  type PayoutParts,
} from './sim/contracts';
import { paidLine, paidOf, streakLostLine, streakNextLine } from './ui/contractsView';
import { LandmarkRegistry, type LandmarkEvent, type LandmarkResult } from './sim/landmarks';
import { placeNewLandmarks } from './engine/landmarkWiring';
import { Rng } from './engine/rng';
import { DayNight, Glows, Smoke, GroundLights, Fog, nightness } from './render/fx';
import { Skyfall } from './render/skyfall';
import { Storm } from './render/storm';
import { ValleyMist } from './render/valleyMist';
import {
  Weather,
  SEASON_FX,
  frostADay,
  seasonOf,
  productionMul,
  setSeasonOffset,
  getSeasonOffset,
  seasonFromDate,
  type Season,
} from './sim/weather';
import { type Decor, type GroundChange } from './sim/build';
import {
  buildingPicture,
  decorPicture,
  stationPicture,
  supplyFrame,
  texturedBridge,
} from './ui/placedPicture';
import { wrapRotation } from './sim/rotation';
import { SEMAPHORE_STEPS, semaphoreFrame } from './art/structures';
import { DIR_DX, DIR_DY, depthKey as depthKeyFor } from './engine/iso';
import { audio, sfx, silently } from './engine/audio';
import { AGE_READY_KIND, pickStinger } from './engine/soundMath';
import { heardVolumes } from './engine/audioGroups';
import type { VoiceView } from './engine/trainVoices';
import {
  SAVE_VERSION,
  buildSave,
  importSave as importSaveText,
  readSave,
  writeSave,
  clearSave,
  writeSlot,
  readSlot,
  deleteSlot as dropSlot,
  KNOWN_SAVE_KEYS,
  firstNonFinite,
  readSettings,
  writeSettings,
  contractPolicyFor,
  convertOneTileRegular,
  type SaveGame,
  type SaveRefusal,
  type Settings,
} from './sim/save';
import { pruneUnknownContent, type PruneReport } from './sim/saveContent';
import { TrainLoop } from './sim/trainLoop';
import { GoalMarksLayer, marksOf } from './render/goalMarks';
import { ContractDispatcher } from './sim/contractDispatch';
import { Station, resetStationIds, stationDef, stationGates, weeklyOutput } from './sim/stations';
import { ensureStartDepot, startDepotKind } from './sim/startDepot';
import { TradeDesk } from './sim/trade';
import { TownRegistry, TOWN_RADIUS, TOWN_COLORS, type Town } from './sim/towns';
import { NamePrompt } from './ui/namePrompt';
import { Train as TrainClass, resetTrainIds } from './sim/trains';
import { pieceFrame } from './world/track';
import { cargoDef, cargoName } from './sim/cargo';
import {
  depotNetwork,
  firstTrainClock,
  holdsEvents,
  goalView,
  offersSale,
  trackBeyondGates,
  type GoalContract,
  type GoalState,
  type GoalWords,
} from './ui/goalLine';
import { goalKeys } from './ui/guideContent';
import { ageName, eraView, needText } from './ui/ageTooltip';
import { el, fmtMoney } from './ui/dom';
import { Crafting } from './gacha/crafting';
import { StoreRegistry, RESOURCE_IDS } from './sim/stores';
import { cityTiles } from './sim/city';
import { hallSquare } from './sim/townPlots';
import { bridgeSpan, onDeck } from './sim/bridges';
import {
  buildingDef,
  buildingFootprint,
  buildingFromJSON,
  buildingFromLevel,
  buildingAltIn,
  buildingRecipe,
  buildingToJSON,
  mayGivePower,
  type Building,
} from './sim/buildings';
import { PowerGrid } from './sim/power';
import { BuildingPanel } from './ui/buildingPanel';
import { Floaters } from './render/floaters';
import { MoneyFeed, spendIsShown } from './ui/moneyFeed';
import { MoneyFloaters } from './ui/moneyFloaters';
import { Halos, buildingHeight } from './render/halo';
import { WorkBars } from './render/workBars';
import { SituationBadges } from './render/situationBadges';
import { shedRails } from './render/shedRails';
import { TrackXray } from './render/trackXray';
import { hoursLeft, isSite, type Upgraded, type Work } from './sim/upgrade';
import type { ReclassDir } from './world/reclass';
import { PowerLines, poleShift } from './render/powerLines';
import { pylonFarFrame } from './art/electric';
import { OverheadLines } from './render/overheadLines';
import { LONG_SHED_WALL, onBed, SHED_WALL, standsBehind } from './render/overheadPlan';
import { buildingDef as buildingDefOf } from './sim/buildings';
import { depotSpot, goalStop, wantsStop } from './sim/stopSpots';
import { Notices, type Notice } from './sim/notices';
import { alertOn } from './sim/alerts';
import { RouteBreaks } from './sim/routeBreak';
import { chunkHolds } from './sim/chunkHolds';
import { upgradeLine } from './ui/stationView';
import { holdsLine } from './ui/chunkText';
import { EventSystem, ageScale, freeChoice, type EventEnv, type EventWorld } from './sim/events';
import { DEFAULT_CONTENT } from './data/content';
import {
  SituationSystem,
  freeApproach,
  freeStageChoice,
  payable,
  savedWeatherHold,
  type SituationEnv,
} from './sim/situations';
import { WorldSituationMap } from './engine/situationMap';
import { eventIcon } from './ui/eventIcons';
import { SituationWindow, situationIcon } from './ui/situationWindow';
import { situationResult, situationRow } from './ui/situationView';
import { EventDesk, type DeskItem } from './engine/eventDesk';
import { EventPopup } from './ui/eventPopup';
import { choiceLabel, effectChips, eventTitle, situationTexts } from './ui/eventView';
import { fullStoreTips, type Tip } from './ui/advisor';
import { structureFrame } from './art/frames';
import { UP_TILE_PX } from './sim/body';
import { Catenary, type SupplyKind } from './sim/catenary';
import { biomeDef, biomeAt } from './sim/biomes';
import { decorDef as decorDefOf } from './sim/build';
import { HouseRegistry } from './sim/houses';
import { harboursOf } from './sim/harbour';
import { FROZEN_IN, harbourIce, iceMul, icedAt, TUG_LEVEL } from './sim/ice';
import { TownCouncil } from './sim/council';
import { Research } from './sim/research';
import { hasResearch } from './sim/researchEffects';
import { researchDoneLine, researchWaits } from './ui/researchView';
import { townRankIndex } from './sim/townRank';
import { PeopleSim } from './sim/people';
import { ownsBorderChunk } from './sim/expand';
import { generatorOf, groundOf } from './sim/ground';
import { growHolding } from './sim/holdGround';
import {
  Underground,
  groundLevelToJSON,
  groundTerrainToJSON,
  restoreGround,
} from './sim/underground';
import { tileLevels } from './world/elevation';
import { EDGE_STRIP_TILES, edgeStripRequest } from './world/edgeStrip';
import { farmHaltPlaced, townStationReady } from './ui/goalSteps';
import { buildEdgeStrip } from './render/edgeStripView';
import { DecorPanel } from './ui/decorPanel';
import { PeopleRenderer } from './render/peopleRenderer';
import { SimStep, startStock, eaters, ageSnapshot as ageSnapshotOf } from './sim/step';
import { Commands } from './sim/commands';
import {
  createPlayUi,
  confirmReplaceSave,
  type PlayUi,
  type PlayUiDomains,
  type UiHost,
} from './ui/panels';
import { trackListeners } from './ui/uiCarry';
import { handlePlayKeys } from './ui/keymap';

/** What the first station of each kind holds as it opens: a narrow wagon's load and a little more. */
const OPENING_HARVEST = 10;
/** Loop ticks per real second: one tick runs `clock.speed` steps of SIM_STEP game seconds. */
const SIM_HZ = 1 / SIM_STEP;
const EDGE_MARGIN = 14;
/** Over the HUD only the very edge pans, so the top bar's buttons can be reached. */
const EDGE_MARGIN_HUD = 2;
const PAN_SPEED = 900; // screen px / s at zoom 1
/** a pan counts at most this much time per frame, so a stalled frame cannot throw the view */
const MAX_PAN_DT = 0.05;
const TRANSITION_MS = 220;
/**
 * From this far out (`Camera.farness`) the small motion on the ground is under a pixel: the trees
 * stand still, and the trains, each under its counter, are placed every `trains` seconds.
 */
const FAR_CALM = { from: 0.55, trains: 0.25 };
/** The build bar's glyph for a station the far view has no good to show for. */
const MAP_SIGN = { depot: 'train', warehouse: 'cargo', station: 'station' } as const;
/** How long a purchase that grows the world waits, input held, for its sound and floater to play. */
const LAND_SURVEY_MS = 1400;
/** The reveal of bought land: how far back from the chunk the camera opens (world px), and how long the glide onto it lasts. */
const LAND_PAN_BACK = 650;
/** A payout, an age begun, new land: how long the delivery chime is held back, and an event pop-up waits, ms. */
const PAYOUT_MOMENT_MS = 1500;
/** Money stingers queued within this many ms of each other are one moment: the biggest plays. */
const STINGER_MERGE_MS = 900;
const MOMENT_QUIET_S = 12;
const LAND_PAN_SECONDS = 1.6;
/** The zoom step a train just sent out is watched at (`ZOOM_STEPS`). */
const WATCH_ZOOM = 4;
/** Relaid track pieces that start their shimmer in one frame; a long stroke's others follow. */
const PIECE_HALOS_PER_FRAME = 12;
/** real seconds a "train arrived" notice lasts, for the player who turned that row on */
const ARRIVAL_NOTICE_TTL = 15;

/** What the pointer is on, for the tooltip stack: its target, and its content made when asked. */
interface HoverTip {
  target: TipTarget;
  doc: () => TipDoc;
}
/** The targets whose tooltips change while they are up: storage, a works' status, a train's trip. */
const LIVE_TIPS: ReadonlySet<TipTarget['kind']> = new Set(['station', 'works', 'train']);

/**
 * Top-level orchestrator: owns renderer, camera, sim clock and the RTS/overview state machine. The
 * panels, menus and hotkeys are src/ui's (`createPlayUi`, `handlePlayKeys`); the game is their host.
 */
/** At this zoom and farther out a pylon's braces would turn to specks. */
const FAR_POSTS = 0.75;

export class Game implements UiHost {
  app!: Application;
  /** generated groups come from the cache this build and content bundle drew them into last boot */
  atlas = new AtlasRegistry(undefined, undefined, browserAtlasCache(sourceContent));
  /** The sound bus, reachable from `window.game` for the debug panel and the art/audio scripts. */
  readonly audio = audio;
  input!: Input;
  camera = new Camera();
  clock = new GameClock();
  /**
   * One simulation step over this game's domains (src/sim/step.ts), read at each run so it can be
   * built before init. Its `lastDay` travels with the save.
   */
  readonly sim = new SimStep(this, {
    refreshCity: () => this.refreshCity(),
    season: () => {
      this.applySeason();
      this.freezeHarbours();
    },
    eventHour: () => this.eventHour(),
    trainSpeedMul: (below) => this.events.speedMul(this.clock.days, below),
    situationHour: () => this.situationHour(),
    tileMul: (x, y) => this.situations.tileMul(x, y, this.clock.days),
    stationOutputMul: (s) =>
      this.events.outputMul(this.clock.days, s.id, this.towns.townOfStation(s)?.id),
    worksRest: (b, store) => !!this.trainLoop?.keepsBack(b, store),
  });
  map!: GameMap;
  regions!: RegionState;
  world!: WorldRenderer;
  overview!: OverviewRenderer;
  tooltip = new Tooltip();
  loop!: GameLoop;
  seed: number;
  economy = new Economy();
  /** the gains and spends of a moment, merged, for the coin sound and the numbers (`ui/moneyFeed.ts`) */
  private moneyFeed = new MoneyFeed();
  private moneyClock = 0;
  /** how dark it was a frame ago, for the day-break chime */
  private lastNight = 0;
  private goodsClock = 0;
  private readonly goodsToldAt = new Map<number, number>();
  private moneyFloaters = new MoneyFloaters();
  track!: TrackGraph;
  builder!: Builder;
  build!: BuildController;
  toasts = new Toasts();
  inventory = new Inventory();
  fleet!: Fleet;
  trainRenderer!: TrainRenderer;
  /** how much of the vehicles' pictures the card holds; none but on WebGL2 with the PixiJS parts */
  private vehicleTextures: VehicleTextures | null = null;
  /** A vehicle in view is still to come (`VehicleTextures.pendingInView`). */
  vehiclesPending() {
    return this.vehicleTextures?.pendingInView() ?? false;
  }
  /** Behind the loading screen the vehicles in view load the fastest way (`VehicleTextures.hurry`). */
  hurryVehicles(on: boolean) {
    if (this.vehicleTextures) this.vehicleTextures.hurry = on;
  }
  screens = new ScreenManager();
  contracts!: ContractBoard;
  /** the rare landmarks of a generated world; empty in a level. #548 sets its `onEvent` */
  landmarks!: LandmarkRegistry;
  /** #548 fills this for its toasts; the registry's own `onEvent` stays ours, it redraws the world first */
  onLandmarkEvent: ((e: LandmarkEvent) => void) | null = null;
  /** hands accepted contracts to trains */
  contractJobs!: ContractDispatcher;
  crafting!: Crafting;
  /** the desk of the train loop: the goal, building it, sending it out (src/sim/trainLoop.ts) */
  trainLoop!: TrainLoop;
  /** marks over what makes the goal's short goods */
  private goalMarks!: GoalMarksLayer;
  /** every town's, depot's and warehouse's goods; building pays from them */
  stores = new StoreRegistry();
  power!: PowerGrid;
  houses!: HouseRegistry;
  council!: TownCouncil;
  research!: Research;
  /** overview: train picked with a click, and a route being recorded for it */
  private ovSelected: number | null = null;
  private recording: { trainId: number; stops: number[] } | null = null;
  /** a route is being recorded for the train picked in the overview */
  get recordingRoute() {
    return this.recording !== null;
  }
  /** the train picked in the overview */
  get overviewTrainId() {
    return this.ovSelected;
  }
  floaters!: Floaters;
  powerLines!: PowerLines;
  /** the contact wires and their masts over the electrified track */
  private overhead!: OverheadLines;
  notices = new Notices();
  people!: PeopleSim;
  peopleRenderer!: PeopleRenderer;
  private noticeTimer = 0;
  /** wall-clock seconds until which an event's pop-up waits: a payout, an age, new land have the floor */
  private momentUntil = 0;
  /** the low-money notice stands, so its sound has been played (`tellLowMoney`) */
  private lowMoneyTold = false;
  /** money stingers that landed in this frame; the biggest one plays (`pickStinger`) */
  private stingers: number[] = [];
  /** wall clock ms when the first of them was queued: the rest of a moment arrives within a few frames */
  private stingerSince = 0;
  /** the reveal of bought land (`celebrateLand`, `announceLand`): the glide, and what the chunk holds */
  private landPan: {
    from: { x: number; y: number };
    to: { x: number; y: number };
    rect: { x: number; y: number; w: number; h: number };
    t: number;
  } | null = null;
  private landHolds = '';
  /** the clock's speed index when the age became ready; 0 when it was stopped or nothing waits */
  private speedBeforeAgeReady = 0;
  /** the Age goal alert stopped the clock (seen after the alerts ran), so Enter gives it back */
  private agePaused = false;
  /** which trains have been told of a lost route, once per break (`tellRouteBreaks`) */
  private routeBreaks = new RouteBreaks();
  private noticeMarkers = new Set<string>();
  private lastFailedContract = '';
  private hoverTrain: Train | null = null;
  /** train under the cursor in the field view, and the one picked with a click */
  private fieldHover: Train | null = null;
  private fieldSelected: Train | null = null;
  /** the camera as the sound reads it: size, zoom, and where a tile lands on the screen */
  private readonly audioView: VoiceView = {
    w: 1,
    h: 1,
    zoom: 1,
    project: (tx, ty) => {
      const p = tileToWorld(tx, ty);
      return this.camera.worldToScreen(p.x, p.y);
    },
  };
  /** the train the camera stays on */
  readonly follow = new FollowCamera();
  private readonly edgeScroll = new EdgeScroll();
  /** the seconds each stuck train has stood, as the last look at the notices found them */
  private stuckNow = new Map<number, number>();
  private spawnMarkTimer = 0;
  private pathHighlight: { x: number; y: number }[][] = [];
  private pathTimer = 0;
  settings: Settings = readSettings();
  dayNight = new DayNight();
  glows!: Glows;
  smoke!: Smoke;
  storm!: Storm;
  valleyMist!: ValleyMist;
  /** the halo over whatever finished an upgrade, and the shimmer along track relaid as high speed */
  halos!: Halos;
  /** a bar over each building being upgraded */
  workBars!: WorkBars;
  private situationBadges!: SituationBadges;
  /** the laid track seen through hills and trees while a track tool is in hand */
  private trackXray!: TrackXray;
  /** relaid pieces (their footprints) waiting for their shimmer to start */
  private pieceHalos: { x: number; y: number; w: number; h: number }[] = [];
  private autosaveTimer = 0;
  /** the stored save was just replaced and the page is reloading into it: do not save over it */
  private keepStoredSave = false;
  /** a loop error stops the game storing itself for the rest of the page's life */
  private readonly autosavePause = new AutosavePause();
  /** a stretch of saves refused for a broken number warns once (`saveRefusal.ts`) */
  private readonly brokenNumberWarning = new BrokenNumberWarning();
  /** and a stretch of saves refused by storage warns once, with its own text */
  private readonly storageRefusalWarning = new StorageRefusalWarning();
  /** when the stored game was last written, for the settings screen */
  savedAt: number | null = null;
  weather!: Weather;
  /** small events with choices (src/sim/events.ts); its own RNG, apart from the weather's */
  events!: EventSystem;
  private eventDesk!: EventDesk;
  private eventPopup!: EventPopup;
  situations!: SituationSystem;
  private situationWindow!: SituationWindow;
  /** game time of the last `situationHour`; null in a new session and after a load */
  private situationsAt: number | null = null;
  private readonly situationMap = new WorldSituationMap(() => this.builder);
  groundLights!: GroundLights;
  rain!: Skyfall;
  coat!: SeasonCoat;
  fog!: Fog;
  private season: Season | null = null;
  private orphaned = new Set<number>();
  private signalAspect = new Map<number, string>();
  private aspectTimer = 0;
  private bobTime = 0;
  private panelRefresh = 0;
  /** where the field was left for the far view, to come back to; null once the player went elsewhere */
  private fieldCamera: { x: number; y: number; step: number } | null = null;
  /** seconds since the trains on the ground were last placed */
  private trainWait = 0;
  /**
   * 0 = the field, 1 = the overview: the same camera zoomed out past the field (`Camera.farLevel`),
   * where the map's signs answer the pointer. The blend is how settled the change is; what the eye
   * sees fades by the zoom itself (`Camera.farness`).
   */
  viewBlend = 0;
  viewTarget: 0 | 1 = 0;
  private cursor!: Sprite;
  private hoverTile = { x: -1, y: -1 };
  /** the station, works or train the tooltip root stands for, rebuilt while it is up (#361) */
  private tipLive: { key: string; build: TipBuild } | null = null;
  /** what was up at the last frame: a tool taken up, a screen or a menu opening closes the tooltips */
  private tipsSaw: { tool: boolean; screen: object | null; menu: boolean } = {
    tool: false,
    screen: null,
    menu: false,
  };
  private uiRoot: HTMLElement;
  private depthOverlay = false;
  /** a town's balance for the big map, kept for the game day and the town's make-up it was read at */
  private townBalances = new Map<
    number,
    { day: number; key: string; rows: OverviewTown['balance'] }
  >();
  private overviewSource: OverviewSource = {
    landmarks: () =>
      this.landmarks.items
        .filter((i) => i.stage === 'spotted')
        .map((i) => {
          const d = landmarkDef(i.def);
          return d ? { x: i.x + (d.w - 1) / 2, y: i.y + (d.d - 1) / 2 } : { x: i.x, y: i.y };
        }),
    trackTiles: () => this.trackTilesForOverview(),
    trackVersion: () => this.track.version,
    money: () => this.economy.money,
    stations: () =>
      this.builder.stations.map((s) => ({
        id: s.id,
        x: s.cx,
        y: s.cy,
        name: s.name,
        level: s.level,
        kind: s.def.depot
          ? ('depot' as const)
          : s.def.stockpile
            ? ('warehouse' as const)
            : s.def.id === 'town'
              ? ('town' as const)
              : ('other' as const),
        fill: s.def.stockpile ? s.fill() : undefined,
        color:
          s.def.id === 'town'
            ? TOWN_COLORS[(this.towns.byStation(s.id)?.color ?? 0) % TOWN_COLORS.length]
            : undefined,
        gives: s.def.stockpile || s.def.depot ? undefined : s.def.produces[0]?.cargo,
      })),
    towns: () =>
      this.towns.towns
        .map((t) => {
          const st = this.towns.station(t);
          if (!st) return null;
          const m = this.towns.members(t);
          const population = this.towns.population(t, m);
          return {
            id: t.id,
            station: st.id,
            x: st.x,
            y: st.y,
            radius: TOWN_RADIUS,
            name: t.name,
            color: TOWN_COLORS[t.color % TOWN_COLORS.length],
            founded: m.houses > 0 && m.warehouses > 0,
            population,
            rank: STR.council.ranks[townRankIndex(population)],
            balance: this.overviewBalanceOf(t, m, population),
          };
        })
        .filter((t): t is NonNullable<typeof t> => !!t),
    trains: () =>
      this.fleet.trains
        .filter((t) => t.poses.length)
        .map((t) => {
          const { x, y, heading } = t.poses[0];
          const along = heading + (t.reversed ? Math.PI : 0);
          const { sev } = trainChip(t, this.stuckFor(t.id));
          return {
            id: t.id,
            x,
            y,
            name: t.name,
            // a pod floats as a maglev set does, and wears its sign
            frame: `signs/${t.locoDef.gauge === 'maglev' || t.pod ? 'maglev' : t.locoDef.type}`,
            // painted running to the right, where tile x grows and y falls
            flip: Math.cos(along) - Math.sin(along) < 0,
            tone: sev === 'good' || sev === 'info' ? 'good' : sev === 'attention' ? 'wait' : 'bad',
          };
        }),
    markers: () =>
      this.pinnedNotices()
        // a train says how it fares on its own counter
        .filter((n) => n.target?.kind !== 'train')
        .map((n) => {
          const p = this.noticePos(n);
          return p ? { x: p.x, y: p.y, kind: n.kind } : null;
        })
        .concat(this.contractMarkerPos())
        .filter((m): m is { x: number; y: number; kind: Notice['kind'] } => !!m),
  };

  readonly spec: WorldSpec;
  /** what building a generated world's map from its stored ground did; null for a level */
  private ground: ReturnType<typeof groundOf> | null = null;
  /** play = normal game; editor = level editor (free building, paused clock) */
  mode: 'play' | 'editor' = 'play';
  editor: Editor | null = null;
  editorPanel: EditorPanel | null = null;
  towns!: TownRegistry;
  readonly trade = new TradeDesk();
  private namePrompt = new NamePrompt();
  /** who holds the clock still (menus, alerts, decision screens) and the speed to give back */
  private readonly hold = new ClockHold(this.clock);
  private get paused() {
    return this.hold.held;
  }
  /** a new game waits stopped for the player; their first train sends it out and starts the clock */
  private resumeOnFirstTrain = false;
  /** goods reached a store since the game began: the goal line's sell step, and the one-time sale prompt */
  private deliveredGoods = false;
  private salePrompted = false;
  /**
   * Set by the boot while the title screen it opened is up (`main.ts`): leaving that title for the
   * game under it (its Continue) runs this once in place of starting the music, as the boot
   * shows its loading screen over the game first and starts the music as that finishes.
   */
  onTitleContinue: (() => void) | null = null;
  /** The panels, screens, menus and hotkeys of the game (src/ui/panels.ts), built in `init`. */
  ui!: PlayUi;
  /** What the panels change trains, stations, signals, trade and pulls through; one per game. */
  commands!: Commands;
  /** The title, the pause menu or the bankruptcy screen is up. */
  get menuOpen() {
    return this.ui.menuOpen;
  }
  /** A loop error has stopped the game storing itself until the page reloads. */
  get autosavePaused() {
    return this.autosavePause.paused;
  }

  // ---------------------------------------------------------------- the play UI's parts
  // The panels belong to `ui`; these are the names the game has always had them under, which
  // `window.game` and the browser scripts in scratchpad/ read.
  get hud() {
    return this.ui.hud;
  }
  get minimap() {
    return this.ui.minimap;
  }
  get debug() {
    return this.ui.debug;
  }
  get toolbar() {
    return this.ui.toolbar;
  }
  get stationPanel() {
    return this.ui.stationPanel;
  }
  get depot() {
    return this.ui.depot;
  }
  get marketScreen() {
    return this.ui.marketScreen;
  }
  get resourceBar() {
    return this.ui.resourceBar;
  }
  get tuningScreen() {
    return this.ui.tuningScreen;
  }
  get contentScreen() {
    return this.ui.contentScreen;
  }
  get settingsScreen() {
    return this.ui.settingsScreen;
  }
  get craftingScreen() {
    return this.ui.craftingScreen;
  }
  get rosterScreen() {
    return this.ui.rosterScreen;
  }
  get contractsScreen() {
    return this.ui.contractsScreen;
  }
  get buildingPanel() {
    return this.ui.buildingPanel;
  }
  get decorPanel() {
    return this.ui.decorPanel;
  }
  get outliner() {
    return this.ui.outliner;
  }
  get trainPanel() {
    return this.ui.trainPanel;
  }
  get buildInfo() {
    return this.ui.buildInfo;
  }
  get alerts() {
    return this.ui.alerts;
  }
  get advisor() {
    return this.ui.advisor;
  }
  get mainMenu() {
    return this.ui.mainMenu;
  }
  get pauseMenu() {
    return this.ui.pauseMenu;
  }
  private get townPanel() {
    return this.ui.townPanel;
  }
  private get overviewBanner() {
    return this.ui.overviewBanner;
  }

  /**
   * `saved` is the save this game will load (`applySave`): its ground and what the Drill made have
   * to be on the map before the first thing that reads them is made.
   */
  constructor(
    spec: WorldSpec,
    supply?: SupplyMode,
    private readonly saved?: Pick<SaveGame, 'groundLevel' | 'groundTerrain' | 'underground'>,
    mode?: GameMode,
  ) {
    this.spec = spec;
    this.economy.ledger.setClock(() => this.clock.time);
    this.seed = spec.seed;
    setGameMode(mode);
    setSupplyMode(supply);
    this.trade.seed = this.seed;
    this.uiRoot = document.getElementById('ui-root')!;
  }
  /** Production chain the game runs (chosen at new game, stored in the save). */
  get supply() {
    return supplyMode();
  }
  /** Difficulty the game runs (chosen at new game, stored in the save). */
  get difficulty() {
    return gameMode();
  }
  /** The live numbers the age goals are measured against. */
  ageSnapshot(): AgeSnapshot {
    return ageSnapshotOf(this);
  }

  /** Starting economy for a brand-new game, from the rules (or a level's start block). */
  startFresh(start?: LevelData['start']) {
    this.commands.history.clear();
    this.resumeOnFirstTrain = true;
    // a new game begins at noon in the player's current season
    setSeasonOffset(seasonFromDate());
    this.clock.time = daySeconds() * 0.5;
    this.applySeason(true);
    // a brand-new game takes its difficulty's rules (a level plays Normal: the level sets its own)
    if (!start) applyModeRules(gameMode());
    this.economy.money = start ? start.money : rules.startMoney;
    this.economy.ledger.restart();
    this.resourceBar.snapMoney();
    this.placeLandmarks();
    if (!start) {
      // the starter engines are narrow gauge, so the first depot is too (unless tuning bars it)
      const d = this.ensureDepot(startDepotKind());
      if (d) {
        const p = tileToWorld(d.cx + 0.5, d.cy + 0.5);
        this.camera.centerOn(p.x, p.y);
      }
    }
    // the start stock waits in the first store there is, whole, past its cap too: the start depot
    // (a level's first depot), else the store of a level's first warehouse, else its first
    // town's; a level with none of them gets the start depot a new game gets. While the mode has a
    // global stock the goods wait in that instead, depot or no depot.
    const firstStore = () => {
      const st = this.builder.depots()[0] ?? this.builder.stations.find((s) => s.def.stockpile);
      const dock = st ? this.stores.dockOf(st) : null;
      if (dock) return this.stores.byKey(dock.key);
      return this.stores.all().find((s) => s.kind === 'town');
    };
    let store = firstStore();
    if (!store && this.ensureDepot(startDepotKind())) store = firstStore();
    if (hasGlobalStock()) store = this.stores.global;
    const stockMul = start?.stockMul ?? 1;
    if (store)
      for (const [id, n] of Object.entries(startStock()))
        store.amounts.set(id, store.get(id) + Math.round(n * rules.startStock * stockMul));
    if (start && start.tier > this.economy.tier) {
      this.economy.tier = Math.min(start.tier, LAST_AGE);
      // the land opens with the rail age, which stops at Electric
      const newly = this.regions.applyTier(railAge(start.tier));
      if (newly.length) {
        this.world.rebuildFog();
        this.overview.rebuildRegions();
        this.minimap.rebuildBase();
      }
      this.toolbar.refresh();
    }
    this.stores.beginFlowHistory();
    audio.setAge(ageDef(shownAge(this.economy.tier)).id);
  }

  /** Place a level's pre-built content into a fresh world (no economy). */
  placeLevelContent(level: LevelData) {
    const { track, buildings } = layableTrack(
      liftLegacyTrack(level.trackFormat === 2 ? level.track : convertOneTileRegular(level.track)),
      level.buildings,
    );
    for (const [x, y, kind, rot, cls, cls2] of track) {
      if (!inBounds(this.map, x, y)) continue;
      for (const t of this.track.place(x, y, kind, rot, cls ?? 'branch', cls2))
        this.onTrackChanged(t.x, t.y);
    }
    const works = buildings.map(buildingFromLevel).filter((b) => inBounds(this.map, b.x, b.y));
    for (const b of works) this.builder.buildings.set(b.y * this.map.w + b.x, b);
    for (const t of this.track.refreshSwitchForms()) this.onTrackChanged(t.x, t.y);
    loadLevelStretches(this, level);
    resetStationIds(1);
    for (const sj of level.stations) {
      if (!inBounds(this.map, sj.x, sj.y)) continue;
      const st = Station.fromLevel(sj);
      this.builder.stations.push(st);
      this.builder.wear.invalidateGates();
      this.onStationChanged(st, false);
    }
    for (const [x, y, id, rot] of level.decor) {
      if (!inBounds(this.map, x, y)) continue;
      const d: Decor = { id, x, y, rot: wrapRotation(rot) };
      this.builder.decor.set(y * this.map.w + x, d);
      this.onDecorChanged(d, false);
    }
    this.houses.finishAll();
    for (const b of works) this.onBuildingChanged(b, false);
    this.builder.refreshStationBoosts();
    this.builder.refreshHarvest();
    // the stations went in past the builder: the stores are derived from them once
    this.stores.refresh();
    for (const s of this.builder.stations) this.onStationOrphaned(s, this.builder.isOrphaned(s));
  }
  applyLevelStart(level: LevelData) {
    this.placeLevelContent(level);
    this.startFresh(level.start);
  }

  // ---------------------------------------------------------------- events
  /** What the event system reads of the game (src/sim/events.ts `EventWorld`). */
  private eventWorld(): EventWorld {
    const open = (s: Station) => !s.closed;
    const weather: string[] = [];
    if (this.settings.weather) {
      if (this.weather.kind === 'rain' || this.weather.kind === 'fog')
        weather.push(this.weather.kind);
      if (this.weather.wind.level === 'storm') weather.push('storm');
    }
    const trains = this.fleet.trains;
    return {
      days: this.clock.days,
      season: this.settings.weather ? seasonOf(this.clock.day) : 'spring',
      weather,
      tier: this.economy.tier,
      trains: trains.length,
      running: this.builder.stations.length > 0 && trains.some((t) => t.state !== 'noRoute'),
      towns: this.towns.towns
        .filter((t) => {
          const s = this.towns.station(t);
          return !!s && open(s);
        })
        .map((t) => t.id),
      offers: this.contracts.offers.map((c) => c.id),
      active: this.contracts.active.map((c) => c.id),
      producers: this.builder.stations
        .filter((s) => open(s) && s.producedCargo().length > 0)
        .map((s) => s.id),
    };
  }
  private eventEnv(): EventEnv {
    return {
      world: this.eventWorld(),
      economy: this.economy,
      contracts: {
        get: (id) => this.contracts.byId(id),
        addBonusOffer: (mul) => {
          const c = this.contracts.generate(this.clock.time, true);
          if (c) c.payout = Math.round(c.payout * mul);
          return !!c;
        },
      },
      notices: {
        note: (eventId, choiceId) => {
          const def = DEFAULT_CONTENT.events.events.find((d) => d.id === eventId);
          const choice = def?.choices.find((c) => c.id === choiceId);
          if (def && choice)
            this.choiceToast(eventTitle(def.id), choiceLabel(def.id, choice.id), choice.effects);
        },
      },
      now: this.clock.time,
      daySeconds: daySeconds(),
    };
  }
  /** Once per game hour in play: end the timed effects that ran out, roll for an event. */
  private eventHour() {
    if (this.mode !== 'play') return;
    this.events.prune(this.clock.days);
    if (this.eventsHeld()) return;
    if (this.events.check(this.eventWorld(), rules)) this.eventDesk.pump();
  }

  /** The toast after a choice: what was chosen, and what it did as icons with their numbers. */
  private choiceToast(title: string, label: string, effects: Parameters<typeof effectChips>[0]) {
    if (!alertOn(this.settings.alerts, 'event', 'toast')) return;
    const chips = effectChips(effects, ageScale(this.economy.tier));
    const said = STR.events.chosen(title, label);
    this.toasts.push(chips.length ? said : `${said}. ${STR.situations.nothing}`, 'info', chips);
  }
  private situationEnv(): SituationEnv {
    const { world, economy, contracts, daySeconds } = this.eventEnv();
    return {
      world,
      economy,
      contracts,
      modifiers: this.events,
      map: this.situationMap,
      loss: { mul: rules.eventLossMul, fine: rules.eventFailFine },
      fx: {
        // the situations count in days, the weather in seconds of game time
        setWeather: (kind, intensity, untilDay) => {
          if (this.settings.weather) this.weather.hold(kind, intensity, untilDay * daySeconds);
        },
      },
      daySeconds,
    };
  }
  /** Once per game hour in play: the running situations move on, and a new one may start. */
  /** No event or situation starts before the first contract is done (rules.eventsAfterFirstContract). */
  private eventsHeld() {
    return holdsEvents({
      hold: rules.eventsAfterFirstContract,
      maxDays: rules.eventsHoldMaxDays,
      days: this.clock.days,
      contractsDone: this.contracts.stats.completed,
    });
  }
  private situationHour() {
    if (this.mode !== 'play') return;
    const env = this.situationEnv();
    // the time since the last call, not a flat hour: the step's clock calls several times to catch up
    // in a new session, and at once after a load, and neither may give a situation free progress
    const now = this.clock.time;
    const gone = this.situationsAt === null ? 0 : now - this.situationsAt;
    this.situationsAt = now;
    this.situations.step(env, Math.min(Math.max(gone, 0), env.daySeconds / 24));
    if (!this.eventsHeld()) this.situations.check(env, rules);
    this.showSituationResults();
    this.eventDesk.pump();
  }
  /** What ended says so in a toast and in the window's list; it asks for no answer. */
  private showSituationResults() {
    for (const p of [...this.situations.pending]) {
      if (p.kind !== 'result') continue;
      this.situations.dismiss(p);
      const def = this.situations.def(p.id);
      if (!def) continue;
      const r = situationResult(def, p.outcome, this.economy.tier, p.fine);
      if (alertOn(this.settings.alerts, 'event', 'toast'))
        this.toasts.push(r.text, r.tone === 'good' ? 'good' : 'warn', r.chips);
    }
  }
  /** What waits for the player's answer: the open quick event first, then the situations' items. */
  private nextDeskItem(): DeskItem | null {
    const open = this.events.open;
    const event = open && DEFAULT_CONTENT.events.events.find((d) => d.id === open.id);
    if (event) {
      const choose = (id: string) => this.events.choose(id, this.eventEnv());
      return {
        key: `event ${event.id}`,
        choose,
        free: () => void choose(freeChoice(event).id),
        show: () => {
          this.eventPopup.setEvent(event, this.economy.tier);
          this.screens.open(this.eventPopup);
        },
      };
    }
    for (const p of this.situations.pending) {
      if (p.kind === 'result') continue;
      const run = this.situations.running.find((r) => r.uid === p.uid);
      const def = run && this.situations.def(run.id);
      if (!run || !def) continue;
      const texts = situationTexts(def.id);
      const title = texts?.title ?? def.id;
      if (p.kind === 'start') {
        const choose = (id: string) => {
          if (!this.situations.switchApproach(run.uid, id, this.situationEnv())) return false;
          this.situationWindow.updateChips();
          if (alertOn(this.settings.alerts, 'event', 'toast'))
            this.toasts.push(STR.events.chosen(title, texts?.approaches[id] ?? id));
          return true;
        };
        return {
          key: `start ${run.uid}`,
          choose,
          free: () => void choose(freeApproach(def, this.economy.tier).id),
          show: () => {
            this.eventPopup.setSituation(def, this.economy.tier, run.cause);
            this.screens.open(this.eventPopup);
          },
        };
      }
      const choices = def.stages[p.stage]?.choices ?? [];
      // a stage the content no longer has (an older save) has nothing to ask
      if (!choices.length) {
        this.situations.dismiss(p);
        continue;
      }
      const choose = (id: string) => {
        if (!this.situations.chooseStage(run.uid, p.stage, id, this.situationEnv())) return false;
        this.choiceToast(
          title,
          texts?.choices[id] ?? id,
          choices.find((c) => c.id === id)?.effects ?? [],
        );
        // its progress may have cleared the situation at once
        this.showSituationResults();
        this.situationWindow.updateChips();
        return true;
      };
      return {
        key: `stage ${run.uid} ${p.stage}`,
        choose,
        free: () => void choose(freeStageChoice(choices).id),
        show: () => {
          this.eventPopup.setStage(def, p.stage, this.economy.tier, run.progress);
          this.screens.open(this.eventPopup);
        },
      };
    }
    return null;
  }

  // ---------------------------------------------------------------- menus
  /** Stop the clock while a menu is up, remembering its speed. */
  pauseGame() {
    this.hold.stop();
  }
  /** A menu stops the clock for good: a screen it replaced no longer holds it. */
  pauseForMenu() {
    this.hold.stopForMenu();
  }
  /**
   * The screens over a game in play hold the clock while any of them is a decision (or a menu's):
   * `src/ui/screenKinds.ts` says which is which. The speed comes back when the last holder closes.
   * A pause a menu or an alert already holds is theirs to end, not the screens'.
   */
  holdForScreen(hold: boolean) {
    if (this.mode !== 'play') return;
    this.hold.screens(hold, this.ui.menuOpen);
  }
  /** The clock runs again at the speed it had (in a game; the editor stays stopped). */
  resumeGame() {
    const begin = this.onTitleContinue;
    this.onTitleContinue = null;
    // the title screen holds the music back; closing a menu lets it start, or the boot does
    if (begin) begin();
    else audio.startMusic();
    // a bankrupt game stays stopped
    if (!this.paused || this.economy.bankrupt) return;
    if (this.mode === 'play') this.hold.release();
    else this.hold.held = false;
  }
  openMainMenu() {
    this.ui.openMainMenu();
  }
  openPauseMenu() {
    this.ui.openPauseMenu();
  }
  closeMenus() {
    this.ui.closeMenus();
  }
  /** Save plus traffic log for bug reports. */
  diagnostics() {
    return JSON.stringify({
      diagnostics: 1,
      saveVersion: SAVE_VERSION,
      at: new Date().toISOString(),
      traffic: this.fleet.traffic.report(this.fleet.trains),
      save: this.snapshot(),
    });
  }
  private parseSeed(text: string) {
    const t = text.trim();
    return t ? (/^\d+$/.test(t) ? Number(t) : hashSeed(t)) : Math.floor(Math.random() * 2 ** 31);
  }

  // ---------------------------------------------------------------- storage and reloads
  /** Store the settings without applying them. */
  saveSettings() {
    writeSettings(this.settings);
  }
  /**
   * Store the game under a name and say so; false when it was refused: by storage, or because the
   * game holds a broken number (`writeSlot`), and the toast says which.
   */
  saveSlot(name: string) {
    if (this.economy.bankrupt) return false;
    const out = this.storeSnapshot(this.snapshot(), (s) => writeSlot(name, s));
    this.brokenNumberWarning.note(out.kind);
    this.storageRefusalWarning.note(out.kind);
    this.saveToast(out, STR.settings.slotSaved(name));
    return out.kind === 'stored';
  }
  /**
   * Hand a snapshot to `store` and name what became of it. A refusal for a broken number logs the
   * path of the first one, which the toast leaves out.
   */
  private storeSnapshot(snap: SaveGame, store: (s: SaveGame) => boolean): SaveOutcome {
    const out = saveOutcome(store(snap), () => firstNonFinite(snap));
    if (out.kind === 'broken number')
      console.warn(`[save] refused: the game holds a non-finite number at ${out.path}`);
    return out;
  }
  /** The toast for a save the player asked for: `stored` when it went through, else why not. */
  private saveToast(out: SaveOutcome, stored: string) {
    if (out.kind === 'stored') this.toasts.push(stored, 'good');
    else
      this.toasts.push(
        out.kind === 'storage' ? STR.settings.saveFailed : STR.settings.saveBroken,
        'warn',
      );
  }
  /**
   * Make a named save the stored game and reload into it; false when there is none. A save storage
   * will not keep (full or blocked) is not loaded: it says so and the running game goes on, since
   * reloading would land in the older stored save.
   */
  loadSlot(name: string) {
    const j = readSlot(name);
    if (!j) return false;
    if (!writeSave(j)) {
      this.toasts.push(STR.saves.refused.storage, 'warn');
      return true;
    }
    this.reloadIntoStoredSave();
    return true;
  }
  deleteSlot(name: string) {
    dropSlot(name);
  }
  /** Reload into the stored game; false when there is none. */
  loadSave() {
    const j = readSave();
    if (!j) return false;
    this.reloadIntoStoredSave();
    return true;
  }
  /** The game as save text. */
  exportSave() {
    return JSON.stringify(this.snapshot());
  }
  /**
   * Store a save text the player brought and reload into it; a refused text changes nothing. The
   * player's settings never come from a save.
   */
  importSave(json: string): { ok: true } | { ok: false; error: SaveRefusal } {
    const read = importSaveText(json);
    if (!read.ok) return read;
    this.reloadIntoStoredSave();
    return { ok: true };
  }
  /**
   * The stored save was just replaced: reload straight into it, as Continue does. The running game
   * must not save over it on its way out, neither in the unload handler nor in a frame of the
   * minute autosave that runs while the page reloads.
   */
  private reloadIntoStoredSave() {
    this.keepStoredSave = true;
    this.loop.stop();
    // nothing of the game being left stays up, nor opens while the page reloads
    this.tooltip.stack.closeAll();
    setIntentAndReload({ action: 'continue' });
  }
  /** Clear the stored game and play a level. */
  playLevel(id: string) {
    clearSave();
    setTestingLevel(null);
    setIntentAndReload({ action: 'play', levelId: id });
  }
  editLevel(id: string) {
    setIntentAndReload({ action: 'edit', levelId: id });
  }
  /** Open the editor on a new level, blank or generated from a seed text. */
  newLevel(size: number, generated: boolean, seedText: string) {
    setIntentAndReload({
      action: 'edit',
      levelId: null,
      blank: !generated,
      size,
      seed: this.parseSeed(seedText),
    });
  }
  deleteLevel(id: string) {
    dropLevel(id);
  }
  /** Store a level from its text; false when the text is not a level. */
  importLevel(json: string) {
    try {
      const l = JSON.parse(json) as LevelRecord;
      if (!isLevel(l)) return false;
      // false when storage would not keep it, as when the text is no level
      return saveLevel(l);
    } catch {
      return false;
    }
  }
  /** Leave a play-test for the editor on the level being tested. */
  backToEditor() {
    const id = testingLevel();
    setTestingLevel(null);
    if (id) setIntentAndReload({ action: 'edit', levelId: id });
  }
  reloadToMenu() {
    setIntentAndReload({ action: 'menu' });
  }
  /**
   * The debug panel's Regenerate: a new game on its seed text (a number, other text hashed, empty
   * a random seed) in the running game's production chain. The new game replaces the stored one,
   * so the running game is not written back on its way out, as in `reloadIntoStoredSave`.
   */
  regenerate(seedText: string) {
    this.keepStoredSave = true;
    this.loop.stop();
    setIntentAndReload({
      action: 'new',
      seed: this.parseSeed(seedText),
      supply: this.supply,
      mode: this.difficulty,
    });
  }

  // ---------------------------------------------------------------- editor
  enterEditor(level: LevelData) {
    this.mode = 'editor';
    this.builder.openingHarvest = 0;
    document.body.classList.add('editor');
    this.builder.free = true;
    this.stores.market = null;
    this.regions.applyTier(99);
    this.world.rebuildFog();
    this.overview.rebuildRegions();
    this.minimap.rebuildBase();
    this.clock.setSpeed(0);
    this.clock.time = daySeconds() * 0.5; // edit in daylight
    this.hud.setEditor(true);
    this.toolbar.setEditor(true);
    this.toolbar.refresh();
    this.placeLevelContent(level);
    const editor = new Editor(this.map, this.builder, this.world, level);
    editor.follow(this.commands);
    this.editor = editor;
    this.build.editor = editor;
    this.editorPanel = this.makeEditorPanel(editor);
    this.uiRoot.append(this.editorPanel.root);
    this.toasts.push(STR.editor.hint, 'info');
  }

  /** The level editor's panel, wired to this game. */
  private makeEditorPanel(editor: Editor): EditorPanel {
    return new EditorPanel(editor, {
      save: () => {
        if (editor.save()) this.toasts.push(STR.editor.saved(editor.level.name), 'good');
        else this.toasts.push(STR.editor.saveFailed, 'warn');
      },
      saveAs: async () => {
        // the in-game dialog: a browser prompt() stalls the loop and then lurches to catch up
        const name = await this.namePrompt.ask(
          STR.editor.saveAs,
          STR.editor.newName,
          editor.level.name,
          40,
        );
        if (name && editor.saveAs(name.trim().slice(0, 40))) {
          this.toasts.push(STR.editor.saved(editor.level.name), 'good');
          this.editorPanel?.render();
        }
      },
      playTest: async () => {
        if (!(await confirmReplaceSave(this.namePrompt))) return;
        if (!editor.save()) {
          this.toasts.push(STR.editor.saveFailed, 'warn');
          return;
        }
        clearSave();
        setTestingLevel(editor.level.id);
        setIntentAndReload({ action: 'play', levelId: editor.level.id, testing: true });
      },
      exit: async () => {
        const leave =
          !editor.dirty ||
          (await this.namePrompt.confirm(STR.editor.unsavedTitle, STR.editor.unsaved, {
            yes: STR.prompt.leave,
            danger: true,
          }));
        if (leave) setIntentAndReload({ action: 'menu' });
      },
      exportJson: () => JSON.stringify(editor.collect()),
      importJson: (json) =>
        importOver(editor, this.namePrompt, json, (l) => {
          saveLevel(l);
          setIntentAndReload({ action: 'edit', levelId: l.id });
        }),
      fill: (t) => void fillAsked(editor, this.namePrompt, t),
      regenerate: async () => {
        // an empty seed is a random one, so it is an answer here
        const v = await this.namePrompt.ask(
          STR.editor.regenerate,
          STR.settings.seedPlaceholder,
          String(this.map.seed),
          200,
          true,
        );
        if (v === null) return;
        const seed = this.parseSeed(v);
        const fresh = generateMapForEditor(
          seed,
          {
            w: this.map.w,
            h: this.map.h,
            waterLevel: rules.waterLevel,
            hillLevel: rules.hillLevel,
            rockLevel: rules.rockLevel,
            forestDensity: rules.forestDensity,
          },
          this.supply,
        );
        // the whole new map is one step, taken back like a filled one
        editor.asStep(STR.history.regenerated, editor.all(), () => {
          editor.fillAll(TerrainEnum.Grass);
          this.map.terrain.set(fresh.terrain);
          this.map.variant.set(fresh.variant);
          this.map.biome.set(fresh.biome);
          this.map.seed = seed;
          decorateProps(this.map, seed);
          placeOilFields(this.map, seed, this.supply);
          for (let y = 0; y < this.map.h; y++)
            for (let x = 0; x < this.map.w; x++) this.world.retile(x, y);
        });
        editor.dirty = true;
      },
    });
  }

  /**
   * Build the game: the renderer, the pictures, the map and everything on it. `onProgress` hears
   * how far each boot stage has got (`src/engine/boot.ts`) and is awaited at each stage's end, so
   * a loading screen can paint its bar before the next stage holds the thread.
   */
  async init(onProgress?: BootProgressHook) {
    extensions.add(CullerPlugin);
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.app = new Application();
    await this.app.init({
      canvas,
      resizeTo: window,
      background: '#0b1b2a',
      antialias: false,
      roundPixels: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      preference: 'webgl',
    });
    // Scene-graph inspector for the PixiJS browser extension. The dynamic import sits inside a
    // dev-only branch, so the production bundle never pulls it in.
    if (import.meta.env.DEV)
      void import('@pixi/devtools').then((d) => d.initDevtools({ app: this.app }));
    canvas.tabIndex = 0;
    this.input = new Input(canvas);
    const iron = new IronTone(this.app.renderer);
    this.coat = new SeasonCoat(this.app.renderer);
    this.coat.onTurn = (season) => iron.turn(season === 'winter');
    this.atlas.tone = (page, source, frames) =>
      isStockPage(page) ? iron.tone(page, source) : this.coat.page(page, source, frames);
    if (
      this.app.renderer.type === RendererType.WEBGL &&
      canCutLevels(this.app.renderer as WebGLRenderer, Texture.EMPTY.source)
    ) {
      const vehicles = new VehicleTextures(this.app.renderer as WebGLRenderer);
      this.vehicleTextures = vehicles;
      this.atlas.pager = vehicles;
      const bitmaps = new BitmapSheets(this.app.renderer as WebGLRenderer);
      if (await bitmaps.matchesElement().catch(() => false)) vehicles.bitmaps = bitmaps;
      iron.defer = (target, draw, lost) => vehicles.defer(target, draw, lost);
    }
    await this.atlas.load(
      ATLAS_GROUPS,
      (settled, total) => void onProgress?.('pictures', settled / total),
    );
    await onProgress?.('pictures', 1);

    if (this.spec.kind === 'level') this.map = mapFromLevel(this.spec.level, this.supply);
    else {
      // a generated world's stored ground, the chunks it lacks generated with its chain and stored
      this.ground = groundOf(this.spec, generatorOf(this.supply));
      this.map = this.ground.map;
    }
    const edits = restoreGround(this.map, this.saved ?? {});
    await onProgress?.('map', 1);
    // a level's land is as its author drew it; a generated world starts on nine chunks
    this.regions = new RegionState(this.map, this.spec.kind === 'level' ? 0 : START_RING);
    this.camera.setMapSize(this.map.w, this.map.h);
    this.camera.viewW = this.app.screen.width;
    this.camera.viewH = this.app.screen.height;
    const c = tileToWorld(this.map.w / 2, this.map.h / 2);
    this.camera.centerOn(c.x, c.y);

    this.track = new TrackGraph(this.map.w, this.map.h);
    const underground = Underground.fromJSON(this.saved?.underground, this.map.w, this.map.h);
    this.builder = new Builder(
      this.map,
      this.regions,
      this.track,
      this.economy,
      this.stores,
      undefined,
      underground,
    );
    this.builder.terrainEdits = edits;
    this.dugSeen = underground.version;
    this.towns = new TownRegistry(this.builder);
    this.stores.attach({ builder: this.builder, towns: this.towns });
    this.stores.market = {
      buys: (id) => this.trade.buysShort(id),
      buy: (id, n) => this.trade.buyShort(id, n, this.economy),
    };
    // Hard: what the player places goes up as a construction site (the editor never makes one)
    this.builder.sitesOn = gameMode() === 'hard';
    this.houses = new HouseRegistry(this.builder, this.towns);
    this.towns.residentsAt = (x, y) => this.houses.residentsAt(x, y);
    this.towns.worksStoreOf = (b) => this.stores.worksStore(b);
    this.houses.onMessage = (m, k) => this.toasts.push(m, k);
    // a house is turned the way its decor piece was placed
    this.houses.onChanged = (h) =>
      this.world.setStructure(
        `decor:${h.x},${h.y}`,
        h.x,
        h.y,
        structureFrame(this.atlas, this.houses.frame(h), this.builder.decorAt(h.x, h.y)?.rot ?? 0),
        20,
      );
    this.builder.onIndustryPlaced = (x, y) => this.houses.industryPlaced(x, y);
    this.council = new TownCouncil(this.builder, this.houses, this.towns, this.seed);
    this.council.trainAt = (s) => !!this.fleet.trainAt(s);
    this.council.onRank = (t, rank) => this.onTownRank(t, rank);
    this.power = new PowerGrid(this.map);
    this.catenary = new Catenary(this.map);
    this.builder.catenary = this.catenary;
    this.houses.powered = (x, y) => this.power.isPowered(x, y) || this.catenary.inReach(x, y);
    this.builder.onSupplyChanged = (x, y) => this.onSupplyChanged(x, y);
    this.stores.onMessage = (m, k) => this.toasts.push(m, k);
    this.builder.onBuildingChanged = (b, removed) => this.onBuildingChanged(b, removed);
    this.builder.onTrackChanged = (x, y) => this.onTrackChanged(x, y);
    this.builder.groundCheck = (x, y, need) => groundAllowsOn(this.map, x, y, need);
    this.builder.busy = (x, y) => this.fleet.occupied(x, y, -1);
    this.builder.onStationChanged = (s, removed) => this.onStationChanged(s, removed);
    this.builder.underSea = (x, y) => tileUnderSea(x, y, this.map.w, this.map.h);
    this.builder.onDecorChanged = (d, removed) => this.onDecorChanged(d, removed);
    this.builder.onStationOrphaned = (s, orphaned) => this.onStationOrphaned(s, orphaned);
    this.builder.onUpgraded = (e) => this.onUpgraded(e);
    this.houses.onUpgraded = (e) => this.onUpgraded(e);
    this.builder.onReclassed = (tiles, dir) => this.onReclassed(tiles, dir);
    this.weather = new Weather(new Rng(this.seed ^ 0x77ea));
    this.events = new EventSystem(this.seed);
    this.situations = new SituationSystem(this.seed);
    this.situations.setWidth(this.map.w);
    this.situationWindow = new SituationWindow({
      rows: () =>
        this.situations.running.flatMap((run) => {
          const def = this.situations.def(run.id);
          const pays = (cost: number) => payable(cost, this.economy.money);
          return def ? [situationRow(run, def, this.clock.days, this.economy.tier, pays)] : [];
        }),
      def: (id) => this.situations.def(id),
      results: () =>
        this.situations.results.flatMap((r) => {
          const def = this.situations.def(r.id);
          return def ? [situationResult(def, r.outcome, this.economy.tier)] : [];
        }),
      switchTo: (uid, id) => this.situations.switchApproach(uid, id, this.situationEnv()),
      goThere: (uid) => {
        const run = this.situations.running.find((r) => r.uid === uid);
        this.screens.close();
        if (run) this.lookAtTile(run.place.focus);
      },
      open: () => this.screens.open(this.situationWindow),
    });
    this.eventPopup = new EventPopup(
      (id) => this.eventDesk.pick(id),
      (cost) => payable(cost, this.economy.money),
    );
    this.eventDesk = new EventDesk({
      next: () => this.nextDeskItem(),
      muted: () => !alertOn(this.settings.alerts, 'event', 'popup'),
      free: () =>
        this.mode === 'play' &&
        performance.now() / 1000 >= this.momentUntil &&
        !this.menuOpen &&
        !this.screens.current &&
        !this.namePrompt.open &&
        !document.getElementById('loading-screen'),
      clock: this.clock,
      hide: () => {
        if (this.screens.current === this.eventPopup) this.screens.close();
      },
    });
    this.landmarks = new LandmarkRegistry({
      clock: this.clock,
      economy: this.economy,
      stores: this.stores,
      windLevel: () => this.weather.wind.level,
    });
    this.builder.landmarks = this.landmarks;
    this.landmarks.onEffectsChanged = () => this.builder.refreshStationBoosts();
    this.landmarks.onEvent = (e) => {
      this.world.setLandmarks(this.landmarks.items);
      this.overhead?.refresh();
      this.onLandmarkEvent?.(e);
    };
    this.economy.onMessage = (m, k) => {
      this.toasts.push(m, k);
      // a purchase the money would not cover: a soft double ping, never an alarm
      if (k === 'warn' && m === STR.build.funds) sfx('ui.lowfunds');
    };
    this.economy.onAgeUp = (t) => this.onAgeUp(t);
    this.economy.onBankrupt = () => {
      sfx('game.bankrupt');
      this.ui.showBankrupt();
    };
    this.economy.onAgeReady = (t) => this.onAgeReady(t);
    // what the game lays by itself (the start depot) is paid for in silence and shows no number
    this.economy.onGain = (e) => {
      if (!audio.silent) this.moneyFeed.add(e, this.moneyClock);
    };
    this.economy.onSpend = (e) => {
      if (!audio.silent) this.moneyFeed.add(e, this.moneyClock);
    };
    this.inventory.seedStarter(0);
    this.fleet = new Fleet(this.track, this.builder, this.map, this.inventory, this.economy);
    this.fleet.powered = (x, y) => this.catenary.isLive(x, y);
    this.fleet.onGrid = (x, y) => this.power.isPowered(x, y);
    this.fleet.supplyAt = (x, y) => this.catenary.supplyAt(x, y);
    this.fleet.gridFactor = (x, y) => this.catenary.loadFactor(x, y);
    this.fleet.gridDraw = (x, y, u) => this.catenary.addDraw(x, y, u);
    this.fleet.gridBegin = () => this.catenary.beginTick();
    this.fleet.signals.level = this.settings.signalling ?? 'auto';
    this.fleet.onArrive = (t, s) => {
      this.houses.arrival(s, this.clock.time);
      this.landmarks.onArrive(s);
      this.noteArrival(t, s);
    };
    this.fleet.junctions.onAlert = (a) =>
      this.notices.push(
        {
          key: `j${a.id}`,
          kind: a.kind,
          type: 'jam',
          text: STR.notice.junction(
            STR.notice.junctionLevel[a.level] ?? a.level,
            a.x,
            a.y,
            a.stats.trainCount,
            Math.round(a.stats.totalWait),
          ),
          target: { kind: 'junction', id: a.id, x: a.x, y: a.y, tiles: a.tiles },
        },
        120,
      );
    this.fleet.junctions.onClear = (id) => this.notices.drop(`j${id}`);
    this.builder.wear.onFirst = (kind, x, y) => this.onFirstWear(kind, x, y);
    this.fleet.onFlow = (x, y, r, d) => this.floaters.spawn(x, y, r, d, cargoName(r).toLowerCase());
    this.fleet.onPassengers = (st, n, b) =>
      b ? this.people.board(st, n) : this.people.alight(st, n);
    this.people = new PeopleSim(this.map, this.builder);
    this.builder.onCourier = (from, to) => this.people.courier(from, to);
    this.contracts = new ContractBoard(new Rng(this.seed ^ 0x5eed), this.builder, this.economy);
    this.crafting = new Crafting(new Rng(this.seed ^ 0xc4af7), this.inventory, this.economy);
    this.crafting.grantFromInventory();
    this.trainLoop = new TrainLoop(this, () => this.clock.time);
    if (this.mode === 'play') this.builder.openingHarvest = OPENING_HARVEST;
    // landmarks are credited first, then research; contracts see only what they leave
    this.research = new Research({
      seed: () => this.seed,
      tier: () => this.economy.tier,
      residents: () => this.houses.residentsTotal(),
      buildings: () => this.builder.buildings.values(),
    });
    // a new game starts with none, whatever the one before it knew; a save brings its own
    this.research.load();
    this.research.onDone = (e) => {
      // what is kept of a rule and not asked for each time: bridge capacities, power, the harvest
      this.builder.refreshResearch();
      this.applySeason(true);
      this.toasts.push(researchDoneLine(e), 'good');
    };
    this.fleet.landmarkWants = (s, c) => this.landmarks.wants(s, c) + this.research.wants(s, c);
    this.fleet.landmarkCredit = (e) => {
      const n = this.landmarks.credit(e);
      return n + (e.amount - n > 1e-6 ? this.research.credit({ ...e, amount: e.amount - n }) : 0);
    };
    this.fleet.onStored = (e) => this.noteDelivery(e);
    this.fleet.onDelivery = (e) => this.contracts.onDelivery(e);
    this.contractJobs = new ContractDispatcher(
      this.fleet,
      this.contracts,
      this.builder,
      this.track,
      this.notices,
    );
    this.contracts.onEvent = (e) => {
      this.contractJobs.onEvent(e);
      if (e.kind === 'offered') {
        const policy = contractPolicyFor(this.settings, e.contract.rarity);
        // an auto-accept never takes an offer whose fine the money does not cover: it asks
        const taken = answerOffer(this.contracts, e.contract, policy, this.clock.time);
        if (taken === 'asked') sfx('contract.offer');
      }
      const dest = this.builder.stationById(e.contract.destId);
      if (e.kind === 'completed') {
        this.notices.push({
          key: `contract:${e.contract.id}:done`,
          kind: 'info',
          type: 'done',
          text: STR.notice.contractDone(contractTitle(e.contract.name)),
          // what was actually paid (the total with its bonuses), and how it was made up
          toast: STR.contracts.completedPaid(
            contractTitle(e.contract.name),
            paidLine(paidOf(e.contract, e.parts)),
          ),
          target: dest ? { kind: 'tile', x: dest.x, y: dest.y } : null,
        });
        // the payout is one moment: its fanfare, no delivery chime under it, no event over it
        audio.holdDelivery(PAYOUT_MOMENT_MS);
        this.holdMoment();
        sfx('contract.done');
        if (this.contracts.stats.completed <= 1) this.queueStinger(2);
        else if (this.contracts.stats.completed === 5) this.queueStinger(9);
        this.sayContractEnd(e.contract, false, paidOf(e.contract, e.parts));
      } else if (e.kind === 'cancelled') {
        const fee = this.contracts.cancelFine(e.contract);
        const name = contractTitle(e.contract.name);
        // the fee actually charged (none on Easy), and the streak it ended
        const said =
          fee > 0
            ? STR.contracts.cancelledMsg(name, moneyRich(fee))
            : STR.contracts.cancelledFree(name);
        const lost = streakLostLine(e.lostStreak);
        this.toasts.push(lost ? `${said}. ${lost}` : said, 'warn');
      } else if (e.kind === 'failed') {
        const lost = streakLostLine(e.lostStreak);
        const name = contractTitle(e.contract.name);
        const fine = this.contracts.failFine(e.contract);
        // the fine actually charged (none on Easy), and the streak it ended
        const said =
          fine > 0
            ? STR.contracts.failedMsg(name, moneyRich(fine))
            : STR.contracts.failedFree(name);
        this.notices.push(
          {
            key: `contract:${e.contract.id}`,
            kind: 'bad',
            type: 'ctfail',
            text: STR.notice.contractFailed(name),
            toast: lost ? `${said}. ${lost}` : said,
            target: dest ? { kind: 'tile', x: dest.x, y: dest.y } : null,
          },
          60,
        );
        this.lastFailedContract = contractTitle(e.contract.name);
        sfx('contract.fail');
        this.sayContractEnd(e.contract, true);
      } else if (e.kind === 'accepted') sfx('contract.accept');
    };

    this.world = new WorldRenderer(this.atlas, this.map, this.regions);
    this.world.iceLife.homes = () => this.houses.houses.values();
    this.world.tugAt = (h) =>
      this.builder.stations.some((s) => s.x === h.x && s.y === h.y && s.level >= TUG_LEVEL);
    this.world.surfaces.coat = (key, f, copied) => this.coat.picture(key, f, copied);
    // before any structure is placed: nothing seats them again if it comes later
    this.world.underground = this.builder.underground;
    await this.world.loadBridgeSurfaces();
    this.world.onBridgeStyle = () => this.refreshBridges();
    // worn track shows its wear as it is drawn, and again when its state changes
    this.world.network = this.track;
    this.world.builtOn = (x, y) =>
      !!this.builder.buildingAt(x, y) ||
      !!this.builder.decorAt(x, y) ||
      !!this.builder.stationAt(x, y);
    this.world.trackWearAt = (i) => {
      const p = this.track.get(i % this.map.w, Math.floor(i / this.map.w));
      return p ? stateOf(p) : 'healthy';
    };
    this.world.wornTrackGroups = wornTrackGroups;
    this.world.trackCoat = (key, f) => this.coat.track(key, f);
    this.world.joinTrackGroup = joinTrackGroup;
    this.atlas.upload = (source) => {
      this.app.renderer.texture.initSource(source);
      return nextFrame();
    };
    this.builder.wear.onChange = (tiles) => this.world.wearChanged(tiles);
    this.world.occupied = (x, y) =>
      !!(
        this.builder.stationAt(x, y) ||
        this.builder.buildingAt(x, y) ||
        this.builder.decorAt(x, y) ||
        this.builder.jettyAt(x, y)
      );
    // the terrain dressing is drawn round the places the player has built (picture only)
    this.world.dressingSites = () =>
      dressingSites(
        {
          stations: this.builder.stations,
          decor: this.builder.decor.values(),
          house: (x, y) => this.houses.at(x, y),
          rail: (x, y) => this.builder.track.has(x, y),
        },
        this.map,
      );
    this.world.roadAt = (x, y) => this.builder.roads.has(x, y);
    // an undo gave the tile its props back; what stands on it keeps them out of sight
    this.builder.onPropsBack = (x, y) => {
      if (!this.world.occupied(x, y)) this.world.rebuildProps(x, y);
    };
    this.builder.onRoadChanged = (x, y) => {
      // the guideway rises over a road that crosses it
      if (this.track.get(x, y)?.cls === 'maglev') this.railsDirty = true;
      this.world.roadChanged(x, y);
      this.restringIfUnderGantry([{ x, y }]);
      this.overhead?.refresh();
      // a road on a platform changes its span, and its neighbours' (#496); refreshed once a frame
      if (bridgeTilesTouched((nx, ny) => !!this.builder.bridgeAt(nx, ny), x, y))
        this.bridgesDirty = true;
    };
    this.builder.onGroundChanged = (changes) => this.onGroundChanged(changes);
    this.world.harvest.canStand = (x, y, id, rot) => this.builder.checkStation(x, y, id, rot).ok;
    this.overview = new OverviewRenderer(this.map, this.regions, this.overviewSource, {
      ground: (x, y) => this.world.surfacePoint(x, y),
      rail: (x, y) => {
        const p = tileToWorld(x, y);
        return { x: p.x, y: p.y + this.world.railAt(x, y).dz };
      },
    });
    this.overview.atlas = this.atlas;
    this.overview.sign = (kind) => buildIconSvg(MAP_SIGN[kind], 24);
    this.overview.goodName = (id) => (rateLabel(id) ?? id).slice(0, 4);
    this.world.setLandmarks(this.landmarks.items);
    this.overview.root.visible = false;
    const cur = this.atlas.get('terrain/cursor');
    this.cursor = new Sprite(cur.texture);
    this.cursor.anchor.set(cur.anchorX, cur.anchorY);
    this.world.overlay.addChild(this.cursor);
    this.rain = new Skyfall();
    this.storm = new Storm();
    this.fog = new Fog(this.atlas);
    this.world.layNight(this.dayNight.overlay);
    this.dayNight.setWorld(this.map.w, this.map.h, WorldRenderer.BORDER);
    this.fog.setWorld(this.map.w, this.map.h, WorldRenderer.BORDER);
    this.rain.setWorld(this.map.w, this.map.h);
    this.startEdgeStrip();
    this.valleyMist = new ValleyMist(this.map);
    this.world.overlay.addChild(this.valleyMist.root, this.fog.patches);
    this.app.stage.addChild(
      this.world.root,
      this.storm.shade,
      this.fog.haze,
      this.rain.root,
      this.storm.flash,
      this.overview.root,
    );
    this.glows = new Glows(
      this.atlas,
      this.world.objects,
      (x, y) => this.world.surfacePoint(x, y),
      (x, y, axis, of) =>
        of ? this.world.railFrom(of, x, y, axis) : this.world.railAt(x, y, axis).dz,
      (x, y, of, axis) => this.world.depthOver(x, y, of, axis),
    );
    this.groundLights = new GroundLights(
      this.atlas,
      this.world.lights,
      (x, y) => this.world.surfacePoint(x, y),
      (x, y) => inBounds(this.map, x, y),
    );
    this.smoke = new Smoke(
      this.atlas,
      this.world.objects,
      (x, y, of) => (of ? this.world.railFrom(of, x, y) : this.world.railAt(x, y).dz),
      (x, y, of) => this.world.depthOver(x, y, of),
    );
    this.floaters = new Floaters(this.atlas, this.world.overlay, (x, y) =>
      this.world.surfacePoint(x, y),
    );
    // a works in a room inside a mountain carries its marks down there with it
    const worksPoint = (x: number, y: number) =>
      this.builder.buildingAt(Math.round(x), Math.round(y))
        ? this.world.worksPoint(x, y)
        : this.world.surfacePoint(x, y);
    this.halos = new Halos(this.atlas, this.world.overlay, worksPoint);
    this.workBars = new WorkBars(this.world.overlay, worksPoint);
    // over all that stands and under the cursors and ghosts; its own layer, so no chunk cull hides it
    const xrayLayer = new Container();
    this.world.root.addChildAt(xrayLayer, this.world.root.getChildIndex(this.world.overlay));
    this.trackXray = new TrackXray(this.world.root, this.world.track, xrayLayer);
    this.situationBadges = new SituationBadges(this.world.overlay, (x, y) =>
      this.world.surfacePoint(x, y),
    );
    this.situationBadges.onPick = () => this.openSituations();
    this.powerLines = new PowerLines(
      this.world.objects,
      (n) => {
        const p = this.world.surfacePoint(n.x, n.y);
        if (n.plant || n.battery || n.pylon) return p;
        const off = this.powerLines.nudge(n.x, n.y);
        return { x: p.x + poleShift(n.x, n.y) + off.x, y: p.y + off.y };
      },
      this.postAtlas,
    );
    this.powerLines.onTrack = (x, y) => !!this.track.get(x, y);
    this.powerLines.plantPicture = (n) => {
      const s = this.world.getStructure(`building:${n.x},${n.y}`),
        b = this.builder.buildingAt(n.x, n.y);
      if (!s || !b) return null;
      const { frame } = buildingPicture(this.atlas, b);
      return { frame, x: s.x, y: s.y, k: Math.abs(s.scale.x) };
    };
    this.powerLines.follow(() =>
      [...this.builder.decor.values()].filter((d) => HouseRegistry.isHouse(d)),
    );
    this.goalMarks = new GoalMarksLayer(
      this.world.overlay,
      this.atlas,
      (x, y) => this.world.surfacePoint(x, y),
      buildingHeight,
    );
    this.applySeason(true);
    this.applySettings();
    this.overhead = new OverheadLines(this.world.objects, this.postAtlas);
    this.overhead.view = () => this.camera.viewRect();
    this.overhead.ground = this.world.trainShade;
    this.overhead.buildings = () => this.builtPictures();
    this.powerLines.shade = this.world.trainShade;
    this.powerLines.bed = (x, y) => onBed(this.track, x, y);
    this.powerLines.free = (x, y) =>
      inBounds(this.map, x, y) &&
      terrainAt(this.map, x, y) !== Terrain.Water &&
      !this.track.has(x, y) &&
      !this.builder.roads.has(x, y) &&
      !this.builder.stationAt(x, y) &&
      !this.builder.buildingAt(x, y) &&
      !this.builder.decorAt(x, y);
    this.powerLines.view = () => this.camera.viewRect();
    this.overhead.follow(() => ({
      track: this.track,
      wired: this.catenary.entries(),
      live: (x, y) => this.catenary.isLive(x, y),
      shed: (x, y) => {
        const def = this.builder.stationAt(x, y)?.def;
        if (def?.depot !== true || def.trackRows) return false;
        return def.long ? LONG_SHED_WALL : SHED_WALL;
      },
      cap: (x, y) => this.builtBefore(x, y),
      floor: (x, y) => this.builtBehind(x, y),
      rail: (x, y, level = 0) => this.world.railOn(x, y, level),
      stretch: (x, y, level) => this.world.stretchHold(x, y, level),
      under: (x, y, level) => this.world.bridgeOver(x, y, level),
      tunnel: (x, y) => this.world.underHill(x, y),
      poles: this.powerLines.crossings(),
      wires: this.powerLines.wireLines(),
      ground: (x, y) => {
        const { builder } = this;
        if (builder.roads.has(x, y) || builder.stationAt(x, y) || builder.jettyAt(x, y))
          return 'hard';
        if (this.landmarks.occupies(x, y)) return 'hard';
        const b = this.builder.buildingAt(x, y);
        if ((b && !buildingDef(b.id).bridge) || this.builder.decorAt(x, y)) return 'hard';
        return inBounds(this.map, x, y) && terrainAt(this.map, x, y) === Terrain.Water
          ? 'water'
          : null;
      },
    }));
    // a guideway stops where it has a port and neither guideway nor its depot is beyond
    this.world.guidewayEnds = (x, y) => {
      const piece = this.track.get(x, y);
      if (!carriesBeam(piece)) return [];
      return [...new Set(piece!.links.flat())].filter(
        (d) =>
          portClass(piece!, d) === 'maglev' &&
          !this.track.connected(x, y, d) &&
          !this.builder.stationAt(x + DIR_DX[d], y + DIR_DY[d])?.def.depot,
      );
    };
    // no telegraph pole stands beside a wired line
    this.world.wired = (x, y) => {
      const kind = this.catenary.supplyAt(x, y);
      return kind === 'catenary' || kind === 'hv_catenary';
    };
    this.world.wireGhost = (tiles, kind) =>
      this.overhead.ghost(this.world.overlay, kind === 'third_rail' ? [] : tiles, kind);
    this.trainRenderer = new TrainRenderer(this.atlas, this.world.objects, (x, y, axis) => {
      const rail = this.world.railAt(x, y, axis),
        up = this.beamUp(!!this.trainRenderer?.onGuideway, x, y);
      return up ? { ...rail, dz: rail.dz - up } : rail;
    });
    // a shadow on a bridge stays on its deck; under the ground no light throws one
    const shadows = new TrainShadows(
      (x, y) =>
        this.world.deckLift(Math.round(x), Math.round(y)) > 1 ||
        this.world.onHighRamp(Math.round(x), Math.round(y)),
    );
    this.world.trainShade.addChild(shadows.mesh);
    this.trainRenderer.shadows = shadows;
    this.trainRenderer.textures = this.vehicleTextures;
    this.trainRenderer.setOverhead(this.overhead, () => this.season === 'winter');
    this.trainRenderer.shadeless = (x, y) => {
      const piece = this.track.get(Math.round(x), Math.round(y));
      return (this.trainRenderer.onGuideway && carriesBeam(piece)) || this.world.underHill(x, y);
    };
    // vehicles still inside an engine shed are hidden until they roll out; a car under the ground
    // is the portals' to hide (`TunnelPortals.dress`), as only they know what shows at a mouth
    // a shed hides what stands in it; a platform station beside its line (`trackRows`) is open
    this.trainRenderer.hideAt = (x, y) => {
      const def = this.builder.stationAt(x, y)?.def;
      return def?.depot === true && !def.trackRows;
    };
    // a car still on the virtual run behind a depot's gate stands where no track is; an open
    // platform depot does not hide it, so it is not drawn until it reaches the line (#899). A tile
    // inside a curve's or switch's block counts as track: a long body's centre can cut its corner
    this.trainRenderer.trackAt = (x, y) => {
      if (this.track.get(x, y)) return true;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!this.track.get(x + dx, y + dy)?.unit) continue;
          const tiles = this.track.unitTiles(x + dx, y + dy);
          let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
          for (const t of tiles) {
            x0 = Math.min(x0, t.x);
            y0 = Math.min(y0, t.y);
            x1 = Math.max(x1, t.x);
            y1 = Math.max(y1, t.y);
          }
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true;
        }
      return false;
    };
    this.peopleRenderer = new PeopleRenderer(this.atlas, this.world.objects, (x, y) =>
      this.world.elevationOf(x, y),
    );

    this.build = new BuildController(this.input, this.builder, this.world, (at) =>
      this.tileUnderMouse(at),
    );
    this.build.forGoal = () => !!this.trainLoop.goal;
    this.commands = new Commands({
      fleet: this.fleet,
      builder: this.builder,
      economy: this.economy,
      trade: this.trade,
      inventory: this.inventory,
      towns: this.towns,
      houses: this.houses,
      council: this.council,
      contracts: this.contracts,
      contractJobs: this.contractJobs,
      clock: this.clock,
      landmarks: this.landmarks,
      research: this.research,
    });
    this.build.act = (fn, stroke) => this.commands.act(fn, stroke);
    // every removal says what went, what came back and where, and that Ctrl+Z undoes it
    this.build.onTip = (text) => this.toasts.push(text, 'info');
    this.build.onRemoved = (refund, store) => {
      const what = this.commands.history.undoLabel ?? STR.history.removedThing;
      this.toasts.push(removedTip(this.builder.free, what, refund, store), 'info');
    };
    // Start moves a stage without an event, and Cancel goes back to one the world already drew, so
    // the world is redrawn after all three commands
    for (const name of ['startLandmark', 'salvageLandmark', 'cancelLandmark'] as const) {
      const run = this.commands[name].bind(this.commands) as (
        id: number,
        pick?: string,
      ) => LandmarkResult;
      this.commands[name] = (id: number, pick?: string) => {
        const r = run(id, pick);
        this.world.setLandmarks(this.landmarks.items);
        return r;
      };
    }
    // every panel, screen and menu, wired to this game; it also sets the build controller's
    // selection and status callbacks
    this.ui = this.buildUi();
    this.uiRoot.append(this.situationWindow.chips);
    // Watched once the toast layer is on the page, so the toast gets its full time. Failed is final
    // and replayed to a late watcher, so this toasts once, even for a failure during init.
    this.world.landscape.watchStatus((s) => {
      if (s.state === 'failed') this.toasts.push(STR.debug.landscapeLost, 'warn');
    });
    this.fleet.waitingAt = (id) => this.people.waitingAt(id).length;
    this.fleet.contractDest = (cargo, origin) => {
      const c = this.contracts.active.find((k) => k.cargo === cargo && k.originId === origin);
      return c ? c.destId : null;
    };
    this.loop = new GameLoop(
      SIM_HZ,
      (dt) => this.update(dt),
      (a, dt) => this.render(a, dt),
      (err, phase) => this.frameError(err, phase),
    );
    this.loop.start();
    window.addEventListener('beforeunload', (e) => onLeave(e, () => this.saveOnLeave()));
    await onProgress?.('renderer', 1);
  }

  // ---------------------------------------------------------------- the language
  /**
   * Every panel, screen and menu, built against this game. Given the UI it replaces (a change of
   * language), the new one stands in the old one's places and takes over what the player had up.
   */
  private buildUi(from?: PlayUi): PlayUi {
    const domains: PlayUiDomains = {
      clock: this.clock,
      economy: this.economy,
      inventory: this.inventory,
      fleet: this.fleet,
      builder: this.builder,
      contracts: this.contracts,
      crafting: this.crafting,
      trainLoop: this.trainLoop,
      trade: this.trade,
      towns: this.towns,
      houses: this.houses,
      council: this.council,
      power: this.power,
      research: this.research,
      notices: this.notices,
      atlas: this.atlas,
      map: this.map,
      regions: this.regions,
      camera: this.camera,
      settings: this.settings,
      toasts: this.toasts,
      screens: this.screens,
      namePrompt: this.namePrompt,
      commands: this.commands,
      build: this.build,
      tooltip: this.tooltip,
      uiRoot: this.uiRoot,
    };
    const built = trackListeners(() => createPlayUi(this, domains, from, (t) => this.retell(t)));
    this.uiListeners = built.release;
    const toolShown = this.build.onToolChanged;
    this.build.onToolChanged = (t) => {
      toolShown?.(t);
      if (t.kind === 'station' || t.kind === 'building') setTimeout(() => this.frameTrackEnd(), 60);
    };
    return built.value;
  }
  /** takes off the window and document listeners the UI in place put on */
  private uiListeners: (() => void) | null = null;
  /** A text that was said in the other language, said in this one; the empty text stays empty. */
  private retell(text: string): string | null {
    return text === '' ? '' : retranslate(text);
  }

  /**
   * Put the game in another language, in place: the setting is stored (the next page load starts
   * in it), the strings and the content's names change, and every panel, screen and menu is built
   * again against the running game, with what was open still open. The simulation, the clock, the
   * camera and the build tool are not touched. When the browser will not store the setting the
   * language still changes for this page, and the player is told once.
   */
  switchLanguage(to: Language) {
    if (to === language()) return;
    this.settings.language = to;
    this.saveSettings();
    const stored = readSettings().language === to;
    this.applyLanguage(to);
    if (!stored) this.toasts.push(STR.settings.languageHeld, 'warn');
  }
  /** The in-place change itself (`switchLanguage` without the storing). */
  applyLanguage(to: Language) {
    if (!setLanguage(to)) return;
    document.title = STR.title;
    // what stood said in the other language: said again, or gone
    this.toasts.relabel(
      (m) => this.retell(m),
      (label) => this.retell(label) ?? label,
    );
    this.notices.relabel((t) => this.retell(t));
    this.namePrompt.relabel((t) => this.retell(t));
    this.tooltip.stack.closeAll();
    const old = this.ui;
    this.uiListeners?.();
    this.ui = this.buildUi(old);
    old.dispose();
    this.situationWindow.relabel();
    this.syncUi();
    if (this.editor && this.editorPanel) {
      const panel = this.makeEditorPanel(this.editor);
      this.editorPanel.root.replaceWith(panel.root);
      this.editorPanel = panel;
    }
  }
  /** What the game keeps in the panels besides what they are built from, put in the new ones. */
  private syncUi() {
    this.hud.setToggles(this.settings.weather, this.settings.dayNight);
    if (this.mode === 'editor') {
      this.hud.setEditor(true);
      this.toolbar.setEditor(true);
    }
    this.minimap.rebuildBase();
    this.overview.rebuildRegions();
    this.resourceBar.snapMoney();
    this.overviewBanner.classList.toggle('show', this.viewTarget === 1);
    this.toolbar.root.style.display = this.viewTarget === 1 ? 'none' : '';
    this.townPanel.show(this.viewTarget === 1);
    this.updateOverviewBanner();
    this.ui.hud.setHistory(this.commands.history);
  }

  // ---------------------------------------------------------------- settings / save
  applySettings() {
    Object.assign(audio, heardVolumes(this.settings));
    writeSettings(this.settings);
    audio.applyMusic();
    if (this.weather) {
      // off, the rain stops at once; on, the rain in force shows at once, as the weather only eases
      // with the clock, and a paused game would show none
      if (!this.settings.weather) this.weather.visible = 0;
      else if (this.weather.visible === 0) this.weather.visible = this.weather.intensity;
    }
    if (this.world) this.applySeason();
    if (this.world) {
      this.world.buildingLife.enabled = this.settings.buildingLife;
      this.world.ambient.enabled = this.settings.buildingLife;
      this.world.iceLife.enabled = this.settings.buildingLife;
      this.world.wildlife.enabled = this.settings.buildingLife;
      this.world.movingWater = this.settings.movingWater;
      this.world.chunkPreview = !!this.settings.chunkPreview;
    }
    if (this.ui) this.hud.setToggles(this.settings.weather, this.settings.dayNight);
    if (this.fleet) this.fleet.signals.level = this.settings.signalling ?? 'auto';
  }

  /** fields of the loaded save this build does not understand: written back untouched */
  private saveExtra: Record<string, unknown> = {};
  snapshot(): SaveGame {
    return buildSave(
      {
        seed: this.seed,
        clock: { time: this.clock.time, speedIndex: this.clock.speedIndex },
        economy: this.economy.toJSON(),
        track: this.track.tuples(),
        stations: this.builder.stations.map((st) => st.toJSON()),
        trains: this.fleet.trains.map((t) => t.toJSON()),
        contracts: this.contracts.toJSON(),
        trade: this.trade.toJSON(),
        inventory: this.inventory.toJSON(),
        crafting: this.crafting.toJSON(),
        camera: this.savedCamera(),
        lastDay: this.sim.lastDay,
        decor: [...this.builder.decor.values()].map((d) => [d.x, d.y, d.id, d.rot]),
        weather: this.weather.toJSON(),
        events: this.events.toJSON(),
        situations: this.situations.toJSON(this.weather.holdToJSON()),
        world: this.spec,
        supply: supplyMode(),
        mode: gameMode(),
        rules: { ...rules },
        stores: this.stores.toJSON(),
        regions: this.regions.toJSON(),
        seasonOffset: getSeasonOffset(),
        towns: this.towns.toJSON(),
        buildings: [...this.builder.buildings.values()].map(buildingToJSON),
        wires: this.catenary.toJSON(),
        houses: this.houses.toJSON(),
        council: this.council.toJSON(),
        research: this.research.toJSON(),
        people: this.people.toJSON(),
        roads: this.builder.roads.toJSON(),
        bores: this.builder.boresToJSON(),
        landmarks: this.landmarks.toJSON(),
        underground: this.builder.underground.toJSON(),
        groundLevel: groundLevelToJSON(this.map.groundLevel, this.map.w),
        groundTerrain: groundTerrainToJSON(this.builder.terrainEdits, this.map.w),
        wear: this.builder.wear.toJSON(),
      },
      this.saveExtra,
    );
  }

  /**
   * Store the game; says so unless `silent`; false when it was refused: by storage, or because the
   * game holds a broken number (`writeSave`). Nothing is written while the page reloads into a save
   * just stored (`reloadIntoStoredSave`). A silent save is one the player did not ask for, and none
   * is written after a loop error (`autosavePause`); a silent one refused warns once for each
   * reason (a broken number, storage) until some save has gone through.
   */
  save(silent = false) {
    const out = this.writeGame(silent);
    if (!out) return false;
    const broken = this.brokenNumberWarning.note(out.kind);
    const storage = this.storageRefusalWarning.note(out.kind);
    if (!silent) this.saveToast(out, STR.settings.saved);
    else if (broken) this.toasts.push(STR.settings.autosaveBroken, 'warn');
    else if (storage) this.toasts.push(STR.settings.autosaveFailed, 'warn');
    return out.kind === 'stored';
  }
  /** The save on close: 'skipped' when none is due, else whether it was stored (`onLeave`). */
  private saveOnLeave(): LeaveSave {
    // the world under the title at boot is no game: a reload does not store it as one
    if (!(this.settings.autosave && this.mode === 'play' && this.ui.gameInPlay)) return 'skipped';
    const out = this.writeGame(true);
    return out ? out.kind === 'stored' : 'skipped';
  }
  /**
   * Write the game as Continue loads it, saying nothing and feeding no latch: what became of the
   * write, or null when nothing is written now (a reload into a stored save; a write the player
   * did not ask for after a loop error; any write once the game has gone bankrupt).
   */
  private writeGame(implicit: boolean): SaveOutcome | null {
    // a bankrupt game is over: the stored game stays the last good one
    if (this.economy.bankrupt) return null;
    if (this.keepStoredSave) return null;
    if (!this.autosavePause.allows(implicit ? 'implicit' : 'manual')) return null;
    const snap = this.snapshot();
    const out = this.storeSnapshot(snap, writeSave);
    if (out.kind === 'stored') this.savedAt = snap.savedAt;
    return out;
  }
  /** Show what a decision about a write says (`src/engine/saveMessages.ts`). */
  private say(said: Said) {
    for (const t of said.toasts) this.toasts.push(t.text, t.kind);
    for (const n of said.notices)
      this.notices.push(
        { key: n.key, kind: 'warn', type: 'note', text: n.text, target: null },
        n.ttl,
      );
  }

  /**
   * Ground generated on load (a save's first load, a stored chunk that could not be read) need not
   * be what was built on; anything the player built must still stand on ground that allows it. The
   * repair is `repairBuiltTiles`; it changes the map in memory and never a stored chunk's text.
   */
  private fixBuiltTiles(j: SaveGame) {
    // the ramps of the stretches below are track too, and need ground that takes it
    const repairs = repairBuiltTiles(this.map, {
      ...j,
      track: [...j.track, ...boreRampTuples(j.bores)],
    });
    applyTileRepairs(this.map, repairs);
    for (const r of repairs) this.world.retile(r.x, r.y);
  }
  /** Populate a freshly initialised game from a save with the same seed. */
  applySave(j: SaveGame) {
    this.commands.history.clear();
    // the Drill does not carry over a load: the glass goes off with it
    this.build.setTool({ kind: 'none' });
    // content the game no longer defines goes first, before anything looks it up
    const pruned = pruneUnknownContent(j);
    // the mode the stores are loaded under comes first
    setGameMode(j.mode);
    setSupplyMode(j.supply);
    // nothing the game held before the load stays in its stores
    this.stores.clear();
    this.restoringWorld = true;
    this.saveExtra = {};
    for (const [k, v] of Object.entries(j)) if (!KNOWN_SAVE_KEYS.has(k)) this.saveExtra[k] = v;
    if (j.loadedFrom !== undefined) this.warnDeprecated(j);
    if (pruned.dropped.length) this.warnPruned(pruned);
    // the game's own tuning, for this session only: the stored tuning stays as it was
    applyGameRules(j.rules);
    if (j.seasonOffset !== undefined) setSeasonOffset(j.seasonOffset);
    this.clock.time = j.clock.time;
    this.clock.setSpeed(j.clock.speedIndex);
    this.economy.load(j.economy);
    // the record of how the money moved is not saved: it starts again from the load
    this.economy.ledger.restart();
    this.resourceBar.snapMoney();
    this.sim.lastDay = j.lastDay;
    this.savedAt = j.savedAt;
    if (j.regions) this.regions.load(j.regions);
    // before anything is built, so the ground they cover is refused from the first piece
    this.landmarks.load(j.landmarks);
    this.placeLandmarks();
    this.world.rebuildFog();
    this.fixBuiltTiles(j);
    this.townBalances = new Map();
    this.overview.rebuildRegions();
    this.minimap.rebuildBase();
    this.toolbar.refresh();
    for (const tuple of j.track) {
      for (const t of this.track.placeTuple(tuple)) this.onTrackChanged(t.x, t.y);
    }
    // switch forms follow the track around them and the decks under them: chosen again once every
    // piece is down
    const works = ((j.buildings ?? []) as Parameters<typeof buildingFromJSON>[0][]).map(
      buildingFromJSON,
    );
    for (const b of works) this.builder.buildings.set(b.y * this.map.w + b.x, b);
    for (const t of this.track.refreshSwitchForms()) this.onTrackChanged(t.x, t.y);
    this.builder.loadBores(j.bores);
    this.builder.wear.fromJSON(j.wear);
    if (j.wires) {
      for (const [x, y, kind] of j.wires) {
        if (!this.track.has(x, y)) continue;
        this.catenary.set(x, y, kind as SupplyKind);
        this.onSupplyChanged(x, y);
      }
    } else this.legacySupplyPending = true;
    this.builder.roads.load(j.roads);
    // a road on ground that can no longer hold one comes off, with no refund (`repairBuiltRoads`)
    for (const r of repairBuiltRoads(this.map, j)) this.builder.roads.remove(r.x, r.y);
    this.world.setRoads(this.builder.roads.list());
    resetStationIds(1);
    for (const sj of j.stations) {
      const st = Station.fromJSON(sj);
      this.builder.stations.push(st);
      this.builder.wear.invalidateGates();
      this.onStationChanged(st, false);
    }
    this.inventory.load(j.inventory as ReturnType<typeof this.inventory.toJSON>);
    this.crafting.load(j.crafting as ReturnType<typeof this.crafting.toJSON> | undefined);
    this.contracts.load(j.contracts as ReturnType<typeof this.contracts.toJSON>);
    this.trade.load(j.trade as ReturnType<typeof this.trade.toJSON> | undefined);
    resetTrainIds(1);
    for (const tj of j.trains as ReturnType<TrainClass['toJSON']>[]) {
      const t = TrainClass.fromJSON(tj, this.track);
      this.fleet.trains.push(t);
    }
    this.fleet.settleHomes();
    this.contractJobs.reconcile();
    for (const [x, y, id, rot] of j.decor ?? []) {
      const d: Decor = { id, x, y, rot: wrapRotation(rot) };
      this.builder.decor.set(y * this.map.w + x, d);
      this.onDecorChanged(d, false);
    }
    this.houses.load(j.houses);
    for (const b of works) this.onBuildingChanged(b, false);
    this.towns.load(j.towns);
    this.council.load(j.council);
    this.research.load(j.research);
    this.builder.refreshResearch();
    // every game has a depot; goods saved with no place of their own wait in it
    this.ensureDepot();
    // the stations and towns went in past the builder: the stores are derived from them, then
    // filled with what the save holds
    this.stores.load(j.stores ?? []);
    this.refreshCity();
    this.builder.refreshStationBoosts();
    this.builder.refreshHarvest();
    if (j.weather) this.weather.load(j.weather as ReturnType<Weather['toJSON']>);
    this.events.load(j.events);
    this.situations.load(j.situations);
    this.situationsAt = null;
    this.weather.loadHold(savedWeatherHold(j.situations));
    // without a saved stream the walkers keep the one seeded from the map
    if (j.people) this.people.load(j.people);

    for (const s of this.builder.stations) this.onStationOrphaned(s, this.builder.isOrphaned(s));
    this.applySeason(true);
    // items assigned to trains that no longer exist are freed
    for (const it of this.inventory.items)
      if (it.assigned !== null && !this.fleet.byId(it.assigned)) it.assigned = null;
    this.camera.zoomIndex = j.camera.zoomIndex;
    this.camera.zoom = ZOOM_STEPS[j.camera.zoomIndex];
    this.camera.centerOn(j.camera.x, j.camera.y);
    this.stores.beginFlowHistory();
    this.restoringWorld = false;
    this.refreshBridges();
    audio.setAge(ageDef(shownAge(this.economy.tier)).id);
    this.storeLoadedGround();
  }
  /**
   * The end of a load: ground it generated is stored at once (`loadStoresGround`), and what became
   * of the ground is said (`groundAfterLoad`). A refused write gets one warning, worded for the
   * ground, and feeds no autosave latch.
   */
  private storeLoadedGround() {
    const write = loadStoresGround(this.ground) ? (this.writeGame(true)?.kind ?? 'held') : null;
    this.say(groundAfterLoad(this.ground, write));
  }

  newGame(seedText: string, mode: GameMode) {
    clearSave();
    const seed = seedText
      ? /^\d+$/.test(seedText)
        ? Number(seedText)
        : hashSeed(seedText)
      : Math.floor(Math.random() * 2 ** 31);
    setIntentAndReload({ action: 'new', seed, mode, supply: supplyOfMode(mode) });
  }

  // ---------------------------------------------------------------- world edits
  /** Rail profiles need recomputing: a track piece or a bridge changed. */
  private railsDirty = false;
  /** `Underground.version` as the rail beds last saw it: a dig moves no ground, and says nothing. */
  private dugSeen = 0;
  /** Every straight line conforms to its neighbours: inclines, transitions, bridge decks. */
  private refreshRails() {
    this.railsDirty = false;
    const beds = railProfile(
      this.map,
      this.track,
      (x, y) => !!this.builder.bridgeAt(x, y),
      this.builder.underground,
      (x, y) => this.builder.bridgeAt(x, y)?.deck,
      this.builder.overpasses(),
    );
    this.fleet.railBeds = beds;
    this.overhead?.refresh();
    this.world.setBores(this.builder.bores);
    if (this.world.setRailBeds(beds)) {
      this.refreshBridges();
      // the wires over a guideway hang by how high it stands
      this.postsStale = true;
    }
  }
  /**
   * A raise or lower, or the undo or redo of one: the ground is painted again where it moved and on
   * the ring round it, whose corners it shares, all in one pass (`retileMany`); the rail beds are
   * worked out again; and the survey maps are drawn again when stone turned to grass or back.
   */
  private onGroundChanged(changes: readonly GroundChange[]) {
    const seen = new Set<number>(),
      ring: { x: number; y: number }[] = [];
    for (const c of changes)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = c.x + dx,
            y = c.y + dy;
          if (!inBounds(this.map, x, y) || seen.has(y * this.map.w + x)) continue;
          seen.add(y * this.map.w + x);
          ring.push({ x, y });
        }
    this.world.retileMany(ring);
    this.railsDirty = true;
    if (changes.some((c) => c.terrainNow !== c.terrainWas)) {
      this.minimap.rebuildBase();
      this.overview.rebuildTerrain();
    }
  }
  private onTrackChanged(x: number, y: number) {
    this.railsDirty = true;
    this.postsStale = true;
    for (const s of this.builder.stations)
      if (s.def.depot && (s.covers(x, y) || s.gateTiles().some((g) => g.x === x && g.y === y)))
        this.world.setShedRails(s.footprint(), shedRails(s, this.track));
    this.builder.refreshBridgeCapacity(x, y);
    this.refreshBridges();
    this.ui?.depot.onTrackChanged();
    const p = this.track.get(x, y);
    const t = terrainAt(this.map, x, y);
    if (p) {
      // the rail on a dug tile runs under the ground, which keeps its shape and its trees
      const inside = this.builder.underground.isDug(x, y);
      if (t === Terrain.Hill && !inside) this.world.setFlattened(x, y, true);
      if ((t === Terrain.Forest || t === Terrain.Grass) && !inside)
        this.world.displaceProps(x, y, p.unit ? [] : (p.links as [number, number][]));
      this.world.setTrack(x, y, pieceFrame(p));
    } else {
      this.world.setTrack(x, y, null);
      if (t === Terrain.Hill && !this.builder.stationAt(x, y)) this.world.setFlattened(x, y, false);
    }
  }
  private onDecorChanged(d: Decor, removed: boolean) {
    this.world.builtChanged();
    this.overhead?.refresh();
    if (!removed) this.restringIfUnderGantry([d]);
    const id = `decor:${d.x},${d.y}`;
    if (d.id === 'signal') this.fleet.signals.rebuild(this.builder.decor.values());
    this.houses?.sync(d, removed);
    this.towns?.refresh();
    if (HouseRegistry.isHouse(d)) this.powerLines.refresh();
    if (removed) {
      this.world.removeStructure(id);
      this.signalAspect.delete(d.y * this.map.w + d.x);
      this.semaphoreArms.delete(d.y * this.map.w + d.x);
      if (
        d.id !== 'signal' &&
        terrainAt(this.map, d.x, d.y) === Terrain.Hill &&
        !this.track.has(d.x, d.y) &&
        !this.builder.stationAt(d.x, d.y)
      )
        this.world.setFlattened(d.x, d.y, false);
      if (decorDefOf(d.id).power || decorDefOf(d.id).highVoltage) this.rebuildPower();
      return;
    }
    const pic = decorPicture(this.atlas, d, this.houses?.frameFor(d));
    if (d.id === 'power_line') {
      const dx = pic.dx + poleShift(d.x, d.y);
      this.world.setStructure(id, pic.x, pic.y, pic.frame, pic.layer, pic.dy, dx);
      this.rebuildPower();
      return;
    }
    if (d.id === 'signal') {
      this.world.setStructure(id, pic.x, pic.y, pic.frame, pic.layer, pic.dy, pic.dx);
      this.signalAspect.set(d.y * this.map.w + d.x, 'green');
    } else {
      const t = terrainAt(this.map, d.x, d.y);
      if (t === Terrain.Hill) this.world.setFlattened(d.x, d.y, true);
      this.world.removeProps(d.x, d.y);
      this.world.setStructure(id, pic.x, pic.y, pic.frame, pic.layer, pic.dy, pic.dx);
      if (decorDefOf(d.id).highVoltage) this.rebuildPower();
    }
  }
  private onStationOrphaned(s: Station, orphaned: boolean) {
    const id = `warn:${s.id}`;
    if (orphaned && !this.orphaned.has(s.id)) {
      this.orphaned.add(s.id);
      this.world.setStructure(id, s.x, s.y, 'structures/warn', 45, -54);
      this.toasts.push(STR.station.orphaned(s.name), 'warn');
    } else if (!orphaned && this.orphaned.has(s.id)) {
      this.orphaned.delete(s.id);
      this.world.removeStructure(id);
    }
  }
  private restoringWorld = false;
  /** A road changed on or beside a bridge platform: the spans are redrawn once, next frame. */
  private bridgesDirty = false;
  private refreshBridges() {
    if (this.restoringWorld) return;
    this.bridgesDirty = false;
    const mode = this.world.bridgeMode,
      textured: TexturedBridge[] = [],
      raisedDecks: { x: number; y: number; top: number }[] = [];
    for (const b of this.builder.buildings.values())
      if (buildingDef(b.id).bridge) {
        // a deck covers its tile: nothing that grew there stands on it
        this.world.removeProps(b.x, b.y);
        const s = bridgeSpan(this.builder, b);
        const n = Math.min(4, s.length - Math.floor(s.index / 4) * 4);
        const phase = s.index % 4;
        const edge = (s.index === 0 ? 1 : 0) + (s.index === s.length - 1 ? 2 : 0);
        const key = `structures/span_${s.material}_${s.axis}_${n}_${phase}_${edge}`;
        // Over water the deck sits at the water's level and its piers stand in the water. Over
        // land it carries the rail's level on piers cut to the ground under them: a fenced span
        // under straight rail, a square pad under a curve or switch. A raised deck stands at its
        // stored height, on tall supports over either.
        const water = terrainAt(this.map, b.x, b.y) === Terrain.Water,
          raised = b.deck !== undefined && b.deck > levelAt(this.map, b.x, b.y),
          deck =
            b.deck !== undefined
              ? b.deck * this.world.levelPx
              : water
                ? this.world.waterDeck(b.x, b.y)
                : -this.world.railAt(b.x, b.y).dz,
          dy = -deck - this.world.elevationOf(b.x, b.y),
          open = water && !raised,
          piece = onDeck(this.builder, b.x, b.y),
          straight = !piece || climbAxes(piece.links).length > 0,
          // a bridge is as wide as its track: narrow gauge alone pulls it in, a crossing of two
          // lines stays wide
          narrow = piece?.cls === 'narrow' && (piece.cls2 ?? 'narrow') === 'narrow',
          pulled = narrow && straight,
          land = pulled
            ? `structures/narrowspan_${s.material}_${s.axis}`
            : open
              ? null
              : straight
                ? `structures/landspan_${s.material}_${s.axis}`
                : `structures/landpad_${s.material}`;
        if (raised) raisedDecks.push({ x: b.x, y: b.y, top: deck });
        const id = 'bridge:' + b.x + ',' + b.y;
        if (mode === 'textured') {
          // Meshes for every tile at once, so side-by-side bridges merge (setTexturedBridges).
          for (const layer of [0, 1]) this.world.setPlatform(b.x, b.y, null, layer);
          this.world.removeStructure(id);
          this.world.removeStructure('bridge-detail:' + b.x + ',' + b.y);
          this.world.setBridgePiers(b.x, b.y, null);
          this.world.setBridgeKit(b.x, b.y, null);
          // the one description of a bridge tile the Bridge tool's ghost is drawn from too
          textured.push(texturedBridge(this.builder, b));
          continue;
        }
        if (mode === 'kit') {
          // The illustrated kit: deck or pad, near railing, and the parts under the deck.
          const dir = s.axis ? 'x' : 'y';
          this.world.setPlatform(
            b.x,
            b.y,
            `bridgekit/${s.material}-${straight ? `deck-${dir}${pulled ? '-narrow' : ''}` : 'pad'}`,
            0,
            false,
            deck,
          );
          // the near railing moves in with a narrow deck (0.2 tile across the span)
          if (straight)
            this.world.setStructure(
              id,
              b.x,
              b.y,
              `bridgekit/${s.material}-rail-${dir}`,
              35,
              pulled ? dy - 3.2 : dy,
              pulled ? (s.axis ? 6.4 : -6.4) : 0,
            );
          else this.world.removeStructure(id);
          this.world.setBridgeKit(
            b.x,
            b.y,
            s.material,
            straight ? (s.axis as 0 | 1) : null,
            deck,
            water,
            raised,
            pulled,
          );
        } else {
          this.world.setPlatform(
            b.x,
            b.y,
            land && !straight ? land : (land ?? key) + '_deck',
            0,
            open && !pulled,
            deck,
          );
          if (land && !straight) this.world.removeStructure(id);
          else this.world.setStructure(id, b.x, b.y, (land ?? key) + '_rail', 35, dy);
          this.world.setBridgePiers(
            b.x,
            b.y,
            open && !pulled ? null : s.material,
            straight ? (s.axis as 0 | 1) : null,
            deck,
            water,
            pulled,
          );
        }
        const detail = `structures/bridge_detail_${s.material}_${s.axis}_${b.level ?? 1}`;
        this.world.setPlatform(
          b.x,
          b.y,
          (b.level ?? 1) > 1 ? detail + '_deck' : null,
          1,
          false,
          deck,
        );
        const detailId = 'bridge-detail:' + b.x + ',' + b.y;
        if ((b.level ?? 1) > 1)
          this.world.setStructure(detailId, b.x, b.y, detail + '_rail', 36, dy);
        else this.world.removeStructure(detailId);
      }
    this.world.setTexturedBridges(textured);
    this.world.setRaisedDecks(raisedDecks);
  }
  private onBuildingChanged(b: Building, removed: boolean) {
    this.overhead?.refresh();
    if (!removed) this.restringIfUnderGantry(buildingFootprint(b.id, b.x, b.y, b.rot ?? 0));
    const id = `building:${b.x},${b.y}`;
    if (buildingDef(b.id).bridge) {
      this.railsDirty = true;
      this.builder.refreshBridgeCapacity(b.x, b.y);
      this.track.version++;
      if (removed) {
        this.world.setPlatform(b.x, b.y, null);
        this.world.setPlatform(b.x, b.y, null, 1);
        this.world.removeStructure('bridge:' + b.x + ',' + b.y);
        this.world.removeStructure('bridge-detail:' + b.x + ',' + b.y);
        this.world.setBridgePiers(b.x, b.y, null);
        this.world.setBridgeKit(b.x, b.y, null);
        this.world.rebuildProps(b.x, b.y);
      }
      this.refreshBridges();
      return;
    }
    this.towns?.refresh();
    const t = terrainAt(this.map, b.x, b.y);
    if (removed) {
      this.world.removeStructure(id);
      if (t === Terrain.Hill && !this.track.has(b.x, b.y)) this.world.setFlattened(b.x, b.y, false);
    } else {
      // inside a mountain the hill over the room stays as it is, its props with it
      const inside = this.builder.underground.isDug(b.x, b.y);
      if (t === Terrain.Hill && !inside) this.world.setFlattened(b.x, b.y, true);
      if (!inside) this.world.removeProps(b.x, b.y);
      const pic = buildingPicture(this.atlas, b);
      this.world.setStructure(id, pic.x, pic.y, pic.frame, pic.layer, pic.dy, pic.dx, pic.foot);
    }
    if (mayGivePower(b.id) || buildingDef(b.id).substation) this.rebuildPower();
  }
  /** electrified track, substations and what is live */
  catenary!: Catenary;
  /** a save from before electrification: string wire over the rails the poles powered */
  private legacySupplyPending = false;
  private onSupplyChanged(x: number, y: number) {
    const id = `supply:${x},${y}`;
    const kind = this.catenary.supplyAt(x, y);
    // a third rail is a picture beside the track; the wires are the overhead line's
    if (kind === 'third_rail') {
      const p = this.track.get(x, y);
      this.world.setStructure(id, x, y, supplyFrame(kind, p?.links ?? []), 13);
    } else this.world.removeStructure(id);
    this.catenary.rebuild(this.builder.buildings.values(), this.power);
    this.overhead?.refresh();
    this.world.wiresChanged();
  }
  private fillLegacySupply() {
    this.legacySupplyPending = false;
    this.rebuildPower();
    for (const t of this.track.tiles())
      if (this.power.isPowered(t.x, t.y) && !this.catenary.supplyAt(t.x, t.y)) {
        this.catenary.set(t.x, t.y, 'catenary');
        this.onSupplyChanged(t.x, t.y);
      }
  }
  private rebuildPower() {
    this.power.rebuild(this.builder.decor.values(), this.builder.buildings.values());
    this.catenary.rebuild(this.builder.buildings.values(), this.power);
    this.overview.rebuildPower(this.power);
    this.stringPower();
  }
  /** Rails changed since the wires were strung: a pole's line may cross them now, or no longer. */
  private postsStale = false;
  /** are the pylons shown as they are seen from far off? */
  private farPosts = false;
  /** Something now stands on `tiles`: a gantry that stood off its wall there must move. */
  private restringIfUnderGantry(tiles: readonly { x: number; y: number }[]) {
    if (tiles.some((t) => this.powerLines?.gantryOn(t.x, t.y))) this.postsStale = true;
  }
  private stringPower() {
    this.postsStale = false;
    this.powerLines.rebuild(this.power);
    // each pylon and pole stands across the line it carries
    for (const d of this.builder.decor.values()) {
      const def = decorDefOf(d.id);
      if (!def.highVoltage && !def.power) continue;
      // a pole whose line crosses the rails is a tall one
      const frame =
        d.id === 'power_line'
          ? this.powerLines.frame(d.x, d.y)
          : d.id === 'pylon' && this.farPosts && this.atlas.has(pylonFarFrame('x'))
            ? pylonFarFrame(this.power.postAxis(d.x, d.y))
            : `structures/${d.id}_${this.power.postAxis(d.x, d.y)}`;
      const pic = decorPicture(this.atlas, d, frame);
      const id = `decor:${d.x},${d.y}`;
      const pole = d.id === 'power_line',
        off = this.powerLines.nudge(d.x, d.y),
        dx = pole ? pic.dx + poleShift(d.x, d.y) + off.x : pic.dx;
      this.world.setStructure(
        id,
        pic.x,
        pic.y,
        this.atlas.has(frame) ? frame : pic.frame,
        pic.layer,
        pic.dy + off.y,
        dx,
      );
      this.world.stretchStructure(id, this.powerLines.stretch(d.x, d.y));
    }
    this.overhead?.refresh();
  }
  /** Arm positions of every semaphore, stepped towards the aspect they should show. */
  private semaphoreArms = new Map<number, { m: number; d: number; frame: string }>();
  private semaphoreClock = 0;
  /**
   * Aspect a signal should show: red while a train sits on the tile it guards or on its own
   * tile, yellow when the tile beyond that is taken, else green. (Block signalling refines this.)
   */
  protected signalAspectAt(d: { x: number; y: number; rot: number }): 'red' | 'yellow' | 'green' {
    const post = this.fleet.signals.postAt(d.x, d.y);
    if (post) return this.fleet.signals.aspect(post, (x, y) => this.fleet.occupied(x, y, -1));
    const ax = d.x + DIR_DX[d.rot];
    const ay = d.y + DIR_DY[d.rot];
    if (this.fleet.occupied(ax, ay, -1) || this.fleet.occupied(d.x, d.y, -1)) return 'red';
    const bx = ax + DIR_DX[d.rot];
    const by = ay + DIR_DY[d.rot];
    if (this.fleet.occupied(bx, by, -1)) return 'yellow';
    return 'green';
  }
  /** Semaphore arms sweep one step per 70 ms towards the aspect: home arm up for clear, distant arm down when the next block is clear too. */
  private updateSignals(dt = 0) {
    this.semaphoreClock += dt;
    const step = this.semaphoreClock >= 0.07;
    if (step) this.semaphoreClock = 0;
    const top = SEMAPHORE_STEPS - 1;
    // the simulation keeps each post's aspect, looking again only where a train came or went
    const aspects = this.fleet.postAspects();
    for (const d of this.builder.decor.values()) {
      if (d.id !== 'signal') continue;
      const key = d.y * this.map.w + d.x;
      const aspect = aspects.get(key) ?? this.signalAspectAt(d);
      this.signalAspect.set(key, aspect);
      const want =
        aspect === 'red'
          ? { m: 0, d: 0 }
          : aspect === 'yellow'
            ? { m: top, d: 0 }
            : { m: top, d: top };
      let arms = this.semaphoreArms.get(key);
      if (!arms) {
        arms = { m: want.m, d: want.d, frame: '' };
        this.semaphoreArms.set(key, arms);
      } else if (step) {
        arms.m += Math.sign(want.m - arms.m);
        arms.d += Math.sign(want.d - arms.d);
      }
      const frame = semaphoreFrame(arms.m, arms.d);
      if (arms.frame === frame) continue;
      arms.frame = frame;
      const pic = decorPicture(this.atlas, d, undefined, arms);
      this.world.setStructure(
        `decor:${d.x},${d.y}`,
        pic.x,
        pic.y,
        frame,
        pic.layer,
        pic.dy,
        pic.dx,
      );
    }
  }
  /** Re-tint the world and adjust production when the season changes. */
  applySeason(force = false) {
    const s = this.settings.weather ? seasonOf(this.clock.day) : 'spring';
    if (s === this.season && !force) return;
    this.season = s;
    const fx = SEASON_FX[s];
    this.world.setSeasonTint(fx.ground, fx.props, fx.snow);
    this.coat.turn(s, force);
    this.world.setFootSeason(s);
    for (const st of this.builder.stations) this.yieldNow(st);
  }
  /** What the season, the ground and the ice make of a station's output. */
  private yieldNow(s: Station) {
    s.iced = harbourIce(this.map, this.frost(), s);
    s.productionMul =
      productionMul(s.def.id, this.season ?? 'spring') *
      this.biomeProduction(s) *
      iceMul(s.iced, s.level);
  }
  /** The frost the waters freeze by; none with the weather off. */
  private frost() {
    return this.settings.weather ? this.weather.frost : 0;
  }
  /** The frost the harbours' waters were last looked at in. */
  private frozeAt = 0;
  /** As the frost comes and goes, harbours freeze in and open again (sim/ice.ts). */
  private freezeHarbours() {
    const frost = this.frost();
    if (Math.abs(frost - this.frozeAt) < 0.01 && (frost > 0 || this.frozeAt === 0)) return;
    this.frozeAt = frost;
    for (const s of this.builder.stations) {
      if (!s.def.jetty) continue;
      const was = s.iced;
      this.yieldNow(s);
      const shut = s.iced >= FROZEN_IN;
      if (shut === was >= FROZEN_IN || !alertOn(this.settings.alerts, 'event', 'toast')) continue;
      if (shut) this.toasts.push(STR.harbour.frozen(s.name, s.level >= TUG_LEVEL), 'info');
      else this.toasts.push(STR.harbour.open(s.name), 'good');
    }
  }
  /** The atlas as the posts of the electric line are drawn from it: copies under the season. */
  private readonly postAtlas = {
    has: (key: string) => this.atlas.has(key),
    get: (key: string) => {
      const f = this.atlas.get(key);
      return { ...f, texture: this.world.surfaces.picture(key, f) };
    },
  };
  /**
   * The depth a wire or a mast at (x, y) stays under: that of a station or works whose footprint
   * starts just past it toward the camera, so that it is not painted on the roof.
   */
  private builtBefore(x: number, y: number): number {
    let cap = Infinity;
    for (let dy = 0; dy <= 2; dy++)
      for (let dx = 0; dx <= 2; dx++) {
        if (!dx && !dy) continue;
        const s = this.builder.stationAt(x + dx, y + dy),
          b = s ? undefined : this.builder.buildingAt(x + dx, y + dy);
        // only what stands wholly in front of the tile
        const corner = s ?? b;
        if (!corner || (b && buildingDef(b.id).bridge) || !(corner.x > x || corner.y > y)) continue;
        const sprite = this.world.getStructure(s ? `station:${s.id}` : `building:${b!.x},${b!.y}`);
        if (sprite) cap = Math.min(cap, sprite.zIndex - 0.02);
      }
    return cap;
  }
  /** The depth a wire on tile (x, y) stays over: the front of the buildings behind it. */
  private builtBehind(x: number, y: number): number {
    let floor = -Infinity;
    for (let dy = -4; dy <= 0; dy++)
      for (let dx = -4; dx <= 2; dx++) {
        const s = this.builder.stationAt(x + dx, y + dy),
          b = s ? undefined : this.builder.buildingAt(x + dx, y + dy);
        if ((!s && !b) || (b && buildingDef(b.id).bridge)) continue;
        const tiles = s ? s.footprint() : buildingFootprint(b!.id, b!.x, b!.y, b!.rot ?? 0);
        if (!standsBehind(tiles, x, y)) continue;
        const sprite = this.world.getStructure(s ? `station:${s.id}` : `building:${b!.x},${b!.y}`);
        if (sprite) floor = Math.max(floor, sprite.zIndex + 0.02);
      }
    return floor;
  }
  /** The pictures of the stations and works, which the wires before them are lit against. */
  private *builtPictures() {
    for (const s of this.builder.stations) {
      const sprite = this.world.getStructure(`station:${s.id}`);
      if (sprite) yield sprite;
    }
    for (const b of this.builder.buildings.values()) {
      const sprite = !buildingDef(b.id).bridge && this.world.getStructure(`building:${b.x},${b.y}`);
      if (sprite) yield sprite;
    }
  }
  private onStationChanged(s: Station, removed: boolean) {
    this.overhead?.refresh();
    if (!removed) this.restringIfUnderGantry(s.footprint());
    if (s.def.depot) this.fleet.settleHomes();
    const id = `station:${s.id}`;
    if (removed) {
      this.onStationOrphaned(s, false);
      this.world.removeStructure(id);
      if (s.def.depot) this.world.setShedRails(s.footprint(), []);
      for (const f of s.footprint())
        if (terrainAt(this.map, f.x, f.y) === Terrain.Hill && !this.track.has(f.x, f.y))
          this.world.setFlattened(f.x, f.y, false);
    } else {
      this.yieldNow(s);
      for (const f of s.footprint()) {
        if (terrainAt(this.map, f.x, f.y) === Terrain.Hill) this.world.setFlattened(f.x, f.y, true);
        this.world.removeProps(f.x, f.y);
      }
      if (s.def.depot) this.world.setShedRails(s.footprint(), shedRails(s, this.track));
      // every kind of station is drawn from its `stationPicture`, as its build ghost is
      const pic = stationPicture(this.atlas, s);
      this.world.setStructure(id, pic.x, pic.y, pic.frame, pic.layer, pic.dy, pic.dx, pic.foot);
      if (pic.line && pic.over) {
        this.world.setStructureLine(id, pic.line, pic.x, pic.y);
        this.world.setStructureOver(id, pic.over.x, pic.over.y, pic.over.frame);
      }
      if (this.stationPanel.station === s) this.stationPanel.render();
    }
    if (s.def.jetty) this.world.setHarbours(harboursOf(this.builder.stations));
    // a station gone may leave a guideway room to rise
    this.railsDirty = true;
    this.towns?.refresh();
  }
  /** A save from another format version was loaded: say which and what was defaulted. */
  private warnDeprecated(j: SaveGame) {
    const from = j.loadedFrom ?? SAVE_VERSION;
    const newer = from > SAVE_VERSION;
    const text = newer
      ? STR.settings.newerSave(from, SAVE_VERSION)
      : STR.settings.olderSave(from, SAVE_VERSION, j.migrationNotes ?? []);
    this.deprecatedSave = text;
    const toast = newer ? STR.settings.newerToast(from) : STR.settings.olderToast(from);
    this.notices.push(
      { key: 'save:deprecated', kind: 'warn', type: 'note', text, toast, target: null },
      180,
    );
  }
  /** A save named content the game no longer has: say what went and what was refunded. */
  private warnPruned(report: PruneReport) {
    const list = report.dropped.map((d) => `${d.id} ×${d.count}`).join(', ');
    const text = STR.saves.pruned(list, report.money ? fmtMoney(report.money) : '');
    this.notices.push({ key: 'save:pruned', kind: 'warn', type: 'note', text, target: null }, 180);
  }
  /** warning text for the settings screen while a converted save is in play */
  deprecatedSave: string | null = null;
  /** Ask for a town's name; `fresh` marks a just-placed station (the default name is offered). */
  async renameTown(t: Town, fresh = false) {
    const n = await this.namePrompt.ask(STR.town.namePrompt, STR.town.nameHint, t.name);
    if (n && n !== t.name) {
      // a town just founded is named as part of placing it: that step takes the name back
      if (fresh) this.towns.rename(t, n);
      else {
        const did = this.commands.renameTown(t, n);
        if (!did.ok) {
          this.toasts.push(did.message, 'warn');
          return;
        }
      }
      this.townPanel.render(true);
      if (!fresh) this.toasts.push(STR.town.renamed(n), 'info');
    }
  }
  /**
   * Every game has a depot (`ensureStartDepot`): a new game's is narrow, for its narrow starter
   * engines; an older save's regular, as its roster is. Returns the depot, or null after saying
   * on the console that no site near the start could take one.
   */
  ensureDepot(defId = 'depot'): Station | null {
    const d = silently(() => ensureStartDepot(this.builder, defId));
    if (!d) console.warn(`[depot] no site near the start takes a ${defId} and its gate track`);
    return d;
  }
  /** The money stingers that landed together (a payout is also the first money, say): the biggest plays. */
  private queueStinger(kind: number) {
    if (!this.stingers.length) this.stingerSince = performance.now();
    this.stingers.push(kind);
  }
  private playStinger() {
    if (!this.stingers.length || performance.now() - this.stingerSince < STINGER_MERGE_MS) return;
    const kind = pickStinger(this.stingers);
    this.stingers.length = 0;
    if (kind !== null) sfx('milestone.first', { kind, delay: 0.2 });
  }
  /** The player has just earned something big: an event's pop-up waits until it has been taken in. */
  private holdMoment() {
    this.momentUntil = performance.now() / 1000 + MOMENT_QUIET_S;
  }
  /** The low-money notice has just come up: its sound, once for as long as it stands. */
  private tellLowMoney() {
    const low = this.mode === 'play' && this.notices.list.some((n) => n.key === 'lowMoney');
    if (low && !this.lowMoneyTold) sfx('ui.lowfunds');
    this.lowMoneyTold = low;
  }
  /** A new age begins: its works, stations and rolling stock unlock. */
  private onAgeUp(tier: number) {
    this.holdMoment();
    this.crafting?.onAgeEntered(tier);
    this.toolbar.refresh();
    const text = ageUpText(tier);
    this.notices?.push(
      { key: `age:${tier}`, kind: 'info', type: 'note', text, target: null, good: true },
      120,
    );
    sfx('tier.up');
    audio.setAge(ageDef(shownAge(tier)).id);
    // the age brings cards of its own to the offers that have room
    this.research.deal();
    // an age that is ready behind this one is found at the next step, not an hour from now
    this.sim.nextAgeCheck = 0;
  }
  /**
   * The goals of the next age are met: it waits for the player. The Age goal alert says so once,
   * and its popup opens the screen where the age is entered (the era widget has the button).
   */
  private onAgeReady(tier: number) {
    const text = STR.hud.ageReady(tier);
    // the speed the player had: the Age goal alert may stop the clock for its popup before the
    // screen opens, and entering the age gives the speed back (`ageEntered`)
    this.speedBeforeAgeReady = this.clock.speedIndex;
    this.notices?.push(
      { key: `age:ready:${tier}`, kind: 'info', type: 'goal', text, target: { kind: 'age' } },
      120,
    );
    // one stinger a session for each age: the figure of an age that is ready
    sfx('milestone.first', { kind: AGE_READY_KIND + tier });
  }
  /**
   * The age screen's Enter went through: the clock goes back to the speed it had when the age
   * became ready (the alert stopped it; the screen's close gave back that stop), and the world
   * answers with the halo over the depot where the new age's trains roll out.
   */
  ageEntered() {
    if (this.mode !== 'play') return;
    const depot = this.builder.depots()[0];
    if (depot) this.halos.spawn(depot.x, depot.y, depot.w, depot.h, 'building');
    if (this.agePaused && !this.hold.held && this.clock.speedIndex === 0)
      this.clock.setSpeed(this.speedBeforeAgeReady);
    this.speedBeforeAgeReady = 0;
    this.agePaused = false;
  }
  /**
   * A station, works or house finished its upgrade: a halo over it, the chime, a toast, and in play
   * a notice that leads to it. A house's level already has its toast (`HouseRegistry.onMessage`),
   * so it gets no second one here. What the town council raised gets the halo alone: it happens
   * unasked and often, and the town hall's panel lists it.
   */
  private onUpgraded(e: Upgraded) {
    this.halos.spawn(e.x, e.y, e.w, e.h, 'building');
    if (e.council) return;
    sfx('upgrade.done');
    const text = this.upgradeText(e);
    if (e.kind !== 'house') this.toasts.push(text, 'good');
    if (this.mode === 'play')
      this.notices.push({
        key: `upgrade:${e.x},${e.y}`,
        kind: 'info',
        type: 'note',
        text,
        toast: null,
        target: { kind: 'tile', x: e.x, y: e.y },
      });
  }
  /** A town has grown into a bigger kind of place: said once, with a way to it. */
  private onTownRank(t: Town, rank: number) {
    const st = this.towns.station(t);
    if (!st || this.mode !== 'play') return;
    const text = STR.council.rankUp(t.name, rank);
    this.toasts.push(text, 'good');
    this.notices.push({
      key: `rank:${t.id}`,
      kind: 'info',
      type: 'note',
      text,
      toast: null,
      target: { kind: 'tile', x: st.x, y: st.y },
    });
  }
  /** "Farm Halt is now level 2: storage 60 → 120, 27.4 → 45.7 a week": what the level gave a station. */
  private upgradeText(e: Upgraded): string {
    const s =
      e.kind === 'station' ? this.builder?.stations.find((x) => x.x === e.x && x.y === e.y) : null;
    return upgradeLine(s, e.name, e.level);
  }
  /**
   * Track raised to a bigger line shimmers piece by piece (`startPieceHalos`); track lowered does
   * not. Each halo covers its whole piece, not only the anchor tile.
   */
  private onReclassed(anchors: { x: number; y: number }[], dir: ReclassDir) {
    if (dir === 'down') return;
    for (const a of anchors) {
      const tiles = this.track.unitTiles(a.x, a.y);
      if (!tiles.length) continue;
      const x = Math.min(...tiles.map((t) => t.x));
      const y = Math.min(...tiles.map((t) => t.y));
      const w = Math.max(...tiles.map((t) => t.x)) - x + 1;
      const h = Math.max(...tiles.map((t) => t.y)) - y + 1;
      this.pieceHalos.push({ x, y, w, h });
    }
  }
  /** Start the next relaid pieces' shimmer, a few a frame, so a long stroke ripples along. */
  private startPieceHalos() {
    for (const p of this.pieceHalos.splice(0, PIECE_HALOS_PER_FRAME))
      this.halos.spawn(p.x, p.y, p.w, p.h, 'piece');
  }
  /** Biome multiplier on a station's output. */
  private biomeProduction(s: Station) {
    return biomeDef(biomeAt(this.map, s.x, s.y)).production[s.def.id] ?? 1;
  }
  /** Buy a revealed, unowned chunk. Returns true when the purchase went through. */
  buyChunk(i: number, confirmed = false) {
    if (this.economy.bankrupt || this.regions.unlocked[i] || !this.regions.isRevealed(i))
      return false;
    const price = this.regions.price(i);
    if (!this.economy.canAfford(price)) {
      this.toasts.push(STR.overview.cannotAfford(fmtMoney(price)), 'warn');
      return false;
    }
    if (!confirmed) {
      // an in-game dialog: a browser confirm() stalls the loop and then lurches to catch up
      void this.namePrompt
        .confirm(STR.overview.buyTitle, this.buyText(i, fmtMoney(price)), {
          yes: STR.prompt.buy,
        })
        .then((ok) => {
          if (ok) this.buyChunk(i, true);
        });
      return false;
    }
    // the player's choice: it never takes the last of the money
    if (!this.economy.spend(price)) return false;
    this.regions.own(i);
    this.refreshLandmarks();
    sfx('land.buy');
    const facts = {
      edge:
        this.spec.kind === 'generated' &&
        ownsBorderChunk(this.regions.unlocked, this.map.w, this.map.h),
      implicitWrites: this.autosavePause.allows('implicit'),
      autosaves: this.settings.autosave && this.mode === 'play',
    };
    // the grid needs another ring: persist, grow the world and come back into it. A loop error
    // holds it until the player saves and reloads (`main.ts` grows such a save as it loads)
    const grown = purchaseGrows(facts)
      ? writeSave(growHolding(this.snapshot(), () => tileLevels(this.map)))
      : null;
    const after = afterPurchase(facts, grown);
    if (after.reload) {
      this.say(after.said);
      // let the purchase's sound and money floater finish, with the input held, then come back
      // into the grown world; the new page frames the chunk and plays the stinger
      // (`celebrateLand`)
      const map = this.map;
      const land = { rx: i % map.regionsX, ry: Math.floor(i / map.regionsX), from: map.regionsX };
      this.surveyLand(() => setIntentAndReload({ action: 'continue', keepSpeed: true, land }));
      return true;
    }
    this.celebrateStinger();
    this.world.rebuildFog();
    this.overview.rebuildRegions();
    this.minimap.rebuildBase();
    this.say(after.said);
    // as the autosave stores: every refusal of it applies (autosave off, a loop error, a reload
    // into a stored save, storage, a broken number) and warns as it does
    if (after.store) this.save(true);
    return true;
  }
  /** The buy box: the price, and what the chunk holds. */
  private buyText(i: number, price: string) {
    const holds = holdsLine(chunkHolds(this.map, this.regions.regionRect(i)));
    const ask = STR.overview.buyConfirm(price);
    return holds ? `${ask} ${holds}` : ask;
  }
  /** The first land's stinger, or a smaller sparkle for the later ones, once sound can play. */
  private celebrateStinger() {
    if (this.regions.landCount() <= 2) sfx('milestone.first', { kind: 3, delay: 0.9 });
  }
  /**
   * The wait before the world grows: input held under a "Surveying new land…" line while the
   * purchase's sound and money floater play out, then `go`.
   */
  private surveyLand(go: () => void) {
    // no page (the node tests): nothing to hold and nothing to wait for
    if (typeof document === 'undefined') return go();
    const veil = el('div', { class: 'land-survey' }, el('div', { text: STR.overview.surveying }));
    document.body.append(veil);
    window.setTimeout(go, LAND_SURVEY_MS);
  }
  /**
   * The world has grown around a chunk the player just bought (`LandBought`, carried over the
   * reload): the camera frames it, the toast says so and the first-land stinger plays as soon as
   * sound can (the first gesture, if the browser has not let this page play yet).
   */
  celebrateLand(land: LandBought) {
    const shift = Math.round((this.map.regionsX - land.from) / 2);
    const i = (land.ry + shift) * this.map.regionsX + (land.rx + shift);
    const r = this.regions.regionRect(i);
    const to = tileToWorld(r.x + r.w / 2, r.y + r.h / 2);
    // the opening view is half a chunk back towards the land the player already had, so the reveal
    // can glide onto the new chunk (`announceLand`) instead of cutting to it
    const own = this.regions.unlocked
      .map((u, k) => (u && k !== i ? this.regions.regionRect(k) : null))
      .filter((q): q is NonNullable<typeof q> => !!q);
    let from = to;
    if (own.length) {
      const cx = own.reduce((n, q) => n + q.x + q.w / 2, 0) / own.length;
      const cy = own.reduce((n, q) => n + q.y + q.h / 2, 0) / own.length;
      const back = tileToWorld(cx, cy);
      const dx = back.x - to.x;
      const dy = back.y - to.y;
      const len = Math.hypot(dx, dy);
      const reach = Math.min(len, LAND_PAN_BACK);
      if (len > 0) from = { x: to.x + (dx / len) * reach, y: to.y + (dy / len) * reach };
    }
    this.camera.centerOn(from.x, from.y);
    this.landPan = { from, to, rect: r, t: -1 };
    this.landHolds = holdsLine(chunkHolds(this.map, r));
  }
  /**
   * After the reveal: what the player sees, hears and reads of the land they bought. The camera
   * glides onto the chunk, a halo rings it, the stinger plays, and the toast says what it holds.
   */
  announceLand() {
    this.holdMoment();
    const pan = this.landPan;
    if (pan) {
      pan.t = 0;
      this.halos.spawn(pan.rect.x, pan.rect.y, pan.rect.w, pan.rect.h, 'piece');
    }
    this.toasts.push(
      this.landHolds ? STR.overview.landOwnedWith(this.landHolds) : STR.overview.landOwned,
      'good',
    );
    audio.whenUnlocked(() => this.celebrateStinger());
  }
  /** The glide of the reveal: a smooth step from the opening view to the new chunk. */
  private stepLandPan(dt: number) {
    const pan = this.landPan;
    if (!pan || pan.t < 0) return;
    pan.t += dt;
    const k = Math.min(1, pan.t / LAND_PAN_SECONDS);
    const e = k * k * (3 - 2 * k);
    this.camera.centerOn(
      pan.from.x + (pan.to.x - pan.from.x) * e,
      pan.from.y + (pan.to.y - pan.from.y) * e,
    );
    if (k >= 1) this.landPan = null;
  }
  /**
   * A town's balance for its label on the big map. The overview asks every frame, so the rows are
   * worked out again at most once a game day, or when the town's make-up (its stations, works,
   * houses and residents) changes, and handed back as they were in between.
   */
  private overviewBalanceOf(
    t: Town,
    m: ReturnType<TownRegistry['members']>,
    population: number,
  ): OverviewTown['balance'] {
    const day = this.clock.day;
    const key = `${m.houses}:${m.warehouses}:${m.stations.length}:${m.buildings.length}:${population}`;
    const kept = this.townBalances.get(t.id);
    if (kept && kept.day === day && kept.key === key) return kept.rows;
    const rows = overviewBalance(
      townBalance(this.towns.production(t, m), this.towns.consumption(t, m)),
    );
    this.townBalances.set(t.id, { day, key, rows });
    return rows;
  }
  private trackTilesForOverview() {
    const out: {
      x: number;
      y: number;
      links: [number, number][];
      over: boolean;
      below: boolean;
    }[] = [];
    for (const t of this.track.tiles())
      out.push({
        x: t.x,
        y: surfaceY(t.y),
        links: t.piece.links as [number, number][],
        over: this.track.overpass(t.x, t.y),
        below: isBelow(t.y),
      });
    return out;
  }

  setOverviewSource(src: OverviewSource) {
    this.overviewSource = src;
    (this.overview as unknown as { source: OverviewSource }).source = src;
  }

  private signalHighlight: { x: number; y: number }[] = [];
  /** Tint the block a signal guards; null clears it. */
  highlightSignalBlock(d: Decor | null) {
    for (const p of this.signalHighlight) this.world.setTrackTint(p.x, p.y, 0xffffff);
    this.signalHighlight = [];
    if (d) {
      const post = this.fleet.signals.postAt(d.x, d.y);
      if (post) this.signalHighlight = this.fleet.signals.blockBeyond(post).tiles;
    }
    for (const p of this.signalHighlight) this.world.setTrackTint(p.x, p.y, 0x7cd7e8);
  }
  /**
   * The rolled landmarks of the chunks this build generated (a level has no ground, so none), then
   * what is revealed is spotted (`placeNewLandmarks`).
   */
  private placeLandmarks() {
    placeNewLandmarks(
      this.landmarks,
      this.seed,
      this.map,
      this.ground?.added ?? null,
      rules.landmarkChance,
    );
    this.refreshLandmarks();
    this.world.setLandmarks(this.landmarks.items);
  }
  private refreshLandmarks() {
    this.landmarks.refreshVisibility((x, y) => this.regions.isTileRevealed(x, y));
  }
  private refreshCity() {
    this.world.setCity(
      cityTiles(this.map, this.houses.houses.values(), (x, y) => !!this.towns.townAt(x, y), {
        streets: this.builder.roads.list(),
        squares: this.towns.towns.flatMap((t) => {
          const hall = this.towns.station(t);
          return hall ? hallSquare(hall, (x, y) => this.builder.track.has(x, y)) : [];
        }),
      }),
      this.builder.streetDoors(),
    );
  }
  // ---------------------------------------------------------------- sim
  /**
   * Sets how far the night and the weather's fog reach, and starts the ground past the map, which
   * is built away from the page and shown when it is ready. Where a strip was asked for the night
   * reaches over it, so its lines do not change colour part of the way out, and the fog follows the
   * strip's blocks as they show. A world with none, or a build that fails, keeps the void ring.
   */
  private startEdgeStrip() {
    const { w, h } = this.map;
    const border = WorldRenderer.BORDER;
    const req = edgeStripRequest(this.spec, this.supply);
    this.dayNight.setWorld(w, h, req ? Math.max(border, EDGE_STRIP_TILES) : border);
    this.fog.setWorld(w, h, border);
    if (!req) return;
    this.world.onStripReach = (reach) => this.fog.setWorld(w, h, border, reach);
    void buildEdgeStrip(req, this.map).then((meshes) => meshes && this.world.setEdgeStrip(meshes));
  }

  private update(dt: number) {
    if (this.settings.autosave && this.mode === 'play' && !this.menuOpen) {
      this.autosaveTimer += dt;
      if (this.autosaveTimer >= 60) {
        this.autosaveTimer = 0;
        this.save(true);
      }
    }
    // Poses the renderer interpolates from: once per loop tick that runs a step, paused ticks
    // included, so the interpolation spans every step this tick runs. Below 1x the empty ticks
    // between steps keep them, and `stepAlpha` spreads the step over its ticks.
    if (this.clock.startsSpan()) this.fleet.beginFrame();
    this.clock.run((gdt) => {
      this.sim.run(gdt, {
        mode: this.mode,
        weather: this.settings.weather,
      });
      if (this.mode === 'play') this.landmarks.tick(gdt);
    });
  }

  /** Debug aid requested for testing: money, and the selected store and the grid filled. */
  cheat() {
    this.economy.money += 10000;
    const store = this.stores.selected;
    if (store) for (const id of RESOURCE_IDS) this.stores.withGrid(store).add(id, 1e9);
    this.toasts.push(STR.topbar.cheated, 'info');
  }

  /** Traffic control and statistics (`game.traffic.report()` in the console; `verbose` logs episodes). */
  get traffic() {
    return this.fleet.traffic;
  }
  /** Tile position of a notice's object, or null. */
  private noticePos(n: Notice): { x: number; y: number } | null {
    // the age that is ready has no place: its screen opens from the alert (panels.ts)
    if (!n.target || n.target.kind === 'age' || n.target.kind === 'research') return null;
    if (n.target.kind === 'tile' || n.target.kind === 'junction')
      return { x: n.target.x, y: n.target.y };
    const t = this.fleet.byId(n.target.id);
    const p = t?.poses[0];
    return p ? { x: p.x, y: p.y } : null;
  }
  openSituations() {
    this.screens.open(this.situationWindow);
  }
  /** Look at a notice's object: the overview pans to it and stays, the field view goes there. */
  focusNotice(n: Notice) {
    const p = this.noticePos(n);
    if (!p) return;
    if (n.target?.kind === 'junction')
      this.flashJunction(this.fleet.junctions.contributingTiles(n.target.id) ?? n.target.tiles);
    this.lookAtTile(p);
  }
  /** Pan to a tile: the overview pans and stays, the field view goes there. */
  private lookAtTile(p: { x: number; y: number }) {
    this.follow.note('alert');
    if (this.viewTarget === 1) {
      const w = tileToWorld(p.x, p.y);
      this.tooltip.stack.closeAll();
      // the first far step still has room to look round in; leaving the overview lands there too
      this.fieldCamera = null;
      this.camera.flyTo(w.x, w.y, { far: 1 });
    } else this.returnToRts(p.x, p.y);
  }
  /** What the Map pin cells let through. */
  private pinnedNotices() {
    return this.notices.list.filter((n) => alertOn(this.settings.alerts, n.type, 'pin'));
  }
  /**
   * A train that has just lost its route: one toast naming it and the stop it cannot reach, with a
   * button that shows the train. Once per break. Unless the player turned the toast channel of the
   * "no route" row on: the alert desk says it then, and this would be the second voice.
   */
  private tellRouteBreaks() {
    if (this.mode !== 'play') return;
    const fresh = this.routeBreaks.update(this.fleet.trains, this.clock.time);
    if (alertOn(this.settings.alerts, 'noroute', 'toast')) return;
    for (const id of fresh) {
      const t = this.fleet.byId(id);
      if (!t) continue;
      const stopId =
        t.maintaining || !t.route.length
          ? undefined
          : (t.detour ?? t.route[t.routeIndex % t.route.length]);
      const stop = stopId === undefined ? undefined : this.builder.stationById(stopId);
      this.toasts.push(
        stop ? STR.notice.noRouteTo(t.name, stop.name) : STR.notice.noRoute(t.name),
        'warn',
        [],
        {
          label: STR.notice.showTrain,
          run: () => {
            const p = this.fleet.byId(id)?.poses[0];
            if (p) this.lookAtTile({ x: p.x, y: p.y });
          },
        },
      );
    }
  }
  /** A train reached a station: routine, so a notice only if the player turned its row on. */
  private noteArrival(t: Train, s: Station) {
    if (!Object.values(this.settings.alerts.channels.arrived).some(Boolean)) return;
    this.notices.push(
      {
        key: `arrived:${t.id}:${this.clock.time}`,
        kind: 'info',
        type: 'arrived',
        text: STR.notice.arrived(t.name, s.name),
        target: { kind: 'train', id: t.id },
      },
      ARRIVAL_NOTICE_TTL,
    );
  }
  /** Tint the tiles of a contended junction for a few seconds. */
  private junctionFlash: { tiles: { x: number; y: number }[]; until: number } | null = null;
  private flashJunction(tiles: { x: number; y: number }[]) {
    this.clearJunctionFlash();
    for (const p of tiles) this.world.setTrackTint(p.x, p.y, 0xff6a5a);
    this.junctionFlash = { tiles, until: performance.now() / 1000 + 4 };
  }
  private clearJunctionFlash() {
    if (!this.junctionFlash) return;
    for (const p of this.junctionFlash.tiles) this.world.setTrackTint(p.x, p.y, 0xffffff);
    this.junctionFlash = null;
    this.applyPathHighlight(this.pathHighlight);
  }
  private static markerFrame(kind: Notice['kind']) {
    return kind === 'bad'
      ? 'structures/alert'
      : kind === 'warn'
        ? 'structures/warn'
        : 'structures/note';
  }
  /** Keep one world marker per notice with a target. */
  private syncNoticeMarkers() {
    const live = new Set<string>();
    for (const n of this.pinnedNotices()) {
      // worn and broken track say it by their paint (the author, 2026-12-15)
      if (n.type === 'trackworn' || n.type === 'trackbroken') continue;
      const p = this.noticePos(n);
      if (!p) continue;
      const id = `notice:${n.key}`;
      live.add(id);
      const lift = n.target?.kind === 'train' ? -40 : -58;
      this.world.setStructure(id, p.x, p.y, Game.markerFrame(n.kind), 46, lift);
    }
    for (const id of this.noticeMarkers) if (!live.has(id)) this.world.removeStructure(id);
    this.noticeMarkers = live;
  }
  /** Destination of the contract the selected (or hovered) train is on, as a map marker. */
  private contractMarkerPos(): { x: number; y: number; kind: Notice['kind'] } | null {
    const t = this.fieldSelected ?? this.hoverTrain;
    const st = t && this.fleet.byId(t.id) ? this.contractJobs.jobDest(t) : null;
    return st ? { x: st.x, y: st.y, kind: 'info' } : null;
  }
  /** One quiet marker in the field view over the selected train's contract destination. */
  private syncContractMarker() {
    const p = this.contractMarkerPos();
    if (p) this.world.setStructure('contract:dest', p.x, p.y, 'structures/note', 46, -58);
    else if (this.world.getStructure('contract:dest')) this.world.removeStructure('contract:dest');
  }
  /** Train markers follow the locomotive every frame; tile markers bob. */
  private positionTrainMarkers() {
    for (const n of this.notices.list) {
      const m = this.world.getStructure(`notice:${n.key}`);
      if (!m) continue;
      const p = this.noticePos(n);
      if (!p) continue;
      const s = this.world.surfacePoint(p.x, p.y);
      const lift = n.target?.kind === 'train' ? 40 : 58;
      m.position.set(s.x, s.y - lift + Math.sin(this.bobTime * 4) * 3);
      m.zIndex = depthKeyFor(p.x, p.y, 46);
    }
  }
  /**
   * A new game starts stopped, so the player can build in peace; the first train they send out
   * starts the clock at 1x, with a note saying so. A player who started it already is not told.
   */
  private startClockOnFirstTrain() {
    const r = firstTrainClock({
      armed: this.resumeOnFirstTrain,
      trains: this.fleet.trains.length,
      playing: this.mode === 'play',
      held: this.paused,
      speed: this.clock.speedIndex,
      heldSpeed: this.hold.savedSpeed,
    });
    this.resumeOnFirstTrain = r.armed;
    this.hold.savedSpeed = r.heldSpeed;
    if (r.speed !== this.clock.speedIndex) this.clock.setSpeed(r.speed);
    if (!r.note) return;
    this.toasts.push(STR.hud.runningNote(STR.guide.keyNames.Space ?? 'Space'), 'info');
  }

  /**
   * Goods came to a store. The first time, if nothing was sold yet, a toast offers the Market on
   * that good: delivered goods earn nothing until sold, and nothing else says so at that moment.
   */
  private noteDelivery(e: DeliveryEvent) {
    if (!e.station.isStore || e.amount <= 0) return;
    this.deliveredGoods = true;
    const price = cargoDef(e.cargo).price;
    if (
      !offersSale({
        prompted: this.salePrompted,
        earned: this.economy.earned,
        playing: this.mode === 'play',
        price,
      })
    )
      return;
    this.salePrompted = true;
    const name = cargoName(e.cargo).toLowerCase();
    this.toasts.push(
      STR.sendStep.firstGoods(chipToken({ id: e.cargo, amount: '', short: false })),
      'good',
      [],
      {
        label: STR.market.sellThat(name),
        run: () => {
          this.ui.marketScreen.pick(e.cargo);
          this.screens.open(this.ui.marketScreen);
        },
      },
    );
  }

  /** What the goal line's steps read of the game (`goalLine.ts`). */
  /**
   * A station or building tool opened beside the player's track: the dock now stands over the
   * bottom left of the field, and may cover the track end the next step is built at. Pan the
   * picture, once, so the end stands in the free field.
   */
  private frameTrackEnd() {
    if (this.mode !== 'play' || this.build.tool.kind === 'none') return;
    const b = this.builder;
    const gates = b
      .depots()
      .flatMap((d) => stationGates(d.def.id, d.x, d.y, d.rot).map((g) => ({ x: g.x, y: g.y })));
    const net = depotNetwork(this.track, gates);
    let end: { x: number; y: number } | null = null;
    let far = 0;
    for (const k of net) {
      const x = k % this.map.w;
      const y = surfaceY(Math.floor(k / this.map.w));
      const d = Math.min(...gates.map((g) => Math.abs(g.x - x) + Math.abs(g.y - y)));
      if (d > far) {
        far = d;
        end = { x, y };
      }
    }
    // the train being put together has a place of its own for its station
    const { goal } = this.trainLoop;
    // a works needs no rails: it goes by the depot nearest to what is on screen
    if (this.build.tool.kind === 'building') {
      const mid = worldToTile(this.camera.x, this.camera.y);
      const near = b.depots().sort((p, q) => p.distTo(mid.x, mid.y) - q.distTo(mid.x, mid.y))[0];
      if (near) [end, far] = [{ x: near.x, y: near.y }, 2];
    } else if (
      goal &&
      this.build.tool.kind === 'station' &&
      stationDef(this.build.tool.defId).depot
    ) {
      const at = depotSpot(this.trainLoop, this.build.tool.defId);
      if (at) [end, far] = [at, 2];
    } else if (goal && wantsStop(this.trainLoop, goal)) {
      const [at] = goalStop(this.trainLoop, goal).spots;
      if (at) [end, far] = [at, 2];
    }
    const canvas = this.app.canvas;
    const dock = document.getElementById('build-dock');
    if (!end || far < 2 || !dock) return;
    const cr = canvas.getBoundingClientRect();
    const w = tileToWorld(end.x + 0.5, end.y + 0.5);
    const s = this.camera.worldToScreen(w.x, w.y);
    const boxes = [...dock.children].map((c) => {
      const r = c.getBoundingClientRect();
      return {
        left: r.left - cr.left,
        top: r.top - cr.top,
        right: r.right - cr.left,
        bottom: r.bottom - cr.top,
      };
    });
    const topBar = document.getElementById('topbar')?.getBoundingClientRect().bottom ?? 0;
    const [dx, dy] = frameShift(
      s.x,
      s.y,
      { w: cr.width, h: cr.height, top: topBar - cr.top },
      boxes,
    );
    if (dx || dy) this.camera.pan(-dx, -dy);
  }

  private goalState(): GoalState {
    const b = this.builder;
    const gates = new Set<number>();
    for (const d of b.depots())
      for (const g of stationGates(d.def.id, d.x, d.y, d.rot)) gates.add(g.y * this.map.w + g.x);
    const trainSent = this.fleet.trains.length > 0;
    // the first two steps count only track joined to a depot's rails; a train sent implies both,
    // so the walk is skipped then
    let trackLaid = trainSent;
    let harvester = trainSent;
    if (!trainSent) {
      const net = depotNetwork(
        this.track,
        b.depots().flatMap((d) => stationGates(d.def.id, d.x, d.y, d.rot)),
      );
      trackLaid = trackBeyondGates(net, gates);
      harvester = farmHaltPlaced(b.stations, (s) =>
        b.platformTiles(s).some((p) => net.has(this.track.key(p.x, p.y))),
      );
    }
    return {
      trackLaid,
      harvester,
      trainSent,
      delivered: this.deliveredGoods,
      earned: this.economy.earned,
      // the step asks for a town station with a platform; two passenger stations make contracts
      // possible too, but they are not what the line asked for
      contractPossible:
        this.contracts.canGenerate() &&
        townStationReady(b.stations, (s) => b.platformTiles(s).length),
      offers: this.contracts.offers.length,
      contractTaken:
        this.contracts.active.length > 0 ||
        this.contracts.stats.completed > 0 ||
        this.contracts.stats.failed > 0,
      contract: this.goalContract(),
    };
  }

  /** The active contract the goal line follows: the one that runs out first. */
  private goalContract(): GoalContract | null {
    const c = [...this.contracts.active].sort((a, b) => a.expires - b.expires)[0];
    if (!c) return null;
    const window = this.contracts.speedWindow(c, this.clock.time);
    return {
      amount: c.amount,
      delivered: c.delivered,
      quick: window ? { bonus: moneyRich(window.bonus), days: window.left / daySeconds() } : null,
      cargo: namesRich([c.cargo]),
      from: this.builder.stationById(c.originId)?.name ?? '?',
      to: this.builder.stationById(c.destId)?.name ?? '?',
      payout: moneyRich(c.payout),
      daysLeft: Math.max(0, (c.expires - this.clock.time) / daySeconds()),
      train: c.trainId === null ? null : (this.fleet.byId(c.trainId)?.name ?? null),
    };
  }

  /** The goal line says how a contract ended, for a while: the money earned, or what went wrong. */
  private sayContractEnd(c: Contract, failed: boolean, paid?: PayoutParts) {
    const G = STR.goal;
    const to = this.builder.stationById(c.destId)?.name ?? '?';
    const cargo = namesRich([c.cargo]);
    const held = failed && c.delivered < 1 ? this.contractJobs.heldBack(c) : null;
    const amount = failed ? this.contracts.failFine(c) : 0;
    const fine = failed ? moneyRich(amount) : '';
    const text = failed
      ? held
        ? amount > 0
          ? G.contractFailedHeld(Math.floor(c.delivered), c.amount, cargo, fine, namesRich([held]))
          : G.contractFailedHeldFree(Math.floor(c.delivered), c.amount, cargo, namesRich([held]))
        : amount > 0
          ? G.contractFailed(Math.floor(c.delivered), c.amount, cargo, fine)
          : G.contractFailedFree(Math.floor(c.delivered), c.amount, cargo)
      : // the money actually paid, and what the streak gives the next contract
        [
          // the total here; the toast of the same moment carries how it was made up
          G.contractDone(c.amount, cargo, to, STR.contracts.paid(moneyRich(paidOf(c, paid).total))),
          streakNextLine(
            this.contracts.stats.streak,
            this.contracts.streakBonusShare(this.contracts.stats.streak),
          ),
        ]
          .filter(Boolean)
          .join(' ');
    this.ui.goalLine.say(text, failed, failed ? 14000 : 9000, performance.now());
  }

  /** goods waiting at a stop with no train there: say so, quietly, once in a while */
  private tellGoods(dt: number) {
    this.goodsClock += dt;
    if (this.goodsClock < 6 || this.clock.speedIndex === 0) return;
    this.goodsClock = 0;
    for (const st of this.builder.stations) {
      if (st.def.depot || st.occupants.size > 0 || st.capacity <= 0) continue;
      if (st.totalStored() < 0.6 * st.capacity) continue;
      const last = this.goodsToldAt.get(st.id) ?? -1e9;
      if (this.moneyClock - last < 120) continue;
      this.goodsToldAt.set(st.id, this.moneyClock);
      sfx('train.goods', { pos: { x: st.x, y: st.y } });
      return;
    }
  }

  /**
   * Tell the player of the money that moved a moment ago: the coin sound, once for each merged
   * burst of what was really credited, with its amount (`MoneyFeed`). A spend is silent.
   */
  private tellMoney(dt: number) {
    this.moneyClock += dt;
    const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    for (const b of this.moneyFeed.due(this.moneyClock)) {
      const spend = b.source === 'spend';
      if (!spend) {
        const payout = b.source === 'contract';
        // a sale's coin comes after the phrase of the stop that made it; a payout's goes with its fanfare
        // the towns pay every game hour: the number shows, with no coin
        if (b.source !== 'town')
          sfx('cash.earn', { amount: b.amount, pos: b.at, payout, delay: payout ? 0 : 0.9 });
        // the first money of the save, and the round numbers after it; they can land with a
        // contract's own stinger, and one plays (`pickStinger`, in `drawFrame`)
        const was = this.economy.earned - b.amount;
        if (was <= 0.5) this.queueStinger(1);
        [1000, 10000, 100000].forEach((n, i) => {
          if (was < n && this.economy.earned >= n) this.queueStinger(6 + i);
        });
      }
      const text = (spend ? '-' : '+') + fmtMoney(b.amount);
      // in the world where it happened; and at the counter when it has no place, or is a payout
      // (the player may be looking elsewhere), or is a spend worth showing
      const payout = b.source === 'contract';
      if (b.at && !spend) this.floaters.money(b.at.x, b.at.y, text, still, payout);
      const anchor = this.resourceBar.moneyRect();
      const atCounter = spend ? spendIsShown(b.amount) : !b.at || b.source === 'contract';
      if (anchor && atCounter)
        this.moneyFloaters.show(text, spend ? 'spend' : 'gain', anchor, payout);
    }
  }

  /** The goal line, from what the game holds now; the handover is the advisor's first tip, else the next age. */
  private updateGoalLine(tips: Tip[]) {
    const line = this.ui.goalLine;
    // the overview is the map as a whole: the line does not float over it
    line.setAway(this.viewTarget === 1);
    if (this.mode !== 'play' || !line.visible) {
      line.root.style.display = 'none';
      return;
    }
    const state = this.goalState();
    // the cargo the line names is the Farm Halt's, whatever other station stands first in the list
    const first =
      this.builder.stations.find((s) => s.def.id === 'farm') ??
      this.builder.stations.find((s) => !s.def.depot && s.def.produces.length > 0);
    const cargo = first?.def.produces[0]?.cargo ?? 'wheat';
    const words: GoalWords = {
      ...goalKeys(),
      harvesterName: stationDef('farm').name,
      townName: stationDef('town').name,
      cargoName: namesRich([cargo]),
      marketName: STR.topbar.market,
      contractsName: STR.topbar.contracts,
      dispatchLabel: STR.depot.dispatch,
    };
    const ages = ageStatus(this.economy.tier, this.ageSnapshot());
    const era = eraView(ages, this.economy.tier);
    const nextAt = nextAge(this.economy.tier);
    const next = nextAt === null ? undefined : ages[nextAt];
    const nextOne =
      era.percent !== undefined && next
        ? { name: ageName(next.id), percent: era.percent, need: needText(ages) || undefined }
        : null;
    const grow = this.growLine(words);
    line.update(
      goalView(state, words, { grow, tip: tips[0]?.text ?? null, nextAge: nextOne }),
      performance.now(),
    );
  }

  /**
   * The first purchase: once a contract is done, the money is for land. It stays until the first
   * chunk beyond the start land is owned, and only names a chunk the player can see and, in time, pay.
   */
  private growLine(words: GoalWords): string | null {
    if (this.contracts.stats.completed === 0 || this.regions.ownedCount() > this.regions.startCount)
      return null;
    const i = this.regions.unlocked.findIndex((u, k) => !u && this.regions.isRevealed(k));
    if (i < 0) return null;
    return STR.goal.grow(words.keys.overview, fmtMoney(this.regions.price(i)));
  }

  /** Plain-language tips for the advisor, worst first. */
  private computeTips(): Tip[] {
    const tips: Tip[] = [];
    const T = STR.advisor.tips;
    const b = this.builder;
    if (this.mode !== 'play') return tips;
    for (const n of this.notices.list) {
      if (n.kind !== 'bad' && n.kind !== 'warn') continue;
      const t = n.target?.kind === 'train' ? this.fleet.byId(n.target.id) : null;
      if (t?.state === 'noFuel')
        tips.push({
          key: n.key,
          kind: 'bad',
          text: t.outOfRods ? T.noRods(t.name) : T.outOfFuel(t.name),
        });
      else if (t?.state === 'noPower')
        tips.push({ key: n.key, kind: 'bad', text: T.noPower(t.name) });
      else if (n.key.endsWith(':wire'))
        tips.push({ key: n.key, kind: 'warn', text: T.unwired(n.text.split(':')[0]) });
      else if (n.key.endsWith(':orphan'))
        tips.push({ key: n.key, kind: 'bad', text: T.noPlatform(n.text.split(':')[0]) });
      else if (n.key.endsWith(':held') || (t && t.blocked && t.blockedTime > 20))
        tips.push({ key: n.key, kind: 'warn', text: T.blocked(t?.name ?? '?') });
    }
    if (this.lastFailedContract)
      tips.push({ key: 'failed', kind: 'warn', text: T.failed(this.lastFailedContract) });
    // a famine at any store; else the first store whose food lasts its residents and crews less
    // than two weeks; a train's crew pays at its next store, so it is left out
    if (this.stores.all().some((s) => s.famine))
      tips.push({ key: 'famine', kind: 'bad', text: T.famine });
    else {
      for (const [at, n] of eaters(this.houses, b))
        if (at.get('food') < n * rules.wheatPerCrew * 2) {
          tips.push({ key: 'wheat', kind: 'warn', text: T.lowWheat(this.stores.label(at)) });
          break;
        }
    }
    // the depot is a station too: a first line needs one station beside it, and the goal line says
    // how to build it, so the advisor only speaks once there is a station and no train
    if (b.stations.some((s) => !s.def.depot) && !this.fleet.trains.length)
      tips.push({ key: 'notrain', kind: 'info', text: T.noTrain });
    const idle = this.inventory.free('loco').length;
    // a train still on its first load is the player's work in progress, not a reason to dispatch another
    const busy = this.fleet.trains.some((t) => t.state === 'loading' || t.state === 'waiting');
    if (idle > 0 && this.fleet.trains.length > 0 && !busy && this.deliveredGoods)
      tips.push({ key: 'idle', kind: 'info', text: T.idleStock(idle) });
    const steam = this.fleet.trains.some((t) => t.hasSteam);
    if (
      steam &&
      !b.stations.some((s) => s.producedCargo().includes('water')) &&
      !b.decorHas('water_tower')
    )
      tips.push({ key: 'water', kind: 'warn', text: T.noWater });
    const fired = hasResearch('wood_firing') || hasResearch('oil_firing');
    if (steam && !fired && (this.stores.totals().get('coal') ?? 0) < 10 && !b.buildingHas('kiln'))
      tips.push({ key: 'coal', kind: 'warn', text: T.lowCoal });
    // a store full of a good
    tips.push(...fullStoreTips(this.stores));
    const offers = this.contracts.offers.length;
    if (offers > 0 && !this.contracts.active.length)
      tips.push({ key: 'offers', kind: 'info', text: T.offers(offers) });
    const buyable = this.regions.unlocked.findIndex((u, i) => !u && this.regions.isRevealed(i));
    if (buyable >= 0 && this.economy.money >= this.regions.price(buyable) * 1.5)
      tips.push({
        key: 'chunk',
        kind: 'info',
        text: T.chunk(fmtMoney(this.regions.price(buyable))),
      });
    return tips.slice(0, 8);
  }

  /** The outliner, the overview's town list, the depot's gate mark and the traced train path. */
  private updateTrainMarks(dt: number) {
    this.outliner.update(dt);
    if (this.viewTarget === 1) this.townPanel.render();
    if (this.spawnMarkTimer > 0) {
      this.spawnMarkTimer -= dt;
      const sp = this.world.getStructure('spawn-preview');
      if (sp) sp.alpha = 0.5 + 0.5 * Math.abs(Math.sin(this.spawnMarkTimer * 6));
      if (this.spawnMarkTimer <= 0) this.world.removeStructure('spawn-preview');
    }
    if (this.hoverTrain && !this.fleet.byId(this.hoverTrain.id)) this.setHoverTrain(null);
    if (!this.hoverTrain && this.pathHighlight.length) this.applyPathHighlight([]);
    if (this.hoverTrain) {
      this.pathTimer += dt;
      if (this.pathTimer > 0.5) {
        this.pathTimer = 0;
        this.applyPathHighlight(this.hoverTrain.predictPath(this.track, this.builder, 2));
      }
    }
  }
  setHoverTrain(t: Train | null) {
    this.hoverTrain = t;
    this.pathTimer = 1;
    if (!t) this.applyPathHighlight([]);
  }
  /**
   * How high over the rails at (x, y) a train rides, world px: one that `floats` rides the top of
   * its guideway's beam, its skirts down the sides.
   */
  private beamUp(floats: boolean, x: number, y: number) {
    return floats && carriesBeam(this.track.get(Math.round(x), Math.round(y)))
      ? BEAM_RIDE * UP_TILE_PX
      : 0;
  }
  /** Where vehicle `i` of `t` is drawn with its wheels at tile position (x, y), in world pixels. */
  private trainPoint(t: Train, x: number, y: number, i = 0) {
    const w = tileToWorld(x, y),
      gauge = t.locoDef?.gauge,
      up = gauge === 'hyperloop' ? TUBE_FLOOR * UP_TILE_PX : this.beamUp(gauge === 'maglev', x, y);
    // the line it is on, where another passes over or under it
    const axis = Math.abs(Math.cos(t.poses[i]?.heading ?? 0)) > 0.7 ? 'x' : 'y',
      floats = gauge === 'maglev' || gauge === 'hyperloop';
    return {
      x: w.x,
      y: w.y + this.world.railOn(x, y, t.levelAt(i), floats ? axis : undefined) - up,
    };
  }
  /** The train whose cars lie under the cursor in the field view (nearest car within reach). */
  private trainUnderMouse(): Train | null {
    const m = this.camera.screenToWorld(this.input.mouseX, this.input.mouseY);
    return trainAt(this.fleet.trains, m, (t, x, y, i) => this.trainPoint(t, x, y, i));
  }
  /** Pick a train in the field view: its path lights up, its panel opens, the camera follows it. */
  selectFieldTrain(t: Train | null) {
    if (t) this.follow.start(t.id);
    else this.follow.stop();
    if (this.fieldSelected === t) return;
    this.fieldSelected = t;
    this.trainRenderer.selectedId = t ? t.id : null;
    this.trainPanel.show(t);
    if (t) {
      this.build.select(null);
      this.build.selectBuilding(null);
      this.build.selectDecor(null);
      this.build.selectLandmark(null);
    }
    this.setHoverTrain(t);
  }
  /**
   * A situation's map badge takes the left press over it: the window opens, and the press is
   * dropped before the train pick and the build tool read it. The hand shows while over one.
   */
  private claimBadgeClick(active: boolean) {
    const inp = this.input;
    const m = this.camera.screenToWorld(inp.mouseX, inp.mouseY);
    const over = active && this.situationBadges.at(m.x, m.y) !== null;
    this.app.canvas.style.cursor = over ? 'pointer' : '';
    if (!over || !inp.buttonPressed.has(0)) return;
    this.situationBadges.tap(m.x, m.y);
    inp.buttonPressed.delete(0);
    inp.buttons.delete(0);
    inp.clicks = inp.clicks.filter((c) => c.button !== 0);
  }
  /**
   * A place marked for the goal's station takes the press on it while the track tool, or none, is
   * in hand: the station comes to hand there, and the next click builds it.
   */
  private claimSpotClick(active: boolean) {
    const inp = this.input;
    const { goal } = this.trainLoop;
    const kind = this.build.tool.kind;
    if (!active || !goal || !inp.buttonPressed.has(0) || (kind !== 'none' && kind !== 'track'))
      return;
    if (!wantsStop(this.trainLoop, goal)) return;
    const t = this.hoverTile;
    const stop = goalStop(this.trainLoop, goal);
    if (!stop.spots.some((p) => p.x === t.x && p.y === t.y)) return;
    this.build.setTool({ kind: 'station', defId: stop.defId });
    inp.buttonPressed.delete(0);
    inp.buttons.delete(0);
    inp.clicks = inp.clicks.filter((c) => c.button !== 0);
  }
  private updateFieldTrains(active: boolean, dt: number) {
    if (this.fieldSelected && !this.fleet.byId(this.fieldSelected.id)) this.selectFieldTrain(null);
    const canPick = active && this.build.tool.kind === 'none';
    const hover = canPick ? this.trainUnderMouse() : null;
    if (hover !== this.fieldHover) {
      this.fieldHover = hover;
      this.trainRenderer.setHover(hover ? hover.id : null);
      if (!this.fieldSelected || hover) this.setHoverTrain(hover ?? this.fieldSelected);
    }
    if (canPick) {
      const clicks = this.input.clicks;
      for (let i = clicks.length - 1; i >= 0; i--) {
        if (clicks[i].button !== 0) continue;
        if (hover) {
          this.selectFieldTrain(hover);
          clicks.splice(i, 1);
        } else if (this.fieldSelected) this.selectFieldTrain(null);
      }
    }
    if (this.fieldSelected) this.trainPanel.update(dt);
  }
  get selectedTrain() {
    return this.fieldSelected;
  }
  /** Pick a train from the outliner: from the overview, the camera lands on it first. */
  pickTrain(t: Train) {
    if (this.viewTarget === 1) this.focusTrain(t);
    this.selectFieldTrain(t);
  }
  /** What the camera shows, in world pixels. */
  viewRect() {
    return this.camera.viewRect();
  }
  /**
   * Where a tile point is drawn, its ground's height included, in world pixels; in a tunnel or a
   * cutting that is the bed, where a train inside is drawn, and not the hill over it.
   */
  tilePoint(x: number, y: number, level = 0) {
    const w = tileToWorld(x, y),
      tx = Math.floor(x + 0.5),
      ty = Math.floor(y + 0.5);
    const lift =
      level || this.track.get(tx, ty)?.bore
        ? this.world.railOn(x, y, level)
        : this.builder.underground.bedAt(tx, ty) === undefined
          ? this.world.elevationOf(tx, ty)
          : this.world.railAt(x, y).dz;
    return { x: w.x, y: w.y + lift };
  }
  stuckFor(id: number) {
    return this.stuckNow.get(id) ?? null;
  }
  /**
   * The first worn piece is a notice with a target and the game runs on; the first piece to fail
   * stops the game, shows it and opens the window, which resumes at the earlier speed on closing.
   */
  private onFirstWear(kind: 'degraded' | 'unusable', x: number, y: number) {
    if (kind === 'degraded') {
      this.notices.push(
        {
          key: 'track:wearing',
          kind: 'warn',
          type: 'trackworn',
          text: STR.notice.trackWearing,
          target: { kind: 'tile', x, y },
        },
        180,
      );
      return;
    }
    // only a pause this window took is its to end: a menu or popup may hold one already
    const took = !this.paused;
    const resume = () => {
      // a menu that opened over the window paused first and closed it after: the menu's close ends it
      if (this.ui.menuOpen) return;
      this.resumeGame();
      // the Depot, or another screen, may stand where the window stood: the clock is its to hold
      this.holdForScreen(this.screens.holdsClock);
    };
    this.pauseGame();
    this.lookAtTile({ x, y });
    const screen = this.ui.wearAlert;
    screen.onDismiss = () => {
      screen.onDismiss = null;
      if (took) queueMicrotask(resume);
    };
    screen.show(x, y);
  }
  /** Keep the camera on the train followed; a train gone ends the following. */
  private followTrain(dt: number) {
    const find = (id: number) => {
      const t = this.fleet.byId(id);
      if (!t) return undefined;
      const p = t.poses[0];
      return p ? this.trainPoint(t, p.x, p.y) : null;
    };
    const to = this.follow.step(this.camera, find, dt);
    if (to) this.camera.centerOn(to.x, to.y);
  }
  private applyPathHighlight(legs: { x: number; y: number }[][]) {
    for (const leg of this.pathHighlight)
      for (const p of leg) this.world.setTrackTint(p.x, p.y, 0xffffff);
    this.pathHighlight = legs;
    this.overview.highlight = legs;
    legs.forEach((leg, i) => {
      const col = i === 0 ? 0x8ae0f0 : i === 1 ? 0xe0b060 : 0xd8d0c0;
      for (const p of leg) this.world.setTrackTint(p.x, p.y, col);
    });
  }

  focusTrain(t: Train) {
    const p = t.poses[0];
    if (!p) return;
    const following = this.follow.trainId === t.id;
    this.screens.close();
    this.returnToRts(p.x, p.y);
    if (following) this.follow.start(t.id);
  }
  /**
   * Go with a train just sent out: near enough to see it well, its gate in view. No panel opens; a
   * click on the train opens it as ever.
   */
  watchTrain(t: Train) {
    const p = t.poses[0];
    if (!p) return;
    this.screens.close();
    this.selectFieldTrain(null);
    this.returnToRts(p.x, p.y);
    if (this.camera.farLevel === 0) {
      this.camera.zoomIndex = WATCH_ZOOM;
      this.camera.zoom = ZOOM_STEPS[WATCH_ZOOM];
      const at = this.trainPoint(t, p.x, p.y);
      this.camera.centerOn(at.x, at.y);
    }
    this.follow.start(t.id);
  }
  /** Look at a depot behind the dimmed screen and mark the gate a train would leave by. */
  peekDepot(depot: Station, gate: { x: number; y: number } | null) {
    this.follow.note('jump');
    const p = tileToWorld(depot.cx + 0.5, depot.cy + 0.5);
    this.camera.zoomIndex = 2;
    this.camera.zoom = ZOOM_STEPS[2];
    this.camera.centerOn(p.x, p.y);
    // the camera stands at the depot now: `setView` would fly it back to where the field was left
    this.showView(0);
    this.spawnMarkTimer = gate ? 6 : 0;
    if (gate) {
      const sp = this.world.setStructure('spawn-preview', gate.x, gate.y, 'terrain/ghost_ok', 30);
      sp.alpha = 0.9;
    } else this.world.removeStructure('spawn-preview');
  }
  /** Take down the gate mark `peekDepot` put up. */
  endDepotPeek() {
    this.world.removeStructure('spawn-preview');
  }
  /** The camera as a save keeps it: the field's, also while the far view is up. */
  private savedCamera() {
    const { x, y, zoomIndex } = this.camera;
    const f = this.fieldCamera;
    return f && this.viewTarget === 1 ? { x: f.x, y: f.y, zoomIndex: f.step } : { x, y, zoomIndex };
  }
  /** The camera over a world point (the minimap). */
  centerCamera(wx: number, wy: number) {
    // a pan from the minimap closes the tooltips as the field's own pans do
    this.tooltip.stack.closeAll();
    this.follow.note('pan');
    this.fieldCamera = null;
    this.camera.centerOn(wx, wy);
  }

  // ---------------------------------------------------------------- frame
  /** messages of loop errors already toasted this session */
  private readonly frameErrors = new Set<string>();
  /**
   * A loop callback threw and the loop carried on: stop the game storing itself, since the throw
   * may have left it half-applied, log it with its stack every time, and toast each distinct
   * message once, so an error repeating every frame does not flood the screen.
   */
  private frameError(err: unknown, phase: LoopPhase) {
    this.autosavePause.trip();
    console.error(`[loop] ${phase} threw; the game keeps running`, err);
    const message = err instanceof Error ? err.message : String(err);
    if (this.frameErrors.has(message)) return;
    this.frameErrors.add(message);
    this.toasts.push(STR.debug.frameError(message), 'warn');
  }
  /** The sound reads the camera and the trains: where each is on screen, and whether time runs. */
  private updateTrainSound(dt: number) {
    const v = this.audioView;
    v.w = this.camera.viewW;
    v.h = this.camera.viewH;
    v.zoom = this.camera.zoom;
    // the plan view hears nothing of the trains on the ground
    audio.setView(this.viewTarget === 0 ? v : null);
    audio.noIncomeYet ??= () => this.economy.earned === 0;
    audio.focusTrain = this.fieldSelected?.id ?? this.follow.trainId ?? null;
    audio.updateTrains(
      dt,
      this.mode === 'play' ? this.fleet.trains : [],
      this.clock.speed,
      this.paused || this.menuOpen || this.clock.speed <= 0,
    );
  }
  private render(alpha: number, dt: number) {
    try {
      this.drawFrame(alpha, dt);
    } finally {
      // input is read once per frame: a frame that throws must not replay its keys and clicks
      this.input.endFrame();
    }
  }
  /**
   * The lines below that show through the ground: all of them while tunnels are being laid or
   * taken, else the one picked or about to be taken up and that of the picked train. The tunnel a
   * drag plans shows too.
   */
  private showBores() {
    const { below, stretchPreviews, boreTargeted, selectedBore } = this.build,
      { bores } = this.world;
    bores.ghost(stretchPreviews.of, stretchPreviews.ok ? OK_TINT : BAD_TINT);
    if (!this.builder.bores.length) return;
    const t = this.fieldSelected,
      round = (v: number) => Math.floor(v + 0.5),
      ridden = new Set(
        (t?.poses ?? []).flatMap((p, i) =>
          t!.belowAt(i) ? [this.builder.boreAt(round(p.x), round(p.y) + BELOW)] : [],
        ),
      );
    this.world.revealBores(
      (b) => below || b === selectedBore || b === boreTargeted || ridden.has(b),
    );
    bores.mark(boreTargeted, BAD_TINT);
  }
  private drawFrame(alpha: number, dt: number) {
    this.camera.viewW = this.app.screen.width;
    this.camera.viewH = this.app.screen.height;
    this.camera.setLand(this.regions.revealedBounds());
    this.handleInput(dt);
    // the zoom decides which view it is, whoever moved it
    this.showView(this.camera.farLevel > 0 ? 1 : 0);
    this.closeTipsOnChange();
    this.followTrain(dt);
    this.stepLandPan(dt);
    this.playStinger();
    this.camera.update(dt);
    this.updateViewBlend(dt);
    // the beds follow the store: a dig or a fill that moves no ground is heard of nowhere else
    if (this.builder.underground.version !== this.dugSeen) {
      this.dugSeen = this.builder.underground.version;
      this.railsDirty = true;
    }
    if (this.railsDirty) this.refreshRails();
    this.showBores();
    if (this.bridgesDirty) this.refreshBridges();
    this.world.waterLife = 1 - ramp(this.camera.farness, 0, 0.4);
    this.world.paused = !this.clock.speed;
    this.world.animate(dt);
    this.world.applyCamera(this.camera);
    this.layoutViews();
    this.trackXray.draw(
      this.app.renderer,
      this.mode === 'play' && this.build.tool.kind === 'track' && this.viewBlend === 0,
    );
    {
      // a tool that needs a deposit shows every tile of it
      const t = this.build.tool;
      this.world.markDeposits(
        this.mode === 'play' && t.kind === 'building'
          ? (buildingDefOf(t.defId)?.deposit ?? null)
          : null,
      );
    }
    this.updateCursor();
    this.overhead.setGlass(this.world.glassShown);
    // the wires keep a pixel on screen at every zoom
    const scale = this.camera.zoom * this.app.renderer.resolution;
    this.overhead.zoom(scale);
    this.powerLines.zoom(scale);
    // from the far zoom steps the pylons show a plainer picture of themselves
    const farPosts = this.camera.zoom <= FAR_POSTS;
    if (farPosts !== this.farPosts) {
      this.farPosts = farPosts;
      this.postsStale = true;
    }
    if (this.postsStale) this.stringPower();
    this.overhead.update(this.world.landscape.surfaceVersion);
    this.vehicleTextures?.look({
      view: this.camera.viewRect(),
      zoom: this.camera.zoom,
      targetZoom: this.camera.targetZoom,
      resolution: this.app.renderer.resolution,
      speed: this.clock.speed,
    });
    this.trainWait += dt;
    if (this.camera.farness < FAR_CALM.from || this.trainWait >= FAR_CALM.trains) {
      this.trainRenderer.update(this.fleet.trains, this.clock.stepAlpha(alpha), this.trainWait);
      this.powerLines.veil(this.trainRenderer.bodies);
      this.trainWait = 0;
    }
    this.vehicleTextures?.step();
    this.world.treeSway.fadeAround(this.trainRenderer.positions(), dt);
    // the tube opens round the selected pod, so it is seen where it runs
    const head = this.fieldSelected?.headPos ?? null;
    this.world.tubes.open(this.fieldSelected?.pod ? head : null);
    this.world.spans.open(head);
    const night = this.settings.dayNight ? nightness(this.clock.dayFraction) : 0;
    // the day breaks: a chime as the night falls below half, while the clock runs
    if (this.settings.dayNight && this.clock.speedIndex > 0 && this.lastNight > 0.5 && night <= 0.5)
      sfx('day.break');
    this.lastNight = night;
    const rainI = this.settings.weather && this.weather.kind === 'rain' ? this.weather.visible : 0;
    // snow makes no puddles, no rings on the water and no sound
    const wetI = this.season === 'winter' ? 0 : rainI;
    const fogI = this.settings.weather && this.weather.kind === 'fog' ? this.weather.visible : 0;
    this.dayNight.update(this.clock.dayFraction, this.settings.dayNight, rainI);
    this.rain.update(
      dt,
      this.viewTarget === 0 ? rainI : 0,
      this.camera.viewW,
      this.camera.viewH,
      this.weather.wind,
      this.camera,
      this.season === 'winter',
    );
    this.world.puddles.update(
      dt * this.clock.speed,
      this.viewTarget === 0 ? wetI : 0,
      this.camera.viewRect(),
      this.camera.zoom,
    );
    this.valleyMist.update(
      this.clock.speed ? dt : 0,
      this.viewTarget === 0 ? fogI : 0,
      this.camera.viewRect(),
      this.weather.wind,
    );
    this.coat.update(dt);
    this.fog.update(
      dt,
      this.viewTarget === 0 ? fogI : 0,
      this.camera.viewRect(),
      this.camera.viewW,
      this.camera.viewH,
      this.weather.wind,
    );
    this.storm.update(
      this.clock.speed ? dt : 0,
      this.viewTarget === 0 && this.settings.weather && this.weather.wind.level === 'storm',
      this.camera.viewW,
      this.camera.viewH,
    );
    this.groundLights.update(this.builder.stations, this.fleet.trains, night);
    this.world.setTrackNight(night);
    this.overhead.setNight(night);
    this.powerLines.setNight(night);
    this.world.setWindowNight(night);
    this.trainRenderer.setWindowNight(night);
    audio.updateAmbience(
      wetI,
      night,
      this.settings.weather && this.weather.wind.level === 'storm' ? 1 : 0,
    );
    this.updateTrainSound(dt);
    this.aspectTimer += dt;
    if (this.aspectTimer > 0.1) {
      this.aspectTimer = 0;
      this.updateSignals(dt);
      if (this.legacySupplyPending) this.fillLegacySupply();
    }
    this.bobTime += dt;
    for (const id of this.orphaned) {
      const s = this.builder.stationById(id);
      const m = this.world.getStructure(`warn:${id}`);
      if (s && m) m.y = this.world.surfacePoint(s.x, s.y).y - 54 + Math.sin(this.bobTime * 4) * 3;
    }
    this.hud.setWeather(
      this.settings.weather
        ? STR.hud.weather(SEASON_FX[this.season ?? 'spring'].label, this.weather.label(this.season))
        : '',
    );
    this.glows.update(this.builder.stations, this.fleet.trains, night);
    this.smoke.update(
      this.fleet.trains,
      dt * this.clock.speed,
      this.settings.smoke,
      this.weather.wind,
      this.dayNight.color,
    );
    this.peopleRenderer.update(this.people, dt * this.clock.speed);
    this.world.desertWind.update(
      this.clock.speed ? dt : 0,
      this.weather.wind,
      this.camera.viewRect(),
    );
    if (this.camera.farness < FAR_CALM.from)
      this.world.blow(
        this.clock.speed ? dt : 0,
        this.weather.wind,
        this.season ?? 'spring',
        this.camera.viewRect(),
      );
    else this.world.rest();
    this.world.wind = this.weather.wind;
    const cold = this.settings.weather;
    this.world.setFrost(
      cold ? this.weather.frost : 0,
      cold ? frostADay(this.clock.day, this.weather.kind, this.weather.visible) : 0,
      this.season === 'winter' && this.weather.kind === 'rain' ? this.weather.visible : 0,
      (dt * this.clock.speed) / daySeconds(),
    );
    // paused, the weather does not tick, so a rain that began (or a setting turned on) meanwhile
    // would stay invisible: let what shows catch up with the weather in force in real time
    if (!this.clock.speed && this.settings.weather)
      this.weather.visible +=
        (this.weather.intensity - this.weather.visible) * Math.min(1, dt * 0.6);
    this.world.rain =
      this.weather.kind === 'rain' && this.season !== 'winter' ? this.weather.visible : 0;
    this.world.buildingLife.update(
      this.clock.speed ? dt : 0,
      this.weather.wind,
      this.camera.viewRect(),
    );
    const dusk = this.settings.dayNight ? nightness(this.clock.dayFraction) : 0;
    this.world.ambient.update(this.clock.speed ? dt : 0, dusk);
    this.world.iceLife.update(
      this.clock.speed ? dt : 0,
      dusk,
      this.camera.viewRect(),
      this.camera.farness < FAR_CALM.from,
    );
    this.world.wildlife.update(this.clock.speed ? dt : 0, this.camera.viewRect(), {
      wind: this.weather.wind,
      night: dusk,
      farness: this.camera.farness,
      trains: () => this.trainRenderer.positions(),
    });
    this.world.setAtmosphereTint(this.dayNight.color);
    this.world.tintDecks(this.dayNight.color, this.dayNight.overlay.alpha);
    const fieldActive =
      this.viewTarget === 0 &&
      this.viewBlend === 0 &&
      !this.input.overUi &&
      !this.screens.current &&
      !this.menuOpen;
    this.claimBadgeClick(fieldActive);
    this.claimSpotClick(fieldActive);
    this.updateFieldTrains(fieldActive, dt);
    // a brush stroke of the editor lasts from a press to its release
    if (!this.input.buttons.has(0) || this.input.buttonPressed.has(0)) this.editor?.endStroke();
    this.build.update(fieldActive);
    this.world.setGlassFloor(this.build.drillFloor);
    this.world.harvest.follow(
      fieldActive ? this.hoverTile : null,
      this.build,
      this.season ?? 'spring',
      this.build.placingAt(fieldActive ? this.hoverTile : null),
    );
    // the hovered tile's outline takes the colour the harvest layer gives it (#335)
    this.cursor.tint = this.world.harvest.outline;
    this.updateRtsTooltip();
    this.hud.menuHeld = this.paused;
    this.startClockOnFirstTrain();
    this.hud.update(this.economy);
    // the selected store, with the grid's power beside it; none but the grid in an empty world
    const shown = this.stores.selected ?? this.stores.grid;
    this.resourceBar.update(
      this.stores.withGrid(shown),
      this.stores.label(shown),
      this.stores.totals(),
      this.economy.money,
      this.economy.tier,
      this.trade.spending(),
      this.economy.ledger.window(),
    );
    this.hud.setFps(this.settings.showFps ? this.loop.fps : null);
    this.panelRefresh += dt;
    if (this.panelRefresh > 0.5) {
      this.panelRefresh = 0;
      this.resourceBar.refreshFlows();
      if (this.stationPanel.station) this.stationPanel.render();
      if (this.buildingPanel.building) this.buildingPanel.render();
      if (this.decorPanel.decor) this.decorPanel.render();
      this.screens.refresh();
      this.buildInfo.refresh();
    }
    this.noticeTimer += dt;
    if (this.noticeTimer > 0.5) {
      this.noticeTimer = 0;
      const jams = this.fleet.jamGroups();
      const stuck = this.traffic.stuckTrains(
        this.clock.time,
        this.fleet.trains,
        new Set(jams.flatMap((j) => j.ids)),
      );
      this.stuckNow = new Map(stuck.map((s) => [s.id, s.since]));
      this.notices.refresh({
        trains: this.fleet.trains,
        builder: this.builder,
        power: this.power,
        wear: this.builder.wear,
        stuck,
        jams,
        contracts: { board: this.contracts, now: this.clock.time },
        money: this.economy.money,
        researchWaits: researchWaits(this.research),
        shortTowns: this.houses.needs.shortTowns().flatMap(({ town, good }) => {
          const t = this.towns.byId(town);
          const hall = t && this.towns.station(t);
          return t && hall ? [{ town: t.name, good, x: hall.x, y: hall.y }] : [];
        }),
      });
      this.alerts.update(this.notices.list);
      if (this.speedBeforeAgeReady > 0 && !this.agePaused && this.clock.speedIndex === 0)
        this.agePaused = true;
      this.tellRouteBreaks();
      this.tellLowMoney();
      this.situationWindow.updateChips();
      this.eventDesk.pump();
      const tips = this.computeTips();
      this.advisor.update(tips, this.notices.list);
      this.updateGoalLine(tips);
      if (this.mode === 'play') {
        this.trainLoop.tick();
        this.goalMarks.set(marksOf(this.trainLoop));
      }
      this.ui.updateLoop();
      this.syncNoticeMarkers();
      this.syncContractMarker();
    }
    this.positionTrainMarkers();
    this.goalMarks.frame(
      this.bobTime,
      this.camera.zoom,
      this.viewTarget === 0 && this.viewBlend === 0,
    );
    if (this.junctionFlash && performance.now() / 1000 > this.junctionFlash.until)
      this.clearJunctionFlash();
    this.floaters.update(dt);
    this.tellMoney(dt);
    this.tellGoods(dt);
    this.startPieceHalos();
    this.halos.update(dt);
    this.workBars.sync([...this.builder.works(), ...this.houses.works()]);
    const running = this.situations.running.map((r) => ({
      uid: r.uid,
      ...r.place.focus,
      icon: eventIcon(situationIcon(r.id)),
    }));
    this.situationBadges.sync(running);
    this.overview.situations = running;
    // a house's drop wire strung again moves the masts that must not stand under it
    if (this.powerLines.update(dt)) this.overhead?.refresh();
    this.updateTrainMarks(dt);
    this.minimap.draw(this.minimapMarks());
    if (this.debug.open) this.updateDebug();
  }

  /** The track tiles the minimap marks, listed again only when the track changes. */
  private minimapTrack: {
    track: TrackGraph;
    version: number;
    tiles: { x: number; y: number }[];
    broken: { x: number; y: number }[];
  } | null = null;
  private minimapMarks() {
    let kept = this.minimapTrack;
    if (kept?.track !== this.track || kept.version !== this.track.version) {
      const tiles: { x: number; y: number }[] = [];
      for (const t of this.track.tiles()) tiles.push({ x: t.x, y: surfaceY(t.y) });
      const broken = [...this.builder.wear.unusable].map((k) => ({
        x: k % this.map.w,
        y: Math.floor(k / this.map.w),
      }));
      kept = this.minimapTrack = { track: this.track, version: this.track.version, tiles, broken };
    }
    return {
      track: kept.tiles,
      broken: kept.broken,
      stations: this.builder.stations.map((s) => ({ x: s.x, y: s.y })),
      trains: this.fleet.trains
        .filter((t) => t.poses.length)
        .map((t) => ({ x: t.poses[0].x, y: t.poses[0].y })),
    };
  }

  /**
   * The field's tooltip (#337, #361): what the pointer is on goes to the tooltip stack. With a
   * tool in hand the stack is the build controller's (#336), so the game leaves it alone.
   */
  private updateRtsTooltip() {
    if (this.viewTarget !== 0 || this.build.tool.kind !== 'none') return;
    this.hoverTip(this.fieldTip());
  }

  /** What the pointer is on in the field and its tooltip: a train, a station, a works, a tile. */
  private fieldTip(): HoverTip | null {
    const ht = this.fieldHover;
    const st = this.build.hoverStation;
    const bld = this.build.hoverBuilding;
    const { x, y } = this.hoverTile;
    if (ht)
      return {
        target: { kind: 'train', id: ht.id },
        doc: () => trainTip(this.trainSnap(ht), true),
      };
    if (st)
      return {
        target: { kind: 'station', id: st.id },
        doc: () => stationTip(this.stationSnap(st)),
      };
    if (bld)
      return {
        target: { kind: 'works', id: `${bld.x},${bld.y}` },
        doc: () => worksTip(this.worksSnap(bld)),
      };
    if (!inBounds(this.map, x, y)) return null;
    return {
      target: { kind: 'tile', x, y, tool: 'none' },
      doc: () => tileTip(this.tileSnap(x, y)),
    };
  }

  /**
   * Tell the tooltip stack where the pointer is (#361). Over the map it gets the target and a
   * builder it runs only once the pointer has rested there, so a sweep builds nothing. Over a
   * panel or out of the window the pointer has left; in the stack itself the stack follows it on
   * its own. Then the root's live content is rebuilt, wherever the pointer is (`update` keeps that
   * to 4 times a second).
   */
  private hoverTip(tip: HoverTip | null) {
    const stack = this.tooltip.stack;
    const inp = this.input;
    // under a screen or a menu the map has no tooltips: the pointer may rest where it was
    if (this.screens.current || this.menuOpen) return;
    if (inp.overTips) {
      // in a locked tooltip: the stack has the pointer
    } else if (inp.overUi || !inp.mouseInside) stack.leave();
    else {
      const build: TipBuild = tip ? tipBuild(this.atlas, tip.doc) : () => [];
      // a locked root goes on standing for its own target while the pointer moves on
      if (!stack.isLocked(0))
        this.tipLive =
          tip && LIVE_TIPS.has(tip.target.kind) ? { key: tipKey(tip.target), build } : null;
      stack.hover(tip && tipKey(tip.target), inp.mouseX, inp.mouseY, build);
    }
    if (this.tipLive) stack.update(this.tipLive.key, this.tipLive.build);
  }

  /**
   * Close the tooltip stack on what only the game sees (#361): a click on the map (the stack
   * closes itself on a click outside it, but only while a tooltip is open), a tool taken up, a
   * screen or a menu opening. The camera, the view switch and a load close it where they happen.
   */
  private closeTipsOnChange() {
    const was = this.tipsSaw;
    const now = {
      tool: this.build.tool.kind !== 'none',
      screen: this.screens.current,
      menu: this.menuOpen,
    };
    this.tipsSaw = now;
    if (
      this.input.buttonPressed.size > 0 ||
      (now.tool && !was.tool) ||
      (now.screen && now.screen !== was.screen) ||
      (now.menu && !was.menu)
    )
      this.tooltip.stack.closeAll();
  }

  // ---------------------------------------------------------------- tooltip snapshots (src/ui)
  /** The tooltip of what a name in a text leads to (`richLinks.ts`); null once it is gone. */
  linkTip(kind: LinkKind, to: string): TipDoc | null {
    const n = Number(to);
    const { tier } = this.economy;
    if (kind === 'vehicle')
      return vehicleTip(
        to,
        this.inventory.items.map((i) => i.defId),
      );
    if (kind === 'stationDef')
      return buildingDefTip({ kind: 'station', id: to, name: stationDef(to).name, tier: 0 }, tier);
    if (kind === 'worksDef')
      return buildingDefTip(
        { kind: 'building', id: to, name: buildingDef(to).name, tier: 0 },
        tier,
      );
    if (kind === 'train') {
      const t = this.fleet.byId(n);
      return t ? trainTip(this.trainSnap(t), true) : null;
    }
    if (kind === 'works') {
      const b = this.builder.buildings.get(n);
      return b ? worksTip(this.worksSnap(b)) : null;
    }
    const st = this.builder.stationById(n);
    return st ? stationTip(this.stationSnap(st)) : null;
  }

  private stationSnap(st: Station): StationSnapshot {
    return {
      name: st.name,
      level: st.level,
      work: st.work ? workSnap(st.work) : null,
      stored: st.shownStored(),
      capacity: st.capacity,
      biome: biomeAt(this.map, st.x, st.y),
      weeklyAtLevel1: weeklyOutput(1, 1, rules, st.def.id),
    };
  }
  private worksSnap(b: Building): WorksSnapshot {
    const def = buildingDefOf(b.id);
    return {
      name: def.name,
      // the recipe it runs at its level
      recipe: buildingRecipe(b),
      altIn: buildingAltIn(b) ?? undefined,
      laboratory: def.laboratory,
      status: BuildingPanel.statusKind(b, this.stores.worksStore(b)),
      work: b.work ? workSnap(b.work) : null,
      rate: b.rate,
    };
  }
  private trainSnap(t: Train): TrainSnapshot {
    const stop = nextStopId(t);
    const next = stop === null ? undefined : this.builder.stationById(stop);
    return {
      name: t.name,
      state: t.state,
      blocked: t.blocked,
      next: next?.name ?? null,
      cargo: t.totalCargo(),
      weight: t.weight,
      power: t.power,
    };
  }
  /** The piece on a tile with its line, as the toolbar names it: "Curve (Main Line)". */
  private trackName(x: number, y: number): string | null {
    const p = this.track.get(x, y);
    if (!p) return null;
    const L = STR.toolbar.trackClass;
    const line = p.cls2 && p.cls2 !== p.cls ? `${L[p.cls]} × ${L[p.cls2]}` : L[p.cls];
    return `${content.track.pieces[p.kind]?.name ?? p.kind} (${line})`;
  }
  /** The health and state of the track on a tile, for its tooltip; none where nothing wears. */
  private wearAt(x: number, y: number): TileSnapshot['wear'] {
    const p = this.track.get(x, y);
    if (!p || !wearsAtAll(p)) return null;
    const { health, bedding } = p.wear;
    const percent = health > 0 ? Math.max(1, Math.round(health * 100)) : 0;
    return { percent, state: stateOf(p), bedding };
  }
  private tileSnap(x: number, y: number): TileSnapshot {
    const dec = this.builder.decorAt(x, y),
      // what runs under this column, and a bridge whose ramp stands on the tile
      bore = this.builder.boreAt(x, y + BELOW),
      stands = this.track.get(x, y)?.bore ? this.builder.boreAt(x, y) : undefined,
      ramped = stands?.way === 'over' ? stands : undefined;
    return {
      map: this.map,
      x,
      y,
      charted: this.regions.isTileUnlocked(x, y),
      underSea: tileUnderSea(x, y, this.map.w, this.map.h),
      track: this.trackName(x, y),
      wear: this.wearAt(x, y),
      below: bore && {
        line: STR.toolbar.trackClass[bore.cls],
        ramp: stands?.way === 'under',
      },
      above: this.builder.decksOver(x, y).map((d) => STR.toolbar.trackClass[d.bore.cls]),
      bridgeRamp: ramped && STR.toolbar.trackClass[ramped.cls],
      decor: dec
        ? {
            name: decorDefOf(dec.id).name,
            lines: DecorPanel.lines(dec, this.builder, this.power, this.houses),
          }
        : null,
      props: (this.map.props.get(y * this.map.w + x) ?? []).map((p) => p.kind),
      landmark: this.landmarks.at(x, y) ?? null,
      powered: this.power.isPowered(x, y),
      trackCostFactor: this.builder.terrainMul(x, y),
      narrowCostFactor: this.builder.terrainMul(x, y, { cls: 'narrow' }),
      weeklyAtLevel1: weeklyOutput(1, 1),
      frozen: icedAt(this.map, this.frost(), x, y),
    };
  }
  /** What the overview picked, as it is now; a station or a train since gone says so. */
  private pickSnap(p: { kind: 'station' | 'train'; id: number }): PickSnapshot {
    if (p.kind === 'station') {
      const s = this.builder.stationById(p.id);
      if (s)
        return {
          kind: 'station',
          name: s.name,
          level: s.level,
          stored: s.shownStored(),
          capacity: s.capacity,
        };
    } else {
      const t = this.fleet.byId(p.id);
      if (t) return { kind: 'train', ...this.trainSnap(t) };
    }
    return { kind: 'gone', of: p.kind, id: p.id };
  }

  private handleInput(dt: number) {
    const inp = this.input;
    // the hotkeys (src/ui/keymap.ts); the camera stays still over a menu, and on a frame where
    // Escape opened or closed something
    if (handlePlayKeys(inp, this.ui.keys)) return;

    // wheel zoom, on out from the field into the overview and back; PageUp and PageDown zoom about
    // the middle of the view, for a player without a wheel
    const keyZoom = (inp.wasPressed('PageUp') ? 1 : 0) - (inp.wasPressed('PageDown') ? 1 : 0);
    if (inp.wheelDelta !== 0 || keyZoom !== 0) {
      const dir = keyZoom !== 0 ? keyZoom : inp.wheelDelta > 0 ? -1 : 1; // wheel down = zoom out
      // a zoom moves the map under the tooltips: they close
      this.tooltip.stack.closeAll();
      if (dir < 0 && this.camera.farLevel === 0)
        this.fieldCamera = { x: this.camera.x, y: this.camera.y, step: 0 };
      // a train followed stays in the middle: the zoom is about it, not about the pointer
      if (this.follow.trainId !== null || keyZoom !== 0) this.camera.zoomBy(dir);
      else this.camera.zoomBy(dir, inp.mouseX, inp.mouseY);
      this.follow.note('zoom');
    }

    {
      // pan: keys
      let dx = 0;
      let dy = 0;
      if (inp.isDown('KeyW') || inp.isDown('ArrowUp')) dy -= 1;
      if (inp.isDown('KeyS') || inp.isDown('ArrowDown')) dy += 1;
      if (inp.isDown('KeyA') || inp.isDown('ArrowLeft')) dx -= 1;
      if (inp.isDown('KeyD') || inp.isDown('ArrowRight')) dx += 1;
      // edge scroll: only after the pointer has rested at the edge a moment, and ramping up
      let edgeX = 0;
      let edgeY = 0;
      if (
        this.settings.edgeScroll &&
        inp.mouseInside &&
        document.hasFocus() &&
        !inp.buttons.size &&
        !this.screens.current &&
        // a pointer on the HUD at the edge of the screen does not take the camera off a train
        !(inp.overUi && this.follow.trainId !== null)
      ) {
        const edge = inp.overUi ? EDGE_MARGIN_HUD : EDGE_MARGIN;
        if (inp.mouseX < edge) edgeX -= 1;
        if (inp.mouseX > this.camera.viewW - edge) edgeX += 1;
        if (inp.mouseY < edge) edgeY -= 1;
        if (inp.mouseY > this.camera.viewH - edge) edgeY += 1;
      }
      const edgeGain = this.edgeScroll.step(dt, edgeX !== 0 || edgeY !== 0);
      dx += edgeX * edgeGain;
      dy += edgeY * edgeGain;
      // a pan moves the map under the tooltips: they close
      if (dx || dy) {
        // keys give a full step; an edge ramping up gives less, never more than one
        const l = Math.max(1, Math.hypot(dx, dy));
        this.tooltip.stack.closeAll();
        this.follow.note('pan');
        this.fieldCamera = null;
        const pdt = Math.min(dt, MAX_PAN_DT);
        this.camera.pan((dx / l) * PAN_SPEED * pdt, (dy / l) * PAN_SPEED * pdt);
      }
      // middle-drag
      if (inp.buttons.has(1) && (inp.dragDX || inp.dragDY)) {
        this.tooltip.stack.closeAll();
        this.follow.note('pan');
        this.fieldCamera = null;
        this.camera.pan(-inp.dragDX, -inp.dragDY);
      }
    }
    if (this.viewTarget === 1 && this.viewBlend > 0.99) this.handleOverviewPointer();
  }

  private handleOverviewPointer() {
    const inp = this.input;
    const lp = this.camera.screenToWorld(inp.mouseX, inp.mouseY);
    const pick = inp.overUi ? null : this.overview.pick(lp.x, lp.y);
    this.overview.hover = pick;
    const hoverTile = this.overviewTileAt(inp.mouseX, inp.mouseY);
    const hoverChunk = hoverTile ? this.regions.regionIndex(hoverTile.x, hoverTile.y) : -1;
    const buyable =
      hoverChunk >= 0 && !this.regions.unlocked[hoverChunk] && this.regions.isRevealed(hoverChunk);
    this.overview.hoverChunk = buyable && !pick && !inp.overUi ? hoverChunk : -1;
    this.hoverTip(
      pick
        ? { target: { kind: pick.kind, id: pick.id }, doc: () => pickTip(this.pickSnap(pick)) }
        : buyable
          ? {
              target: { kind: 'chunk', id: hoverChunk },
              doc: () => chunkTip({ price: this.regions.price(hoverChunk) }),
            }
          : null,
    );
    for (const c of inp.clicks) {
      if (c.button !== 0) continue;
      const at = this.camera.screenToWorld(c.x, c.y);
      if (this.overview.situationAt(at.x, at.y) !== null) {
        this.openSituations();
        continue;
      }
      const p = this.overview.pick(at.x, at.y);
      if (this.recording) {
        if (p?.kind === 'station') {
          this.recording.stops.push(p.id);
          this.updateOverviewBanner();
        }
        continue;
      }
      if (p?.kind === 'train') {
        // first click selects (and traces the path), a second click on it goes there
        if (this.ovSelected === p.id) {
          const target = this.pickPosition(p);
          if (target) this.returnToRts(target.x, target.y);
        } else {
          this.ovSelected = p.id;
          const t = this.fleet.byId(p.id);
          this.setHoverTrain(t ?? null);
          this.updateOverviewBanner();
        }
      } else if (p) {
        const target = this.pickPosition(p);
        if (target) this.returnToRts(target.x, target.y);
      } else if (buyable) {
        this.buyChunk(hoverChunk);
      } else {
        const t = this.overviewTileAt(c.x, c.y);
        if (t) this.returnToRts(t.x, t.y);
      }
    }
  }
  /** R in the overview: start recording stops for the selected train, or finish. */
  toggleRecording() {
    if (this.recording) {
      this.finishRecording();
      return;
    }
    const t = this.ovSelected !== null ? this.fleet.byId(this.ovSelected) : null;
    if (!t) return;
    this.recording = { trainId: t.id, stops: [] };
    this.updateOverviewBanner();
  }
  /**
   * Give the train the recorded stops, each with the plan it already had for that station. A
   * train on a contract job finishes the job first (`Commands.setSchedule`).
   */
  finishRecording() {
    const rec = this.recording;
    this.recording = null;
    const t = rec ? this.fleet.byId(rec.trainId) : null;
    if (rec && t) {
      const stops = rec.stops.map(
        (id) => t.program.find((s) => s.stationId === id) ?? defaultStopFor(id),
      );
      const done = this.commands.setSchedule(t, stops);
      if (done.ok) this.toasts.push(STR.overview.recorded(t.name, stops.length), 'good');
      else this.toasts.push(done.message, 'warn');
    } else if (rec) this.toasts.push(STR.depot.needTwoStops, 'warn');
    this.updateOverviewBanner();
  }
  /** Drop the recording; the train keeps its schedule. */
  cancelRecording() {
    this.recording = null;
    this.updateOverviewBanner();
  }
  /** Forget the train picked in the overview. */
  dropOverviewTrain() {
    this.ovSelected = null;
    this.setHoverTrain(null);
    this.updateOverviewBanner();
  }
  private updateOverviewBanner() {
    const t = this.ovSelected !== null ? this.fleet.byId(this.ovSelected) : null;
    if (this.recording && t) {
      const names = this.recording.stops
        .map((id) => this.builder.stationById(id)?.name ?? '?')
        .join(' > ');
      this.overviewBanner.textContent = STR.overview.recording(t.name, names);
    } else if (t) this.overviewBanner.textContent = STR.overview.selectHint(t.name);
    else this.overviewBanner.textContent = STR.overview.hint;
    // the plain wording stands in the hint line already: the banner is for what a picked train asks
    this.overviewBanner.classList.toggle('plain', !t);
  }

  pickPosition(p: { kind: 'station' | 'train'; id: number }): { x: number; y: number } | null {
    const list =
      p.kind === 'station' ? this.overviewSource.stations() : this.overviewSource.trains();
    const e = list.find((s) => s.id === p.id);
    return e ? { x: e.x, y: e.y } : null;
  }

  // ---------------------------------------------------------------- view modes
  toggleOverview() {
    this.setView(this.viewTarget === 0 ? 1 : 0);
  }
  /** Glide out to the whole land, or back to where the field was left. */
  setView(v: 0 | 1) {
    if (this.viewTarget === v) return;
    if (v === 1) {
      this.fieldCamera = this.camera.destination;
      this.camera.flyOut();
    } else {
      const { x, y } = this.camera;
      const back = this.fieldCamera ?? { x, y, step: 1 };
      this.camera.flyTo(back.x, back.y, { step: back.step });
    }
    this.showView(v);
  }
  /** What the interface offers in each view; the camera is moved by whoever changes it. */
  private showView(v: 0 | 1) {
    if (this.viewTarget === v) return;
    this.viewTarget = v;
    // the map and the overview do not share their tooltips
    this.tooltip.stack.closeAll();
    this.overviewBanner.classList.toggle('show', v === 1);
    this.toolbar.root.style.display = v === 1 ? 'none' : '';
    this.townPanel.show(v === 1);
    this.trainPanel.setOverview(v === 1);
    if (v === 1) {
      this.follow.note('overview');
      this.build.setTool({ kind: 'none' });
    }
    if (v === 0) {
      this.fieldCamera = null;
      this.overview.hover = null;
      this.overview.hoverChunk = -1;
      this.ovSelected = null;
      this.recording = null;
      this.setHoverTrain(null);
      this.updateOverviewBanner();
    }
  }
  /** Down to a tile in the field: a glide from the overview, a cut within the field. */
  returnToRts(tx: number, ty: number) {
    this.follow.note('jump');
    const p = tileToWorld(tx, ty);
    if (this.viewTarget === 1) this.camera.flyTo(p.x, p.y, { step: 1 });
    else {
      this.camera.zoomIndex = 1;
      this.camera.zoom = ZOOM_STEPS[1];
      this.camera.centerOn(p.x, p.y);
    }
    this.showView(0);
  }
  private updateViewBlend(dt: number) {
    const step = dt * (1000 / TRANSITION_MS);
    if (this.viewBlend < this.viewTarget) this.viewBlend = Math.min(1, this.viewBlend + step);
    else if (this.viewBlend > this.viewTarget) this.viewBlend = Math.max(0, this.viewBlend - step);
  }
  /** The overview lies on the world: its signs come in, and the world's own quieten, by the zoom. */
  private layoutViews() {
    const { zoom, farness } = this.camera;
    const { x, y } = this.world.root;
    const o = this.overview.root;
    o.visible = farness > 0;
    if (o.visible) {
      this.overview.picked = this.ovSelected;
      this.overview.refresh({ zoom, x, y, farness });
    }
    // the map wears its own marks for these, and a night as dark as the field's would hide the land
    this.situationBadges.show(farness < 0.15);
    this.dayNight.overlay.alpha = 1 - 0.55 * ramp(farness, 0, 1);
    // a rim with land still unseen before it would hang round the known land like a frame
    const seen = this.regions.revealedBounds();
    const whole = seen.w >= this.map.w && seen.h >= this.map.h;
    this.world.showRim(whole ? 1 : 1 - ramp(farness, 0.1, 0.5));
  }
  overviewTileAt(sx: number, sy: number) {
    const w = this.camera.screenToWorld(sx, sy);
    const t = worldToTileInt(w.x, w.y);
    return inBounds(this.map, t.x, t.y) ? t : null;
  }

  // ---------------------------------------------------------------- cursor / debug
  tileUnderMouse(at?: { x: number; y: number }) {
    const w = this.camera.screenToWorld(at?.x ?? this.input.mouseX, at?.y ?? this.input.mouseY);
    return this.build.drilling
      ? this.world.tileAtFloor(w.x, w.y)
      : this.world.tileAtSurface(w.x, w.y);
  }
  private updateCursor() {
    const t = this.tileUnderMouse();
    this.hoverTile = t;
    const ok = inBounds(this.map, t.x, t.y) && this.viewTarget === 0 && !this.input.overUi;
    this.cursor.visible = ok;
    if (ok) {
      const p = this.build.drilling
        ? this.world.floorPoint(t.x, t.y)
        : this.world.surfacePoint(t.x, t.y);
      this.cursor.position.set(p.x, p.y);
    }
  }
  /** Colour every sprite by its depth key; returns whether the overlay is now on. */
  toggleDepth() {
    this.depthOverlay = !this.depthOverlay;
    this.applyDepthOverlay();
    return this.depthOverlay;
  }
  private applyDepthOverlay() {
    for (const ch of this.world.objects.children) {
      if (!this.depthOverlay) {
        ch.tint = 0xffffff;
        continue;
      }
      const z = ch.zIndex / 100;
      const h = (z * 7) % 360;
      ch.tint = hsl(h, 0.8, 0.6);
    }
  }
  private updateDebug() {
    const d = this.debug;
    d.set(STR.debug.fps, String(this.loop.fps));
    d.set(STR.debug.seed, String(this.seed));
    d.set(
      STR.debug.entities,
      `${this.world.objects.children.length} obj / ${this.map.w * this.map.h} tiles`,
    );
    d.set(STR.debug.zoom, `${this.camera.targetZoom}x (${this.viewTarget ? 'overview' : 'rts'})`);
    d.set(STR.debug.camera, `${Math.round(this.camera.x)}, ${Math.round(this.camera.y)}`);
    const ls = this.world.landscape.status;
    d.set(
      STR.debug.landscape,
      ls.state === 'failed'
        ? STR.debug.landscapeFailed(ls.reason)
        : ls.state === 'active'
          ? STR.debug.landscapeActive
          : STR.debug.landscapeLoading,
    );
    const tc = this.traffic.counters;
    d.set(STR.debug.recovery, this.traffic.recoverySummary(this.fleet.trains));
    d.set(
      STR.debug.traffic,
      `stuck ${tc.stuck} · deadlock ${tc.deadlocks} · overlap ${tc.overlaps} · yields ${tc.yields} · holds ${tc.waits}`,
    );
    const jw = this.fleet.junctions.worst();
    d.set(
      STR.debug.junctions,
      jw
        ? `${this.fleet.junctions.count} · worst ${jw.x},${jw.y} ${jw.level} · ${jw.trainCount} trains · wait ${Math.round(jw.totalWait)} s · longest ${Math.round(jw.longestWait)} s · stop ${Math.round(jw.longestStop)} s`
        : String(this.fleet.junctions.count),
    );
    const t = this.hoverTile;
    const name = inBounds(this.map, t.x, t.y)
      ? TERRAIN_NAMES[this.map.terrain[t.y * this.map.w + t.x] as Terrain]
      : '-';
    d.set(
      STR.debug.tile,
      `${t.x}, ${t.y} ${name} · ${inBounds(this.map, t.x, t.y) ? biomeDef(biomeAt(this.map, t.x, t.y)).name : '-'}`,
    );
  }
}

function hsl(h: number, s: number, l: number): number {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return (
    (Math.round((r + m) * 255) << 16) | (Math.round((g + m) * 255) << 8) | Math.round((b + m) * 255)
  );
}
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A work for the tooltips: the hours left, or for a construction site the material still to come. */
function workSnap(w: Work): WorkSnapshot {
  return isSite(w)
    ? { to: w.to, hoursLeft: 0, unitsLeft: w.left, waits: siteWaitsLine(w) ?? undefined }
    : { to: w.to, hoursLeft: hoursLeft(w) };
}
