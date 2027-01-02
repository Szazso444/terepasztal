/**
 * The pantographs of electric engines, their rendered pictures (the atlas group `pantograph`) over
 * the engines' own: the feet stand on the roof (`pantographs` in locoFit.json), the bow's top meets
 * the contact wire of overheadLines.ts. It rises in about a second where the engine can draw from
 * the wire over it, through the pictures' heights, and folds where it cannot. Running, it throws a
 * small spark now and then, more of them in winter.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import { PANTOGRAPH, pantographBaseFrame, pantographFrame } from '../art/electric';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld, type Vec2 } from '../engine/iso';
import locoFitJson from '../data/locoFit.json';
import type { Collector } from '../data/content';
import { collectorCeiling } from '../sim/catenary';
import { multiplyTint, setOwnTint, steelNight, steelShare } from './atmosphere';
import { M_PX, TILE_M } from './overheadPlan';
import { OVER_VEHICLE, type Contact, type OverheadLines } from './overheadLines';
import { signature } from './signature';
import type { Ground } from './slope';
import { GLINT, glintStroke, StrokeMesh, stripTexture, type Stroke } from './wireStroke';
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
  kind: 'arm' | 'diamond';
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
/** Sparks a second while running, and in winter. */
const SPARKS = 0.6,
  WINTER_SPARKS = 2.5;
const SPARK_S = 0.09;
const SPARK_PAINTS = [0xffffff, 0x8fc8ff];
let sparkPaints: Texture | null = null;

/** The dark of the shadow it casts on the roof. */
let shadowPaint: Texture | null = null;
/** The half length of the base frame and of its shadow, metres. */
const FRAME_LONG_M = 0.5;
/** Where the shadow lies from what casts it, world px: the light is upper left. */
const SHADOW_OFF = { x: 1.8, y: 1.1 };

/** Where one pantograph is drawn, in world px. */
export interface PantographPose {
  /** the foot, on the roof */
  base: Vec2;
  /** where the bow's top is to be */
  head: Vec2;
  /** screen px of one tile towards the vehicle's front, on its roof */
  along: Vec2;
  /** how far it has risen, 0 to 1, eased */
  raised: number;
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
      : folded;
  return { base, head, along, raised: u };
}

/** The step whose height is nearest to `m` metres over the feet. */
export function stepOf(m: number): number {
  let best = 0;
  PANTOGRAPH.steps.forEach((h, i) => {
    if (Math.abs(h - m) < Math.abs(PANTOGRAPH.steps[best] - m)) best = i;
  });
  return best;
}

/**
 * The picture of a pantograph on a vehicle heading `angle` and where its feet are put: on the roof
 * while folded, and as it rises shifted so that the bow's top, at the height of the nearest step,
 * comes to the pose's head. A knee to the front is the picture half a turn on.
 */
export function pantographPicture(
  kind: PantographFit['kind'],
  angle: number,
  pose: PantographPose,
  kneeForward = false,
) {
  const { base, head, raised } = pose,
    step = stepOf((base.y - head.y) / M_PX),
    top = base.y - PANTOGRAPH.steps[step] * M_PX;
  return {
    frame: pantographFrame(kind, kneeForward ? angle + Math.PI : angle, step),
    step,
    x: base.x + (head.x - base.x) * raised,
    y: base.y + (head.y - top) * raised,
  };
}

/**
 * The soft dark the base frame casts to the lower right where the roof has none painted, in world
 * px from its foot. A painted frame has its shadow in the body's picture.
 */
export function shadowStrokes(pose: PantographPose, painted = false): Stroke[] {
  if (painted) return [];
  const at = (f: number): Vec2 => ({
    x: (pose.along.x * f) / TILE_M + SHADOW_OFF.x,
    y: (pose.along.y * f) / TILE_M + SHADOW_OFF.y,
  });
  return [{ pts: [at(-FRAME_LONG_M), at(FRAME_LONG_M)], width: 3.6, colour: 0, fade: 0.3 }];
}

/** Half the width of a pantograph's bow that takes the light, tiles. */
const BOW = 0.1;
/** The tint of a raised arm in winter. */
const WINTER_ARM = 0xb4bac6;

interface Drawn {
  view: Container;
  shadow: StrokeMesh;
  /** the signature of the strokes `shadow` holds */
  cast: string;
  /** the heading and paint `cast` was built from */
  castX?: number;
  castY?: number;
  castPainted?: boolean;
  /** the light edge of the head, the signature of its line and the heading it was built for */
  glint?: StrokeMesh;
  glinted?: string;
  glintAngle?: number;
  /** the frame on its insulators, for a roof with none painted */
  stand: Sprite | null;
  arms: Sprite;
  /** its foot and its depth by the body it stands on, this frame */
  foot: Vec2;
  z: number;
  lift: number;
  /** seconds its engine was out of view that the lift has yet to move by */
  owed: number;
  /** what it touched when it was last up, to fold from */
  wire: { sx: number; sy: number } | null;
}

interface Spark {
  view: StrokeMesh;
  left: number;
}

/** What one engine's pantograph is asked to do this frame. */
export interface PantographState {
  /** the level its line is on (`Train.levelAt`) */
  level?: number;
  collector: Collector | undefined;
  visible: boolean;
  /** tiles per second */
  speed: number;
  /** the depth of the body it stands on */
  z: number;
  /** the depth of its roof `at` tiles ahead of its middle, where the body is drawn in strips */
  zAt?: (at: number) => number;
  tint: number;
  /** 0 by day .. 1 in deep night */
  night?: number;
}

export class Pantographs {
  private drawn = new Map<Container, Drawn[]>();
  private sparks: Spark[] = [];
  private seed = 1;
  winter: () => boolean = () => false;

  constructor(
    private readonly layer: Container,
    private readonly lines: OverheadLines,
    private readonly atlas?: Pick<AtlasRegistry, 'has' | 'get'>,
  ) {}

  private random() {
    this.seed = (this.seed * 48271) % 2147483647;
    return this.seed / 2147483647;
  }

  private make(fit: PantographFit): Drawn {
    shadowPaint ??= stripTexture([0x2b3038]);
    const view = this.layer.addChild(new Container({ cullable: true })),
      shadow = view.addChild(new StrokeMesh([], this.lines.screenScale, shadowPaint)),
      stand = fit.painted ? null : view.addChild(new Sprite()),
      arms = view.addChild(new Sprite());
    return {
      view,
      shadow,
      cast: '',
      stand,
      arms,
      foot: { x: 0, y: 0 },
      z: 0,
      lift: 0,
      owed: 0,
      wire: null,
    };
  }

  /** Show `frame` on `s` with its anchor at (x, y); nothing where the atlas lacks it. */
  private show(s: Sprite, frame: string, x: number, y: number) {
    s.visible = !!this.atlas?.has(frame);
    if (!s.visible) return;
    const f = this.atlas!.get(frame);
    if (s.texture !== f.texture) {
      s.texture = f.texture;
      s.anchor.set(f.anchorX, f.anchorY);
    }
    s.position.set(x, y);
  }

  /** Render the pantographs on `owner`, or keep them from the screen as they are. */
  setRendered(owner: Container, on: boolean) {
    for (const d of this.drawn.get(owner) ?? []) d.view.renderable = on;
  }

  /**
   * Draw the pantographs of the engine whose body sprite is `owner`. `away` is how long the engine
   * was out of view: a lift moves by that too, so it is as if it had been drawn all along.
   */
  draw(
    owner: Container,
    carrier: Carrier,
    fits: readonly PantographFit[],
    state: PantographState,
    dt: number,
    away = 0,
  ) {
    let list = this.drawn.get(owner);
    if (!list) this.drawn.set(owner, (list = fits.map((f) => this.make(f))));
    fits.forEach((fit, i) => {
      const d = list[i];
      if (!d) return;
      d.owed += away;
      const foot = footOf(carrier, fit.at);
      d.z = (state.zAt?.(fit.at) ?? state.z) + 0.012;
      if (!state.visible || !this.lines.seen(foot.x, foot.y)) {
        d.view.visible = false;
        // out of sight in a shed it is put away
        if (!state.visible) d.lift = d.owed = 0;
        return;
      }
      const wire = this.lines.wireAt(
        foot.x,
        foot.y,
        Math.cos(carrier.angle),
        Math.sin(carrier.angle),
        state.level,
      );
      const usable = !!wire && wire.live && collectorCeiling(state.collector, wire.kind) !== null;
      const passed = dt + d.owed;
      d.owed = 0;
      d.lift = Math.min(1, Math.max(0, d.lift + (usable ? passed : -passed) / RISE_S));
      if (wire) d.wire = wire;
      else if (!d.lift) d.wire = null;
      const pose = pantographPose(carrier, fit, wire ?? d.wire, d.lift);
      const picture = pantographPicture(fit.kind, carrier.angle, pose, fit.kneeForward);
      d.shadow.position.set(pose.base.x, pose.base.y);
      d.shadow.rescale(this.lines.screenScale);
      // the shadow is told from the pose's own middle: it mostly stands as it did. Its strokes
      // follow from the pose's heading and the paint alone, so they are built only when those move
      if (pose.along.x !== d.castX || pose.along.y !== d.castY || fit.painted !== d.castPainted) {
        d.castX = pose.along.x;
        d.castY = pose.along.y;
        d.castPainted = fit.painted;
        const cast = shadowStrokes(pose, fit.painted),
          told = signature(cast);
        if (told !== d.cast) {
          d.cast = told;
          d.shadow.set(cast);
        }
      }
      if (d.stand) this.show(d.stand, pantographBaseFrame(carrier.angle), pose.base.x, pose.base.y);
      this.show(d.arms, picture.frame, picture.x, picture.y);
      // against snow the arm is a tone darker, or it is lost
      d.arms.tint = this.winter() ? WINTER_ARM : 0xffffff;
      d.view.visible = true;
      d.foot = foot;
      // the head takes a light edge along its bow where something is behind it
      const backed = d.lift > 0.5 && this.lines.behind(pose.head, d.z);
      if (backed && !d.glint) {
        d.glint = d.view.addChild(new StrokeMesh([], this.lines.screenScale));
        d.glint.tint = GLINT;
      }
      if (d.glint) {
        d.glint.visible = backed;
        if (backed) {
          d.glint.position.set(pose.head.x, pose.head.y);
          d.glint.rescale(this.lines.screenScale);
        }
        // the bow's line follows from the heading alone, so it is built only when that turns
        if (backed && carrier.angle !== d.glintAngle) {
          d.glintAngle = carrier.angle;
          const bow = tileToWorld(-Math.sin(carrier.angle) * BOW, Math.cos(carrier.angle) * BOW);
          const lines = [
            glintStroke([
              { x: -bow.x, y: -bow.y },
              { x: bow.x, y: bow.y },
            ]),
          ];
          const told = signature(lines);
          if (told !== d.glinted) {
            d.glinted = told;
            d.glint.set(lines);
          }
        }
      }
      d.view.zIndex = d.z;
      // a portal cuts the pantograph as it cuts the body under it
      if (d.view.mask !== owner.mask) d.view.mask = owner.mask;
      // steel takes the night as the masts do (`steelNight`)
      setOwnTint(
        d.view,
        multiplyTint(state.tint, steelNight(state.night ?? 0)),
        // the bow keeps more of its light than a mast: it is what meets the wire
        steelShare(state.night ?? 0) - 0.15 * (state.night ?? 0),
      );
      if (usable && d.lift === 1 && state.speed > 0.05) {
        const rate = this.winter() ? WINTER_SPARKS : SPARKS;
        if (this.random() < rate * dt) this.spark(pose.head, d.z + OVER_VEHICLE + 0.1);
      }
    });
  }

  /** Once every vehicle is in: a near engine's pantograph stands over the trains behind it. */
  settle() {
    for (const list of this.drawn.values())
      for (const d of list) {
        if (!d.view.visible || !d.view.renderable) continue;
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
    // the glow round it, which shows at night
    strokes.unshift({
      pts: [
        { x: -3, y: 0 },
        { x: 3, y: 0 },
      ],
      width: 8,
      colour: 1,
      fade: 0.25,
    });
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
    for (const d of this.drawn.get(owner) ?? []) d.view.destroy({ children: true });
    this.drawn.delete(owner);
  }
}
