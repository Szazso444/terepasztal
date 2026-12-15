import { Container } from 'pixi.js';
import { APART, RADIUS, STEM, drawBadge, iconSprite, type BadgeAt } from './situationBadges';

/** A marker's size on screen, as a share of the field badge's. */
const SCREEN_SHARE = 1;

/** One marker's centre in overview-local pixels, by situation. */
export interface MarkerPlace {
  uid: number;
  x: number;
  y: number;
}

/**
 * Where each marker's centre goes. `at` is the place's point in overview-local pixels and `k` the
 * overview's scale on screen: a marker keeps its screen size, so one local pixel is `1 / k` of it.
 * Two at one place stand `APART` screen pixels apart, the later one to the right, as on the field.
 */
export function placeMarkers(
  places: readonly BadgeAt[],
  at: (x: number, y: number) => { x: number; y: number },
  k: number,
): MarkerPlace[] {
  const unit = SCREEN_SHARE / k;
  const apart = APART * unit;
  const out: MarkerPlace[] = [];
  for (const p of places) {
    const s = at(p.x, p.y);
    const m = { uid: p.uid, x: s.x, y: s.y - STEM * unit };
    while (out.some((o) => Math.abs(o.x - m.x) < apart && Math.abs(o.y - m.y) < apart))
      m.x += apart;
    out.push(m);
  }
  return out;
}

/** The marker under an overview-local point, the last drawn, else null. */
export function markerAt(
  placed: readonly MarkerPlace[],
  k: number,
  x: number,
  y: number,
): number | null {
  const reach = (RADIUS + 2) * (SCREEN_SHARE / k);
  let hit: number | null = null;
  for (const m of placed) if (Math.hypot(x - m.x, y - m.y) <= reach) hit = m.uid;
  return hit;
}

/**
 * The overview's markers for running situations: the field badge's drawing, kept per uid, put at
 * the place and scaled back so it reads at the whole-map zoom. `sync` follows the list the game
 * hands it; `place` is run each frame, as the overview's scale moves.
 */
export class SituationMarkers {
  readonly layer = new Container();
  private nodes = new Map<number, Container>();
  private placed: MarkerPlace[] = [];
  private k = 1;
  constructor(
    private readonly where: (x: number, y: number) => { x: number; y: number },
    private readonly glyph: (svg: string) => Container = iconSprite,
  ) {}

  /** Make the markers the list's: add the ones missing, drop the ones that ended. */
  sync(places: readonly BadgeAt[], k: number) {
    if (!places.length && !this.nodes.size) return;
    const wanted = new Set(places.map((p) => p.uid));
    for (const [uid, n] of this.nodes)
      if (!wanted.has(uid)) {
        n.destroy({ children: true });
        this.nodes.delete(uid);
      }
    for (const p of places)
      if (!this.nodes.has(p.uid)) {
        const n = drawBadge(p.icon, this.glyph);
        this.nodes.set(p.uid, n);
        this.layer.addChild(n);
      }
    this.k = k;
    this.placed = placeMarkers(places, this.where, k);
    for (const m of this.placed) {
      const n = this.nodes.get(m.uid)!;
      n.scale.set(SCREEN_SHARE / k);
      n.position.set(m.x, m.y);
    }
  }
  /** The uid of the marker under an overview-local point, else null. */
  hit(x: number, y: number): number | null {
    return markerAt(this.placed, this.k, x, y);
  }
  get count() {
    return this.nodes.size;
  }
}
