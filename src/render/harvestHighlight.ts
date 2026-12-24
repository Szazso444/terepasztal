import { Container, Graphics, Text } from 'pixi.js';
import { DIRS, DIR_DX, DIR_DY, HALF_H, HALF_W, type Dir } from '../engine/iso';
import type { Builder } from '../sim/build';
import {
  HARVEST_RADIUS,
  HarvestCells,
  harvestBreakdown,
  stationDef,
  type HarvestBreakdown,
  type Station,
} from '../sim/stations';
import type { GroundSpot, Territory } from '../sim/territory';
import { rules } from '../sim/rules';
import type { Season } from '../sim/weather';
import type { GameMap } from '../world/tiles';

/** A counted tile's fill: the UI's cyan (`--cyan` in src/ui/style.css). */
export const LIT_COLOR = 0x66ccd6;
/** How strongly a tile the station would claim is lit. */
export const LIT_ALPHA = 0.36;
/** Ground that belongs to another harvester: the fill, and the line round each territory. */
export const OWNED = { fill: 0xd9702a, alpha: 0.34, line: 0xf0a35a } as const;
/** A good free place: the mark on its tile, on the player's land and on land for sale. */
export const SPOT = { own: 0x66ccd6, buy: 0xf2c84b } as const;
/** The claim running over the tiles as a station is placed: seconds a tile step and a tile's glow. */
const WAVE_STEP = 0.07;
const WAVE_GLOW = 0.55;

/**
 * The hovered tile's outline: cream with no station tool in hand, amber with one on a tile where
 * the station can stand, red where it cannot.
 */
export const OUTLINE = { plain: 0xe4d5b5, fits: 0xe8aa48, refused: 0xe0675b } as const;

/** One lit tile and how strongly it is lit. */
export interface LitTile {
  x: number;
  y: number;
  alpha: number;
}

/** The tiles a harvest breakdown claims, in its order, each with its fill's alpha; none for null. */
export function litTiles(b: Pick<HarvestBreakdown, 'cells'> | null): LitTile[] {
  const out: LitTile[] = [];
  if (!b) return out;
  const c = b.cells;
  for (let i = 0; i < c.count; i++) out.push({ x: c.x[i], y: c.y[i], alpha: LIT_ALPHA });
  return out;
}

/** What the layer follows: the tool in hand, its turn and the selected station. */
export interface HarvestFocus {
  readonly tool: { readonly kind: string; readonly defId?: string };
  readonly rot: number;
  readonly selected: {
    readonly x: number;
    readonly y: number;
    readonly def: { readonly id: string };
  } | null;
}

type Tile = { readonly x: number; readonly y: number };

/** What the layer reads of the builder: who owns which ground, and where good ground is free. */
export interface GroundSource {
  readonly stations: readonly Station[];
  readonly territory: Pick<Territory, 'ownerAt' | 'takenFrom' | 'version'>;
  readonly harvestAt: Builder['harvestAt'];
  /** the best free places for a harvester of this kind */
  best(defId: string): readonly GroundSpot[];
  /** changes whenever `best` may */
  bestKey(): string;
}

const STRAIGHT = DIRS.filter((d) => (DIR_DX[d] === 0) !== (DIR_DY[d] === 0));

/**
 * The tiles a harvest station claims, lit on the map: one Graphics of flat diamonds, each on its
 * own tile's top face. With a harvester's tool in hand `land` shows, under them, the ground other
 * harvesters own, a line round each territory, and marks on the best free places with what a
 * station there would make a week. The station's own tile never counts,
 * so it is never lit. The layers lie over everything that stands, as trees hide the ground of a
 * forest, and over the night. They are drawn again only when what they show changes.
 */
export class HarvestHighlight {
  readonly layer = new Graphics();
  /** owned ground, the marks of good places and the claim running out, under `layer` */
  readonly land = new Container();
  private readonly owned = new Graphics();
  private readonly labels = new Container();
  private readonly wave = new Graphics();
  private readonly way = new Graphics();
  private wayShown: readonly { x: number; y: number }[] | null = null;
  /** set by the game; without it nothing is owned and no place is marked */
  ground: GroundSource | null = null;
  private landKey = '';
  private claim: { x: number; y: number; tiles: { x: number; y: number }[]; t: number } | null =
    null;
  /** The hovered tile's outline colour for the tool in hand, as `follow` last found it. */
  outline: number = OUTLINE.plain;
  /**
   * Whether a station of `defId` turned to `rot` may stand on (x, y), as the builder answers it.
   * Until the game sets it, nothing is lit while placing.
   */
  canStand: (x: number, y: number, defId: string, rot: number) => boolean = () => false;
  private readonly cells = new HarvestCells();
  /** the station kind whose harvest is lit, null while nothing is, and where and when */
  private litId: string | null = null;
  private litX = 0;
  private litY = 0;
  private litSeason: Season = 'spring';
  private litVersion = 0;

  constructor(
    private readonly map: GameMap,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
  ) {
    this.layer.label = 'harvest-highlight';
    this.layer.visible = false;
    this.land.label = 'territories';
    this.land.addChild(this.owned, this.way, this.labels, this.wave);
  }

  /** The diamond of a tile's top face, for `poly`. */
  private diamond(x: number, y: number) {
    const p = this.surface(x, y);
    return [p.x, p.y - HALF_H, p.x + HALF_W, p.y, p.x, p.y + HALF_H, p.x - HALF_W, p.y];
  }
  /** The side of a tile toward `d`, as a line on `g`. */
  private side(g: Graphics, x: number, y: number, d: Dir) {
    const c = this.diamond(x, y);
    // the corners up, right, down, left; the side toward +x is right to down, toward +y down to left
    const from = DIR_DX[d] > 0 ? 1 : DIR_DY[d] > 0 ? 2 : DIR_DX[d] < 0 ? 3 : 0;
    const to = (from + 1) % 4;
    g.moveTo(c[from * 2], c[from * 2 + 1]).lineTo(c[to * 2], c[to * 2 + 1]);
  }

  /** A station was placed: its claim runs out over its tiles, from the nearest to the farthest. */
  claimed(s: { x: number; y: number }) {
    const { ground } = this;
    if (!ground) return;
    const tiles: { x: number; y: number }[] = [];
    for (let y = s.y - HARVEST_RADIUS; y <= s.y + HARVEST_RADIUS; y++)
      for (let x = s.x - HARVEST_RADIUS; x <= s.x + HARVEST_RADIUS; x++) {
        const o = ground.territory.ownerAt(x, y);
        if (o && o.x === s.x && o.y === s.y) tiles.push({ x, y });
      }
    this.claim = { x: s.x, y: s.y, tiles, t: 0 };
  }

  /** The tiles of the track a click would lay to a marked place; none for null. */
  showWay(tiles: readonly { x: number; y: number }[] | null) {
    if (tiles === this.wayShown) return;
    this.wayShown = tiles;
    const g = this.way.clear();
    for (const t of tiles ?? [])
      g.poly(this.diamond(t.x, t.y)).fill({ color: SPOT.buy, alpha: 0.5 });
  }

  /** Move the running claim on; every frame, in real seconds. */
  frame(dt: number) {
    const c = this.claim;
    if (!c) return;
    c.t += dt;
    const g = this.wave.clear();
    let live = false;
    for (const t of c.tiles) {
      const age = c.t - WAVE_STEP * Math.hypot(t.x - c.x, t.y - c.y) * 2;
      if (age < WAVE_GLOW) live = true;
      if (age <= 0 || age >= WAVE_GLOW) continue;
      g.poly(this.diamond(t.x, t.y)).fill({
        color: LIT_COLOR,
        alpha: 0.85 * (1 - age / WAVE_GLOW),
      });
    }
    if (!live) this.claim = null;
  }

  /** The ground of the others and the good places, for a harvester's tool; nothing for null. */
  private showLand(defId: string | null, season: Season) {
    const src = this.ground;
    const key =
      defId === null || !src ? '' : [defId, season, src.territory.version, src.bestKey()].join();
    if (key === this.landKey) return;
    this.landKey = key;
    const g = this.owned.clear();
    for (const l of this.labels.removeChildren()) l.destroy();
    if (!src || defId === null) return;
    const want = stationDef(defId).terrain;
    for (const s of src.stations) {
      if (s.def.terrain !== want) continue;
      const mine = (x: number, y: number) => src.territory.ownerAt(x, y) === s;
      const tiles: { x: number; y: number }[] = [];
      for (let y = s.y - HARVEST_RADIUS; y <= s.y + HARVEST_RADIUS; y++)
        for (let x = s.x - HARVEST_RADIUS; x <= s.x + HARVEST_RADIUS; x++)
          if (mine(x, y)) tiles.push({ x, y });
      for (const t of tiles)
        g.poly(this.diamond(t.x, t.y)).fill({ color: OWNED.fill, alpha: OWNED.alpha });
      for (const t of tiles)
        for (const d of STRAIGHT)
          if (!mine(t.x + DIR_DX[d], t.y + DIR_DY[d])) this.side(g, t.x, t.y, d);
      g.stroke({ color: OWNED.line, width: 3, alpha: 0.95 });
      if (s.def.id !== defId) continue;
      // the square none of its kind may stand in
      const R = HARVEST_RADIUS;
      for (let i = -R; i <= R; i++)
        for (const d of STRAIGHT) {
          const along = DIR_DX[d] === 0;
          this.side(g, s.x + (along ? i : DIR_DX[d] * R), s.y + (along ? DIR_DY[d] * R : i), d);
        }
      g.stroke({ color: OWNED.line, width: 1.5, alpha: 0.6 });
    }
    for (const p of src.best(defId)) {
      const color = p.toBuy ? SPOT.buy : SPOT.own;
      g.poly(this.diamond(p.x, p.y)).fill({ color, alpha: 0.45 }).stroke({ color, width: 3 });
      const made = src.harvestAt(p.x, p.y, defId, 1, season, this.cells)?.perWeek ?? 0;
      const label = new Text({
        text: `${p.toBuy ? '$ ' : ''}+${Math.round(made)}`,
        style: {
          fontFamily: 'Georgia, serif',
          fontSize: 18,
          fontWeight: 'bold',
          fill: color,
          stroke: { color: 0x14210f, width: 5 },
        },
      });
      label.anchor.set(0.5, 1);
      const at = this.surface(p.x, p.y);
      label.position.set(at.x, at.y - HALF_H);
      this.labels.addChild(label);
    }
  }

  /**
   * Called every frame once the build controller has run. With a station tool in hand it lights
   * what that station would count on `placing` (the hovered tile unless something holds another)
   * where it can stand there, and nothing where it cannot; with any other tool or none, what the
   * selected station counts. The outline colour always follows `hover`, which is null while the
   * pointer is off the field.
   */
  follow(hover: Tile | null, focus: HarvestFocus, season: Season, placing: Tile | null = hover) {
    const { tool } = focus;
    const held = tool.kind === 'station' && tool.defId !== undefined ? tool.defId : null;
    this.showLand(held !== null && stationDef(held).terrain ? held : null, season);
    if (tool.kind === 'station' && tool.defId !== undefined) {
      const id = tool.defId;
      const fits = !!hover && this.canStand(hover.x, hover.y, id, focus.rot);
      this.outline = fits ? OUTLINE.fits : OUTLINE.refused;
      const lit =
        placing === hover ? fits : !!placing && this.canStand(placing.x, placing.y, id, focus.rot);
      if (lit && placing) this.light(placing.x, placing.y, id, season);
      else this.clear();
      return;
    }
    this.outline = OUTLINE.plain;
    const s = focus.selected;
    if (s) this.light(s.x, s.y, s.def.id, season);
    else this.clear();
  }

  /** Light what a `defId` on (x, y) counts; nothing is drawn when that is already lit. */
  light(x: number, y: number, defId: string, season: Season) {
    const version = this.ground?.territory.version ?? 0;
    if (
      this.litId === defId &&
      this.litX === x &&
      this.litY === y &&
      this.litSeason === season &&
      this.litVersion === version
    )
      return;
    this.litVersion = version;
    this.litId = defId;
    this.litX = x;
    this.litY = y;
    this.litSeason = season;
    this.draw();
  }

  /** Light nothing. */
  clear() {
    if (this.litId === null) return;
    this.litId = null;
    this.draw();
  }

  /** Draw the lit tiles again where their ground lies now, after the relief under them moved. */
  refresh() {
    if (this.litId !== null) this.draw();
    this.landKey = '-';
  }

  private draw() {
    const g = this.layer.clear();
    // which tiles count depends on neither the level nor the tuning, so level 1 stands for any
    const tiles = litTiles(
      this.litId === null
        ? null
        : harvestBreakdown(
            this.map,
            this.litX,
            this.litY,
            this.litId,
            1,
            this.litSeason,
            rules,
            this.cells,
            this.ground?.territory.takenFrom(this.litX, this.litY),
          ),
    );
    for (const t of tiles) {
      g.poly(this.diamond(t.x, t.y)).fill({ color: LIT_COLOR, alpha: t.alpha });
    }
    this.layer.visible = tiles.length > 0;
  }
}
