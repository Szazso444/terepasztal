import type { Container } from 'pixi.js';

/** `base` multiplied by `color`, channel by channel (0xRRGGBB, rounded). */
export function multiplyTint(base: number, color: number): number {
  let out = 0;
  for (let shift = 0; shift <= 16; shift += 8)
    out |= Math.round((((base >> shift) & 255) * ((color >> shift) & 255)) / 255) << shift;
  return out;
}

/**
 * The tint of galvanised steel at `night` (0 day .. 1 deep night): the cool blue-grey the wires
 * have then, so it holds back a little of its red and no blue.
 */
export function steelNight(night: number): number {
  const r = Math.round(255 * (1 - 0.1 * night)),
    g = Math.round(255 * (1 - 0.04 * night));
  return (r << 16) | (g << 8) | 0xff;
}

/**
 * How much of the night's colour steel takes at `night`: it keeps a little of its own light, so
 * that brackets and bows do not sink into the dark grass.
 */
export function steelShare(night: number): number {
  return 1 - 0.3 * night;
}

/**
 * Set `object.tint` to `rgb` unless it shows that already. Pixi's setter converts the value through
 * its shared `Color` even when nothing changes, and that conversion makes garbage; reading `tint`
 * makes none (#559).
 */
export function writeTint(object: Container, rgb: number) {
  if (object.tint !== rgb) object.tint = rgb;
}

/** An object's own tint and the tint it shows, its own times the atmosphere's colour. */
interface Tinted {
  base: number;
  applied: number;
  /** how much of the atmosphere's colour it takes, 0..1 */
  share: number;
}

/** The part `share` of `color` over white: all of it at 1, none at 0. */
export function shareOf(color: number, share: number): number {
  if (share >= 1) return color;
  let out = 0;
  for (let shift = 0; shift <= 16; shift += 8)
    out |= Math.round(255 - (255 - ((color >> shift) & 255)) * Math.max(0, share)) << shift;
  return out;
}

/**
 * How many objects a call with an unchanged colour checks for a tint changed behind its back,
 * from where the last call stopped. Every object is checked again within a few seconds.
 */
const SWEEP = 128;

/**
 * The night and season colour over the objects of one depth-sorted layer (`WorldRenderer.objects`):
 * each object shows its own tint multiplied by the colour, except an emissive one (window lights),
 * which shines at its own. The work follows what changed rather than the whole layer each frame:
 * a new colour retints every object, an object added to the layer is tinted the moment it joins
 * (a frame draws whatever stands in the layer then, and a renderer may add to it after this
 * frame's `apply`), and an object given a new tint of its own through `tint` (or `setOwnTint`)
 * shows it at once. A tint set straight on an object (`object.tint = ...`) after it joined is
 * found by the next `apply` if the object is new, or else by a slow sweep, and taken as its own
 * from then on, as the full pass used to.
 */
export class AtmosphereTint {
  private color = 0xffffff;
  private tints = new WeakMap<Container, Tinted>();
  /** Objects added to the layer since the last `apply`, which looks at their tint again. */
  private added = new Set<Container>();
  private cursor = 0;

  constructor(readonly layer: Container) {
    layer.on('childAdded', (child: Container) => {
      this.added.add(child);
      this.retint(child);
    });
    atmospheres.set(layer, this);
  }

  /** The colour the objects are multiplied by now. */
  get current() {
    return this.color;
  }

  /**
   * Give `object` (a child of the layer) the tint `base` of its own, shown under the colour, or
   * under the part `share` of it. Without a `share` it keeps the one it has.
   */
  tint(object: Container, base: number, share?: number) {
    if (object.label === 'emissive') {
      writeTint(object, base);
      return;
    }
    const t = this.tints.get(object),
      part = share ?? t?.share ?? 1,
      applied = multiplyTint(base, shareOf(this.color, part));
    if (t) {
      t.base = base;
      t.applied = applied;
      t.share = part;
    } else this.tints.set(object, { base, applied, share: part });
    writeTint(object, applied);
  }

  /** What `tint` last gave `object`; undefined for one it never did. */
  own(object: Container): number | undefined {
    return this.tints.get(object)?.base;
  }

  /** Tint the layer's objects by `color` (0xRRGGBB); white leaves their own tints. */
  apply(color: number) {
    if (color !== this.color) {
      this.color = color;
      this.added.clear();
      for (const object of this.layer.children) this.retint(object);
      return;
    }
    if (this.added.size) {
      for (const object of this.added)
        if (object.parent === this.layer && !object.destroyed) this.retint(object);
      this.added.clear();
    }
    this.sweep();
  }

  /** Multiply `object`'s own tint by the colour; a tint it was given since is its own now. */
  private retint(object: Container) {
    if (object.label === 'emissive') return;
    const t = this.tints.get(object),
      base = t && object.tint === t.applied ? t.base : object.tint;
    this.tint(object, base);
  }

  /** Check the next few objects for a tint set on them straight; such a tint is their own now. */
  private sweep() {
    const children = this.layer.children,
      n = children.length;
    if (!n) return;
    if (this.cursor >= n) this.cursor = 0;
    const end = Math.min(n, this.cursor + SWEEP);
    for (let i = this.cursor; i < end; i++) {
      const object = children[i];
      if (object.label === 'emissive') continue;
      const t = this.tints.get(object);
      if (!t || object.tint !== t.applied) this.retint(object);
    }
    this.cursor = end;
  }
}

/** The atmosphere over each layer that has one, so the renderers drawing into it can find it. */
const atmospheres = new WeakMap<Container, AtmosphereTint>();

/** The tint `object` has of its own, without the colour of its layer's atmosphere. */
export function ownTint(object: Container): number {
  const atmosphere = object.parent ? atmospheres.get(object.parent) : undefined;
  return atmosphere?.own(object) ?? object.tint;
}

/**
 * Give `object` the tint `base` of its own: under the atmosphere of the layer it is in, multiplied
 * by the colour there, or by the part `share` of it; in a layer without one, as it is.
 */
export function setOwnTint(object: Container, base: number, share?: number) {
  const atmosphere = object.parent ? atmospheres.get(object.parent) : undefined;
  if (atmosphere) atmosphere.tint(object, base, share);
  else writeTint(object, base);
}
