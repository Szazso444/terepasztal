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
  /** what was last on it: another value on it now was set straight on it */
  applied: number;
  /** how much of the atmosphere's colour it takes, 0..1 */
  share: number;
  /** the colour step it shows `base` under; -1 when `base` still waits to be written */
  step: number;
}

/** What the atmosphere needs of the culling of its layer (`ChunkCull`). */
export interface Culling {
  /** `write` each child that is not culled; it may change only what moves no bounds */
  eachShown(write: (child: Container) => void): void;
  /** told of a child uncovered, before the frame's transform pass */
  onShown?: (child: Container) => void;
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
 *
 * With the culling of its layer to follow (`follow`), only the objects that are shown are written.
 * A culled one keeps the tint it had and is brought up to date when it is uncovered, or leaves the
 * layer. An object whose owner writes `tint` straight, again and again, is to be told (`keepTinted`):
 * it is written at every step as if it were shown. A tint set straight once on another culled object
 * shows under the colour as soon as it is uncovered, if a colour step passed it by before; and one
 * that equals the value a culled object was left with cannot be told from none, so its own tint of
 * before stays.
 */
export class AtmosphereTint {
  private color = 0xffffff;
  private tints = new WeakMap<Container, Tinted>();
  /** Objects added to the layer since the last `apply`, which looks at their tint again. */
  private added = new Set<Container>();
  private cursor = 0;
  /** how many times the colour has changed */
  private step = 0;
  private culling: Culling | null = null;
  /** objects written at every step, culled or not */
  private eager = new Set<Container>();

  constructor(readonly layer: Container) {
    layer.on('childAdded', (child: Container) => {
      this.added.add(child);
      this.retint(child);
    });
    // one that leaves takes the tint of this moment with it
    layer.on('childRemoved', (child: Container) => {
      if (this.culling && !child.destroyed) this.refresh(child, true);
      this.eager.delete(child);
    });
    atmospheres.set(layer, this);
  }

  /** From now on write only the objects `culling`, that of this layer, shows. */
  follow(culling: Culling) {
    this.culling = culling;
    culling.onShown = (child) => this.refresh(child);
  }

  /** Write `object`, a child of the layer, at every step: its owner sets `tint` on it straight. */
  keep(object: Container) {
    this.eager.add(object);
    this.refresh(object);
  }

  /** `object` is no longer set straight, or drawn by others: it is written as the rest. */
  release(object: Container) {
    this.eager.delete(object);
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
    this.give(object, base, share, false);
  }

  /** `tint`; `now` writes even an object that is culled. */
  private give(object: Container, base: number, share: number | undefined, now: boolean) {
    if (object.label === 'emissive') {
      writeTint(object, base);
      return;
    }
    const t = this.tints.get(object),
      part = share ?? t?.share ?? 1,
      applied = multiplyTint(base, shareOf(this.color, part));
    // a culled object that would have to be written is not, until it is uncovered
    const waits =
      !now && !!this.culling && object.culled && !this.eager.has(object) && object.tint !== applied;
    const shows = waits ? object.tint : applied,
      step = waits ? -1 : this.step;
    if (t) {
      t.base = base;
      t.applied = shows;
      t.share = part;
      t.step = step;
    } else this.tints.set(object, { base, applied: shows, share: part, step });
    if (!waits) writeTint(object, applied);
  }

  /** What `tint` last gave `object`; undefined for one it never did. */
  own(object: Container): number | undefined {
    return this.tints.get(object)?.base;
  }

  /** Tint the layer's objects by `color` (0xRRGGBB); white leaves their own tints. */
  apply(color: number) {
    if (color !== this.color) {
      this.color = color;
      this.step++;
      this.added.clear();
      if (!this.culling) for (const object of this.layer.children) this.retint(object);
      else {
        this.culling.eachShown((object) => this.retint(object));
        for (const object of this.eager) if (object.culled) this.retint(object);
      }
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
  private retint(object: Container, now = false) {
    if (object.label === 'emissive') return;
    const t = this.tints.get(object),
      base = t && object.tint === t.applied ? t.base : object.tint;
    this.give(object, base, undefined, now);
  }

  /** `retint` an object that colour steps may have passed by. */
  private refresh(object: Container, now = false) {
    if (this.tints.get(object)?.step !== this.step) this.retint(object, now);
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

/** `AtmosphereTint.keep` for `object`, under the atmosphere of the layer it is in, if any. */
export function keepTinted(object: Container) {
  if (object.parent) atmospheres.get(object.parent)?.keep(object);
}
/** End `keepTinted` for `object`. */
export function releaseTinted(object: Container) {
  if (object.parent) atmospheres.get(object.parent)?.release(object);
}
