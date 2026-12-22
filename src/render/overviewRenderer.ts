import { Container, Graphics, Sprite, Text, Texture, ImageSource } from 'pixi.js';
import { Terrain, type GameMap } from '../world/tiles';
import type { RegionState } from '../world/regions';
import { PAL, css, hex } from '../art/palette';
import { STR } from '../strings';
import { biomeShade } from './biomeShade';
import type { BadgeAt } from './situationBadges';
import { SituationMarkers } from './situationMarkers';

/** Same families as the CSS variables, so the overview reads like the rest of the UI. */
const TITLE_FONT =
  "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, 'Times New Roman', serif";
const BODY_FONT = "Verdana, Tahoma, 'DejaVu Sans', sans-serif";

/** The UI skin (style.css) as the overview's chips wear it: panel, bevel edge, good, bad, dim. */
const PANEL_FILL = 0x1a251d;
const PANEL_EDGE = 0x6c7f60;
const TONE = { bad: 0xe0675b, good: 0x9cc06a, dim: 0xa49b80 };

/** A label's box on the overview: its centre x, its top y and its size. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where labels settle so none lies on another or on a `fixed` box: each box, top to bottom then
 * left to right, drops below the first box it hits, up to 8 times. Returns the top y of each box,
 * in the order given.
 */
export function settleLabels(fixed: LabelBox[], boxes: LabelBox[], gap = 0): number[] {
  const order = boxes
    .map((_, i) => i)
    .sort((i, j) => boxes[i].y - boxes[j].y || boxes[i].x - boxes[j].x);
  const placed = [...fixed];
  const out: number[] = boxes.map((b) => b.y);
  for (const i of order) {
    const { x, w, h } = boxes[i];
    let y = boxes[i].y;
    for (let tries = 0; tries < 8; tries++) {
      const hit = placed.find(
        (p) => Math.abs(p.x - x) * 2 < p.w + w && y < p.y + p.h && y + h > p.y,
      );
      if (!hit) break;
      y = hit.y + hit.h + gap;
    }
    placed.push({ x, y, w, h });
    out[i] = y;
  }
  return out;
}

/** The space left between labels pushed apart, in the layer's local pixels. */
const LABEL_GAP = 6;

/** Overview unit: pixels per tile in the layer's local space. */
export const OV_UNIT = 8;

export interface OverviewStation {
  id: number;
  x: number;
  y: number;
  name: string;
  level: number;
  /** depots draw as squares, warehouses show their fill */
  kind?: 'depot' | 'warehouse' | 'town' | 'other';
  /** 0..1 fill of a warehouse's store */
  fill?: number;
  /** town colour for a town station */
  color?: number;
}
export interface OverviewTown {
  id: number;
  x: number;
  y: number;
  radius: number;
  name: string;
  color: number;
  founded: boolean;
  population: number;
  /** what the town makes less what it uses per good, worst first, at most 3 (`overviewBalance`) */
  balance: { id: string; net: number }[];
}

/** How many goods a town's label shows. */
const BALANCE_MAX = 3;

/**
 * A town's balance rows (worst deficit first, as `townBalance` gives them) as the overview carries
 * them: the three worst, each net as the town panel prints it, the two sides rounded first.
 */
export function overviewBalance(
  rows: { id: string; made: number; used: number }[],
): { id: string; net: number }[] {
  return rows
    .slice(0, BALANCE_MAX)
    .map((r) => ({ id: r.id, net: Math.round(r.made) - Math.round(r.used) }));
}

/** One good on a town's label: its icon, the signed net beside it, and the tone of both. */
export interface BalanceChip {
  id: string;
  text: string;
  tone: 'bad' | 'good' | 'dim';
}
export function balanceChips(balance: { id: string; net: number }[]): BalanceChip[] {
  return balance.map((r) => ({
    id: r.id,
    text: r.net > 0 ? `+${r.net}` : String(r.net),
    tone: r.net < 0 ? 'bad' : r.net > 0 ? 'good' : 'dim',
  }));
}
export interface OverviewTrain {
  id: number;
  x: number;
  y: number;
  name: string;
  heading: number;
  /** atlas frame of the leading locomotive facing its direction of travel */
  frame?: string;
  /** the frame shows the mirrored heading: draw it flipped */
  flip?: boolean;
}
export interface OverviewMarker {
  x: number;
  y: number;
  kind: 'info' | 'warn' | 'bad';
}
/** A `spotted` landmark: the tile at the centre of its footprint, which gets a `?`. */
export interface OverviewLandmark {
  x: number;
  y: number;
}
export interface OverviewContract {
  id: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** 0..1 fraction of deadline remaining */
  remaining: number;
  label: string;
}
export interface OverviewSource {
  trackTiles(): Iterable<{ x: number; y: number; links: [number, number][] }>;
  stations(): OverviewStation[];
  trains(): OverviewTrain[];
  contracts(): OverviewContract[];
  markers(): OverviewMarker[];
  towns(): OverviewTown[];
  /** the spotted landmarks; a source without landmarks leaves it out */
  landmarks?(): OverviewLandmark[];
}

const FLAT_COLORS: Record<number, string> = {
  [Terrain.Grass]: '#4e6339',
  [Terrain.Forest]: '#38492b',
  [Terrain.Hill]: css([132, 116, 80]),
  [Terrain.Water]: css([62, 110, 120]),
  [Terrain.Rock]: css([120, 116, 106]),
  [Terrain.Sand]: css([198, 180, 136]),
  [Terrain.Mountain]: css([134, 130, 122]),
  [Terrain.Ice]: css([188, 203, 208]),
};

/** Flat top-down schematic of the whole map (the "strategic" layer). */
export class OverviewRenderer {
  readonly root = new Container();
  private terrain: Sprite;
  private regionLayer = new Graphics();
  private regionLabels = new Container();
  /** the price tags among the labels: the town names stand there too and outlive a rebuild */
  private priceTags: Text[] = [];
  private trackG = new Graphics();
  private contractG = new Graphics();
  private stationLayer = new Container();
  private trainLayer = new Container();
  private stationNodes = new Map<number, Container>();
  private trainNodes = new Map<number, Container>();
  private contractLabels = new Map<number, Text>();
  private powerG = new Graphics();
  private pathG = new Graphics();
  private markerG = new Graphics();
  /** The `?` glyphs over spotted landmarks, one text kept per mark and shown or hidden. */
  private landmarkMarks = new Container();
  private townG = new Graphics();
  /** What each Graphics drew from, so a frame whose inputs did not change draws nothing again. */
  private readonly drawn = new WeakMap<Graphics, unknown[]>();
  private readonly sig: unknown[] = [];
  private townLabels = new Map<number, Text>();
  /** the balance under each town's name, rebuilt only when what it shows changes */
  private townBadges = new Container();
  private badgeNodes = new Map<number, { node: Container; sig: string; w: number; h: number }>();
  /** Running situations with a place; the game sets it, `refresh` shows a marker for each. */
  situations: readonly BadgeAt[] = [];
  private situationMarkers = new SituationMarkers((x, y) => ({
    x: (x + 0.5) * OV_UNIT,
    y: (y + 0.5) * OV_UNIT,
  }));
  /** atlas for locomotive icons (optional; arrows without it) */
  atlas: { has(k: string): boolean; get(k: string): { texture: Texture } } | null = null;
  /** a good's short name, shown in place of an icon the atlas lacks; set by the game */
  goodName: (id: string) => string = (id) => id;
  /** tiles to highlight (a hovered train's predicted path), outermost leg first */
  highlight: { x: number; y: number }[][] = [];
  /** Set by the game: the tile currently hovered in overview space. */
  hover: { kind: 'station' | 'train'; id: number } | null = null;

  constructor(
    readonly map: GameMap,
    readonly regions: RegionState,
    private readonly source: OverviewSource,
  ) {
    this.terrain = new Sprite(this.buildTerrainTexture());
    this.terrain.scale.set(OV_UNIT);
    this.root.addChild(
      this.terrain,
      this.regionLayer,
      this.townG,
      this.powerG,
      this.trackG,
      this.pathG,
      this.contractG,
      this.stationLayer,
      this.trainLayer,
      this.markerG,
      this.townBadges,
      this.landmarkMarks,
      this.situationMarkers.layer,
      this.regionLabels,
    );
    this.rebuildRegions();
  }

  private buildTerrainTexture(): Texture {
    const c = document.createElement('canvas');
    c.width = this.map.w;
    c.height = this.map.h;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < this.map.h; y++)
      for (let x = 0; x < this.map.w; x++) {
        ctx.fillStyle = biomeShade(
          FLAT_COLORS[this.map.terrain[y * this.map.w + x]],
          this.map.biome[y * this.map.w + x],
          this.map.terrain[y * this.map.w + x],
        );
        ctx.fillRect(x, y, 1, 1);
      }
    return new Texture({ source: new ImageSource({ resource: c, scaleMode: 'linear' }) });
  }

  /** Re-render the flat terrain texture after the map changed under us. */
  rebuildTerrain() {
    this.terrain.texture = this.buildTerrainTexture();
  }
  /** Local-space rectangle of every revealed chunk (what the view should fit). */
  bounds() {
    const b = this.regions.revealedBounds();
    return { x: b.x * OV_UNIT, y: b.y * OV_UNIT, w: b.w * OV_UNIT, h: b.h * OV_UNIT };
  }

  rebuildRegions() {
    this.regionLayer.clear();
    for (const t of this.priceTags) t.destroy();
    this.priceTags = [];
    const rs = this.map.regionSize * OV_UNIT;
    for (let i = 0; i < this.regions.unlocked.length; i++) {
      const r = this.regions.regionRect(i);
      const x = r.x * OV_UNIT;
      const y = r.y * OV_UNIT;
      if (!this.regions.isRevealed(i)) {
        this.regionLayer.rect(x, y, rs, rs).fill({ color: 0x0a0a0c });
        continue;
      }
      if (!this.regions.unlocked[i]) {
        this.regionLayer.rect(x, y, rs, rs).fill({ color: 0x06060a, alpha: 0.72 });
        const t = new Text({
          // one small price tag a chunk; the haloed text stays legible over the map's pixels
          text: STR.overview.price(this.regions.price(i)),
          style: {
            fontFamily: BODY_FONT,
            fontSize: 14,
            fontWeight: 'bold',
            fill: 0xd9d2bd,
            align: 'center',
            stroke: { color: 0x0a0e12, width: 4, join: 'round' },
          },
        });
        t.anchor.set(0.5);
        t.position.set(x + rs / 2, y + rs / 2);
        this.regionLabels.addChild(t);
        this.priceTags.push(t);
      }
      this.regionLayer.rect(x, y, rs, rs).stroke({ color: 0x2a2a2e, width: 2, alpha: 0.8 });
    }
  }

  /** Tint every electrified tile; called when poles or plants change. */
  rebuildPower(grid: { poweredTiles(): Iterable<{ x: number; y: number }> }) {
    this.powerG.clear();
    for (const t of grid.poweredTiles())
      this.powerG
        .rect(t.x * OV_UNIT, t.y * OV_UNIT, OV_UNIT, OV_UNIT)
        .fill({ color: 0x5ad0ff, alpha: 0.22 });
  }

  /** True, and remembered, when `sig` differs from what `g` was last drawn from. */
  private changed(g: Graphics, sig: readonly unknown[]): boolean {
    const last = this.drawn.get(g);
    if (last && last.length === sig.length && last.every((v, i) => v === sig[i])) return false;
    this.drawn.set(g, sig.slice());
    return true;
  }

  /** Redraw dynamic content. Cheap enough to run each frame while the overview is visible. */
  refresh() {
    const U = OV_UNIT;
    this.situationMarkers.sync(this.situations, this.root.scale.x || 1);
    // highlighted path of the hovered train
    const sig = this.sig;
    sig.length = 0;
    this.highlight.forEach((leg, li) => {
      sig.push(-1 - li);
      for (const t of leg) sig.push(t.x, t.y);
    });
    if (this.changed(this.pathG, sig)) {
      this.pathG.clear();
      this.highlight.forEach((leg, li) => {
        const col = li === 0 ? hex(PAL.cyan) : li === 1 ? hex(PAL.amber) : hex(PAL.white);
        for (const t of leg)
          this.pathG.rect(t.x * U + 1, t.y * U + 1, U - 2, U - 2).fill({ color: col, alpha: 0.55 });
      });
    }
    // track
    sig.length = 0;
    const trackTiles = [...this.source.trackTiles()];
    for (const t of trackTiles) {
      sig.push(t.x, t.y);
      for (const [a, b] of t.links) sig.push(a, b);
      sig.push(-1);
    }
    if (this.changed(this.trackG, sig)) {
      this.trackG.clear();
      for (const t of trackTiles) {
        const cx = (t.x + 0.5) * U;
        const cy = (t.y + 0.5) * U;
        for (const [a, b] of t.links) {
          const pa = edgePoint(a, U);
          const pb = edgePoint(b, U);
          this.trackG
            .moveTo(cx + pa.x, cy + pa.y)
            .lineTo(cx, cy)
            .lineTo(cx + pb.x, cy + pb.y);
        }
      }
      this.trackG.stroke({ color: hex(PAL.railLight), width: 2, alpha: 0.9 });
    }
    // stations
    const stations = this.source.stations();
    const seenS = new Set<number>();
    for (const s of stations) {
      seenS.add(s.id);
      let node = this.stationNodes.get(s.id);
      if (!node) {
        node = new Container();
        const g = new Graphics();
        g.label = 'g';
        const label = new Text({
          text: s.name,
          style: {
            fontFamily: BODY_FONT,
            fontSize: 11,
            fill: hex(PAL.white),
            stroke: { color: 0x0a0e12, width: 4, join: 'round' },
          },
        });
        label.label = 'label';
        label.anchor.set(0.5, 0);
        label.position.set(0, 8);
        node.addChild(g, label);
        node.eventMode = 'static';
        this.stationLayer.addChild(node);
        this.stationNodes.set(s.id, node);
      }
      node.position.set((s.x + 0.5) * U, (s.y + 0.5) * U);
      const g = node.getChildByLabel('g') as Graphics;
      const hovered = this.hover?.kind === 'station' && this.hover.id === s.id;
      const sk = this.sig;
      sk.length = 0;
      sk.push(hovered, s.kind ?? '', s.level, s.fill ?? -1, s.color ?? -1);
      if (this.changed(g, sk)) this.drawStation(g, s, hovered);
      (node.getChildByLabel('label') as Text).text = s.name;
    }
    for (const [id, n] of this.stationNodes)
      if (!seenS.has(id)) {
        n.destroy();
        this.stationNodes.delete(id);
      }
    // trains
    const trains = this.source.trains();
    const seenT = new Set<number>();
    for (const t of trains) {
      seenT.add(t.id);
      let node = this.trainNodes.get(t.id);
      if (!node) {
        node = new Container();
        const g = new Graphics();
        g.label = 'g';
        node.addChild(g);
        this.trainLayer.addChild(node);
        this.trainNodes.set(t.id, node);
      }
      node.position.set((t.x + 0.5) * U, (t.y + 0.5) * U);
      const hovered = this.hover?.kind === 'train' && this.hover.id === t.id;
      const g = node.getChildByLabel('g') as Graphics;
      const frame = t.frame && this.atlas?.has(t.frame) ? t.frame : null;
      const redraw = this.changed(g, [hovered, frame !== null]);
      if (redraw) g.clear();
      let icon = node.getChildByLabel('icon') as Sprite | null;
      if (frame) {
        node.rotation = 0;
        if (!icon) {
          icon = new Sprite();
          icon.label = 'icon';
          icon.anchor.set(0.5, 0.7);
          icon.scale.set(0.6);
          node.addChild(icon);
        }
        icon.texture = this.atlas!.get(frame).texture;
        icon.scale.set(t.flip ? -0.6 : 0.6, 0.6);
        icon.visible = true;
        if (redraw)
          g.circle(0, 2, 12).fill({
            color: hovered ? hex(PAL.white) : 0x000000,
            alpha: hovered ? 0.5 : 0.45,
          });
      } else {
        if (icon) icon.visible = false;
        node.rotation = t.heading;
        if (redraw) {
          g.poly([7, 0, -5, -4, -3, 0, -5, 4]).fill({
            color: hovered ? hex(PAL.white) : hex(PAL.amber),
          });
          g.poly([7, 0, -5, -4, -3, 0, -5, 4]).stroke({ color: 0x000000, width: 1 });
        }
      }
    }
    for (const [id, n] of this.trainNodes)
      if (!seenT.has(id)) {
        n.destroy();
        this.trainNodes.delete(id);
      }
    // towns: a tinted reach around each town station, dashed until founded
    const towns = this.source.towns();
    const tg = this.sig;
    tg.length = 0;
    for (const t of towns) tg.push(t.id, t.x, t.y, t.radius, t.color, t.founded);
    const townRedraw = this.changed(this.townG, tg);
    if (townRedraw) this.townG.clear();
    const seenTown = new Set<number>();
    for (const t of towns) {
      seenTown.add(t.id);
      const cx = (t.x + 0.5) * U;
      const cy = (t.y + 0.5) * U;
      const rad = (t.radius + 0.5) * U;
      if (!townRedraw) {
        // the rings and dashes are as they were
      } else if (t.founded) {
        this.townG.circle(cx, cy, rad).fill({ color: t.color, alpha: 0.13 });
        this.townG.circle(cx, cy, rad).stroke({ color: t.color, width: 1.5, alpha: 0.7 });
      } else {
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 12)
          this.townG
            .moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad)
            .lineTo(cx + Math.cos(a + Math.PI / 24) * rad, cy + Math.sin(a + Math.PI / 24) * rad)
            .stroke({ color: t.color, width: 1, alpha: 0.6 });
      }
      let label = this.townLabels.get(t.id);
      if (!label) {
        label = new Text({
          text: '',
          style: {
            fontFamily: TITLE_FONT,
            fontSize: 14,
            fill: 0xffffff,
            stroke: { color: 0x000000, width: 4 },
            letterSpacing: 1,
          },
        });
        label.anchor.set(0.5, 1);
        this.regionLabels.addChild(label);
        this.townLabels.set(t.id, label);
      }
      label.text = t.founded ? `${t.name} · ${t.population}` : t.name;
      label.style.fill = t.color;
      label.position.set(cx, cy - rad - 2);
      this.drawBalance(t, cx, cy - rad - 2);
    }
    for (const [id, l] of this.townLabels)
      if (!seenTown.has(id)) {
        l.destroy();
        this.townLabels.delete(id);
      }
    for (const [id, b] of this.badgeNodes)
      if (!seenTown.has(id)) {
        b.node.destroy({ children: true });
        this.badgeNodes.delete(id);
      }
    // notice markers
    const markers = this.source.markers();
    const mg = this.sig;
    mg.length = 0;
    for (const m of markers) mg.push(m.x, m.y, m.kind);
    const markerRedraw = this.changed(this.markerG, mg);
    if (markerRedraw) this.markerG.clear();
    for (const m of markerRedraw ? markers : []) {
      const mx = (m.x + 0.5) * U;
      const my = (m.y + 0.5) * U - 12;
      const col =
        m.kind === 'bad' ? hex(PAL.red) : m.kind === 'warn' ? hex(PAL.amber) : hex(PAL.cyan);
      this.markerG.circle(mx, my, 6).fill({ color: 0x000000, alpha: 0.7 });
      this.markerG.circle(mx, my, 4).fill({ color: col });
    }
    this.drawLandmarkMarks();
    // contracts
    const contracts: ReturnType<OverviewSource['contracts']> = [];
    const cg = this.sig;
    cg.length = 0;
    for (const c of contracts) cg.push(c.id, c.from.x, c.from.y, c.to.x, c.to.y, c.remaining);
    const contractRedraw = this.changed(this.contractG, cg);
    if (contractRedraw) this.contractG.clear();
    const seenC = new Set<number>();
    for (const c of contracts) {
      seenC.add(c.id);
      const ax = (c.from.x + 0.5) * U;
      const ay = (c.from.y + 0.5) * U;
      const bx = (c.to.x + 0.5) * U;
      const by = (c.to.y + 0.5) * U;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const sx = ax + nx * 10;
      const sy = ay + ny * 10;
      const ex = bx - nx * 12;
      const ey = by - ny * 12;
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      if (contractRedraw) {
        const urgent = c.remaining < 0.25;
        const col = urgent ? hex(PAL.red) : hex(PAL.amber);
        this.contractG.moveTo(sx, sy).lineTo(ex, ey).stroke({ color: col, width: 2, alpha: 0.85 });
        // arrow head
        this.contractG
          .poly([
            ex,
            ey,
            ex - nx * 8 + ny * 5,
            ey - ny * 8 - nx * 5,
            ex - nx * 8 - ny * 5,
            ey - ny * 8 + nx * 5,
          ])
          .fill({ color: col });
        // deadline ring at destination
        this.contractG.circle(mx, my, 9).fill({ color: 0x000000, alpha: 0.7 });
        this.contractG.circle(mx, my, 9).stroke({ color: 0x3a3a40, width: 2 });
        const start = -Math.PI / 2;
        this.contractG
          .moveTo(mx + 9 * Math.cos(start), my + 9 * Math.sin(start))
          .arc(mx, my, 9, start, start + Math.PI * 2 * Math.max(0.02, c.remaining))
          .stroke({ color: col, width: 2 });
      }
      let label = this.contractLabels.get(c.id);
      if (!label) {
        label = new Text({
          text: c.label,
          style: {
            fontFamily: BODY_FONT,
            fontSize: 10,
            fill: 0xd8cfb8,
            stroke: { color: 0x0a0e12, width: 4, join: 'round' },
          },
        });
        label.anchor.set(0.5, 0);
        this.contractG.parent!.addChild(label);
        this.contractLabels.set(c.id, label);
      }
      label.text = c.label;
      label.position.set(mx, my + 11);
    }
    for (const [id, l] of this.contractLabels)
      if (!seenC.has(id)) {
        l.destroy();
        this.contractLabels.delete(id);
      }
    this.resolveLabelOverlaps();
  }

  /** A station's disc (or a depot's square), its store ring for a warehouse. */
  private drawStation(g: Graphics, s: OverviewStation, hovered: boolean) {
    const U = OV_UNIT;
    g.clear();
    const r = 4 + s.level;
    const fillCol = hovered
      ? hex(PAL.amber)
      : s.kind === 'town' && s.color !== undefined
        ? s.color
        : hex(PAL.cyan);
    if (s.kind === 'depot') {
      // a depot: square, the size of its two tiles
      g.rect(-U + 1, -U + 1, 2 * U - 2, 2 * U - 2).fill({ color: 0x000000, alpha: 0.6 });
      g.rect(-U + 3, -U + 3, 2 * U - 6, 2 * U - 6).fill({ color: fillCol });
      g.rect(-U + 3, -U + 3, 2 * U - 6, 2 * U - 6).stroke({
        color: hovered ? hex(PAL.white) : hex(PAL.cyanDark),
        width: 1.5,
      });
    } else {
      g.circle(0, 0, r + 2).fill({ color: 0x000000, alpha: 0.6 });
      g.circle(0, 0, r).fill({ color: fillCol });
      g.circle(0, 0, r).stroke({
        color: hovered ? hex(PAL.white) : hex(PAL.cyanDark),
        width: 1.5,
      });
      if (s.kind === 'warehouse') {
        // store fill as a ring
        const f = Math.max(0, Math.min(1, s.fill ?? 0));
        const start = -Math.PI / 2;
        if (f > 0.01)
          g.moveTo(Math.cos(start) * (r + 3), Math.sin(start) * (r + 3))
            .arc(0, 0, r + 3, start, start + Math.PI * 2 * f)
            .stroke({ color: hex(PAL.amber), width: 2 });
      }
    }
  }

  /** A `?` over each spotted landmark in a revealed region, as the world shows it. */
  private drawLandmarkMarks() {
    const U = OV_UNIT;
    const marks = (this.source.landmarks?.() ?? []).filter((l) =>
      this.regions.isTileRevealed(Math.floor(l.x), Math.floor(l.y)),
    );
    marks.forEach((l, n) => {
      let t = this.landmarkMarks.children[n] as Text | undefined;
      if (!t) {
        t = new Text({
          text: '?',
          style: {
            fontFamily: TITLE_FONT,
            fontSize: 16,
            fontWeight: 'bold',
            fill: 0xf2d27a,
            stroke: { color: 0x000000, width: 4 },
          },
        });
        t.anchor.set(0.5);
        this.landmarkMarks.addChild(t);
      }
      t.visible = true;
      t.position.set((l.x + 0.5) * U, (l.y + 0.5) * U);
    });
    for (let n = marks.length; n < this.landmarkMarks.children.length; n++)
      this.landmarkMarks.children[n].visible = false;
  }

  /**
   * The town's balance as a strip of chips just under its name, in the UI's panel skin. It is
   * redrawn only when the chips change; every other frame it just follows the label.
   */
  private drawBalance(t: OverviewTown, x: number, y: number) {
    const chips = balanceChips(t.balance);
    const sig = chips.map((c) => `${c.id}${c.text}${c.tone}`).join(',');
    let entry = this.badgeNodes.get(t.id);
    if (!entry) {
      entry = { node: new Container(), sig: '', w: 0, h: 0 };
      this.townBadges.addChild(entry.node);
      this.badgeNodes.set(t.id, entry);
    }
    if (entry.sig !== sig) {
      entry.sig = sig;
      entry.node.removeChildren().forEach((c) => c.destroy({ children: true }));
      if (chips.length) {
        const badge = this.buildBadge(chips);
        entry.node.addChild(badge.box);
        entry.w = badge.w;
        entry.h = badge.h;
      } else {
        entry.w = entry.h = 0;
      }
    }
    entry.node.position.set(x, y + 3);
  }

  /** The chips side by side, centred on x = 0 and hanging from y = 0, with the size they take. */
  private buildBadge(chips: BalanceChip[]): { box: Container; w: number; h: number } {
    const box = new Container();
    const bg = new Graphics();
    const row = new Container();
    box.addChild(bg, row);
    const ICON = 12;
    const GAP = 6;
    const PAD_X = 5;
    const PAD_Y = 2;
    let x = 0;
    for (const c of chips) {
      const color = TONE[c.tone];
      const frame = `icons/${c.id}`;
      if (this.atlas?.has(frame)) {
        const icon = new Sprite(this.atlas.get(frame).texture);
        icon.width = ICON;
        icon.height = ICON;
        icon.position.set(x, 0);
        row.addChild(icon);
        x += ICON + 2;
      } else {
        // an icon the atlas lacks: the good's short name in its place
        const name = new Text({
          text: this.goodName(c.id),
          style: { fontFamily: BODY_FONT, fontSize: 10, fill: color },
        });
        name.position.set(x, 1);
        row.addChild(name);
        x += name.width + 2;
      }
      if (c.text) {
        const num = new Text({
          text: c.text,
          style: { fontFamily: BODY_FONT, fontSize: 11, fontWeight: 'bold', fill: color },
        });
        num.position.set(x, 0);
        row.addChild(num);
        x += num.width;
      }
      x += GAP;
    }
    const w = x - GAP + 2 * PAD_X;
    const h = ICON + 2 * PAD_Y;
    row.position.set(-w / 2 + PAD_X, PAD_Y);
    bg.roundRect(-w / 2, 0, w, h, 3).fill({ color: PANEL_FILL, alpha: 0.88 });
    bg.roundRect(-w / 2, 0, w, h, 3).stroke({ color: PANEL_EDGE, width: 1 });
    return { box, w, h };
  }

  /**
   * Push overlapping labels down so close stations and contracts stay readable. Runs on the
   * label set as laid out this frame; base positions are re-applied before each pass. A town's
   * name and its balance chips stay where they are and the others make room.
   */
  private resolveLabelOverlaps() {
    const entries: { t: Text; baseX: number; baseY: number; parentY: number }[] = [];
    for (const node of this.stationNodes.values()) {
      const t = node.getChildByLabel('label') as Text;
      entries.push({ t, baseX: node.x, baseY: node.y + 8, parentY: node.y });
    }
    for (const t of this.contractLabels.values())
      entries.push({ t, baseX: t.x, baseY: t.y, parentY: 0 });
    const fixed: LabelBox[] = [];
    for (const [id, l] of this.townLabels) {
      fixed.push({ x: l.x, y: l.y - l.height, w: l.width + 4, h: l.height + 1 });
      const b = this.badgeNodes.get(id);
      if (b && b.w) fixed.push({ x: b.node.x, y: b.node.y, w: b.w + 4, h: b.h + 1 });
    }
    const ys = settleLabels(
      fixed,
      entries.map((e) => ({ x: e.baseX, y: e.baseY, w: e.t.width + 4, h: e.t.height + 1 })),
      LABEL_GAP,
    );
    entries.forEach((e, i) => (e.t.y = ys[i] - e.parentY));
  }

  /** Overview-local point -> tile coords (fractional). */
  localToTile(lx: number, ly: number) {
    return { x: lx / OV_UNIT, y: ly / OV_UNIT };
  }

  /** The uid of the running situation whose marker is under an overview-local point, else null. */
  situationAt(lx: number, ly: number): number | null {
    return this.situationMarkers.hit(lx, ly);
  }

  /** Find the station or train under an overview-local point. */
  pick(lx: number, ly: number): { kind: 'station' | 'train'; id: number } | null {
    const U = OV_UNIT;
    let best: { kind: 'station' | 'train'; id: number; d: number } | null = null;
    for (const t of this.source.trains()) {
      const d = Math.hypot((t.x + 0.5) * U - lx, (t.y + 0.5) * U - ly);
      if (d < 9 && (!best || d < best.d)) best = { kind: 'train', id: t.id, d };
    }
    for (const s of this.source.stations()) {
      const d = Math.hypot((s.x + 0.5) * U - lx, (s.y + 0.5) * U - ly);
      if (d < 12 && (!best || d < best.d)) best = { kind: 'station', id: s.id, d };
    }
    return best ? { kind: best.kind, id: best.id } : null;
  }
}

function edgePoint(dir: number, U: number) {
  switch (dir) {
    case 0:
      return { x: 0, y: -U / 2 };
    case 1:
      return { x: U / 2, y: 0 };
    case 2:
      return { x: 0, y: U / 2 };
    default:
      return { x: -U / 2, y: 0 };
  }
}
