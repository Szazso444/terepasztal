/**
 * The jetties of the harbours (src/sim/harbour.ts): each in four pieces that sort by depth on their
 * own, so a boat alongside is drawn before or behind the right one; the shade and the light rim on
 * the water under it; and the lantern at its end, lit at night. The frames are in the `boats` atlas
 * group (tools/boat-sprites.mjs), anchored on the middle of the harbour's footprint.
 */
import { Sprite, type Container } from 'pixi.js';
import { depthKey, Dir } from '../engine/iso';
import type { FloatHost } from './boatView';
import { seaward, type Harbour } from '../sim/harbour';
import { JETTY_END, at } from './harbourBoats';
import type { StandsInWater, WaterLamp } from './water/parts';

/** Pieces of a jetty from the quay outward, where the first one's middle is, and their step. */
const PIECES = 4,
  FIRST = 0.75,
  STEP = 0.5;
/**
 * The lanterns, the jetty's and the one on the quay, which is part of the house's picture: where
 * they stand, and their light's height over the water in world pixels.
 */
const LAMPS = [
    { far: 2.36, side: -0.1, quay: false },
    { far: 0.62, side: 0.885, quay: true },
  ],
  LAMP_HEIGHT = 16,
  LIGHT = { tint: 0xffd27a, alpha: 0.95, scale: 0.2 },
  GLIMMER = { tint: 0xffa347, alpha: 0.4, scale: 0.8 };

/** The frame of piece `n` of a jetty turned to `rot`; all are anchored on the harbour's middle. */
const pieceFrame = (rot: number, n: number) => `boats/jetty_r${rot}_${n}`;
/** The frames of the whole jetty of a harbour turned to `rot`, the far ones first. */
export function jettyFrames(rot: number): string[] {
  const list = Array.from({ length: PIECES }, (_, n) => pieceFrame(rot, n));
  return jettyBehind(rot) ? list.reverse() : list;
}
/** Whether a jetty lies on the far side of its harbour, seen from the camera. */
export function jettyBehind(rot: number): boolean {
  const out = seaward(rot);
  return out === Dir.N || out === Dir.W;
}

interface Jetty {
  pieces: Sprite[];
  water: Sprite | null;
  lamps: { light: Sprite; glimmer: Sprite }[];
}

/** Where a jetty's piles stand: to either side of its middle, and from the quay out, in tiles. */
const PILE_SIDE = 0.2,
  PILES = [0.85, 1.35, 1.85, JETTY_END - 0.09];

export class Jetties {
  /** its piles and its lanterns, for the water's shader; new lists when a harbour comes or goes */
  piles: readonly StandsInWater[] = [];
  lanterns: readonly WaterLamp[] = [];
  private list: Jetty[] = [];
  private shown = true;
  private night = 0;

  constructor(private readonly host: FloatHost) {}

  get count() {
    let n = 0;
    for (const j of this.list) n += j.pieces.length + (j.water ? 1 : 0) + j.lamps.length * 2;
    return n;
  }

  set(harbours: readonly Harbour[]) {
    for (const j of this.list)
      for (const s of [...j.pieces, j.water, ...j.lamps.flatMap((l) => [l.light, l.glimmer])])
        s?.destroy();
    this.list = harbours.map((h) => this.build(h));
    this.piles = harbours.flatMap((h) =>
      PILES.flatMap((far) =>
        [-PILE_SIDE, PILE_SIDE].map((side) => ({
          ...at(h, far, side),
          r: 0.05,
          kind: 'pile' as const,
        })),
      ),
    );
    this.lanterns = harbours.flatMap((h) =>
      LAMPS.map(({ far, side }) => ({ ...at(h, far, side), up: LAMP_HEIGHT })),
    );
    this.setTint(this.host.tint());
    this.setNight(this.night);
  }

  private sprite(key: string, x: number, y: number, parent: Container) {
    if (!this.host.atlas.has(key)) return null;
    const f = this.host.atlas.get(key),
      s = new Sprite(f.texture),
      p = this.host.surface(x, y);
    s.anchor.set(f.anchorX, f.anchorY);
    s.position.set(p.x, p.y);
    s.cullable = true;
    s.eventMode = 'none';
    s.visible = this.shown;
    parent.addChild(s);
    return s;
  }

  private build(h: Harbour): Jetty {
    const c = at(h, 0, 0),
      pieces: Sprite[] = [];
    for (let n = 0; n < PIECES; n++) {
      const s = this.sprite(pieceFrame(h.rot, n), c.x, c.y, this.host.objects);
      if (!s) continue;
      const p = at(h, FIRST + STEP * n, 0);
      s.zIndex = depthKey(p.x, p.y, 10);
      pieces.push(s);
    }
    const lamps: Jetty['lamps'] = [];
    for (const { far, side, quay } of LAMPS) {
      // turned to 3, the tower hides the quay's lantern
      if (quay && h.rot === 3) continue;
      const p = at(h, far, side),
        glow = (k: typeof LIGHT, parent: Container, up: number) => {
          const s = this.sprite('fx/glow', p.x, p.y, parent);
          if (!s) return null;
          s.position.y -= up;
          s.blendMode = 'add';
          s.tint = k.tint;
          s.scale.set(k.scale);
          return s;
        },
        light = glow(LIGHT, this.host.objects, LAMP_HEIGHT),
        glimmer = glow(GLIMMER, this.host.lights, -2);
      if (!light || !glimmer) continue;
      light.label = 'emissive';
      // the quay's lantern is in the house's picture, so its light goes over the whole of it
      // the jetty's stands on the outermost piece, which can lie nearer the camera than its lamp
      light.zIndex = quay
        ? depthKey(h.x + h.w - 1, h.y + h.h - 1, 21.5)
        : Math.max(depthKey(p.x, p.y, 11), (pieces.at(-1)?.zIndex ?? 0) + 1);
      lamps.push({ light, glimmer });
    }
    return {
      pieces,
      water: this.sprite(`boats/jetty_water_r${h.rot}`, c.x, c.y, this.host.ground),
      lamps,
    };
  }

  setTint(tint: number) {
    for (const j of this.list) for (const s of j.pieces) s.tint = tint;
  }
  /** The night, 0 day to 1 deep night. */
  setNight(night: number) {
    this.night = night;
    const lit = this.shown && night > 0.05;
    for (const { lamps } of this.list)
      for (const { light, glimmer } of lamps) {
        light.visible = glimmer.visible = lit;
        light.alpha = night * LIGHT.alpha;
        glimmer.alpha = night * GLIMMER.alpha;
      }
  }
  /** `near` false (the far view) hides them. */
  show(near: boolean) {
    if (near === this.shown) return;
    this.shown = near;
    for (const j of this.list) for (const s of [...j.pieces, j.water]) if (s) s.visible = near;
    this.setNight(this.night);
  }
}
