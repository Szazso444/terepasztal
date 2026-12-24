import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { iconSprite } from './situationBadges';

/**
 * The counters and signs of the far view: what stands over the map once the trains and houses on
 * it are too small to read. Each is drawn in screen pixels round its point, which the overview puts
 * on the ground and scales back against the zoom.
 */

/** Same families as the CSS variables, so the map reads like the rest of the UI. */
export const TITLE_FONT =
  "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, 'Times New Roman', serif";
export const BODY_FONT = "Verdana, Tahoma, 'DejaVu Sans', sans-serif";

/** The UI skin (style.css) as the signs wear it. */
export const SKIN = {
  panel: 0x1a251d,
  panelTop: 0x2b3a2d,
  edge: 0x6c7f60,
  ink: 0xf1e7cb,
  paper: 0xeadfbe,
  gold: 0xe8b04a,
  dark: 0x0c110d,
  bad: 0xe0675b,
  good: 0x9cc06a,
  dim: 0xa49b80,
};

/** How a train fares, as its counter shows it; the worst of a stack is the stack's. */
export type TrainTone = 'good' | 'wait' | 'bad';
const TONES: TrainTone[] = ['good', 'wait', 'bad'];
export const TRAIN_TONE: Record<TrainTone, number> = {
  good: SKIN.good,
  wait: SKIN.gold,
  bad: SKIN.bad,
};

export interface Counter {
  id: number;
  x: number;
  y: number;
  tone: TrainTone;
}
/** Trains whose counters would lie on one another, under the one that leads them. */
export interface Stack<T extends Counter> {
  lead: T;
  x: number;
  y: number;
  ids: number[];
  tone: TrainTone;
}
/** A counter's size on screen. */
export const COUNTER = { w: 54, h: 30, lift: 12 };

/**
 * Counters close enough to cover each other become one stack, `reach` being how close, in the units
 * of their places. The first of the list leads its stack, so put a picked train first: a stack
 * stands where its leader is, and no train is in two.
 */
export function stackCounters<T extends Counter>(
  list: readonly T[],
  reach: { x: number; y: number },
): Stack<T>[] {
  const stacks: Stack<T>[] = [];
  for (const t of list) {
    const s = stacks.find((o) => Math.abs(o.x - t.x) < reach.x && Math.abs(o.y - t.y) < reach.y);
    if (!s) {
      stacks.push({ lead: t, x: t.x, y: t.y, ids: [t.id], tone: t.tone });
      continue;
    }
    s.ids.push(t.id);
    if (TONES.indexOf(t.tone) > TONES.indexOf(s.tone)) s.tone = t.tone;
  }
  return stacks;
}

export const halo = (width = 4) => ({
  color: SKIN.dark,
  width,
  join: 'round' as const,
  alpha: 0.9,
});

/** A plate of the panel skin with its point at (0, 0), its foot `lift` above it. */
export function drawPlate(g: Graphics, w: number, h: number, lift: number, edge: number) {
  const top = -lift - h;
  // its shadow on the ground, then the pin down to the place
  g.ellipse(0, 1, 7, 3).fill({ color: 0x000000, alpha: 0.4 });
  g.poly([-5, -lift - 1, 5, -lift - 1, 0, 0]).fill({ color: edge });
  g.roundRect(-w / 2 - 1.5, top - 1.5, w + 3, h + 3, 4).fill({ color: SKIN.dark, alpha: 0.85 });
  g.roundRect(-w / 2, top, w, h, 3).fill({ color: SKIN.panel });
  g.roundRect(-w / 2, top, w, h / 2, 3).fill({ color: SKIN.panelTop });
  g.roundRect(-w / 2, top, w, h, 3).stroke({ color: edge, width: 1.5 });
}

/** Fits a picture into a box round (x, y), keeping its shape; `flip` mirrors it. */
export function fitSprite(s: Sprite, x: number, y: number, w: number, h: number, flip = false) {
  const { width, height } = s.texture;
  const k = Math.min(w / Math.max(1, width), h / Math.max(1, height));
  s.anchor.set(0.5);
  s.scale.set(flip ? -k : k, k);
  s.position.set(x, y);
}

/** A round seal with a picture: a station, by what it is or what it gives. */
export const SEAL = { r: 14, lift: 8 };
export function drawSeal(g: Graphics, ring: number, bright: boolean, fill: number | null) {
  const { r, lift } = SEAL;
  const y = -lift - r;
  g.ellipse(0, 1, 7, 3).fill({ color: 0x000000, alpha: 0.4 });
  g.poly([-5, -lift - 1, 5, -lift - 1, 0, 0]).fill({ color: ring });
  g.circle(0, y, r + 1.5).fill({ color: SKIN.dark, alpha: 0.85 });
  g.circle(0, y, r).fill({ color: ring });
  g.circle(0, y, r - 2.5).fill({ color: bright ? 0xfffaf0 : SKIN.paper });
  if (fill === null) return;
  // a store's fill, round the seal from the top
  const from = -Math.PI / 2;
  g.circle(0, y, r - 1.2).stroke({ color: SKIN.panel, width: 2.6 });
  if (fill > 0.01)
    g.moveTo(Math.cos(from) * (r - 1.2), y + Math.sin(from) * (r - 1.2))
      .arc(0, y, r - 1.2, from, from + Math.PI * 2 * Math.min(1, fill))
      .stroke({ color: SKIN.gold, width: 2.6 });
}

/** A box on screen, x its middle and y its top, as the signs that stand there take it. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How far over its place a sign may be raised, and the gap it leaves to the one under it. */
const RAISE = { most: 130, gap: 3 };
/**
 * How much higher a sign has to stand to clear the ones in `taken`, in pixels: `sign` is where it
 * would stand. One that would have to go too far stays where it is, over the others.
 */
export function raiseOver(taken: readonly LabelBox[], sign: LabelBox): number {
  let up = 0;
  // each step clears at least one box, and a box once cleared stays so
  for (let i = 0; i <= taken.length; i++) {
    const top = sign.y - up;
    const hit = taken.find(
      (b) => Math.abs(b.x - sign.x) < (b.w + sign.w) / 2 && b.y < top + sign.h && b.y + b.h > top,
    );
    if (!hit) return up;
    up = sign.y + sign.h + RAISE.gap - hit.y;
    if (up > RAISE.most) return 0;
  }
  return up;
}

/** A pin with a mark in it: a notice on the map; and the room it takes. */
export const PIN = { w: 20, h: 33 };
export function drawPin(g: Graphics, color: number) {
  g.ellipse(0, 1, 6, 2.5).fill({ color: 0x000000, alpha: 0.4 });
  g.moveTo(0, 0)
    .quadraticCurveTo(-10, -13, -10, -21)
    .arc(0, -21, 10, Math.PI, 0)
    .quadraticCurveTo(10, -13, 0, 0)
    .fill({ color })
    .stroke({ color: SKIN.dark, width: 1.5 });
  g.roundRect(-1.6, -28, 3.2, 8.5, 1.6).fill({ color: 0xffffff });
  g.circle(0, -16, 1.9).fill({ color: 0xffffff });
}

/** A picture by its atlas frame, or its drawn glyph while the atlas has none. */
export function picture(texture: Texture | null, svg: string, size: number, ink: string) {
  if (texture) {
    const s = new Sprite(texture);
    fitSprite(s, 0, 0, size, size);
    return s;
  }
  const glyph = iconSprite(svg, ink);
  glyph.scale.set(size / 24);
  glyph.pivot.set(12, 12);
  return glyph;
}

/** A price on a chunk for sale: gold while the money is there, grey while it is not. */
export function priceTag(
  text: string,
  afford: boolean,
  goods: readonly { texture: Texture; count: number }[] = [],
): Container {
  const box = new Container();
  const style = { fontFamily: BODY_FONT, fontSize: 12, fontWeight: 'bold' } as const;
  const t = new Text({ text, style: { ...style, fill: afford ? SKIN.gold : SKIN.dim } });
  t.anchor.set(0.5);
  // what free ground it holds, under the price
  const row = new Container();
  let at = 0;
  for (const { texture, count } of goods) {
    const icon = new Sprite(texture);
    icon.scale.set(15 / Math.max(texture.width, texture.height));
    icon.anchor.set(0, 0.5);
    icon.x = at;
    const n = new Text({ text: String(count), style: { ...style, fontSize: 11, fill: SKIN.ink } });
    n.anchor.set(0, 0.5);
    n.x = at + 17;
    row.addChild(icon, n);
    at = n.x + Math.ceil(n.width) + 7;
  }
  const w = Math.max(Math.ceil(t.width), at) + 18;
  const low = goods.length ? 27 : 11;
  row.position.set(-(at - 7) / 2, 17);
  const g = new Graphics();
  g.roundRect(-w / 2 - 1, -12, w + 2, low + 13, 12).fill({ color: SKIN.dark, alpha: 0.7 });
  g.roundRect(-w / 2, -11, w, low + 11, 11)
    .fill({ color: SKIN.panel, alpha: 0.94 })
    .stroke({ color: afford ? SKIN.gold : SKIN.edge, width: 1.2, alpha: 0.9 });
  box.addChild(g, t, row);
  return box;
}
