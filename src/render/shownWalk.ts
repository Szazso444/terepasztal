import { Container, type InstructionSet, type Renderer, type RenderLayer } from 'pixi.js';

/** The part of Pixi's collect walk this stands in for; neither is in its public types. */
type Collects = (set: InstructionSet, renderer: Renderer, layer: RenderLayer | null) => void;
type Walked = Container & { collectRenderables: Collects; collectRenderablesSimple: Collects };

const pixi = Container.prototype as unknown as Partial<Walked>;

/** How far ahead in the old list a child is looked for before it is taken for one that moved in. */
const LOOK = 8;
/** After this many such children in a row the whole old list is searched, once. */
const LOST = 16;
/** After this many of those searches in one walk that found nothing, there are no more. */
const VAIN = 4;

/**
 * Pixi's walk of one layer, leaving out the calls to culled children. A culled child's
 * `collectRenderables` returns at once, so leaving the call out changes no instruction, but making
 * it reads the child: with some 200 000 culled children that was most of the walk.
 *
 * The children stay where they are. Beside `children` this keeps a list of the same length with each
 * child's slot, and `hidden` says by slot which are culled, so the walk reads a child only when it
 * calls it. Before a walk the list is brought up to date by comparing `children` with the children
 * it was made from, entry by entry: that sees every add, removal and reorder, however it was made,
 * without reading a child that stayed. A slot belongs to a child, not to a place, so whatever the
 * comparison makes of what moved, a child gets its own slot or slot 0, which is never hidden.
 *
 * `hidden` may only be set for a child that is culled; `ChunkCull` sets and clears it as it sets
 * `culled`, and nothing else sets `culled` on the children of a layer it culls.
 */
export class ShownWalk {
  /** by slot: 1 when the child is culled and need not be called; slot 0 stays 0 */
  hidden = new Uint8Array(64);
  private slots = new Map<Container, number>();
  private free: number[] = [];
  private next = 1;
  /** by slot: the walk before which it was given; a child that new is in no old list */
  private born = new Int32Array(64);
  private walks = 1;
  /** children that left since the last walk, whose slots are still to be given back */
  private gone: Container[] = [];
  /** the children at the last walk, and their slots */
  private kids: Container[] = [];
  private ids = new Int32Array(64);
  /** old entries written over before they were placed again, during `sync` */
  private heldKids: Container[] = [];
  private heldIds: number[] = [];
  /** How many children the last walk looked up, having lost their place. */
  looked = 0;
  /** How many old entries the last walk compared a child with, looking for it. */
  compared = 0;

  /**
   * Take over `layer`'s walk of its children. Null, and Pixi's own walk stays, when this Pixi has
   * no `collectRenderablesSimple` or the layer walks in a way of its own.
   */
  static over(layer: Container): ShownWalk | null {
    const own = layer as Walked;
    if (typeof pixi.collectRenderablesSimple !== 'function') return null;
    if (own.collectRenderablesSimple !== pixi.collectRenderablesSimple) return null;
    const walk = new ShownWalk(layer);
    own.collectRenderablesSimple = (set, renderer, current) => walk.collect(set, renderer, current);
    return walk;
  }

  private constructor(private layer: Container) {}

  /** `child` joined the layer: the slot it is marked by. */
  join(child: Container): number {
    // only Pixi's own `collectRenderables` is known to do nothing for a culled child
    if ((child as Walked).collectRenderables !== pixi.collectRenderables) return 0;
    let slot = this.slots.get(child);
    if (slot === undefined) {
      slot = this.free.pop() ?? this.next++;
      this.slots.set(child, slot);
      if (slot >= this.hidden.length) {
        const grown = new Uint8Array(this.hidden.length * 2);
        grown.set(this.hidden);
        this.hidden = grown;
        const born = new Int32Array(grown.length);
        born.set(this.born);
        this.born = born;
      }
      this.born[slot] = this.walks;
    }
    this.hidden[slot] = 0;
    return slot;
  }

  /** `child` left the layer. */
  leave(child: Container) {
    const slot = this.slots.get(child);
    if (slot === undefined) return;
    this.hidden[slot] = 0;
    this.gone.push(child);
    // a layer that is not drawn does not hold on to what left it: the list is made afresh
    if (this.gone.length > 1024 + this.kids.length / 4) {
      this.kids.length = 0;
      this.release();
    }
  }

  /** Give back the slots of the children that left, once the list no longer holds them. */
  private release() {
    for (const child of this.gone) {
      // one that came back keeps its slot
      if (child.parent === this.layer) continue;
      const slot = this.slots.get(child);
      if (slot === undefined) continue;
      this.slots.delete(child);
      this.free.push(slot);
    }
    this.gone.length = 0;
  }

  private collect(set: InstructionSet, renderer: Renderer, current: RenderLayer | null) {
    const children = this.layer.children as Walked[];
    this.sync(children);
    const ids = this.ids,
      hidden = this.hidden;
    for (let i = 0, n = children.length; i < n; i++)
      if (!hidden[ids[i]]) children[i].collectRenderables(set, renderer, current);
  }

  /**
   * Make `kids` and `ids` match `children`, in place. The old list is read ahead of where the new
   * one is written; an old entry about to be written over before its turn is held aside.
   *
   * Children are compared with `Object.is`: V8 compiles `===` between objects to a read of each
   * one's type, which is the read of every child this walk is there to avoid.
   */
  private sync(children: Container[]) {
    const n = children.length,
      kids = this.kids,
      m = kids.length,
      held = this.heldKids,
      heldIds = this.heldIds;
    if (n > this.ids.length) {
      const grown = new Int32Array(Math.max(n, this.ids.length * 2));
      grown.set(this.ids);
      this.ids = grown;
    }
    const ids = this.ids;
    // the unplaced old entries are held[head..] and then kids[at..m)
    let head = 0,
      at = 0,
      lost = 0,
      vain = 0;
    this.looked = this.compared = 0;
    for (let i = 0; i < n; i++) {
      const child = children[i];
      const waiting = held.length - head;
      if (!waiting && at === i && Object.is(kids[i], child)) {
        at++;
        lost = 0;
        continue;
      }
      // where the child stands among the unplaced old entries, if it is near their front
      const left = waiting + m - at,
        near = Math.min(left, LOOK);
      let k = 0;
      while (k < near && !Object.is(k < waiting ? held[head + k] : kids[at + k - waiting], child))
        k++;
      let found = k < near,
        slot = 0;
      this.compared += found ? k + 1 : k;
      if (!found) {
        slot = this.slots.get(child) ?? 0;
        this.looked++;
        // a long run of strangers that are not new: the old list has a long run to skip
        if (this.born[slot] !== this.walks && lost++ === LOST && vain < VAIN) {
          while (
            k < left &&
            !Object.is(k < waiting ? held[head + k] : kids[at + k - waiting], child)
          )
            k++;
          found = k < left;
          this.compared += k - near;
          if (!found) vain++;
        }
      }
      if (found) {
        slot = k < waiting ? heldIds[head + k] : ids[at + k - waiting];
        // the entries passed over have left their place; they are looked up where they turn up
        const fromHeld = Math.min(k + 1, waiting);
        head += fromHeld;
        at += k + 1 - fromHeld;
        lost = 0;
      }
      if (at === i && i < m) {
        held.push(kids[i]);
        heldIds.push(ids[i]);
        at++;
      }
      if (head === held.length) head = held.length = heldIds.length = 0;
      else if (head > 1024 && head * 2 > held.length) {
        held.splice(0, head);
        heldIds.splice(0, head);
        head = 0;
      }
      kids[i] = child;
      ids[i] = slot;
    }
    held.length = heldIds.length = 0;
    kids.length = n;
    this.walks++;
    this.release();
  }
}
