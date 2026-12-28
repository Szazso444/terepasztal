import { RendererType, TextureSource, type Texture, type WebGLRenderer } from 'pixi.js';
import { installLevels, residentLevel } from '../engine/mipLevels';
import { workerUnpacker, type Unpacker } from './groundCopy';
import { putTopLevel } from './groundGl';
import {
  BUDGET,
  levelBytes,
  keepFor,
  overlaps,
  planLevels,
  type Gaze,
  type Picture,
  type Rect,
  type Wish,
} from './groundLevels';

/** What moving levels needs of the graphics card. */
export type GroundCard = {
  /** The finest level of the source on the card. */
  level(source: TextureSource): number;
  /** Put levels `level` and coarser of `from` behind `into` (they may be one). */
  install(into: TextureSource, from: TextureSource, level: number): void;
  /**
   * `into` holds levels 1 and coarser: give it level 0 as well, from `top`, and keep the ones it
   * has.
   */
  putTop(into: TextureSource, top: TextureSource): void;
  /** Uploads a source, with its mipmaps where it makes them. */
  upload(source: TextureSource): void;
};

/** A renderer as far as the card needs it; `ground` stands in for it in tests. */
export type GroundRenderer = {
  readonly type: number;
  readonly texture: { initSource(source: TextureSource): unknown };
  readonly ground?: GroundCard;
};

/**
 * Whether PixiJS still has the members of its WebGL texture system that cutting and restoring reach
 * into (`engine/mipLevels.ts`, `groundGl.ts`), and the context is WebGL 2, which can read a mipmap
 * level back.
 */
function reachable(renderer: GroundRenderer) {
  const { context, texture, renderTarget } = renderer as unknown as Partial<WebGLRenderer>;
  const has = (object: unknown, name: string) =>
    typeof (object as Record<string, unknown> | undefined)?.[name] === 'function';
  return (
    context?.webGLVersion === 2 &&
    has(texture, 'getGlSource') &&
    has(texture, 'unbind') &&
    has(renderTarget?.adaptor, 'bindFramebuffer') &&
    '_gpuData' in new TextureSource()
  );
}

/**
 * The card of a WebGL 2 renderer whose PixiJS can be reached into; null for any other, where every
 * picture stays whole.
 */
export function groundCard(renderer: GroundRenderer): GroundCard | null {
  if (renderer.ground) return renderer.ground;
  if (renderer.type !== RendererType.WEBGL || !('gl' in renderer) || !reachable(renderer))
    return null;
  const webgl = renderer as unknown as WebGLRenderer;
  return {
    level: (source) => residentLevel(webgl, source),
    install: (into, from, level) => {
      try {
        installLevels(webgl, into, from, level);
      } catch (error) {
        // the copy leaves its own framebuffer bound, which the next draw would go into
        (
          webgl.renderTarget.adaptor as unknown as { bindFramebuffer(to: null): void }
        ).bindFramebuffer(null);
        throw error;
      }
    },
    putTop: (into, top) => putTopLevel(webgl, into, top),
    upload: (source) => void webgl.texture.initSource(source),
  };
}

/**
 * Time a frame gives to moving levels on the card (ms): restores, each an upload of a megabyte,
 * and cuts stop once it is spent. One restore goes through in any case.
 */
export const FRAME_MS = 4;
/** Copies being unpacked or waiting for their frame, at most. */
const IN_FLIGHT = 12;
/** The same while they are only brought ahead of time: few, so that a wanted one is not behind them. */
const AHEAD_IN_FLIGHT = 4;
interface Entry extends Picture {
  id: string;
  texture: Texture;
  /** the finest level on the card */
  level: number;
  /** the picture's compressed pixels; null where there are none, and it is painted again */
  copy: Blob | null;
  wish: Wish;
  /** its copy is being unpacked, or the pixels wait for their frame */
  asked: boolean;
}

/** What is wanted now before what is brought ahead of time, then as planned. */
const sooner = (a: Entry, b: Entry) =>
  Number(a.level <= a.wish.now) - Number(b.level <= b.wish.now) || a.wish.rank - b.wish.rank || 0;

/**
 * Keeps on the graphics card as much of each chunk's base picture as `groundLevels.ts` plans: cuts
 * the far ones to coarse levels and brings finer ones back from their compressed copies. A picture
 * is known by its texture, so one that was painted over takes nothing of the old one with it: what
 * is unpacked for a texture that has gone is dropped.
 */
export class GroundDetail {
  private card: GroundCard | null = null;
  /** no card can be had: nothing is kept */
  private off = false;
  private readonly entries = new Map<Texture, Entry>();
  private ready: { entry: Entry; pixels: ArrayBuffer }[] = [];
  private flying = 0;
  private gaze: (Gaze & { time: number; aim: number }) | null = null;
  /** bytes the close-view copies held at the last `step` */
  private sharp = 0;
  /** when this frame's work began, moved back by what it took before `step` */
  private began = 0;
  /** milliseconds pictures arriving since the last `step` have taken of the frame's time */
  private spent = 0;
  private planned = false;
  /** what the pictures may take on the screen last looked at */
  private limit = 0;
  /** bytes of the tracked pictures on the card */
  held = 0;
  /** restores done, for measurements */
  restores = 0;
  /**
   * Pictures without a copy that are to be painted again, each with its chunk's id. A season's fade
   * leaves a chunk two pictures for a while, and only the one it still has can be painted.
   */
  readonly repaints = new Map<Texture, string>();

  constructor(
    /**
     * A source of these pixels, built as the painted one was, so it uploads the same; without
     * `mipmaps` it holds level 0 alone.
     */
    private readonly make: (
      pixels: Uint8ClampedArray,
      width: number,
      height: number,
      mipmaps: boolean,
    ) => TextureSource,
    private readonly unpacker: Unpacker = workerUnpacker(),
    private readonly budget = BUDGET,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  /** Are copies worth packing? */
  get wanted() {
    return !this.off;
  }

  attach(renderer: GroundRenderer) {
    this.card = groundCard(renderer);
    if (this.card) return;
    this.off = true;
    this.clear();
  }

  /**
   * A painted base picture at (left, top), whole on the card or about to be. It is cut at once to
   * what the view and the budget allow.
   */
  track(id: string, texture: Texture, left: number, top: number, copy: Blob | null) {
    if (this.off) return;
    this.sweep();
    const { pixelWidth: width, pixelHeight: height } = texture.source;
    const entry: Entry = {
      id,
      texture,
      left,
      top,
      width,
      height,
      level: 0,
      copy,
      wish: { level: 0, rank: Infinity, now: 0 },
      asked: false,
    };
    this.entries.set(texture, entry);
    this.held += levelBytes(width, height, 0);
    this.planned = false;
    if (!this.card || !this.gaze) return;
    this.plan();
    const from = this.clock();
    if (entry.wish.level > 0) this.cut(entry, entry.wish.level);
    // Room for what is kept of it, out of the frame's time: whatever else is past the limit, as
    // after it drops, is left to the frames that follow.
    this.makeRoom(0, from + FRAME_MS - this.spent, levelBytes(width, height, entry.level));
    this.spent += this.clock() - from;
  }

  /** Every picture is gone, as after a lost context. */
  clear() {
    this.entries.clear();
    this.repaints.clear();
    this.ready = [];
    this.held = 0;
    this.planned = false;
  }

  destroy() {
    this.clear();
    this.off = true;
    this.unpacker.destroy();
  }

  /** Is every picture in `view` on the card as finely as planned? */
  settled(view: Rect) {
    if (this.off || !this.card) return true;
    // a view no frame has looked at yet has nothing planned for it
    const seen = this.gaze?.view;
    if (!seen || seen.x !== view.x || seen.y !== view.y || seen.w !== view.w || seen.h !== view.h)
      return false;
    this.plan();
    for (const e of this.entries.values())
      if (!e.texture.destroyed && e.level > e.wish.now && overlaps(e, view)) return false;
    return true;
  }

  /**
   * One frame's work, for the camera's view at `scale` screen pixels a world pixel, zooming to
   * `aim` of them.
   */
  step(view: Rect, scale: number, time: number, aim = scale, sharp = 0) {
    if (this.off || !this.card) return;
    if (sharp !== this.sharp) this.planned = false;
    this.sharp = sharp;
    this.look(view, scale, time, aim);
    this.sweep();
    this.plan();
    this.began = this.clock() - this.spent;
    this.spent = 0;
    // past what the card may hold, as after the limit drops, spare pictures go a frame at a time
    this.makeRoom(0, this.began + FRAME_MS);
    this.install();
    this.ask();
  }

  private look(view: Rect, scale: number, time: number, aim: number) {
    const last = this.gaze,
      dt = last ? (time - last.time) / 1000 : 0;
    const panX = last && dt > 0 ? (view.x + view.w / 2 - last.view.x - last.view.w / 2) / dt : 0,
      panY = last && dt > 0 ? (view.y + view.h / 2 - last.view.y - last.view.h / 2) / dt : 0;
    if (
      !last ||
      scale !== last.scale ||
      aim !== last.aim ||
      view.x !== last.view.x ||
      view.y !== last.view.y ||
      view.w !== last.view.w ||
      view.h !== last.view.h ||
      panX !== last.panX ||
      panY !== last.panY
    )
      this.planned = false;
    this.gaze = {
      view: { ...view },
      scale,
      time,
      aim,
      panX,
      panY,
      sharp: this.sharp,
      target:
        aim === scale ? undefined : { view: ending(view, last?.view, scale / aim), scale: aim },
    };
  }

  /** Whether this picture is one of those kept here. */
  has(texture: Texture) {
    return this.entries.has(texture);
  }

  /** Forget the pictures whose textures were destroyed. */
  private sweep() {
    for (const e of this.entries.values())
      if (e.texture.destroyed) {
        this.entries.delete(e.texture);
        this.held -= levelBytes(e.width, e.height, e.level);
        this.repaints.delete(e.texture);
        this.planned = false;
      }
  }

  private plan() {
    if (this.planned || !this.gaze) return;
    this.planned = true;
    const list = [...this.entries.values()];
    const wishes = planLevels(list, this.gaze, this.budget);
    let wished = 0;
    list.forEach((e, i) => {
      e.wish = wishes[i];
      wished += levelBytes(e.width, e.height, e.wish.level);
    });
    // a view that does not fit the budget is held whole all the same
    this.limit = Math.max(keepFor(this.gaze, this.budget), wished);
  }

  private cut(e: Entry, level: number) {
    const source = e.texture.source;
    // whole on the card first: a picture painted before the first frame is not there yet
    if (this.card!.level(source) < 0) this.card!.upload(source);
    this.card!.install(source, source, level);
    this.note(e, this.card!.level(source));
  }

  private note(e: Entry, level: number) {
    if (level < 0) return;
    this.held += levelBytes(e.width, e.height, level) - levelBytes(e.width, e.height, e.level);
    e.level = level;
  }

  /** Pictures finer than planned, the farthest from the middle of the view first. */
  private spare() {
    const { view } = this.gaze!,
      x = view.x + view.w / 2,
      y = view.y + view.h / 2;
    return [...this.entries.values()]
      .filter((e) => e.level < e.wish.level)
      .map((e) => ({ e, far: Math.hypot(e.left + e.width / 2 - x, e.top + e.height / 2 - y) }))
      .sort((a, b) => b.far - a.far)
      .map(({ e }) => e);
  }

  /**
   * Cut pictures finer than planned until `bytes` more fit what the card may hold, or the clock
   * passes `until`, though not before `least` bytes are let go. While they fit they are kept, so
   * that going back costs nothing.
   */
  private makeRoom(bytes: number, until: number, least = 0) {
    if (!this.gaze || this.held + bytes <= this.limit) return;
    const start = this.held;
    for (const e of this.spare()) {
      if (this.held + bytes <= this.limit) return;
      if (start - this.held >= least && this.clock() >= until) return;
      this.cut(e, e.wish.level);
    }
  }

  /** Put unpacked pictures on the card, the soonest wanted first, while the frame has time. */
  private install() {
    let restores = 0;
    const until = this.began + FRAME_MS;
    this.ready.sort((a, b) => sooner(a.entry, b.entry));
    while (this.ready.length && (!restores || this.clock() < until)) {
      const { entry: e, pixels } = this.ready[0];
      const level = e.wish.level;
      if (this.entries.get(e.texture) === e && !e.texture.destroyed && level < e.level) {
        const more = levelBytes(e.width, e.height, level) - levelBytes(e.width, e.height, e.level);
        // The frame's first restore lets go of as much as it brings, however long that takes, and
        // goes through: past the limit what is held does not grow, and the cuts of the frames
        // that follow bring it under.
        const before = this.held;
        this.makeRoom(more, until, restores ? 0 : more);
        // no room yet: it waits for the next frame's cuts
        if (this.held + more > this.limit && (restores || before - this.held < more)) break;
        this.restore(e, new Uint8ClampedArray(pixels), level);
        restores++;
      }
      e.asked = false;
      this.ready.shift();
    }
  }

  /**
   * Level 0 on a picture that has level 1 is put on alone, and no mipmap is made again. From
   * farther down the levels between are missing too: the picture is uploaded whole, as it was
   * first, and cut.
   */
  private restore(e: Entry, pixels: Uint8ClampedArray, level: number) {
    const top = level === 0 && e.level === 1;
    const fresh = this.make(pixels, e.width, e.height, !top);
    try {
      this.card!.upload(fresh);
      if (top) this.card!.putTop(e.texture.source, fresh);
      else this.card!.install(e.texture.source, fresh, level);
      this.note(e, this.card!.level(e.texture.source));
      this.restores++;
    } catch (error) {
      console.warn(`Landscape: a ground copy was not restored: ${String(error)}`);
      e.copy = null;
    }
    fresh.destroy();
  }

  /**
   * Ask for the pictures planned finer than they are, the soonest first. Those wanted now come
   * first; only when none of them waits are others brought ahead of time.
   */
  private ask() {
    const short: Entry[] = [];
    let wanted = false;
    for (const e of this.entries.values()) {
      if (e.level <= e.wish.now) this.repaints.delete(e.texture);
      if (e.level > e.wish.now) wanted = true;
      if (e.level > e.wish.level && !e.asked) short.push(e);
    }
    short.sort(sooner);
    let room = (wanted ? IN_FLIGHT : AHEAD_IN_FLIGHT) - this.flying - this.ready.length;
    for (const e of short) {
      const now = e.level > e.wish.now;
      if (wanted && !now) break;
      if (!e.copy) {
        // a paint takes too long to be spent on what only may be wanted
        if (now) this.repaints.set(e.texture, e.id);
        continue;
      }
      if (room <= 0) continue;
      room--;
      this.fetch(e, e.copy);
    }
  }

  private fetch(e: Entry, copy: Blob) {
    e.asked = true;
    this.flying++;
    this.unpacker.unpack(copy).then(
      (pixels) => {
        this.flying--;
        if (this.entries.get(e.texture) === e) this.ready.push({ entry: e, pixels });
      },
      (error) => {
        this.flying--;
        if (this.off || this.entries.get(e.texture) !== e) return;
        console.warn(`Landscape: a ground copy was lost, painting it again: ${String(error)}`);
        e.copy = null;
        e.asked = false;
      },
    );
  }
}

/**
 * The view a zoom under way ends on, `by` times as wide as `view` is now. The camera zooms about
 * one point of the screen; the view of the frame before (`last`) tells which, else the middle.
 */
export function ending(view: Rect, last: Rect | undefined, by: number): Rect {
  const k = last ? view.w / last.w : 1;
  let x = view.x + view.w / 2,
    y = view.y + view.h / 2;
  if (last && Math.abs(k - 1) > 1e-6) {
    const px = (view.x - k * last.x) / (1 - k),
      py = (view.y - k * last.y) / (1 - k);
    // a pan in the same frame would send the point far off: it lies on the screen
    x = Math.max(view.x, Math.min(view.x + view.w, px));
    y = Math.max(view.y, Math.min(view.y + view.h, py));
  }
  return { x: x + (view.x - x) * by, y: y + (view.y - y) * by, w: view.w * by, h: view.h * by };
}
