import { Mesh, MeshGeometry, type Sprite, type Texture } from 'pixi.js';
import type { Vec2 } from '../engine/iso';

/*
 * A picture drawn through an outline instead of its whole rectangle. What stands along a line lies
 * aslant in its rectangle, and most of that is clear: the outline leaves the clear corners out, so
 * that they are not drawn over one another a dozen deep. It also cuts a picture along a straight edge
 * (`cutSprite`) without a mask, which would be a draw of its own for every one.
 */

/** The rectangle of a picture: where its left top corner lies, and its size, world px. */
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** The convex outline round `points`, clockwise on the screen. */
export function hullOf(points: readonly Vec2[]): Vec2[] {
  const all = [...points].sort((a, b) => a.x - b.x || a.y - b.y),
    side = (list: readonly Vec2[]) => {
      const out: Vec2[] = [];
      for (const p of list) {
        while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
        out.push(p);
      }
      out.pop();
      return out;
    };
  return [...side(all), ...side(all.reverse())];
}

/** What of `outline`, of any shape, lies in the convex `hull`, whichever way round that is. */
export function clipped(outline: readonly Vec2[], hull: readonly Vec2[]): Vec2[] {
  const middle = {
    x: hull.reduce((n, p) => n + p.x, 0) / hull.length,
    y: hull.reduce((n, p) => n + p.y, 0) / hull.length,
  };
  let out = [...outline];
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length],
      inside = Math.sign(cross(a, b, middle)),
      from = out;
    out = [];
    from.forEach((q, k) => {
      const p = from[(k + from.length - 1) % from.length],
        dp = cross(a, b, p) * inside,
        dq = cross(a, b, q) * inside;
      if (dp < 0 !== dq < 0) {
        const t = dp / (dp - dq);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
      if (dq >= 0) out.push(q);
    });
  });
  return out;
}

/** What of `outline`, of any shape, lies in `frame`. */
export const within = (outline: readonly Vec2[], { x, y, w, h }: Frame): Vec2[] =>
  clipped(outline, [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]);

/** The triangles of a simple outline that need not be convex, as indices of its points. */
export function trianglesOf(outline: readonly Vec2[]): number[] {
  let area = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    area += p.x * q.y - q.x * p.y;
  });
  const left = outline.map((_, i) => i),
    out: number[] = [];
  if (area < 0) left.reverse();
  while (left.length > 2) {
    const n = left.length;
    let ear = left.findIndex((b, i) => {
      const a = left[(i + n - 1) % n],
        c = left[(i + 1) % n],
        [p, q, r] = [outline[a], outline[b], outline[c]];
      return (
        cross(p, q, r) > 1e-9 &&
        !left.some((k) => {
          if (k === a || k === b || k === c) return false;
          const o = outline[k];
          return cross(p, q, o) > 1e-9 && cross(q, r, o) > 1e-9 && cross(r, p, o) > 1e-9;
        })
      );
    });
    // a point in line with its neighbours holds no triangle
    const flat = ear < 0;
    if (flat) ear = 0;
    if (!flat) out.push(left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n]);
    left.splice(ear, 1);
  }
  return out;
}

/** The part of a picture that fills `frame` inside `outline`; null where there is none. */
export function cutGeometry(frame: Frame, outline: readonly Vec2[]): MeshGeometry | null {
  const shape = within(outline, frame),
    triangles = shape.length > 2 ? trianglesOf(shape) : [];
  if (!triangles.length) return null;
  return new MeshGeometry({
    positions: new Float32Array(shape.flatMap((p) => [p.x, p.y])),
    uvs: new Float32Array(
      shape.flatMap((p) => [(p.x - frame.x) / frame.w, (p.y - frame.y) / frame.h]),
    ),
    indices: new Uint32Array(triangles),
  });
}

/** A picture on `geometry` (`cutGeometry`) as something that stands in a layer. */
export function cutMesh(texture: Texture, geometry: MeshGeometry): Mesh {
  const mesh = new Mesh({ geometry, texture });
  mesh.cullable = true;
  return mesh;
}

/**
 * `sprite` as it shows inside `outline`, a place in its layer: a mesh in its place, with its depth,
 * and `sprite` is gone; null, and nothing in its place, where all of it lies outside.
 */
export function cutSprite(sprite: Sprite, outline: readonly Vec2[]): Mesh | null {
  const { texture, parent, position, scale, anchor, zIndex, alpha, visible, label, blendMode } =
      sprite,
    w = texture.width * scale.x,
    h = texture.height * scale.y,
    geometry = cutGeometry(
      { x: -anchor.x * w, y: -anchor.y * h, w, h },
      outline.map((p) => ({ x: p.x - position.x, y: p.y - position.y })),
    ),
    mesh = geometry && cutMesh(texture, geometry);
  if (mesh) {
    mesh.position.copyFrom(position);
    Object.assign(mesh, { zIndex, alpha, visible, label, blendMode });
    // its outline is its own
    mesh.once('destroyed', () => geometry.destroy());
    parent?.addChild(mesh);
  }
  sprite.destroy();
  return mesh;
}

/** A picture already drawn through an outline (`cutMesh`), as `cutSprite` has it for a whole one. */
export function cutAgain(mesh: Mesh<MeshGeometry>, outline: readonly Vec2[]): Mesh | null {
  const { positions, uvs } = mesh.geometry,
    { position, parent, zIndex, alpha, visible, label, blendMode, texture } = mesh,
    old = Array.from({ length: positions.length / 2 }, (_, i) => ({
      x: positions[i * 2],
      y: positions[i * 2 + 1],
      u: uvs[i * 2],
      v: uvs[i * 2 + 1],
    })),
    // the picture's frame, told from how its points lie in it
    side = (at: 'x' | 'y', share: 'u' | 'v') => {
      const [a, b] = [...old]
          .sort((p, q) => p[at] - q[at])
          .filter((_, i, all) => !i || i === all.length - 1),
        size = (b[at] - a[at]) / (b[share] - a[share]);
      return [a[at] - a[share] * size, size];
    },
    [[x, w], [y, h]] = [side('x', 'u'), side('y', 'v')],
    // its own outline is convex, the other need not be
    inner = clipped(
      outline.map((p) => ({ x: p.x - position.x, y: p.y - position.y })),
      old,
    ),
    geometry = inner.length > 2 ? cutGeometry({ x, y, w, h }, inner) : null,
    cut = geometry && cutMesh(texture, geometry);
  if (cut) {
    cut.position.copyFrom(position);
    Object.assign(cut, { zIndex, alpha, visible, label, blendMode });
    cut.once('destroyed', () => geometry.destroy());
    parent?.addChild(cut);
  }
  mesh.destroy();
  return cut;
}
