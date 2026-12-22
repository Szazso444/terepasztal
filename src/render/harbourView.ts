/**
 * The jetties of the harbours (src/sim/harbour.ts): each in four pieces that sort by depth on their
 * own, so a boat alongside is drawn before or behind the right one; the shade and the light rim on
 * the water under it; and the lantern at its end, lit at night. The frames are in the `boats` atlas
 * group (tools/boat-sprites.mjs), anchored on the middle of the harbour's footprint.
 */
import { Sprite, type Container } from 'pixi.js';
import { depthKey } from '../engine/iso';
import type { FloatHost } from './boatView';
import type { Harbour } from '../sim/harbour';
import { at } from './harbourBoats';

/** Pieces of a jetty from the quay outward, where the first one's middle is, and their step. */
const PIECES = 4,
  FIRST = 0.75,
  STEP = 0.5;
/** The lantern: where it stands, and its light's height over the water in world pixels. */
const LAMP = { far: 2.36, side: -0.1, height: 16 },
  LIGHT = { tint: 0xffd27a, alpha: 0.95, scale: 0.2 },
  GLIMMER = { tint: 0xffa347, alpha: 0.4, scale: 0.8 };

interface Jetty {
  pieces: Sprite[];
  water: Sprite | null;
  lamp: { light: Sprite; glimmer: Sprite } | null;
}

export class Jetties {
  private list: Jetty[] = [];
  private shown = true;
  private night = 0;

  constructor(private readonly host: FloatHost) {}

  get count() {
    let n = 0;
    for (const j of this.list) n += j.pieces.length + (j.water ? 1 : 0) + (j.lamp ? 2 : 0);
    return n;
  }

  set(harbours: readonly Harbour[]) {
    for (const j of this.list)
      for (const s of [...j.pieces, j.water, j.lamp?.light, j.lamp?.glimmer]) s?.destroy();
    this.list = harbours.map((h) => this.build(h));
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
      const s = this.sprite(`boats/jetty_r${h.rot}_${n}`, c.x, c.y, this.host.objects);
      if (!s) continue;
      const p = at(h, FIRST + STEP * n, 0);
      s.zIndex = depthKey(p.x, p.y, 10);
      pieces.push(s);
    }
    const lamp = at(h, LAMP.far, LAMP.side),
      glow = (k: typeof LIGHT, parent: Container, up: number) => {
        const s = this.sprite('fx/glow', lamp.x, lamp.y, parent);
        if (!s) return null;
        s.position.y -= up;
        s.blendMode = 'add';
        s.tint = k.tint;
        s.scale.set(k.scale);
        return s;
      },
      light = glow(LIGHT, this.host.objects, LAMP.height),
      glimmer = glow(GLIMMER, this.host.lights, -2);
    if (light) {
      light.label = 'emissive';
      light.zIndex = depthKey(lamp.x, lamp.y, 11);
    }
    return {
      pieces,
      water: this.sprite(`boats/jetty_water_r${h.rot}`, c.x, c.y, this.host.ground),
      lamp: light && glimmer ? { light, glimmer } : null,
    };
  }

  setTint(tint: number) {
    for (const j of this.list) for (const s of j.pieces) s.tint = tint;
  }
  /** The night, 0 day to 1 deep night. */
  setNight(night: number) {
    this.night = night;
    const lit = this.shown && night > 0.05;
    for (const { lamp } of this.list) {
      if (!lamp) continue;
      lamp.light.visible = lamp.glimmer.visible = lit;
      lamp.light.alpha = night * LIGHT.alpha;
      lamp.glimmer.alpha = night * GLIMMER.alpha;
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
