/**
 * A building or a car longer than a tile is one picture, and one picture has one depth: that of its
 * front tile, or of its middle. So what stood before its far end was cut off by its wall, and its
 * near end was painted under what stood behind it. Here such a picture is drawn in upright strips,
 * each at the depth of the ground it stands on.
 */
import { Rectangle, Sprite, Texture, type Container } from 'pixi.js';
import { HALF_W } from '../engine/iso';
import { seatOnLine, type Lines } from './lineDepth';
import { stoodInFor } from './chunkCull';
import type { Footprint } from './depthTies';
import { SwingSprite } from './swingSprite';

/** One tile's depth step in `depthKey`. */
const TILE_STEP = 100;

/** An upright strip of a picture. */
export interface Strip {
  /** its edges, world px to the right of the picture's corner or middle; the outer two are open */
  from: number;
  to: number;
  /** how far under the picture's own depth it sorts */
  under: number;
}
/** A strip of a vehicle: its middle is `along` tiles ahead of the body's, and it is `half` long. */
export interface BodyStrip extends Strip {
  along: number;
  half: number;
}

/**
 * The strips of a building on `foot`, from the left. The front tile's is a whole tile wide; each
 * tile further back along a side shows half of one beside it.
 */
export function stripsOf(foot: Footprint): Strip[] {
  const left = foot.x1 - foot.x0 - 1,
    right = foot.y1 - foot.y0 - 1,
    out: Strip[] = [];
  for (let k = left; k > 0; k--)
    out.push({ from: -(k + 1) * HALF_W, to: -k * HALF_W, under: k * TILE_STEP });
  out.push({ from: -HALF_W, to: HALF_W, under: 0 });
  for (let k = 1; k <= right; k++)
    out.push({ from: k * HALF_W, to: (k + 1) * HALF_W, under: k * TILE_STEP });
  out[0].from = -Infinity;
  out[out.length - 1].to = Infinity;
  return out;
}

/** The part of a picture `width` px wide a strip shows, as shares of its width; null: none of it. */
export function shareOfStrip(
  strip: Strip,
  /** the picture's left edge, world px to the right of the front corner */
  left: number,
  width: number,
): [number, number] | null {
  const a = Math.max(0, (strip.from - left) / width),
    b = Math.min(1, (strip.to - left) / width);
  return b > a ? [a, b] : null;
}

/** The longest piece of a vehicle drawn at one depth (tiles), and the narrowest strip (px). */
const PIECE = 0.8,
  NARROWEST = 12;

/**
 * The strips of a body `L` tiles long whose middle is at (x, y), heading `angle`, and which sorts at
 * `own` by itself; null when it is drawn whole there. Each lies over the guideway or the raised deck
 * under it and under the parapet before it (`lines`).
 */
export function bodyStrips(
  x: number,
  y: number,
  angle: number,
  L: number,
  own: number,
  lines: Lines,
): BodyStrip[] | null {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    // px to the right, and depth, for each tile along the body
    right = (cos - sin) * HALF_W,
    deeper = (cos + sin) * TILE_STEP,
    n = Math.max(
      1,
      Math.min(
        Math.ceil((L * Math.abs(cos + sin)) / PIECE),
        Math.floor((L * Math.abs(right)) / NARROWEST),
      ),
    ),
    half = L / n / 2,
    out: BodyStrip[] = [];
  for (let k = 0; k < n; k++) {
    // from the left of the screen to the right
    const along = (right < 0 ? -1 : 1) * ((k + 0.5) / n - 0.5) * L,
      natural = own + along * deeper,
      z = seatOnLine(x + along * cos, y + along * sin, angle, half, natural, lines),
      middle = along * right,
      reach = half * Math.abs(right);
    out.push({
      from: k ? middle - reach : -Infinity,
      to: k < n - 1 ? middle + reach : Infinity,
      under: own - z,
      along,
      half,
    });
  }
  return n === 1 && !out[0].under ? null : out;
}

/** The depth of what stands `along` tiles ahead of a body's middle and `reach` either way. */
export function depthOn(
  strips: readonly BodyStrip[] | null,
  own: number,
  along: number,
  reach: number,
): number {
  let z = -Infinity;
  for (const s of strips ?? [])
    if (Math.abs(s.along - along) < s.half + reach) z = Math.max(z, own - s.under);
  return z === -Infinity ? own : z;
}

/** A picture of the layer that can be drawn in strips. */
type Picture = Sprite | SwingSprite;

interface Sliced {
  strips: readonly Strip[];
  /** world px from the picture's place to where its strips are measured from */
  corner: number;
  parts: (Picture | null)[];
  /** what the parts were cut from */
  texture: Texture | null;
  anchor: number;
  scale: number;
}

/** Take a strip away; a sprite's texture is its own, a vehicle's strips share their picture's. */
function discard(part: Picture) {
  const { texture } = part;
  part.destroy();
  if (part instanceof Sprite && texture !== Texture.EMPTY) texture.destroy();
}

/** The slices of each layer, so that the renderers that draw into it can find them. */
export const layerSlices = new WeakMap<Container, Slices>();

const sameStrips = (a: readonly Strip[], b: readonly Strip[]) =>
  a.length === b.length && a.every((s, i) => s.from === b[i].from && s.to === b[i].to);

/** The pictures of a depth-sorted layer that are drawn in strips. */
export class Slices {
  private readonly owners = new Map<Picture, Sliced>();
  /** The lines that stand among the pictures of this layer; none until the world gives them. */
  lines: Lines = { stands: () => false, fenced: () => false };

  constructor(private readonly layer: Container) {
    layerSlices.set(layer, this);
  }

  /**
   * Draw `owner`, a picture in the layer that belongs to a building on `foot`, in strips; whole
   * when the building stands on one tile or has no footprint. The owner is moved, tinted and hidden
   * as ever: its strips follow it (`follow`).
   */
  set(owner: Sprite, foot: Footprint | undefined) {
    if (!foot || (foot.x1 - foot.x0 < 2 && foot.y1 - foot.y0 < 2)) return this.drop(owner);
    this.cutIn(owner, stripsOf(foot), (foot.x1 - foot.y1) * HALF_W - owner.position.x);
  }

  /**
   * Draw `owner`, a picture that belongs to a vehicle whose middle is at world px `x`, in the
   * vehicle's strips; whole without any. Called each frame, once the owner has its place.
   */
  carry(owner: Picture, x: number, strips: readonly BodyStrip[] | null) {
    if (!strips) return this.drop(owner);
    this.cutIn(owner, strips, x - owner.position.x);
  }

  private cutIn(owner: Picture, strips: readonly Strip[], corner: number) {
    const old = this.owners.get(owner);
    if (old && Math.abs(old.corner - corner) < 0.5 && sameStrips(old.strips, strips)) {
      // cut in the same places: only the depths moved
      old.strips = strips;
      return;
    }
    if (old && old.parts.length !== strips.length) {
      this.clear(old);
      old.parts = strips.map(() => null);
    }
    if (old) Object.assign(old, { strips, corner, texture: null });
    else {
      this.owners.set(owner, {
        strips,
        corner,
        parts: strips.map(() => null),
        texture: null,
        anchor: 0,
        scale: 0,
      });
      // its strips go with it at once: its picture may be given back before the next frame's `follow`
      owner.once('destroyed', this.gone, this);
    }
    stoodInFor.add(owner);
    owner.culled = true;
  }

  /** Draw `owner` whole again. */
  drop(owner: Picture) {
    const old = this.owners.get(owner);
    if (!old) return;
    this.clear(old);
    this.owners.delete(owner);
    owner.off('destroyed', this.gone, this);
    stoodInFor.delete(owner);
    owner.culled = false;
  }

  private gone(owner: Container) {
    const old = this.owners.get(owner as Picture);
    if (old) this.clear(old);
    this.owners.delete(owner as Picture);
  }

  /** `owner` was given another picture and its old one is given back: its strips change to it now. */
  redraw(owner: Sprite) {
    const old = this.owners.get(owner);
    if (old) this.cut(owner, old);
  }

  /** How far under `owner`'s depth its strip furthest back sorts; 0 when it is drawn whole. */
  depthUnder(owner: Picture): number {
    return Math.max(0, ...(this.owners.get(owner)?.strips.map((s) => s.under) ?? []));
  }

  /** The strips `owner` is drawn in now; none when it is drawn whole. */
  of(owner: Picture): readonly Picture[] {
    return this.owners.get(owner)?.parts.filter((p) => p !== null) ?? [];
  }

  /**
   * The depth for a light that sorts at `z` by itself and reaches `box` (world px): never between
   * two strips of a building, as its edge would show along the cut. Nearer the front one it goes
   * over the whole building, nearer the back one the building stands before it and hides it.
   */
  overCuts(z: number, box: { x0: number; y0: number; x1: number; y1: number }): number {
    // over one building it can come between the strips of the next
    for (let turn = 0; turn < 3; turn++) {
      const before: number = z;
      for (const [owner, { strips }] of this.owners) {
        if (!owner.visible || !(owner instanceof Sprite) || strips.length < 2) continue;
        let front = -Infinity,
          back = Infinity;
        for (const { under } of strips) {
          front = Math.max(front, owner.zIndex - under);
          back = Math.min(back, owner.zIndex - under);
        }
        if (z <= back || z >= front) continue;
        const { x, y } = owner.position,
          { width, height } = owner.texture.orig,
          wide = width * Math.abs(owner.scale.x),
          high = height * owner.scale.y,
          left = x - (owner.scale.x < 0 ? 1 - owner.anchor.x : owner.anchor.x) * wide,
          top = y - owner.anchor.y * high;
        if (left < box.x1 && left + wide > box.x0 && top < box.y1 && top + high > box.y0)
          z = z < (front + back) / 2 ? back - 0.5 : front + 0.5;
      }
      if (z === before) break;
    }
    return z;
  }

  private clear(sliced: Sliced) {
    for (const p of sliced.parts) if (p) discard(p);
  }

  /** Called every frame, once the owners have their place and colour: the strips take them. */
  follow() {
    for (const [owner, sliced] of this.owners) {
      const { alpha, visible, renderable, blendMode, tint, zIndex, rotation, mask } = owner;
      if (visible) {
        if (owner instanceof SwingSprite) this.cutBody(owner, sliced);
        else if (
          sliced.texture !== owner.texture ||
          sliced.anchor !== owner.anchor.x ||
          sliced.scale !== owner.scale.x
        )
          this.cut(owner, sliced);
      }
      for (let i = 0; i < sliced.parts.length; i++) {
        const p = sliced.parts[i];
        if (!p) continue;
        if (p.visible !== visible) p.visible = visible;
        if (p.renderable !== renderable) p.renderable = renderable;
        if (!visible) continue;
        const z = zIndex - sliced.strips[i].under;
        if (p.zIndex !== z) p.zIndex = z;
        p.position.copyFrom(owner.position);
        p.scale.copyFrom(owner.scale);
        p.skew.copyFrom(owner.skew);
        if (p.rotation !== rotation) p.rotation = rotation;
        if (p.alpha !== alpha) p.alpha = alpha;
        if (p.tint !== tint) p.tint = tint;
        if (p.blendMode !== blendMode) p.blendMode = blendMode;
        if (p.mask !== mask) p.mask = mask;
      }
    }
  }

  /** Cut a vehicle's picture: its strips share the texture and show their part of it. */
  private cutBody(owner: SwingSprite, sliced: Sliced) {
    const { left, width } = owner.across,
      none = owner.texture === Texture.EMPTY || !width;
    for (let i = 0; i < sliced.strips.length; i++) {
      const share = none ? null : shareOfStrip(sliced.strips[i], left - sliced.corner, width);
      let p = sliced.parts[i] as SwingSprite | null;
      if (!share) {
        p?.destroy();
        sliced.parts[i] = null;
        continue;
      }
      if (!p) p = sliced.parts[i] = this.layer.addChild(new SwingSprite('emissive'));
      p.showPart(owner, share[0], share[1]);
    }
  }

  /** Cut the owner's picture anew. */
  private cut(owner: Sprite, sliced: Sliced) {
    const { texture } = owner,
      mirrored = owner.scale.x < 0,
      width = texture.orig.width * Math.abs(owner.scale.x),
      left = -(mirrored ? 1 - owner.anchor.x : owner.anchor.x) * width - sliced.corner;
    sliced.texture = texture;
    sliced.anchor = owner.anchor.x;
    sliced.scale = owner.scale.x;
    sliced.strips.forEach((strip, i) => {
      const old = sliced.parts[i] as Sprite | null,
        share = texture === Texture.EMPTY ? null : shareOfStrip(strip, left, width);
      if (!share) {
        if (old) discard(old);
        sliced.parts[i] = null;
        return;
      }
      const [a, b] = mirrored ? [1 - share[1], 1 - share[0]] : share,
        { x, y, width: w, height: h } = texture.frame,
        part = new Texture({
          source: texture.source,
          frame: new Rectangle(x + a * w, y, (b - a) * w, h),
          // a picture finer than the world's pixels keeps its size
          orig: new Rectangle(0, 0, (b - a) * texture.orig.width, texture.orig.height),
        });
      let p = old;
      const was = p?.texture;
      if (!p) {
        // it takes its owner's colour with the night already in it, so the night leaves it alone
        p = new Sprite({ cullable: true, label: 'emissive' });
        this.layer.addChild(p);
        sliced.parts[i] = p;
      }
      p.texture = part;
      was?.destroy();
      p.anchor.set((owner.anchor.x - a) / (b - a), owner.anchor.y);
    });
  }
}
