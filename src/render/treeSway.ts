import type { Sprite, Texture } from 'pixi.js';
import type { WindState } from '../sim/wind';
import { undress } from './cutout';
import type { Shedding } from './leafFall';
import { TREE_SWAY, gustAt, lot, treeLean } from './lifeMotion';

/** Trees are kept in cells of this many world px, so a frame looks only at those in view. */
const CELL = 256;
/** World px kept round the view: a tree's foot may stand this far outside it and still show. */
const MARGIN = 96;
/** How high up its height the gust that moves a tree is read. */
const GUST_AT = 0.7;
/** Trees this close to a train (tiles on the ground, either axis) and in front of it turn see-through. */
const FADE_TILES = 1.3;
/** How see-through their lower part gets, in steps, and how fast (per second) they ease there and back. */
export const FADE_ALPHA = 0.38;
const FADE_STEPS = [1, 0.8, 0.6, FADE_ALPHA];
const FADE_RATE = 6;
/**
 * What gives less than this many world px of height times its give (`amp`) is low: a fern, a herb, a
 * bush. In a breeze its tip goes some half a world px either way.
 */
const LOW_SWING = 24;
/** Seen from further off than this zoom what is low stands still, and the trees move by quarters. */
export const FAR_SWAY = 1;
/** A tree reads the gust once in this many of its moves: a gust is slow, and dear to read. */
const GUST_EVERY = 4;

/** One tree: its sprite and what it was drawn at, and how it moves. */
interface Tree {
  s: Sprite;
  /** its picture's name */
  key: string;
  height: number;
  scaleY: number;
  amp: number;
  om: number;
  ph: number;
  /** the gust at the tree, and how many moves it was read ago */
  gust: number;
  since: number;
  /** the picture with its lower part see-through at `level`, where the tree has one */
  faded: ((level: number) => Texture) | null;
  base: Texture;
  /** how far it has faded, 0 (solid) to 1 (fully faded), and the step its texture shows */
  k: number;
  shown: number;
}
/** What stands in one cell: the trees, and what is low. */
interface Cell {
  tall: Set<Tree>;
  low: Set<Tree>;
}
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

const cellOf = (x: number, y: number) =>
  (Math.floor(y / CELL) + 0x8000) * 0x10000 + Math.floor(x / CELL) + 0x8000;

/**
 * Trees lean and sway in the game's own wind (#515), more in a gust. A tree is sheared about its
 * anchor, its foot, so the foot never moves; a push toward the camera squashes it a little. That
 * asks nothing of the renderer but a sprite's transform. Only trees in view move, half of them a
 * frame and a quarter from far off, where low plants rest: their half pixel is not seen. In a calm, and for a player who asked for less motion, every tree stands as it was drawn.
 */
export class TreeSway {
  private readonly cells = new Map<number, Cell>();
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  /** seconds this has run */
  private t = 0;
  /** counts the frames: the cells take turns by it, as a chequerboard */
  private turn = 0;
  /** plants moved in the last frame, for tests and measurements */
  moved = 0;
  /** trees fading out or in, by sprite: every one of them is eased back to solid when no train is near */
  private readonly faded = new Set<Tree>();
  /** the trees `fadeAround` found near a train this frame, kept so a frame makes no new set (#559) */
  private readonly near = new Set<Tree>();

  /** Sprite `s`, already placed and scaled, is a `kind` of plant; one that does not sway is left. */
  add(s: Sprite, kind: string, faded: ((level: number) => Texture) | null = null, key = kind) {
    const sway = TREE_SWAY[kind];
    if (!sway) return;
    const [amp, hz] = sway,
      x = Math.round(s.x * 4),
      y = Math.round(s.y * 4),
      cell = cellOf(s.x, s.y);
    let plants = this.cells.get(cell);
    if (!plants) this.cells.set(cell, (plants = { tall: new Set(), low: new Set() }));
    const { height } = s;
    (height * amp < LOW_SWING ? plants.low : plants.tall).add({
      s,
      key,
      height,
      scaleY: s.scale.y,
      amp: amp * (0.85 + 0.3 * lot(x, y, 461)),
      om: 2 * Math.PI * hz * (0.88 + 0.24 * lot(x, y, 462)),
      ph: 6.2832 * lot(x, y, 463),
      gust: 0,
      since: Math.floor(lot(x, y, 464) * GUST_EVERY),
      faded,
      base: s.texture,
      k: 0,
      shown: 0,
    });
  }

  /** Move the trees in `view` (world px), seen at `zoom`, `dt` seconds on: 0 while the game is paused. */
  update(dt: number, wind: WindState, view: View, zoom = FAR_SWAY) {
    this.moved = 0;
    if (this.still) return;
    this.t += dt;
    this.turn++;
    const far = zoom < FAR_SWAY,
      turns = far ? 3 : 1;
    this.eachCell(view, (plants, x, y) => {
      // side by side they are never in the same turn
      if (((x + (far ? 2 * y : y) + this.turn) & turns) !== 0) return;
      this.sway(plants.tall, wind, view);
      if (!far) this.sway(plants.low, wind, view);
    });
  }
  private eachCell(view: View, visit: (plants: Cell, x: number, y: number) => void) {
    const x1 = Math.floor((view.x + view.w + MARGIN) / CELL),
      y1 = Math.floor((view.y + view.h + MARGIN * 2) / CELL);
    for (let y = Math.floor((view.y - MARGIN) / CELL); y <= y1; y++)
      for (let x = Math.floor((view.x - MARGIN) / CELL); x <= x1; x++) {
        const plants = this.cells.get(cellOf(x * CELL, y * CELL));
        if (plants) visit(plants, x, y);
      }
  }

  /** How many plants stand in `view` (world px), and one of them at random. */
  inView(view: View): { count: number; pick(): Shedding | null } {
    const found: Set<Tree>[] = [];
    let count = 0;
    for (let y = Math.floor(view.y / CELL); y <= Math.floor((view.y + view.h + MARGIN) / CELL); y++)
      for (let x = Math.floor(view.x / CELL); x <= Math.floor((view.x + view.w) / CELL); x++) {
        const plants = this.cells.get(cellOf(x * CELL, y * CELL));
        if (!plants) continue;
        found.push(plants.tall, plants.low);
        count += plants.tall.size + plants.low.size;
      }
    return {
      count,
      pick: () => {
        let k = Math.floor(Math.random() * count);
        for (const trees of found) {
          if (k >= trees.size) {
            k -= trees.size;
            continue;
          }
          for (const { s, key, height } of trees)
            if (k-- === 0)
              return s.destroyed || !s.visible ? null : { key, x: s.x, y: s.y, height };
        }
        return null;
      },
    };
  }

  /**
   * Trees within FADE_TILES of a train, and in front of it where they would hide it, ease to
   * FADE_ALPHA; the rest ease back to solid. `points` are the cars, in world px; `dt` is real seconds.
   */
  fadeAround(points: Iterable<{ x: number; y: number }>, dt: number) {
    const near = this.near,
      rx = FADE_TILES * 64,
      ry = FADE_TILES * 32;
    near.clear();
    for (const p of points)
      for (let cy = Math.floor((p.y - ry) / CELL); cy <= Math.floor((p.y + ry * 2) / CELL); cy++)
        for (let cx = Math.floor((p.x - rx) / CELL); cx <= Math.floor((p.x + rx) / CELL); cx++) {
          const plants = this.cells.get(cellOf(cx * CELL, cy * CELL));
          if (!plants) continue;
          for (const trees of [plants.tall, plants.low])
            for (const t of trees) {
              const s = t.s;
              if (s.destroyed || !s.visible) continue;
              // the tree stands before the train when its foot is lower on the screen
              const dx = (s.x - p.x) / rx,
                dy = (s.y - p.y) / ry;
              if (dy > -0.15 && dx * dx + dy * dy < 1) near.add(t);
            }
        }
    for (const t of near) this.faded.add(t);
    const k = Math.min(1, dt * FADE_RATE);
    for (const t of this.faded) {
      if (t.s.destroyed) {
        this.faded.delete(t);
        continue;
      }
      t.k += ((near.has(t) ? 1 : 0) - t.k) * k;
      if (t.k < 0.02) t.k = 0;
      const step = t.faded ? Math.round(t.k * (FADE_STEPS.length - 1)) : 0;
      if (step !== t.shown) {
        t.shown = step;
        undress(t.s, step !== 0);
        t.s.texture = step === 0 || !t.faded ? t.base : t.faded(FADE_STEPS[step]);
      }
      if (t.k === 0 && t.shown === 0) this.faded.delete(t);
    }
  }

  private sway(trees: Set<Tree>, wind: WindState, view: View) {
    const s = wind.strength,
      { dir } = wind,
      x0 = view.x - MARGIN,
      x1 = view.x + view.w + MARGIN,
      y0 = view.y,
      y1 = view.y + view.h + MARGIN * 2;
    for (const tree of trees) {
      const sprite = tree.s;
      if (sprite.destroyed) {
        trees.delete(tree);
        continue;
      }
      if (!sprite.visible) continue;
      const { x, y } = sprite;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      this.moved++;
      if (--tree.since < 0) {
        tree.since = GUST_EVERY - 1;
        tree.gust = gustAt(s, dir, x, y - tree.height * GUST_AT, this.t);
      }
      const lean = treeLean(tree, s, tree.gust, this.t);
      sprite.skew.x = -lean * dir.x;
      // a picture read texel by texel (`AtlasRegistry.sharpen`) would lose rows if it were squashed
      const exact = sprite.texture.source.scaleMode === 'nearest';
      sprite.scale.y = exact ? tree.scaleY : tree.scaleY * (1 - lean * dir.y);
    }
  }
}
