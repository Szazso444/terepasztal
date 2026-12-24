import { bridgeCapacity } from '../sim/bridges';
import { bridgeTitle, deckRise } from './bridgeName';
import { el, btn } from './dom';
import { STR } from '../strings';
import type { Builder } from '../sim/build';
import type { Commands } from '../sim/commands';
import {
  buildingDef,
  buildingRecipe,
  buildingRate,
  buildingLevel,
  missingInput,
  type Building,
} from '../sim/buildings';
import { rules } from '../sim/rules';
import type { ResourceStore } from '../sim/stores';
import { setRich } from './resIcon';
import { chipToken, costRich, namesRich } from './resTokens';
import { siteWaitsLine, upgradeView } from './upgradeView';
import { upgradeRow } from './upgradeRow';
import { bridgeCarried, bridgeLimit } from './ruleText';
import type { WorksStatus } from './tooltipContent';

/** Side panel for a selected processing building: recipe, state and lifetime output. */
export class BuildingPanel {
  readonly root: HTMLElement;
  private body = el('div', { class: 'panel-body' });
  private title = el('span', { class: 'panel-name' });
  building: Building | null = null;

  constructor(
    private readonly builder: Builder,
    private readonly onClose: () => void,
    private readonly commands: Commands,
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
    if (b.work && !def.bridge) return { kind: 'closed' };
    if (b.reason === 'full') return { kind: 'full' };
    if (b.reason === 'inputs' && !store) return { kind: 'noStore', range: rules.buildReach };
    if (b.reason === 'inputs') return { kind: 'starved', missing: missingInput(def, store) };
    return { kind: 'running' };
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
    return b.work ? 0 : buildingDef(b.id).crew;
  }
  static recipeText(id: string, building?: Building) {
    const def = buildingDef(id);
    const alt = def.altIn ? ` (${STR.building.or} ${costRich(def.altIn)})` : '';
    const r = building ? buildingRecipe(building) : def.recipe;
    return `${costRich(r.in)}${alt} → ${costRich(r.out)}`;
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
    this.title.textContent = STR.building.title(span || def.name, buildingLevel(b));
    const body = this.body;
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
    if (!def.bridge) {
      body.append(row(STR.building.recipe, BuildingPanel.recipeText(b.id, b)));
      body.append(row(STR.building.rate, STR.station.perWeek(Math.round(b.rate * 10) / 10)));
      body.append(row(STR.building.maxRate, STR.station.perWeek(buildingRate(b))));
      body.append(row(STR.building.status, st.text, st.cls));
      body.append(row(STR.building.progress, `${Math.round(b.acc * 100)}%`));
      body.append(row(STR.building.crew, String(BuildingPanel.crew(b))));
      const made = Object.entries(b.made ?? {})
        .map(([k, v]) => chipToken({ id: k, amount: String(Math.round(v)), short: false }))
        .join(', ');
      body.append(row(STR.building.made, made || '-'));
      for (const k of Object.keys(def.recipe.out))
        body.append(
          row(STR.building.inStock(namesRich([k])), String(Math.floor(store?.get(k) ?? 0))),
        );
    } else {
      body.append(el('p', { class: 'dim', text: STR.building.bridgeHint }));
    }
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
    body.append(
      el(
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
      ),
    );
  }
}
