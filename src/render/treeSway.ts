import type { Sprite, Texture } from 'pixi.js';
import type { WindState } from '../sim/wind';
import type { Shedding } from './leafFall';
import { TREE_SWAY, gustAt, lot, treeLean } from './lifeMotion';

/** Trees are kept in cells of this many world px, so a frame looks only at those in view. */
const CELL = 256;
/** The cells a train's reach is looked up in, much finer: a reach is some 170 by 50 world px. */
const FADE_CELL = 64;
/** How far above a car's place on screen a tree's foot may be, as a share of the reach, and still
 * stand before it. */
const BEHIND = 0.15;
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
  /** the fine cell it is filed in (`reach`) */
  fine: number;
}
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

const cellOf = (x: number, y: number, size = CELL) =>
  (Math.floor(y / size) + 0x8000) * 0x10000 + Math.floor(x / size) + 0x8000;

/**
 * Trees lean and sway in the game's own wind (#515), more in a gust. A tree is sheared about its
 * anchor, its foot, so the foot never moves; a push toward the camera squashes it a little. That
 * asks nothing of the renderer but a sprite's transform. Only trees in view move, half of them a
 * frame; in a calm, and for a player who asked for less motion, every tree stands as it was drawn.
 */
export class TreeSway {
  private readonly cells = new Map<number, Set<Tree>>();
  /** the same trees by the finer cells a train's reach is looked up in */
  private readonly reach = new Map<number, Set<Tree>>();
  private readonly bySprite = new WeakMap<Sprite, Tree>();
  private readonly still =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  /** seconds this has run */
  private t = 0;
  /** which half of the cells moves this frame, as a chequerboard */
  private even = false;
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
    let trees = this.cells.get(cell);
    if (!trees) this.cells.set(cell, (trees = new Set()));
    const tree: Tree = {
      s,
      key,
      height: s.height,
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
      fine: cellOf(s.x, s.y, FADE_CELL),
    };
    trees.add(tree);
    this.bySprite.set(s, tree);
    this.file(tree);
  }

  /** Sprite `s` was put somewhere else: whoever moves a plant after adding it says so here. */
  moved(s: Sprite) {
    const tree = this.bySprite.get(s);
    if (!tree) return;
    const fine = cellOf(s.x, s.y, FADE_CELL);
    if (fine === tree.fine) return;
    this.reach.get(tree.fine)?.delete(tree);
    tree.fine = fine;
    this.file(tree);
  }

  /** Files a tree in its fine cell. The destroyed ones there go: a rebuilt tile's trees take the
   * places of the old, which no frame may ever look at. */
  private file(tree: Tree) {
    const beside = this.reach.get(tree.fine);
    if (!beside) {
      this.reach.set(tree.fine, new Set([tree]));
      return;
    }
    for (const other of beside) if (other.s.destroyed) beside.delete(other);
    beside.add(tree);
  }

  /** Move the trees in `view` (world px) `dt` seconds on: 0 while the game is paused. */
  update(dt: number, wind: WindState, view: View) {
    if (this.still) return;
    this.t += dt;
    this.even = !this.even;
    const x0 = Math.floor((view.x - MARGIN) / CELL),
      x1 = Math.floor((view.x + view.w + MARGIN) / CELL),
      y0 = Math.floor((view.y - MARGIN) / CELL),
      y1 = Math.floor((view.y + view.h + MARGIN * 2) / CELL);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if ((((x + y) & 1) === 0) !== this.even) continue;
        const trees = this.cells.get(cellOf(x * CELL, y * CELL));
        if (trees) this.sway(trees, wind);
      }
  }

  /** How many plants stand in `view` (world px), and one of them at random. */
  inView(view: View): { count: number; pick(): Shedding | null } {
    const found: Set<Tree>[] = [];
    let count = 0;
    for (let y = Math.floor(view.y / CELL); y <= Math.floor((view.y + view.h + MARGIN) / CELL); y++)
      for (let x = Math.floor(view.x / CELL); x <= Math.floor((view.x + view.w) / CELL); x++) {
        const trees = this.cells.get(cellOf(x * CELL, y * CELL));
        if (!trees?.size) continue;
        found.push(trees);
        count += trees.size;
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
      for (
        let cy = Math.floor((p.y - ry * BEHIND - 1) / FADE_CELL);
        cy <= Math.floor((p.y + ry + 1) / FADE_CELL);
        cy++
      )
        for (
          let cx = Math.floor((p.x - rx) / FADE_CELL);
          cx <= Math.floor((p.x + rx) / FADE_CELL);
          cx++
        ) {
          const trees = this.reach.get(cellOf(cx * FADE_CELL, cy * FADE_CELL, FADE_CELL));
          if (!trees) continue;
          for (const t of trees) {
            const s = t.s;
            if (s.destroyed) {
              trees.delete(t);
              continue;
            }
            if (!s.visible) continue;
            // the tree stands before the train when its foot is lower on the screen
            const dx = (s.x - p.x) / rx,
              dy = (s.y - p.y) / ry;
            if (dy > -BEHIND && dx * dx + dy * dy < 1) near.add(t);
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
        t.s.texture = step === 0 || !t.faded ? t.base : t.faded(FADE_STEPS[step]);
      }
      if (t.k === 0 && t.shown === 0) this.faded.delete(t);
    }
  }

  private sway(trees: Set<Tree>, wind: WindState) {
    const s = wind.strength,
      { dir } = wind;
    for (const tree of trees) {
      const sprite = tree.s;
      if (sprite.destroyed) {
        trees.delete(tree);
        this.reach.get(tree.fine)?.delete(tree);
        continue;
      }
      if (!sprite.visible) continue;
      if (--tree.since < 0) {
        tree.since = GUST_EVERY - 1;
        tree.gust = gustAt(s, dir, sprite.x, sprite.y - tree.height * GUST_AT, this.t);
      }
      const lean = treeLean(tree, s, tree.gust, this.t);
      sprite.skew.x = -lean * dir.x;
      sprite.scale.y = tree.scaleY * (1 - lean * dir.y);
    }
  }
}
