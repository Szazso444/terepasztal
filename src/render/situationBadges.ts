import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { PAL, hex } from '../art/palette';

/** Where a running situation is, in tiles, and its icon as an inline SVG string. */
export interface BadgeAt {
  uid: number;
  x: number;
  y: number;
  icon: string;
}

/** From the surface up to the badge's centre, in world pixels: clear of a train and of a notice. */
const LIFT = 92;
export const RADIUS = 13;
/** From a badge's centre down to the tip of its stem. */
export const STEM = RADIUS + 8;
/** The icon is 24 px square; this leaves it inside the ring. */
const ICON_SCALE = 0.62;
/** The side it is drawn at: sharp at the closest zoom. */
const ICON_PX = 96;
const DISC = 0x1a251d;
const RING = hex(PAL.amber);
const INK = '#f1e7cb';
/** Two situations at one tile stand this far apart, so neither hides the other. */
export const APART = 32;
export const BADGE_LABEL = 'situation-badge';
const LABEL = BADGE_LABEL;

const near = (a: Container, b: Container) =>
  Math.abs(a.x - b.x) < APART && Math.abs(a.y - b.y) < APART;

/** The icons' textures by SVG string: a handful, kept for the life of the page. */
const textures = new Map<string, Promise<Texture>>();

/**
 * An icon as the browser draws it, so it is the very picture of the chip: Pixi's own SVG reader
 * loses parts of a path with several outlines. The sprite is empty until its texture is ready.
 */
export function iconSprite(svg: string, ink = INK): Container {
  const key = ink + svg;
  let texture = textures.get(key);
  if (!texture) {
    const image = new Image(ICON_PX, ICON_PX);
    image.src = `data:image/svg+xml,${encodeURIComponent(
      svg
        .replaceAll('currentColor', ink)
        // markup made for the page has no namespace, and a picture of its own needs one
        .replace(/^<svg (?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg" ')
        .replace('width="24" height="24"', `width="${ICON_PX}" height="${ICON_PX}"`),
    )}`;
    textures.set(key, (texture = image.decode().then(() => Texture.from(image))));
  }
  const sprite = new Sprite(Texture.EMPTY);
  texture
    .then((t) => {
      if (sprite.destroyed) return;
      sprite.texture = t;
      sprite.setSize(24);
    })
    .catch((e: unknown) => console.warn('situation badge icon', e));
  const box = new Container();
  box.addChild(sprite);
  return box;
}

/**
 * One badge, centred on its own origin with the stem's tip `STEM` below it: the amber ring, the
 * dark disc and the icon. The field badges and the overview's markers both draw it.
 */
export function drawBadge(
  icon: string,
  glyph: (svg: string) => Container = (svg) => iconSprite(svg),
): Container {
  const badge = new Container();
  badge.label = LABEL;
  badge.cullable = true;
  const disc = new Graphics();
  disc.poly([-5, RADIUS - 2, 5, RADIUS - 2, 0, STEM]).fill(RING);
  disc.circle(0, 0, RADIUS).fill(DISC).stroke({ width: 2, color: RING });
  const g = glyph(icon);
  g.scale.set(ICON_SCALE);
  g.position.set(-12 * ICON_SCALE, -12 * ICON_SCALE);
  badge.addChild(disc, g);
  return badge;
}

/**
 * A round badge with a stem over the place of each running situation, with the icon its chip under
 * the alert bar wears. A badge is drawn once and kept by the situation's uid: `sync` adds the ones
 * missing, removes the ones that ended and leaves the rest alone, so the game may call it a frame.
 */
export class SituationBadges {
  private badges = new Map<number, Container>();
  /** called with the uid of the situation whose badge was tapped; badges work without it */
  onPick?: (uid: number) => void;
  constructor(
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    /** draws an SVG string as a 24 px square; it needs a browser, so tests pass their own */
    private readonly glyph: (svg: string) => Container = iconSprite,
  ) {}

  /** Show a badge at each of `places`, and none elsewhere. */
  sync(places: readonly BadgeAt[]) {
    if (!places.length && !this.badges.size) return;
    const wanted = new Set(places.map((p) => p.uid));
    for (const [uid, badge] of this.badges)
      if (!wanted.has(uid)) {
        badge.destroy({ children: true });
        this.badges.delete(uid);
      }
    for (const p of places) {
      if (this.badges.has(p.uid)) continue;
      const badge = this.draw(p.icon);
      const s = this.surface(p.x, p.y);
      badge.position.set(Math.round(s.x), Math.round(s.y - LIFT));
      while (this.layer.children.some((c) => c.label === LABEL && near(c, badge))) badge.x += APART;
      this.layer.addChild(badge);
      this.badges.set(p.uid, badge);
    }
  }
  /** The uid of the badge under a point of the layer (world pixels), the last drawn, else null. */
  at(x: number, y: number): number | null {
    let hit: number | null = null;
    for (const [uid, b] of this.badges) if (Math.hypot(x - b.x, y - b.y) <= RADIUS + 2) hit = uid;
    return hit;
  }
  /** A tap at a point of the layer: true when it hit a badge, which is then handed to `onPick`. */
  tap(x: number, y: number): boolean {
    const uid = this.at(x, y);
    if (uid === null) return false;
    this.onPick?.(uid);
    return true;
  }
  get count() {
    return this.badges.size;
  }
  /** Out of sight while the overview wears its own marks for them; still kept in step. */
  show(on: boolean) {
    for (const b of this.badges.values()) b.visible = on;
  }

  private draw(icon: string): Container {
    return drawBadge(icon, this.glyph);
  }
}
