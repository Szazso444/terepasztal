import { Container, Sprite, Text } from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { goodsText } from './goodsText';
import { TITLE_FONT } from './mapMarkers';

interface Floater {
  node: Container;
  life: number;
  max: number;
  dir: number;
  y0: number;
  /** a sum of money, not goods */
  money?: boolean;
  /** a goods marker that later flows from the same place and cargo add to (until it has risen a little) */
  key?: string;
  amount?: number;
  label?: Text;
  name?: string;
}

/**
 * Floating "+3 wheat" / "-2 coal" markers over stations. Gains rise from below in green, losses
 * descend from above in red; both fade out over about two seconds.
 */
export class Floaters {
  private items: Floater[] = [];
  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
  ) {}

  /**
   * A sum of money earned at a place, "+$48": gold-green on a dark chip so it reads over any
   * ground, rising from the tile it happened on and fading over a little under two seconds. With
   * `still` (reduced motion) it holds its place and only fades.
   */
  money(x: number, y: number, text: string, still = false, big = false) {
    const node = new Container();
    const label = new Text({
      text,
      style: {
        fontFamily: TITLE_FONT,
        fontSize: big ? 26 : 16,
        fontWeight: 'bold',
        fill: 0xd9f2a8,
        stroke: { color: 0x14210f, width: big ? 6 : 4 },
      },
    });
    label.anchor.set(0.5, 0.5);
    node.addChild(label);
    const p = this.surface(x, y);
    // a number already rising from this tile leaves room for the new one
    const same = this.items.filter((f) => f.money && Math.abs(f.node.x - p.x) < 2).length;
    const y0 = p.y - (big ? 70 : 34) - same * 18;
    node.position.set(p.x, y0);
    node.alpha = 0;
    this.layer.addChild(node);
    this.items.push({ node, life: 0, max: big ? 3.2 : 2, dir: still ? 0 : -1, y0, money: true });
  }

  /**
   * Goods moved at a place: whole units with the cargo named, "+7 wheat", in sky blue for goods in
   * and amber for goods out (never the green of money). Flows of one cargo at one place within a
   * moment, like the wagons of one train unloading, are one marker with the sum.
   */
  spawn(x: number, y: number, resource: string, delta: number, name = resource) {
    const positive = delta > 0;
    const key = `${x},${y},${resource},${positive}`;
    const open = this.items.find((f) => f.key === key && f.life < 0.8);
    if (open?.label) {
      open.amount = (open.amount ?? 0) + Math.abs(delta);
      open.label.text = goodsText(positive, open.amount, name);
      return;
    }
    if (Math.round(Math.abs(delta)) < 1 && Math.abs(delta) < 0.5) return;
    const node = new Container();
    const frame = `icons/${resource}`;
    if (this.atlas.has(frame)) {
      const f = this.atlas.get(frame);
      const s = new Sprite(f.texture);
      s.anchor.set(0.5);
      s.position.set(-14, 0);
      node.addChild(s);
    }
    const label = new Text({
      text: goodsText(positive, Math.abs(delta), name),
      style: {
        fontFamily: TITLE_FONT,
        fontSize: 13,
        fontWeight: 'bold',
        fill: positive ? 0x9fd0ff : 0xe8c27a,
        stroke: { color: 0x000000, width: 3 },
      },
    });
    label.anchor.set(0, 0.5);
    label.position.set(-4, 0);
    node.addChild(label);
    const p = this.surface(x, y);
    // stagger simultaneous markers on the same tile
    const same = this.items.filter((f) => Math.abs(f.node.x - p.x) < 2).length;
    const y0 = positive ? p.y - 8 - same * 12 : p.y - 60 + same * 12;
    node.position.set(p.x, y0);
    node.alpha = 0;
    this.layer.addChild(node);
    this.items.push({
      node,
      life: 0,
      max: 2.2,
      dir: positive ? -1 : 1,
      y0,
      key,
      amount: Math.abs(delta),
      label,
      name,
    });
  }

  update(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const f = this.items[i];
      f.life += dt;
      const k = f.life / f.max;
      f.node.y = f.y0 + f.dir * k * (f.money ? 26 : 34);
      f.node.alpha = k < 0.15 ? k / 0.15 : k > 0.55 ? Math.max(0, 1 - (k - 0.55) / 0.45) : 1;
      if (k >= 1) {
        f.node.destroy({ children: true });
        this.items.splice(i, 1);
      }
    }
  }
}
