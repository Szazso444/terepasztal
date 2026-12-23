import { Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { FrameInfo } from '../engine/atlas';
import { LEVEL_GRADE, bendPoint, type Bend } from './bodyPitch';

/** The points of a pitched picture: few enough that the renderer still batches it (100). */
const COLS = 11,
  ROWS = 9;
const BENT = new Uint32Array((COLS - 1) * (ROWS - 1) * 6);
for (let r = 0, o = 0; r < ROWS - 1; r++)
  for (let c = 0; c < COLS - 1; c++) {
    const a = r * COLS + c;
    BENT.set([a, a + 1, a + COLS + 1, a, a + COLS + 1, a + COLS], o);
    o += 6;
  }
const point = [0, 0];

/**
 * An anchored vehicle image. The historical class name is retained for callers; headings come from
 * rendered frames, never from bending the image. On level rail it is drawn intact: two triangles
 * share one diagonal and cannot overlap. Only a body pitched on a grade is bent (bodyPitch.ts),
 * over a net of points, as the solid body in the picture turns.
 */
export class SwingSprite extends Mesh<MeshGeometry> {
  private readonly flat: MeshGeometry;
  private bent: MeshGeometry | null = null;

  constructor(label?: string) {
    super({
      geometry: new MeshGeometry({
        positions: new Float32Array(8),
        uvs: new Float32Array(8),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      }),
      texture: Texture.EMPTY,
    });
    this.flat = this.geometry;
    this.cullable = true;
    if (label) this.label = label;
  }

  /**
   * Mirror around the ground anchor only when the atlas lacks the actual facing. `bend` pitches the
   * body in the picture.
   */
  show(frame: FrameInfo, flip: boolean, bend?: Bend) {
    this.texture = frame.texture;
    const ax = frame.anchorX * frame.w;
    const ay = frame.anchorY * frame.h;
    const left = flip ? ax - frame.w : -ax;
    const right = left + frame.w;
    const top = -ay;
    const bottom = frame.h - ay;
    if (bend && Math.abs(bend.grade) > LEVEL_GRADE) {
      this.showBent(left, top, frame.w, frame.h, flip, bend);
      return;
    }
    this.geometry = this.flat;
    const pos = this.geometry.positions;
    pos.set([left, top, right, top, right, bottom, left, bottom]);
    this.geometry.positions = pos;
    const uv = this.geometry.uvs;
    uv.set(flip ? [1, 0, 0, 0, 0, 1, 1, 1] : [0, 0, 1, 0, 1, 1, 0, 1]);
    this.geometry.uvs = uv;
  }

  private showBent(left: number, top: number, w: number, h: number, flip: boolean, bend: Bend) {
    this.bent ??= new MeshGeometry({
      positions: new Float32Array(COLS * ROWS * 2),
      uvs: new Float32Array(COLS * ROWS * 2),
      indices: BENT.slice(),
    });
    const pos = this.bent.positions,
      uv = this.bent.uvs;
    for (let r = 0, k = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++, k += 2) {
        const u = c / (COLS - 1),
          v = r / (ROWS - 1);
        bendPoint(left + u * w, top + v * h, bend, point);
        pos[k] = point[0];
        pos[k + 1] = point[1];
        uv[k] = flip ? 1 - u : u;
        uv[k + 1] = v;
      }
    this.bent.positions = pos;
    this.bent.uvs = uv;
    this.geometry = this.bent;
  }

  override destroy(options?: Parameters<Mesh<MeshGeometry>['destroy']>[0]) {
    const { flat, bent } = this;
    super.destroy(options);
    flat.destroy();
    bent?.destroy();
  }
}
