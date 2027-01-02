import type { LandscapeMap } from '../landscapeModel';
import type { TerrainRelief } from '../terrainRelief';

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How long nothing may have been asked of the worker before it begins, ms, and the pause between two parts. */
const WAIT = 400,
  PAUSE = 20;
/** Tiles a part is wide, and how many parts there are. */
const SIDE = 4,
  PARTS = 8;

/**
 * Makes the painter ready for the red country before the camera comes there. The first chunk with cliffs
 * takes as long again as the next, once in the life of a worker: its tables are drawn up and the engine
 * compiles the code that paints it. So small pieces of the map's own cliffs are painted for no one, one
 * at a time while the worker is idle. A job that comes in between waits for one piece at the most.
 */
export class MesaReady {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private done = 0;
  /** ms all of it took, for the measurements */
  took = 0;

  /** The worker has finished a job. */
  rest(
    relief: TerrainRelief | undefined,
    map: LandscapeMap | undefined,
    paint: (area: Area) => Promise<void>,
  ) {
    clearTimeout(this.timer);
    if (this.done >= PARTS || !relief?.mesa || !relief.tiles || !map) return;
    const areas = cliffs(relief.tiles, relief.mesa, map.w, map.h),
      next = async () => {
        const area = areas[this.done++];
        if (!area) return;
        const from = performance.now();
        await paint(area);
        this.took += performance.now() - from;
        if (this.done < PARTS) this.timer = setTimeout(next, PAUSE);
      };
    if (areas.length) this.timer = setTimeout(next, WAIT);
  }
}

/** Places with a wall that looks at the camera, as far apart as the map has them. */
export function cliffs(tiles: Uint8Array, mesa: Uint8Array, w: number, h: number): Area[] {
  const all: Area[] = [];
  for (let y = 0; y + SIDE < h; y += SIDE)
    for (let x = 0; x + SIDE < w; x += SIDE) {
      let walls = 0;
      for (let b = y; b < y + SIDE; b++)
        for (let a = x; a < x + SIDE; a++) {
          const k = b * w + a;
          if (mesa[k] && mesa[k + w + 1] && tiles[k] > tiles[k + w + 1] + 1) walls++;
        }
      if (walls > 1) all.push({ x, y, w: SIDE, h: SIDE });
    }
  const step = Math.max(1, all.length / PARTS);
  return Array.from({ length: Math.min(PARTS, all.length) }, (_, n) => all[Math.floor(n * step)]);
}
