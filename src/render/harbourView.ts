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
import { at } from './harbourBoats';
import { yardOf, type YardPiece } from './harbourYard';
import { JETTY } from './water/boats';
import type { HarbourAt, StandsInWater, WaterLamp } from './water/parts';
import { setOwnTint } from './atmosphere';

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
  /** the light on the house and on each piece at night, added over them */
  lit: Sprite[];
}

/** Where a jetty's piles stand, from the quay out, in tiles (tools/asset-pipeline/harbour/render.py). */
const PILES = Array.from({ length: JETTY.pairs }, (_, k) => JETTY.first + JETTY.step * k);
/** Seconds between two looks at what was built where the yard's things lie. */
const YARD_EVERY = 1.5;

export class Jetties {
  /** its piles and its lanterns, for the water's shader; new lists when a harbour comes or goes */
  piles: readonly StandsInWater[] = [];
  lanterns: readonly WaterLamp[] = [];
  /** the harbours for the water's shader; a new list when one comes or goes */
  places: readonly HarbourAt[] = [];
  private harbours: readonly Harbour[] = [];
  private yard: Sprite[] = [];
  private yardKey = '';
  private lying: readonly YardPiece[] = [];
  /** changes with what the harbours hold (`holds`) */
  version = 0;
  private sinceYard = 0;
  private list: Jetty[] = [];
  private shown = true;
  private shaded = false;
  private night = 0;

  constructor(private readonly host: FloatHost) {}

  get count() {
    let n = this.yard.length;
    for (const j of this.list)
      n += j.pieces.length + j.lit.length + (j.water ? 1 : 0) + j.lamps.length * 2;
    return n;
  }

  set(harbours: readonly Harbour[]) {
    for (const j of this.list)
      for (const s of [
        ...j.pieces,
        j.water,
        ...j.lit,
        ...j.lamps.flatMap((l) => [l.light, l.glimmer]),
      ])
        s?.destroy();
    this.list = harbours.map((h) => this.build(h));
    this.piles = harbours.flatMap((h) =>
      PILES.flatMap((far) =>
        [-JETTY.side, JETTY.side].map((side) => ({
          ...at(h, far, side),
          r: 0.03,
          kind: 'pile' as const,
        })),
      ),
    );
    this.lanterns = harbours.flatMap((h) =>
      LAMPS.map(({ far, side }) => ({ ...at(h, far, side), up: LAMP_HEIGHT })),
    );
    this.harbours = harbours;
    this.places = harbours.map((h) => {
      const c = at(h, 0, 0),
        o = at(h, 1, 0);
      return { x: c.x, y: c.y, outX: o.x - c.x, outY: o.y - c.y };
    });
    this.version++;
    this.layYard();
    this.setTint(this.host.tint());
    this.setNight(this.night);
  }

  /** Which harbours lie in the ice; `iced` says it of a tile. */
  freeze(iced: (x: number, y: number) => boolean) {
    this.places = this.places.map((p, k) => {
      const { water } = this.harbours[k],
        shut = water.filter((t) => iced(t.x, t.y)).length * 2 > water.length;
      return shut === !!p.iced ? p : { ...p, iced: shut };
    });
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
    // the house's picture is one: what hangs over the water before it goes over the whole of it
    const front = depthKey(h.x + h.w - 1, h.y + h.h - 1, 21.3),
      load = this.sprite(`boats/load_r${h.rot}`, c.x, c.y, this.host.objects);
    if (load) {
      load.zIndex = jettyBehind(h.rot) ? depthKey(c.x, c.y, 0) : front;
      pieces.push(load);
    }
    const lit: Sprite[] = [];
    for (let n = -1; n < PIECES; n++) {
      const s = this.sprite(
        `boats/lit_r${h.rot}_${n < 0 ? 'house' : n}`,
        c.x,
        c.y,
        this.host.objects,
      );
      if (!s) continue;
      s.blendMode = 'add';
      s.label = 'emissive';
      s.zIndex = n < 0 ? front + 0.1 : (pieces[n]?.zIndex ?? 0) + 0.1;
      lit.push(s);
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
        : Math.max(depthKey(p.x, p.y, 11), (pieces[PIECES - 1]?.zIndex ?? 0) + 1);
      lamps.push({ light, glimmer });
    }
    return {
      pieces,
      water: this.sprite(`boats/jetty_water_r${h.rot}`, c.x, c.y, this.host.ground),
      lamps,
      lit,
    };
  }

  /** What lies on the shore beside the harbours, wherever there is room for it now. */
  private layYard() {
    const pieces = this.harbours.flatMap((h) =>
        yardOf(this.host.map, h, this.host.clear, this.host.free),
      ),
      key = pieces.map((p) => `${p.id},${p.x},${p.y},${p.rot}`).join(';');
    if (key === this.yardKey) return;
    this.yardKey = key;
    this.lying = pieces;
    this.version++;
    for (const s of this.yard) s.destroy();
    this.yard = [];
    for (const p of pieces) {
      const s = this.sprite(`boats/yard_${p.id}_r${p.rot}`, p.x, p.y, this.host.objects);
      if (!s) continue;
      s.zIndex = depthKey(p.x, p.y, 10);
      setOwnTint(s, this.host.tint());
      this.yard.push(s);
    }
  }
  /** Whether (x, y) is a jetty's own water or under a piece of a yard: nothing else stands there. */
  holds(x: number, y: number): boolean {
    return (
      this.lying.some((p) => Math.hypot(p.x - x, p.y - y) < (p.id === 'slip' ? 0.6 : 0.45)) ||
      this.places.some((h) => {
        const far = (x - h.x) * h.outX + (y - h.y) * h.outY,
          side = Math.abs((y - h.y) * h.outX - (x - h.x) * h.outY);
        return far > 0.4 && far < JETTY.end + 0.6 && side < 1.6;
      })
    );
  }
  /** The tiles of the harbours' water and yards. */
  *heldTiles(): Generator<{ x: number; y: number }> {
    for (const h of this.harbours)
      for (const t of h.water)
        for (let y = t.y - 1; y <= t.y + 1; y++)
          for (let x = t.x - 1; x <= t.x + 1; x++) yield { x, y };
    for (const p of this.lying) yield* p.tiles;
  }
  /** A frame: the yard makes room for what is built, and spreads again where that goes. */
  update(dt: number) {
    if (!this.harbours.length || (this.sinceYard += dt) < YARD_EVERY) return;
    this.sinceYard = 0;
    this.layYard();
  }
  setTint(tint: number) {
    for (const s of this.yard) setOwnTint(s, tint);
    for (const j of this.list) for (const s of j.pieces) setOwnTint(s, tint);
  }
  /** The night, 0 day to 1 deep night. */
  setNight(night: number) {
    this.night = night;
    const lit = this.shown && night > 0.05;
    for (const { lamps, lit: shone } of this.list) {
      for (const s of shone) {
        s.visible = lit;
        s.alpha = night;
      }
      for (const { light, glimmer } of lamps) {
        light.visible = glimmer.visible = lit;
        light.alpha = night * LIGHT.alpha;
        // the water's shader draws the lamp out in the water itself
        glimmer.alpha = night * GLIMMER.alpha * (this.shaded ? 0.35 : 1);
      }
    }
  }
  /** `near` false (the far view) hides them; `shaded`: the water's shader draws. */
  show(near: boolean, shaded: boolean) {
    if (near === this.shown && shaded === this.shaded) return;
    this.shown = near;
    this.shaded = shaded;
    for (const j of this.list) {
      for (const s of j.pieces) s.visible = near;
      // the shader draws the water about the jetty itself
      if (j.water) j.water.visible = near && !this.shaded;
    }
    for (const s of this.yard) s.visible = near;
    this.setNight(this.night);
  }
}
