import type { Container } from 'pixi.js';

/**
 * Pixi sorts a `sortableChildren` container with a full `Array.sort` each time any child's zIndex
 * changed. The world's objects layer holds ~10 000 children and a few hundred (walkers, trains)
 * change zIndex every frame, so that sort ran every frame and allocated its merge buffers each time.
 *
 * `keepOrderIncrementally` replaces the container's `sortChildren` with an in-place stable
 * insertion sort. The array is already sorted but for the children that moved, so the pass costs
 * O(n + displacement) with no allocation. A stable sort's result is unique (zIndex, then the order
 * before the sort), so the order is exactly the one Pixi's own sort gives. When the displacement is
 * large (a bulk change) the pass stops after `budget` shifts and hands the rest to `Array.sort`: the
 * array is then a stable partial result, so the final order is still the same.
 */
export function keepOrderIncrementally(layer: Container, budgetPerChild = 8): void {
  layer.sortChildren = function (this: Container) {
    if (!this.sortDirty) return;
    this.sortDirty = false;
    sortStable(this.children, budgetPerChild * this.children.length);
  };
}

type Z = { _zIndex: number };

/** Stable in-place sort by `_zIndex`; falls back to `Array.sort` after `budget` element shifts. */
export function sortStable(items: Z[], budget: number): void {
  const n = items.length;
  let shifts = 0;
  for (let i = 1; i < n; i++) {
    const item = items[i];
    const z = item._zIndex;
    if (items[i - 1]._zIndex <= z) continue;
    let j = i - 1;
    while (j >= 0 && items[j]._zIndex > z) {
      items[j + 1] = items[j];
      j--;
    }
    items[j + 1] = item;
    shifts += i - 1 - j;
    if (shifts > budget) {
      items.sort((a, b) => a._zIndex - b._zIndex);
      return;
    }
  }
}
