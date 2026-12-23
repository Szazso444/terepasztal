/**
 * The pantographs of electric engines, drawn in code over their pictures: the foot stands on the
 * roof (`pantographs` in locoFit.json), the head meets the contact wire of overheadLines.ts. It
 * rises in about a second where the engine can draw from the wire over it and folds where it
 * cannot. Running, it throws a small spark now and then, more of them in winter.
 */
import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { tileToWorld, type Vec2 } from '../engine/iso';
import locoFitJson from '../data/locoFit.json';
import type { Collector } from '../data/content';
import { collectorCeiling } from '../sim/catenary';
import { setOwnTint } from './atmosphere';
import { M_PX, TILE_M } from './overheadPlan';
import { OVER_VEHICLE, type Contact, type OverheadLines } from './overheadLines';
import type { Ground } from './slope';
import { snapTrainPixel } from './spriteFacing';

export interface PantographFit {
  /** tiles from the vehicle's middle, towards its front */
  at: number;
  /** metres above the rail where its foot stands */
  roof: number;
  kind: 'arm' | 'diamond' | 'pole';
}

/** The fitted pantographs of an engine; none without a row. */
export function pantographsOf(id: string): readonly PantographFit[] {
  const row = (locoFitJson as unknown as Record<string, { pantographs?: PantographFit[] }>)[id];
  return row?.pantographs ?? [];
}

/** Folded, the head lies this far over the roof, metres. */
export const FOLDED_M = 0.35;
/** Seconds to rise or fold. */
export const RISE_S = 1;
/** Half the head's width, tiles (1.9 m over all). */
const HEAD_HALF = 0.95 / TILE_M;
/** Sparks a second while running, and in winter. */
const SPARKS = 0.6,
  WINTER_SPARKS = 2.5;
const SPARK_S = 0.09;
const METAL = 0x2f333a;
const HEAD = 0x1f2126;
const BASE = 0x4a4f57;
const INSULATOR = 0x9a4a35;

/** Where one pantograph is drawn, in world px. */
export interface PantographPose {
  /** the foot, on the roof */
  base: Vec2;
  /** the middle of the head */
  head: Vec2;
  /** the ends of the head bar */
  bar: [Vec2, Vec2];
  /** screen px of one tile towards the vehicle's front, on its roof */
  along: Vec2;
}

/** The engine's place this frame. */
export interface Carrier {
  /** tile position of the body and the heading its picture shows */
  x: number;
  y: number;
  angle: number;
  /** the rail under the body */
  ground: Ground;
}

/** The tile position of the foot of a pantograph `at` tiles ahead of the body's middle. */
export function footOf(c: Carrier, at: number): Vec2 {
  return { x: c.x + Math.cos(c.angle) * at, y: c.y + Math.sin(c.angle) * at };
}

/**
 * A pantograph on a vehicle: `lift` 0 folded to 1 up, `wire` where the contact wire crosses over
 * its foot. The foot is carried by the pitched body; a head that is up is at the wire's own point.
 */
export function pantographPose(
  c: Carrier,
  fit: Pick<PantographFit, 'at' | 'roof'>,
  wire: Pick<Contact, 'sx' | 'sy'> | null,
  lift: number,
): PantographPose {
  const cos = Math.cos(c.angle),
    sin = Math.sin(c.angle),
    w = tileToWorld(c.x, c.y),
    grade = c.ground.sgx * cos + c.ground.sgy * sin,
    ahead = tileToWorld(cos, sin),
    along = { x: ahead.x, y: ahead.y + grade },
    base = {
      x: snapTrainPixel(w.x) + along.x * fit.at,
      y: snapTrainPixel(w.y) + c.ground.dz + along.y * fit.at - fit.roof * M_PX,
    },
    folded = { x: base.x, y: base.y - FOLDED_M * M_PX },
    u = wire ? lift * lift * (3 - 2 * lift) : 0,
    head = wire
      ? { x: folded.x + (wire.sx - folded.x) * u, y: folded.y + (wire.sy - folded.y) * u }
      : folded,
    across = tileToWorld(-sin * HEAD_HALF, cos * HEAD_HALF);
  return {
    base,
    head,
    bar: [
      { x: head.x - across.x, y: head.y - across.y },
      { x: head.x + across.x, y: head.y + across.y },
    ],
    along,
  };
}

/** A line segment as a stretched white texel. */
function bar(sprite: Sprite, a: Vec2, b: Vec2, width: number, tint: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  sprite.position.set(a.x, a.y);
  sprite.rotation = Math.atan2(dy, dx);
  sprite.scale.set(Math.hypot(dx, dy), width);
  sprite.tint = tint;
  sprite.visible = true;
}

interface Drawn {
  view: Container;
  parts: Sprite[];
  lift: number;
  /** what it touched when it was last up, to fold from */
  wire: { sx: number; sy: number } | null;
}

interface Spark {
  view: Sprite;
  left: number;
}

/** What one engine's pantograph is asked to do this frame. */
export interface PantographState {
  collector: Collector | undefined;
  visible: boolean;
  /** tiles per second */
  speed: number;
  /** the depth of the body it stands on */
  z: number;
  tint: number;
  share: number;
}

export class Pantographs {
  private drawn = new Map<Container, Drawn[]>();
  private sparks: Spark[] = [];
  private seed = 1;
  winter: () => boolean = () => false;

  constructor(
    private readonly layer: Container,
    private readonly lines: OverheadLines,
  ) {}

  private random() {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  private make(): Drawn {
    const view = this.layer.addChild(new Container());
    // its own area, so that the chunk cull need not measure its parts each frame
    view.cullArea = new Rectangle(-48, -64, 96, 80);
    view.cullable = true;
    const parts = Array.from({ length: 8 }, () => {
      const s = new Sprite(Texture.WHITE);
      s.anchor.set(0, 0.5);
      return view.addChild(s);
    });
    return { view, parts, lift: 0, wire: null };
  }

  /** Draw the pantographs of the engine whose body sprite is `owner`. */
  draw(
    owner: Container,
    carrier: Carrier,
    fits: readonly PantographFit[],
    state: PantographState,
    dt: number,
  ) {
    let list = this.drawn.get(owner);
    if (!list) this.drawn.set(owner, (list = fits.map(() => this.make())));
    fits.forEach((fit, i) => {
      const d = list[i];
      if (!d) return;
      const foot = footOf(carrier, fit.at);
      if (!state.visible || !this.lines.seen(foot.x, foot.y)) {
        d.view.visible = false;
        // out of sight in a shed it is put away
        if (!state.visible) d.lift = 0;
        return;
      }
      const wire = this.lines.wireAt(
        foot.x,
        foot.y,
        Math.cos(carrier.angle),
        Math.sin(carrier.angle),
      );
      const usable = !!wire && wire.live && collectorCeiling(state.collector, wire.kind) !== null;
      d.lift = Math.min(1, Math.max(0, d.lift + (usable ? dt : -dt) / RISE_S));
      if (wire) d.wire = wire;
      else if (!d.lift) d.wire = null;
      const pose = pantographPose(carrier, fit, wire ?? d.wire, d.lift);
      this.paint(d, fit.kind, pose);
      d.view.visible = true;
      d.view.zIndex = state.z + 0.012;
      setOwnTint(d.view, state.tint, state.share);
      if (usable && d.lift === 1 && state.speed > 0.05) {
        const rate = this.winter() ? WINTER_SPARKS : SPARKS;
        if (this.random() < rate * dt) this.spark(pose.head, state.z + OVER_VEHICLE + 0.1);
      }
    });
  }

  private paint(d: Drawn, kind: PantographFit['kind'], pose: PantographPose) {
    const { base, head, along } = pose;
    d.view.position.set(base.x, base.y);
    const rel = (p: Vec2) => ({ x: p.x - base.x, y: p.y - base.y }),
      /** a point `t` tiles ahead of the foot, `up` of the way to the head */
      at = (t: number, up: number): Vec2 => ({
        x: along.x * t + (head.x - base.x) * up,
        y: along.y * t + (head.y - base.y) * up,
      }),
      top = rel(head),
      [p0, p1, p2, p3, p4, p5, p6, p7] = d.parts;
    for (const p of d.parts) p.visible = false;
    bar(p0, at(-0.14, 0), at(0.1, 0), 1.6, BASE);
    const foot = at(-0.12, 0);
    bar(p1, { x: foot.x - 1, y: foot.y }, { x: foot.x + 1, y: foot.y }, 2, INSULATOR);
    if (kind === 'pole') {
      bar(p2, at(-0.1, 0), top, 1, METAL);
      bar(p3, { x: top.x - 1, y: top.y }, { x: top.x + 1, y: top.y }, 2, HEAD);
      return;
    }
    if (kind === 'arm') {
      // one knee, bent towards the rear
      const knee = at(-0.17, 0.5);
      bar(p2, at(-0.08, 0), knee, 1.4, METAL);
      bar(p3, knee, top, 1, METAL);
      bar(p4, at(0.04, 0), at(-0.1, 0.45), 0.7, METAL);
    } else {
      const fore = at(0.17, 0.5),
        aft = at(-0.17, 0.5);
      bar(p2, at(-0.06, 0), aft, 1, METAL);
      bar(p3, aft, top, 1, METAL);
      bar(p4, at(0.06, 0), fore, 1, METAL);
      bar(p5, fore, top, 1, METAL);
    }
    const [a, b] = pose.bar.map(rel);
    bar(p6, a, b, 1.2, HEAD);
    // the horns at the ends of the head turn down
    bar(p7, b, { x: b.x + (b.x - a.x) * 0.15, y: b.y + (b.y - a.y) * 0.15 + 1.2 }, 0.8, HEAD);
  }

  private spark(at: Vec2, z: number) {
    let s = this.sparks.find((q) => q.left <= 0);
    if (!s) {
      const view = this.layer.addChild(new Sprite({ texture: Texture.WHITE, label: 'emissive' }));
      view.anchor.set(0.5);
      view.blendMode = 'add';
      s = { view, left: 0 };
      this.sparks.push(s);
    }
    s.left = SPARK_S;
    const size = 1.5 + this.random() * 1.5;
    s.view.setSize(size, size);
    s.view.tint = this.random() < 0.4 ? 0xffffff : 0x8fc8ff;
    s.view.position.set(at.x + (this.random() - 0.5) * 3, at.y + (this.random() - 0.5) * 1.5);
    s.view.zIndex = z;
    s.view.visible = true;
  }

  /** Put out the sparks that have burnt. */
  update(dt: number) {
    for (const s of this.sparks)
      if (s.left > 0) {
        s.left -= dt;
        if (s.left <= 0) s.view.visible = false;
      }
  }

  /** How far up the engine's pantographs are; for tests. */
  lifts(owner: Container): number[] {
    return (this.drawn.get(owner) ?? []).map((d) => d.lift);
  }

  drop(owner: Container) {
    for (const d of this.drawn.get(owner) ?? []) d.view.destroy({ children: true });
    this.drawn.delete(owner);
  }
}
