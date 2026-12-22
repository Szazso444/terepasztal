/**
 * Water streaks as geometry written in place. A `StreakBatch` is one mesh's worth of stroked
 * segments and filled quads in typed arrays that empty without being freed and only ever grow
 * (doubling), so a refresh allocates nothing and Pixi never re-triangulates a path (#559). Pure,
 * no Pixi: the owner uploads `positions` and `indices` after each fill.
 */

/** Vertices a stroked segment takes: two butt-cap corners at each end and a point beyond each. */
export const SEGMENT_VERTICES = 6;
/** Indices of a stroked segment: a quad and a triangle for each end. */
export const SEGMENT_INDICES = 12;
export const QUAD_VERTICES = 4;
export const QUAD_INDICES = 6;

export class StreakBatch {
  /** x, y pairs. Past `vertices` the values are stale and nothing indexes them. */
  positions: Float32Array;
  /** Triangles; past `indexCount` every index is 0 (degenerate), so a draw of the whole array shows only this fill. */
  indices: Uint32Array;
  /** Zeros, as long as `positions` (the mesh wants UVs). */
  uvs: Float32Array;
  vertices = 0;
  indexCount = 0;
  /** The indices that held something at the last `reset`, which the next fill must overwrite. */
  private previous = 0;
  /** Set when an array was replaced by a larger one; the owner clears it after handing them on. */
  grew = false;

  constructor(vertexCapacity = 64) {
    this.positions = new Float32Array(vertexCapacity * 2);
    this.uvs = new Float32Array(vertexCapacity * 2);
    this.indices = new Uint32Array(vertexCapacity * 3);
  }

  /** Starts a fill; the arrays are kept. */
  reset() {
    this.previous = Math.max(this.previous, this.indexCount);
    this.vertices = 0;
    this.indexCount = 0;
  }

  /** Zeroes the indices of the last fill this one did not reach; call once the fill is done. */
  finish() {
    if (this.previous > this.indexCount) this.indices.fill(0, this.indexCount, this.previous);
    this.touched = Math.max(this.indexCount, this.touched);
    this.previous = this.indexCount;
  }

  /**
   * How many indices the GPU copy has to take: as many as any fill has held, the stale tail zeroed.
   * Not only as many as the last fill: an empty batch hides its mesh, so its zeroes are not uploaded
   * and the GPU still holds the fill before it.
   */
  touched = 0;

  private room(vertices: number, indices: number) {
    const needV = (this.vertices + vertices) * 2;
    const needI = this.indexCount + indices;
    if (needV <= this.positions.length && needI <= this.indices.length) return;
    let cap = this.positions.length;
    while (cap < needV || cap * 1.5 < needI) cap *= 2;
    const positions = new Float32Array(cap);
    positions.set(this.positions.subarray(0, this.vertices * 2));
    const indices2 = new Uint32Array(cap * 1.5);
    indices2.set(this.indices.subarray(0, this.indexCount));
    this.positions = positions;
    this.indices = indices2;
    this.uvs = new Float32Array(cap);
    this.grew = true;
  }

  /**
   * A line from (x0, y0) to (x1, y1) of `width`: butt-capped body, each end finished with a point
   * half a width beyond it, which stands in for a round cap. A zero-length line lies along x.
   */
  segment(x0: number, y0: number, x1: number, y1: number, width: number) {
    this.room(SEGMENT_VERTICES, SEGMENT_INDICES);
    const half = width / 2;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const ux = len > 0 ? dx / len : 1;
    const uy = len > 0 ? dy / len : 0;
    const nx = -uy * half;
    const ny = ux * half;
    const ex = ux * half;
    const ey = uy * half;
    const p = this.positions;
    let o = this.vertices * 2;
    p[o++] = x0 - ex;
    p[o++] = y0 - ey;
    p[o++] = x0 + nx;
    p[o++] = y0 + ny;
    p[o++] = x0 - nx;
    p[o++] = y0 - ny;
    p[o++] = x1 + nx;
    p[o++] = y1 + ny;
    p[o++] = x1 - nx;
    p[o++] = y1 - ny;
    p[o++] = x1 + ex;
    p[o++] = y1 + ey;
    const v = this.vertices;
    const i = this.indices;
    let k = this.indexCount;
    // 0 tip, 1 and 2 the start's sides, 3 and 4 the end's sides, 5 tip
    i[k++] = v;
    i[k++] = v + 1;
    i[k++] = v + 2;
    i[k++] = v + 1;
    i[k++] = v + 3;
    i[k++] = v + 2;
    i[k++] = v + 3;
    i[k++] = v + 4;
    i[k++] = v + 2;
    i[k++] = v + 3;
    i[k++] = v + 5;
    i[k++] = v + 4;
    this.vertices += SEGMENT_VERTICES;
    this.indexCount = k;
  }

  /** A filled quad from its four corners in order. */
  quad(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
  ) {
    this.room(QUAD_VERTICES, QUAD_INDICES);
    const p = this.positions;
    let o = this.vertices * 2;
    p[o++] = x0;
    p[o++] = y0;
    p[o++] = x1;
    p[o++] = y1;
    p[o++] = x2;
    p[o++] = y2;
    p[o++] = x3;
    p[o++] = y3;
    const v = this.vertices;
    const i = this.indices;
    let k = this.indexCount;
    i[k++] = v;
    i[k++] = v + 1;
    i[k++] = v + 2;
    i[k++] = v;
    i[k++] = v + 2;
    i[k++] = v + 3;
    this.vertices += QUAD_VERTICES;
    this.indexCount = k;
  }
}
