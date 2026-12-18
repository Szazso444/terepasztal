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
 * So `keepOrderIncrementally` reads the depth only of the children that moved. It marks a child
 * when its zIndex is set and when it joins the layer; `sortChildren` then takes the marked ones
 * out, finds each one's place among the others by binary search and merges them back in one pass.
 * The mark is a small integer, which reads without garbage. A stable sort's result is unique
 * (zIndex, then the order before the sort), so the order is exactly the one Pixi's own sort gives.
 *
 * It relies on every depth change going through the `zIndex` setter and every child joining or
 * moving through `addChild`, `addChildAt`, `setChildIndex` or `swapChildren`. Code that reorders
 * `children` by hand, or writes `_zIndex`, must set `layer.sortDirty` and call `markAll(layer)`.
 */
export function keepOrderIncrementally(layer: Container, maxMovedShare = 0.1): void {
  markAll(layer);
  layer.on('childAdded', mark);
  // moving a child that is already in the layer fires no event: mark what these are handed
  const own = layer as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of ['addChild', 'addChildAt', 'setChildIndex', 'swapChildren']) {
    const pixi = own[name];
    own[name] = function (this: Container, ...args: unknown[]) {
      for (const arg of args) if (arg instanceof Container) mark(arg);
      return pixi.apply(this, args);
    };
  }
  layer.sortChildren = function (this: Container) {
    if (!this.sortDirty) return;
    this.sortDirty = false;
    sortMarked(this.children, Math.floor(maxMovedShare * this.children.length));
  };
}

/** Every child counts as moved at the next sort: after `children` was reordered by hand. */
export function markAll(layer: Container): void {
  for (const child of layer.children) mark(child);
}

/** A child of a layer kept in order: `_moved` is 1 from a depth change or joining to the next sort. */
type Child = { _zIndex: number; _moved?: number; depthOfChildModified?: () => void };

const pixiDepthModified = Container.prototype.depthOfChildModified;

/** Stands in for Pixi's `depthOfChildModified` on a marked child: the zIndex setter calls it. */
function depthModified(this: Container & Child) {
  this._moved = 1;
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
