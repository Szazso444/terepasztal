/**
 * The pantographs of electric engines, drawn in code over their pictures: the foot stands on the
 * roof (`pantographs` in locoFit.json), the head meets the contact wire of overheadLines.ts. It
 * rises in about a second where the engine can draw from the wire over it and folds where it
 * cannot. Running, it throws a small spark now and then, more of them in winter.
 */
import { Container, type Texture } from 'pixi.js';
import { tileToWorld, type Vec2 } from '../engine/iso';
import locoFitJson from '../data/locoFit.json';
import type { Collector } from '../data/content';
import { collectorCeiling } from '../sim/catenary';
import { setOwnTint } from './atmosphere';
import { M_PX, TILE_M } from './overheadPlan';
import { OVER_VEHICLE, type Contact, type OverheadLines } from './overheadLines';
import type { Ground } from './slope';
import { StrokeMesh, stripTexture, type Stroke } from './wireStroke';
import { snapTrainPixel } from './spriteFacing';

export interface PantographFit {
  /** tiles from the vehicle's middle, towards its front */
  at: number;
  /** tiles off its middle line, towards +y where the vehicle heads +x; 0 when missing */
  side?: number;
  /** its base frame is painted on the roof: only the arms and the head are drawn */
  painted?: boolean;
  /** metres above the rail where its foot stands */
  roof: number;
  kind: 'arm' | 'diamond' | 'pole';
  /** a single arm's knee points ahead instead of to the rear */
  kneeForward?: boolean;
}

/** The engines whose single arm stands with its knee to the front. */
const KNEE_AHEAD = new Set(['re460']);
/** The engines with no base frame painted on the roof: theirs is drawn. */
const BARE_ROOF = new Set(['ice1', 'nklj_aeg']);

/** The fitted pantographs of an engine; none without a row. */
export function pantographsOf(id: string): readonly PantographFit[] {
  const row = (locoFitJson as unknown as Record<string, { pantographs?: PantographFit[] }>)[id];
  const fits = row?.pantographs ?? [];
  return fits.map((f) => ({
    ...f,
    painted: !BARE_ROOF.has(id),
    ...(KNEE_AHEAD.has(id) && { kneeForward: true }),
  }));
}

/** Folded, the head lies this far over the roof, metres. */
export const FOLDED_M = 0.35;
/** Seconds to rise or fold. */
export const RISE_S = 1;
/** Half the bow's width and how far its bent horns reach past it, metres. */
const HEAD_HALF_M = 0.8,
  HORN_M = 0.32;
/** Sparks a second while running, and in winter. */
const SPARKS = 0.6,
  WINTER_SPARKS = 2.5;
const SPARK_S = 0.09;
const SPARK_PAINTS = [0xffffff, 0x8fc8ff];
let sparkPaints: Texture | null = null;

/** Its paints, the columns of one strip texture. */
const EDGE = 0,
  STEEL = 1,
  LIT = 2,
  INSULATOR = 3,
  FRAME = 4;
// mid grey steel, lit from the upper left; the frame as dark as the roofs
const PAINTS = [0x2b3038, 0x7d8793, 0xb9c2cb, 0x5e3a33, 0x3a3e45];
let paints: Texture | null = null;

/** The insulators' and the base frame's half length and half width, metres. */
const FRAME_M = { long: 0.5, wide: 0.34, up: 0.17 };
/** Where the frame's shadow lies from it on the roof, world px: the light is upper left. */
const SHADOW_OFF = { x: 1.8, y: 1.1 };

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
  /** and of one tile across it */
  across: Vec2;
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
  fit: Pick<PantographFit, 'at' | 'roof' | 'side'>,
  wire: Pick<Contact, 'sx' | 'sy'> | null,
  lift: number,
): PantographPose {
  const cos = Math.cos(c.angle),
    sin = Math.sin(c.angle),
    w = tileToWorld(c.x, c.y),
    grade = c.ground.sgx * cos + c.ground.sgy * sin,
    ahead = tileToWorld(cos, sin),
    along = { x: ahead.x, y: ahead.y + grade },
    across = tileToWorld(-sin, cos),
    side = fit.side ?? 0,
    base = {
      x: snapTrainPixel(w.x) + along.x * fit.at + across.x * side,
      y: snapTrainPixel(w.y) + c.ground.dz + along.y * fit.at + across.y * side - fit.roof * M_PX,
    },
    folded = { x: base.x, y: base.y - FOLDED_M * M_PX },
    u = wire ? lift * lift * (3 - 2 * lift) : 0,
    head = wire
      ? { x: folded.x + (wire.sx - folded.x) * u, y: folded.y + (wire.sy - folded.y) * u }
      : folded,
    half = HEAD_HALF_M / TILE_M;
  return {
    base,
    head,
    bar: [
      { x: head.x - across.x * half, y: head.y - across.y * half },
      { x: head.x + across.x * half, y: head.y + across.y * half },
    ],
    along,
    across,
  };
}

/**
 * The lines of a pantograph in world px from its foot: its soft shadow on the roof, the base frame
 * on its insulators, the arms through their knee, and the head square across the track with its
 * horns turned down, its middle where the wire is. The arms are steel bars that taper, each with a
 * dark lower edge and a lit upper one.
 */
export function pantographStrokes(
  kind: PantographFit['kind'],
  pose: PantographPose,
  knee = -1,
  painted = false,
) {
  const { base, head, along, across } = pose,
    top = { x: head.x - base.x, y: head.y - base.y },
    /** `f` metres ahead of the foot, `l` across, `up` of the way to the head, `h` metres over it */
    at = (f: number, l = 0, up = 0, h = 0): Vec2 => ({
      x: (along.x * f + across.x * l) / TILE_M + top.x * up,
      y: (along.y * f + across.y * l) / TILE_M + top.y * up - h * M_PX,
    }),
    out: Stroke[] = [],
    line = (a: Vec2, b: Vec2, width: number, colour: number, taper = width) =>
      out.push({ pts: [a, b], width, colour, taper }),
    /** a steel bar from `from` px wide to `to` px: dark edge below, lit edge up and left */
    bar = (a: Vec2, b: Vec2, from: number, to = from) => {
      const off = (p: Vec2, d: number) => ({ x: p.x + d * 0.5, y: p.y + d });
      line(off(a, from * 0.35), off(b, to * 0.35), from, EDGE, to);
      line(a, b, from * 0.75, STEEL, to * 0.75);
      line(off(a, -from * 0.25), off(b, -to * 0.25), from * 0.35, LIT, to * 0.35);
    },
    shade = (a: Vec2, b: Vec2, width: number, fade: number) => {
      const on = (p: Vec2) => ({ x: p.x + SHADOW_OFF.x, y: p.y + SHADOW_OFF.y });
      out.push({ pts: [on(a), on(b)], width, colour: EDGE, fade });
    },
    { long, wide, up } = FRAME_M,
    /** how far along the roof the knee of a single arm stands, metres */
    reach = knee * 1.6;
  if (kind === 'arm') shade(at(-knee * 0.4, 0), at(reach, 0), 1.4, 0.3);
  // the frame on its four insulators, and the dark it casts where it stands
  if (!painted) {
    shade(at(-long, 0), at(long, 0), 3.6, 0.3);
    for (const l of [-wide, wide])
      out.push({ pts: [at(-long, l), at(long, l)], width: 1.8, colour: EDGE, fade: 0.45 });
    for (const f of [-long, long])
      for (const l of [-wide, wide]) line(at(f, l), at(f, l, 0, up), 0.9, INSULATOR, 0.7);
    for (const l of [-wide, wide]) line(at(-long, l, 0, up), at(long, l, 0, up), 0.8, FRAME);
    for (const f of [-long, long]) line(at(f, -wide, 0, up), at(f, wide, 0, up), 0.8, FRAME);
  }
  if (kind === 'pole') {
    bar(at(-long, 0, 0, up), at(0, 0, 1), 1.3, 0.8);
  } else if (kind === 'arm') {
    // the lower arm runs back to a knee well behind the frame, the upper one forward to the bow:
    // an open triangle against whatever stands behind
    const joint = at(reach, 0, 0.52);
    line(at(-knee * 0.1, 0, 0, up), at(reach * 0.8, 0, 0.45), 0.45, EDGE);
    bar(at(-knee * 0.4, 0, 0, up), joint, 1.6, 1.15);
    bar(joint, at(0, 0, 1), 1, 0.7);
    line(at(reach, -0.14, 0.52), at(reach, 0.14, 0.52), 1.5, FRAME);
  } else {
    // a rhombus on edge along the track: two arms out to their knees, two back to the bow
    for (const side of [-1, 1]) {
      const joint = at(side * 1.35, 0, 0.52);
      bar(at(side * 0.15, 0, 0, up), joint, 1.25, 0.95);
      bar(joint, at(0, 0, 1), 0.9, 0.7);
    }
  }
  // the bow square across the track, its horns bent out and down
  const a = at(0, -HEAD_HALF_M, 1),
    b = at(0, HEAD_HALF_M, 1);
  bar(a, b, 1.15);
  for (const side of [-1, 1]) {
    const end = side < 0 ? a : b,
      bend = at(0, side * (HEAD_HALF_M + HORN_M * 0.6), 1, -0.07);
    line(end, bend, 0.75, STEEL);
    line(bend, at(0, side * (HEAD_HALF_M + HORN_M), 1, -0.34), 0.75, EDGE, 0.55);
  }
  return out;
}

interface Drawn {
  view: StrokeMesh;
  /** its foot and its depth by the body it stands on, this frame */
  foot: Vec2;
  z: number;
  lift: number;
  /** what it touched when it was last up, to fold from */
  wire: { sx: number; sy: number } | null;
}

interface Spark {
  view: StrokeMesh;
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
    paints ??= stripTexture(PAINTS);
    const view = this.layer.addChild(new StrokeMesh([], this.lines.screenScale, paints));
    return { view, foot: { x: 0, y: 0 }, z: 0, lift: 0, wire: null };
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
      d.view.position.set(pose.base.x, pose.base.y);
      d.view.rescale(this.lines.screenScale);
      d.view.set(pantographStrokes(fit.kind, pose, fit.kneeForward ? 1 : -1, fit.painted));
      d.view.visible = true;
      d.foot = foot;
      d.z = state.z + 0.012;
      d.view.zIndex = d.z;
      // a portal cuts the pantograph as it cuts the body under it
      if (d.view.mask !== owner.mask) d.view.mask = owner.mask;
      setOwnTint(d.view, state.tint, state.share);
      if (usable && d.lift === 1 && state.speed > 0.05) {
        const rate = this.winter() ? WINTER_SPARKS : SPARKS;
        if (this.random() < rate * dt) this.spark(pose.head, state.z + OVER_VEHICLE + 0.1);
      }
    });
  }

  /** Once every vehicle is in: a near engine's pantograph stands over the trains behind it. */
  settle() {
    for (const list of this.drawn.values())
      for (const d of list) {
        if (!d.view.visible) continue;
        const z = this.lines.over(d.foot.x, d.foot.y, d.z);
        if (d.view.zIndex !== z) d.view.zIndex = z;
      }
  }

  /** A spark: a white-hot core and a few blue rays, its own light at night. */
  private spark(at: Vec2, z: number) {
    let s = this.sparks.find((q) => q.left <= 0);
    if (!s) {
      sparkPaints ??= stripTexture(SPARK_PAINTS);
      const view = this.layer.addChild(new StrokeMesh([], this.lines.screenScale, sparkPaints));
      view.label = 'emissive';
      view.blendMode = 'add';
      s = { view, left: 0 };
      this.sparks.push(s);
    }
    s.left = SPARK_S;
    const strokes: Stroke[] = [
      {
        pts: [
          { x: -1.4, y: 0 },
          { x: 1.4, y: 0 },
        ],
        width: 2.4,
        colour: 0,
      },
    ];
    const turn = this.random() * Math.PI;
    for (let i = 0; i < 5; i++) {
      const a = turn + (i * Math.PI * 2) / 5,
        reach = 3 + this.random() * 4;
      strokes.push({
        pts: [
          { x: 0, y: 0 },
          { x: Math.cos(a) * reach, y: Math.sin(a) * reach * 0.7 },
        ],
        width: 0.8,
        colour: 1,
      });
    }
    s.view.rescale(this.lines.screenScale);
    s.view.set(strokes);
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
    for (const d of this.drawn.get(owner) ?? []) d.view.destroy();
    this.drawn.delete(owner);
  }
}
