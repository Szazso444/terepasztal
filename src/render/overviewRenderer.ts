import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { HALF_H, HALF_W, tileToWorld } from '../engine/iso';
import type { GameMap } from '../world/tiles';
import type { RegionState } from '../world/regions';
import { PAL, hex } from '../art/palette';
import { STR } from '../strings';
import {
  BODY_FONT,
  COUNTER,
  SEAL,
  SKIN,
  TITLE_FONT,
  TRAIN_TONE,
  drawPin,
  PIN,
  raiseOver,
  type LabelBox,
  drawPlate,
  drawSeal,
  fitSprite,
  halo,
  picture,
  priceTag,
  stackCounters,
  type Stack,
  type TrainTone,
} from './mapMarkers';
import type { BadgeAt } from './situationBadges';
import { SituationMarkers } from './situationMarkers';

/** A chip's colours, as the UI's. */
const TONE = { bad: SKIN.bad, good: SKIN.good, dim: SKIN.dim };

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
  /** the good it gives first, whose icon it wears */
  gives?: string;
}
export interface OverviewTown {
  id: number;
  /** the town's own station, which its banner stands for */
  station: number;
  x: number;
  y: number;
  radius: number;
  name: string;
  color: number;
  founded: boolean;
  population: number;
  /** hamlet, village, town or city, in the player's language */
  rank: string;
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
  /** atlas frame of the leading locomotive, side on */
  frame?: string;
  /** it runs to the left: draw the frame flipped */
  flip?: boolean;
  tone: TrainTone;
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
export interface OverviewSource {
  /**
   * the track; `over`: its first line passes over the second; `below`: it runs below the ground
   * under the tile
   */
  trackTiles(): Iterable<{
    x: number;
    y: number;
    links: [number, number][];
    over?: boolean;
    below?: boolean;
  }>;
  /** a number that moves when the track does, so the lines are drawn again only then */
  trackVersion(): number;
  stations(): OverviewStation[];
  trains(): OverviewTrain[];
  markers(): OverviewMarker[];
  towns(): OverviewTown[];
  /** the spotted landmarks; a source without landmarks leaves it out */
  landmarks?(): OverviewLandmark[];
  /** the money in hand, which a chunk's price is held against */
  money(): number;
}

/** What the glyph of a station without a good of its own shows. */
export type SignKind = 'depot' | 'warehouse' | 'station';
/** The painted pictures of the signs (tools/interface-icons.mjs), shown larger than a good's icon. */
const PICTURE = { good: 18, building: 25, town: 27 };

/** What the far view needs of the game's drawing. */
export interface OverviewPlaces {
  /** the ground under a tile point, in world pixels */
  ground(x: number, y: number): { x: number; y: number };
  /** the rail over a tile point, in world pixels */
  rail(x: number, y: number): { x: number; y: number };
}

/** The view the markers are laid out for: the world's own transform on screen. */
export interface OverviewView {
  zoom: number;
  /** where world (0, 0) is on screen */
  x: number;
  y: number;
  /** 0 in the field, 1 where the whole land shows (`Camera.farness`) */
  farness: number;
}

/** From `from` to `to` of `v`, 0 to 1, easing in and out. */
export function ramp(v: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Line widths on the ground, in world pixels, and the least each keeps on screen from far out. */
const RAIL_LINE = { casing: [15, 4.6], core: [7, 2.2] } as const;
const BORDER = { glow: [54, 14], casing: [16, 5], line: [7, 2.4] } as const;
/** The lines are drawn again whenever the zoom has moved by this ratio. */
const LINE_STEP = 1.15;
/** The side of a chunk a neighbour lies past: dx, dy, and the edge's two corners in chunk units. */
const SIDES = [
  [0, -1, 0, 0, 1, 0],
  [1, 0, 1, 0, 1, 1],
  [0, 1, 1, 1, 0, 1],
  [-1, 0, 0, 1, 0, 0],
] as const;
/** How much of its tile a dash of a line below the ground takes. */
const DASH = 0.6;
/** Half a step along each of the four links of a track piece. */
const EDGE = [
  [0, -0.5],
  [0.5, 0],
  [0, 0.5],
  [-0.5, 0],
] as const;

interface TrainNode {
  box: Container;
  /** the counter itself, `raised` over what stands under it, and the stem down to the train */
  body: Container;
  stem: Graphics;
  raised: number;
  plate: Graphics;
  icon: Sprite;
  count: Text;
  sig: string;
}
interface StationNode {
  box: Container;
  seal: Graphics;
  label: Text;
  sig: string;
}

/**
 * The far view: what comes over the world as the camera zooms out past the field, at the world's
 * own angle and place. The land's borders, the rails and the towns' reach lie on the ground and
 * shrink with it; the counters, seals and names stand over it at one size on screen. `root` takes
 * the world's transform, so its local pixels are world pixels.
 */
export class OverviewRenderer {
  readonly root = new Container();
  /** lies on the ground */
  private readonly flat = new Container();
  /** stands over it */
  private readonly signs = new Container();
  private regionG = new Graphics();
  private hoverG = new Graphics();
  private townG = new Graphics();
  private powerG = new Graphics();
  private trackCasing = new Graphics();
  private trackCore = new Graphics();
  private pathG = new Graphics();
  private priceLayer = new Container();
  private prices = new Map<number, { tag: Container; sig: string }>();
  private stationLayer = new Container();
  private townLayer = new Container();
  private trainLayer = new Container();
  /** the counters' stems, under every seal and banner they pass */
  private stemLayer = new Container();
  private noticeLayer = new Container();
  private landmarkMarks = new Container();
  private stationNodes = new Map<number, StationNode>();
  private trainNodes = new Map<number, TrainNode>();
  private stacks: Stack<OverviewTrain>[] = [];
  /** the signs of this frame a later one stands clear of, in screen pixels from the world's origin */
  private taken: LabelBox[] = [];
  /** the banners, by the town's own station */
  private townNodes = new Map<number, { box: Container; sig: string; w: number; h: number }>();
  /** Running situations with a place; the game sets it, `refresh` shows a marker for each. */
  situations: readonly BadgeAt[] = [];
  private situationMarkers = new SituationMarkers((x, y) => this.places.ground(x, y));
  /** atlas for the icons on the signs (optional; glyphs without it) */
  atlas: { has(k: string): boolean; get(k: string): { texture: Texture } } | null = null;
  /** a good's short name, shown in place of an icon the atlas lacks; set by the game */
  goodName: (id: string) => string = (id) => id;
  /** the drawn glyph of a station's seal, as SVG; set by the game */
  sign: (kind: SignKind) => string = () => '';
  /** tiles to highlight (a hovered train's predicted path), outermost leg first */
  highlight: { x: number; y: number }[][] = [];
  /** Set by the game: what the pointer is on. */
  hover: { kind: 'station' | 'train'; id: number } | null = null;
  /** Set by the game: the chunk for sale under the pointer, -1 for none. */
  hoverChunk = -1;
  /** Set by the game: the train picked, which leads its stack and wears a bright rim. */
  picked: number | null = null;
  private view: OverviewView = { zoom: 1, x: 0, y: 0, farness: 0 };
  private drawnTrack = -1;
  /** the zoom the ground's lines were drawn for, in `LINE_STEP`s */
  private lineStep = NaN;
  private drawnPath: unknown = null;
  /** the chunk the wash was drawn for, NaN when it has to be drawn or taken off again */
  private drawnHover = NaN;
  private drawnTowns = '';

  constructor(
    readonly map: GameMap,
    readonly regions: RegionState,
    private readonly source: OverviewSource,
    private readonly places: OverviewPlaces,
  ) {
    this.flat.addChild(
      this.regionG,
      this.hoverG,
      this.townG,
      this.powerG,
      this.trackCasing,
      this.trackCore,
      this.pathG,
    );
    this.signs.addChild(
      this.priceLayer,
      this.landmarkMarks,
      this.stemLayer,
      this.stationLayer,
      this.townLayer,
      this.trainLayer,
      this.noticeLayer,
      this.situationMarkers.layer,
    );
    this.root.addChild(this.flat, this.signs);
    this.rebuildRegions();
  }

  /** The land's borders: a bright line round what is owned, a faint one between chunks. */
  rebuildRegions() {
    const g = this.regionG.clear();
    const { regionsX, regionSize: n } = this.map;
    const { unlocked } = this.regions;
    const regionsY = Math.ceil(unlocked.length / regionsX);
    const corner = (x: number, y: number) => tileToWorld(x - 0.5, y - 0.5);
    const outer: [number, number, number, number][] = [];
    for (let i = 0; i < unlocked.length; i++) {
      if (!this.regions.isRevealed(i)) continue;
      const rx = i % regionsX;
      const ry = Math.floor(i / regionsX);
      for (const [dx, dy, ax, ay, bx, by] of SIDES) {
        const inside = rx + dx >= 0 && ry + dy >= 0 && rx + dx < regionsX && ry + dy < regionsY;
        const next = inside && unlocked[(ry + dy) * regionsX + rx + dx];
        const a = corner((rx + ax) * n, (ry + ay) * n);
        const b = corner((rx + bx) * n, (ry + by) * n);
        if (unlocked[i] && !next) outer.push([a.x, a.y, b.x, b.y]);
        // a line shared by two chunks is drawn once, from the one before it
        else if (dx + dy > 0 || !inside) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
    g.stroke({ color: SKIN.ink, width: this.wide([4, 1.2]), alpha: 0.28 });
    for (const [width, color, alpha] of [
      [this.wide(BORDER.glow), SKIN.gold, 0.1],
      [this.wide(BORDER.glow) / 2, SKIN.gold, 0.12],
      [this.wide(BORDER.casing), SKIN.dark, 0.75],
      [this.wide(BORDER.line), SKIN.gold, 1],
    ] as const) {
      for (const [ax, ay, bx, by] of outer) g.moveTo(ax, ay).lineTo(bx, by);
      g.stroke({ color, width, alpha, cap: 'round' });
    }
    this.drawnHover = NaN;
    this.drawnTrack = -1;
  }

  /** The ground moved: the rails drawn over it are laid again. */
  rebuildTerrain() {
    this.drawnTrack = -1;
    this.drawnPath = null;
  }

  /** Tint every electrified tile; called when poles or plants change. */
  rebuildPower(grid: { poweredTiles(): Iterable<{ x: number; y: number }> }) {
    this.powerG.clear();
    for (const t of grid.poweredTiles()) this.diamond(this.powerG, t.x, t.y, 1);
    this.powerG.fill({ color: 0x5ad0ff, alpha: 0.2 });
  }
  /** The outline of `n` x `n` tiles from (x, y), as the ground shows it. */
  private diamond(g: Graphics, x: number, y: number, n: number) {
    const p = tileToWorld(x, y);
    g.poly([
      p.x,
      p.y - HALF_H,
      p.x + n * HALF_W,
      p.y + (n - 1) * HALF_H,
      p.x,
      p.y + (2 * n - 1) * HALF_H,
      p.x - n * HALF_W,
      p.y + (n - 1) * HALF_H,
    ]);
  }

  /** Follow the world: run each frame while any of the far view shows. */
  refresh(view: OverviewView) {
    this.view = view;
    this.root.scale.set(view.zoom);
    this.root.position.set(view.x, view.y);
    // the lines on the ground come first, then the signs grow out of it
    this.flat.alpha = ramp(view.farness, 0, 0.6);
    this.signs.alpha = ramp(view.farness, 0.08, 0.45);
    const step = Math.round(Math.log(view.zoom) / Math.log(LINE_STEP));
    if (step !== this.lineStep) {
      this.lineStep = step;
      this.drawnTrack = -1;
      this.drawnPath = null;
      this.drawnTowns = '';
      this.rebuildRegions();
    }
    this.drawTrack();
    this.drawPath();
    this.drawChunks();
    this.taken = [];
    this.drawTowns();
    this.drawStations();
    this.drawNotices();
    this.drawTrains();
    this.drawLandmarkMarks();
    this.situationMarkers.sync(this.situations, view.zoom);
    this.settleNames();
  }
  /** A ground line's width in world pixels at this zoom. */
  private wide([world, screen]: readonly [number, number]) {
    return Math.max(world, screen / this.view.zoom);
  }
  /** Stands a sign over a world point: one size on screen, on a whole pixel so its text is sharp. */
  private stand(box: Container, p: { x: number; y: number }, size = 1) {
    const { zoom, x, y, farness } = this.view;
    box.scale.set((size * (0.75 + 0.25 * ramp(farness, 0.08, 0.45))) / zoom);
    box.position.set(
      (Math.round(p.x * zoom + x) - x) / zoom,
      (Math.round(p.y * zoom + y) - y) / zoom,
    );
  }

  /** A sign's box on screen where it stands now, `w` by `h` at full size with its foot on its place. */
  private boxOf(sign: Container, w: number, h: number): LabelBox {
    const { zoom } = this.view;
    const k = sign.scale.y * zoom;
    return { x: sign.x * zoom, y: sign.y * zoom - h * k, w: w * k, h: h * k };
  }

  /** The rails as a map's railway line, bends and all. */
  private drawTrack() {
    const version = this.source.trackVersion();
    if (version === this.drawnTrack) return;
    this.drawnTrack = version;
    const tiles = [...this.source.trackTiles()];
    for (const [g, color, width, alpha] of [
      [this.trackCasing, SKIN.dark, this.wide(RAIL_LINE.casing), 0.85],
      [this.trackCore, SKIN.paper, this.wide(RAIL_LINE.core), 1],
    ] as const) {
      g.clear();
      for (const t of tiles) {
        if (t.below) continue;
        const c = this.places.rail(t.x, t.y);
        for (const [a, b] of t.links) {
          const pa = this.places.rail(t.x + EDGE[a][0], t.y + EDGE[a][1]);
          const pb = this.places.rail(t.x + EDGE[b][0], t.y + EDGE[b][1]);
          g.moveTo(pa.x, pa.y).quadraticCurveTo(c.x, c.y, pb.x, pb.y);
        }
      }
      if (tiles.length) g.stroke({ color, width, alpha, cap: 'round', join: 'round' });
    }
    // a line below the ground is dashed
    const below = tiles.filter((t) => t.below);
    for (const [color, width] of [
      [SKIN.dark, this.wide(RAIL_LINE.casing)],
      [SKIN.paper, this.wide(RAIL_LINE.core)],
    ] as const) {
      for (const t of below)
        for (const [a, b] of t.links) {
          const c = this.places.rail(t.x, t.y),
            [pa, pb] = [a, b].map((d) => {
              const p = this.places.rail(t.x + EDGE[d][0], t.y + EDGE[d][1]);
              // short of the edge: the gap between two dashes
              return { x: c.x + (p.x - c.x) * DASH, y: c.y + (p.y - c.y) * DASH };
            });
          this.trackCore.moveTo(pa.x, pa.y).quadraticCurveTo(c.x, c.y, pb.x, pb.y);
        }
      if (below.length) this.trackCore.stroke({ color, width, cap: 'butt' });
    }
    // where one line passes over another the map breaks the lower one
    const over = tiles.filter((t) => t.over && t.links.length > 1);
    if (!over.length) return;
    for (const [color, width] of [
      [SKIN.dark, this.wide(RAIL_LINE.casing) * 1.6],
      [SKIN.paper, this.wide(RAIL_LINE.core)],
    ] as const) {
      for (const t of over) {
        const [a, b] = t.links[0],
          pa = this.places.rail(t.x + EDGE[a][0], t.y + EDGE[a][1]),
          pb = this.places.rail(t.x + EDGE[b][0], t.y + EDGE[b][1]);
        this.trackCore.moveTo(pa.x, pa.y).lineTo(pb.x, pb.y);
      }
      this.trackCore.stroke({ color, width, cap: 'butt' });
    }
  }
  /** The way of the train under the pointer, its next leg brightest. */
  private drawPath() {
    if (this.drawnPath === this.highlight) return;
    this.drawnPath = this.highlight;
    this.pathG.clear();
    const colors = [hex(PAL.cyan), hex(PAL.amber), hex(PAL.white)];
    this.highlight.forEach((leg, i) => {
      if (!leg.length) return;
      leg.forEach((t, n) => {
        const p = this.places.rail(t.x, t.y);
        if (n) this.pathG.lineTo(p.x, p.y);
        else this.pathG.moveTo(p.x, p.y);
      });
      this.pathG.stroke({
        color: colors[Math.min(i, colors.length - 1)],
        width: this.wide(RAIL_LINE.core) * 1.5,
        alpha: 0.95,
        cap: 'round',
        join: 'round',
      });
    });
  }

  /** The chunks for sale: a price on each, and a wash over the one under the pointer. */
  private drawChunks() {
    if (this.drawnHover !== this.hoverChunk) {
      this.drawnHover = this.hoverChunk;
      this.hoverG.clear();
      if (this.hoverChunk >= 0) {
        const r = this.regions.regionRect(this.hoverChunk);
        this.diamond(this.hoverG, r.x, r.y, r.w);
        this.hoverG
          .fill({ color: SKIN.gold, alpha: 0.22 })
          .stroke({ color: SKIN.gold, width: this.wide(BORDER.line), alpha: 0.9 });
      }
    }
    const money = this.source.money();
    const { unlocked } = this.regions;
    for (let i = 0; i < unlocked.length; i++) {
      const old = this.prices.get(i);
      if (unlocked[i] || !this.regions.isRevealed(i)) {
        if (old) {
          old.tag.destroy({ children: true });
          this.prices.delete(i);
        }
        continue;
      }
      const price = this.regions.price(i);
      const afford = money >= price;
      const sig = `${price}${afford}`;
      let tag = old?.tag;
      if (!tag || old!.sig !== sig) {
        tag?.destroy({ children: true });
        tag = priceTag(STR.overview.price(price), afford);
        this.priceLayer.addChild(tag);
        this.prices.set(i, { tag, sig });
      }
      const r = this.regions.regionRect(i);
      this.stand(tag, tileToWorld(r.x + (r.w - 1) / 2, r.y + (r.h - 1) / 2));
      tag.alpha = i === this.hoverChunk ? 1 : 0.9;
    }
  }

  /** Each town: its reach tinted on the ground, dashed until founded, and its name over it. */
  private drawTowns() {
    const towns = this.source.towns();
    const sig = towns.map((t) => `${t.x},${t.y},${t.radius},${t.color},${t.founded}`).join(';');
    if (sig !== this.drawnTowns) {
      this.drawnTowns = sig;
      const g = this.townG.clear();
      for (const t of towns) {
        const p = tileToWorld(t.x, t.y);
        // a circle on the ground, as the camera's angle shows it
        const rx = (t.radius + 0.5) * HALF_W * Math.SQRT2;
        const ry = (t.radius + 0.5) * HALF_H * Math.SQRT2;
        if (t.founded)
          g.ellipse(p.x, p.y, rx, ry)
            .fill({ color: t.color, alpha: 0.2 })
            .stroke({ color: t.color, width: this.wide([7, 2]), alpha: 0.85 });
        else {
          for (let a = 0; a < Math.PI * 2; a += Math.PI / 12)
            g.moveTo(p.x + Math.cos(a) * rx, p.y + Math.sin(a) * ry).lineTo(
              p.x + Math.cos(a + Math.PI / 24) * rx,
              p.y + Math.sin(a + Math.PI / 24) * ry,
            );
          g.stroke({ color: t.color, width: this.wide([6, 1.8]), alpha: 0.7 });
        }
      }
    }
    const seen = new Set<number>();
    for (const t of towns) {
      seen.add(t.station);
      const chips = balanceChips(t.balance);
      const key = [
        t.name,
        t.founded,
        t.population,
        t.rank,
        t.color,
        ...chips.map((c) => c.id + c.text),
      ];
      let node = this.townNodes.get(t.station);
      if (!node || node.sig !== key.join()) {
        node?.box.destroy({ children: true });
        const made = this.buildTown(t, chips);
        node = { ...made, sig: key.join() };
        this.townLayer.addChild(made.box);
        this.townNodes.set(t.station, node);
      }
      this.stand(node.box, this.places.ground(t.x, t.y));
      this.taken.push(this.boxOf(node.box, node.w, node.h));
    }
    for (const [id, n] of this.townNodes)
      if (!seen.has(id)) {
        n.box.destroy({ children: true });
        this.townNodes.delete(id);
      }
  }
  /** A town's banner: its colour, name and people, and under them what it is short of. */
  private buildTown(t: OverviewTown, chips: BalanceChip[]) {
    const box = new Container();
    const name = new Text({
      text: t.name,
      style: { fontFamily: TITLE_FONT, fontSize: 15, fontWeight: 'bold', fill: SKIN.ink },
    });
    const row: Container[] = [name];
    let w = name.width;
    const town = this.atlas?.has('signs/town') ? this.atlas.get('signs/town').texture : null;
    if (town) {
      const s = new Sprite(town);
      fitSprite(s, PICTURE.town / 2 - 3, 0, PICTURE.town, PICTURE.town);
      name.x = PICTURE.town + 1;
      w += PICTURE.town + 1;
      row.unshift(s);
    }
    if (t.founded) {
      const kind = new Text({
        text: t.rank,
        style: { fontFamily: BODY_FONT, fontSize: 11, fill: SKIN.paper },
      });
      kind.alpha = 0.75;
      kind.position.set(w + 8, 0);
      row.push(kind);
      w += 8 + kind.width;
      const people = this.good('population', 14);
      const n = new Text({
        text: String(t.population),
        style: { fontFamily: BODY_FONT, fontSize: 12, fill: SKIN.paper },
      });
      people.position.set(w + 14, 0);
      n.position.set(w + 24, 0);
      row.push(people, n);
      w += 24 + n.width;
    }
    const PLATE = { h: 24, lift: 12 };
    const plate = new Graphics();
    const full = Math.ceil(w) + 24;
    drawPlate(plate, full, PLATE.h, PLATE.lift, t.color);
    const mid = -PLATE.lift - PLATE.h / 2;
    plate.rect(-full / 2, -PLATE.lift - PLATE.h, 6, PLATE.h).fill({ color: t.color });
    for (const c of row) {
      if (c instanceof Text) c.anchor.set(0, 0.5);
      c.position.set(c.x - full / 2 + 14, mid);
    }
    box.addChild(plate, ...row);
    let h = PLATE.lift + PLATE.h;
    if (chips.length) {
      const badge = this.buildBadge(chips);
      badge.box.position.set(0, -h - badge.h - 3);
      box.addChildAt(badge.box, 0);
      h += badge.h + 3;
      return { box, w: Math.max(full, badge.w), h };
    }
    return { box, w: full, h };
  }
  /** A good's painted icon centred on (0, 0), or its short name where the atlas has none. */
  private good(id: string, size: number): Container {
    const frame = `icons/${id}`;
    if (this.atlas?.has(frame)) {
      const s = new Sprite(this.atlas.get(frame).texture);
      fitSprite(s, 0, 0, size, size);
      return s;
    }
    const t = new Text({
      text: this.goodName(id),
      style: { fontFamily: BODY_FONT, fontSize: 10, fill: SKIN.ink },
    });
    t.anchor.set(0.5);
    return t;
  }

  /** The chips side by side, centred on x = 0 and hanging from y = 0, with the size they take. */
  private buildBadge(chips: BalanceChip[]): { box: Container; w: number; h: number } {
    const box = new Container();
    const bg = new Graphics();
    const row = new Container();
    box.addChild(bg, row);
    const ICON = 15;
    const GAP = 7;
    const PAD_X = 6;
    const h = ICON + 5;
    let x = 0;
    for (const c of chips) {
      const icon = this.good(c.id, ICON);
      const iw = Math.max(ICON, icon.width);
      icon.position.set(x + iw / 2, h / 2);
      row.addChild(icon);
      x += iw + 3;
      const num = new Text({
        text: c.text,
        style: { fontFamily: BODY_FONT, fontSize: 11, fontWeight: 'bold', fill: TONE[c.tone] },
      });
      num.anchor.set(0, 0.5);
      num.position.set(x, h / 2);
      row.addChild(num);
      x += num.width + GAP;
    }
    const w = x - GAP + 2 * PAD_X;
    row.position.set(-w / 2 + PAD_X, 0);
    bg.roundRect(-w / 2, 0, w, h, 3)
      .fill({ color: SKIN.panel, alpha: 0.92 })
      .stroke({ color: SKIN.edge, width: 1 });
    return { box, w, h };
  }

  /** A seal over each station; a town's own station has its banner instead. */
  private drawStations() {
    const seen = new Set<number>();
    for (const s of this.source.stations()) {
      if (s.kind === 'town') continue;
      seen.add(s.id);
      let node = this.stationNodes.get(s.id);
      if (!node) {
        const label = new Text({
          text: s.name,
          style: {
            fontFamily: BODY_FONT,
            fontSize: 13,
            fontWeight: 'bold',
            fill: SKIN.ink,
            stroke: halo(),
          },
        });
        label.anchor.set(0.5, 0);
        const seal = new Graphics();
        const box = new Container();
        const kind = s.kind === 'depot' || s.kind === 'warehouse' ? s.kind : 'station';
        const good = kind === 'station' && s.gives ? `icons/${s.gives}` : null;
        const frame = good && this.atlas?.has(good) ? good : `signs/${kind}`;
        const texture = this.atlas?.has(frame) ? this.atlas.get(frame).texture : null;
        const size = !texture || frame === good ? PICTURE.good : PICTURE.building;
        const icon = picture(texture, this.sign(kind), size, '#2b3a2d');
        icon.position.set(0, -SEAL.lift - SEAL.r);
        box.addChild(seal, icon, label);
        this.stationLayer.addChild(box);
        node = { box, seal, label, sig: '' };
        this.stationNodes.set(s.id, node);
      }
      const hovered = this.hover?.kind === 'station' && this.hover.id === s.id;
      const fill = s.kind === 'warehouse' ? Math.round((s.fill ?? 0) * 40) / 40 : null;
      const sig = `${hovered}${fill}`;
      if (sig !== node.sig) {
        node.sig = sig;
        const ring = hovered ? SKIN.gold : s.kind === 'depot' ? 0x4f7f8a : SKIN.edge;
        drawSeal(node.seal.clear(), ring, hovered, fill);
      }
      if (node.label.text !== s.name) node.label.text = s.name;
      // from far out only the depots and the stores keep their size; the rest draw back
      const small = s.kind === 'other' && !hovered ? 1 - 0.4 * ramp(this.view.farness, 0.4, 1) : 1;
      this.stand(node.box, this.places.ground(s.x, s.y), small);
      node.box.zIndex = hovered ? 1e6 : s.x + s.y;
      this.taken.push(this.boxOf(node.box, 2 * SEAL.r, 2 * SEAL.r + SEAL.lift));
    }
    this.stationLayer.sortableChildren = true;
    for (const [id, n] of this.stationNodes)
      if (!seen.has(id)) {
        n.box.destroy({ children: true });
        this.stationNodes.delete(id);
      }
  }

  /** A counter over each train, or over each knot of trains with how many stand in it. */
  private drawTrains() {
    const { zoom } = this.view;
    const first = (t: OverviewTrain) =>
      t.id === this.picked || (this.hover?.kind === 'train' && this.hover.id === t.id) ? 0 : 1;
    const trains = this.source.trains().map((t) => ({ ...t, tile: { x: t.x, y: t.y } }));
    for (const t of trains) Object.assign(t, this.places.rail(t.x, t.y));
    trains.sort((a, b) => first(a) - first(b) || a.id - b.id);
    this.stacks = stackCounters(trains, {
      x: (COUNTER.w - 6) / zoom,
      y: (COUNTER.h - 4) / zoom,
    });
    const seen = new Set<number>();
    for (const s of this.stacks) {
      const t = s.lead;
      seen.add(t.id);
      let node = this.trainNodes.get(t.id);
      if (!node) {
        const count = new Text({
          text: '',
          style: { fontFamily: BODY_FONT, fontSize: 11, fontWeight: 'bold', fill: SKIN.dark },
        });
        count.anchor.set(0.5);
        const body = new Container();
        node = {
          box: new Container(),
          body,
          stem: new Graphics(),
          raised: -1,
          plate: new Graphics(),
          icon: new Sprite(),
          count,
          sig: '',
        };
        body.addChild(node.plate, node.icon, count);
        node.box.addChild(body);
        this.stemLayer.addChild(node.stem);
        this.trainLayer.addChild(node.box);
        this.trainNodes.set(t.id, node);
      }
      const picked = t.id === this.picked;
      const hovered = this.hover?.kind === 'train' && this.hover.id === t.id;
      const n = s.ids.length;
      const sig = [t.frame, t.flip, s.tone, picked, hovered, n].join();
      if (sig !== node.sig) {
        node.sig = sig;
        this.buildCounter(node, t, s.tone, n, picked || hovered);
      }
      this.stand(node.box, s, picked || hovered ? 1.15 : 1);
      node.stem.position.copyFrom(node.box.position);
      node.stem.scale.copyFrom(node.box.scale);
      this.raise(node, seen.size === 1 && node.raised < 0);
      node.box.zIndex = first(t) ? s.y : 1e6;
    }
    this.trainLayer.sortableChildren = true;
    for (const [id, n] of this.trainNodes)
      if (!seen.has(id)) {
        n.box.destroy({ children: true });
        n.stem.destroy();
        this.trainNodes.delete(id);
      }
  }
  /** Lifts a counter clear of the signs under it, a little a frame, so it glides over a station. */
  private raise(node: TrainNode, at = false) {
    const { w, h, lift } = COUNTER;
    const box = this.boxOf(node.box, w, h + lift);
    const k = node.box.scale.y * this.view.zoom;
    // its own pointer may stand in a seal: only the plate has to be clear
    const want = raiseOver(this.taken, { ...box, h: h * k }) / k;
    const was = Math.max(0, node.raised);
    const near = at || node.raised < 0 || Math.abs(want - was) < 0.6;
    const now = near ? want : was + (want - was) * 0.2;
    if (now !== node.raised) {
      node.raised = now;
      node.body.y = -now;
      node.stem.clear();
      if (now > 1) {
        node.stem
          .moveTo(0, 0)
          .lineTo(0, -now - 2)
          .stroke({ color: SKIN.dark, width: 4, alpha: 0.8 });
        node.stem
          .moveTo(0, 0)
          .lineTo(0, -now - 2)
          .stroke({ color: SKIN.edge, width: 1.6 });
      }
    }
    this.taken.push({ ...box, y: box.y - now * k, h: h * k });
  }
  private buildCounter(
    node: TrainNode,
    t: OverviewTrain,
    tone: TrainTone,
    n: number,
    bright: boolean,
  ) {
    const { w, h, lift } = COUNTER;
    const top = -lift - h;
    const g = node.plate.clear();
    // more plates behind the first one: a stack
    if (n > 1)
      g.roundRect(-w / 2 + 4, top - 5, w, h, 3)
        .fill({ color: SKIN.panel })
        .stroke({ color: SKIN.edge, width: 1.5 });
    drawPlate(g, w, h, lift, bright ? SKIN.gold : SKIN.edge);
    // lighter behind the engine, so a black one still reads
    g.roundRect(-w / 2 + 6, top + 2, w - 8, h - 4, 2).fill({ color: SKIN.paper, alpha: 0.88 });
    g.rect(-w / 2 + 1, top + 1, 4, h - 2).fill({ color: TRAIN_TONE[tone] });
    const frame = t.frame && this.atlas?.has(t.frame) ? this.atlas.get(t.frame).texture : null;
    node.icon.visible = !!frame;
    if (frame) {
      node.icon.texture = frame;
      // the picture is square and the engine in it wide: only its clear rows pass the plate's edge
      fitSprite(node.icon, 2.5, top + h / 2, w - 13, w - 13, t.flip);
    }
    node.count.visible = n > 1;
    if (n > 1) {
      node.count.text = String(n);
      node.count.position.set(w / 2 + 2, top - 1);
      const r = n > 9 ? 10 : 8;
      g.circle(w / 2 + 2, top - 1, r)
        .fill({ color: SKIN.gold })
        .stroke({ color: SKIN.dark, width: 1.5 });
    }
  }

  /** A pin over each pinned notice. */
  private drawNotices() {
    const list = this.source.markers();
    list.forEach((m, i) => {
      let g = this.noticeLayer.children[i] as Graphics | undefined;
      if (!g) this.noticeLayer.addChild((g = new Graphics()));
      const color = m.kind === 'bad' ? 0xc8442f : m.kind === 'warn' ? 0xd9902a : 0x3f8f9c;
      if (g.label !== m.kind) {
        g.label = m.kind;
        drawPin(g.clear(), color);
      }
      g.visible = true;
      const p = this.places.ground(m.x, m.y);
      this.stand(g, p);
      const box = this.boxOf(g, PIN.w, PIN.h);
      const up = raiseOver(this.taken, box);
      this.stand(g, { x: p.x, y: p.y - up / this.view.zoom });
      this.taken.push({ ...box, y: box.y - up });
    });
    for (let i = list.length; i < this.noticeLayer.children.length; i++)
      this.noticeLayer.children[i].visible = false;
  }

  /** A `?` over each spotted landmark in a revealed region, as the world shows it. */
  private drawLandmarkMarks() {
    const marks = (this.source.landmarks?.() ?? []).filter((l) =>
      this.regions.isTileRevealed(Math.floor(l.x), Math.floor(l.y)),
    );
    marks.forEach((l, n) => {
      let box = this.landmarkMarks.children[n];
      if (!box) {
        const g = new Graphics();
        drawSeal(g, SKIN.gold, false, null);
        const frame = 'signs/landmark';
        const tower = this.atlas?.has(frame) ? new Sprite(this.atlas.get(frame).texture) : null;
        if (tower) fitSprite(tower, 0, -SEAL.lift - SEAL.r, PICTURE.building, PICTURE.building);
        const t = new Text({
          text: '?',
          style: {
            fontFamily: TITLE_FONT,
            fontSize: tower ? 14 : 17,
            fontWeight: 'bold',
            fill: tower ? SKIN.gold : 0x6b4a14,
            ...(tower ? { stroke: halo() } : {}),
          },
        });
        t.anchor.set(0.5);
        t.position.set(
          tower ? SEAL.r - 2 : 0,
          tower ? -SEAL.lift - 2 * SEAL.r + 2 : -SEAL.lift - SEAL.r,
        );
        box = new Container();
        box.addChild(g, ...(tower ? [tower] : []), t);
        this.landmarkMarks.addChild(box);
      }
      box.visible = true;
      this.stand(box, this.places.ground(l.x, l.y));
    });
    for (let n = marks.length; n < this.landmarkMarks.children.length; n++)
      this.landmarkMarks.children[n].visible = false;
  }

  /**
   * The stations' names under their seals, in screen pixels. One that would lie on a town's banner,
   * a counter or another name moves down a little; one that would have to go further is left out,
   * so the farther the view, the fewer names it carries. The one under the pointer always shows.
   */
  private settleNames() {
    const { zoom } = this.view;
    const at = (c: Container) => ({ x: c.x * zoom, y: c.y * zoom });
    const fixed: LabelBox[] = [];
    for (const n of this.townNodes.values()) {
      const p = at(n.box);
      fixed.push({ x: p.x, y: p.y - n.h, w: n.w + 4, h: n.h + 2 });
    }
    for (const n of this.trainNodes.values()) {
      const p = at(n.box);
      fixed.push({
        x: p.x,
        y: p.y - n.raised - COUNTER.h - COUNTER.lift,
        w: COUNTER.w,
        h: COUNTER.h,
      });
    }
    const nodes = [...this.stationNodes.entries()];
    for (const [, n] of nodes) {
      const p = at(n.box);
      const k = n.box.scale.y * zoom;
      const h = (2 * SEAL.r + SEAL.lift) * k;
      fixed.push({ x: p.x, y: p.y - h, w: 2 * SEAL.r * k, h });
    }
    const boxes = nodes.map(([, n]) => {
      const p = at(n.box);
      return { x: p.x, y: p.y + 3, w: n.label.width + 6, h: n.label.height };
    });
    const ys = settleLabels(fixed, boxes);
    nodes.forEach(([id, n], i) => {
      const down = ys[i] - boxes[i].y;
      const hovered = this.hover?.kind === 'station' && this.hover.id === id;
      n.label.y = 3 + (down <= boxes[i].h ? down : 0);
      n.label.visible = hovered || down <= boxes[i].h;
    });
  }

  /** The uid of the running situation whose marker is under a world point, else null. */
  situationAt(wx: number, wy: number): number | null {
    return this.situationMarkers.hit(wx, wy);
  }

  /** The train or station whose sign is under a world point; the trains lie over the stations. */
  pick(wx: number, wy: number): { kind: 'station' | 'train'; id: number } | null {
    const { zoom } = this.view;
    const inside = (p: { x: number; y: number }, w: number, h: number, up = 0) =>
      Math.abs(wx - p.x) * zoom <= w / 2 &&
      (p.y - wy) * zoom <= h + up &&
      (wy - p.y) * zoom <= 4 - up;
    const over = this.stacks.filter((s) =>
      inside(s, COUNTER.w, COUNTER.h + COUNTER.lift, this.trainNodes.get(s.lead.id)?.raised ?? 0),
    );
    if (over.length) return { kind: 'train', id: over[0].lead.id };
    let best: { id: number; d: number } | null = null;
    for (const s of this.source.stations()) {
      const p = this.places.ground(s.x, s.y);
      const town = s.kind === 'town' ? this.townNodes.get(s.id) : undefined;
      const seal = { w: 2 * SEAL.r + 4, h: 2 * SEAL.r + SEAL.lift + 2 };
      if (!inside(town?.box ?? p, (town ?? seal).w, (town ?? seal).h)) continue;
      const d = Math.hypot(p.x - wx, p.y - wy);
      if (!best || d < best.d) best = { id: s.id, d };
    }
    return best ? { kind: 'station', id: best.id } : null;
  }
}
