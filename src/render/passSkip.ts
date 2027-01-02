import { Container, updateRenderGroupTransforms } from 'pixi.js';

/**
 * Leaving culled children out of Pixi's transform pass. When a container moves, Pixi recomputes
 * every container under it, seen or not: a camera move cost every child of every layer. Its
 * `updateTransformAndChildren` returns at once for a container whose `updateTick` is already the
 * tick of the pass under way, and that tick is the render group's `updateTick` as it stands before
 * the pass. So a child stamped with it is passed over with all under it, and every other container
 * is computed by Pixi as ever, with the same arithmetic.
 *
 * A child left out keeps the transform, colour, blend mode and visibility it had, which is harmless
 * while nothing draws it. Two rules keep it so:
 * - only a child with no change of its own waiting (`didChange` false) is stamped, so that the pass
 *   that skips it was not the one that would have shown Pixi its change;
 * - a child that was ever stamped is revived before it is shown, or when it has changed
 *   (`revive`): it is queued again, with every flag set, so that the pass computes it and all under
 *   it from its parent as it then is. A change can come between the stamp and the pass (a later
 *   `onRender`), and such a child would not otherwise be queued again.
 *
 * `culled` must be cleared by nothing but `ChunkCull`, which holds: nothing else sets it on the
 * children of its layers. A child something else uncovered would be revived only by the next update
 * that looks at its layer, and drawn stale by any pass before that.
 *
 * A layer that is hidden is stamped as one, with all under it (`ChunkCull.passOver`): there what
 * changes under it is still computed, from the layer as it was, and computed again with it when it
 * is revived.
 *
 * Nothing may read the transform of a culled child without computing it. Pixi's own draw, bounds
 * and hit paths do not for these layers (nothing in them is interactive), and `ChunkCull` measures
 * by local transforms.
 */

/** The members of a container this reads and writes; none is in Pixi's public types. */
export type Passed = Container & {
  updateTick: number;
  didChange: boolean;
  _updateFlags: number;
  globalDisplayStatus: number;
  _onUpdate(): void;
};

/** Every flag of `_updateFlags`: colour, blend mode, visibility and transform. */
export const ALL_FLAGS = 15;

/**
 * The tick of the pass to come over the children of `layer`, when something above them has changed
 * and they would all be recomputed; -1 when none would be. A layer that is its own render group
 * passes nothing down to its children.
 */
export function skipTick(layer: Container): number {
  if (layer.renderGroup || !layer.parentRenderGroup) return -1;
  for (let c: Container | null = layer; c && !c.renderGroup; c = c.parent)
    if ((c as Passed).didChange) return layer.parentRenderGroup.updateTick;
  return -1;
}

/** Leave `child`, a culled one, out of the pass of `tick`; false when it has to go through it. */
export function skip(child: Passed, tick: number): boolean {
  // a render group of its own has its own pass, and nothing under it to leave out
  if (child.didChange || child.renderGroup) return false;
  child.updateTick = tick;
  return true;
}

/** Ready a child that was left out to be shown: the next pass computes it anew. */
export function revive(child: Passed) {
  child._updateFlags = ALL_FLAGS;
  child.updateTick = -1;
  // `_onUpdate` queues a child only when it has no change waiting already
  child.didChange = false;
  child._onUpdate();
}

/**
 * Does a transform pass leave out and take back a child as said above? Tried on three containers,
 * rather than read from the source, which a build minifies.
 */
export function probe(run: typeof updateRenderGroupTransforms): boolean {
  try {
    const root = new Container({ isRenderGroup: true }),
      mover = root.addChild(new Container()),
      child = mover.addChild(new Container()) as Passed,
      group = root.renderGroup!;
    const pass = () => {
      group.structureDidChange = true;
      run(group);
    };
    const at = () => child.relativeGroupTransform.tx;
    pass();
    if (typeof group.updateTick !== 'number' || typeof child._onUpdate !== 'function') return false;
    mover.x = 1;
    const left = skip(child, group.updateTick);
    pass();
    const stayed = left && at() === 0 && child.didChange === false;
    revive(child);
    pass();
    const works = stayed && at() === 1;
    root.destroy({ children: true });
    return works;
  } catch {
    return false;
  }
}

let works: boolean | undefined;

/** `probe` of this Pixi's own pass, tried once. */
export const canSkipPass = () => (works ??= probe(updateRenderGroupTransforms));
