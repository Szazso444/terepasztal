import { Container, RenderGroup, Sprite, ViewContainer } from 'pixi.js';

/**
 * Which children of a culled layer changed, told by Pixi as it happens, so that `ChunkCull` need
 * not read every child's change counters each frame. A child's two counters move only here:
 *
 * - `Container._onUpdate` (transform, visibility, tint, culled): it tells the child's render group
 *   (`onChildUpdate`) the first time since the last transform pass, while `didChange` is false;
 * - `ViewContainer.onViewUpdate` (texture, geometry): every time, so the method itself is wrapped;
 *   the group hears of it only while `didViewUpdate` is false, which it never is for a child not
 *   yet drawn;
 * - adding, removing and swapping the children of a container: nothing is told, but a container
 *   with children is looked at every frame anyway, and a first child tells the group of itself.
 *
 * `cullSignals.test.ts` fails when Pixi writes a counter anywhere else.
 */

/** What is told of changes: the culling of one layer. */
export interface Signalled {
  touch(child: Container): void;
}

const layers = new WeakMap<Container, Signalled>();

/** From now on tell `cull` of the children of `layer` that change. */
export function listen(layer: Container, cull: Signalled) {
  layers.set(layer, cull);
}

/** `changed`, or something it stands in, is a child of a layer that is listened to. */
function note(changed: Container) {
  for (let c = changed; c.parent; c = c.parent) layers.get(c.parent)?.touch(c);
}

type Viewed = { onViewUpdate(this: Container): void };
const view = ViewContainer?.prototype as unknown as Viewed | undefined;
const pixiViewUpdate = view?.onViewUpdate;
// wrapped as the module loads: a Graphics or a sprite of a changing texture keeps the method it
// found when it was made, to be called back by
if (view && typeof pixiViewUpdate === 'function')
  view.onViewUpdate = function (this: Container) {
    pixiViewUpdate.call(this);
    note(this);
  };

type Told = RenderGroup & { onChildUpdate(child: Container): void };
const hooked = new WeakSet<RenderGroup>();

/** Hear of the changes `group` hears of: its own `onChildUpdate` runs first, as before. */
export function hook(group: RenderGroup) {
  if (hooked.has(group)) return;
  hooked.add(group);
  const told = group as Told,
    pixi = told.onChildUpdate;
  told.onChildUpdate = function (this: Told, child: Container) {
    pixi.call(this, child);
    note(child);
  };
}

/** Is `child` one whose changes are not all told: it has to be looked at every frame. */
export function unheard(child: Container) {
  return (
    child.children.length > 0 ||
    !!child.renderGroup ||
    Object.hasOwn(child, 'onViewUpdate') ||
    Object.hasOwn(child, '_onUpdate')
  );
}

let works: boolean | undefined;

/** Does this Pixi tell of changes as said above? Tried once, on two containers. */
export function canSignal(): boolean {
  if (works !== undefined) return works;
  try {
    const root = new Container({ isRenderGroup: true }),
      layer = root.addChild(new Container()),
      heard: Container[] = [];
    listen(layer, { touch: (c) => heard.push(c) });
    hook(root.renderGroup!);
    const child = layer.addChild(new Sprite());
    const told = () => heard.splice(0).includes(child);
    const added = told();
    (child as unknown as { didChange: boolean }).didChange = false;
    child.x = 1;
    const moved = told();
    // a view change is told though the group, its flag being set, would not hear of it again
    (child as unknown as { onViewUpdate(): void }).onViewUpdate();
    (child as unknown as { onViewUpdate(): void }).onViewUpdate();
    works = added && moved && heard.length === 2;
    layers.delete(layer);
    root.destroy({ children: true });
  } catch {
    works = false;
  }
  return works;
}
