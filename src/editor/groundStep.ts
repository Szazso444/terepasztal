/**
 * The undo step of what the editor does to the ground: a brush stroke, a filled or a regenerated
 * map. The ground is kept tile by tile as it was and as it was left, and what came off it with the
 * building steps the history offers while it records.
 */
import { NO_LEVEL } from '../world/elevation';
import type { GameMap, PropInstance, Terrain } from '../world/tiles';
import type { Builder } from '../sim/build';
import type { CommandResult } from '../sim/commands';
import type { HistoryStep } from '../sim/history';
import type { Portal } from '../sim/underground';
import type { WorldRenderer } from '../render/worldRenderer';

interface TileShot {
  x: number;
  y: number;
  terrain: number;
  variant: number;
  biome: number;
  level: number;
  edit: Terrain | undefined;
  props: PropInstance[] | undefined;
  floor: number | undefined;
  cut: number | undefined;
  portals: Portal[];
  flat: boolean;
}
export interface Shot {
  seed: number;
  tiles: TileShot[];
}
export interface GroundWorld {
  map: GameMap;
  builder: Builder;
  world: WorldRenderer;
}

export function shoot(w: GroundWorld, tiles: readonly { x: number; y: number }[]): Shot {
  const { map, builder } = w,
    under = builder.underground;
  return {
    seed: map.seed,
    tiles: tiles.map(({ x, y }) => {
      const i = y * map.w + x;
      return {
        x,
        y,
        terrain: map.terrain[i],
        variant: map.variant[i],
        biome: map.biome[i],
        level: map.groundLevel?.[i] ?? NO_LEVEL,
        edit: builder.terrainEdits.get(i),
        props: map.props.get(i)?.map((p) => ({ ...p })),
        floor: under.floorAt(x, y),
        cut: under.cutAt(x, y),
        portals: under.portalsOf(x, y).map((p) => ({ ...p })),
        flat: w.world.isFlattened?.(x, y) ?? false,
      };
    }),
  };
}

/** Put the ground back as `shot` has it, and draw it again. */
export function restore(w: GroundWorld, shot: Shot) {
  const { map, builder, world } = w,
    under = builder.underground;
  map.seed = shot.seed;
  for (const t of shot.tiles) {
    const i = t.y * map.w + t.x;
    map.terrain[i] = t.terrain;
    map.variant[i] = t.variant;
    map.biome[i] = t.biome;
    if (t.level !== NO_LEVEL)
      (map.groundLevel ??= new Uint8Array(map.w * map.h).fill(NO_LEVEL))[i] = t.level;
    else if (map.groundLevel) map.groundLevel[i] = NO_LEVEL;
    if (t.edit === undefined) builder.terrainEdits.delete(i);
    else builder.terrainEdits.set(i, t.edit);
    if (t.props)
      map.props.set(
        i,
        t.props.map((p) => ({ ...p })),
      );
    else map.props.delete(i);
    if (t.floor !== undefined) under.dig(t.x, t.y, t.floor);
    else if (t.cut !== undefined) under.cut(t.x, t.y, t.cut);
    else under.fill(t.x, t.y);
  }
  // the portals last: filling a tile takes those that look out at it
  for (const t of shot.tiles) for (const p of t.portals) under.addPortal({ ...p });
  for (const t of shot.tiles) world.setFlattened(t.x, t.y, t.flat);
  const around = new Set<number>();
  for (const t of shot.tiles)
    for (let y = t.y - 1; y <= t.y + 1; y++)
      for (let x = t.x - 1; x <= t.x + 1; x++)
        if (x >= 0 && y >= 0 && x < map.w && y < map.h) around.add(y * map.w + x);
  for (const i of around) world.retile(i % map.w, Math.floor(i / map.w));
}

interface Part {
  before: Shot;
  after: Shot;
  /** what came off the ground, as the builder recorded it */
  built?: HistoryStep;
}

export class GroundStep implements HistoryStep {
  /** still taking parts: a stroke under way */
  open = true;
  private recording: { built?: HistoryStep } | null = null;
  private readonly parts: Part[] = [];
  constructor(
    private readonly w: GroundWorld,
    readonly label: string,
  ) {}

  /**
   * Run `change` over `tiles` as one part of the step. `act` records what it takes off the map,
   * which the history then offers back here (`absorb`).
   */
  part(
    tiles: readonly { x: number; y: number }[],
    act: (change: () => void) => void,
    change: () => void,
  ) {
    const before = shoot(this.w, tiles),
      record: { built?: HistoryStep } = {};
    this.recording = record;
    try {
      act(change);
    } finally {
      this.recording = null;
    }
    this.parts.push({ before, after: shoot(this.w, tiles), built: record.built });
  }

  absorb(next: HistoryStep) {
    if (!this.recording) return false;
    this.recording.built = next;
    return true;
  }

  // the parts go back last first, each on the ground it was left on; what was taken off the map is
  // put back before the ground under it, and taken off again before the ground changes
  undo(): CommandResult {
    this.open = false;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const did = this.parts[i].built?.undo();
      if (did && !did.ok) return did;
      restore(this.w, this.parts[i].before);
    }
    return { ok: true };
  }

  redo(): CommandResult {
    for (const part of this.parts) {
      const did = part.built?.redo();
      if (did && !did.ok) return did;
      restore(this.w, part.after);
    }
    return { ok: true };
  }
}
