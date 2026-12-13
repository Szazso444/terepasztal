import { Container, Graphics } from 'pixi.js';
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
const RADIUS = 13;
/** The icon is 24 px square; this leaves it inside the ring. */
const ICON_SCALE = 0.62;
const DISC = 0x1a251d;
const RING = hex(PAL.amber);
const INK = '#f1e7cb';
/** Two situations at one tile stand this far apart, so neither hides the other. */
const APART = 32;
const LABEL = 'situation-badge';

const near = (a: Container, b: Container) =>
  Math.abs(a.x - b.x) < APART && Math.abs(a.y - b.y) < APART;

/**
 * A round badge with a stem over the place of each running situation, with the icon its chip under
 * the alert bar wears. A badge is drawn once and kept by the situation's uid: `sync` adds the ones
 * missing, removes the ones that ended and leaves the rest alone, so the game may call it a frame.
 */
export class SituationBadges {
  private badges = new Map<number, Container>();
  constructor(
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    /** draws an SVG string; the SVG parser needs a browser, so tests pass their own */
    private readonly glyph: (svg: string) => Container = (svg) =>
      new Graphics().svg(svg.replace('currentColor', INK)),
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
  get count() {
    return this.badges.size;
  }

  private draw(icon: string): Container {
    const badge = new Container();
    badge.label = LABEL;
    badge.cullable = true;
    const disc = new Graphics();
    disc.poly([-5, RADIUS - 2, 5, RADIUS - 2, 0, RADIUS + 8]).fill(RING);
    disc.circle(0, 0, RADIUS).fill(DISC).stroke({ width: 2, color: RING });
    const glyph = this.glyph(icon);
    glyph.scale.set(ICON_SCALE);
    glyph.position.set(-12 * ICON_SCALE, -12 * ICON_SCALE);
    badge.addChild(disc, glyph);
    return badge;
  }
}
