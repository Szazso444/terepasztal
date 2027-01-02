import { el, fmtMoney } from './dom';
import { STR } from '../strings';
import { noteText } from './noteText';
import { setRich, withIcons } from './resIcon';
import { chipToken, costRich, namesRich, stripRich } from './resTokens';
import type { Screen } from './modal';
import type { TrainLoop } from '../sim/trainLoop';
import { comesWithDepot, goalDepot, goalOf, type TrainGoal } from '../sim/trainGoal';
import { nextGoals, suggestTrain } from '../sim/suggestTrain';
import { craftTier, MAX_SAVED } from '../gacha/crafting';
import type { Inventory } from '../gacha/inventory';
import { Fleet, MAX_LOCOS, MAX_WAGONS } from '../sim/fleet';
import type { Builder } from '../sim/build';
import {
  isRetired,
  itemDef,
  itemKind,
  locoDef,
  wagonDef,
  levelMul,
  type WagonDef,
  type Item,
} from '../gacha/items';
import { isWorksTrain, mendRate } from '../sim/mendSkills';
import {
  consistPhysics,
  defaultLocoMode,
  serviceLocoType,
  type RouteMode,
  type Train,
  type StopPlan,
} from '../sim/trains';
import { stationDef, type Station } from '../sim/stations';
import { consistGauge, gaugeOf } from '../sim/compat';
import { nextStopId } from './trainView';
import { TRAIN_COLOURS, shownTrainColour } from '../sim/trainColours';
import type { AtlasRegistry } from '../engine/atlas';
import { sfx } from '../engine/audio';
import { buildIcon } from './buildIcons';
import {
  actionButton,
  emptyState,
  labelValue,
  lineIcon,
  listDetail,
  listRow,
  meter,
  note,
  numberField,
  sectionHeader,
  segmented,
  tabStrip,
  textField,
  toggleSwitch,
  well,
  type FootAction,
  type FootSpec,
} from './kit';
import { trainLabels } from './labels';
import { ScheduleEditor } from './scheduleEditor';
import { Bindings, bindMeter, keepScroll } from './liveView';
import { DepotBar } from './depotBar';
import { consistStrip } from './depotStrip';
import { vehicleArt } from './economyParts';
import { copyTip, vehicleRow } from './vehicleRow';
import {
  checkLifetime,
  clickedCount,
  dispatchModes,
  dockView,
  foldStock,
  gateAnswerOf,
  gateShown,
  gateSide,
  gateSpots,
  gateWords,
  haulShare,
  haulTone,
  locoStats,
  movedPick,
  pruneToFree,
  refusalAt,
  routeRuns,
  draftAction,
  fillFromFree,
  freeName,
  isNewPick,
  keptSaved,
  momentMs,
  replacesSuggested,
  stepDraft,
  wayOut,
  staleGate,
  stateText,
  stateTone,
  carriedOf,
  loadable,
  runsEmpty,
  sideWord,
  stockGroups,
  stockOrder,
  stopSummary,
  stripCars,
  trainRowText,
  trainsByDepot,
  trainsHomeAt,
  trainsShown,
  wagonStats,
  wagonShort,
  type Car,
  type GateAnswer,
  type StockGroup,
  type TrainScope,
} from './depotView';
import { currentStopIndex } from './trainScreenView';
import { trainChip } from './trainView';
import type { Confirm } from './menu';
import { playBuildMoment, reducedMotion } from './buildMoment';
import { blockerText, depotTool, ghostTip, materialsLine, newCopy, savedStrip } from './depotGoal';
import { sameConsist } from '../sim/trainLoop';
import { goalNames, swapView } from './goalCard';
import { railGaps, type RailGap } from '../sim/railGap';
import type { AdviceAct } from './adviceLine';
import { blockerWords, ownLineButton } from './goalCardView';
import { loopOffer, sendStep, trackClassOf, type SendStep } from './sendView';
import { cargoWord } from '../sim/cargo';
import type { Tool } from './toolbar';

type RouteChoice = 'auto' | 'custom' | RouteMode;
type NewTab = 'consist' | 'route';

const TONES: readonly string[] = ['good', 'info', 'warn', 'bad'];

type StockKind = 'loco' | 'wagon';

/** One train in the list on the left: its row, and the part of it that follows the train. */
interface TrainRow {
  root: HTMLElement;
  update(): void;
}

/** A depot's head in the list of all trains. */
interface GroupHead {
  root: HTMLElement;
  count: HTMLElement;
}

/** What the dock and the footer say of the new train: the answer of `Fleet.dispatchCheck`. */
interface Check {
  /** why `create` would refuse it, null when it would roll out */
  reason: string | null;
  /** the dock's line: the gate it would take, or what stops it */
  dock: { text: string; ok: boolean };
  depot: Station | null;
  gate: { x: number; y: number } | null;
  /** the depot this consist's gauge finds, when it is not the one chosen */
  elsewhere: Station | null;
  /** the stations the automatic route would visit, in order */
  auto: string[];
  /** what the first stop makes, and its name; what every stop of the route makes */
  firstMade: string[];
  firstName: string;
  routeMade: string[];
  /** stations on the depot's rails */
  served: number;
  /** it would roll out onto a line a train is already out on, with no passing place between */
  noPassing: boolean;
  /** the nearest station whose rails reach no depot */
  gap: RailGap | null;
  /** how long the answer stands, ms */
  lifetime: number;
}

/**
 * Depot: assemble trains from owned rolling stock and program their looped schedule. One order,
 * from the top: the depot, the consist, the route, the name and Dispatch.
 */
export class DepotScreen implements Screen {
  readonly id = 'depot';
  readonly title = STR.depot.title;
  readonly icon = 'train';
  private readonly split = listDetail(300);
  private readonly bar = new DepotBar({
    chosen: () => this.depotId,
    trains: (id) => trainsHomeAt(this.homes.values(), id),
    gate: (id) => gateShown(this.gates.get(id)),
    pick: (id) => this.chooseDepot(id),
  });
  readonly root = el('div', { class: 'dp-screen' }, this.bar.root, this.split.root);
  // the list on the left
  private readonly newBtn = actionButton(STR.depot.newTrain, () => this.showDraft(), {
    icon: 'plus',
    cls: 'dp-new',
  });
  private readonly scopeBox = el('div', { class: 'dp-scope' });
  private readonly count = el('span');
  private readonly rowsBox = el('div', { class: 'dp-rows' });
  private readonly emptyBox = el('div');
  private readonly rows = new Map<Train, TrainRow>();
  private readonly heads = new Map<number | null, GroupHead>();
  /** a train whose row is to be brought into sight, once the list is in the page */
  private reveal: Train | null = null;
  /** the depot each train belongs to, read at each refresh */
  private readonly homes = new Map<Train, number | null>();
  /** the last answer about each depot's gates */
  private readonly gates = new Map<number, GateAnswer>();
  private scope: TrainScope = 'here';
  /** what the list's choice was drawn from, and what the empty list says */
  private scopeShown = '';
  private emptyShown = '';
  // the roll-out block under the new train: the gate it would take, the train's name
  private readonly dock = el('div', { class: 'dp-dock' });
  private readonly gateLine = el('span', { class: 'dp-gate' });
  private readonly servedLine = el('span', { class: 'k-note' });
  /** beside Dispatch: a train is out on this line and nothing lets two pass (a warning only) */
  /** the train whose Same again waits: its like would jam the line */
  private jammed: Train | null = null;
  private readonly jamLine = el('span', { class: 'k-note dp-jam' });
  private readonly nameField = textField({
    placeholder: STR.depot.namePlaceholder,
    maxLength: 24,
    title: STR.depot.nameHint,
  });
  /** a train of another gauge: one press takes the screen to the depot that can roll it out */
  private readonly useDepot = actionButton(
    '',
    () => {
      const d = this.check().elsewhere;
      if (d) this.chooseDepot(d.id);
    },
    { cls: 'small dp-use' },
  );
  /** what follows the picked train, or the new train's route */
  private readonly live = new Bindings();
  private readonly dockLive = new Bindings();
  private readonly scheduleEditor: ScheduleEditor;
  /** the steppers of the rows drawn, by group: a press keeps its place across a redraw */
  private readonly steppers = new Map<string, HTMLElement>();
  /** what the last action here came to: it stands in the dock until the draft changes */
  private notice: string | null = null;
  private detailSig = '';
  private shown = '';
  private locoUids: number[] = [];
  private wagonUids: number[] = [];
  private schedule: StopPlan[] = [];
  /** the models of the draft's vehicles still to be built, by their negative number in the picks */
  private readonly news = new Map<number, string>();
  private nextNew = -1;
  /** the running train the draft takes the place of */
  private replacing: number | null = null;
  /** the draft is the game's suggestion, not yet changed */
  private suggested = false;
  /** the goal the draft has taken in: a changed goal replaces the draft once */
  private seenGoal = '';
  /** the build moment runs: nothing else is pressed */
  private building = false;
  /** the scene of the build moment; a test skips it */
  playMoment = playBuildMoment;
  /** the Depot is to close and the camera to go with this train */
  onLeave: ((t: Train) => void) | null = null;
  /** the draft became the goal: the Depot closes */
  onGoalSet: ((why?: string) => void) | null = null;
  /** no loop fits: the first step to a line of its own is taken on the map */
  onOwnLine: ((act: AdviceAct) => void) | null = null;
  /** a passing loop is to be laid on the line out of this depot */
  onPassingLoop: ((depotId: number, cls: string) => void) | null = null;
  /** back to the map, nothing changed */
  onBack: (() => void) | null = null;
  /** the way out beside a reason: a build tool, or the workshop */
  onPickTool: ((tool: Tool | 'track') => void) | null = null;
  onWorkshop: (() => void) | null = null;
  /** take up the track tool of a line at this depot's gate */
  onLayTrack: ((depotId: number, cls: string) => void) | null = null;
  /** show a tile of the map, behind the closed screen */
  onShowTile: ((at: { x: number; y: number }) => void) | null = null;
  /** draw the recipe of a model the draft holds */
  onDraw: ((defId: string) => void) | null = null;
  /** what Same again came to for a train in service: said in the footer beside its button */
  private said: { train: Train; text: string } | null = null;
  private editing: Train | null = null;
  private tab: NewTab = 'consist';
  private routeMode: RouteChoice = 'auto';
  /** what cannot roll out of this depot is unfolded */
  private showBarred = false;
  /** the maintenance and service wagons are unfolded */
  private showService = false;
  /** the depot chosen: the new train rolls out of it, and the list shows its trains */
  private depotId: number | null = null;
  private checkCache: { key: string; at: number; value: Check } | null = null;
  /** the row of the first free maintenance wagon of the depot's gauge, on the consist tab */
  private maintenanceRow: HTMLElement | null = null;
  /** the next draw brings that row into view (`showMaintenance`) */
  private seekMaintenance = false;
  onFocusTrain: ((t: Train) => void) | null = null;
  /** the player pressed Show: the game peeks at the depot and marks the gate */
  onFocusDepot: ((d: Station, gate: { x: number; y: number } | null) => void) | null = null;
  /** a train rolled out of Dispatch, and how many trains there are now */
  onDispatched: ((t: Train, trainsOut: number) => void) | null = null;
  /** the player chose this depot here, as a pick in Fleet does */
  onChooseDepot: ((id: number) => void) | null = null;
  onDetails: ((t: Train) => void) | null = null;
  /** the Roster over this screen, on a copy */
  onRoster: ((uid: number) => void) | null = null;
  /** the seconds a train has stood stuck; null if it has not */
  stuckFor: ((id: number) => number | null) | null = null;
  /** the footer's actions changed: the frame draws it now, not at the next refresh */
  onRedraw: (() => void) | null = null;

  constructor(
    private readonly inventory: Inventory,
    private readonly fleet: Fleet,
    private readonly builder: Builder,
    private readonly atlas: AtlasRegistry,
    /** the game's dialog: a recall is asked first */
    private readonly prompt: Confirm,
    /** the desk of the train loop: the goal, building and sending out */
    private readonly loop: TrainLoop,
  ) {
    this.scheduleEditor = new ScheduleEditor(builder, () => this.stopsEdited());
    this.split.list.head.append(this.newBtn, this.scopeBox);
    this.split.list.body.append(
      well({ title: STR.depot.trains, right: this.count }, this.rowsBox, this.emptyBox),
    );
    this.dock.append(
      el('div', { class: 'dp-rl dp-rl-g' }, this.gateLine, this.servedLine, this.useDepot),
      el(
        'div',
        { class: 'dp-rl dp-rl-n' },
        actionButton(STR.depot.show, () => this.showDepot(), {
          cls: 'small',
          icon: 'eye',
          title: STR.depot.showHint,
        }),
        this.nameField.root,
        el(
          'label',
          { class: 'k-inrow dp-keep' },
          el('small', { text: STR.depotGoal.keepOpen }),
          toggleSwitch(
            STR.depotGoal.keepOpen,
            () => this.crafting.keepDepotOpen,
            (v) => (this.crafting.keepDepotOpen = v),
          ),
        ),
      ),
      // the whole width of the dock, just over the gold button
      this.jamLine,
    );
    // the dock stands under the detail pane's scroll
    this.split.root.lastElementChild?.append(this.dock);
    // the dock says where a train would leave from; why Dispatch is out of reach is said once, by
    // the button (`dockView`)
    this.dockLive.text(this.gateLine, () => dockView(this.check()).gate);
    this.dockLive.add(() => {
      const t = dockView(this.check()).gate;
      if (this.gateLine.title !== t) this.gateLine.title = t;
    });
    this.dockLive.tone(this.gateLine, ['ok', 'bad'], () => (this.check().dock.ok ? 'ok' : 'bad'));
    this.dockLive.text(this.servedLine, () => {
      const c = this.check();
      const notice = this.dockNotice();
      if (notice) return notice;
      if (!c.depot) return '';
      const served = STR.depot.servedBy(c.served);
      return dockView(c).gate ? `· ${served}` : served;
    });
    this.dockLive.toggle(this.servedLine, 'dp-notice', () => this.dockNotice() !== null);
    this.dockLive.text(this.jamLine, () => {
      const c = this.check();
      // rails that do not reach the depot are said in the footer: mending them comes first
      return c.noPassing && !c.gap && this.stepKind !== 'short' ? STR.sendStep.jam : '';
    });
    this.dockLive.add(() => {
      const t = this.dockNotice() ?? '';
      if (this.servedLine.title !== t) this.servedLine.title = t;
    });
    this.dockLive.add(() => {
      const d = this.check().elsewhere;
      this.useDepot.hidden = !d;
      const label = d ? STR.depot.useDepot(d.name) : '';
      if (this.useDepot.textContent !== label) this.useDepot.textContent = label;
    });
    keepScroll(this.root);
  }

  /**
   * Open on this depot: its trains in the list, a new train rolling out of it. The caller puts the
   * screen up; the draft stands as it was left.
   */
  openOn(id: number) {
    this.depotId = id;
    this.scope = 'here';
    this.showBarred = false;
    this.editing = null;
    this.notice = null;
    this.checkCache = null;
    if (this.root.isConnected) this.render();
  }

  /** Open on a train: its depot, its row, its detail. The caller puts the screen up. */
  showTrain(t: Train) {
    const home = this.fleet.homeDepot(t);
    this.depotId = home?.id ?? this.depotId;
    // a train whose gauge has no depot left is listed under All
    this.scope = home ? 'here' : 'all';
    this.editing = t;
    this.reveal = t;
    this.checkCache = null;
    if (this.root.isConnected) this.render();
  }

  onOpen() {
    this.gates.clear();
    this.checkCache = null;
    this.takeDraft();
    this.render();
  }

  private get crafting() {
    return this.loop.deps.crafting;
  }

  // ---------------------------------------------------------------- the draft of the loop

  /** A vehicle of the draft: a free copy, or one still to be built. */
  private copy(uid: number) {
    if (!isNewPick(uid)) return this.inventory.byUid(uid);
    const id = this.news.get(uid);
    return id ? newCopy(uid, id) : undefined;
  }

  private addNew(defId: string): number {
    const uid = this.nextNew--;
    this.news.set(uid, defId);
    return uid;
  }

  /** The draft as a goal: its models in order. */
  private draft(name?: string): TrainGoal {
    const models = (uids: number[]) => uids.flatMap((u) => this.copy(u)?.defId ?? []);
    return {
      locos: models(this.locoUids),
      wagons: models(this.wagonUids),
      depotId: this.depotId,
      ...(name ? { name } : {}),
      ...(this.replaced() ? { replaces: this.replacing! } : {}),
    };
  }

  /** Put a consist in the draft: free copies first, the highest level of each, then ones to build. */
  private loadConsist(goal: TrainGoal) {
    const taken = new Set<number>();
    const old = goal.replaces ?? null;
    const take = (defId: string) => {
      // the vehicles of the train it replaces are as good as free
      const free = this.inventory.items
        .filter((i) => i.assigned === null || i.assigned === old)
        .filter((i) => i.defId === defId && !taken.has(i.uid))
        .sort((a, b) => b.level - a.level)[0];
      if (!free) return this.addNew(defId);
      taken.add(free.uid);
      return free.uid;
    };
    this.news.clear();
    this.replacing = old;
    this.locoUids = goal.locos.map(take);
    this.wagonUids = goal.wagons.map(take);
    this.depotId = goalDepot(goal, this.loop.deps)?.id ?? goal.depotId ?? this.depotId;
    this.suggested = false;
    this.editing = null;
    this.tab = 'consist';
    this.notice = null;
    this.checkCache = null;
  }

  /** A goal not seen yet is the draft; with no draft and no goal, a fitting train is suggested. */
  private takeDraft() {
    if (this.seekMaintenance) return;
    // an untouched suggestion is made again: the line or the shed may have changed since
    if (this.suggested) {
      this.locoUids = [];
      this.wagonUids = [];
      this.news.clear();
      this.suggested = false;
    }
    const goal = this.loop.goal;
    const key = goal ? JSON.stringify([goal.locos, goal.wagons, goal.replaces]) : '';
    const empty = !this.locoUids.length && !this.wagonUids.length;
    // a train picked stays picked under a suggestion; only a goal not seen yet comes forward
    const picked = this.editing;
    const fresh = !!goal && key !== this.seenGoal;
    if (goal && (fresh || empty)) this.loadConsist(goal);
    else if (empty) this.suggest();
    else this.followGauge();
    if (!fresh) this.editing = picked;
    this.seenGoal = key;
  }

  /** A depot of the draft's gauge built since the draft was made: the draft moves to it. */
  private followGauge() {
    const draft = this.draft();
    const gauge = consistGauge([...draft.locos, ...draft.wagons].map(itemDef));
    const chosen = this.chosen();
    if (!gauge || gauge === 'mixed' || !chosen || (chosen.def.gauge ?? 'regular') === gauge) return;
    const depot = goalDepot(draft, this.loop.deps);
    if (depot) this.depotId = depot.id;
  }

  private suggest() {
    const depot = this.chosen() ?? this.builder.depots()[0];
    if (!depot || this.schedule.length || this.routeMode !== 'auto') return;
    this.depotId = depot.id;
    const goal = suggestTrain(depot, this.loop.deps);
    if (!goal) return;
    this.loadConsist(goal);
    this.suggested = true;
  }
  refresh() {
    // covered by another screen, nothing here is looked at; it is read again as it comes back
    if (!this.root.isConnected) return;
    // a train recalled elsewhere leaves the screen with it
    if (this.editing && !this.fleet.trains.includes(this.editing)) this.showDraft();
    this.syncList();
    if (this.detailSignature() !== this.detailSig) this.renderDetail();
    else {
      this.live.run();
      if (!this.editing && this.tab === 'route' && this.routeMode === 'custom')
        this.scheduleEditor.sync(this.schedule);
    }
    if (!this.editing) this.dockLive.run();
  }

  frameFooter(): FootSpec {
    const t = this.editing;
    if (t && this.jammed === t) return this.jamFooter(t);
    if (t)
      return {
        actions: [
          {
            label: STR.depot.locate,
            icon: 'eye',
            title: STR.depot.locateHint,
            onClick: () => this.onFocusTrain?.(t),
          },
          {
            label: STR.depot.recall,
            icon: 'undo',
            danger: true,
            title: STR.depot.recallHint,
            onClick: () => void this.recall(t),
          },
          {
            label: STR.depot.details,
            title: STR.depot.detailsHint,
            onClick: () => this.onDetails?.(t),
          },
          {
            label: STR.depot.improve,
            title: STR.depot.improveHint,
            onClick: () => this.improve(t),
          },
          {
            label: STR.depot.again,
            icon: 'copy',
            primary: true,
            title: STR.depot.againHint,
            onClick: () => void this.sameAgain(t),
          },
        ],
        note: this.said?.train === t ? this.said.text : undefined,
      };
    return this.draftFooter();
  }

  /** What the gold button does now (`draftAction`). */
  private action() {
    const c = this.check();
    const plan = this.plan();
    const goal = this.loop.goal;
    return draftAction({
      empty: !this.locoUids.length && !this.wagonUids.length,
      toBuild: [...this.locoUids, ...this.wagonUids].filter(isNewPick).length,
      blockers: plan.blockers.map((b) => b.kind),
      ready: plan.ready,
      refusal: c.reason,
      isGoal: !!goal && sameConsist(goal, this.draft()) && goal.replaces === this.draft().replaces,
    });
  }

  private plan() {
    return this.loop.plan(this.draft());
  }

  /** The one gold button, the reason it waits beside it, and the way out where there is one. */
  private draftFooter(): FootSpec {
    const c = this.check();
    const plan = this.plan();
    const a = this.action();
    const empty = !this.locoUids.length && !this.wagonUids.length;
    const gold = {
      send: STR.depot.dispatch,
      build: STR.depotGoal.buildAndSend,
      goal: STR.depotGoal.makeGoal,
      atGoal: STR.depotGoal.toMap,
    }[a.kind];
    const actions: FootAction[] = [];
    const old = this.replaced();
    // the same consist again would be no better
    const same = !!old && sameConsist(goalOf(old), this.draft());
    if (a.kind === 'atGoal')
      actions.push({
        label: STR.depotGoal.dropGoal,
        onClick: () => {
          this.loop.setGoal(null);
          this.seenGoal = '';
          this.render();
        },
      });
    const gateless = !!c.depot && !this.fleet.depotClasses(c.depot).size;
    const way = empty
      ? null
      : wayOut(
          plan.blockers.map((b) => b.kind),
          gateless,
        );
    // rails that stop short of the depot are the first thing to mend: a new station would not help
    const step = empty ? null : this.step();
    this.stepKind = step?.kind ?? null;
    const gap =
      way === 'station' || ['jam', 'noStation', 'noWay'].includes(step?.kind ?? '') ? c.gap : null;
    // a recipe to draw is one press away: the model's own card is sure to be among the three
    const draw = plan.blockers.find((b) => b.kind === 'recipe');
    const drawOpen =
      draw?.kind === 'recipe' &&
      this.crafting.drawOff(itemKind(draw.defId), craftTier(draw.defId)) === null;
    if (way === 'workshop' && drawOpen) {
      const price = this.crafting.unlockPrice(itemKind(draw.defId), craftTier(draw.defId));
      actions.push({
        label: this.crafting.freeDraws
          ? STR.goalCard.drawFree
          : STR.goalCard.drawFor(fmtMoney(price)),
        onClick: () => this.onDraw?.(draw.defId),
      });
    } else if (way === 'station' && !gap) {
      const stop = goalNames(this.loop).stop(this.draft());
      actions.push({
        label: STR.sendStep.place(stop.name),
        onClick: () => this.onPickTool?.({ kind: 'station', defId: stop.defId }),
      });
    } else if (way && way !== 'station') {
      const gauge = consistGauge(this.draft().locos.map(itemDef));
      const wanted = gauge && gauge !== 'mixed' ? gauge : 'regular';
      const depotKind = depotTool(wanted);
      actions.push({
        label:
          way === 'depot'
            ? STR.supply.buildNamed(
                depotKind?.kind === 'station' ? stationDef(depotKind.defId).name : '',
              )
            : way === 'track'
              ? STR.goalCard.trackButton
              : STR.goalCard.toWorkshop,
        onClick: () => {
          if (way === 'workshop') return this.onWorkshop?.();
          if (way === 'track') {
            const at = goalDepot(this.draft(), this.loop.deps);
            if (at) return this.onLayTrack?.(at.id, wanted === 'regular' ? 'branch' : wanted);
          }
          const tool = way === 'track' ? 'track' : depotKind;
          if (tool) this.onPickTool?.(tool);
        },
      });
    }
    if (gap)
      actions.push({ label: STR.sendStep.showGap, onClick: () => this.onShowTile?.(gap.at) });
    const gapNote = gap ? STR.sendStep.railGap(gap.station.name) : null;
    if (step?.kind === 'jam' && (a.kind === 'send' || a.kind === 'build')) {
      // the gold button is the way out; going all the same is the small one beside it
      // a crowded depot holds the plan back itself: there is nothing to send past it then
      if (!a.disabled)
        actions.push({ label: STR.sendStep.sendAnyway, onClick: () => void this.press() });
      const { other, depot, cls } = step;
      if (other)
        actions.push({
          label: STR.sendStep.sendFrom(other.name),
          primary: true,
          onClick: () => {
            this.depotId = other.id;
            this.draftChanged();
            void this.press();
          },
        });
      else actions.push(this.loopAction(this.draft(), depot.id, cls, () => this.draftChanged()));
      return { actions, note: gapNote ?? this.footNote(c, plan, a.kind) ?? undefined };
    }
    if (step?.kind === 'short' && (a.kind === 'send' || a.kind === 'build')) {
      // longer track is the way out; onto the taken line it goes only when asked to
      if (step.short?.jams && !a.disabled)
        actions.push({ label: STR.sendStep.sendAnyway, onClick: () => void this.press() });
      actions.push({
        label: STR.goalCard.trackButton,
        primary: true,
        onClick: () => this.onLayTrack?.(step.depot.id, step.cls),
      });
      return { actions, note: STR.sendStep.shortTrack(step.short?.missing ?? 1) };
    }
    const refused = step && step.kind !== 'ready' ? step : null;
    if (!way && (refused?.kind === 'noTrack' || refused?.kind === 'noWay'))
      actions.push({
        label: STR.goalCard.trackButton,
        onClick: () => this.onLayTrack?.(refused.depot.id, refused.cls),
      });
    const report = refused?.report
      ? gateWords(refused.report, gateSpots(refused.depot, refused.depot.gateTiles()))
      : c.reason;
    actions.push({
      label: old && (a.kind === 'send' || a.kind === 'build') ? STR.goalCard.buildAndSwap : gold,
      icon: 'play',
      primary: true,
      disabled: a.disabled || same,
      title: (a.disabled || refused) && report ? report : undefined,
      onClick: () => void this.press(),
    });
    // one sentence: the game's report, gate by gate, stays in the gold button's tooltip
    const stop = plan.blockers.find((b) => b.kind === 'stop');
    const kind =
      !refused || refused.kind === 'jam'
        ? undefined
        : (refused.kind as 'noTrack' | 'noStation' | 'busy' | 'noWay' | 'short');
    const said = plan.blockers.some((b) => blockerText(b) !== null)
      ? null
      : stop?.kind === 'stop'
        ? STR.sendStep[stop.own ? 'ownLine' : 'noStation']
        : kind === 'short'
          ? STR.sendStep.shortTrack(refused?.short?.missing ?? 1)
          : kind
            ? STR.sendStep[kind]
            : null;
    const change = same ? STR.depot.improveChange : null;
    return {
      actions,
      note: change ?? gapNote ?? said ?? this.footNote(c, plan, a.kind) ?? undefined,
    };
  }

  /** The cut-off station nearest to the depot the train would leave from. */
  private gap(): RailGap | null {
    const depot = this.chosen() ?? goalDepot(this.draft(), this.loop.deps);
    const far = (g: RailGap) =>
      depot ? Math.abs(g.at.x - depot.x) + Math.abs(g.at.y - depot.y) : 0;
    // a draft of one gauge can only be helped by mending rails of that gauge
    const gauge = consistGauge(this.draft().locos.map(itemDef));
    const gaps = railGaps(this.builder, gauge && gauge !== 'mixed' ? gauge : undefined);
    return gaps.sort((a, b) => far(a) - far(b))[0] ?? null;
  }

  /** Why it cannot go; what the dock already says is not said twice. */
  private footNote(c: Check, plan: ReturnType<DepotScreen['plan']>, kind: string): string | null {
    if (!this.locoUids.length && !this.wagonUids.length) return STR.depotGoal.emptyHint;
    const wagons = this.draft().wagons;
    // none of the player's wagons suits the engine: say which one to draw
    const noWagon =
      wagons.length > 0 &&
      wagons.every((id) => plan.unlearned.includes(id) && !this.inventory.count(id));
    if (noWagon) return STR.depotGoal.noWagon(itemDef(wagons[0]).name);
    if (!wagons.length && this.locoUids.length) return STR.depotGoal.needsWagon;
    const blocked = blockerText(plan.blockers.find((b) => blockerText(b) !== null));
    const why = blocked ?? dockView(c).why;
    if (kind === 'atGoal') return why ?? STR.depotGoal.isGoal;
    if (why) return why;
    return kind === 'goal' ? STR.depotGoal.short : null;
  }

  // ---------------------------------------------------------------- the actions

  /**
   * Stand ready for a maintenance train out of this depot: a new train on the consist tab, with the
   * maintenance wagon in view. Picks of the other gauge go, as they would rule the depot out. Call
   * before the screen opens.
   */
  showMaintenance(depot: Station) {
    const gauge = depot.def.gauge ?? 'regular';
    const own = (kind: typeof locoDef | typeof wagonDef) => (u: number) => {
      const it = this.copy(u);
      return !!it && gaugeOf(kind(it.defId)) === gauge;
    };
    this.locoUids = this.locoUids.filter(own(locoDef));
    this.suggested = false;
    this.wagonUids = this.wagonUids.filter(own(wagonDef));
    this.editing = null;
    this.tab = 'consist';
    this.depotId = depot.id;
    this.checkCache = null;
    this.seekMaintenance = true;
  }

  /**
   * Make a running train better: its consist is the draft, which takes its place when it is sent.
   */
  private improve(t: Train) {
    const like = goalOf(t);
    this.loadConsist({
      locos: like.locos,
      wagons: like.wagons,
      depotId: this.homes.get(t) ?? null,
      replaces: t.id,
    });
    this.schedule = [];
    this.routeMode = 'auto';
    this.nameField.input.value = '';
    this.render();
  }

  /** The train the draft takes the place of, while it still runs. */
  private replaced(): Train | null {
    const id = this.replacing;
    return id === null ? null : (this.fleet.byId(id) ?? null);
  }

  /** New train: the train picked is let go, and the draft stands as it was left. */
  private showDraft() {
    this.editing = null;
    if (!this.locoUids.length && !this.wagonUids.length) this.takeDraft();
    this.render();
  }

  /** A train gone out: the draft is cleared, to be made again. */
  private clearDraft() {
    this.replacing = null;
    this.locoUids = [];
    this.wagonUids = [];
    this.schedule = [];
    this.news.clear();
    this.suggested = false;
    this.routeMode = 'auto';
    this.tab = 'consist';
    this.nameField.input.value = '';
    this.notice = null;
    this.checkCache = null;
  }

  /** The draft changed: what was said of it no longer holds, and the gate is asked again. */
  private draftChanged(notice: string | null = null) {
    this.suggested = false;
    this.notice = notice;
    this.checkCache = null;
    this.render();
  }

  /** What the last action came to, unless the gate line says the same. */
  private dockNotice(): string | null {
    const c = this.check();
    return this.notice && this.notice !== c.dock.text && this.notice !== c.reason
      ? this.notice
      : null;
  }

  private pick(t: Train) {
    this.said = null;
    this.jammed = null;
    this.editing = t;
    this.render();
  }

  /**
   * One press for a train like this one: what is missing is built and it is sent out; when that
   * cannot be done yet it becomes the goal.
   */
  private async sameAgain(t: Train) {
    if (this.building) return;
    const like = goalOf(t);
    const goal = { locos: like.locos, wagons: like.wagons, depotId: this.homes.get(t) ?? null };
    const plan = this.loop.plan(goal);
    if (!plan.ready) {
      // what the consist itself has wrong no goal would mend
      const wrong = plan.blockers.find((b) => b.kind === 'mixed' || b.kind === 'heavy');
      if (wrong) this.sayOf(t, blockerText(wrong)!);
      else this.makeGoal(goal, this.notYet(goal));
      return;
    }
    const stops = t.mode === 'schedule' ? t.program.map((s) => ({ ...s })) : [];
    // one press spends and sends: not onto a line it would be blocked on. The footer offers the
    // way out there, and going all the same is the small button
    const { gate } = this.fleet.previewModels(goal.locos, goal.wagons, stops, goal.depotId, t.mode);
    if (gate && this.fleet.jamsFrom(gate) && this.jammed !== t) {
      this.jammed = t;
      this.sayOf(t, STR.sendStep.jam);
      return;
    }
    this.jammed = null;
    const res = this.loop.buildAndSend(goal, { stops, mode: t.mode, keepDepot: true });
    // the draft stays as the player left it, whatever this comes to
    if (res.kind === 'sent') this.wentOut(res.train, res.built);
    else if (res.kind === 'refused') this.sayOf(t, this.refusedText(res, goal.depotId));
  }

  /** The footer of a train whose like would jam its line. */
  private jamFooter(t: Train): FootSpec {
    const like = goalOf(t);
    const depot = this.builder.stationById(this.homes.get(t) ?? -1) ?? this.chosen();
    const actions: FootAction[] = [
      { label: STR.sendStep.sendAnyway, onClick: () => void this.sameAgain(t) },
    ];
    if (depot)
      actions.push(
        this.loopAction(
          { locos: like.locos, wagons: like.wagons, depotId: depot.id },
          depot.id,
          trackClassOf(like),
          () => {
            this.jammed = null;
            this.said = null;
            this.render();
          },
        ),
      );
    return { actions, note: STR.sendStep.jam };
  }

  private sayOf(train: Train, text: string) {
    this.said = { train, text };
    this.render();
  }

  /** What a send that did not happen says, and what became of the material. */
  private refusedText(res: { reason: string; built: string[] }, depotId: number | null): string {
    // a refusal names a gate by its side of the depot, never by its tile
    const depot = this.builder.depots().find((d) => d.id === depotId) ?? this.chosen();
    const reason = depot ? gateWords(res.reason, gateSpots(depot, depot.gateTiles())) : res.reason;
    return res.built.length
      ? STR.depotGoal.builtStands(reason)
      : STR.depotGoal.nothingSpent(reason);
  }

  private makeGoal(goal: TrainGoal, why?: string) {
    this.loop.setGoal(goal);
    this.render();
    this.onGoalSet?.(why);
  }

  /** Why a train like that does not go yet: what is short, else the first thing in the way. */
  private notYet(goal: TrainGoal): string | undefined {
    const plan = this.loop.plan(goal);
    const short = plan.rows
      .filter((r) => r.short > 0)
      .map((r) => STR.goalCard.short(Math.ceil(r.short), cargoWord(r.id)));
    const what = short.length
      ? short.join(', ')
      : blockerWords(goal, plan, goalNames(this.loop))?.text;
    return what ? STR.sendStep.notYet(stripRich(what)) : undefined;
  }

  /** The way out of a jam: the loop the game lays, else a line of its own, else another train. */
  private loopAction(goal: TrainGoal, depotId: number, cls: string, laid: () => void): FootAction {
    const offer = loopOffer(this.loop, goal);
    const own = offer ? null : ownLineButton(goal, depotId, cls, goalNames(this.loop));
    if (own)
      return {
        label: stripRich(own.label),
        primary: true,
        onClick: () => {
          // from here on its card leads: the station, then the way out
          this.loop.setGoal(goal);
          this.onOwnLine?.(own.act);
        },
      };
    // neither fits: a train that can run is the way on, and its card leads there
    if (!offer)
      return {
        label: STR.sendStep.otherTrain,
        primary: true,
        onClick: () => {
          const next = nextGoals(this.loop.deps).find((g) => !this.loop.jams(g));
          if (next) this.makeGoal(next);
          else this.onPassingLoop?.(depotId, cls);
        },
      };
    return {
      label: STR.sendStep.layLoopFor(stripRich(costRich(offer.cost))),
      primary: true,
      disabled: !offer.affordable,
      onClick: () => {
        offer.lay();
        laid();
      },
    };
  }

  /** what the footer last found in the way (`sendStep`) */
  private stepKind: SendStep['kind'] | null = null;

  /** The gate and the line as the new train would find them; null for a draft with no engine. */
  private step(): SendStep | null {
    if (this.replaced()) return null;
    return sendStep(this.draft(), this.loop.deps, {
      depot: this.chosen(),
      stops: this.stops(),
      mode: this.sentOn,
    });
  }

  /** Ask whether to recall a train, as the Recall button does (a notice's button comes here). */
  askRecall(t: Train) {
    return this.recall(t);
  }

  private async recall(t: Train) {
    const ok = await this.prompt.confirm(STR.depot.recallTitle, STR.depot.confirmRecall(t.name), {
      yes: STR.depot.recall,
      no: STR.prompt.keep,
      danger: true,
      detail: STR.depot.recallDetail(Math.round(t.totalCargo())),
    });
    // the train may have gone while the question stood
    if (!ok || !this.fleet.trains.includes(t)) return;
    const salvage = this.fleet.recall(t);
    this.notice = salvage > 0 ? STR.depot.salvaged(fmtMoney(salvage)) : null;
    if (this.editing === t) this.editing = null;
    this.render();
  }

  private async press() {
    if (this.building) return;
    const a = this.action();
    if (a.disabled) return;
    if (a.kind === 'atGoal') return this.onBack?.();
    if (a.kind === 'goal') {
      const wish = this.draft(this.nameField.input.value.trim());
      this.seenGoal = JSON.stringify([wish.locos, wish.wagons, wish.replaces]);
      return this.makeGoal(wish);
    }
    const c = this.check();
    const wagons = this.wagonDefs;
    // goods are made on the route and nothing of the train carries them: it would run empty
    if (
      this.sentOn === 'schedule' &&
      runsEmpty(
        wagons.map((w) => loadable(w)),
        c.routeMade,
      )
    ) {
      const made = namesRich(c.routeMade);
      const said = wagons.length ? STR.depot.emptyText : STR.depot.emptyNoWagons;
      const go = await this.prompt.confirm(STR.depot.emptyTitle, said(made, c.firstName), {
        yes: STR.depot.emptyYes,
        no: STR.depot.emptyNo,
      });
      if (!go || this.action().disabled) return;
    }
    const stops = this.stops();
    const name = this.nameField.input.value.trim() || undefined;
    const goal = this.draft();
    const swaps = !!this.replaced();
    if (swaps || [...this.locoUids, ...this.wagonUids].some(isNewPick)) {
      // a replacement keeps the old train's stops and mode
      const how = swaps ? { name } : { stops, mode: this.sentOn, name, keepDepot: true };
      const res = this.loop.buildAndSend(goal, how);
      if (res.kind === 'sent') {
        this.clearDraft();
        return this.wentOut(res.train, res.built);
      }
      if (res.kind === 'refused') this.notice = this.refusedText(res, goal.depotId);
      this.checkCache = null;
      this.render();
      return;
    }
    const res = this.fleet.create(
      this.locoUids,
      this.wagonUids,
      stops,
      name,
      this.sentOn,
      this.depotId,
    );
    // the check can stand a moment behind the track: create has the last word
    if (typeof res === 'string') {
      this.notice = res;
      this.checkCache = null;
      this.dockLive.run();
      this.onRedraw?.();
      return;
    }
    if (this.loop.goal && sameConsist(this.loop.goal, goal)) this.loop.setGoal(null);
    this.loop.sentOut(res, [], stops.length < 2);
    this.clearDraft();
    this.wentOut(res, []);
  }

  /** A train rolled out: what was built is shown, and the train is followed. */
  private wentOut(t: Train, built: string[]) {
    this.checkCache = null;
    // it stands on the gate now: what was asked of that gate before it went no longer holds
    if (t.depotId !== null) this.gates.delete(t.depotId);
    this.onDispatched?.(t, this.fleet.trains.length);
    // the train it went out as is picked: Same again is a press away from here
    this.reveal = t;
    this.pick(t);
    const leave = () => {
      this.building = false;
      if (this.crafting.keepDepotOpen || !this.onLeave) return;
      // the Depot closes: it opens next on a new train, not on the one that has left
      this.editing = null;
      this.onLeave(t);
    };
    if (!built.length) return leave();
    const still = reducedMotion();
    const ms = momentMs(this.crafting.moments, still);
    this.crafting.moments++;
    this.building = true;
    this.playMoment(this.root, { atlas: this.atlas, models: built, ms, still }, leave);
  }

  /** Track around the depots changed: re-check what can roll out. */
  onTrackChanged() {
    if (!this.root.isConnected) return;
    this.checkCache = null;
    this.gates.clear();
    this.render();
  }

  /**
   * The player chose a depot: everything below follows it, and the bar shows its store. This
   * depot or All stays as it was, and the camera with it: Show is what moves that.
   */
  private chooseDepot(id: number) {
    this.onChooseDepot?.(id);
    if (id === this.depotId) return;
    this.depotId = id;
    this.showBarred = false;
    // a train of another depot leaves the detail; the draft stays
    if (this.editing && this.homes.get(this.editing) !== id) this.editing = null;
    if (this.suggested) {
      this.locoUids = [];
      this.wagonUids = [];
      this.news.clear();
      this.suggest();
      this.notice = null;
      this.checkCache = null;
      this.render();
    } else this.draftChanged();
  }

  /** Look at the depot behind the screen and mark the gate a train would take there. */
  private showDepot() {
    const c = this.check();
    if (!c.depot) return;
    // a consist of another gauge has no gate here: the mark is the one a train of this depot takes
    const gate = c.elsewhere ? this.fleet.previewSpawn([], this.stops(), c.depot.id).gate : c.gate;
    this.onFocusDepot?.(c.depot, gate);
  }

  /** The stop editor changed the new train's stops. */
  private stopsEdited() {
    this.notice = null;
    this.checkCache = null;
    this.drawHead();
    this.live.run();
    this.onRedraw?.();
  }

  // ---------------------------------------------------------------- the list of trains

  private render() {
    this.syncList();
    this.renderDetail();
    this.onRedraw?.();
    if (this.reveal && this.root.isConnected) {
      this.rows.get(this.reveal)?.root.scrollIntoView?.({ block: 'nearest' });
      this.reveal = null;
    }
  }

  /** The bar and the list follow the depots and the fleet. */
  private syncList() {
    const depots = this.builder.depots();
    if (this.depotId === null || !depots.some((d) => d.id === this.depotId)) {
      this.depotId = depots[0]?.id ?? null;
      this.checkCache = null;
    }
    this.homes.clear();
    for (const t of this.fleet.trains) this.homes.set(t, this.fleet.homeDepot(t)?.id ?? null);
    this.askGates(depots);
    this.bar.sync(depots.map((d) => ({ id: d.id, name: d.name, gauge: d.def.gauge ?? 'regular' })));
    this.syncTrains(depots);
  }

  /** Each depot's gates: a new depot at once, the others one at a time as their answer runs out. */
  private askGates(depots: readonly Station[]) {
    const ask = (d: Station, now: number) => {
      // the gates alone: a depot with no station yet has gates that are fine
      const answer = gateAnswerOf(this.fleet.gateCheck(d), gateSpots(d, d.gateTiles()));
      this.gates.set(d.id, {
        at: now,
        lifetime: checkLifetime({ gate: answer.reason === null, routeFailed: false }),
        ...answer,
      });
    };
    const now = performance.now();
    for (const d of depots) if (!this.gates.has(d.id)) ask(d, now);
    const next = staleGate(
      depots.map((d) => d.id),
      this.gates,
      now,
    );
    const stale = depots.find((d) => d.id === next);
    if (stale) ask(stale, now);
  }

  /** The rows follow the fleet: new trains get a row, gone ones lose theirs, the rest only update. */
  private syncTrains(depots: readonly Station[]) {
    const trains = this.fleet.trains;
    for (const [t, r] of this.rows)
      if (!trains.includes(t)) {
        r.root.remove();
        this.rows.delete(t);
      }
    const all = trains.map((train) => ({ train, home: this.homes.get(train) ?? null }));
    const shown = trainsShown(all, this.scope, this.depotId);
    const here = trainsShown(all, 'here', this.depotId).length;
    const wanted: HTMLElement[] = [];
    const row = (t: Train) => {
      let r = this.rows.get(t);
      if (!r) {
        r = this.makeRow(t);
        this.rows.set(t, r);
      }
      r.update();
      wanted.push(r.root);
    };
    // a train whose gauge has no depot left is listed nowhere else
    const several = depots.length > 1 || here < trains.length;
    if (this.scope === 'all' && several)
      for (const g of trainsByDepot(shown, depots)) {
        wanted.push(this.groupHead(g.depotId, g.title, g.trains.length));
        g.trains.forEach((x) => row(x.train));
      }
    else shown.forEach((x) => row(x.train));
    wanted.forEach((e, i) => {
      if (this.rowsBox.children[i] !== e)
        this.rowsBox.insertBefore(e, this.rowsBox.children[i] ?? null);
    });
    while (this.rowsBox.children.length > wanted.length) this.rowsBox.lastElementChild?.remove();
    const n = String(shown.length);
    if (this.count.textContent !== n) this.count.textContent = n;
    const empty = shown.length ? '' : trains.length ? STR.depot.noTrainsHere : STR.depot.noTrains;
    if (empty !== this.emptyShown) {
      this.emptyShown = empty;
      this.emptyBox.replaceChildren(...(empty ? [emptyState({ icon: 'train', text: empty })] : []));
    }
    this.drawScope(several, here, trains.length);
    this.split.root.classList.toggle('dp-solo', !trains.length);
    this.newBtn.classList.toggle('open', !this.editing);
  }

  /** This depot or All; when they are the same list there is nothing to choose. */
  private drawScope(several: boolean, here: number, all: number) {
    const key = JSON.stringify([several, here, all, this.scope]);
    if (key === this.scopeShown) return;
    this.scopeShown = key;
    this.scopeBox.replaceChildren(
      ...(several
        ? [
            segmented({
              options: [
                { id: 'here', label: STR.depot.scopeHere(here) },
                { id: 'all', label: STR.depot.scopeAll(all) },
              ],
              value: this.scope,
              cls: 'small wide',
              onChange: (id) => {
                this.scope = id === 'all' ? 'all' : 'here';
                this.render();
              },
            }),
          ]
        : []),
    );
  }

  private groupHead(id: number | null, title: string, n: number): HTMLElement {
    let h = this.heads.get(id);
    if (!h) {
      const count = el('em');
      h = { root: el('div', { class: 'ol-grp' }, el('span', { text: title }), count), count };
      this.heads.set(id, h);
    }
    h.root.firstElementChild?.replaceChildren(title);
    h.count.textContent = String(n);
    return h.root;
  }

  /** A train as a compact row: a list of fifty stays one to read, the outliner's colour and state. */
  private makeRow(t: Train): TrainRow {
    const stripe = el('i', { class: 'dp-stripe' });
    const name = el('span', { class: 'dp-tn' });
    const chip = el('span');
    const consist = el('span');
    const root = listRow({
      title: el('span', { class: 'dp-tl' }, name, chip),
      sprite: vehicleArt(this.atlas, t.locos[0]?.def.id ?? ''),
      sub: [consist],
      onClick: () => this.pick(t),
      cls: 'dp-li dp-pick dp-train',
    });
    root.prepend(stripe);
    const set = (e: HTMLElement, s: string) => {
      if (e.textContent !== s) e.textContent = s;
    };
    let chipShown = '';
    const update = () => {
      const stop = nextStopId(t);
      const next = stop === null ? undefined : this.builder.stationById(stop);
      const x = trainRowText({
        locoNames: t.locos.map((l) => l.def.name),
        wagonCount: t.wagons.length,
        mode: t.mode,
        routeNames: t.route.map((id) => this.builder.stationById(id)?.name ?? '?'),
        state: t.state,
        blocked: t.blocked,
        next: next?.name ?? null,
        cargoUnits: t.totalCargo(),
        weight: t.weight,
        power: t.power,
        message: noteText(t.lastMessage),
      });
      set(name, t.name);
      set(consist, x.consist);
      // what the row has no room for stands in its title
      const more = [x.consist, x.status, x.load, x.aboard].join('\n');
      if (root.title !== more) root.title = more;
      const c = trainChip(t, this.stuckFor?.(t.id) ?? null);
      const key = `${c.sev} ${c.icon} ${c.text}`;
      if (key !== chipShown) {
        chipShown = key;
        chip.className = `ol-chip sev-${c.sev}`;
        chip.replaceChildren(buildIcon(c.icon, 12), c.text);
      }
      const colour = TRAIN_COLOURS[shownTrainColour(t.colour)];
      if (stripe.dataset.colour !== colour) {
        stripe.dataset.colour = colour;
        stripe.style.background = colour;
      }
      root.classList.toggle('on', this.editing === t);
    };
    return { root, update };
  }

  // ---------------------------------------------------------------- the detail

  /** What the detail was drawn from: when it changes, it is drawn again. */
  private detailSignature(): string {
    const t = this.editing;
    if (t)
      return JSON.stringify([
        t.id,
        t.mode,
        t.locos.map((l) => [l.def.id, l.level, l.mode]),
        t.wagons.map((w) => [w.def.id, w.level, t.cartMatched(w)]),
        t.program.map((s) => [
          s.stationId,
          s.load,
          s.unload,
          s.depart,
          s.waitFull,
          s.refuel,
          s.pass,
          s.minDwell ?? 0,
          s.maxDwell ?? 0,
        ]),
      ]);
    return JSON.stringify([
      this.inventory.free('loco').map((i) => [i.uid, i.level, !!i.inCab]),
      this.inventory.free('wagon').map((i) => [i.uid, i.level]),
      this.builder.depots().map((d) => d.id),
      this.depotId,
      [...this.news],
      this.crafting.recipes.size,
      this.crafting.saved.length,
      this.loop.goal,
      this.loop.deps.economy.tier,
      this.news.size ? this.plan().rows : null,
    ]);
  }

  private renderDetail() {
    this.pruneDraft();
    const key = this.editing ? `t${this.editing.id}` : `new:${this.tab}`;
    const d = this.split.detail;
    this.live.clear();
    this.steppers.clear();
    this.detailSig = this.detailSignature();
    if (this.editing) this.drawPicked(this.editing);
    else this.drawNew();
    this.dock.hidden = !!this.editing;
    if (!this.editing) this.dockLive.run();
    // another train or another tab starts at the top; a pick in the same list keeps its place
    if (key !== this.shown) d.body.scrollTop = 0;
    this.shown = key;
    if (this.seekMaintenance) this.maintenanceRow?.scrollIntoView({ block: 'center' });
    this.seekMaintenance = false;
  }

  /** The vehicles the draft may take: the free ones, and those of the train it replaces. */
  private available(kind: StockKind): Item[] {
    const id = this.replaced()?.id ?? null;
    return this.inventory.items.filter(
      (i) => i.kind === kind && (i.assigned === null || i.assigned === id),
    );
  }

  /** The picks that left the free stock go from the draft: the counts and the rows show it. */
  private pruneDraft() {
    const prune = (k: StockKind, picks: number[]) => {
      const free = this.available(k);
      const open = [...free.map((i) => i.uid), ...this.news.keys()];
      return pruneToFree(
        fillFromFree(picks, (u) => this.news.get(u), free),
        open,
      );
    };
    this.locoUids = prune('loco', this.locoUids);
    this.wagonUids = prune('wagon', this.wagonUids);
    for (const u of this.news.keys())
      if (!this.locoUids.includes(u) && !this.wagonUids.includes(u)) this.news.delete(u);
    this.keepRouteChoice();
  }
  /** Does the draft haul a maintenance wagon? Only then is Maintenance on offer. */
  private get hasMaintenanceWagon() {
    return this.wagonDefs.some((w) => w.maintenance === true);
  }
  /** The wagons picked, as models. */
  private get wagonDefs(): WagonDef[] {
    return this.wagonUids.flatMap((u) => {
      const it = this.copy(u);
      return it ? [wagonDef(it.defId)] : [];
    });
  }
  /** The route as it will run (`routeRuns`). */
  private get runs(): RouteChoice {
    return routeRuns(
      this.routeMode,
      this.schedule.length,
      isWorksTrain(this.wagonDefs),
    ) as RouteChoice;
  }
  /** Maintenance went with the wagon: the route falls back to the automatic one. */
  private keepRouteChoice() {
    if (this.routeMode === 'maintenance' && !this.hasMaintenanceWagon) this.routeMode = 'auto';
  }
  /** The mode the new train goes out on. */
  private get sentOn(): RouteMode {
    const runs = this.runs;
    return runs === 'auto' || runs === 'custom' ? 'schedule' : runs;
  }

  /** The head of a new train: the consist as a train, then the tabs. */
  private drawHead() {
    const d = this.split.detail;
    const picked = this.locoUids.length + this.wagonUids.length;
    const runs = this.runs;
    const tabs = tabStrip(
      [
        { id: 'consist', label: STR.depot.consist, count: picked },
        {
          id: 'route',
          label: `${STR.depot.routeTab}: ${STR.depot.routeMode[runs]}`,
          count: runs === 'custom' ? this.schedule.length : null,
        },
      ],
      this.tab,
      (id) => {
        this.tab = id as NewTab;
        this.render();
      },
    );
    const sum = this.summaryWell();
    d.head.replaceChildren(...(sum ? [sum, tabs] : [tabs]));
  }

  /** A train of the stock's copies, in the order it runs; a copy that has gone is left out. */
  private cars(locos: readonly number[], wagons: readonly number[]): Car[] {
    return stripCars(locos, wagons, (u) => this.copy(u));
  }

  /**
   * The strip of the new train, its engines' haul against the wagons' weight, and what it takes to
   * build what is not owned yet. None while the draft is empty.
   */
  private summaryWell(): HTMLElement | null {
    if (!this.locoUids.length && !this.wagonUids.length) return null;
    const depot = this.chosen();
    const cars = this.cars(this.locoUids, this.wagonUids).map((c) => ({
      ...c,
      bad: !!depot && this.fleet.modelDeployReason(itemDef(c.defId), depot) !== null,
    }));
    const strip = consistStrip(
      this.atlas,
      cars,
      (c) => (isNewPick(c.uid) ? ghostTip(c.defId) : copyTip(this.fleet, c.uid)),
      {
        remove: (c) => this.takeOff(c),
        move: (c, to) => this.moveCar(c, to),
        clear: () => this.clearConsist(),
      },
    );
    let haul: HTMLElement | null = null;
    if (this.locoUids.length) {
      const s = this.newPhysics();
      haul = meter(
        STR.depot.haul(Math.round(s.weight), Math.round(s.haul)),
        STR.train.weightPower(Math.round(s.weight), Math.round(s.haul)),
        haulShare(s.weight, s.haul),
        haulTone(s.weight, s.haul),
      );
      haul.title = STR.depot.physics(
        Math.round(s.effort),
        Math.round(s.mass),
        s.acceleration,
        s.vMax,
      );
    }
    // the tag and Save stand in the strip's own line: the lists below keep their room
    if (this.suggested) strip.append(el('em', { class: 'dp-tag', text: STR.depotGoal.suggested }));
    strip.append(
      actionButton(STR.depotGoal.save, () => this.saveDraft(), {
        cls: 'small',
        title: STR.depotGoal.saveHint,
      }),
    );
    const plan = [...this.locoUids, ...this.wagonUids].some(isNewPick) ? this.plan() : null;
    return well(
      { cls: 'dp-sum' },
      strip,
      plan ? materialsLine(this.atlas, this.loop, plan) : null,
      haul,
      this.mendLine(),
    );
  }

  private saveDraft() {
    const crafting = this.crafting;
    const name =
      this.nameField.input.value.trim() || freeName(crafting.saved, STR.depotGoal.savedName);
    const kept = keptSaved(crafting.saved, this.draft(name), MAX_SAVED);
    if (kept) crafting.saved = kept;
    this.notice = kept ? STR.depotGoal.savedMark(name) : STR.depotGoal.savedFull(MAX_SAVED);
    this.render();
  }

  /** How fast the new train mends track, and what its machines do besides; none without one. */
  private mendLine(): HTMLElement | null {
    if (!this.hasMaintenanceWagon) return null;
    const locos = this.locoUids.map((u) => locoDef(this.copy(u)!.defId));
    const skills = new Set([...locos, ...this.wagonDefs].flatMap((d) => d.mendSkill ?? []));
    return el('p', {
      class: 'dp-phys',
      text: [
        STR.vehicle.mends(mendRate(this.wagonDefs)),
        ...[...skills].map((k) => STR.vehicle.skill[k]),
      ].join(' · '),
    });
  }

  /** A click on the strip: the vehicle goes back to the stock. */
  private takeOff(c: Car) {
    if (c.loco) this.locoUids = this.locoUids.filter((u) => u !== c.uid);
    else this.wagonUids = this.wagonUids.filter((u) => u !== c.uid);
    this.draftChanged();
  }

  /** The strip's Clear: the draft starts again, its route and name kept. */
  private clearConsist() {
    this.replacing = null;
    this.locoUids = [];
    this.wagonUids = [];
    this.news.clear();
    this.draftChanged();
  }

  /** A drag or an arrow key on the strip: the train runs in this order. */
  private moveCar(c: Car, to: number) {
    if (c.loco) this.locoUids = movedPick(this.locoUids, c.uid, to);
    else this.wagonUids = movedPick(this.wagonUids, c.uid, to);
    this.draftChanged();
    // the arrow keys go on working on the vehicle they moved
    this.split.detail.head.querySelector<HTMLElement>(`[data-uid="${c.uid}"]`)?.focus();
  }

  /** The physics of the consist as picked, and the weight of its wagons before any cargo. */
  private newPhysics() {
    const slots = this.locoUids.flatMap((u) => {
      const it = this.copy(u);
      return it ? [{ def: locoDef(it.defId), level: it.level }] : [];
    });
    const wagons = this.wagonUids.flatMap((u) => {
      const it = this.copy(u);
      return it ? [{ def: wagonDef(it.defId), level: it.level, cargo: null, amount: 0 }] : [];
    });
    const ph = consistPhysics(
      slots.map((l, i) => ({
        ...l,
        mode: defaultLocoMode(i, l.def, slots[0].def),
        engaged: true,
      })),
      wagons,
    );
    return { ...ph, weight: wagons.reduce((a, w) => a + w.def.weight, 0) };
  }

  // ---- a train in service: its consist as it is, and its route to read

  private drawPicked(t: Train) {
    const d = this.split.detail;
    const stateEl = el('span', { class: 'dp-st' });
    const haul = meter(STR.train.haul, '', 0);
    const phys = el('p', { class: 'dp-phys' });
    this.live.text(stateEl, () => stateText(t.state, t.blocked));
    this.live.tone(stateEl, TONES, () => stateTone(t.state, t.blocked));
    bindMeter(this.live, haul, () => ({
      value: STR.train.weightPower(Math.round(t.weight), Math.round(t.power)),
      share: haulShare(t.weight, t.power),
      tone: haulTone(t.weight, t.power),
    }));
    this.live.text(phys, () => {
      const p = t.physics;
      return STR.depot.physics(Math.round(p.effort), Math.round(p.mass), p.acceleration, p.vMax);
    });
    const labels = trainLabels(t.trainClass);
    d.head.replaceChildren(
      well(
        { cls: 'dp-sum' },
        sectionHeader(t.name, el('span', { class: 'dp-pickt' }, labels, stateEl)),
        consistStrip(
          this.atlas,
          this.cars(
            t.locos.map((l) => l.uid),
            t.wagons.map((w) => w.uid),
          ),
          (c) => copyTip(this.fleet, c.uid),
        ),
        haul,
        phys,
      ),
    );
    const rows: HTMLElement[] = [];
    for (const l of t.locos) {
      const sub = el('span');
      this.live.text(sub, () => {
        const m = levelMul(l.level);
        return `${STR.depot.speed} ${(l.def.speed * m).toFixed(1)} · ${STR.depot.power} ${Math.round(l.def.power * m)} t · ${STR.modes[l.mode]}`;
      });
      rows.push(
        vehicleRow(this.atlas, {
          def: l.def,
          level: l.level,
          sub: [sub],
          inline: true,
          fitted: l.inCab,
          card: copyTip(this.fleet, l.uid),
          right: [this.rosterButton(l.uid)],
        }),
      );
    }
    for (const w of t.wagons) {
      const sub = el('span');
      this.live.add(() => {
        if (w.def.service || w.def.capacity <= 0)
          return setRich(sub, wagonStats(w.def, levelMul(w.level)));
        const cap = Math.round(w.def.capacity * levelMul(w.level));
        setRich(
          sub,
          w.cargo
            ? chipToken({ id: w.cargo, amount: `${Math.round(w.amount)}/${cap}`, short: false })
            : `${STR.depot.empty} ${cap}`,
        );
      });
      rows.push(
        vehicleRow(this.atlas, {
          def: w.def,
          level: w.level,
          sub: [sub],
          inline: true,
          card: copyTip(this.fleet, w.uid),
          right: [this.rosterButton(w.uid)],
          warn:
            w.def.service && !t.cartMatched(w)
              ? STR.depot.deadWeight(STR.roster.type[serviceLocoType(w.def.service)])
              : null,
        }),
      );
    }
    const stops = t.program;
    d.body.replaceChildren(
      well(
        { title: STR.depot.consist, right: `${t.locos.length} + ${t.wagons.length}` },
        note(STR.depot.inService(t.name)),
        ...rows,
      ),
      well(
        { title: STR.depot.route, right: STR.depot.stopCount(stops.length) },
        labelValue(STR.train.routing, STR.train.mode[t.mode] ?? t.mode),
        note(STR.train.modeHint[t.mode] ?? ''),
        note(STR.depot.scheduleHint),
        t.mode === 'schedule' ? this.stopsRead(t) : note(STR.depot.dynamicPlans),
      ),
    );
  }

  /**
   * A stop list to read: number, station and what the train does there. The stop it heads for is
   * marked, and the mark follows the train without the list being drawn again.
   */
  private stopsRead(t: Train): HTMLElement {
    const current = () =>
      currentStopIndex(t.program === t.schedule, t.routeIndex, t.schedule.length);
    return el(
      'div',
      { class: 'dp-stops' },
      ...t.program.map((s, i) => {
        const st = this.builder.stationById(s.stationId);
        const sum = stopSummary(s).join(' · ') || STR.depot.stopSum.plain;
        const mark = el('em', { class: 'dp-cur', text: `▸ ${STR.depot.next}` });
        const block = el(
          'div',
          { class: 'dp-stop ro' },
          el(
            'div',
            { class: 'dp-sh' },
            el('b', { class: 'dp-si', text: String(i + 1) }),
            el('span', { class: 'dp-sn', text: st?.name ?? '?' }, mark),
            el('small', { class: 'dp-ss', text: sum, title: sum }),
          ),
        );
        this.live.toggle(block, 'on', () => current() === i);
        this.live.add(() => (mark.hidden = current() !== i));
        return block;
      }),
    );
  }

  // ---- a new train: pick its consist from the free stock, set its route

  private drawNew() {
    this.drawHead();
    this.split.detail.body.replaceChildren(
      ...(this.tab === 'route' ? this.routeWells() : this.consistWells()),
    );
  }

  private consistWells(): HTMLElement[] {
    const saved = this.crafting.saved;
    const wells = [this.stockWell('loco'), this.stockWell('wagon')];
    if (!saved.length) return wells;
    const strip = savedStrip(this.atlas, saved, {
      load: (g) => {
        this.loadConsist(g);
        this.render();
      },
      remove: (g) => {
        this.crafting.saved = this.crafting.saved.filter((x) => x !== g);
        this.render();
      },
    });
    return [strip, ...wells];
  }

  /** The stops the new train is given: none, for the automatic route. */
  private stops(): StopPlan[] {
    return this.routeMode === 'custom' ? this.schedule : [];
  }

  /** The depot chosen, while it stands. */
  private chosen(): Station | null {
    return this.builder.depots().find((d) => d.id === this.depotId) ?? null;
  }

  /** A recipe the player has, of a model that may be built now. */
  private buildable(defId: string): boolean {
    const c = this.crafting;
    return c.knows(defId) && !isRetired(defId) && c.ageOpen(craftTier(defId));
  }

  /**
   * The free stock of a kind and what could be built, a row per model: what cannot roll out of this
   * depot stands last. A model's vehicles to build are counted on its first row.
   */
  private stockWell(kind: StockKind): HTMLElement {
    const loco = kind === 'loco';
    const picks = loco ? this.locoUids : this.wagonUids;
    const free = this.available(kind);
    const depot = this.chosen();
    const barred = (g: StockGroup) =>
      depot ? this.fleet.modelDeployReason(itemDef(g.defId), depot) : null;
    const news = new Map<string, number[]>();
    for (const u of picks.filter(isNewPick)) {
      const id = this.news.get(u)!;
      news.set(id, [...(news.get(id) ?? []), u]);
    }
    const all = stockGroups(free, picks);
    const owned = new Set(all.map((g) => g.defId));
    for (const id of new Set([...this.crafting.known(), ...news.keys()]))
      if (!owned.has(id) && itemKind(id) === kind && (this.buildable(id) || news.has(id)))
        all.push({ key: `new:${id}`, defId: id, level: 1, inCab: false, uids: [], picked: 0 });
    const made = loco ? [] : this.check().firstMade;
    const groups = stockOrder(all, (g) => ({
      name: itemDef(g.defId).name,
      barred: barred(g) !== null,
      fits: !loco && carriedOf(loadable(wagonDef(g.defId)), made).length > 0,
    }));
    const mine = new Map<StockGroup, number[]>();
    for (const [id, list] of news) {
      const first = groups.find((g) => g.defId === id)!;
      first.picked += list.length;
      mine.set(first, list);
    }
    const fold = foldStock(
      groups.map((g) => ({ g, reason: barred(g) })),
      this.showBarred,
    );
    // maintenance and service wagons haul nothing for a train: they wait under one line
    const isService = (id: string) =>
      !loco && (!!wagonDef(id).maintenance || !!wagonDef(id).service);
    const serviceOpen = this.showService || this.seekMaintenance;
    const tucked = fold.shown.filter((l) => isService(l.g.defId) && !l.g.picked);
    const shown = serviceOpen ? fold.shown : fold.shown.filter((l) => !tucked.includes(l));
    const rows = shown.map((l) => this.stockRow(kind, l.g, l.reason, mine.get(l.g) ?? []));
    if (!loco) {
      const gauge = depot?.def.gauge ?? 'regular';
      this.maintenanceRow =
        rows[
          shown.findIndex((l) => {
            const def = wagonDef(l.g.defId);
            return def.maintenance === true && gaugeOf(def) === gauge;
          })
        ] ?? null;
    }
    if (tucked.length)
      rows.push(
        this.fold(
          this.showService,
          STR.depot.serviceFold(tucked.length),
          STR.depot.serviceHide,
          null,
          () => (this.showService = !this.showService),
        ),
      );
    if (fold.folded) {
      const shut = groups.filter((g) => barred(g) !== null && !g.picked);
      rows.push(this.foldRow(fold.folded, this.helps(shut) ?? fold.reason));
    }
    return well(
      {
        title: `${loco ? STR.depot.locomotive : STR.depot.wagons} (${picks.length}/${loco ? MAX_LOCOS : MAX_WAGONS})`,
        right: String(free.length),
        cls: 'dp-stockw',
      },
      ...(rows.length
        ? rows
        : [emptyState({ text: loco ? STR.depot.noFreeLoco : STR.depot.noFreeWagons })]),
    );
  }

  /** Which depot would let the folded models of another gauge out; null for any other reason. */
  private helps(shut: readonly StockGroup[]): string | null {
    const here = this.chosen()?.def.gauge ?? 'regular';
    const other = shut.map((g) => gaugeOf(itemDef(g.defId))).find((g) => g !== here);
    if (!other) return null;
    const depot = this.builder.depotsOf(other)[0];
    if (depot) return STR.depotGoal.atDepot(depot.name);
    const tool = depotTool(other);
    const def = tool?.kind === 'station' ? stationDef(tool.defId) : null;
    return def ? STR.depotGoal.needsDepot(def.name) : null;
  }

  /** The line what cannot roll out of this depot folds under. */
  private foldRow(n: number, reason: string | null): HTMLElement {
    return this.fold(
      this.showBarred,
      STR.depot.barredFold(n),
      STR.depot.barredHide,
      reason,
      () => (this.showBarred = !this.showBarred),
    );
  }

  /** A line that rows of a list fold under. */
  private fold(
    open: boolean,
    closed: string,
    hide: string,
    reason: string | null,
    flip: () => void,
  ): HTMLElement {
    const row = el(
      'button',
      { type: 'button', class: `dp-fold ${open ? 'on' : ''}`.trim() },
      lineIcon('chevl'),
      el('span', { text: open ? hide : closed }),
      reason && !open ? el('small', { class: 'k-bad', title: reason, text: reason }) : null,
    );
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx('ui.click');
      flip();
      this.renderDetail();
    });
    return row;
  }

  /** The types of the engines picked: a refuelling cart serves those. */
  private pickedTypes(): Set<string> {
    return new Set(
      this.locoUids.flatMap((u) => {
        const it = this.copy(u);
        return it ? [locoDef(it.defId).type] : [];
      }),
    );
  }

  /** One model at one level: how many are free, how many are in the train. */
  private stockRow(
    kind: StockKind,
    g: StockGroup,
    reason: string | null,
    news: readonly number[],
  ): HTMLElement {
    const def = itemDef(g.defId);
    const mul = levelMul(g.level);
    const stats =
      kind === 'loco' ? locoStats(locoDef(g.defId), mul) : wagonStats(wagonDef(g.defId), mul);
    const short =
      kind === 'loco'
        ? STR.depot.pulls(Math.round(locoDef(g.defId).power * mul))
        : wagonShort(wagonDef(g.defId), mul);
    const cart = kind === 'wagon' ? wagonDef(g.defId).service : undefined;
    const buildable = this.buildable(g.defId);
    const uid = g.uids[0];
    const others = this.inventory
      .free(kind)
      .filter((i) => i.defId === g.defId && !g.uids.includes(i.uid))
      .map((i) => i.uid);
    const max = kind === 'loco' ? MAX_LOCOS : MAX_WAGONS;
    const stepper = numberField({
      label: def.name,
      value: g.picked,
      min: 0,
      max: buildable ? max : Math.max(g.uids.length, g.picked),
      step: 1,
      cls: 'small',
      onChange: (v) => this.setCount(kind, g, v, others, news),
    });
    this.steppers.set(g.key, stepper);
    const counts = el(
      'span',
      { class: 'dp-stock' },
      el('small', {
        class: !g.uids.length ? 'dp-new-ok' : '',
        text: g.uids.length
          ? STR.depot.freeCount(g.uids.length)
          : buildable
            ? STR.depotGoal.canBuild
            : comesWithDepot(g.defId, this.loop.deps)
              ? STR.depotGoal.withDepot
              : STR.depotGoal.noRecipeCount,
      }),
      stepper,
      uid === undefined ? null : this.rosterButton(uid),
    );
    // what is pressed here is not a click on the row
    counts.addEventListener('click', (e) => e.stopPropagation());
    // a refuelling cart without an engine of its type aboard only adds mass
    const warn =
      cart && !this.pickedTypes().has(serviceLocoType(cart))
        ? STR.depot.deadWeight(STR.roster.type[serviceLocoType(cart)])
        : null;
    const fit = this.fitMark(kind, g);
    // one short line a row: why it cannot go, or what it fits, else what it does
    const line = el('span', { title: stripRich(stats) }, ...withIcons(short));
    return vehicleRow(this.atlas, {
      def,
      level: g.level,
      inline: true,
      bare: true,
      fitted: g.inCab || (kind === 'loco' && !!locoDef(g.defId).inCab),
      sub: reason || warn ? [] : fit.length ? fit : [line],
      // a barred model still shows why; picking it is allowed so the roll-out box can explain
      reason,
      warn: reason ? null : warn,
      on: g.picked > 0,
      onClick: () => this.setCount(kind, g, clickedCount(g, buildable), others, news),
      card: uid === undefined ? ghostTip(g.defId) : copyTip(this.fleet, uid),
      right: [counts],
    });
  }

  /**
   * What a wagon row says of the route's first stop: the goods it makes that this wagon carries
   * (green), or that it carries none of them (dim). Nothing while the first stop makes nothing.
   */
  private fitMark(kind: StockKind, g: StockGroup): HTMLElement[] {
    if (kind !== 'wagon') return [];
    const c = this.check();
    if (!c.firstMade.length) return [];
    const fits = carriedOf(loadable(wagonDef(g.defId)), c.firstMade);
    // each good with its icon (resTokens.ts)
    const say = (cls: string, text: string) => {
      const s = el('span', { class: cls });
      setRich(s, text);
      return s;
    };
    return fits.length
      ? [say('dp-fit', STR.depot.carries(namesRich(fits), c.firstName))]
      : [say('dp-nofit', STR.depot.cannotCarry(namesRich(c.firstMade)))];
  }

  /** The Roster over this screen, on a copy: Back returns here as it was left. */
  private rosterButton(uid: number): HTMLElement {
    return actionButton('', () => this.onRoster?.(uid), {
      cls: 'small dp-ico',
      icon: 'list',
      title: STR.depot.toRosterHint,
    });
  }

  /**
   * The stepper of a row, or a click on it: this many of the model in the train, free copies first,
   * then ones to build. Over a suggested train, another engine takes the suggested one's place.
   */
  private setCount(
    kind: StockKind,
    g: StockGroup,
    want: number,
    others: readonly number[],
    news: readonly number[],
  ) {
    const loco = kind === 'loco';
    const max = loco ? MAX_LOCOS : MAX_WAGONS;
    if (replacesSuggested(this.suggested, loco, want > g.picked) && !g.picked) {
      this.locoUids = [];
      const gauge = gaugeOf(itemDef(g.defId));
      this.wagonUids = this.wagonUids.filter((u) => {
        const it = this.copy(u);
        return !!it && gaugeOf(itemDef(it.defId)) === gauge;
      });
    }
    const r = stepDraft({
      picks: loco ? this.locoUids : this.wagonUids,
      uids: g.uids,
      others,
      news,
      want,
      buildable: this.buildable(g.defId),
      max,
      make: () => this.addNew(g.defId),
    });
    if (loco) this.locoUids = r.list;
    else this.wagonUids = r.list;
    this.keepRouteChoice();
    const controls = () => [
      ...(this.steppers.get(g.key)?.querySelectorAll<HTMLElement>('button, input') ?? []),
    ];
    const held = controls().indexOf(document.activeElement as HTMLElement);
    // the engines' gauge decides whether the train can go from this depot
    this.draftChanged(
      r.full ? (loco ? STR.fleet.tooManyLocos(max) : STR.fleet.tooManyWagons(max)) : null,
    );
    // the row is drawn again: the press keeps its place on the stepper
    if (held >= 0) controls()[held]?.focus();
  }

  private routeWells(): HTMLElement[] {
    // a custom list still short of its stops stays picked, to be filled
    const shown = this.routeMode === 'custom' ? 'custom' : this.runs;
    const staticMode = shown === 'auto' || shown === 'custom';
    const choose = (id: string) => {
      this.routeMode = id as RouteChoice;
      this.draftChanged();
    };
    const modes = el(
      'div',
      { class: 'k-inrow dp-modes' },
      el('small', { text: STR.depot.groupStatic }),
      segmented({
        options: (['auto', 'custom'] as const).map((m) => ({
          id: m,
          label: STR.depot.routeMode[m],
        })),
        value: staticMode ? shown : '',
        onChange: choose,
      }),
      el('small', { text: STR.depot.groupDynamic }),
      segmented({
        options: dispatchModes(this.hasMaintenanceWagon).map((m) => ({
          id: m,
          label: STR.depot.routeMode[m],
        })),
        value: staticMode ? '' : shown,
        onChange: choose,
      }),
    );
    const content: HTMLElement[] = [modes, note(STR.depot.routeHint[shown])];
    // a first train is easiest as Freight: the one mode that needs no stop list or wagon match
    if (
      !this.fleet.trains.length &&
      shown !== 'freight' &&
      dispatchModes(this.hasMaintenanceWagon).includes('freight')
    )
      content.push(
        el(
          'div',
          { class: 'k-inrow' },
          el('small', { text: STR.depot.firstTrainTip }),
          actionButton(STR.depot.useFreight, () => choose('freight'), { cls: 'small' }),
        ),
      );
    // only a custom route has a stop list to edit; a dynamic mode has nothing more to set up
    if (shown === 'auto') {
      const row = labelValue(STR.depot.stops, '');
      this.live.text(row.lastElementChild as HTMLElement, () => {
        const names = this.check().auto;
        return names.length ? names.join(' > ') : STR.depot.noStations;
      });
      content.push(row);
    } else if (this.routeMode === 'custom') {
      const short = el('p', { class: 'k-p dp-short' });
      this.live.text(short, () => (this.schedule.length < 2 ? STR.depot.customShort : ''));
      this.scheduleEditor.render(this.schedule);
      content.push(short, this.scheduleEditor.root);
    }
    return [
      well(
        { title: STR.depot.route, right: staticMode ? undefined : STR.depot.dynamicTag },
        ...content,
      ),
    ];
  }

  // ---- the roll-out block

  /**
   * Whether the new train would roll out, and where: `Fleet.dispatchCheck`, the question `create`
   * itself asks, so the screen never allows what `create` refuses, and `refusalAt` holds a train
   * of another gauge at the depot chosen. It walks the track, so the
   * answer stands for a while (`checkLifetime`) and is asked again at once when the consist, the
   * route or the depot changes.
   */
  private check(): Check {
    const stops = this.stops();
    const mode = this.sentOn;
    const key = JSON.stringify([
      this.locoUids,
      this.wagonUids,
      stops,
      this.depotId,
      mode,
      [...this.news.values()],
    ]);
    const now = performance.now();
    const c = this.checkCache;
    if (c && c.key === key && now - c.at < c.value.lifetime) return c.value;
    // a consist with vehicles still to be built is asked of the gate alone, by its gauge
    const wish = [...this.locoUids, ...this.wagonUids].some(isNewPick);
    const goal = this.draft();
    const gauge = consistGauge([...goal.locos, ...goal.wagons].map(itemDef));
    const found = wish ? this.fleet.depotFor(gauge, this.depotId) : null;
    const owned = this.locoUids.filter((u) => !isNewPick(u));
    const preview =
      wish && found
        ? this.fleet.previewSpawn(
            owned,
            stops,
            typeof found === 'string' ? this.depotId : found.id,
            mode,
          )
        : null;
    const asked = preview
      ? {
          ...preview,
          reason: !this.locoUids.length
            ? STR.fleet.needLoco
            : typeof found === 'string'
              ? found
              : preview.reason,
        }
      : this.replaced()
        ? this.fleet.previewSpawn(owned, stops, this.depotId, mode)
        : this.fleet.dispatchCheck(this.locoUids, this.wagonUids, stops, this.depotId, mode);
    // with no engine yet nothing can be checked, but the dock still says where a train would appear
    const seen =
      preview || this.locoUids.length
        ? asked
        : this.fleet.previewSpawn([], stops, this.depotId, mode);
    const chosen = this.chosen();
    const depot = chosen ?? seen.depot ?? null;
    const auto = this.fleet.autoSchedule(depot ?? undefined);
    const first = this.builder.stationById(seen.stops[0]?.stationId);
    const side = (d: Station, g: { x: number; y: number }) => sideWord(gateSide(d, g));
    // a refusal names a gate by its side of the depot, never by its tile
    const words = (r: string | null, d: Station | null) =>
      r && d ? gateWords(r, gateSpots(d, d.gateTiles())) : r;
    const refused = words(refusalAt(seen, chosen), seen.depot ?? depot);
    const elsewhere = seen.depot && chosen && seen.depot.id !== chosen.id ? seen.depot : null;
    const dock =
      seen.gate && seen.depot && !refused
        ? {
            // a maintenance train has no first stop: it goes where the track needs it
            text:
              mode === 'maintenance'
                ? STR.depot.gateOut(seen.depot.name, side(seen.depot, seen.gate))
                : STR.depot.gateAt(
                    seen.depot.name,
                    side(seen.depot, seen.gate),
                    first?.name ?? '?',
                  ),
            ok: true,
          }
        : { text: refused ?? '', ok: false };
    const value: Check = {
      reason: words(refusalAt(asked, chosen), asked.depot ?? depot),
      dock,
      depot,
      gate: elsewhere ? null : seen.gate,
      elsewhere,
      auto: auto.map((s) => this.builder.stationById(s.stationId)?.name ?? '?'),
      firstMade: first?.producedCargo() ?? [],
      firstName: first?.name ?? '',
      routeMade: [
        ...new Set(
          seen.stops.flatMap((s) => this.builder.stationById(s.stationId)?.producedCargo() ?? []),
        ),
      ],
      // the depot stands on its own rails: it is not one of the stations they serve
      served: depot
        ? this.fleet.stationsServedBy(depot).filter((s) => !s.def.depot).length
        : auto.length,
      lifetime: checkLifetime(seen),
      // a warning only for a train that would roll out: Dispatch stays pressable
      noPassing:
        this.locoUids.length > 0 &&
        asked.reason === null &&
        !!seen.gate &&
        this.fleet.jamsFrom(seen.gate),
      gap: this.gap(),
    };
    const old = this.replaced();
    const swap = old && swapView(this.loop, this.atlas, this.draft());
    // a replacement takes the old train's place: a gate or a line it holds is not in the way
    if (swap) {
      value.reason = null;
      value.dock = { text: swap.said, ok: true };
      value.noPassing = false;
      value.elsewhere = null;
    }
    this.checkCache = { key, at: now, value };
    return value;
  }
}
