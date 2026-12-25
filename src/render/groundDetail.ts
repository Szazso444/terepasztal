import { RendererType, type Texture, type TextureSource, type WebGLRenderer } from 'pixi.js';
import { installLevels, residentLevel } from '../engine/mipLevels';
import type { Rect } from '../engine/residency';
import { workerUnpacker, type Unpacker } from './groundCopy';
import { BUDGET, budgetFor, levelBytes, planLevels, type Picture, type Wish } from './groundLevels';

/** What moving levels needs of the graphics card. */
export type GroundCard = {
  /** The finest level of the source on the card. */
  level(source: TextureSource): number;
  /** Put levels `level` and coarser of `from` behind `into` (they may be one). */
  install(into: TextureSource, from: TextureSource, level: number): void;
  /** Uploads a source whole, with its mipmaps. */
  upload(source: TextureSource): void;
};

/** A renderer as far as the card needs it; `ground` stands in for it in tests. */
export type GroundRenderer = {
  readonly type: number;
  readonly texture: { initSource(source: TextureSource): unknown };
  readonly ground?: GroundCard;
};

/** The card of a WebGL renderer; null for any other, where every picture stays whole. */
export function groundCard(renderer: GroundRenderer): GroundCard | null {
  if (renderer.ground) return renderer.ground;
  if (renderer.type !== RendererType.WEBGL || !('gl' in renderer)) return null;
  const webgl = renderer as unknown as WebGLRenderer;
  return {
    level: (source) => residentLevel(webgl, source),
    install: (into, from, level) => installLevels(webgl, into, from, level),
    upload: (source) => void webgl.texture.initSource(source),
  };
}

/** Restores put on the card in one frame, at most: each is an upload of a megabyte. */
export const RESTORES_A_FRAME = 8;
/** Copies being unpacked or waiting for their frame, at most. */
const IN_FLIGHT = 24;
/** Cuts in one frame, at most: copies the card makes within itself. */
const CUTS_A_FRAME = 48;
/** How long a picture stays finer than planned before it is cut down (ms). */
export const DROP_AFTER_MS = 1500;

interface Entry extends Picture {
  id: string;
  texture: Texture;
  /** the finest level on the card */
  level: number;
  /** the picture's compressed pixels; null where there are none, and it is painted again */
  copy: Blob | null;
  wish: Wish;
  spareSince: number | null;
  /** its copy is being unpacked, or the pixels wait for their frame */
  asked: boolean;
}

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
  private gaze: { view: Rect; scale: number; time: number; panX: number; panY: number } | null =
    null;
  private planned = false;
  /** what the pictures may take on the screen last looked at */
  private limit = 0;
  /** bytes of the tracked pictures on the card */
  held = 0;
  /** restores done, for measurements */
  restores = 0;
  /** chunks without a copy whose picture is to be painted again, by id */
  readonly repaints = new Map<string, Texture>();

  constructor(
    /** A source of these pixels, built as the painted one was, so it uploads the same. */
    private readonly make: (
      pixels: Uint8ClampedArray,
      width: number,
      height: number,
    ) => TextureSource,
    private readonly unpacker: Unpacker = workerUnpacker(),
    private readonly budget = BUDGET,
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
      wish: { level: 0, rank: Infinity },
      spareSince: null,
      asked: false,
    };
    this.entries.set(texture, entry);
    this.held += levelBytes(width, height, 0);
    this.repaints.delete(id);
    this.planned = false;
    if (!this.card || !this.gaze) return;
    this.plan();
    if (entry.wish.level > 0) this.cut(entry, entry.wish.level);
    // as many cuts as it takes: it is one picture's worth, and the budget is never passed
    this.makeRoom(0, Infinity);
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
      if (
        !e.texture.destroyed &&
        e.level > e.wish.level &&
        e.left < view.x + view.w &&
        e.left + e.width > view.x &&
        e.top < view.y + view.h &&
        e.top + e.height > view.y
      )
        return false;
    return true;
  }

  /** One frame's work, for the camera's view at `scale` screen pixels a world pixel. */
  step(view: Rect, scale: number, time: number) {
    if (this.off || !this.card) return;
    this.look(view, scale, time);
    this.sweep();
    this.plan();
    let cuts = CUTS_A_FRAME;
    // pictures tracked before there was a card may be over the budget
    cuts -= this.makeRoom(0, cuts);
    cuts -= this.install(cuts);
    this.dropSpare(time, cuts);
    this.ask();
  }

  private look(view: Rect, scale: number, time: number) {
    const last = this.gaze,
      dt = last ? (time - last.time) / 1000 : 0;
    const panX = last && dt > 0 ? (view.x + view.w / 2 - last.view.x - last.view.w / 2) / dt : 0,
      panY = last && dt > 0 ? (view.y + view.h / 2 - last.view.y - last.view.h / 2) / dt : 0;
    if (
      !last ||
      scale !== last.scale ||
      view.x !== last.view.x ||
      view.y !== last.view.y ||
      view.w !== last.view.w ||
      view.h !== last.view.h ||
      panX !== last.panX ||
      panY !== last.panY
    )
      this.planned = false;
    this.gaze = { view: { ...view }, scale, time, panX, panY };
  }

  /** Forget the pictures whose textures were destroyed. */
  private sweep() {
    for (const e of this.entries.values())
      if (e.texture.destroyed) {
        this.entries.delete(e.texture);
        this.held -= levelBytes(e.width, e.height, e.level);
        if (this.repaints.get(e.id) === e.texture) this.repaints.delete(e.id);
        this.planned = false;
      }
  }

  private plan() {
    if (this.planned || !this.gaze) return;
    this.planned = true;
    const list = [...this.entries.values()];
    this.limit = budgetFor(this.gaze, this.budget);
    const wishes = planLevels(list, this.gaze, this.budget);
    list.forEach((e, i) => (e.wish = wishes[i]));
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

  /** Cut pictures finer than planned, those that give most first, until `bytes` more fit. */
  private makeRoom(bytes: number, cuts: number) {
    if (!this.gaze || this.held + bytes <= this.limit) return 0;
    const excess = (e: Entry) =>
      levelBytes(e.width, e.height, e.level) - levelBytes(e.width, e.height, e.wish.level);
    const spare = [...this.entries.values()]
      .filter((e) => e.level < e.wish.level)
      .map((e) => ({ e, bytes: excess(e) }))
      .sort((a, b) => b.bytes - a.bytes);
    let done = 0;
    for (const { e } of spare) {
      if (done >= cuts || this.held + bytes <= this.limit) break;
      this.cut(e, e.wish.level);
      done++;
    }
    return done;
  }

  /** Put unpacked pictures on the card; returns the cuts it took to make room. */
  private install(cuts: number) {
    let restores = 0,
      used = 0;
    this.ready.sort((a, b) => a.entry.wish.rank - b.entry.wish.rank);
    while (this.ready.length && restores < RESTORES_A_FRAME) {
      const { entry: e, pixels } = this.ready[0];
      const level = e.wish.level;
      if (this.entries.get(e.texture) === e && !e.texture.destroyed && level < e.level) {
        const more = levelBytes(e.width, e.height, level) - levelBytes(e.width, e.height, e.level);
        used += this.makeRoom(more, cuts - used);
        // no room yet: it waits for the next frame's cuts
        if (this.held + more > this.limit) break;
        const whole = this.make(new Uint8ClampedArray(pixels), e.width, e.height);
        try {
          this.card!.upload(whole);
          this.card!.install(e.texture.source, whole, level);
          this.note(e, this.card!.level(e.texture.source));
          this.restores++;
        } catch (error) {
          console.warn(`Landscape: a ground copy was not restored: ${String(error)}`);
          e.copy = null;
        }
        whole.destroy();
        restores++;
      }
      e.asked = false;
      this.ready.shift();
    }
    return used;
  }

  private dropSpare(time: number, cuts: number) {
    for (const e of this.entries.values()) {
      if (e.level >= e.wish.level) {
        e.spareSince = null;
        continue;
      }
      e.spareSince ??= time;
      if (cuts <= 0 || time - e.spareSince < DROP_AFTER_MS) continue;
      this.cut(e, e.wish.level);
      e.spareSince = null;
      cuts--;
    }
  }

  /** Ask for the pictures planned finer than they are, the soonest first. */
  private ask() {
    let room = IN_FLIGHT - this.flying - this.ready.length;
    const short: Entry[] = [];
    for (const e of this.entries.values()) {
      if (e.level <= e.wish.level) {
        if (this.repaints.get(e.id) === e.texture) this.repaints.delete(e.id);
      } else if (!e.asked) short.push(e);
    }
    short.sort((a, b) => a.wish.rank - b.wish.rank);
    for (const e of short) {
      if (!e.copy) {
        this.repaints.set(e.id, e.texture);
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
