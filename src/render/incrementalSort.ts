import type { Container } from 'pixi.js';

/**
 * Pixi sorts a `sortableChildren` container with a full `Array.sort` each time any child's zIndex
 * changed. The world's objects layer holds ~12 000 children and a few hundred (walkers, trains,
 * smoke) change zIndex or join every frame, so that sort ran every frame and allocated its merge
 * buffers each time.
 *
 * `keepOrderIncrementally` replaces the container's `sortChildren` with `sortStable`: the array is
 * already in order but for the children that moved, so those are taken out, sorted among
 * themselves and merged back in one pass. A stable sort's result is unique (zIndex, then the order
 * before the sort), so the order is exactly the one Pixi's own sort gives.
 *
 * An insertion sort is not enough here: a child added to the layer joins at the end of the array,
 * and walking it down to its place shifts every child above it, so a handful of new children a
 * frame cost more shifts than the whole array is long.
 */
export function keepOrderIncrementally(layer: Container, maxMovedShare = 0.25): void {
  layer.sortChildren = function (this: Container) {
    if (!this.sortDirty) return;
    this.sortDirty = false;
    sortStable(this.children, Math.floor(maxMovedShare * this.children.length));
  };
}

type Z = { _zIndex: number };

const byZ = (a: Z, b: Z) => a._zIndex - b._zIndex;

/** The children out of place in the pass under way; emptied after it, so it holds on to none. */
const moved: Z[] = [];

/** Which way `sortStable` went: nothing to do, the moved children merged back, or `Array.sort`. */
export type SortPath = 'inOrder' | 'merged' | 'full';

/**
 * Stable in-place sort by `_zIndex` of an array that is in order but for a few items.
 *
 * An item is out of place when it is below the highest zIndex kept before it. The kept items are
 * then in order among themselves; the others are sorted (stably, they are collected in array order)
 * and merged in from the back. Where a kept and a moved item tie, the kept one stood earlier: a
 * kept item after the moved one is at least as high as the item that put it out of place, which is
 * strictly higher. So a tie puts the moved item behind, and the result is the stable order.
 *
 * With more than `maxMoved` items out of place (a bulk change) it hands the untouched array to
 * `Array.sort`.
 */
export function sortStable(items: Z[], maxMoved: number): SortPath {
  const n = items.length;
  let top = -Infinity,
    count = 0;
  for (let i = 0; i < n; i++) {
    const z = items[i]._zIndex;
    if (z >= top) top = z;
    else if (++count > maxMoved) {
      items.sort(byZ);
      return 'full';
    }
  }
  if (count === 0) return 'inOrder';

  // close the kept items up at the front, the moved ones go aside
  top = -Infinity;
  let kept = 0;
  for (let i = 0; i < n; i++) {
    const item = items[i];
    const z = item._zIndex;
    if (z >= top) {
      top = z;
      items[kept++] = item;
    } else moved.push(item);
  }
  sortFew(moved);

  // merge from the back: the write place is never below the kept item still to be read
  let w = n - 1,
    r = kept - 1;
  for (let m = moved.length - 1; m >= 0;) {
    if (r < 0 || moved[m]._zIndex >= items[r]._zIndex) items[w--] = moved[m--];
    else items[w--] = items[r--];
  }
  moved.length = 0;
  return 'merged';
}

/** Stable sort of the few moved items: insertion while they are a handful, no allocation. */
function sortFew(list: Z[]): void {
  if (list.length > 48) {
    list.sort(byZ);
    return;
  }
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    const z = item._zIndex;
    let j = i - 1;
    while (j >= 0 && list[j]._zIndex > z) {
      list[j + 1] = list[j];
      j--;
    }
    list[j + 1] = item;
  }
}
