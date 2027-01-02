import type { Way } from './buildController';
import type { AtlasRegistry } from '../engine/atlas';
import type { AgeStatus } from '../sim/ages';
import { AGE_ORDER, STR } from '../strings';
import { LINES, type TrackClass } from '../world/track';
import { ageIcon } from './ageIcon';
import { ageName } from './ageTooltip';
import {
  BuildBar,
  arrowTip,
  buildCatalog,
  categoryTip,
  demolishTip,
  repairTip,
  isLocked,
  itemTip,
  keyLabel,
  refundPercent,
  statusLine,
  toolKey,
  typeLockAge,
  typeTip,
  typesInGame,
  type Category,
  type CategoryId,
  type Tool,
  type ToolItem,
} from './buildBar';
import { buildIcon, itemPicture } from './buildIcons';
import { btn, el } from './dom';
import { lineBadge } from './lineBadge';
import { costChips, setRich } from './resIcon';
import { ttTerm, type Tooltip } from './tooltip';
import type { TipDoc } from './tooltipDoc';
import { tipBuild } from './tooltipRender';
import { paintedIcon, type PaintedIcon } from './paintedIcon';

export type { CategoryId, Tool, ToolItem } from './buildBar';

/** The badges of a track piece's lines: one, or both of a crossing between two lines. */
function pieceBadges(it: ToolItem): HTMLElement[] {
  if (it.tool.kind !== 'track') return [];
  const { cls, cls2 } = it.tool.item;
  return cls2 && cls2 !== cls ? [lineBadge(cls), lineBadge(cls2)] : [lineBadge(cls)];
}

/** A button of what cannot be used yet: not `disabled`, as its tooltip needs the pointer's events. */
function lockedButton(cls: string): HTMLButtonElement {
  return el('button', { class: `btn ${cls} lock`, 'aria-disabled': 'true' });
}

/** The lock and the icon of the age that opens it. */
export function lockMark(tier: number): HTMLElement {
  return el('span', { class: 'tb-lock' }, buildIcon('lock', 12), ageIcon(AGE_ORDER[tier] ?? ''));
}

/** The painted icon of each of the bar's categories, and its size; the editor's terrain has none. */
const PAINTED: Partial<Record<CategoryId, PaintedIcon>> = {
  track: 'track',
  buildings: 'buildings',
  tools: 'tools',
  works: 'works',
  roads: 'roads',
};
const CAT_ICON = 28;
/** The arrow of a step to the one before or the one after. */
const step = (to: 'left' | 'right') =>
  paintedIcon(to, 14, () => buildIcon(to === 'left' ? 'chevl' : 'chevr', 14));

/**
 * The bottom build bar, drawn from `BuildBar`. From the bottom up: the categories with Repair and
 * Demolish at the right end and, with a category open, the types above them (when it has any) under their Q and
 * E arrows, then its items as tiles. The controller's status takes a line at the top while it has
 * something to say. Every button is a term of the tooltip layer, and hovering a tile feeds the info
 * panel.
 */
export class Toolbar {
  /**
   * `#build-dock`, the root in `#ui-root` (`input.ts` hit-tests its children): the overview hides
   * it, and with it the build card that `createPlayUi` stands in it over the bar.
   */
  readonly root: HTMLElement;
  readonly bar: BuildBar;
  /** the bar itself */
  private panel: HTMLElement;
  private catTerms = new Map<CategoryId, HTMLElement>();
  private catButtons = new Map<CategoryId, HTMLButtonElement>();
  private catKeys = new Map<CategoryId, HTMLElement>();
  private tiles = new Map<string, HTMLButtonElement>();
  private statusRow = el('div', { class: 'tb-status' });
  private typeRow = el('div', { class: 'tb-types' });
  private itemRow = el('div', { class: 'tb-items' });
  private removeBtn: HTMLButtonElement;
  private repairBtn: HTMLButtonElement;
  /** the Repair button as a term: the level editor has no wear to mend */
  private repairTerm: HTMLElement;
  /** what the types and tiles were last drawn for */
  private laid = '';
  onHover: ((item: ToolItem | null) => void) | null = null;
  /** the Drill's floor arrows */
  onFloor: ((dir: 1 | -1) => void) | null = null;
  /** the Drill's mode buttons: true for Ramp, false for Rooms */
  onRampMode: ((on: boolean) => void) | null = null;
  /** one of Ground, Bridge and Tunnel was clicked, or Demolish's "Tunnel" */
  onWay: ((way: Way) => void) | null = null;

  constructor(
    onSelect: (t: Tool) => void,
    private readonly tierProvider: () => number,
    private readonly atlas: AtlasRegistry,
    private readonly tooltip: Tooltip,
    /** progress towards every age, read when a locked tooltip opens */
    private readonly ages: () => AgeStatus[],
  ) {
    this.bar = new BuildBar(
      buildCatalog((frame) => atlas.has(frame)),
      tierProvider,
      onSelect,
      () => this.paint(),
    );
    const catRow = el('div', { class: 'tb-cats' });
    for (const c of this.bar.categories) {
      const b = btn('', () => this.bar.toggleCategory(c.id), 'tb-cat');
      b.setAttribute('data-cat', c.id);
      const key = el('kbd', { class: 'tb-kbd' });
      const painted = PAINTED[c.id];
      const line = () => buildIcon(c.icon, 18);
      const icon = painted ? paintedIcon(painted, CAT_ICON, line) : line();
      b.append(icon, el('span', { class: 'tb-cat-name', text: c.label }), key);
      const term = this.term(b, () => categoryTip(c, this.bar.keyOf(c.id)));
      this.catButtons.set(c.id, b);
      this.catKeys.set(c.id, key);
      this.catTerms.set(c.id, term);
      catRow.append(term);
    }
    this.repairBtn = btn('', () => this.bar.toggleRepair(), 'tb-cat tb-repair');
    this.repairBtn.append(
      paintedIcon('repair', CAT_ICON, () => buildIcon('repair', 18)),
      el('span', { class: 'tb-cat-name', text: STR.toolbar.repair }),
    );
    this.repairTerm = this.term(this.repairBtn, repairTip);
    this.removeBtn = btn('', () => this.bar.toggleDemolish(), 'tb-cat tb-dem');
    this.removeBtn.append(
      paintedIcon('demolish', CAT_ICON, () => buildIcon('demolish', 18)),
      el('span', { class: 'tb-cat-name', text: STR.toolbar.demolish }),
      el('kbd', { class: 'tb-kbd', text: 'X' }),
    );
    catRow.append(
      el('span', { class: 'tb-spacer' }),
      this.repairTerm,
      this.term(this.removeBtn, () => demolishTip(refundPercent(this.bar.editor))),
    );
    this.layCategories();
    this.panel = el(
      'div',
      { id: 'toolbar', class: 'panel' },
      this.statusRow,
      this.typeRow,
      this.itemRow,
      catRow,
    );
    this.root = el('div', { id: 'build-dock' }, this.panel);
    this.tooltip.bindTerms(this.panel);
    this.paint(true);
  }

  /** The bar alone: the card stands over it, in the dock, left of the toasts. */
  get barRoot() {
    return this.panel;
  }
  get categories() {
    return this.bar.categories;
  }
  get open() {
    return this.bar.open;
  }
  get active() {
    return this.bar.active;
  }
  item(t: Tool) {
    return this.bar.item(t);
  }
  select(t: Tool) {
    this.bar.select(t);
  }
  setActive(t: Tool) {
    this.bar.setActive(t);
  }
  setEditor(on: boolean) {
    this.bar.setEditor(on);
    this.layCategories();
  }
  refresh() {
    this.paint(true);
  }
  setStatus(text: string) {
    if (this.bar.status === text) return;
    this.bar.status = text;
    this.paintStatus();
  }

  /** `target` as a term whose tooltip is `doc`; `bindTerms` wires it. */
  private term(target: HTMLElement, doc: () => TipDoc) {
    return ttTerm(target, tipBuild(this.atlas, doc));
  }

  /** The visible categories, without a gap, each with the key of its place on the row. */
  private layCategories() {
    for (const c of this.bar.categories) {
      const key = this.bar.keyOf(c.id);
      this.catTerms.get(c.id)!.style.display = key ? '' : 'none';
      this.catKeys.get(c.id)!.textContent = key;
    }
    this.repairTerm.style.display = this.bar.editor ? 'none' : '';
  }

  private paint(force = false) {
    const bar = this.bar;
    for (const [id, b] of this.catButtons) b.classList.toggle('active', id === bar.open);
    this.removeBtn.classList.toggle('active', bar.active.kind === 'remove');
    this.repairBtn.classList.toggle('active', bar.active.kind === 'repair');
    const ways = `${bar.ways.offered}${bar.ways.way}`;
    const laid = `${bar.open}|${bar.openGroup()}|${ways}|${bar.active.kind === 'drill' ? `${bar.drillFloor}${bar.rampMode}` : ''}`;
    if (force || laid !== this.laid) {
      this.laid = laid;
      this.renderRows();
    }
    const key = toolKey(bar.active);
    for (const [k, b] of this.tiles)
      b.classList.toggle('active', k === key || (k === 'drill' && bar.drilling));
    this.paintStatus();
  }

  private paintStatus() {
    const bar = this.bar;
    const line = statusLine(bar.status, {
      demolishing: bar.active.kind === 'remove',
      categoryOpen: bar.open !== null,
      refund: refundPercent(bar.editor),
    });
    setRich(this.statusRow, line.text);
    this.statusRow.style.display = line.text ? '' : 'none';
    this.statusRow.classList.toggle('warn', line.warn);
  }

  private renderRows() {
    // a tooltip resting on a button of these rows goes with it: no mouseleave will come
    if (this.panel.matches(':hover')) this.tooltip.stack.termLeave(-1);
    const bar = this.bar;
    const c = bar.open ? bar.category(bar.open) : null;
    if (!c && this.tiles.size) this.onHover?.(null);
    this.tiles.clear();
    this.typeRow.innerHTML = '';
    this.itemRow.innerHTML = '';
    // Demolish closes the category: its switch has the row to itself
    const demolish = bar.ways.offered === 'demolish';
    this.typeRow.style.display = c || demolish ? '' : 'none';
    this.itemRow.style.display = c ? '' : 'none';
    this.panel.classList.toggle('open', !!c);
    if (!c) {
      if (demolish) this.typeRow.append(this.waySwitch());
      return;
    }
    this.renderTypes(c);
    this.renderTiles();
    this.tooltip.bindTerms(this.panel);
  }

  private renderTypes(c: Category) {
    const row = this.typeRow;
    if (c.groups) {
      const tier = this.tierProvider();
      const shown = this.bar.openGroup();
      row.append(this.arrow(-1));
      for (const g of typesInGame(c) ?? []) {
        const lock = typeLockAge(c, g.id, tier);
        const b =
          lock === null
            ? btn(g.label, () => this.bar.setGroup(g.id), 'tb-type')
            : lockedButton('tb-type');
        if (lock !== null) b.replaceChildren(el('span', { class: 'tb-type-name', text: g.label }));
        if (g.id in LINES) b.prepend(lineBadge(g.id as TrackClass));
        if (lock !== null) b.prepend(lockMark(lock));
        b.classList.toggle('active', g.id === shown);
        row.append(this.term(b, () => typeTip(g.label, lock, this.ages())));
      }
      row.append(this.arrow(1));
    }
    const drill = this.bar.active.kind === 'drill';
    if (drill) row.append(this.modePicker(), this.floorPicker());
    if (this.bar.ways.offered) row.append(this.waySwitch());
    const hint =
      drill && this.bar.rampMode
        ? STR.toolbar.drillRampHint
        : c.groups
          ? STR.toolbar.typeHint
          : STR.toolbar.cycleHint;
    row.append(el('em', { class: 'tb-hint', text: hint }));
  }

  /**
   * Ground, Bridge and Tunnel for a line in hand, with the key B; for Demolish the one switch
   * "Tunnel", which takes what runs below.
   */
  private waySwitch() {
    const { offered, way } = this.bar.ways,
      T = STR.toolbar;
    const one = (w: Way, label: string, tip: string, on: Way) => {
      const b = btn(label, () => this.onWay?.(on), 'tb-type');
      b.title = tip;
      b.classList.toggle('active', way === w);
      return b;
    };
    const buttons =
      offered === 'line'
        ? [
            one('ground', T.wayGround, T.wayGroundTip, 'ground'),
            one('over', T.wayBridge, T.wayBridgeTip, 'over'),
            one('under', T.wayTunnel, T.wayTunnelTip, 'under'),
          ]
        : [one('under', T.wayTunnel, T.wayDemolishTip, way === 'under' ? 'ground' : 'under')];
    buttons[buttons.length - 1].append(el('kbd', { class: 'tb-kbd', text: 'B' }));
    return el('span', { class: 'tb-floors' }, ...buttons);
  }

  /** The Drill's mode: rooms or a ramp between floors. */
  private modePicker() {
    const one = (ramp: boolean, label: string, tip: string) => {
      const b = btn(label, () => this.onRampMode?.(ramp), 'tb-type');
      b.title = tip;
      b.classList.toggle('active', this.bar.rampMode === ramp);
      return b;
    };
    return el(
      'span',
      { class: 'tb-floors' },
      one(false, STR.toolbar.drillRooms, STR.toolbar.drillRoomsTip),
      one(true, STR.toolbar.drillRamp, STR.toolbar.drillRampTip),
    );
  }

  /** The Drill's floor: two arrows round its name, with the keys [ and ]. */
  private floorPicker() {
    const key = (k: string) => el('kbd', { class: 'tb-kbd', text: k });
    const lower = btn('', () => this.onFloor?.(-1), 'tb-qe');
    lower.title = STR.toolbar.drillFloorLower;
    lower.append(step('left'), key('['));
    const raise = btn('', () => this.onFloor?.(1), 'tb-qe');
    raise.title = STR.toolbar.drillFloorRaise;
    raise.append(key(']'), step('right'));
    const name = el('span', {
      class: 'tb-floor',
      text: STR.toolbar.drillFloor(this.bar.drillFloor),
    });
    return el('span', { class: 'tb-floors' }, lower, name, raise);
  }

  /** A Q or E arrow: the key on the side of the type row it faces. */
  private arrow(dir: 1 | -1) {
    const b = btn('', () => this.bar.cycleGroup(dir), 'tb-qe');
    const key = el('kbd', { class: 'tb-kbd', text: dir < 0 ? 'Q' : 'E' });
    if (dir < 0) b.append(step('left'), key);
    else b.append(key, step('right'));
    return this.term(b, () => arrowTip(dir));
  }

  private renderTiles() {
    const tier = this.tierProvider();
    const typed = this.bar.openGroup() !== null;
    this.bar.openList().forEach((it, place) => {
      const locked = isLocked(it, tier);
      const tile = locked
        ? lockedButton('tb-item')
        : btn('', () => this.bar.select(it.tool), 'tb-item');
      const badges = pieceBadges(it);
      tile.append(
        el('kbd', { class: 'tb-kbd', text: keyLabel(place) }),
        badges.length ? el('span', { class: 'tb-badges' }, ...badges) : '',
        itemPicture(this.atlas, it, 'tb-icon', 24),
        el('span', { class: 'tb-name', text: typed ? (it.label ?? it.name) : it.name }),
        this.costLine(it, locked),
      );
      tile.addEventListener('mouseenter', () => this.onHover?.(it));
      tile.addEventListener('mouseleave', () => this.onHover?.(null));
      this.tiles.set(it.key, tile);
      this.itemRow.append(
        this.term(tile, () => itemTip(it, keyLabel(place), this.tierProvider(), this.ages())),
      );
    });
  }

  /** A tile's last line: its cost in icons, the words for it, or the age it waits for. */
  private costLine(it: ToolItem, locked: boolean) {
    const line = el('span', { class: 'tb-cost' });
    if (locked) {
      // the age in one word: its full name does not fit a tile
      const id = AGE_ORDER[it.tier] ?? '';
      const age = STR.ages.short[id] ?? ageName(id);
      line.append(lockMark(it.tier), age);
      return line;
    }
    const parts = Object.entries(it.costNow?.() ?? it.cost).filter(([, v]) => v > 0);
    if (it.costText || !parts.length) {
      line.append(it.costText ?? STR.build.free);
      return line;
    }
    line.append(...costChips(this.atlas, Object.fromEntries(parts)));
    return line;
  }
}
