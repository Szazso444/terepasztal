/**
 * The overhead line on screen (overheadPlan.ts), in the depth-sorted object layer. Each tile's
 * wire, each mast and each bracket is a picture of its own, built once and sorted where it stands.
 * A vehicle is sorted by the middle of its body, so a long one would be drawn over the wire ahead
 * of its middle: the pieces over a vehicle are raised to just over it while it is under them, and
 * a mast behind its track is lowered under it. What stands before the train stays before the wire.
 */
import { Container, Graphics, Rectangle, Sprite } from 'pixi.js';
import { depthKey, tileToWorld, type Vec2 } from '../engine/iso';
import type { AtlasRegistry } from '../engine/atlas';
import type { SupplyKind } from '../sim/catenary';
import {
  mastEndFrame,
  mastFrame,
  MAST_TURNS,
  shedAnchorFrame,
  STAY_ANCHOR_FRAME,
} from '../art/electric';
import { setOwnTint, steelNight, steelShare } from './atmosphere';
import { BLEND_PX, edgeStrokes, outside, type Behind } from './glint';
import { bodyBox, outsideBody, type ScreenBody } from './powerLines';
import { signature } from './signature';
import {
  drawInsulator,
  moonlit,
  OVERHEAD_DEAD,
  OVERHEAD_LIVE,
  GLINT,
  Rescaler,
  SHADOW_DEEPEN,
  trackShadow,
  RIM_ALPHA,
  RIM_TINT,
  StrokeMesh,
  WEIGHT,
  WIRE_DEAD,
  WIRE_LIVE,
  type Stroke,
  type View,
} from './wireStroke';
import {
  M_PX,
  MAST_M,
  MAST_REACH,
  planOverhead,
  planSteps,
  onBed,
  type OverheadSource,
  type Feeder,
  type MastPlan,
  type OverheadPlan,
  type WallAnchor,
  type WireEnd,
  type WireKind,
  type WirePiece,
  type WirePoint,
} from './overheadPlan';

export { WIRE_DEAD, WIRE_LIVE };
const STEEL = 0x8a9097;
const STEEL_DARK = 0x565c64;
/** The tiles round a vehicle a wire's edge can reach into. */
const REACH = 3;
/** How far a vehicle moves before the wires' edges are told again, world px. */
const MOVE_PX = 2,
  /** and how long a frame works at telling them, ms */
  EDGE_MS = 1;
/** Items signed between two looks at the clock, and how often a plan is begun again. */
const SIGNED = 32,
  RESTARTS = 4;
/** Tiles of straight wire drawn as one picture. */
const ALONG = 2;
/** A ghost of wires about to be hung. */
const GHOST_TINT = 0x9fd8ff;

/** The depth layers of what stands over a tile: a mast as the decor beside track, the wire over it. */
const MAST_LAYER = 13;
const WIRE_LAYER = 16.2;
/** How far over a vehicle's part its wire is drawn, past the cargo laid on it. */
export const OVER_VEHICLE = 1.2;

/** A vehicle this far to the side of a piece is on another line, tiles. */
const BESIDE = 0.45;
/** How far past a body's ends the pieces still sort with it, tiles. */
const PAST = 0.35;
/** A line this far toward the camera still hangs before a vehicle's picture, tiles. */
const BEFORE = 2.2;

interface Item {
  view: Container;
  sig: string;
  /** its own depth */
  z: number;
  /** what a vehicle under it does: lifts it over, or (a mast behind its track) pushes it under */
  way: 'over' | 'under';
  /** points of the line it hangs over, tiles */
  at: Vec2[];
  /** the depth asked for this frame; NaN when no vehicle is there */
  want: number;
  tunnel: boolean;
  /** the depth it stays under, for a building before it */
  cap?: number;
  /** the depth it stays over, for a building behind it */
  floor?: number;
  /** the level of its line, and whether that is a stretch's, a ramp too */
  level?: number;
  held?: boolean;
  /** it hangs over its own line only (a post), or also before the lines behind */
  wide: boolean;
  /** the last body it was measured against (`cover`) */
  asked?: number;
  /** a steel part, which takes the night as all of them do */
  steel?: boolean;
  /** a wire's colour by day */
  wire?: number;
  /** a mast's left edge and brackets, which the moon catches */
  edge?: Stroke[];
  lit?: StrokeMesh;
  /** a mast's shadow where it falls over a track */
  cast?: StrokeMesh;
  castFor?: string;
  /** a wire's lines, which take a light edge where something is behind them */
  edged?: readonly Stroke[];
  /** the vehicles near enough to light the edge, by their places among the frame's */
  near?: Set<number>;
  /** the screen box of `edged` */
  bounds?: Behind['box'];
  /** the buildings behind it */
  back?: readonly Behind[];
  /** the light edge as it is drawn, and what it was drawn for */
  glint?: StrokeMesh;
  glintFor?: string;
}

/** Where the contact wire crosses a collector: its drawn point and the piece's supply. */
export interface Contact {
  sx: number;
  sy: number;
  x: number;
  y: number;
  kind: WireKind;
  live: boolean;
}

export class OverheadLines {
  private items = new Map<string, Item>();
  /** items by the tiles of the line under them */
  private byTile = new Map<number, Item[]>();
  private wireByTile = new Map<number, WirePiece[]>();
  private raised = new Set<Item>();
  private wanted = new Set<Item>();
  private glass = false;
  private source: (() => OverheadSource) | null = null;
  private stale = false;
  private surface = 0;
  private ghostView: Container | null = null;
  private ghostKey = '';
  private bodies = 0;
  private night = 0;
  /** the vehicle bodies of this frame */
  private under: { x: number; y: number; cos: number; sin: number; half: number; z: number }[] = [];
  /** device px per world px */
  private scale = 2;
  /** a plan being worked out, a little each frame */
  private job: Generator<void, void> | null = null;
  /** how long a frame works at it, ms; how often it was begun again before it was done */
  budgetMs = 3;
  /** a line of fewer pictures than this is planned at once: it takes no longer than a frame */
  sliceFrom = 200;
  private restarts = 0;
  /** nothing of this world is shown yet */
  private fresh = true;
  /** the signatures of a plan's items, told while it was being worked out */
  private told = new WeakMap<object, string>();
  private grouped = new WeakMap<
    OverheadPlan,
    { groups: WirePiece[][]; byTile: Map<number, WirePiece[]> }
  >();
  /** the screen rectangle in world px, when known: nothing is worked out for what is outside it */
  view: View = () => null;
  private readonly rescaler = new Rescaler();

  constructor(
    private readonly layer: Container,
    private readonly atlas?: Pick<AtlasRegistry, 'has' | 'get'>,
  ) {}

  /** Hang the wires of the world `source` tells of; `refresh` says when it has changed. */
  follow(source: () => OverheadSource) {
    this.source = source;
    this.stale = true;
    this.fresh = true;
    this.job = null;
  }

  refresh() {
    this.stale = true;
  }

  /**
   * Once a frame: build what changed since the last one. `surface` moves with the ground. A big
   * line's plan takes several frames, and the wires stay as they were until it is done; the first
   * one, and one the world kept changing under, is done at once.
   */
  update(surface: number) {
    if (!this.source) return;
    if (this.stale || surface !== this.surface) {
      this.stale = false;
      this.surface = surface;
      this.restarts = this.job ? this.restarts + 1 : 0;
      this.job = this.plan(this.source());
    }
    if (!this.job) return;
    const atOnce = this.fresh || this.items.size < this.sliceFrom || this.restarts > RESTARTS,
      until = performance.now() + this.budgetMs;
    while (!this.job.next().done) if (!atOnce && performance.now() >= until) return;
    this.job = null;
    this.fresh = false;
  }

  /** Plan, sign every item, and show what changed. */
  private *plan(source: OverheadSource): Generator<void, void> {
    this.track = source.track;
    const plan = yield* planSteps(source);
    const groups = together(plan.wires);
    const byTile = new Map<number, WirePiece[]>();
    let done = 0;
    for (const pieces of groups) {
      this.told.set(pieces[0], signature(ofWires(pieces)));
      fileWires(byTile, pieces);
      if (++done % SIGNED === 0) yield;
    }
    for (const m of plan.masts) {
      this.told.set(m, signature(ofMast(m)));
      if (++done % SIGNED === 0) yield;
    }
    this.grouped.set(plan, { groups, byTile });
    this.set(plan);
  }

  /**
   * Show in `overlay` the wires and masts that would hang over `tiles`, which have no wire yet;
   * an empty list takes the ghost down.
   */
  ghost(overlay: Container, tiles: readonly { x: number; y: number }[], kind: SupplyKind) {
    const key = tiles.length ? `${kind}:${tiles.map((t) => `${t.x},${t.y}`).join(';')}` : '';
    if (key === this.ghostKey && !this.ghostView?.destroyed) return;
    this.ghostKey = key;
    this.ghostView?.destroy({ children: true });
    this.ghostView = null;
    if (!key || !this.source) return;
    const wired = tiles.map((t) => ({ x: t.x, y: t.y, kind }));
    this.ghostView = overlay.addChild(ghostOverhead(planOverhead({ ...this.source(), wired })));
  }

  get screenScale() {
    return this.scale;
  }

  /** At night all the steel takes one colour (`steelNight`), and the wires one as dark. */
  setNight(night: number) {
    if (Math.abs(night - this.night) < 0.04) return;
    this.night = night;
    for (const item of this.items.values()) this.shade(item);
  }

  /** At night a mast's left edge and brackets take the wires' cool light. */
  private rim(item: Item) {
    if (!item.edge) return;
    if (this.night < 0.3) {
      item.lit?.destroy();
      item.lit = undefined;
      return;
    }
    if (!item.lit) {
      item.lit = this.stroked(item.edge, RIM_TINT);
      item.lit.label = 'emissive';
      item.lit.tint = RIM_TINT;
    }
    item.lit.alpha = RIM_ALPHA * this.night;
    item.lit.zIndex = item.view.zIndex + 0.0005;
  }

  private shade(item: Item) {
    if (item.steel) setOwnTint(item.view, steelNight(this.night), steelShare(this.night));
    if (item.wire !== undefined) {
      // by day dark with a pale upper edge on the contact wire; by night lit like every wire
      const day = this.night < 0.5,
        tint = day
          ? item.wire === WIRE_LIVE
            ? OVERHEAD_LIVE
            : OVERHEAD_DEAD
          : moonlit(item.wire, this.night);
      setOwnTint(item.view, tint, 1 - this.night);
      if (item.view instanceof StrokeMesh) item.view.setLit(!day);
    }
    this.rim(item);
    if (item.cast) item.cast.alpha = SHADOW_DEEPEN.alpha * (1 - this.night);
  }

  /**
   * Draw the light edge of `item` for what is behind it, or take it away; it is built again only
   * when what it would show has changed. At night the wires are light themselves.
   */
  private lightEdge(item: Item, vehicles: readonly Behind[]) {
    const things = item.back ? [...item.back, ...vehicles] : vehicles,
      { strokes, told } =
        this.night >= 0.5
          ? { strokes: [], told: '' }
          : edgeStrokes(item.edged!, things, BLEND_PX / this.scale);
    if (!strokes.length) {
      item.glint?.destroy();
      item.glint = item.glintFor = undefined;
      return;
    }
    if (!item.glint) item.glint = this.stroked(strokes, GLINT);
    else if (item.glintFor !== told) item.glint.set(strokes);
    item.glintFor = told;
    item.glint.zIndex = item.view.zIndex + 0.001;
    item.glint.renderable = item.view.renderable;
  }

  /** the vehicles of the last frame on the screen */
  private screen: readonly ScreenBody[] = [];
  private track: OverheadSource['track'] | null = null;
  /** the layer over the track and under all that stands, where one is given */
  ground: Container | null = null;
  /** the pictures of the buildings, which a wire before one is lit against */
  buildings: () => Iterable<Container> = () => [];
  /** the wires whose edge is to be told again, the longest waiting first */
  private due = new Set<Item>();
  /** how long a frame works at them, ms; one is always done */
  edgeMs = EDGE_MS;
  /** each vehicle as last looked at, by its place among them, and the wires near it */
  private stood: { place: number; wires: Item[] }[] = [];
  private lit = '';
  /** the pictures changed: what is behind each wire is found again */
  private edgesStale = true;
  /** How many wires' edges have been told; for tests and measures. */
  glints = 0;

  /**
   * Once the frame's vehicles are in (`cover`, `end`): the wires take their light edge where one is
   * behind them. Only the wires near a vehicle that moved are told again, a few each frame
   * (`edgeMs`), so that no frame pays for all of them; with nothing moving nothing is done.
   */
  glint(bodies: readonly ScreenBody[]) {
    this.screen = bodies;
    const until = performance.now() + this.edgeMs,
      // a new scale changes how long the blend is, and the night puts the edges out
      lit = `${this.scale},${this.night >= 0.5}`;
    if (this.edgesStale) {
      this.stood = [];
      this.findBackdrops();
      this.edgesStale = false;
    }
    if (lit !== this.lit) {
      this.lit = lit;
      this.stood = [];
      for (const item of this.items.values()) {
        // the vehicles near it are found anew below: one that has gone since is not asked for
        item.near = undefined;
        if (item.glint || item.back) this.due.add(item);
      }
    }
    for (let i = 0; i < bodies.length; i++) {
      const { a, b } = bodies[i],
        // moved: a step of the blend further, for the edge looks the same before
        place = ((at(a.x) * 137 + at(a.y)) * 1009 + at(b.x) * 31 + at(b.y)) % 1000000007;
      if (this.stood[i]?.place === place) continue;
      this.leave(i);
      const wires = this.wiresNear(bodies[i]);
      for (const item of wires) {
        (item.near ??= new Set()).add(i);
        this.due.add(item);
      }
      this.stood[i] = { place, wires };
    }
    for (let i = bodies.length; i < this.stood.length; i++) this.leave(i);
    this.stood.length = bodies.length;
    for (const item of this.due) {
      this.due.delete(item);
      this.glints++;
      this.lightEdge(item, this.behindIt(item, bodies));
      if (performance.now() >= until) break;
    }
  }

  /** Forget where vehicle `i` stood: the wires it was near are to be told again. */
  private leave(i: number) {
    for (const item of this.stood[i]?.wires ?? []) {
      if (!item.near?.delete(i)) continue;
      this.due.add(item);
    }
  }

  /** The wires near enough to the picture of `body` for their edge to reach it. */
  private wiresNear(body: ScreenBody): Item[] {
    const { from, to } = body,
      found: Item[] = [];
    if (!from || !to) return found;
    const box = bodyBox(body),
      ramp = BLEND_PX / this.scale,
      seen = new Set<Item>();
    for (
      let y = Math.round(Math.min(from.y, to.y)) - REACH;
      y <= Math.max(from.y, to.y) + REACH;
      y++
    )
      for (
        let x = Math.round(Math.min(from.x, to.x)) - REACH;
        x <= Math.max(from.x, to.x) + REACH;
        x++
      )
        for (const item of this.byTile.get(tileKey(x, y)) ?? []) {
          if (!item.edged || seen.has(item)) continue;
          seen.add(item);
          // only what comes within the blend of the vehicle's picture
          const b = (item.bounds ??= boundsOf(item.edged));
          if (
            b.x0 <= box.x1 + ramp &&
            b.x1 >= box.x0 - ramp &&
            b.y0 <= box.y1 + ramp &&
            b.y1 >= box.y0 - ramp
          )
            found.push(item);
        }
    return found;
  }

  /** The vehicles behind the wire of `item`, and whether each is of its own track. */
  private behindIt(item: Item, bodies: readonly ScreenBody[]): Behind[] {
    const things: Behind[] = [];
    for (const i of item.near ?? []) {
      const body = bodies[i],
        { from, to } = body;
      // one that is drawn over the wire is not behind it
      if (!from || !to || !(body.z < item.view.zIndex)) continue;
      const dx = to.x - from.x,
        dy = to.y - from.y,
        long = Math.hypot(dx, dy) || 1,
        own = item.at.some(
          (q) => Math.abs((q.x - from.x) * dy - (q.y - from.y) * dx) / long < BESIDE,
        );
      things.push({ away: (p) => outsideBody(p, body), box: bodyBox(body), other: !own });
    }
    return things;
  }

  /** Tell each wire the buildings behind it. */
  private findBackdrops() {
    const built: (Behind & { z: number })[] = [];
    for (const sprite of this.buildings()) built.push(outlineOf(sprite as Sprite));
    for (const item of this.items.values()) {
      if (!item.edged) continue;
      let back: Behind[] | undefined;
      for (const b of built)
        if (b.z < item.z && item.edged.some((s) => s.pts.some((p) => b.away(p) === 0)))
          (back ??= []).push(b);
      const had = !!item.back;
      item.back = back;
      item.near = undefined;
      if (back || had || item.glint) this.due.add(item);
    }
  }

  /** Is something behind a thing high over tile (x, y) at screen point `at`, drawn at depth `z`? */
  behind(at: Vec2, z: number): boolean {
    return this.screen.some((b) => b.z < z - 0.5 && outsideBody(at, b) === 0);
  }

  /** The screen scale moved: every wire keeps at least a pixel. */
  zoom(scale: number) {
    if (scale === this.scale) return this.rescaler.tick(this.view);
    this.scale = scale;
    this.rescaler.all(this.views(), scale, this.view);
  }

  private *views() {
    for (const item of this.items.values()) {
      yield item.view;
      if (item.lit) yield item.lit;
      if (item.glint) yield item.glint;
      if (item.cast) yield item.cast;
    }
  }

  /** Show `plan`; only what changed is built again. */
  set(plan: OverheadPlan) {
    // the buildings may be others too
    this.edgesStale = true;
    const seen = new Set<string>();
    this.byTile.clear();
    const ready = this.grouped.get(plan);
    this.wireByTile = ready?.byTile ?? new Map();
    for (const pieces of ready?.groups ?? together(plan.wires)) {
      const sig = this.told.get(pieces[0]) ?? signature(ofWires(pieces));
      const item = this.keep(seen, `w:${pieces[0].key}`, sig, () => this.wire(pieces));
      this.file(this.byTile, item, item.at);
      if (!ready) fileWires(this.wireByTile, pieces);
    }
    for (const m of plan.masts) {
      const sig = this.told.get(m) ?? signature(ofMast(m));
      const post = this.keep(seen, `m:${m.key}`, sig, () => this.post(m));
      this.deepen(post, m.base);
      this.file(this.byTile, post, post.at);
      // a picture with its bracket needs no drawn one
      if (!this.pictured(m)) {
        const arm = this.keep(seen, `a:${m.key}`, sig, () => this.arm(m));
        this.file(this.byTile, arm, arm.at);
      }
      if (m.stay) {
        const stay = this.keep(seen, `s:${m.key}`, sig, () => this.stay(m));
        this.file(this.byTile, stay, stay.at);
      }
    }
    // the end mast's picture has the insulators; without it they are drawn
    if (!this.atlas?.has(mastEndFrame(0)))
      for (const e of plan.ends ?? [])
        this.keep(seen, `u:${e.key}`, signature([e.contact, e.carrier, e.cap]), () =>
          this.shackles(e),
        );
    for (const a of plan.anchors ?? []) {
      const sig = signature([a.contact, a.carrier, a.live, a.cap]);
      this.keep(seen, `n:${a.key}`, sig, () => this.anchor(a));
    }
    for (const f of plan.feeders) {
      this.keep(seen, `f:${f.key}`, signature([f.points, f.live]), () => this.feeder(f));
      for (const [i, top] of [f.points[0], f.points[f.points.length - 1]].entries())
        this.keep(seen, `i:${top.x},${top.y}`, '', () => this.insulator(top, f.feet[i]));
    }
    for (const [key, item] of this.items)
      if (!seen.has(key)) {
        this.drop(item);
        this.items.delete(key);
      }
  }

  private keep(seen: Set<string>, key: string, sig: string, make: () => Omit<Item, 'sig'>): Item {
    seen.add(key);
    const old = this.items.get(key);
    if (old && old.sig === sig) return old;
    if (old) this.drop(old);
    const item = { ...make(), sig };
    item.z = Math.min(Math.max(item.z, item.floor ?? -Infinity), item.cap ?? Infinity);
    item.view.zIndex = item.z;
    item.view.renderable = !item.tunnel || this.glass;
    this.items.set(key, item);
    this.shade(item);
    return item;
  }

  private drop(item: Item) {
    this.raised.delete(item);
    this.wanted.delete(item);
    item.lit?.destroy();
    item.glint?.destroy();
    item.cast?.destroy();
    this.due.delete(item);
    item.view.destroy({ children: true });
  }

  private file(into: Map<number, Item[]>, item: Item, at: readonly Vec2[]) {
    const keys = new Set(at.map((p) => tileKey(p.x, p.y)));
    for (const k of keys) push(into, k, item);
  }

  private stroked(strokes: Stroke[], tint: number): StrokeMesh {
    const mesh = this.layer.addChild(new StrokeMesh(strokes, this.scale));
    setOwnTint(mesh, tint);
    return mesh;
  }

  private wire(pieces: readonly WirePiece[]): Omit<Item, 'sig'> {
    const w = pieces[0],
      at = pieces.flatMap((p) => p.contact),
      mid = {
        x: at.reduce((sum, p) => sum + p.x, 0) / at.length,
        y: at.reduce((sum, p) => sum + p.y, 0) / at.length,
      };
    return {
      view: this.stroked(pieces.flatMap(wireStrokes), w.live ? WIRE_LIVE : WIRE_DEAD),
      wire: w.live ? WIRE_LIVE : WIRE_DEAD,
      // the two wires, not the droppers between them
      edged: pieces.flatMap((p) => wireStrokes(p).slice(0, 2)).filter((s) => s.pts.length > 1),
      z: depthKey(mid.x, mid.y, WIRE_LAYER),
      way: 'over',
      at,
      want: NaN,
      tunnel: w.tunnel,
      cap: w.cap,
      floor: w.floor,
      level: w.level,
      held: w.held,
      wide: true,
    };
  }

  /** The mast picture whose bracket reaches the wire, where one does. */
  private pictured(m: MastPlan): string | null {
    const turn = (Math.PI * 2) / MAST_TURNS,
      off = Math.abs(m.toTrack - Math.round(m.toTrack / turn) * turn),
      frame = mastFrame(m.toTrack);
    // a picture's bracket is at the open line's height
    // the post at a line's end has no bracket, only an insulator towards each wire
    if (m.end)
      return (
        [mastEndFrame(m.toTrack), 'structures/mast_post'].find((f) => this.atlas?.has(f)) ?? null
      );
    return !m.low && off < 0.2 && Math.abs(m.reach - MAST_REACH) < 0.02 && this.atlas?.has(frame)
      ? frame
      : null;
  }

  /** Lay a mast's shadow once more where it crosses the rails. */
  private deepen(post: Item, foot: Vec2) {
    const track = this.track;
    if (!this.ground || !track) return;
    const strokes = trackShadow(foot, (x, y) => onBed(track, x, y)),
      told = strokes.map((s) => `${s.pts[0].x},${s.pts[s.pts.length - 1].x}`).join(';');
    if (post.castFor === told) return;
    post.castFor = told;
    post.cast?.destroy();
    post.cast = undefined;
    if (!strokes.length) return;
    post.cast = this.ground.addChild(new StrokeMesh(strokes, this.scale));
    post.cast.tint = SHADOW_DEEPEN.colour;
    post.cast.alpha = SHADOW_DEEPEN.alpha * (1 - this.night);
  }

  private post(m: MastPlan): Omit<Item, 'sig'> {
    const view = this.layer.addChild(
      mastPicture(this.atlas, m.base, this.pictured(m) ?? 'structures/mast_post'),
    );
    const left = m.base.x - 1.3,
      post: Stroke = {
        pts: [
          { x: left, y: m.base.y - 1 },
          { x: left, y: m.base.y - MAST_M * M_PX },
        ],
        width: 0.6,
        fine: true,
      };
    return {
      view,
      steel: true,
      edge: [
        post,
        ...m.arm.slice(1, 3).map((pts) => ({
          pts: pts.map((p) => ({ x: p.x, y: p.y - 0.7 })),
          width: 0.5,
          fine: true,
        })),
      ],
      z: depthKey(m.foot.x, m.foot.y, MAST_LAYER),
      way: m.far ? 'under' : 'over',
      at: [m.over],
      want: NaN,
      tunnel: false,
      cap: m.cap,
      floor: m.floor,
      level: m.level,
      held: m.held,
      wide: false,
    };
  }

  /** The bracket, sorted with its mast by the mast's own place, over the trains it reaches over. */
  private arm(m: MastPlan): Omit<Item, 'sig'> {
    const strokes = m.arm.map((pts, i) => ({
      pts,
      width: i < 2 ? WEIGHT.bracket : WEIGHT.stay,
    }));
    return {
      view: this.stroked(strokes, STEEL),
      steel: true,
      z: depthKey(m.foot.x, m.foot.y, MAST_LAYER) + 0.002,
      way: 'over',
      at: [m.over],
      want: NaN,
      tunnel: false,
      cap: m.cap,
      floor: m.floor,
      level: m.level,
      held: m.held,
      wide: true,
    };
  }

  /** The stay of a line's end and its concrete block, behind any vehicle beside them. */
  private stay(m: MastPlan): Omit<Item, 'sig'> {
    const stay = m.stay!,
      group = this.layer.addChild(new Container()),
      { x, y } = stay.to,
      foot = stay.foot.y;
    if (this.atlas?.has(STAY_ANCHOR_FRAME)) {
      const f = this.atlas.get(STAY_ANCHOR_FRAME),
        block = group.addChild(new Sprite(f.texture));
      block.anchor.set(f.anchorX, f.anchorY);
      block.position.copyFrom(stay.foot);
    } else {
      const block = group.addChild(new Graphics());
      block.ellipse(x + 1, foot + 0.6, 4, 1.8).fill({ color: 0x14180f, alpha: 0.3 });
      block.rect(x - 2.2, y, 4.4, foot - y).fill({ color: 0xa7a399 });
    }
    const line = group.addChild(
      new StrokeMesh([{ pts: [stay.from, stay.to], width: WEIGHT.stay }], this.scale),
    );
    line.tint = STEEL;
    group.cullArea = new Rectangle(
      Math.min(stay.from.x, x) - 6,
      stay.from.y - 2,
      Math.abs(stay.from.x - x) + 12,
      foot - stay.from.y + 6,
    );
    return {
      view: group,
      steel: true,
      z: depthKey(stay.at.x, stay.at.y, MAST_LAYER),
      way: 'under',
      at: [m.over],
      want: NaN,
      tunnel: false,
      cap: m.cap,
      wide: false,
    };
  }

  /**
   * The end of the wires on a shed's wall: its picture where the gable shows, and a drawn plate
   * with two short brackets and their insulators behind the shed.
   */
  private anchor(a: WallAnchor): Omit<Item, 'sig'> {
    const axis = a.out.x > 0.5 ? 'x' : a.out.y > 0.5 ? 'y' : null,
      frame = axis && shedAnchorFrame(axis);
    let view: Container;
    if (frame && this.atlas?.has(frame)) {
      const f = this.atlas.get(frame),
        s = this.layer.addChild(new Sprite({ texture: f.texture, cullable: true }));
      s.anchor.set(f.anchorX, f.anchorY);
      s.position.copyFrom(a.contact);
      view = s;
    } else {
      view = this.layer.addChild(new Container());
      const g = view.addChild(new Graphics());
      g.moveTo(a.carrier.x, a.carrier.y - 1.5)
        .lineTo(a.contact.x, a.contact.y + 1.5)
        .stroke({ color: STEEL_DARK, width: 2.4 });
      for (const [wall, out] of [
        [a.contact, a.contactOut],
        [a.carrier, a.carrierOut],
      ]) {
        g.moveTo(wall.x, wall.y).lineTo(out.x, out.y).stroke({ color: STEEL_DARK, width: 1 });
        drawInsulator(g, lerp(wall.x, out.x, 0.7), lerp(wall.y, out.y, 0.7));
      }
    }
    return {
      view,
      steel: true,
      z: depthKey(a.at.x, a.at.y, WIRE_LAYER) + 0.004,
      way: 'over',
      at: [{ x: a.at.x + a.out.x * 0.5, y: a.at.y + a.out.y * 0.5 }],
      want: NaN,
      tunnel: false,
      cap: a.cap,
      wide: false,
    };
  }

  /** The insulators that two wires end on, close before their mast. */
  private shackles(e: WireEnd): Omit<Item, 'sig'> {
    const g = this.layer.addChild(new Graphics({ cullable: true }));
    for (const to of [e.contact, e.carrier]) drawInsulator(g, to.x, to.y);
    return {
      view: g,
      z: depthKey(e.foot.x, e.foot.y, MAST_LAYER) + 0.004,
      way: 'over',
      at: [],
      want: NaN,
      tunnel: false,
      cap: e.cap,
      wide: false,
    };
  }

  /** The insulator on a mast's top that the feeder lies on. */
  private insulator(top: Vec2, foot: Vec2): Omit<Item, 'sig'> {
    const g = this.layer.addChild(new Graphics({ cullable: true }));
    g.rect(top.x - 0.4, top.y, 0.8, 0.35 * M_PX).fill(STEEL_DARK);
    drawInsulator(g, top.x, top.y + 0.4);
    return {
      view: g,
      z: depthKey(foot.x, foot.y, MAST_LAYER) + 0.003,
      way: 'over',
      at: [],
      want: NaN,
      tunnel: false,
      wide: false,
    };
  }

  private feeder(f: Feeder): Omit<Item, 'sig'> {
    const shade = f.points.map((_, i) => Math.sin((Math.PI * i) / (f.points.length - 1)));
    return {
      view: this.stroked(
        [{ pts: f.points, width: WEIGHT.feeder, shade, fine: true, look: 'dark' }],
        f.live ? WIRE_LIVE : WIRE_DEAD,
      ),
      wire: f.live ? WIRE_LIVE : WIRE_DEAD,
      z: depthKey(f.mid.x, f.mid.y, WIRE_LAYER),
      way: 'over',
      at: [],
      want: NaN,
      tunnel: false,
      wide: false,
    };
  }

  /** Begin a frame's vehicles (`cover`). */
  begin() {
    this.wanted.clear();
    this.under.length = 0;
  }

  /** A vehicle body at (x, y), heading `angle`, `half` long either way, drawn at depth `z`. */
  cover(x: number, y: number, angle: number, half: number, z: number, level = 0) {
    if (!this.items.size || !this.seen(x, y)) return;
    const cos = Math.cos(angle),
      sin = Math.sin(angle),
      reach = half + PAST,
      body = ++this.bodies;
    this.under.push({ x, y, cos, sin, half, z });
    // each tile the body or a line before it may cross, once
    const wide = BEFORE + 0.5,
      across = Math.abs(cos) * reach + wide,
      down = Math.abs(sin) * reach + wide;
    for (let ty = Math.round(y - down); ty <= Math.round(y + down); ty++)
      for (let tx = Math.round(x - across); tx <= Math.round(x + across); tx++) {
        const items = this.byTile.get(tileKey(tx, ty));
        if (!items) continue;
        for (const item of items) {
          if (item.asked === body) continue;
          item.asked = body;
          if (!sameLine(item, level) || !reaches(item, x, y, cos, sin, reach)) continue;
          const to = item.way === 'over' ? z + OVER_VEHICLE : z - 1.5;
          if (!this.wanted.has(item)) item.want = to;
          else item.want = item.way === 'over' ? Math.max(item.want, to) : Math.min(item.want, to);
          this.wanted.add(item);
        }
      }
  }

  /**
   * The depth for something standing high at a tile position, at depth `z` by itself: over every
   * vehicle of this frame on a line behind it.
   */
  over(x: number, y: number, z: number): number {
    for (const b of this.under)
      if (b.z >= z && before({ x, y }, b.x, b.y, b.cos, b.sin, b.half + PAST)) z = b.z + 0.05;
    return z;
  }

  /** Sort what the frame's vehicles are under, and put back what they left. */
  end() {
    for (const item of this.raised)
      if (!this.wanted.has(item)) {
        item.view.zIndex = item.z;
        if (item.lit) item.lit.zIndex = item.z + 0.0005;
        if (item.glint) item.glint.zIndex = item.z + 0.001;
        this.raised.delete(item);
      }
    for (const item of this.wanted) {
      const z = Math.min(
        item.cap ?? Infinity,
        item.way === 'over' ? Math.max(item.z, item.want) : Math.min(item.z, item.want),
      );
      if (item.view.zIndex !== z) item.view.zIndex = z;
      if (item.lit) item.lit.zIndex = z + 0.0005;
      if (item.glint) item.glint.zIndex = z + 0.001;
      this.raised.add(item);
    }
  }

  /** Is the tile position on screen, or nothing known of the screen? */
  seen(x: number, y: number): boolean {
    const v = this.view();
    if (!v) return true;
    const p = tileToWorld(x, y);
    return p.x > v.x - 128 && p.x < v.x + v.w + 128 && p.y > v.y - 96 && p.y < v.y + v.h + 128;
  }

  /**
   * Where the contact wire crosses the collector of a vehicle heading (cos, sin) whose roof stands
   * at (x, y): the nearest point of wire on the line across the vehicle there. Null without wire.
   */
  wireAt(x: number, y: number, cos: number, sin: number, level = 0): Contact | null {
    const tx = Math.round(x),
      ty = Math.round(y);
    let best: Contact | null = null,
      least = BESIDE;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const w of this.wireByTile.get(tileKey(tx + dx, ty + dy)) ?? []) {
          if (!sameLine(w, level)) continue;
          for (let i = 1; i < w.contact.length; i++) {
            const a = w.contact[i - 1],
              b = w.contact[i],
              c = crossing(a, b, x, y, cos, sin);
            if (!c || Math.abs(c.side) >= least) continue;
            least = Math.abs(c.side);
            best = {
              sx: lerp(a.sx, b.sx, c.t),
              sy: lerp(a.sy, b.sy, c.t),
              x: lerp(a.x, b.x, c.t),
              y: lerp(a.y, b.y, c.t),
              kind: w.kind,
              live: w.live,
            };
          }
        }
    return best;
  }

  /** The Drill's glass shows what hangs inside the mountains. */
  setGlass(on: boolean) {
    if (on === this.glass) return;
    this.glass = on;
    for (const item of this.items.values()) if (item.tunnel) item.view.renderable = on;
  }

  destroy() {
    this.job = null;
    for (const item of this.items.values()) this.drop(item);
    this.items.clear();
    this.byTile.clear();
    this.wireByTile.clear();
  }

  /** How many pictures hang now; for tests. */
  get size() {
    return this.items.size;
  }
}

/**
 * The wires and masts of `plan` in one picture, for the ghost of a drag: it goes over the objects,
 * in the overlay.
 */
export function ghostOverhead(plan: OverheadPlan): Container {
  const g = new Container(),
    strokes: Stroke[] = [];
  for (const w of plan.wires) strokes.push(...wireStrokes(w));
  for (const m of plan.masts) {
    strokes.push({ pts: [m.base, { x: m.base.x, y: m.base.y - MAST_M * M_PX }], width: 2 });
    for (const pts of m.arm) strokes.push({ pts, width: WEIGHT.bracket });
    if (m.stay) strokes.push({ pts: [m.stay.from, m.stay.to], width: WEIGHT.stay });
  }
  const mesh = g.addChild(new StrokeMesh(strokes));
  mesh.tint = GHOST_TINT;
  g.alpha = 0.9;
  return g;
}

/**
 * The wire pieces that may be one picture: straight ones along the same line, over up to `ALONG`
 * tiles, alike in supply and depth cap. A vehicle under any of them lifts them all, and none can
 * pass between them.
 */
function together(wires: readonly WirePiece[]): WirePiece[][] {
  const groups = new Map<string, WirePiece[]>();
  for (const w of wires) {
    const a = w.contact[0],
      level = (axis: 'x' | 'y') => w.contact.every((p) => Math.abs(p[axis] - a[axis]) < 1e-6),
      line = level('y')
        ? `y${a.y.toFixed(2)},${Math.floor(w.x / ALONG)}`
        : level('x')
          ? `x${a.x.toFixed(2)},${Math.floor(w.y / ALONG)}`
          : w.key,
      key = `${line},${w.kind},${w.live},${w.tunnel},${w.cap},${w.floor},${w.level}`;
    const list = groups.get(key);
    if (list) list.push(w);
    else groups.set(key, [w]);
  }
  return [...groups.values()];
}

/**
 * May a vehicle on `level` be under what hangs over a line? On its own level, and where it is on a
 * stretch and has come over its mouth: a ramp is on the ground's level.
 */
const sameLine = (of: { level?: number; held?: boolean }, level: number) =>
  (of.level ?? 0) === level || !!of.held;

/** What the picture of a group of wire pieces is built from, and a mast's. */
const ofWires = (pieces: readonly WirePiece[]) =>
    pieces.map((w) => [
      w.kind,
      w.live,
      w.tunnel,
      w.contact,
      w.carrier,
      w.droppers,
      w.cap,
      w.floor,
      w.level,
    ]),
  ofMast = (m: MastPlan) => [m.base, m.arm, m.live, m.stay, m.cap, m.floor];

/**
 * The outline of a building's picture on the screen, as such a building stands: its frame with the
 * corners over the roof and under the walls cut off, so that no edge is lit against the grass
 * beside it.
 */
function outlineOf(s: Sprite): Behind & { z: number } {
  const w = s.texture.orig.width * Math.abs(s.scale.x),
    h = s.texture.orig.height * Math.abs(s.scale.y),
    x0 = s.x - s.anchor.x * w,
    y0 = s.y - s.anchor.y * h,
    x1 = x0 + w,
    y1 = y0 + h,
    cx = (x0 + x1) / 2,
    cut = Math.min(w / 4, h / 3),
    pts = [
      { x: cx, y: y0 },
      { x: x1, y: y0 + cut },
      { x: x1, y: y1 - cut },
      { x: cx, y: y1 },
      { x: x0, y: y1 - cut },
      { x: x0, y: y0 + cut },
    ];
  return { away: (p) => outside(p, pts), box: { x0, y0, x1, y1 }, z: s.zIndex };
}

/** The screen box of the points of `strokes`. */
function boundsOf(strokes: readonly Stroke[]) {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of strokes)
    for (const p of s.pts) {
      box.x0 = Math.min(box.x0, p.x);
      box.y0 = Math.min(box.y0, p.y);
      box.x1 = Math.max(box.x1, p.x);
      box.y1 = Math.max(box.y1, p.y);
    }
  return box;
}

/** A vehicle's place on the screen to the nearest `MOVE_PX`, as a count of them. */
const at = (v: number) => Math.round(v / MOVE_PX);

/** Note each piece under every tile its contact wire is over. */
function fileWires(into: Map<number, WirePiece[]>, pieces: readonly WirePiece[]) {
  for (const w of pieces) for (const p of w.contact) push(into, tileKey(p.x, p.y), w);
}

function wireStrokes(w: WirePiece): Stroke[] {
  return [
    {
      pts: w.contact.map((p: WirePoint) => ({ x: p.sx, y: p.sy })),
      width: WEIGHT.contact,
      shade: w.contactShade,
      look: 'edged',
    },
    { pts: w.carrier, width: WEIGHT.carrier, shade: w.carrierShade, fine: true, look: 'dark' },
    // every dropper alike: one screen pixel wide, on the pixel grid
    ...w.droppers.map((pts) => ({
      pts,
      width: WEIGHT.dropper,
      fine: true,
      snap: true,
      minSolid: 1,
      look: 'dark' as const,
    })),
  ];
}

/** A mast: the atlas picture `frame` where there is one, else a plain steel post. */
function mastPicture(
  atlas: Pick<AtlasRegistry, 'has' | 'get'> | undefined,
  base: Vec2,
  frame: string,
): Container {
  if (atlas?.has(frame)) {
    const f = atlas.get(frame);
    const s = new Sprite({ texture: f.texture, cullable: true });
    s.anchor.set(f.anchorX, f.anchorY);
    s.position.set(base.x, base.y);
    return s;
  }
  const h = MAST_M * M_PX,
    g = new Graphics({ cullable: true });
  g.ellipse(0, 0, 3, 1.5).fill({ color: 0x4a4740 });
  g.rect(-1.25, -h, 1.25, h).fill({ color: 0x8b9298 });
  g.rect(0, -h, 1.25, h).fill({ color: 0x565c63 });
  g.rect(-1.75, -h - 1, 3.5, 1).fill({ color: 0x3c4147 });
  g.cullArea = new Rectangle(-3, -h - 1, 6, h + 3);
  g.position.set(base.x, base.y);
  return g;
}

/** Is the line point q over the body of a vehicle? */
function beneath(q: Vec2, x: number, y: number, cos: number, sin: number, reach: number) {
  const dx = q.x - x,
    dy = q.y - y;
  return Math.abs(dx * cos + dy * sin) <= reach && Math.abs(dy * cos - dx * sin) <= BESIDE;
}

/** Is q on a line nearer the camera than a vehicle whose picture it crosses? */
function before(q: Vec2, x: number, y: number, cos: number, sin: number, reach: number) {
  const dx = q.x - x,
    dy = q.y - y,
    // how far q lies to the side of the vehicle, positive toward the camera
    side = (dy * cos - dx * sin) * (cos - sin >= 0 ? 1 : -1);
  return side > BESIDE && side <= BEFORE && Math.abs(dx * cos + dy * sin) <= reach + side;
}

/** Does a vehicle at (x, y), `reach` long either way, lie under or behind a piece of `item`? */
function reaches(item: Item, x: number, y: number, cos: number, sin: number, reach: number) {
  const ahead = item.wide && item.way === 'over';
  for (const q of item.at)
    if (beneath(q, x, y, cos, sin, reach) || (ahead && before(q, x, y, cos, sin, reach)))
      return true;
  return false;
}

/** Where segment a-b crosses the line through (x, y) across the heading, and how far to the side. */
function crossing(a: Vec2, b: Vec2, x: number, y: number, cos: number, sin: number) {
  const da = (a.x - x) * cos + (a.y - y) * sin,
    db = (b.x - x) * cos + (b.y - y) * sin;
  if ((da > 1e-9 && db > 1e-9) || (da < -1e-9 && db < -1e-9) || da === db) return null;
  const t = Math.min(1, Math.max(0, da / (da - db)));
  return {
    t,
    side: (lerp(a.y, b.y, t) - y) * cos - (lerp(a.x, b.x, t) - x) * sin,
  };
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function tileKey(x: number, y: number) {
  return Math.round(y) * 100000 + Math.round(x);
}
function push<T>(map: Map<number, T[]>, key: number, value: T) {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}
