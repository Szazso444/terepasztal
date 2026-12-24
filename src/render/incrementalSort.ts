import { Container } from 'pixi.js';

/**
 * Pixi sorts a `sortableChildren` container with a full `Array.sort` each time any child's zIndex
 * changed. The world's objects layer holds ~12 000 children and a few hundred (walkers, trains,
 * smoke) change zIndex or join every frame, so that sort ran every frame.
 *
 * What it costs is reading the depths, more than ordering them. The children are of many shapes
 * (sprites, graphics, containers, with their own fields), so a read of `_zIndex` is not specialised
 * and hands back each fractional depth as a fresh heap number: measured with 64 trains at 480x480,
 * any pass that reads every child's depth each frame (Pixi's sort, an insertion sort, a merge that
 * looks for the children out of place) makes 2 to 3.5 GB of garbage a minute.
 *
 * So `keepOrderIncrementally` reads the depth only of the children that moved. It queues a child
 * when its zIndex is set and when it joins the layer; `sortChildren` then finds each queued one by
 * the place it was last put at, finds its new place among the others by binary search, and shifts
 * the children between the two, range by range. A child that neither moved nor lies between an old
 * and a new place is not visited. A stable sort's result is unique (zIndex, then the order before
 * the sort), so the order is exactly the one Pixi's own sort gives.
 *
 * It relies on every depth change going through the `zIndex` setter and every child joining or
 * moving through `addChild`, `addChildAt`, `setChildIndex` or `swapChildren`. Code that reorders
 * `children` by hand, or writes `_zIndex`, must set `layer.sortDirty` and call `markAll(layer)`.
 */
export function keepOrderIncrementally(layer: Container, maxMovedShare = 0.1): void {
  const order: Order = { queue: [], all: true };
  (layer as Kept)._order = order;
  markAll(layer);
  layer.on('childAdded', (child: Container, _: Container, index: number) => {
    mark(child);
    queue(order, child as Container & Child);
    (child as Container & Child)._at = index;
  });
  // moving a child that is already in the layer fires no event: queue what these are handed
  const own = layer as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of ['addChild', 'addChildAt', 'setChildIndex', 'swapChildren']) {
    const pixi = own[name];
    own[name] = function (this: Container, ...args: unknown[]) {
      for (const arg of args)
        if (arg instanceof Container) {
          mark(arg);
          queue(order, arg as Container & Child);
        }
      return pixi.apply(this, args);
    };
  }
  layer.sortChildren = function (this: Container) {
    if (!this.sortDirty) return;
    this.sortDirty = false;
    const items = this.children as (Container & Child)[],
      max = Math.floor(maxMovedShare * items.length);
    if (order.all) {
      order.all = false;
      sortMarked(items, max);
      place(items);
    } else {
      // one that left the layer since it was queued is not looked for
      let n = 0;
      for (const child of order.queue) {
        child._queued = null;
        if (child.parent === this) order.queue[n++] = child;
      }
      order.queue.length = n;
      sortQueued(items, order.queue, max);
    }
    for (const child of order.queue) child._queued = null;
    order.queue.length = 0;
  };
}

/** Every child counts as moved at the next sort: after `children` was reordered by hand. */
export function markAll(layer: Container): void {
  for (const child of layer.children) mark(child);
  const order = (layer as Kept)._order;
  if (order) order.all = true;
}

/** What a kept layer holds: the children that moved since its last sort, or that all of them did. */
interface Order {
  queue: (Container & Child)[];
  all: boolean;
}
type Kept = Container & { _order?: Order };

function queue(order: Order, child: Container & Child): void {
  if (child._queued === order) return;
  child._queued = order;
  order.queue.push(child);
}

/** Notes where every child stands, after a pass over them all. */
function place(items: Child[]): void {
  for (let i = 0; i < items.length; i++) items[i]._at = i;
}

/**
 * A child of a layer kept in order: `_moved` is 1 from a depth change or joining to the next sort,
 * `_at` the index it was last put at (it drifts as others join, leave or pass), `_queued` the
 * layer's queue it waits in.
 */
type Child = {
  _zIndex: number;
  _moved?: number;
  _at?: number;
  _queued?: Order | null;
  depthOfChildModified?: () => void;
};

const pixiDepthModified = Container.prototype.depthOfChildModified;

/** Stands in for Pixi's `depthOfChildModified` on a marked child: the zIndex setter calls it. */
function depthModified(this: Container & Child) {
  this._moved = 1;
  const order = (this.parent as Kept | null)?._order;
  if (order) queue(order, this);
  pixiDepthModified.call(this);
}

function mark(child: Child): void {
  child._moved = 1;
  child.depthOfChildModified = depthModified;
}

const byZ = (a: Child, b: Child) => a._zIndex - b._zIndex;

/** The moved children of the pass under way, their depths (read once) and places; emptied after it. */
const moved: Child[] = [];
const depth: number[] = [];
const rank: number[] = [];

/** Which way `sortMarked` went: nothing to do, the moved children merged back, or `Array.sort`. */
export type SortPath = 'inOrder' | 'merged' | 'full';

/**
 * Stable in-place sort by `_zIndex` of an array whose items without a mark are in order.
 *
 * The unmarked items keep their order, so they are closed up at the front and each marked item is
 * given its place among them: after every unmarked item below it, and among its equals after those
 * that stood before it (`rank` counts the unmarked items before it, and equals stand together).
 * The marked items, sorted among themselves, are then merged in from the back by those places.
 *
 * With more than `maxMoved` items marked (a bulk change) the whole array goes to `Array.sort`.
 */
export function sortMarked(items: Child[], maxMoved: number): SortPath {
  const n = items.length;
  let kept = 0;
  for (let i = 0; i < n; i++) {
    const item = items[i];
    if (item._moved === 1) {
      item._moved = 0;
      moved.push(item);
      rank.push(kept);
    } else items[kept++] = item;
  }
  const k = moved.length;
  if (k === 0) return 'inOrder';
  if (k > maxMoved) {
    // back where each stood, so that equals keep their earlier order in the full sort
    restore(items, kept);
    items.sort(byZ);
    moved.length = rank.length = 0;
    return 'full';
  }

  for (let m = 0; m < k; m++) depth.push(moved[m]._zIndex);
  sortByDepth(k);
  // each moved item's place among the kept ones
  for (let m = 0; m < k; m++) {
    const z = depth[m];
    let lo = 0,
      hi = kept;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid]._zIndex < z) lo = mid + 1;
      else hi = mid;
    }
    // among kept items of its own depth it stays behind those that stood before it
    hi = Math.min(rank[m], kept);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid]._zIndex <= z) lo = mid + 1;
      else hi = mid;
    }
    rank[m] = lo;
  }
  // merge from the back: the write place is never below the kept item still to be read
  let w = n - 1,
    r = kept - 1;
  for (let m = k - 1; m >= 0; m--) {
    while (r >= rank[m]) items[w--] = items[r--];
    items[w--] = moved[m];
  }
  moved.length = depth.length = rank.length = 0;
  return 'merged';
}

/** Where the queued items stood (ascending), where they go among the kept, and the ranges between. */
const stood: number[] = [];
const goes: number[] = [];
const spans: number[] = [];

/** The index of `item`, looked for outward from where it was last put; -1 when it is not there. */
function find(items: Child[], item: Child): number {
  const n = items.length;
  let at = item._at ?? n - 1;
  if (at >= n) at = n - 1;
  for (let d = 0; d <= at || at + d < n; d++) {
    if (d <= at && items[at - d] === item) return at - d;
    if (at + d < n && items[at + d] === item) return at + d;
  }
  return -1;
}

/**
 * `sortMarked` for a caller that knows which items moved: `queued` holds every item with a mark
 * (repeats and unmarked ones are passed over). Only those are looked for, and only the items
 * between an old and a new place are shifted.
 */
export function sortQueued(items: Child[], queued: readonly Child[], maxMoved: number): SortPath {
  for (const item of queued) {
    if (item._moved !== 1) continue;
    const at = find(items, item);
    if (at < 0) continue;
    item._moved = 0;
    item._at = at;
    stood.push(at);
  }
  const k = stood.length;
  if (k === 0) return 'inOrder';
  if (k > maxMoved) {
    stood.length = 0;
    items.sort(byZ);
    place(items);
    return 'full';
  }
  stood.sort((a, b) => a - b);
  // `rank`: how many kept items stand before each moved one
  for (let m = 0; m < k; m++) {
    const item = items[stood[m]];
    moved.push(item);
    rank.push(stood[m] - m);
    depth.push(item._zIndex);
  }
  sortByDepth(k);
  const kept = items.length - k;
  for (let m = 0; m < k; m++) {
    const z = depth[m];
    let lo = 0,
      hi = kept;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keptAt(items, mid)._zIndex < z) lo = mid + 1;
      else hi = mid;
    }
    // among kept items of its own depth it stays behind those that stood before it
    hi = Math.min(rank[m], kept);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keptAt(items, mid)._zIndex <= z) lo = mid + 1;
      else hi = mid;
    }
    goes.push(lo);
  }
  // each moved item's old and new index; ranges that touch are one
  const order = moved
    .map((item, m) => [Math.min(item._at!, goes[m] + m), Math.max(item._at!, goes[m] + m)])
    .sort((a, b) => a[0] - b[0]);
  for (const [from, to] of order)
    if (spans.length && from <= spans[spans.length - 1])
      spans[spans.length - 1] = Math.max(spans[spans.length - 1], to);
    else spans.push(from, to);
  // Outside the ranges nothing changes place, and each range keeps its own items: those that stood
  // in it (`first`..`end` by where they stood) are those that go into it (the same by depth).
  for (let s = 0, first = 0; s < spans.length; s += 2) {
    const a = spans[s],
      b = spans[s + 1];
    let end = first;
    while (end < k && stood[end] <= b) end++;
    // close the kept items up to the front of the range
    for (let m = first, w = stood[first]; m < end; m++) {
      const to = m + 1 < end ? stood[m + 1] : b + 1;
      for (let r = stood[m] + 1; r < to; r++) items[w++] = items[r];
    }
    // and merge the moved back from its end
    let w = b,
      r = b - (end - first);
    for (let m = end - 1; m >= first; m--) {
      while (r >= goes[m] + first) items[w--] = items[r--];
      moved[m]._at = w;
      items[w--] = moved[m];
    }
    first = end;
  }
  moved.length = depth.length = rank.length = stood.length = goes.length = spans.length = 0;
  return 'merged';
}

/** The kept item at kept place `s`: past the moved ones that stood before it. */
function keptAt(items: Child[], s: number): Child {
  // `stood[m] - m`, the kept before the m-th moved, does not fall as m rises
  let lo = 0,
    hi = stood.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stood[mid] - mid <= s) lo = mid + 1;
    else hi = mid;
  }
  return items[s + lo];
}

/** Undo the closing up: every moved item back at the place it stood in. */
function restore(items: Child[], kept: number): void {
  let w = items.length - 1,
    r = kept - 1;
  for (let m = moved.length - 1; m >= 0; m--) {
    while (r >= rank[m]) items[w--] = items[r--];
    items[w--] = moved[m];
  }
}

/** Stable sort of `moved` by depth, with `depth` and `rank`; insertion: they are few and near order. */
function sortByDepth(k: number): void {
  for (let i = 1; i < k; i++) {
    const z = depth[i];
    if (depth[i - 1] <= z) continue;
    const item = moved[i],
      at = rank[i];
    let j = i - 1;
    while (j >= 0 && depth[j] > z) {
      moved[j + 1] = moved[j];
      depth[j + 1] = depth[j];
      rank[j + 1] = rank[j];
      j--;
    }
    moved[j + 1] = item;
    depth[j + 1] = z;
    rank[j + 1] = at;
  }
}
