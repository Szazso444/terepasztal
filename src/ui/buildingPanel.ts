import { sfx } from '../engine/audio';
import { bridgeCapacity } from '../sim/bridges';
import { bridgeTitle, deckRise } from './bridgeName';
import { el, btn } from './dom';
import { STR } from '../strings';
import type { Builder } from '../sim/build';
import type { Commands } from '../sim/commands';
import type { Research } from '../sim/research';
import type { PowerGrid } from '../sim/power';
import { powerJoins } from './decorPanel';
import {
  buildingAltIn,
  buildingDef,
  buildingRecipe,
  buildingRate,
  buildingLevel,
  givesPower,
  missingInput,
  needsStore,
  type Building,
} from '../sim/buildings';
import { rules } from '../sim/rules';
import { shutByWork } from '../sim/upgrade';
import type { ResourceStore } from '../sim/stores';
import { setRich } from './resIcon';
import { chipToken, costRich, namesRich } from './resTokens';
import { nextIndex } from './kit';
import { fmtDecimal } from './numberFormat';
import { opensNextLevel, recipeRows, recipeWords, type RecipeRow } from './recipeView';
import { siteWaitsLine, upgradeView } from './upgradeView';
import { upgradeRow } from './upgradeRow';
import { PlaceSlot, type AdviceDoer, type AdviceWords } from './adviceLine';
import { bridgeCarried, bridgeLimit } from './ruleText';
import type { WorksStatus } from './tooltipContent';
import { labView } from './researchView';

/** Side panel for a selected processing building: recipe, state and lifetime output. */
export class BuildingPanel {
  readonly root: HTMLElement;
  private body = el('div', { class: 'panel-body' });
  private title = el('span', { class: 'panel-name' });
  building: Building | null = null;
  /** the picker stays the same element while it says the same, so a press on it is not lost */
  private picker: { key: string; node: HTMLElement } | null = null;
  /** research, for a Laboratory's panel, and the way to its screen */
  research: Research | null = null;
  onResearch: (() => void) | null = null;
  private researchButton: HTMLButtonElement | null = null;
  /** what the player's goal needs from the works, and its button (the train loop) */
  goalWords: ((b: Building) => AdviceWords | null) | null = null;
  onAdvice: AdviceDoer | null = null;
  private readonly goalSlot = new PlaceSlot((a) => this.onAdvice?.(a));

  constructor(
    private readonly builder: Builder,
    private readonly onClose: () => void,
    private readonly commands: Commands,
    private readonly grid?: PowerGrid,
  ) {
    this.root = el(
      'div',
      { id: 'building-panel', class: 'panel' },
      el(
        'div',
        { class: 'panel-title' },
        this.title,
        btn('×', () => this.close(), 'panel-x'),
      ),
      this.goalSlot.root,
      this.body,
    );
    this.root.style.display = 'none';
  }
  open(b: Building) {
    this.building = b;
    this.root.style.display = '';
    this.render();
  }
  close() {
    this.building = null;
    this.root.style.display = 'none';
    this.onClose();
  }

  /**
   * What a works is doing. A works is closed while it is upgraded; a bridge being strengthened
   * still carries trains, so it reads as it does without one. The panel words it in `status`; the
   * hover tooltip words it from this (`WorksSnapshot.status`), so the two cannot disagree. A
   * starved works names the input its store (`StoreRegistry.worksStore`) is short of; one with
   * no store at all says no store is in reach.
   */
  static statusKind(b: Building, store: Pick<ResourceStore, 'get'> | null): WorksStatus {
    const def = buildingDef(b.id);
    if (shutByWork(b.work, buildingLevel(b)) && !def.bridge) return { kind: 'closed' };
    if (b.reason === 'full') return { kind: 'full' };
    if (b.reason === 'goal') return { kind: 'goal' };
    if (b.reason === 'inputs' && !store) return { kind: 'noStore', range: rules.buildReach };
    if (b.reason === 'inputs') return { kind: 'starved', missing: missingInput(b, store) };
    return { kind: 'running' };
  }
  /**
   * What a Power Plant or a Battery says of its connection: what it is wired to, and for a Battery
   * what stands behind it and how hard the trains draw on it. None for any other works, and none
   * while it is closed.
   */
  static powerLines(b: Building, grid: PowerGrid, builder: Builder): string[] {
    const def = buildingDef(b.id);
    const link = def.substation || givesPower(b) ? grid.linkAt(b.x, b.y) : null;
    if (!link) return [];
    const N = STR.powerNet;
    const wired = link.pylons + link.poles + link.plants + link.batteries > 0;
    const out = [powerJoins(link)];
    if (def.substation) {
      if (!link.fed) out.push(wired ? N.noPlant : N.batteryAlone);
      else {
        const rate = link.sources.reduce(
          (sum, p) => sum + (builder.buildingAt(p.x, p.y)?.rate ?? 0),
          0,
        );
        out.push(N.behind(Math.round(rate * 10) / 10));
        const sub = builder.catenary?.substations.find((s) => s.x === b.x && s.y === b.y);
        if (sub) out.push(N.load(Math.round((sub.load / sub.throughput) * 100)));
      }
    } else if (!wired) out.push(N.plantAlone);
    return out;
  }

  /** One-line status of the panel, with the colour class it is shown in. */
  static status(
    b: Building,
    store: Pick<ResourceStore, 'get'> | null,
  ): { text: string; cls: string } {
    const s = BuildingPanel.statusKind(b, store);
    switch (s.kind) {
      case 'closed':
        return { text: (b.work && siteWaitsLine(b.work)) || STR.upgrade.closed, cls: 'amber' };
      case 'full':
        return { text: STR.building.full, cls: 'amber' };
      case 'goal':
        return { text: STR.building.goal, cls: '' };
      case 'starved':
        return {
          text: STR.building.starved(
            s.missing ? namesRich([s.missing]) : STR.building.unknownInput,
          ),
          cls: 'red',
        };
      case 'running':
        return { text: STR.building.running, cls: 'good' };
      case 'noStore':
        return { text: STR.stores.noStoreNear(s.range), cls: 'red' };
    }
  }
  /** The crew the panel shows: none while the works is closed for its upgrade (`crewTotal`). */
  static crew(b: Building): number {
    return shutByWork(b.work, buildingLevel(b)) ? 0 : buildingDef(b.id).crew;
  }
  static recipeText(id: string, building?: Building) {
    const of = building ?? { id, level: 1 };
    const other = buildingAltIn(of);
    const alt = other ? ` (${STR.building.or} ${costRich(other)})` : '';
    const r = buildingRecipe(of);
    return `${costRich(r.in)}${alt} → ${costRich(r.out)}`;
  }

  /** A side of a recipe a week, each good as its icon and amount. */
  private static weekly(c: RecipeRow['in']) {
    return Object.entries(c)
      .map(([id, v]) => chipToken({ id, amount: fmtDecimal(v), short: false }))
      .join(', ');
  }

  private recipePicker(b: Building, rows: RecipeRow[]): HTMLElement {
    const key = JSON.stringify([b.x, b.y, b.level, rows]);
    if (this.picker?.key === key) return this.picker.node;
    const B = STR.building;
    const head = B.recipesHead(buildingLevel(b));
    const node = el(
      'div',
      { class: 'bp-recipes', role: 'radiogroup', 'aria-label': head },
      el('div', { class: 'bp-recipes-h', text: head }),
    );
    for (const r of rows) {
      const alt = r.altIn ? ` (${B.or} ${BuildingPanel.weekly(r.altIn)})` : '';
      const flow = el('span', { class: 'bp-flow' });
      setRich(flow, `${BuildingPanel.weekly(r.in)}${alt} → ${BuildingPanel.weekly(r.out)}`);
      const row = el(
        'button',
        {
          type: 'button',
          class: `btn bp-recipe${r.running ? ' on' : ''}`,
          role: 'radio',
          'aria-checked': String(r.running),
          'data-recipe': r.id ?? '',
        },
        flow,
        el('span', { class: 'bp-tag', text: r.running ? B.inUse : (r.reason ?? B.use) }),
      );
      row.disabled = !!r.reason;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        sfx('ui.click');
        // a press of the mouse leaves no focus behind, so Space stays the game's pause
        if (e.detail) row.blur();
        this.commands.setRecipe(b, r.id);
        this.render();
      });
      node.append(row);
    }
    // inside the picker the keys are its own: the game would take Tab, Space and the arrows
    node.addEventListener('keydown', (e) => {
      const arrow = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      if (!arrow && !['Tab', ' ', 'Enter'].includes(e.key)) return;
      e.stopPropagation();
      if (!arrow) return;
      e.preventDefault();
      const open = [...node.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const at = open.indexOf(document.activeElement as HTMLButtonElement);
      open[nextIndex(open.length, at, e.key === 'ArrowUp')]?.focus();
    });
    this.picker = { key, node };
    return node;
  }

  private demolishRow(b: Building): HTMLElement {
    return el(
      'div',
      { class: 'row' },
      btn(
        STR.station.demolish,
        () => {
          const { x, y } = b;
          this.commands.act(() => this.builder.removeBuilding(x, y));
          this.close();
        },
        'small',
      ),
    );
  }

  /** A Laboratory has one level and no recipe: what research misses, and who is near enough. */
  private laboratory(b: Building, row: (k: string, v: string, cls?: string) => HTMLElement) {
    const T = STR.research;
    if (this.research) {
      const v = labView(this.research, b, this.builder.stations);
      this.body.append(el('div', { class: 'rs-sub', text: T.stillNeeded }));
      for (const f of v.fields) {
        const field = T.fields[f.field];
        if (!('cargo' in f)) {
          const waits = f.state === 'waiting';
          const said = waits ? T.pickWaiting : T.nothingShort;
          this.body.append(row(field, said, waits ? 'amber' : 'dim'));
          continue;
        }
        const off = f.state === 'off';
        const need = chipToken({ id: f.cargo, amount: String(f.missing), short: false });
        this.body.append(
          row(field, off ? T.offShort : need, off ? 'dim' : ''),
          el('div', { class: 'rs-under dim', text: f.name }),
        );
      }
      this.body.append(el('div', { class: 'rs-sub', text: T.near }));
      this.body.append(
        v.stations.length
          ? el('p', { class: 'rs-near', text: v.stations.join(', ') })
          : el('p', { class: 'rs-near amber', text: T.noneNear }),
      );
    }
    // the same button from one redraw to the next
    this.researchButton ??= btn(T.open, () => this.onResearch?.(), 'accent');
    this.researchButton.textContent = T.open;
    this.body.append(el('div', { class: 'row' }, this.researchButton), this.demolishRow(b));
  }

  /** The store a works puts its goods in, when that is not the one the top bar shows. */
  private apart(b: Building) {
    const own = this.builder.stores.worksSupplier(b.x, b.y);
    const mine = this.builder.stores.selected;
    return own && mine && own.key !== mine.key ? own : null;
  }
  private carried(b: Building) {
    const own = this.apart(b);
    return (
      !!own && Object.keys(buildingRecipe(b).out).some((k) => k !== 'power' && own.get(k) >= 1)
    );
  }
  /**
   * Where a made good lies, in words that hold next to the top bar: what is in the works' own store
   * (named) and what is in the player's stock. Power is the grid's, as the works sees it.
   */
  private held(
    b: Building,
    good: string,
    store: ResourceStore | null,
  ): [(n: number) => string, number][] {
    const { stores } = this.builder;
    const mine = stores.selected;
    const own = good === 'power' ? null : this.apart(b);
    const yours: [(n: number) => string, number] = [
      STR.supply.inYours,
      Math.floor((good === 'power' ? store : mine)?.get(good) ?? 0),
    ];
    if (!own) return [yours];
    const there = (n: number) => STR.supply.inStore(n, stores.label(own));
    return [[there, Math.floor(own.get(good))], yours];
  }

  render() {
    const b = this.building;
    // gone, or a stronger bridge stands in its place
    if (!b || this.builder.buildingAt(b.x, b.y) !== b) {
      if (b) this.close();
      return;
    }
    const def = buildingDef(b.id);
    const span = def.bridge && bridgeTitle(this.builder.map, b, def.bridge.material);
    this.title.textContent = def.laboratory
      ? def.name
      : STR.building.title(span || def.name, buildingLevel(b));
    this.goalSlot.show(this.goalWords?.(b) ?? null);
    const body = this.body;
    // the row the keyboard stands on, to give it back after the redraw
    const held = this.picker?.node.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.recipe
      : undefined;
    body.innerHTML = '';
    // a label or a value may carry resources as their icons (resTokens.ts)
    const row = (k: string, v: string, cls = '') => {
      const key = el('span', { class: 'k' });
      setRich(key, k);
      const val = el('span', { class: `v ${cls}` });
      setRich(val, v);
      return el('div', { class: 'kv' }, key, val);
    };
    // what it runs from: its town's store, else the nearest in reach
    const store = this.builder.stores.worksStore(b);
    const st = BuildingPanel.status(b, store);
    body.append(el('div', { class: 'flavor', text: def.flavor }));
    const capacity = bridgeCapacity(b);
    if (capacity !== null) {
      body.append(
        row(STR.building.deckHeight, String(deckRise(this.builder.map, b))),
        row(STR.building.bridgeCapacity, bridgeLimit(capacity)),
        row(STR.building.bridgeCarries, bridgeCarried(def)),
      );
    }
    if (def.laboratory) {
      this.laboratory(b, row);
      return;
    }
    if (!def.bridge) {
      const rows = recipeRows(b, this.builder.buildingSwitches(b));
      if (rows.length) body.append(this.recipePicker(b, rows));
      else if (!def.substation)
        body.append(row(STR.building.recipe, BuildingPanel.recipeText(b.id, b)));
      if (buildingRecipe(b).out.power)
        body.append(el('p', { class: 'dim', text: STR.building.feedsGrid }));
      if (this.grid)
        for (const line of BuildingPanel.powerLines(b, this.grid, this.builder)) {
          const p = el('p', { class: 'dim' });
          setRich(p, line);
          body.append(p);
        }
      if (needsStore(b) && store) {
        const { stores } = this.builder;
        const own = stores.worksSupplier(b.x, b.y);
        const where = own === stores.global ? STR.supply.yourStock : own ? stores.label(own) : '';
        if (where) body.append(row(STR.supply.takesGives, where));
      }
      // a Battery makes nothing: it passes the current on
      const makes = !def.substation;
      if (makes) {
        body.append(row(STR.building.rate, STR.station.perWeek(Math.round(b.rate * 10) / 10)));
        body.append(row(STR.building.maxRate, STR.station.perWeek(buildingRate(b))));
      }
      body.append(row(STR.building.status, st.text, st.cls));
      if (makes) body.append(row(STR.building.progress, `${Math.round(b.acc * 100)}%`));
      body.append(row(STR.building.crew, String(BuildingPanel.crew(b))));
      const made = Object.entries(b.made ?? {})
        .map(([k, v]) => chipToken({ id: k, amount: String(Math.round(v)), short: false }))
        .join(', ');
      if (makes) body.append(row(STR.building.made, made || '-'));
      for (const k of Object.keys(buildingRecipe(b).out))
        for (const [label, n] of this.held(b, k, store)) body.append(row(namesRich([k]), label(n)));
      if (this.carried(b)) body.append(el('p', { class: 'dim', text: STR.supply.carryHint }));
    } else {
      body.append(el('p', { class: 'dim', text: STR.building.bridgeHint }));
    }
    for (const s of opensNextLevel(b))
      body.append(
        el('p', {
          class: 'dim',
          text: STR.building.recipeOpens(s.fromLevel, recipeWords(s.recipe)),
        }),
      );
    // a bridge is strengthened whole: its weakest platform sets what it carries
    const whole = def.bridge ? this.builder.bridgeUpgrade(b) : null;
    if (whole && whole.platforms.length > 1)
      body.append(
        el('p', { class: 'dim', text: STR.building.bridgeWhole(whole.platforms.length) }),
      );
    const view = upgradeView({
      check: whole ?? this.builder.canUpgradeBuilding(b),
      level: buildingLevel(b),
      work: b.work,
      instant: this.builder.free,
    });
    body.append(
      upgradeRow(view, () => {
        this.commands.act(() =>
          whole ? this.builder.upgradeBridge(b) : this.builder.upgradeBuilding(b),
        );
        this.render();
      }),
    );
    body.append(this.demolishRow(b));
    if (held !== undefined)
      this.picker?.node.querySelector<HTMLElement>(`[data-recipe="${held}"]`)?.focus();
  }
}
