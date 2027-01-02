/**
 * The shade a crown of a stand throws on the crowns behind it, which tells each from the next. It is laid only where
 * another crown really lies behind: over grass, snow or water it would be a dark line round the tree. The packer
 * (tools/land-sprites.mjs, `rimOf`) gives each such tree a picture of its shade in cells, and says how far its own
 * leaves close. Here the cells of a tree are kept that the crowns behind it fill.
 */
import { Mesh, MeshGeometry, type Sprite } from 'pixi.js';
import type { FrameInfo } from '../../engine/atlas';
import { dress, stripOf } from '../cutout';

/** World px to a side of a cell, and to a row of `solid`. */
const CELL = 8,
  ROW = 4;
/** A crown: where its foot is, world px, and how far its leaves close (`FrameInfo.solid`). */
export interface Crown {
  x: number;
  y: number;
  solid: readonly number[];
}
/** Whether the leaves of `c` cover world point (x, y). */
function covers(c: Crown, x: number, y: number) {
  const row = Math.floor((c.y - y) / ROW),
    at = Math.floor((x - c.x) / ROW);
  return row >= 0 && at >= c.solid[row * 2] && at < c.solid[row * 2 + 1];
}
/** Of the `cells` of a tree at (x, y) those which the crowns `behind` it fill, in the same pairs. */
export function shadedCells(
  x: number,
  y: number,
  cells: readonly number[],
  behind: readonly Crown[],
) {
  const out: number[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    const x0 = x + cells[i] * CELL,
      y0 = y + cells[i + 1] * CELL;
    if (
      [1, 4, 7].every((v) => [1, 4, 7].every((u) => behind.some((c) => covers(c, x0 + u, y0 + v))))
    )
      out.push(cells[i], cells[i + 1]);
  }
  return out;
}

/** Tiles round a tree whose crowns can lie behind it. */
const REACH = [-3, 2] as const;
/** The crowns of a map and the shade each has on it. */
export class CrownRims {
  private readonly of = new WeakMap<Sprite, { f: FrameInfo; rim: FrameInfo; has: string }>();
  private readonly stale = new Set<number>();
  constructor(
    private readonly w: number,
    private readonly h: number,
  ) {}
  /** `s` shows crown `f`, and `rim` is the picture of its shade. */
  add(s: Sprite, f: FrameInfo, rim: FrameInfo) {
    this.of.set(s, { f, rim, has: '' });
  }
  /** What stands on tile (x, y) has come, gone or moved: its shade and that on it are laid anew at the next `settle`. */
  touch(x: number, y: number) {
    for (let b = y - REACH[1]; b <= y - REACH[0]; b++)
      for (let a = x - REACH[1]; a <= x - REACH[0]; a++)
        if (a + b >= x + y && a >= 0 && b >= 0 && a < this.w && b < this.h)
          this.stale.add(b * this.w + a);
  }
  settle(at: (i: number) => readonly Sprite[] | undefined) {
    for (const i of this.stale) {
      const x = i % this.w,
        y = (i - x) / this.w;
      for (const s of at(i) ?? []) {
        const own = this.of.get(s);
        if (!own || !s.visible) continue;
        const behind: Crown[] = [];
        for (let b = Math.max(0, y + REACH[0]); b <= Math.min(this.h - 1, y + REACH[1]); b++)
          for (let a = Math.max(0, x + REACH[0]); a <= Math.min(this.w - 1, x + REACH[1]); a++) {
            if (a + b > x + y) continue;
            for (const o of at(b * this.w + a) ?? []) {
              const one = this.of.get(o);
              if (one && o !== s && o.visible && o.zIndex < s.zIndex)
                behind.push({ x: o.x, y: o.y, solid: one.rim.solid! });
            }
          }
        const cells = shadedCells(s.x, s.y, own.rim.cells!, behind),
          has = cells.join();
        if (has === own.has) continue;
        own.has = has;
        dress(s as unknown as Mesh, cells.length ? rimmed(own.f, own.rim, cells) : null);
      }
    }
    this.stale.clear();
  }
}
/** The tree `f` with the `cells` of its shade under it, in one piece. */
function rimmed(f: FrameInfo, rim: FrameInfo, cells: readonly number[]) {
  const tree = stripOf(f.cut ?? [0, 1], f.w, f.h, f.anchorX, f.anchorY),
    from = f.texture.frame,
    at = rim.texture.frame,
    // texels of the shade's picture to a cell, and where its foot lies on the page
    k = (at.width / rim.w) * (CELL / 2),
    fx = at.x + rim.anchorX * at.width,
    fy = at.y + rim.anchorY * at.height,
    positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < cells.length;) {
    // cells side by side go as one
    let n = 1;
    while (cells[i + n * 2 + 1] === cells[i + 1] && cells[i + n * 2] === cells[i] + n) n++;
    const v = positions.length / 2;
    for (const [a, b] of [
      [cells[i], cells[i + 1]],
      [cells[i] + n, cells[i + 1]],
      [cells[i], cells[i + 1] + 1],
      [cells[i] + n, cells[i + 1] + 1],
    ]) {
      positions.push(a * CELL, b * CELL);
      uvs.push((fx + a * k - from.x) / from.width, (fy + b * k - from.y) / from.height);
    }
    indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    i += n * 2;
  }
  const v = positions.length / 2,
    geometry = new MeshGeometry({
      positions: new Float32Array([...positions, ...tree.positions]),
      uvs: new Float32Array([...uvs, ...tree.uvs]),
      indices: new Uint32Array([...indices, ...Array.from(tree.indices, (n) => n + v)]),
    });
  geometry.batchMode = 'batch';
  return geometry;
}
