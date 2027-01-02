/**
 * A standing picture drawn along its own outline and not as a full rectangle. A tree is a wide crown
 * on a thin trunk: about half of its frame is clear, and the graphics card pays for clear texels as
 * for painted ones, tree over tree. The packer (tools/land-sprites.mjs) writes how far the paint
 * reaches left and right in a few bands from top to bottom (`cut`); the strip through them holds all of
 * the picture and leaves the empty corners out. It goes in the same batches as the sprites round it.
 *
 * Only a large picture is cut: a strip has four times the corners of a sprite, and the processor hands
 * every one of them over each frame. A tuft's clear corners cost less than that.
 */
import { Mesh, MeshGeometry, Sprite } from 'pixi.js';
import type { FrameInfo } from '../engine/atlas';

/** Clear area, world px, from which leaving it out is worth a strip. */
export const WORTH_CUTTING = 300;
/** The shape of each picture that is cut, null for one that is drawn as a sprite. */
const shapes = new WeakMap<object, MeshGeometry | null>();

/** World px of a picture `w` x `h` that the strip through the bands of `cut` leaves out. */
export function clearOf(cut: readonly number[], w: number, h: number) {
  const { positions } = stripOf(cut, 1, 1, 0, 0),
    bands = cut.length / 2;
  let drawn = 0;
  for (let j = 0; j <= bands; j++)
    drawn += ((positions[j * 4 + 2] - positions[j * 4]) * (j && j < bands ? 1 : 0.5)) / bands;
  return (1 - drawn) * w * h;
}

/** The strip through the bands of `cut` ([left, right] each, shares of the width): corners, texture places and triangles. */
export function stripOf(cut: readonly number[], w: number, h: number, ax: number, ay: number) {
  const bands = cut.length / 2,
    positions = new Float32Array((bands + 1) * 4),
    uvs = new Float32Array((bands + 1) * 4),
    indices = new Uint32Array(bands * 6);
  for (let j = 0; j <= bands; j++) {
    // at the line between two bands it is as wide as the wider of them
    const a = Math.max(0, j - 1),
      b = Math.min(bands - 1, j),
      v = j / bands;
    [Math.min(cut[a * 2], cut[b * 2]), Math.max(cut[a * 2 + 1], cut[b * 2 + 1])].forEach((u, q) => {
      const k = (j * 2 + q) * 2;
      uvs[k] = u;
      uvs[k + 1] = v;
      positions[k] = (u - ax) * w;
      positions[k + 1] = (v - ay) * h;
    });
    if (j < bands)
      indices.set(
        [0, 1, 2, 1, 3, 2].map((n) => n + j * 2),
        j * 6,
      );
  }
  return { positions, uvs, indices };
}

/** The picture `f` with its foot at (0, 0), as a sprite is anchored: cut out where that is worth it. */
export function standing(f: FrameInfo): Sprite {
  let geometry = shapes.get(f);
  if (geometry === undefined) {
    geometry =
      f.cut && clearOf(f.cut, f.w, f.h) >= WORTH_CUTTING
        ? new MeshGeometry(stripOf(f.cut, f.w, f.h, f.anchorX, f.anchorY))
        : null;
    shapes.set(f, geometry);
  }
  if (!geometry) {
    const s = new Sprite(f.texture);
    s.anchor.set(f.anchorX, f.anchorY);
    return s;
  }
  // what draws on it (sway, tint, fading, depth) asks for no more than a sprite and a mesh both have
  return new Mesh({ geometry, texture: f.texture }) as unknown as Sprite;
}
