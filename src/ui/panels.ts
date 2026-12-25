import { knownGround, type GroundSpot } from '../sim/territory';
import { debugAccess } from '../engine/debugAccess';
import { el, fmtMoney } from './dom';
import { language, STR, type Language } from '../strings';
import { nextStopId } from './trainView';
import { dispatchLine } from './depotView';
import { carryFields, SCREEN_FIELDS } from './uiCarry';
import { audio, sfx } from '../engine/audio';
import type { AtlasRegistry } from '../engine/atlas';
import type { Camera } from '../engine/camera';
import { testingLevel } from '../intent';
import type { GameMap } from '../world/tiles';
import type { RegionState } from '../world/regions';
import { listLevels } from '../world/level';
import { ageStatus, nextAge, type AgeSnapshot } from '../sim/ages';
import type { GameClock } from '../sim/time';
import type { Economy } from '../sim/economy';
import { RESOURCE_IDS, scaleCost } from '../sim/stores';
import type { Fleet } from '../sim/fleet';
import type { Builder, Decor } from '../sim/build';
import { contractTitle, type ContractBoard } from '../sim/contracts';
import type { TradeDesk } from '../sim/trade';
import type { Town, TownRegistry } from '../sim/towns';
import type { TownCouncil } from '../sim/council';
import type { HouseRegistry } from '../sim/houses';
import type { PowerGrid } from '../sim/power';
import type { Notice, Notices } from '../sim/notices';
import { stationDef, type Station } from '../sim/stations';
import type { Train } from '../sim/trains';
import type { Commands } from '../sim/commands';
import type { Research } from '../sim/research';
import { chipToken } from './resTokens';
import { listRulePresets, rules, stageNewGameTuning } from '../sim/rules';
import { gameMode, hasGlobalStock, type GameMode } from '../sim/gameMode';
import {
  SAVE_VERSION,
  CONTRACT_RARITIES,
  continueMeta,
  contractPolicyFor,
  hasSlot,
  listSlots,
  readSave,
  readSlot,
  uniformContractPolicy,
  type SaveRefusal,
  type Settings,
  type SlotMeta,
} from '../sim/save';
import { contentIsCustom, landmarkDef } from '../data/content';
import { buildingDef } from '../sim/buildings';
import type { Crafting } from '../gacha/crafting';
import type { Inventory } from '../gacha/inventory';
import type { Screen, ScreenManager } from './modal';
import type { Toasts } from './toast';
import type { Tooltip } from './tooltip';
import { renderTip } from './tooltipRender';
import { tileToWorld } from '../engine/iso';
import { YieldLabel } from './yieldLabel';
import { CursorNote } from './cursorNote';
import { bindResAtlas } from './resIcon';
import { bindLinks } from './richLinks';
import { RESOURCE_GROUPS } from './resourceOrder';
import type { LinkKind } from '../sim/chipToken';
import type { TipDoc } from './tooltipDoc';
import { seasonOf, type Season } from '../sim/weather';
import type { NamePrompt } from './namePrompt';
import { askDemolish } from './demolishAsk';
import type { ConfirmOptions } from './kit';
import type { BuildController } from './buildController';
import type { KeyHost, KeyScreen } from './keymap';
import { MainMenu, PauseMenu, type Confirm, type ContinueTarget, type SlotActions } from './menu';
import { BankruptScreen } from './bankruptScreen';
import { Hud } from './hud';
import { stepHistory, type HistoryWay } from './historyControls';
import { DepotScreen } from './depot';
import { TrainScreen } from './trainScreen';
import { MarketScreen } from './marketScreen';
import { ResearchScreen } from './researchScreen';
import { buildCatalog, keyLabel, visibleCategories } from './buildBar';
import { ResourceBar } from './resourceBar';
import { TuningScreen } from './tuningScreen';
import { ContentScreen } from './contentScreen';
import { SettingsScreen } from './settingsScreen';
import { AudioScreen } from './audioScreen';
import { SavedGamesScreen, type SavedTab } from './savedGamesScreen';
import { CreditsScreen } from './creditsScreen';
import { GuideScreen } from './guideScreen';
import { SandboxScreen } from './sandboxScreen';
import { CraftingScreen } from './craftingScreen';
import { wantGoal } from './craftView';
import { RosterScreen } from './rosterScreen';
import { InspectScreen } from './inspectScreen';
import { ContractsScreen } from './contractsScreen';
import { autoState } from './contractsView';
import { fleetDepots } from './menuBarModel';
import { Minimap } from './minimap';
import { DebugPanel } from './debug';
import { Toolbar, type Tool } from './toolbar';
import { toastBottom } from './buildBar';
import { toastSpot, type Box } from './toastSpot';
import { BuildingPanel } from './buildingPanel';
import { DecorPanel } from './decorPanel';
import { LandmarkPanel } from './landmarkPanel';
import { grantLossLine, landmarkName } from './landmarkView';
import type { LandmarkEvent, LandmarkRegistry } from '../sim/landmarks';
import type { WindLevel } from '../sim/wind';
import { AlertBar } from './alertBar';
import { AlertDesk } from './alertDesk';
import { AlertPopup } from './alertPopup';
import { WearAlertScreen } from './wearAlert';
import { AgeScreen } from './ageScreen';
import { NotificationsScreen } from './notificationsScreen';
import { Advisor } from './advisor';
import { GoalLine } from './goalLine';
import {
  adviceTip,
  adviceWords,
  fuelWords,
  placeWords,
  supplyRows,
  type AdviceAct,
  type Place,
} from './adviceLine';
import { depotReach } from './worksSite';
import { GoalCard } from './goalCard';
import { playBuildMoment, reducedMotion } from './buildMoment';
import { momentMs } from './depotView';
import { itemKind } from '../gacha/items';
import { fitEngine, fitWagons } from '../sim/suggestTrain';
import { craftTier } from '../gacha/crafting';
import { RewardCard } from './rewardCard';
import { BuildInfo } from './buildInfo';
import { noteStationsFrom } from './noteText';
import { Outliner } from './outliner';
import type { ViewRect } from './outlinerRows';
import { TrainPanel } from './trainPanel';
import type { FollowCamera } from './followCamera';
import type { TrainLoop } from '../sim/trainLoop';
import { StationPanel } from './stationPanel';
import { TownPanel } from './townPanel';
import { SignalGuideScreen } from './signalGuide';
import {
  asksBeforeReplacing,
  canSaveHere,
  continueTargetFor,
  loadQuestion,
  replaceEffect,
  replaceQuestion,
  saveOffReason,
  type ReplaceSituation,
  type Replacement,
} from './saveSlots';
import { startNewGame } from './newGameTuning';
import { goalKeys } from './guideContent';

/**
 * The play UI: every panel, screen and menu of a game, built and wired in one place. The game
 * hands over its simulation objects once (`PlayUiDomains`) and answers the few things only it can
 * do (`UiHost`); adding a panel or a hotkey needs neither `src/game.ts` nor a new host call unless
 * the panel moves the camera, writes storage or reloads the page.
 */

/** What the panels read and call, passed once. */
export interface PlayUiDomains {
  clock: GameClock;
  economy: Economy;
  inventory: Inventory;
  fleet: Fleet;
  builder: Builder;
  contracts: ContractBoard;
  crafting: Crafting;
  /** the goal of the train loop, and building and sending it out */
  trainLoop: TrainLoop;
  trade: TradeDesk;
  towns: TownRegistry;
  houses: HouseRegistry;
  council?: TownCouncil;
  power: PowerGrid;
  research: Research;
  notices: Notices;
  atlas: AtlasRegistry;
  map: GameMap;
  regions: RegionState;
  /** read by the minimap; moving it is a host call */
  camera: Camera;
  /** the player's settings, edited in place; they travel with the settings, not the save */
  settings: Settings;
  toasts: Toasts;
  screens: ScreenManager;
  namePrompt: NamePrompt;
  /** the simulation commands panels change trains, stations, signals, trade and pulls through */
  commands: Commands;
  /** the buy box of a chunk for sale */
  buyChunk(i: number): unknown;
  /** the build controller the toolbar and the selection panels drive */
  build: BuildController;
  tooltip: Tooltip;
  /** the element every root is appended to (`#ui-root`) */
  uiRoot: HTMLElement;
}

/**
 * What only the game can do for the panels. Acts that write storage, reload the page or move the
 * camera are here; prompts, confirmations and toasts are the UI's and stay in this file.
 */
export interface UiHost {
  // ------------------------------------------------------------ what the panels read
  /** play = a game; editor = the level editor */
  readonly mode: 'play' | 'editor';
  /** 0 the field view, 1 the overview */
  readonly viewTarget: 0 | 1;
  /** 0 to 1 while the view slides between them */
  readonly viewBlend: number;
  readonly seed: number;
  /** when the stored game was last written, for the settings screen */
  readonly savedAt: number | null;
  /** the warning a converted save carries, for the settings screen */
  readonly deprecatedSave: string | null;
  /** the level being edited, when the editor is open */
  readonly editor: { readonly dirty: boolean } | null;
  /** a route is being recorded for the train picked in the overview */
  readonly recordingRoute: boolean;
  /** the train picked in the overview */
  readonly overviewTrainId: number | null;
  /** the live numbers the age goals are measured against */
  ageSnapshot(): AgeSnapshot;

  // ------------------------------------------------------------ camera and view
  /** close the screens and look at the train */
  focusTrain(t: Train): void;
  /** the camera goes with a train, near enough to see it well; no panel opens */
  watchTrain(t: Train): void;
  /** the tooltip of what a name in a text leads to */
  linkTip(kind: LinkKind, to: string): TipDoc | null;
  /** look at a depot behind the dimmed screen and mark the gate a train would leave by */
  peekDepot(depot: Station, gate: { x: number; y: number } | null): void;
  /** take down the gate mark `peekDepot` put up */
  endDepotPeek(): void;
  /** look at what a notice points to */
  focusNotice(n: Notice): void;
  /** back to the field view, the camera over a tile */
  returnToRts(tx: number, ty: number): void;
  /** the camera over a world point */
  centerCamera(wx: number, wy: number): void;
  setView(v: 0 | 1): void;
  toggleOverview(): void;
  /** pick a train in the field view: its path lights up, its panel opens, the camera follows it */
  selectFieldTrain(t: Train | null): void;
  /** the train picked in the field view */
  readonly selectedTrain: Train | null;
  /** the rare landmarks the panel reads (a game with none has an empty registry) */
  readonly landmarks: LandmarkRegistry;
  /** the weather the landmark panel reads the storm from */
  readonly weather: { readonly wind: { readonly level: WindLevel } };
  /** the registry tells the game what happened to a landmark; the panels toast it (#548) */
  onLandmarkEvent: ((e: LandmarkEvent) => void) | null;
  /** pick a train from anywhere, the overview too, and go to it */
  pickTrain(t: Train): void;
  /** which train the camera follows */
  readonly follow: FollowCamera;
  /** what the camera shows, in world pixels */
  viewRect(): ViewRect;
  /** where a tile point is drawn, in world pixels */
  tilePoint(x: number, y: number): { x: number; y: number };
  /** the seconds a train has stood stuck; null if it has not */
  stuckFor(id: number): number | null;
  /** trace a train's path while the pointer is on its card */
  setHoverTrain(t: Train | null): void;
  /** tint the block a signal guards; null clears it */
  highlightSignalBlock(d: Decor | null): void;
  /** colour every sprite by its depth key; returns whether the overlay is now on */
  toggleDepth(): boolean;

  // ------------------------------------------------------------ overview routes
  /** start recording stops for the picked train, or finish */
  toggleRecording(): void;
  /** give the train the recorded stops (two at least) */
  finishRecording(): void;
  /** drop the recording; the train keeps its schedule */
  cancelRecording(): void;
  /** forget the train picked in the overview */
  dropOverviewTrain(): void;

  // ------------------------------------------------------------ the running game
  /** stop the clock while a menu is up, remembering its speed */
  pauseGame(): void;
  /** a menu takes the clock over from an open screen, or stops it: the screen no longer holds it */
  pauseForMenu(): void;
  /** the open screens hold the clock (one is a decision) or none does: it stops, or comes back */
  holdForScreen(hold: boolean): void;
  /** the clock runs again at the speed it had */
  resumeGame(): void;
  /** the age screen entered the age: the clock gets its speed back and the world answers */
  ageEntered(): void;
  /** apply the settings (audio, weather, signalling) and store them */
  applySettings(): void;
  /** store the settings without applying them */
  saveSettings(): void;
  /** open the situation window */
  openSituations(): void;
  /** re-tint the world and production for the season; `force` even when it has not changed */
  applySeason(force?: boolean): void;
  /** ask for a town's name; `fresh` marks a just-founded town (its default name is offered) */
  renameTown(t: Town, fresh?: boolean): void;
  /** money and the selected store filled, for testing */
  cheat(): void;

  // ------------------------------------------------------------ storage and reloads
  /** store the game; says so unless `silent`; false when storage refused it */
  save(silent?: boolean): boolean;
  /** store the game under a name and say so; false when storage refused it */
  saveSlot(name: string): boolean;
  /** make a named save the stored game and reload into it; false when there is none */
  loadSlot(name: string): boolean;
  deleteSlot(name: string): void;
  /** reload into the stored game; false when there is none */
  loadSave(): boolean;
  /** the game as save text */
  exportSave(): string;
  /** the save plus the traffic log, for bug reports */
  diagnostics(): string;
  /** store a save text the player brought and reload into it; a refused text changes nothing */
  importSave(json: string): { ok: true } | { ok: false; error: SaveRefusal };
  /** clear the stored game and start a new map from a seed text (empty: a random one) */
  newGame(seed: string, mode: GameMode): void;
  /** clear the stored game and play a level */
  playLevel(id: string): void;
  editLevel(id: string): void;
  /** open the editor on a new level, blank or generated from a seed text */
  newLevel(size: number, generated: boolean, seed: string): void;
  deleteLevel(id: string): void;
  /** store a level from its text; false when the text is not a level */
  importLevel(json: string): boolean;
  /** leave a play-test for the editor on the level being tested */
  backToEditor(): void;
  /** reload to the title screen */
  reloadToMenu(): void;
  /** put the game in another language, in place: stored with the settings, nothing reloads */
  switchLanguage(to: Language): void;
  /** reload on a new map from a seed text */
  regenerate(seed: string): void;
}

/** The panels, screens and menus of a game, under the names the game uses for them. */
export interface PlayUi {
  readonly hud: Hud;
  readonly depot: DepotScreen;
  readonly marketScreen: MarketScreen;
  readonly resourceBar: ResourceBar;
  readonly tuningScreen: TuningScreen;
  readonly contentScreen: ContentScreen;
  readonly settingsScreen: SettingsScreen;
  readonly craftingScreen: CraftingScreen;
  readonly rosterScreen: RosterScreen;
  readonly contractsScreen: ContractsScreen;
  readonly minimap: Minimap;
  readonly debug: DebugPanel;
  readonly overviewBanner: HTMLElement;
  readonly toolbar: Toolbar;
  readonly buildingPanel: BuildingPanel;
  readonly decorPanel: DecorPanel;
  readonly landmarkPanel: LandmarkPanel;
  readonly outliner: Outliner;
  readonly trainPanel: TrainPanel;
  readonly alerts: AlertDesk;
  /** the window of the first track piece to wear out; the game opens it */
  readonly wearAlert: WearAlertScreen;
  readonly advisor: Advisor;
  /** the next step of a new game, one line under the top bar */
  readonly goalLine: GoalLine;
  /** the train loop's goal and reward cards, looked at a few times a second */
  updateLoop(): void;
  readonly buildInfo: BuildInfo;
  readonly stationPanel: StationPanel;
  readonly townPanel: TownPanel;
  readonly mainMenu: MainMenu;
  readonly pauseMenu: PauseMenu;
  readonly bankruptScreen: BankruptScreen;
  /** the title, the pause menu or the bankruptcy screen is up */
  readonly menuOpen: boolean;
  /** a game is being played, a menu over it or not: at the title at boot there is none */
  readonly gameInPlay: boolean;
  /**
   * The title screen at boot, over the stored game or a world not yet played: no game is being
   * played, so what replaces the stored game asks only when there is one. The pause menu opens it
   * over the game being played itself, where everything that replaces or leaves it asks.
   */
  openMainMenu(): void;
  /** the pause menu over the paused game (not over the title screen) */
  openPauseMenu(): void;
  /** the game has ended: the clock stops and the bankruptcy screen comes up over it */
  showBankrupt(): void;
  /** both menus down; the clock runs again (a bankrupt game stays stopped, on its screen) */
  closeMenus(): void;
  /** open the Audio screen, or close it when it is on top: the title, both menus and the top bar */
  toggleAudio(): void;
  /** open the Guide, or close it when it is up */
  openGuide(): void;
  /** what `handlePlayKeys` reads and calls */
  readonly keys: KeyHost;
  /** every screen of this UI by its id: a rebuilt UI finds the twin of each screen that is open */
  readonly screenById: ReadonlyMap<string, Screen>;
  /** what this UI added to `#ui-root`, in order: the rebuilt one takes the same places */
  readonly roots: readonly Node[];
  /** where the title and the saved games were opened from (see `createPlayUi`) */
  readonly menuState: { titleOverGame: boolean; savedOver: string | null };
  /** the observers it started; a rebuilt UI stops them */
  dispose(): void;
}

/**
 * The editor's play test replaces the stored game, and no game is being played in the editor: ask
 * first when a stored game exists (`asksBeforeReplacing`).
 */
export async function confirmReplaceSave(prompt: Confirm) {
  const asks = asksBeforeReplacing('overwrite', {
    mode: 'editor',
    titleShown: false,
    titleOverGame: false,
    stored: !!readSave(),
  });
  if (!asks) return true;
  return prompt.confirm(STR.menu.playTestTitle, STR.menu.confirmReplace, {
    yes: STR.prompt.play,
    danger: true,
  });
}

/**
 * Build every panel, screen and menu of a game, wire them and put them in the UI root. Given the
 * UI it replaces (`from`, a change of language), it stands in its places and takes over what the
 * player had up: the open screens and where they were, the menu, the picked train, station and
 * works, the build tool's category, the lines the goal bar and the alert popup had. `say` gives a
 * text said before in the language now (null: it cannot be said again).
 */
export function createPlayUi(
  host: UiHost,
  d: PlayUiDomains,
  from?: PlayUi,
  say: (text: string) => string | null = (t) => t,
): PlayUi {
  const toast = (m: string, k?: 'info' | 'warn' | 'good') => d.toasts.push(m, k);
  /** taken off when this UI is replaced (a language switch builds it anew) */
  const loopOff: (() => void)[] = [];
  let placeToasts = () => {};
  /**
   * The season production runs in, as `Game.applySeason` sets it on the stations: the calendar's
   * with weather on, spring with it off. The placing tooltip and the station panel work their
   * yield out for it.
   */
  const season = (): Season => (d.settings.weather ? seasonOf(d.clock.day) : 'spring');

  /** progress towards every age: the era widget's, and what the build bar's locks wait for */
  const ages = () => ageStatus(d.economy.tier, host.ageSnapshot(), d.economy.ageReady);
  // the chips in strings (a cost in a toast or the cursor note) and the painted icons draw from it
  bindResAtlas(d.atlas);
  const hud = new Hud(d.clock, ages, d.atlas, d.tooltip, audio);
  const depot = new DepotScreen(
    d.inventory,
    d.fleet,
    d.builder,
    d.atlas,
    d.namePrompt,
    d.trainLoop,
  );
  // a train sent out: the Depot goes, the camera stands at the gate and follows, and time runs
  // the camera goes with a train just sent out; its panel waits for a click on it
  const watch = (t: Train) => {
    d.screens.close();
    if (d.clock.speedIndex === 0) d.clock.setSpeed(1);
    host.watchTrain(t);
  };
  depot.onLeave = watch;
  depot.onDraw = (defId) => advise({ kind: 'draw', defId });
  depot.onLayTrack = (depotId, cls) => advise({ kind: 'track', depotId, cls });
  depot.onBack = () => d.screens.close();
  depot.onGoalSet = (why) => {
    d.screens.close();
    // Same again that could not go says at once what is missing
    toast(why ?? STR.depotGoal.nowGoal, why ? 'warn' : 'good');
  };
  depot.onOwnLine = (act) => {
    d.screens.close();
    advise(act);
  };
  depot.onPassingLoop = (depotId, cls) => advise({ kind: 'loop', depotId, cls });
  depot.onPickTool = (tool) => {
    d.screens.close();
    if (tool === 'track') toolbar.bar.openAt(0);
    else toolbar.select(tool);
  };
  depot.onWorkshop = () => d.screens.push(craftingScreen);
  depot.onFocusTrain = (t) => host.focusTrain(t);
  // the second train and later: where it goes, and a way to watch it (the first has its goal step)
  depot.onDispatched = (t, trainsOut) => {
    const next = nextStopId(t);
    const line = dispatchLine(
      trainsOut,
      t.name,
      next === null ? null : (d.builder.stationById(next)?.name ?? null),
    );
    if (line && d.crafting.keepDepotOpen)
      d.toasts.push(line, 'info', [], {
        label: STR.depot.follow,
        run: () => host.watchTrain(t),
      });
  };
  depot.onRedraw = () => {
    d.screens.redraw();
    // the footer's buttons have changed: a toast in the footer must not stand over them
    placeToasts();
  };
  depot.stuckFor = (id) => host.stuckFor(id);
  depot.onFocusDepot = (dep, gate) => {
    // peek at the shed behind the dimmed screen and mark the gate the train would take
    host.peekDepot(dep, gate);
    d.screens.root.classList.add('peek');
  };
  d.screens.menuUnder = () => menuOpen();
  // one rule: every screen over a game in play holds the clock, and each says so the same way
  // ...but only a game there is to unpause: the screens of the title flow hold no clock
  d.screens.pausedUnder = () => canSaveHere(savingSituation());
  // ...and a screen that lets time run says so, with the clock where it can be read
  d.screens.runningClock = () =>
    `${STR.hud.speed[d.clock.speedIndex]} · ${STR.hud.day(d.clock.day)} ${d.clock.formatClock()}`;
  d.screens.onChange = (sc) => {
    hud.menuBar.close();
    host.holdForScreen(d.screens.holdsClock);
    pauseMenu.setCovered(!!sc);
    bankruptScreen.setCovered(!!sc);
    mainMenu.setCovered(!!sc);
    if (sc && !sc.keepsTool) d.build.setTool({ kind: 'none' });
    if (!sc) {
      d.screens.root.classList.remove('peek');
      host.endDepotPeek();
    }
    sfx(sc ? 'ui.open' : 'ui.close');
    placeToasts();
  };
  const trainScreen = new TrainScreen(d.fleet, d.builder, d.commands, d.atlas, toast);
  trainScreen.onLocate = (t) => host.focusTrain(t);
  trainScreen.onRedraw = () => d.screens.redraw();
  // over the Depot when it is up: Back returns to it
  const trainDetails = (t: Train) => {
    trainScreen.open(t);
    d.screens.push(trainScreen);
  };
  depot.onDetails = trainDetails;
  const stores = d.builder.stores;
  const marketScreen = new MarketScreen(
    stores,
    d.economy,
    toast,
    d.trade,
    () => d.clock.time,
    d.commands,
    d.atlas,
  );
  d.trade.onSettled = (lines) =>
    d.toasts.push(
      STR.market.settled(
        lines
          .map(
            (l) =>
              `${chipToken({ id: l.resource, amount: `${l.units > 0 ? '+' : ''}${l.units}`, short: false })} (${fmtMoney(l.money)})`,
          )
          .join(', '),
      ),
      'info',
    );
  const resourceBar = new ResourceBar(d.atlas, d.tooltip, (resource) => {
    if (host.mode !== 'play' || menuOpen()) return;
    // the Market opens on the spot prices with that good's row picked out
    marketScreen.pick(resource);
    d.screens.toggle(marketScreen);
  });
  resourceBar.passengers = () => {
    let n = 0;
    for (const s of d.builder.stations) n += s.stored('passengers');
    return n;
  };
  resourceBar.people = () => {
    const residents = d.houses.residentsTotal();
    const crews = d.builder.crewTotal() + d.fleet.crewTotal();
    return { residents, foodPerWeek: (residents + crews) * rules.wheatPerCrew };
  };
  const tuningScreen = new TuningScreen(
    () => {
      host.applySeason(true);
      toolbar.refresh();
      // a town's cap and the tiles in building and fuel reach are derived from the rules
      stores.refresh();
    },
    // a tuning saved or deleted there changes the title screen's New game choice, in place
    () => mainMenu.refreshTunings(),
    d.namePrompt,
  );
  const contentScreen = new ContentScreen(() => {
    // a game in play is saved first, over the pause menu too; the title at boot has none
    if (canSaveHere(savingSituation())) host.save(true);
    host.reloadToMenu();
  }, d.namePrompt);
  contentScreen.redraw = () => d.screens.redraw();
  const researchScreen = new ResearchScreen(
    d.research,
    () => d.builder.stations,
    d.commands,
    d.atlas,
    // the Laboratory stands with the town of the Buildings category
    () => {
      const cats = visibleCategories(
        buildCatalog(() => true),
        false,
      );
      const at = cats.findIndex((c) => c.id === 'buildings');
      return STR.research.where(cats[at].label, keyLabel(at), STR.toolbar.town);
    },
  );
  const openResearch = () => {
    if (host.mode === 'play' && !menuOpen()) d.screens.open(researchScreen);
  };
  const creditsScreen = new CreditsScreen();
  // Game tuning and the Content editor under one entry, each opened over it so Back returns to it
  const sandboxScreen = new SandboxScreen(
    {
      tuning: () => d.screens.push(tuningScreen),
      content: () => d.screens.push(contentScreen),
    },
    () => contentIsCustom(),
  );
  const guideScreen = new GuideScreen(d.atlas);
  const settingsScreen = new SettingsScreen(
    d.settings,
    () => host.applySettings(),
    {
      save: () => host.save(),
      load: loadLastSave,
      newGame: (seed) => host.newGame(seed, gameMode()),
      exportSave: () => host.exportSave(),
      exportDiagnostics: () => host.diagnostics(),
      saveAs: () => openSaved('save'),
      ...slotActions(),
      // a refused text changes nothing; the player's settings never come from a save
      importSave: (json) => {
        const read = host.importSave(json);
        if (!read.ok) {
          d.toasts.push(STR.saves.refused[read.error], 'warn');
          return false;
        }
        return true;
      },
    },
    () => ({
      seed: host.seed,
      savedAt: host.savedAt,
      version: `v${SAVE_VERSION}`,
      warning: host.deprecatedSave,
      saveOff: saveOffReason(savingSituation()) !== null,
      saveOffWhy: saveOffReason(savingSituation()) ?? undefined,
    }),
    d.namePrompt,
  );
  const audioScreen = new AudioScreen(d.settings, () => host.applySettings());
  const toggleAudio = () => d.screens.toggle(audioScreen);
  const craftingScreen = new CraftingScreen(
    d.crafting,
    d.economy,
    stores,
    d.inventory,
    () => d.clock.time,
    toast,
    d.atlas,
    d.builder,
    (goal) => d.trainLoop.plan(goal),
  );
  // "Put it on a train": the model joins the goal, and the depot opens on it
  craftingScreen.onWant = (defId) => {
    const goal = wantGoal(d.trainLoop.goal, defId);
    // half a train is no train: the other half comes with it
    const { deps } = d.trainLoop;
    let whole = goal;
    if (!goal.wagons.length) whole = { ...goal, wagons: fitWagons(goal.locos[0], deps) };
    else if (!goal.locos.length) {
      const engine = fitEngine(goal.wagons[0], deps);
      if (engine) whole = { ...goal, locos: [engine] };
    }
    d.trainLoop.setGoal(whole);
    d.screens.open(depot);
  };
  const rosterScreen = new RosterScreen(
    d.inventory,
    d.fleet,
    d.commands,
    d.atlas,
    toast,
    d.namePrompt,
  );
  // Inspect 3D stands over the screen that asked for it, and Back returns
  const inspectScreen = new InspectScreen(d.atlas);
  const inspect = (defId: string) => {
    inspectScreen.show(defId);
    d.screens.push(inspectScreen);
  };
  craftingScreen.onInspect = inspect;
  rosterScreen.onInspect = inspect;
  // the Roster over the Depot, on that vehicle: Back returns with the draft as it was
  depot.onRoster = (uid) => {
    rosterScreen.showCopy(uid);
    d.screens.push(rosterScreen);
  };
  const contractsScreen = new ContractsScreen(
    d.contracts,
    d.builder,
    d.clock,
    toast,
    d.namePrompt,
    d.atlas,
  );
  contractsScreen.trainName = (id) => d.fleet.byId(id)?.name ?? null;
  contractsScreen.redraw = () => d.screens.redraw();
  contractsScreen.policy = { settings: d.settings, onChange: () => host.applySettings() };
  contractsScreen.autoAccept = {
    state: () => autoState(CONTRACT_RARITIES.map((r) => contractPolicyFor(d.settings, r))),
    set: (v) => {
      d.settings.contractPolicy = uniformContractPolicy(v ? 'accept' : 'prompt');
      host.applySettings();
    },
  };
  hud.menuBar.actions = {
    pause: () => (menuOpen() ? closeMenus() : openPauseMenu()),
    save: () => void host.save(),
    savedGames: () => {
      openPauseMenu();
      openSaved('load');
    },
    settings: () => d.screens.toggle(settingsScreen),
    audio: toggleAudio,
    depot: () => d.screens.toggle(depot),
    roster: () => d.screens.toggle(rosterScreen),
    signals: () => d.screens.toggle(signalGuide),
    contracts: () => d.screens.toggle(contractsScreen),
    contractSettings: () => {
      contractsScreen.show('settings');
      d.screens.open(contractsScreen);
    },
    market: () => d.screens.toggle(marketScreen),
    crafting: () => d.screens.toggle(craftingScreen),
    research: () => d.screens.toggle(researchScreen),
    cheat: () => host.cheat(),
    overview: () => host.toggleOverview(),
    weather: () => {
      d.settings.weather = !d.settings.weather;
      host.applySettings();
    },
    dayNight: () => {
      d.settings.dayNight = !d.settings.dayNight;
      host.applySettings();
    },
    advisor: () => advisor.toggle(),
    goal: () => {
      d.settings.goalLine = d.settings.goalLine === false;
      showGoal(d.settings.goalLine);
      host.saveSettings();
    },
    notifications: () => notificationsScreen.openFrom(null),
    guide: openGuide,
  };
  hud.menuBar.depots = () => fleetDepots(d.fleet, d.builder.depots(), stores);
  // a depot picked in Fleet or on the Depot: the bar shows its store
  const showDepotStore = (id: number) => {
    const st = d.builder.stationById(id);
    const store = st && stores.dockOf(st);
    if (store) stores.selected = store;
  };
  depot.onChooseDepot = showDepotStore;
  hud.menuBar.onDepot = (id) => {
    showDepotStore(id);
    depot.openOn(id);
    d.screens.open(depot);
  };
  // the game applied its settings before this UI existed
  hud.setToggles(d.settings.weather, d.settings.dayNight);
  hud.onLanguage = (language) => switchLanguage(language);
  noteStationsFrom(() => d.builder.stations);
  settingsScreen.onLanguage = (language) => switchLanguage(language);

  const minimap = new Minimap(d.map, d.regions, d.camera, (wx, wy) => host.centerCamera(wx, wy));
  const debug = new DebugPanel(host.seed, {
    giveMoney: () => (d.economy.money += 10000),
    nextAge: () => d.economy.setAge(nextAge(d.economy.tier) ?? d.economy.tier),
    giveResources: () => {
      const store = stores.selected;
      if (store) for (const id of RESOURCE_IDS) stores.withGrid(store).add(id, 200);
    },
    spawnContract: () => {
      const c = d.contracts.generate(d.clock.time, true);
      d.toasts.push(
        c ? STR.debug.offer(contractTitle(c.name)) : STR.contracts.needStations,
        c ? 'info' : 'warn',
      );
    },
    toggleDepth: () => host.toggleDepth(),
    regenerate: () => host.regenerate(debug.seedValue),
  });
  const overviewBanner = el('div', {
    id: 'overview-banner',
    class: 'plain',
    text: STR.overview.hint,
  });
  const toolbar = new Toolbar(
    (t: Tool) => d.build.setTool(t),
    () => (host.mode === 'editor' ? 99 : d.economy.tier),
    d.atlas,
    d.tooltip,
    ages,
  );
  toolbar.onHover = (it) => buildInfo.show(it ?? toolbar.item(toolbar.active));
  // the next one of a kind costs more: show the live price on the cards
  for (const c of toolbar.categories)
    for (const it of c.items) {
      const tool = it.tool;
      // a bridge's card keeps its base price: the status line prices the stretch being laid, and a
      // card that changed as the player dragged read as a different bridge every time
      const bridge = tool.kind === 'building' && !!buildingDef(tool.defId).bridge;
      if (
        !bridge &&
        (tool.kind === 'station' || tool.kind === 'decor' || tool.kind === 'building')
      ) {
        const id = tool.defId;
        it.costNow = () =>
          scaleCost(it.cost, tool.kind === 'station' && id === 'depot' ? 1 : d.builder.kindMul(id));
      }
    }
  toolbar.refresh();
  const buildingPanel = new BuildingPanel(
    d.builder,
    () => d.build.selectedBuilding && d.build.selectBuilding(null),
    d.commands,
    d.power,
  );
  buildingPanel.research = d.research;
  buildingPanel.onResearch = openResearch;
  const decorPanel = new DecorPanel(d.builder, d.power, d.commands, toast, () => {
    if (d.build.selectedDecor) d.build.selectDecor(null);
  });
  decorPanel.houses = d.houses;
  decorPanel.atlas = d.atlas;
  const landmarkPanel = new LandmarkPanel({
    landmarks: host.landmarks,
    commands: d.commands,
    now: () => ({ hour: d.clock.hour, wind: host.weather.wind.level }),
    confirm: async (title, text, o) => await d.namePrompt.confirm(title, text, o),
    toast,
    onClose: () => d.build.selectedLandmark && d.build.selectLandmark(null),
  });
  d.build.landmarks = host.landmarks;
  d.build.demolishAsk = demolishAsk;
  function demolishAsk(s: Station, go: () => void) {
    const ask = async (title: string, text: string, o: ConfirmOptions) =>
      await d.namePrompt.confirm(title, text, o);
    return askDemolish(s, d.fleet.trains, ask, go);
  }
  // a landmark is told by a toast when it is surveyed, restored or salvaged; the survey also
  // leaves a notice that points at the site
  host.onLandmarkEvent = (e) => {
    if (e.kind !== 'granted') {
      const name = landmarkName(e.item.def);
      const T = STR.landmarks.toasts;
      if (e.kind === 'surveyed') {
        toast(T.surveyed(name));
        const def = landmarkDef(e.item.def);
        d.notices.push(
          {
            key: `landmark:${e.item.id}:surveyed`,
            kind: 'info',
            type: 'note',
            text: STR.landmarks.notice(name),
            // the toast above says it
            toast: null,
            target: {
              kind: 'tile',
              x: e.item.x + Math.floor((def?.w ?? 1) / 2),
              y: e.item.y + Math.floor((def?.d ?? 1) / 2),
            },
          },
          180,
        );
      } else if (e.kind === 'restored') toast(T.restored(name), 'good');
      else if (e.kind === 'salvaged') toast(T.salvaged(name), 'good');
    } else {
      // part of a grant that fitted no store is said: the salvaged toast alone would hide it
      const lost = grantLossLine(e.item, e.lost);
      if (lost) toast(lost, 'warn');
    }
    if (landmarkPanel.item) landmarkPanel.render();
  };
  const signalGuide = new SignalGuideScreen(d.settings, () => host.applySettings());
  decorPanel.onSignalGuide = () => d.screens.toggle(signalGuide);
  decorPanel.onSignalBlock = (dec) => host.highlightSignalBlock(dec);
  // the age that is ready is entered on its own screen: the era button and the Age goal alert open it
  const ageScreen = new AgeScreen(
    d.economy,
    () => host.ageSnapshot(),
    d.commands,
    d.screens,
    (message, kind) => d.toasts.push(message, kind),
    () => host.ageEntered(),
  );
  const openAge = () => {
    if (host.mode === 'play' && !menuOpen() && d.economy.ageReady) d.screens.open(ageScreen);
  };
  hud.onEnterAge = openAge;
  /** what a notice points to: a place on the map, or for the age that is ready its screen */
  const lookAtNotice = (n: Notice) => {
    if (n.target?.kind === 'age') openAge();
    else if (n.target?.kind === 'research') openResearch();
    else host.focusNotice(n);
  };
  /** the button of a notice: the Depot opens on the train and asks the recall question, as its own button would */
  const actOnNotice = (n: Notice) => {
    if (n.action?.kind !== 'recall') return;
    const t = d.fleet.byId(n.action.trainId);
    if (!t) return;
    depot.showTrain(t);
    d.screens.open(depot);
    depot.askRecall(t);
  };
  const alertBar = new AlertBar(d.atlas, d.tooltip, d.toasts);
  alertBar.onLook = lookAtNotice;
  alertBar.onAct = actOnNotice;
  const notificationsScreen = new NotificationsScreen(
    d.settings,
    d.screens,
    () => host.saveSettings(),
    () => host.openSituations(),
  );
  alertBar.onSettings = () => notificationsScreen.openFrom(null);
  settingsScreen.onNotifications = () => notificationsScreen.openFrom(settingsScreen);
  const alertPopup = new AlertPopup(d.screens, () => !d.namePrompt.open, lookAtNotice, actOnNotice);
  const alerts = new AlertDesk(
    {
      settings: d.settings,
      clock: d.clock,
      toasts: d.toasts,
      bar: alertBar,
      popup: alertPopup,
      // a toast fired under the loading screen would never be read
      live: () => host.mode === 'play' && !menuOpen() && !document.getElementById('loading-screen'),
      act: actOnNotice,
    },
    from?.alerts.tracker,
  );
  const wearAlert = new WearAlertScreen(d.screens);
  // the Depot button opens the nearest depot of the piece's gauge on the maintenance wagon
  wearAlert.onDepot = (x, y) => {
    const near = d.builder.depotForTrack(x, y);
    if (near) depot.showMaintenance(near);
    d.screens.open(depot);
  };
  // the Repair button takes up the Repair tool, and keeps it when it is in hand already
  wearAlert.onRepair = () => toolbar.select({ kind: 'repair' });
  const advisor = new Advisor(d.settings.advisor === false);
  advisor.onSilence = (v) => {
    d.settings.advisor = !v;
    host.saveSettings();
  };
  advisor.onCount = (count, urgent) => hud.menuBar.setBadge('advisor', count, urgent);
  const goalLine = new GoalLine();
  /** the line and the View row follow the setting; hiding it from the line's own × is the same choice */
  function showGoal(on: boolean) {
    goalLine.setVisible(on);
    hud.menuBar.setOn('goal', on);
  }
  goalLine.onHide = () => {
    d.settings.goalLine = false;
    showGoal(false);
    host.saveSettings();
  };
  showGoal(d.settings.goalLine !== false);
  /** The camera over a tile, keeping its zoom; from the overview, back in the field. */
  const lookAt = (x: number, y: number) => {
    if (host.viewTarget === 1) return host.returnToRts(x, y);
    const w = tileToWorld(x, y);
    host.centerCamera(w.x, w.y);
  };
  /** A train's row, in the outliner or in the station panel: the tool down, the train picked. */
  const pickTrain = (t: Train) => {
    d.build.setTool({ kind: 'none' });
    host.pickTrain(t);
  };
  const outliner = new Outliner({
    fleet: d.fleet,
    builder: d.builder,
    contracts: d.contracts,
    clock: d.clock,
    commands: d.commands,
    atlas: d.atlas,
    toast,
    view: () => host.viewRect(),
    tilePoint: (x, y) => host.tilePoint(x, y),
    selectedTrain: () => host.selectedTrain,
    followedTrain: () => host.follow.trainId,
    stuckFor: (id) => host.stuckFor(id),
    onTrain: pickTrain,
    // off a row, the path of the train picked stays lit
    onHover: (t) => host.setHoverTrain(t ?? host.selectedTrain),
    // a station, a works or a decor piece: one is picked at a time, as a click on the map has it
    onStation: (s) => {
      d.build.setTool({ kind: 'none' });
      lookAt(s.cx + 0.5, s.cy + 0.5);
      d.build.selectDecor(null);
      d.build.selectLandmark(null);
      d.build.select(s);
    },
    onWorks: (b) => {
      d.build.setTool({ kind: 'none' });
      lookAt(b.x + 0.5, b.y + 0.5);
      d.build.select(null);
      d.build.selectDecor(null);
      d.build.selectLandmark(null);
      d.build.selectBuilding(b);
    },
    onContract: (id) => {
      // the screen opens on the card of that contract, lit and in view
      contractsScreen.focusContract(id);
      d.screens.open(contractsScreen);
    },
  });
  const trainPanel = new TrainPanel({
    fleet: d.fleet,
    builder: d.builder,
    commands: d.commands,
    atlas: d.atlas,
    toast,
    followedTrain: () => host.follow.trainId,
    toggleFollow: (t) => host.follow.toggle(t.id),
    stuckFor: (id) => host.stuckFor(id),
    onClose: () => host.selectFieldTrain(null),
    onDetails: trainDetails,
    onDepot: () => {
      // the panel asks about the train it shows: the Depot opens on that train
      if (trainPanel.train) depot.showTrain(trainPanel.train);
      d.screens.open(depot);
    },
  });
  const buildInfo = new BuildInfo(
    d.atlas,
    d.builder,
    () => d.build.placement,
    () => d.build.run,
  );
  // the places are the same list until stations, land or track change
  let led: { of: readonly GroundSpot[]; spots: readonly GroundSpot[] } | null = null;
  const ledTo = (defId: string) => {
    const of = knownGround(d.builder, defId);
    if (led?.of === of) return led.spots;
    // a click there puts the yard up: beside track, or where the game can run some
    const clicks = of.filter(
      (s) =>
        s.toBuy ||
        [0, 1].some((rot) => d.builder.hasAdjacentTrack(s.x, s.y, defId, rot)) ||
        !!d.build.trackFor?.(defId, s),
    );
    led = { of, spots: clicks.some((s) => !s.toBuy) ? clicks : of };
    return led.spots;
  };
  buildInfo.places = (defId) =>
    ledTo(defId).map(({ x, y, toBuy }) => ({
      x,
      y,
      toBuy,
      perWeek: d.builder.harvestAt(x, y, defId, 1, season())?.perWeek ?? 0,
    }));
  buildInfo.onPlace = (p) => lookAt(p.x, p.y);
  buildInfo.onClose = () => toolbar.select({ kind: 'none' });
  toolbar.root.prepend(buildInfo.root);
  const stationPanel = new StationPanel({
    builder: d.builder,
    commands: d.commands,
    board: d.contracts,
    clock: d.clock,
    towns: d.towns,
    council: d.council,
    houses: d.houses,
    fleet: d.fleet,
    stores,
    atlas: d.atlas,
    view: {
      season,
      render: (doc) => renderTip(doc, d.atlas),
      bindTerms: (scope) => d.tooltip.bindTerms(scope),
    },
    stuckFor: (id) => host.stuckFor(id),
    toast,
    onClose: () => d.build.selected && d.build.select(null),
    onRenameTown: (t) => host.renameTown(t),
    onTrain: pickTrain,
    demolish: (s) => {
      const go = () => {
        d.commands.act(() => d.builder.removeStation(s));
        stationPanel.close();
      };
      if (!demolishAsk(s, go)) go();
    },
  });
  const townPanel = new TownPanel(d.towns, d.houses, stores, d.atlas, d.council);
  townPanel.onGo = (t) => {
    const st = d.towns.station(t);
    // the one stock is on the top bar already; only Hard has a store to show
    const store = hasGlobalStock() ? undefined : stores.byKey(`town:${t.id}`);
    if (store) stores.selected = store;
    if (st) host.returnToRts(st.x, st.y);
  };
  townPanel.onRename = (t) => host.renameTown(t);
  d.towns.onChanged = () => {
    if (stationPanel.station) stationPanel.render();
    depot.refresh();
  };

  // the build controller opens the panel of what it selects and reports to the toolbar
  d.build.onTownPlaced = (st) => {
    const t = d.towns.found(st);
    host.renameTown(t, true);
  };
  d.build.onSelect = (s) => {
    if (s) host.selectFieldTrain(null);
    // a town's Townhouse, a depot or a warehouse: the top bar shows its store
    const store = s && (s.def.id === 'town' ? stores.townStore(s.x, s.y) : stores.dockOf(s));
    if (store) stores.selected = store;
    if (s) stationPanel.open(s);
    else if (stationPanel.station) stationPanel.close();
  };
  // the panels stand where the train panel does: picking one lets the train go
  d.build.onSelectBuilding = (b) => {
    if (b) host.selectFieldTrain(null);
    if (b) buildingPanel.open(b);
    else if (buildingPanel.building) buildingPanel.close();
  };
  d.build.onSelectLandmark = (l) => {
    if (l) host.selectFieldTrain(null);
    if (l) landmarkPanel.open(l);
    else if (landmarkPanel.item) landmarkPanel.close();
  };
  d.build.onSelectDecor = (dec) => {
    if (dec) host.selectFieldTrain(null);
    if (dec) decorPanel.open(dec);
    else if (decorPanel.decor) decorPanel.close();
  };
  /** the run the build card showed at the last status */
  let runShown = false;
  d.build.onStatus = (t) => {
    toolbar.setStatus(t);
    // the card follows a drag from frame to frame, not at the panels' half-second refresh, and
    // drops the run the frame it ends
    const run = !!d.build.run;
    if (run || runShown) buildInfo.refresh();
    runShown = run;
  };
  // a harvest station's tool: the placing tooltip is the stack's root, the label floats over the tile
  const yieldLabel = new YieldLabel();
  // a line's or a route's price, or its refusal, beside the cursor
  const cursorNote = new CursorNote();
  d.build.onNote = (text, bad, x, y) => cursorNote.show(text, bad, x, y);
  d.build.placing = {
    stack: d.tooltip.stack,
    content: (doc) => renderTip(doc, d.atlas),
    label: (text, corner) => yieldLabel.show(text, corner),
    season,
  };
  toolbar.onFloor = (dir) => d.build.stepDrillFloor(dir);
  toolbar.onRampMode = (on) => d.build.setRampMode(on);
  d.build.onRampMode = (on) => {
    toolbar.bar.rampMode = on;
    toolbar.refresh();
  };
  d.build.onDrillFloor = (f) => {
    toolbar.bar.drillFloor = f;
    toolbar.refresh();
  };
  d.build.onToolChanged = (t) => {
    toolbar.bar.drilling = d.build.drilling;
    toolbar.setActive(t);
    buildInfo.show(toolbar.item(t));
    // what is built stands still under the pointer
    if (t.kind !== 'none') host.follow.note('tool');
  };

  // ---------------------------------------------------------------- the train loop
  const loop = d.trainLoop;
  // a recipe drawn for the goal: once its card is kept the player is back on the map
  craftingScreen.onKept = (defId) => {
    if (
      craftingScreen.forGoal &&
      [...(loop.goal?.locos ?? []), ...(loop.goal?.wagons ?? [])].includes(defId)
    )
      d.screens.close();
  };
  /** the one button of an advice, wherever it stands */
  const advise = (act: AdviceAct) => {
    if (act.kind === 'show') {
      d.build.setTool({ kind: 'none' });
      lookAt(act.x + 0.5, act.y + 0.5);
      const works = act.maker === 'works' ? d.builder.buildings.get(act.id) : undefined;
      d.build.selectDecor(null);
      d.build.selectLandmark(null);
      d.build.select((act.maker === 'station' && d.builder.stationById(act.id)) || null);
      if (works) d.build.selectBuilding(works);
    } else if (act.kind === 'build') {
      d.screens.close();
      if (act.at) lookAt(act.at.x + 0.5, act.at.y + 0.5);
      toolbar.select({ kind: act.maker === 'station' ? 'station' : 'building', defId: act.defId });
      if (act.rot !== undefined) d.build.turnTo(act.rot);
    } else if (act.kind === 'draw') {
      const drawn = d.crafting.draw(itemKind(act.defId), craftTier(act.defId), act.defId);
      if (drawn) sfx('gacha.pull');
      d.screens.open(craftingScreen);
      craftingScreen.forGoal = true;
    } else if (act.kind === 'track') {
      d.screens.close();
      const dep = d.builder.stationById(act.depotId);
      if (dep) lookAt(dep.cx + 0.5, dep.cy + 0.5);
      toolbar.bar.openCategory('track');
      toolbar.bar.setGroup(act.cls);
    } else if (act.kind === 'land') {
      d.screens.close();
      lookAt(act.at.x + 0.5, act.at.y + 0.5);
      d.buyChunk(act.chunk);
    } else if (act.kind === 'layLine') {
      const { goal } = loop;
      const line = goal && d.commands.act(() => loop.layGateLine(goal));
      if (!line) return;
      sfx('build.place');
      lookAt(line.gate.x + 0.5, line.gate.y + 0.5);
    } else if (act.kind === 'loop') {
      d.screens.close();
      const dep = d.builder.stationById(act.depotId);
      if (dep) lookAt(dep.cx + 0.5, dep.cy + 0.5);
      toolbar.bar.openCategory('track');
      toolbar.bar.setGroup(act.cls);
      const piece = toolbar.categories
        .flatMap((c) => c.items)
        .find(
          (i) =>
            i.tool.kind === 'track' && i.tool.item.kind === 'switch' && i.tool.item.cls === act.cls,
        );
      if (piece) toolbar.select(piece.tool);
      toast(STR.sendStep.loopHow);
    } else if (act.kind === 'serve') {
      const train = loop.serve({ id: act.station });
      const place = d.builder.stationById(act.station)?.name ?? '';
      if (!train) return toast(STR.supply.noStopNow, 'warn');
      sfx('train.goods');
      toast(STR.supply.stopAdded(train.name, place), 'good');
      stationPanel.render();
    } else if (act.kind === 'refuel') {
      const filled = loop.refuel();
      if (!filled.length) return;
      sfx('cash.earn');
      toast(STR.supply.refuelled(filled.length), 'good');
    } else if (act.kind === 'send') {
      // only what stands free goes by one press; anything to build is looked at in the depot
      const free = !loop.plan(act.goal).toBuild.length;
      const res = free ? loop.buildAndSend(act.goal, { keepDepot: true }) : null;
      if (res?.kind !== 'sent') return d.screens.open(depot);
      if (d.clock.speedIndex === 0) d.clock.setSpeed(1);
      sfx('train.dispatch');
      toast(STR.supply.rolledOut(res.train.name), 'good');
    } else if (act.kind === 'depot') d.screens.open(depot);
    else if (act.kind === 'workshop') d.screens.open(craftingScreen);
    else {
      const store = stores.selected;
      if (!store) return;
      const done = d.commands[act.kind === 'buy' ? 'spotBuy' : 'spotSell'](
        act.good,
        act.units,
        store,
      );
      if (!done.ok) toast(done.message, 'warn');
      else sfx('cash.earn');
    }
  };
  const short = () => (loop.goal ? loop.plan(loop.goal).rows.filter((r) => r.short > 0) : []);
  const notes = (place: Place) =>
    placeWords(place, short(), (g, n) => loop.advice(g, n), loop.fuelTrouble());
  stationPanel.goalWords = (s) => notes({ kind: 'station', id: s.id });
  stationPanel.onAdvice = advise;
  buildingPanel.goalWords = (b) => {
    // a works with no store in reach stands still whatever the goal: the fix is a warehouse
    if (!d.builder.stores.worksStore(b))
      return {
        text: depotReach()
          ? STR.supply.worksNowhere(rules.buildReach, depotReach())
          : STR.sendStep.noWarehouse(rules.buildReach),
        tone: 'short',
        button: {
          label: STR.sendStep.place(stationDef('warehouse').name),
          act: { kind: 'build', maker: 'station', defId: 'warehouse' },
        },
      };
    for (const [id, works] of d.builder.buildings)
      if (works === b) return notes({ kind: 'works', id });
    return null;
  };
  buildingPanel.onAdvice = advise;
  resourceBar.supply = (id) => {
    const row = short().find((r) => r.id === id);
    const a = loop.advice(id, row?.need ?? 0);
    const rows = a.makers.length || row ? supplyRows(a, !!row) : [];
    const trouble = loop.fuelTrouble();
    const words = trouble?.good === id ? fuelWords(trouble) : row ? adviceWords(a) : null;
    return words ? [...rows, ...adviceTip(words, advise)] : rows;
  };
  // names and icons in the cards, the panels and inside tooltips open what they stand for
  bindLinks({
    knows: (id) => RESOURCE_GROUPS.some((g) => g.includes(id)),
    res: (id) => resourceBar.tipOf(id),
    tip: (kind, to) => host.linkTip(kind, to),
    go: (kind, to) => {
      const n = Number(to);
      if (kind === 'train') {
        const t = d.fleet.byId(n);
        if (t) watch(t);
        return !!t;
      }
      if (kind !== 'station' && kind !== 'works') return false;
      const at = kind === 'station' ? d.builder.stationById(n) : d.builder.buildings.get(n);
      if (at) advise({ kind: 'show', maker: kind, id: n, x: at.x, y: at.y });
      return !!at;
    },
  });
  const goalCard = new GoalCard({
    loop,
    atlas: d.atlas,
    act: advise,
    toast,
    run: (fn) => d.commands.act(fn),
    sent: (train, built) => {
      if (!built.length) return watch(train);
      const still = reducedMotion();
      const ms = momentMs(d.crafting.moments++, still);
      playBuildMoment(
        document.getElementById('ui-root')!,
        { atlas: d.atlas, models: built, ms, still },
        () => watch(train),
      );
    },
  });
  const rewardCard = new RewardCard({ loop, atlas: d.atlas, next: goalCard.next });
  const updateLoop = () => {
    const field = host.mode === 'play' && host.viewTarget === 0 && !menuOpen();
    // the build menu and its card take the left side of the field: the reward waits for them
    const building = !!document.querySelector('#toolbar.open, #build-info:not([style*="none"])');
    rewardCard.update(field && !d.screens.current && !building);
    // the reward names the next trains itself; a goal's card stays beside it
    goalCard.update(field && (building || !!loop.goal || !rewardCard.active));
  };
  loopOff.push(
    loop.listen({
      goal: () => updateLoop(),
      reward: (r) => rewardCard.push(r),
      learned: (models) => {
        rewardCard.learned(models);
        sfx('milestone.first');
      },
    }),
  );

  // ---------------------------------------------------------------- undo
  /** One step back or forward: then what was picked may have gone, and the panels may be stale. */
  const historyStep = (way: HistoryWay) => {
    if (menuOpen() || host.recordingRoute) return;
    if (!stepHistory(way, d.commands.history, toast)) return;
    // a tooltip open now tells of the world before the step
    d.tooltip.stack.closeAll();
    d.build.dropGone();
    stationPanel.render();
    buildingPanel.render();
    decorPanel.render();
    landmarkPanel.render();
    outliner.update(0, true);
    trainPanel.update(0, true);
  };
  hud.onHistory = historyStep;
  d.commands.history.onChange = () => hud.setHistory(d.commands.history);
  hud.setHistory(d.commands.history);

  // ---------------------------------------------------------------- menus
  const menuOpen = () => mainMenu.visible || pauseMenu.visible || bankruptScreen.visible;
  /**
   * The title screen was opened from the pause menu, over the game being played: Continue goes
   * back to that game and loading over it asks first. False at boot, where the game under it is the
   * stored one or a world not yet played.
   */
  let titleOverGame = false;
  /**
   * What Continue goes back to: over a game being played that game, described like a save; at boot
   * the stored save, which is the game under the title screen; null when there is none.
   */
  function continueTarget(overGame: boolean): ContinueTarget | null {
    return continueTargetFor(
      overGame,
      (): SlotMeta => ({
        name: '',
        savedAt: host.savedAt ?? 0,
        version: SAVE_VERSION,
        seed: host.seed,
        day: d.clock.day,
        age: d.economy.tier,
        money: d.economy.money,
      }),
      continueMeta,
    );
  }
  /** The title screen over the paused game; `overGame` when the pause menu opened it. */
  function showMainMenu(overGame: boolean) {
    // a bankrupt game is not one to go back to
    if (d.economy.bankrupt) overGame = false;
    // what was done in the game being left is no longer the player's to take back
    d.commands.history.clear();
    titleOverGame = overGame;
    host.pauseForMenu();
    d.screens.close();
    pauseMenu.hide();
    bankruptScreen.hide();
    d.build.setTool({ kind: 'none' });
    mainMenu.show(continueTarget(overGame), { content: contentIsCustom() });
  }
  /**
   * The game is over: the clock stops and the screen comes up over whatever was open. Its way out
   * is Load game or the title, which then goes back to the last save and not to this game
   * (`closeMenus`).
   */
  function showBankrupt() {
    d.commands.history.clear();
    host.pauseForMenu();
    d.screens.close();
    pauseMenu.hide();
    mainMenu.hide();
    titleOverGame = false;
    d.build.setTool({ kind: 'none' });
    bankruptScreen.show({
      day: d.clock.day,
      earned: d.economy.earned,
      testing: !!testingLevel(),
    });
  }
  function openMainMenu() {
    showMainMenu(false);
  }
  function openPauseMenu() {
    if (mainMenu.visible || d.economy.bankrupt) return;
    host.pauseForMenu();
    d.screens.close();
    pauseMenu.show({
      testing: !!testingLevel(),
      editor: host.mode === 'editor',
      mode: gameMode(),
    });
  }
  /** Leave for the title screen: from the editor by a reload, asking over unsaved changes. */
  function quitToTitle() {
    if (host.mode !== 'editor') showMainMenu(true);
    else if (!host.editor?.dirty) host.reloadToMenu();
    else
      void d.namePrompt
        .confirm(STR.editor.unsavedTitle, STR.editor.unsaved, {
          yes: STR.prompt.leave,
          danger: true,
        })
        .then((ok) => ok && host.reloadToMenu());
  }
  function openGuide() {
    d.screens.toggle(guideScreen);
  }
  function closeMenus() {
    pauseMenu.hide();
    mainMenu.hide();
    titleOverGame = false;
    // a bankrupt game does not run again: what closed was the title over its screen
    if (d.economy.bankrupt) showBankrupt();
    else host.resumeGame();
  }
  /**
   * Change the language: in place, whatever is open, game in play or not. The game stores the
   * setting and builds this UI again in the new language (`Game.switchLanguage`).
   */
  function switchLanguage(to: Language) {
    if (to !== language()) host.switchLanguage(to);
  }
  /** Where the player stands for saving: no storage is read, so it may be asked at every refresh. */
  function savingSituation(): ReplaceSituation {
    return {
      mode: host.mode,
      titleShown: mainMenu.visible,
      titleOverGame,
      stored: false,
      bankrupt: d.economy.bankrupt,
    };
  }
  /** What decides whether a replacement asks first, read when the player picks the action. */
  function replaceSituation(): ReplaceSituation {
    return {
      mode: host.mode,
      titleShown: mainMenu.visible,
      titleOverGame,
      stored: !!readSave(),
      bankrupt: d.economy.bankrupt,
    };
  }
  /**
   * The dialog's question before starting something over the game in progress or the stored game
   * (`replaceQuestion`), under `title` and answered `yes`; false when the player says no, so the
   * caller changes nothing. What overwrites a game is the red answer.
   */
  async function confirmReplacement(kind: Replacement, title: string, yes: string) {
    const question = replaceQuestion(kind, replaceSituation());
    if (question === null) return true;
    return d.namePrompt.confirm(title, question, { yes, danger: kind === 'overwrite' });
  }
  /**
   * Run `load`; with a `question` only once the player says yes to it in the game's own dialog.
   * No question (null) loads at once.
   */
  function askBeforeLoad(question: string | null, load: () => void) {
    if (question === null) load();
    else
      void d.namePrompt
        .confirm(STR.saves.loadTitle, question, { yes: STR.prompt.load })
        .then((ok) => ok && load());
  }
  /** Named-save actions shared by the menus and the settings screen. */
  function slotActions(): SlotActions {
    return {
      slots: () => listSlots(),
      loadSlot: (name) => {
        if (!readSlot(name)) {
          d.toasts.push(STR.settings.noSave, 'warn');
          return;
        }
        askBeforeLoad(loadQuestion(name, replaceSituation()), () => {
          if (!host.loadSlot(name)) d.toasts.push(STR.settings.noSave, 'warn');
        });
      },
      deleteSlot: (name) => {
        host.deleteSlot(name);
        mainMenu.changed();
        d.toasts.push(STR.settings.slotDeleted(name), 'info');
      },
    };
  }
  /**
   * Load the stored game, the autosave Continue goes back to. It loads that game itself and
   * replaces none, so it asks only over a game in play.
   */
  function loadLastSave() {
    if (!readSave()) {
      d.toasts.push(STR.settings.noSave, 'warn');
      return;
    }
    const question = asksBeforeReplacing('leave', replaceSituation())
      ? STR.saves.confirmLoadLast
      : null;
    askBeforeLoad(question, () => {
      if (!host.loadSave()) d.toasts.push(STR.settings.noSave, 'warn');
    });
  }
  /**
   * Saved games, on a tab: the title's button, the pause menu's Save as... and Load game, and
   * Settings' Save as... A save asks before it replaces one of the same name, in the screen.
   */
  const savedGames = new SavedGamesScreen(
    {
      ...slotActions(),
      autosave: () => continueMeta(),
      savedAt: () => host.savedAt,
      autosaveOn: () => !!d.settings.autosave,
      loadLast: loadLastSave,
      situation: replaceSituation,
      defaultName: () => `${STR.menu.day(d.clock.day)} · ${host.seed}`,
      exists: (name) => hasSlot(name),
      saveAs: (name) => host.saveSlot(name),
    },
    d.namePrompt,
  );
  savedGames.redraw = () => d.screens.redraw();
  /** the screen Saved games was opened over: Settings, which it goes back to; none, a menu */
  let savedOver: Screen | null = null;
  // a save went through: Saved games goes back to the screen it was opened over, which is drawn
  // again (the clock stays where it was); opened from a menu it closes the menus, and the game goes on
  savedGames.onSaved = () => {
    if (savedOver) {
      d.screens.back();
      if (savedOver === settingsScreen) settingsScreen.render();
    } else {
      d.screens.close();
      closeMenus();
    }
  };
  function openSaved(tab: SavedTab) {
    savedOver = d.screens.current;
    savedGames.show(tab);
    d.screens.push(savedGames);
  }
  const mainMenu = new MainMenu(
    {
      ...slotActions(),
      // a bankrupt game is over: Continue goes back to the last save, not to it
      continue: () => (d.economy.bankrupt ? loadLastSave() : closeMenus()),
      tunings: () => listRulePresets(),
      levels: () => listLevels(),
      asks: (kind) => replaceEffect(kind, replaceSituation()),
      savedGames: () => openSaved('load'),
      // the pick is staged only once every question is answered yes, and a refused staging starts nothing
      newGame: async (seed, mode, tuning) => {
        if (!(await confirmReplacement('overwrite', STR.menu.newGame, STR.prompt.start))) return;
        const unusable = startNewGame(tuning, stageNewGameTuning, () => host.newGame(seed, mode));
        if (unusable) d.toasts.push(unusable, 'warn');
      },
      playLevel: async (id) => {
        if (await confirmReplacement('overwrite', STR.menu.playLevelTitle, STR.prompt.play))
          host.playLevel(id);
      },
      editLevel: async (id) => {
        if (await confirmReplacement('leave', STR.menu.editLevelTitle, STR.prompt.edit))
          host.editLevel(id);
      },
      newLevel: async (size, generated, seedText) => {
        if (await confirmReplacement('leave', STR.menu.newLevel, STR.menu.newLevel))
          host.newLevel(size, generated, seedText);
      },
      // the Levels screen draws its own list again; the title's count follows when it shows
      deleteLevel: (id) => host.deleteLevel(id),
      importLevel: (json) => host.importLevel(json),
      exportLevel: (id) => JSON.stringify(listLevels().find((l) => l.id === id) ?? null),
      sandbox: () => d.screens.open(sandboxScreen),
      settings: () => d.screens.open(settingsScreen),
      audio: toggleAudio,
      credits: () => d.screens.open(creditsScreen),
    },
    d.namePrompt,
    d.screens,
  );
  const pauseMenu = new PauseMenu({
    ...slotActions(),
    resume: () => closeMenus(),
    save: () => {
      host.save();
      closeMenus();
    },
    saveAs: () => openSaved('save'),
    loadGame: () => openSaved('load'),
    settings: () => d.screens.open(settingsScreen),
    audio: toggleAudio,
    sandbox: () => d.screens.open(sandboxScreen),
    backToEditor: () => host.backToEditor(),
    mainMenu: quitToTitle,
  });

  const bankruptScreen = new BankruptScreen({
    loadGame: () => openSaved('load'),
    // the title over the stored game, as at boot: it describes the last save, not this game
    mainMenu: () => showMainMenu(false),
    backToEditor: () => host.backToEditor(),
  });

  const roots: Node[] = [
    mainMenu.root,
    pauseMenu.root,
    bankruptScreen.root,
    d.screens.root,
    advisor.root,
    // the goal line and the alert pins stand in one strip: never one over the other (style.css)
    el(
      'div',
      { id: 'top-strip' },
      goalLine.root,
      alertBar.root,
      el('div', { id: 'loop-cards' }, goalCard.root, rewardCard.root),
    ),
    outliner.root,
    trainPanel.root,
    el('div', { class: 'vignette' }),
    yieldLabel.root,
    cursorNote.root,
    hud.root,
    hud.pausedPill,
    hud.menuBar.pane,
    resourceBar.root,
    minimap.root,
    debug.root,
    overviewBanner,
    // after the banner, whose `show` hides it, and before the hint it hides (style.css)
    stationPanel.root,
    townPanel.root,
    d.namePrompt.root,
    el(
      'div',
      { id: 'hint' },
      el('span', {
        class: 'hint-field',
        text: `${STR.hints.camera}${import.meta.env.DEV ? `   ${STR.hints.debugKey}` : ''}   ${STR.hints.firstKeys(
          goalKeys().keys.depot,
          goalKeys().keys.market,
          STR.guide.keyNames.Space ?? 'Space',
        )}`,
      }),
      // the overview has no wheel zoom and no pan keys to list: its own line stands there
      el('span', { class: 'hint-overview', text: STR.hints.overview }),
    ),
    toolbar.root,
    buildingPanel.root,
    decorPanel.root,
    landmarkPanel.root,
    d.toasts.root,
    d.tooltip.root,
    d.tooltip.stackRoot,
  ];
  if (from)
    from.roots.forEach((old, i) => {
      if (old !== roots[i]) old.parentNode?.replaceChild(roots[i], old);
    });
  else d.uiRoot.append(...roots);

  /**
   * Where the toasts stand: over the bar, which changes height with what it shows (hidden, it
   * measures 0) and over the camera keys' hint too, which stands at the bottom left over the
   * bar's status line. Over an open screen they stand on its lower edge, just above its footer:
   * its head and its buttons stay clear, and what a toast covers is a few lines of the body.
   */
  placeToasts = () => {
    const rootStyle = d.toasts.root.style;
    const frame = d.screens.current ? d.screens.root.querySelector('.k-frame') : null;
    d.toasts.root.classList.remove('in-foot');
    rootStyle.top = '';
    rootStyle.left = '';
    rootStyle.width = '';
    rootStyle.transform = '';
    if (frame) {
      const box = (r: DOMRect): Box => ({
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      });
      const footEl = frame.querySelector('.k-foot');
      const stuff: Box[] = [];
      footEl?.querySelectorAll('button, input, select, label, .k-note').forEach((n) => {
        const r = document.createRange();
        // a note runs the footer's width but says little of it: what it says is what stands there
        if (n.classList.contains('k-note')) r.selectNodeContents(n);
        else r.selectNode(n);
        const b = r.getBoundingClientRect();
        if (b.width > 0) stuff.push(box(b));
      });
      const spot = toastSpot(
        { w: window.innerWidth, h: window.innerHeight },
        box(frame.getBoundingClientRect()),
        footEl ? box(footEl.getBoundingClientRect()) : null,
        stuff,
        d.toasts.root.offsetHeight,
      );
      if (spot.kind === 'above') {
        rootStyle.top = `${spot.offset}px`;
        rootStyle.bottom = 'auto';
      } else {
        rootStyle.bottom = `${spot.offset}px`;
      }
      if (spot.kind === 'foot') {
        rootStyle.left = `${spot.left}px`;
        rootStyle.width = `${spot.width}px`;
        rootStyle.transform = 'none';
        d.toasts.root.classList.add('in-foot');
      }
      return;
    }
    rootStyle.bottom = '';
    const hintBar = d.uiRoot.querySelector<HTMLElement>('#hint');
    const hintReach = hintBar
      ? (Number.parseFloat(getComputedStyle(hintBar).bottom) || 0) + hintBar.offsetHeight
      : 0;
    d.toasts.root.style.bottom = `${toastBottom(toolbar.barRoot.offsetHeight, hintReach)}px`;
  };
  d.toasts.onShow = placeToasts;
  // the paused pill stands over the right end of the resource bar: its cells keep out from under it
  hud.onPill = (shown) => resourceBar.reserve(shown ? hud.pausedPill.offsetWidth + 8 : 0);
  let dockWatch: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    dockWatch = new ResizeObserver(() => {
      placeToasts();
      // and the panels at the top left end over the dock, whatever it shows (style.css)
      d.uiRoot.style.setProperty('--dock-height', `${toolbar.root.offsetHeight}px`);
      // the tool card steps aside of a panel: the panel only keeps clear of the bar itself
      d.uiRoot.style.setProperty('--bar-height', `${toolbar.barRoot.offsetHeight}px`);
    });
    dockWatch.observe(toolbar.root);
    dockWatch.observe(toolbar.barRoot);
    const hintNode = d.uiRoot.querySelector('#hint');
    if (hintNode) dockWatch.observe(hintNode);
  }

  // ---------------------------------------------------------------- keys
  const keyScreens: Record<KeyScreen, Screen> = {
    depot,
    contracts: contractsScreen,
    crafting: craftingScreen,
    roster: rosterScreen,
    market: marketScreen,
    research: researchScreen,
  };
  const keys: KeyHost = {
    get menuOpen() {
      return menuOpen();
    },
    get pauseMenuOpen() {
      return pauseMenu.visible;
    },
    get mode() {
      return host.mode;
    },
    get viewTarget() {
      return host.viewTarget;
    },
    get overviewSettled() {
      return host.viewBlend > 0.99;
    },
    get screenOpen() {
      return !!d.screens.current;
    },
    get building() {
      return d.build.tool.kind !== 'none' || !!d.build.selected;
    },
    get categoryOpen() {
      return toolbar.open !== null;
    },
    get trainOpen() {
      return host.selectedTrain !== null;
    },
    get recording() {
      return host.recordingRoute;
    },
    get overviewTrain() {
      return host.overviewTrainId !== null;
    },
    get tooltipsOpen() {
      return d.tooltip.stack.pinned;
    },
    get hoverTooltipsOpen() {
      return d.tooltip.stack.open && !d.tooltip.stack.pinned;
    },
    get barMenuOpen() {
      return hud.menuBar.isOpen;
    },
    toggleDebug: () => {
      if (debugAccess()) debug.toggle();
    },
    closeTooltips: () => {
      // the build controller reads Escape later in the same frame: this one is spent
      if (d.tooltip.stack.escape()) d.build.takeEscape();
    },
    // a hover tooltip goes without taking the Escape: it belongs to what Escape does next
    closeHoverTooltips: () => d.tooltip.stack.closeAll(),
    closeBarMenu: () => {
      // an Escape that closed it is spent as well: the tool in hand stays
      hud.menuBar.close();
      d.build.takeEscape();
    },
    closeScreen: () => {
      // a screen that only a choice leaves stays; Esc did its job by not reaching the pause menu
      if (!d.screens.current?.noClose) d.screens.back();
    },
    closeTrain: () => host.selectFieldTrain(null),
    closeMenus,
    openPauseMenu,
    toggleScreen: (s) => d.screens.toggle(keyScreens[s]),
    toggleOverview: () => host.toggleOverview(),
    cycleTool: (dir) => toolbar.bar.cycle(dir),
    toggleReclass: (target) => toolbar.bar.toggleReclass(target),
    cycleType: (dir) => toolbar.bar.cycleGroup(dir),
    selectPiece: (i) => toolbar.bar.selectIndex(i),
    openCategory: (i) => toolbar.bar.openAt(i),
    closeCategory: () => toolbar.bar.closeCategory(),
    cycleCategory: (dir) => toolbar.bar.cycleCategory(dir),
    toggleDemolish: () => toolbar.bar.toggleDemolish(),
    stepSpeed: (dir) => d.clock.stepSpeed(dir),
    togglePause: () => d.clock.togglePause(),
    toggleRecording: () => host.toggleRecording(),
    finishRecording: () => host.finishRecording(),
    cancelRecording: () => host.cancelRecording(),
    dropOverviewTrain: () => host.dropOverviewTrain(),
    leaveOverview: () => host.setView(0),
    undo: () => historyStep('undo'),
    redo: () => historyStep('redo'),
  };

  // ---------------------------------------------------------------- the screens, by id
  const screenById = new Map<string, Screen>();
  for (const sc of [
    depot,
    trainScreen,
    marketScreen,
    researchScreen,
    tuningScreen,
    contentScreen,
    creditsScreen,
    sandboxScreen,
    guideScreen,
    settingsScreen,
    audioScreen,
    craftingScreen,
    rosterScreen,
    inspectScreen,
    contractsScreen,
    signalGuide,
    ageScreen,
    notificationsScreen,
    wearAlert,
    alertPopup,
    savedGames,
    ...mainMenu.ownScreens,
  ])
    screenById.set(sc.id, sc);

  // ---------------------------------------------------------------- what the old UI had up
  if (from) {
    const before = from;
    titleOverGame = before.menuState.titleOverGame;
    savedOver = (before.menuState.savedOver && screenById.get(before.menuState.savedOver)) || null;
    // the build tool: its category, the Drill's settings and the card of the tool in hand
    carryFields(before.toolbar.bar, toolbar.bar, [
      'open',
      'drillFloor',
      'rampMode',
      'status',
      'groupOf',
    ]);
    if (before.toolbar.bar.editor) toolbar.setEditor(true);
    toolbar.bar.drilling = d.build.drilling;
    toolbar.setActive(d.build.tool);
    buildInfo.show(toolbar.item(d.build.tool));
    toolbar.refresh();
    // what stands picked: the panels open on the same train, station, works, piece or landmark
    carryFields(before.trainPanel, trainPanel, ['tab']);
    if (before.trainPanel.train) trainPanel.show(before.trainPanel.train);
    trainPanel.markTab();
    trainPanel.setOverview(host.viewTarget === 1);
    carryFields(before.stationPanel, stationPanel, ['tab']);
    if (before.stationPanel.station) stationPanel.open(before.stationPanel.station);
    if (before.buildingPanel.building) buildingPanel.open(before.buildingPanel.building);
    if (before.decorPanel.decor) decorPanel.open(before.decorPanel.decor);
    if (before.landmarkPanel.item) landmarkPanel.open(before.landmarkPanel.item);
    carryFields(before.outliner, outliner, ['tab', 'scope', 'expanded', 'picked']);
    outliner.update(0, true);
    if (before.advisor.open) advisor.toggle(true);
    if (before.debug.open) debug.toggle();
    goalLine.inherit(before.goalLine, say);
    goalLine.setAway(host.viewTarget === 1);
    // the menus, then the screens over them
    const title = before.mainMenu.shownWith;
    if (title) mainMenu.show(title.save, title.custom);
    const paused = before.pauseMenu.shownWith;
    if (paused) pauseMenu.show(paused);
    const broke = before.bankruptScreen.shownWith;
    if (broke) bankruptScreen.show(broke);
    const old = d.screens.openScreens;
    for (const o of old)
      if (o.id === 'alert-popup') alertPopup.inherit(o as AlertPopup, say);
      else if (o.id === 'train' && (o as TrainScreen).train)
        trainScreen.open((o as TrainScreen).train!);
    d.screens.replaceOpen((o) => {
      const twin = screenById.get(o.id);
      if (!twin) return o;
      carryFields(o, twin, SCREEN_FIELDS[o.id] ?? []);
      return twin;
    });
    const top = d.screens.current;
    pauseMenu.setCovered(!!top);
    bankruptScreen.setCovered(!!top);
    mainMenu.setCovered(!!top);
    placeToasts();
  }

  return {
    hud,
    depot,
    bankruptScreen,
    screenById,
    roots,
    get menuState() {
      return { titleOverGame, savedOver: savedOver?.id ?? null };
    },
    dispose() {
      dockWatch?.disconnect();
      for (const off of loopOff) off();
    },
    marketScreen,
    resourceBar,
    tuningScreen,
    contentScreen,
    settingsScreen,
    craftingScreen,
    rosterScreen,
    contractsScreen,
    minimap,
    debug,
    overviewBanner,
    toolbar,
    buildingPanel,
    decorPanel,
    landmarkPanel,
    outliner,
    trainPanel,
    alerts,
    advisor,
    goalLine,
    updateLoop,
    wearAlert,
    buildInfo,
    stationPanel,
    townPanel,
    mainMenu,
    pauseMenu,
    get menuOpen() {
      return menuOpen();
    },
    get gameInPlay() {
      return canSaveHere(savingSituation());
    },
    openMainMenu,
    openPauseMenu,
    showBankrupt,
    closeMenus,
    toggleAudio,
    openGuide,
    keys,
  };
}
