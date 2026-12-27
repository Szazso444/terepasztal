import { Bounds, Matrix, type Container, type Renderer } from 'pixi.js';
import { worldToTile } from '../engine/iso';
import { CHUNK_TILES } from '../world/chunks';
import { ALL_FLAGS, canSkipPass, revive, skip, skipTick, type Passed } from './passSkip';
import { ShownWalk } from './shownWalk';
import { canSignal, hook, listen, unheard } from './cullSignals';

/** Pixi's change counters: a transform, tint or visibility change bumps one, a texture the other. */
type Counted = Passed & { _didContainerChangeTick: number; _didViewChangeTick: number };

/** A child's numbers in `ChunkCull.seen`, and where each stands. */
const STRIDE = 4,
  DEEP = 2,
  CULL = 3;
/** `CULL`: shown, culled, or left out of a transform pass since it was last shown. */
const SHOWN = 0,
  CULLED = 1,
  LEFT = 2;

/**
 * What a layer knows of one child beside its change counters (`ChunkCull.seen`): its bounds in
 * the layer's space and the chunk it is filed under (none while it is not culled).
 */
interface Member {
  child: Counted;
  /** where it is in the layer's list of members */
  index: number;
  /** its mark in the layer's walk (`ShownWalk`), 0 for none */
  slot: number;
  /** a child with children of its own and no cull area: its counters do not see them move */
  deep: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  chunk: Chunk | null;
}

/** The children of a layer whose centres lie in one CHUNK_TILES square of tiles. */
interface Chunk {
  members: Set<Member>;
  /** the bounds of everything filed here since it was last empty, in the layer's space */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** where it was last found: OUT of view, IN it, or on its EDGE; null before the first look */
  shown: number | null;
}

const OUT = 0,
  IN = 1,
  EDGE = 2;

/** How far (screen px) past the screen's edge a chunk still counts as in view. */
const SLACK = 2;

const bounds = new Bounds(),
  matrix = new Matrix();

/**
 * Culling for one flat layer, by chunk. Pixi's culler measured every cullable child of the layer
 * every frame; here the layer is closed to it (`cullableChildren` off) and its children are filed
 * by the CHUNK_TILES square of tiles their centre lies in. A chunk's area is the union of what was
 * filed in it, so one rectangle test shows or hides all of it, and only a chunk whose answer
 * changed (the camera moved) or whose children changed has its children's `culled` set again. A
 * chunk on the edge of the view tests its children one by one by the bounds kept for them, so no
 * more is drawn than Pixi's culler drew.
 *
 * The children stay where they are, so the layer keeps its depth order across chunk edges. A child
 * is measured again only when one of Pixi's change counters on it moved (`_didContainerChangeTick`
 * for transform, visibility and tint, `_didViewChangeTick` for texture and geometry); a child with
 * children of its own and no cull area is measured every frame, as those do not move its counters.
 * A child that is not cullable (at its last change) is never culled, as with Pixi's culler. Only
 * ever too much is drawn, never too little: a chunk's area grows with what is filed in it and
 * starts afresh only when it empties.
 *
 * A hidden layer is not culled, and its transform pass is left out as one (`passOver`).
 *
 * Reading every child's counters each frame was most of the update's time. While nothing above the
 * layer moves, only the children Pixi told of since the last update are looked at, with those whose
 * changes it does not tell of (`cullSignals`). They are looked at as the scan of all would look at
 * them, in its order, so the two do the same: the scan passes over every other child without doing
 * anything. A child stays among them while its `didChange` is set, as Pixi tells of a container
 * only the first time until a transform pass has taken it.
 *
 * Pixi's walk that builds the draw list leaves the culled children out (`ShownWalk`), and so does
 * its transform pass when the camera or anything else above the layer has changed (`passSkip`).
 */
export class ChunkCull {
  /**
   * The layer's children, in no order, side by side with what is known of them: the per-frame
   * check reads only `kids` and `seen`, which lie together in memory, and touches the rest only
   * for a child that changed.
   */
  private members: Member[] = [];
  private kids: Counted[] = [];
  /** per child: its two change counters when last measured, 1 when it is `deep`, and `CULL` */
  private seen = new Float64Array(STRIDE * 64);
  private byChild = new Map<Container, Member>();
  private chunks = new Map<number, Chunk>();
  /** chunks whose children changed since the last update */
  private dirty = new Set<Chunk>();
  /** the screen in the layer's space at the last update */
  private view = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private looked = false;
  /** How many children the last update measured. */
  measured = 0;
  /** the layer's walk over its children; null where Pixi's own stays */
  readonly walk: ShownWalk | null;
  /** told of a child uncovered, as `culled` is cleared and before the transform pass */
  onShown?: (child: Container) => void;
  /** whether culled children are left out of Pixi's transform pass */
  private readonly skips = canSkipPass();
  /** whether the hidden layer as a whole was left out of a transform pass since it was last shown */
  private leftAll = false;
  /** whether Pixi tells of changes; without it every child is read every frame */
  private signals = canSignal();
  /** children told of since they were last looked at, or still with a change waiting */
  private touched = new Set<Container>();
  /** children whose changes are not all told: looked at every frame */
  private always = new Set<Container>();
  /** whether `touched` and `always` have been kept up since all children were taken stock of */
  private heard = false;
  /** the render group the children were in at the last update */
  private group: object | null = null;

  constructor(readonly layer: Container) {
    layer.cullableChildren = false;
    this.walk = ShownWalk.over(layer);
    for (const child of layer.children) this.join(child);
    layer.on('childAdded', (child: Container) => this.join(child));
    layer.on('childRemoved', (child: Container) => this.forget(child));
    if (this.signals) listen(layer, this);
  }

  /** `child` of the layer changed, or something in it did. */
  touch(child: Container) {
    this.touched.add(child);
  }

  /**
   * Cull the layer's children for a screen `width` x `height` px at the origin: run as the frame
   * is rendered, after everything has moved. `toScreen` is the layer's transform to the screen,
   * by default worked out from its parents now.
   */
  update(width: number, height: number, toScreen?: Matrix) {
    const layer = this.layer as Passed;
    if (this.hidden()) {
      this.passOver();
      return;
    }
    if (this.leftAll) {
      // all under it is computed anew, from the layer and what is above it as they are now
      this.leftAll = false;
      revive(layer);
    }
    this.look(toScreen ?? layer.getGlobalTransform(matrix, false), width, height);
    this.measured = 0;
    const tick = this.skips ? skipTick(layer) : -1,
      group = this.childGroup();
    // a layer that has come into another render group, or to be one, was not heard meanwhile
    if (group !== this.group) {
      this.group = group;
      this.heard = false;
      if (group && this.signals) hook(group);
    }
    if (tick < 0 && this.heard) this.visitTold();
    else {
      this.scan(tick);
      // what is told goes on being kept up through a scan, so that the frame a camera stops in
      // costs no more than the next; only where telling starts are all children taken stock of
      if (this.heard) this.settle();
      else if (group && this.signals) {
        this.takeStock();
        this.heard = true;
      } else this.touched.clear();
    }
    const v = this.view;
    for (const chunk of this.looked ? this.chunks.values() : this.dirty) {
      const shown =
        chunk.maxX <= v.x0 || chunk.minX >= v.x1 || chunk.maxY <= v.y0 || chunk.minY >= v.y1
          ? OUT
          : chunk.minX >= v.x0 && chunk.maxX <= v.x1 && chunk.minY >= v.y0 && chunk.maxY <= v.y1
            ? IN
            : EDGE;
      // a chunk on the edge of the view sorts its children one by one, by their own bounds
      if (shown === chunk.shown && shown !== EDGE && !this.dirty.has(chunk)) continue;
      chunk.shown = shown;
      for (const m of chunk.members) this.setCulled(m, this.hides(shown, m));
    }
    this.dirty.clear();
  }

  /** `visit` every child. One that has not changed is dealt with here: most are, and a call each. */
  private scan(tick: number) {
    const kids = this.kids,
      seen = this.seen;
    for (let i = 0, k = 0; i < kids.length; i++, k += STRIDE) {
      const child = kids[i];
      if (
        seen[k] === child._didContainerChangeTick &&
        seen[k + 1] === child._didViewChangeTick &&
        !seen[k + DEEP]
      ) {
        // shown after all by the chunk loop, it is revived there
        if (tick >= 0 && seen[k + CULL] && skip(child, tick)) seen[k + CULL] = LEFT;
      } else this.visit(i, tick);
    }
  }

  /** The render group the layer's children are drawn by, and tell of their changes. */
  private childGroup() {
    return this.layer.renderGroup ?? this.layer.parentRenderGroup ?? null;
  }

  /** Note, after a scan of all, which children there are to look at from here on: all are read. */
  private takeStock() {
    this.touched.clear();
    this.always.clear();
    for (const child of this.kids) {
      if (child.didChange) this.touched.add(child);
      if (unheard(child)) this.always.add(child);
    }
  }

  /** After a scan of all: of the children told of, those that still have to be looked at. */
  private settle() {
    for (const child of this.touched) {
      if (unheard(child)) this.always.add(child);
      if (!(child as Passed).didChange) this.touched.delete(child);
    }
  }

  /** The scan over the children told of and those never told of, in the order of the whole scan. */
  private visitTold() {
    const told = this.touched,
      order: number[] = [];
    this.touched = new Set();
    for (const child of told) {
      const m = this.byChild.get(child);
      if (!m) continue;
      order.push(m.index);
      if (unheard(m.child)) this.always.add(child);
      else this.always.delete(child);
    }
    for (const child of this.always)
      if (!told.has(child)) order.push(this.byChild.get(child)!.index);
    order.sort((a, b) => a - b);
    for (const i of order) {
      this.visit(i, -1);
      const child = this.kids[i];
      if (child.didChange) this.touched.add(child);
    }
  }

  /**
   * Look at the child at `i`: measure and file it if it changed, and leave it out of the transform
   * pass of `tick` (none when -1) if it is culled.
   */
  private visit(i: number, tick: number) {
    const child = this.kids[i],
      seen = this.seen,
      k = STRIDE * i;
    if (
      seen[k] === child._didContainerChangeTick &&
      seen[k + 1] === child._didViewChangeTick &&
      !seen[k + DEEP]
    ) {
      // shown after all by the chunk loop, it is revived there
      if (tick >= 0 && seen[k + CULL] && skip(child, tick)) seen[k + CULL] = LEFT;
      return;
    }
    const m = this.members[i];
    // one that changed after a pass was told to leave it out may have been passed over with that
    // change, and Pixi does not queue a child twice: it is queued again here, culled or not
    if (
      seen[k + CULL] === LEFT &&
      (seen[k] !== child._didContainerChangeTick || seen[k + 1] !== child._didViewChangeTick)
    ) {
      revive(child);
      seen[k + CULL] = CULLED;
    }
    seen[k] = child._didContainerChangeTick;
    seen[k + 1] = child._didViewChangeTick;
    this.measured++;
    if (!child.cullable || !child.measurable || !child.includeInBuild) {
      if (m.chunk) this.leave(m, m.chunk);
      m.deep = false;
      seen[k + DEEP] = 0;
      this.setCulled(m, false);
      return;
    }
    this.measure(m);
    seen[k + DEEP] = m.deep ? 1 : 0;
    this.file(m);
    const chunk = m.chunk!;
    if (chunk.shown !== null && !this.dirty.has(chunk))
      this.setCulled(m, this.hides(chunk.shown, m));
    if (tick >= 0 && seen[k + CULL] && skip(child, tick)) seen[k + CULL] = LEFT;
  }

  /** Is the layer, or anything it stands in, switched off with `visible`? */
  private hidden() {
    for (let c: Container | null = this.layer; c; c = c.parent) if (!c.visible) return true;
    return false;
  }

  /**
   * A hidden layer is not culled. Where something above it has changed, the transform pass would
   * compute all it holds for nothing: the layer itself is left out instead, with all under it. Only
   * once a pass has taken it for hidden, as what changes under it takes its visibility from it. It
   * is left with every flag set, so that whatever takes it through a pass again computes all of it,
   * and revived when it is shown, for a change Pixi may not have queued.
   */
  private passOver() {
    if (!this.skips) return;
    const layer = this.layer as Passed,
      tick = skipTick(layer);
    if (tick >= 0 && layer.globalDisplayStatus < 7 && skip(layer, tick)) {
      this.leftAll = true;
      layer._updateFlags = ALL_FLAGS;
    }
  }

  /**
   * `write` each child that is not culled. It may change only what moves no bounds, such as a tint:
   * a child measured as it stands keeps counting as measured, so it is not measured for it again.
   */
  eachShown(write: (child: Container) => void) {
    const kids = this.kids,
      seen = this.seen;
    for (let i = 0, k = 0; i < kids.length; i++, k += STRIDE) {
      if (seen[k + CULL] !== SHOWN) continue;
      const child = kids[i],
        current = seen[k] === child._didContainerChangeTick;
      write(child);
      if (current) seen[k] = child._didContainerChangeTick;
    }
  }

  /** Is `m`, filed in a chunk found `shown`, to be culled? */
  private hides(shown: number, m: Member) {
    if (shown !== EDGE) return shown === OUT;
    const v = this.view;
    return m.maxX <= v.x0 || m.minX >= v.x1 || m.maxY <= v.y0 || m.minY >= v.y1;
  }

  /** The screen in the layer's space; `looked` says whether it moved since the last update. */
  private look(m: Matrix, width: number, height: number) {
    const v = this.view;
    let x0 = -Infinity,
      x1 = Infinity,
      y0 = -Infinity,
      y1 = Infinity;
    // the inverse of an axis-aligned transform; a turned or skewed layer is not culled at all
    if (!m.b && !m.c && m.a && m.d) {
      const ax = (-SLACK - m.tx) / m.a,
        bx = (width + SLACK - m.tx) / m.a,
        ay = (-SLACK - m.ty) / m.d,
        by = (height + SLACK - m.ty) / m.d;
      x0 = Math.min(ax, bx);
      x1 = Math.max(ax, bx);
      y0 = Math.min(ay, by);
      y1 = Math.max(ay, by);
    }
    this.looked = x0 !== v.x0 || x1 !== v.x1 || y0 !== v.y0 || y1 !== v.y1;
    v.x0 = x0;
    v.x1 = x1;
    v.y0 = y0;
    v.y1 = y1;
  }

  /** A child joined the layer: it is measured and filed at the next update. */
  private join(child: Container) {
    if (this.byChild.has(child)) this.forget(child);
    const m: Member = {
      child: child as Counted,
      index: this.members.length,
      slot: this.walk?.join(child) ?? 0,
      deep: false,
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      chunk: null,
    };
    this.byChild.set(child, m);
    this.touched.add(child);
    this.members.push(m);
    this.kids.push(m.child);
    if (this.seen.length < STRIDE * this.kids.length) {
      const grown = new Float64Array(this.seen.length * 2);
      grown.set(this.seen);
      this.seen = grown;
    }
    const k = STRIDE * m.index;
    this.seen[k] = this.seen[k + 1] = -1;
    this.seen[k + DEEP] = 0;
    this.seen[k + CULL] = SHOWN;
  }

  /** `m`'s bounds in the layer's space, by its cull area where it has one. */
  private measure(m: Member) {
    const child = m.child as Counted & Partial<Viewed>;
    child.updateLocalTransform();
    const t = child.localTransform;
    m.deep = !child.cullArea && child.children.length > 0;
    if (!child.cullArea && !m.deep && child.renderPipeId && !child.boundsArea) {
      // a sprite, mesh or graphics alone: its own bounds through its transform, as Pixi measures it
      const b = child.bounds!;
      if (b.minX <= b.maxX && b.minY <= b.maxY) {
        corners(m, b.minX, b.minY, b.maxX, b.maxY, t);
        return;
      }
    }
    bounds.clear();
    if (child.cullArea) bounds.addRect(child.cullArea, t);
    else addBounds(child, t, 0);
    if (!bounds.isValid) bounds.set(0, 0, 0, 0);
    m.minX = bounds.minX;
    m.minY = bounds.minY;
    m.maxX = bounds.maxX;
    m.maxY = bounds.maxY;
  }

  /** File `m` under the chunk its centre lies in, growing that chunk's area to hold it. */
  private file(m: Member) {
    const t = worldToTile((m.minX + m.maxX) / 2, (m.minY + m.maxY) / 2),
      key = Math.floor(t.x / CHUNK_TILES) * 65536 + Math.floor(t.y / CHUNK_TILES);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = {
        members: new Set(),
        minX: Infinity,
        minY: Infinity,
        maxX: -Infinity,
        maxY: -Infinity,
        shown: null,
      };
      this.chunks.set(key, chunk);
    }
    if (m.chunk !== chunk) {
      if (m.chunk) this.leave(m, m.chunk);
      m.chunk = chunk;
      chunk.members.add(m);
      if (chunk.shown === null) this.dirty.add(chunk);
    }
    if (m.minX < chunk.minX || m.minY < chunk.minY || m.maxX > chunk.maxX || m.maxY > chunk.maxY) {
      chunk.minX = Math.min(chunk.minX, m.minX);
      chunk.minY = Math.min(chunk.minY, m.minY);
      chunk.maxX = Math.max(chunk.maxX, m.maxX);
      chunk.maxY = Math.max(chunk.maxY, m.maxY);
      this.dirty.add(chunk);
    }
  }

  private leave(m: Member, chunk: Chunk) {
    m.chunk = null;
    chunk.members.delete(m);
    if (chunk.members.size) return;
    // an empty chunk starts its area afresh
    chunk.minX = chunk.minY = Infinity;
    chunk.maxX = chunk.maxY = -Infinity;
    chunk.shown = null;
    this.dirty.delete(chunk);
  }

  /** `child` left the layer: it is unfiled and shown. */
  private forget(child: Container) {
    const m = this.byChild.get(child);
    if (!m) return;
    if (m.chunk) this.leave(m, m.chunk);
    const last = this.members.pop()!;
    this.kids.pop();
    if (last !== m) {
      const to = m.index,
        from = STRIDE * this.members.length;
      this.members[to] = last;
      this.kids[to] = last.child;
      last.index = to;
      this.seen.copyWithin(STRIDE * to, from, from + STRIDE);
    }
    this.byChild.delete(child);
    this.touched.delete(child);
    this.always.delete(child);
    this.walk?.leave(child);
    if (!child.destroyed && child.culled) child.culled = false;
  }

  /**
   * Set `m.child.culled`. That bumps the change counter it is measured by; a child measured as it
   * stands keeps counting as measured, so being culled is no change that measures it again. A child
   * to be shown that a transform pass left out is revived, also when something else has unculled it.
   */
  private setCulled(m: Member, culled: boolean) {
    const child = m.child,
      seen = this.seen,
      k = STRIDE * m.index,
      was = seen[k + CULL],
      left = !culled && was === LEFT;
    const change = child.culled !== culled,
      shows = !culled && (change || was !== SHOWN);
    if (m.slot) this.walk!.hidden[m.slot] = culled ? 1 : 0;
    seen[k + CULL] = culled ? was || CULLED : SHOWN;
    if (!change && !left && !shows) return;
    const current = seen[k] === child._didContainerChangeTick;
    if (change) child.culled = culled;
    if (left) revive(child);
    if (shows) this.onShown?.(child);
    if (current) seen[k] = child._didContainerChangeTick;
  }
}

/** A child that draws itself: Pixi's view containers (sprites, meshes, graphics). */
interface Viewed {
  renderPipeId: string;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** The transforms of a walk down a child's children, by depth. */
const walk: Matrix[] = [];

/**
 * Add `c` and what stands in it to `bounds`, through `t`: Pixi's `getLocalBounds` without the mask.
 * A mask only narrows what shows, so leaving it out draws too much, never too little. Pixi works one
 * out from the mask up to the child it measures, and a stencil standing elsewhere in the layer has
 * no such path: it warns, and intersects a box in the wrong space with the child's own.
 */
function addBounds(c: Container & Partial<Viewed>, t: Matrix, depth: number) {
  if (c.boundsArea) {
    bounds.addRect(c.boundsArea, t);
    return;
  }
  if (c.renderPipeId) bounds.addBounds(c.bounds!, t);
  const at = (walk[depth] ??= new Matrix());
  for (const kid of c.children) {
    if (!kid.visible || !kid.measurable) continue;
    kid.updateLocalTransform();
    at.appendFrom(kid.localTransform, t);
    addBounds(kid, at, depth + 1);
  }
}

/** `m`'s bounds: the box (x0, y0)-(x1, y1) through transform `t`. */
function corners(m: Member, x0: number, y0: number, x1: number, y1: number, t: Matrix) {
  const ax = t.a * x0,
    bx = t.a * x1,
    cy = t.c * y0,
    dy = t.c * y1,
    by0 = t.b * x0,
    by1 = t.b * x1,
    d0 = t.d * y0,
    d1 = t.d * y1;
  m.minX = Math.min(ax, bx) + Math.min(cy, dy) + t.tx;
  m.maxX = Math.max(ax, bx) + Math.max(cy, dy) + t.tx;
  m.minY = Math.min(by0, by1) + Math.min(d0, d1) + t.ty;
  m.maxY = Math.max(by0, by1) + Math.max(d0, d1) + t.ty;
}

/**
 * Cull `layers` by chunk (`ChunkCull`) as `root` renders, each from its own transform to the screen
 * the renderer draws. Returns the culls, by layer.
 */
export function cullByChunk(root: Container, layers: Container[]) {
  const culls = layers.map((layer) => new ChunkCull(layer));
  const previous = root.onRender;
  root.onRender = (renderer: Renderer) => {
    previous?.(renderer);
    const { width, height } = renderer.screen;
    for (const cull of culls) cull.update(width, height);
  };
  return culls;
}
