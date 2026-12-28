import { NO_LEVEL } from '../world/elevation';
import { Terrain, inBounds, type GameMap } from '../world/tiles';
import { levelAt } from '../world/elevation';
import { boreColumns } from '../world/track';
import { STR } from '../strings';
import { decorateProps } from '../world/mapgen';
import { hash2 } from '../engine/rng';
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { type LevelData, packBytes, saveLevel, EDITOR_DRAFT_KEY, newLevelId } from '../world/level';
import type { Builder } from '../sim/build';
import type { Commands } from '../sim/commands';
import type { WorldRenderer } from '../render/worldRenderer';
import { rules } from '../sim/rules';
import { buildingToLevel } from '../sim/buildings';

/**
 * Level editor state: terrain brush, level metadata, and conversion between the live world and
 * the stored level format. Building itself goes through the normal Builder in free mode.
 */
export class Editor {
  brushSize = 1;
  dirty = false;
  constructor(
    readonly map: GameMap,
    readonly builder: Builder,
    readonly world: WorldRenderer,
    public level: LevelData,
  ) {}

  /** fired when the ground itself changed, which no undo takes back */
  private onTerrain: (() => void) | null = null;

  /**
   * Record the editor's building, so it is undone as in play: every step, undone or redone too,
   * leaves the level unsaved. Painted ground is not undone, and ends the history.
   */
  follow(commands: Pick<Commands, 'recordsFree' | 'history'>) {
    commands.history.clear();
    commands.recordsFree = true;
    commands.history.onStep = () => (this.dirty = true);
    this.onTerrain = () => commands.history.clear();
  }

  /** Tiles covered by the brush around (x, y). */
  footprint(x: number, y: number): { x: number; y: number }[] {
    const r = this.brushSize - 1;
    const out: { x: number; y: number }[] = [];
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > r + (r > 1 ? 1 : 0)) continue;
        const tx = x + dx;
        const ty = y + dy;
        if (inBounds(this.map, tx, ty)) out.push({ x: tx, y: ty });
      }
    return out;
  }

  /** A painted tile is as the terrain makes it: no stored level, nothing dug. */
  private clearGround(x: number, y: number) {
    const plane = this.map.groundLevel,
      i = y * this.map.w + x,
      held = !!plane && plane[i] !== NO_LEVEL;
    if (plane) plane[i] = NO_LEVEL;
    this.builder.terrainEdits.delete(i);
    return this.builder.underground.fill(x, y) !== null || held;
  }

  /**
   * Why the brush may not paint `terrain` around (x, y), or null. A bridge or a tunnel is left as
   * it was built: no tile of one changes, and none of its levels may move with the ground beside
   * it, as Raise and Lower leave them.
   */
  paintRefusal(x: number, y: number, terrain: Terrain): string | null {
    const under = this.builder.bores.flatMap((b) => boreColumns(b).flat());
    if (!under.length) return null;
    const { w } = this.map,
      tiles = this.footprint(x, y),
      brushed = new Set(tiles.map((t) => t.y * w + t.x)),
      plane = this.map.groundLevel,
      // a painted tile is as the terrain makes it, so both planes change
      was = tiles.map((t) => {
        const i = t.y * w + t.x;
        return { i, terrain: this.map.terrain[i], level: plane?.[i] };
      }),
      changes = was.some((t) => t.terrain !== terrain || (plane && t.level !== NO_LEVEL));
    if (!changes) return null;
    if (under.some((t) => brushed.has(t.y * w + t.x))) return STR.editor.stretchHolds;
    const before = under.map((t) => levelAt(this.map, t.x, t.y)),
      // a ramp wants level ground beside it, as Raise and Lower leave it
      beside = tiles.filter((t) =>
        DIRS.some((d) => this.builder.track.get(t.x + DIR_DX[d], t.y + DIR_DY[d])?.bore === 'ramp'),
      ),
      stood = beside.map((t) => levelAt(this.map, t.x, t.y));
    for (const t of was) {
      this.map.terrain[t.i] = terrain;
      if (plane) plane[t.i] = NO_LEVEL;
    }
    const moved =
      under.some((t, n) => levelAt(this.map, t.x, t.y) !== before[n]) ||
      beside.some((t, n) => levelAt(this.map, t.x, t.y) !== stood[n]);
    for (const t of was) {
      this.map.terrain[t.i] = t.terrain;
      if (plane) plane[t.i] = t.level!;
    }
    return moved ? STR.editor.stretchHolds : null;
  }

  /**
   * Paint terrain under the brush; anything built on those tiles is removed first, and the stored
   * level and the dug state go with them. Nothing is done where `paintRefusal` refuses.
   */
  paint(x: number, y: number, terrain: Terrain) {
    if (this.paintRefusal(x, y, terrain)) return;
    const tiles = this.footprint(x, y);
    let changed = false;
    for (const t of tiles) {
      const i = t.y * this.map.w + t.x;
      if (this.map.terrain[i] === terrain) {
        if (this.clearGround(t.x, t.y)) changed = true;
        continue;
      }
      const st = this.builder.stationAt(t.x, t.y);
      if (st) this.builder.removeStation(st);
      if (this.builder.decorAt(t.x, t.y)) this.builder.removeDecor(t.x, t.y);
      // a bridge platform stands only bare: its road comes off, as its track does, before it
      this.builder.removeRoad(t.x, t.y);
      if (this.builder.track.has(t.x, t.y)) this.builder.removeTrack(t.x, t.y);
      if (this.builder.buildingAt(t.x, t.y)) this.builder.removeBuilding(t.x, t.y);
      this.clearGround(t.x, t.y);
      this.map.terrain[i] = terrain;
      this.map.variant[i] = Math.floor(hash2(t.x, t.y, this.map.seed + terrain) * 4);
      this.world.setFlattened(t.x, t.y, false);
      changed = true;
    }
    if (!changed) return;
    const xs = tiles.map((t) => t.x);
    const ys = tiles.map((t) => t.y);
    const rect = {
      x0: Math.min(...xs),
      y0: Math.min(...ys),
      x1: Math.max(...xs),
      y1: Math.max(...ys),
    };
    decorateProps(this.map, this.map.seed, rect);
    for (let ty = rect.y0; ty <= rect.y1; ty++)
      for (let tx = rect.x0; tx <= rect.x1; tx++) this.world.retile(tx, ty);
    this.dirty = true;
    this.onTerrain?.();
  }

  /** Fill the whole map with one terrain (clearing everything built). */
  fillAll(terrain: Terrain) {
    for (const s of [...this.builder.stations]) this.builder.removeStation(s);
    for (const d of [...this.builder.decor.values()]) this.builder.removeDecor(d.x, d.y);
    // a bridge platform stands only bare: its road and its track come off before it
    for (const r of this.builder.roads.list()) this.builder.removeRoad(r.x, r.y);
    // a stretch comes down whole, before the track under and beside it
    for (const b of [...this.builder.bores]) this.builder.removeBore(b.path[0][0], b.path[0][1]);
    for (const t of [...this.builder.track.tiles()]) this.builder.removeTrack(t.x, t.y);
    for (const b of [...this.builder.buildings.values()]) this.builder.removeBuilding(b.x, b.y);
    const { dug, cuts } = this.builder.underground.toJSON();
    for (const [x, y] of [...dug, ...cuts]) this.builder.underground.fill(x, y);
    this.map.groundLevel = undefined;
    this.builder.terrainEdits.clear();
    for (let i = 0; i < this.map.terrain.length; i++) {
      this.map.terrain[i] = terrain;
      this.map.variant[i] = Math.floor(
        hash2(i % this.map.w, Math.floor(i / this.map.w), this.map.seed + terrain) * 4,
      );
    }
    decorateProps(this.map, this.map.seed);
    for (let y = 0; y < this.map.h; y++)
      for (let x = 0; x < this.map.w; x++) {
        this.world.setFlattened(x, y, false);
        this.world.retile(x, y);
      }
    this.dirty = true;
    this.onTerrain?.();
  }

  /** Snapshot the live world into the level record. */
  collect(): LevelData {
    const l = this.level;
    l.w = this.map.w;
    l.h = this.map.h;
    l.seed = this.map.seed;
    l.terrain = packBytes(this.map.terrain);
    l.variant = packBytes(this.map.variant);
    l.biome = packBytes(this.map.biome);
    l.trackFormat = 2;
    // a stretch is saved whole, not piece by piece
    l.track = [...this.builder.track.anchors()]
      .filter((t) => !t.piece.bore)
      .map((t) => [t.x, t.y, t.piece.kind, t.piece.rot, t.piece.cls, t.piece.cls2]);
    // a level without a bridge or a tunnel keeps the shape it had before there were any
    const bores = this.builder.boresToJSON();
    if (bores.length) l.bores = bores;
    else delete l.bores;
    l.stations = this.builder.stations.map((s) => s.toLevel());
    l.decor = [...this.builder.decor.values()].map((d) => [d.x, d.y, d.id, d.rot]);
    l.buildings = [...this.builder.buildings.values()].map(buildingToLevel);
    l.updatedAt = Date.now();
    return l;
  }

  save(): boolean {
    const ok = saveLevel(this.collect());
    if (ok) {
      this.dirty = false;
      this.saveDraft();
    }
    return ok;
  }

  /** Copy the level under a new id and name. */
  saveAs(name: string): boolean {
    this.collect();
    this.level = { ...this.level, id: newLevelId(), name, createdAt: Date.now() };
    return this.save();
  }

  saveDraft() {
    try {
      sessionStorage.setItem(EDITOR_DRAFT_KEY, JSON.stringify(this.collect()));
    } catch {
      /* ignore */
    }
  }

  /** Default start block from the current rules. */
  static defaultStart(): LevelData['start'] {
    return {
      money: rules.startMoney,
      tier: 0,
    };
  }
}
