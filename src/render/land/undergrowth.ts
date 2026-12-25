/**
 * Draws what under.ts says lies under a tree, a bush or a stone: the pools on the ground's layer, the
 * blades among what stands. Each goes wherever the picture it belongs to goes: it is hidden, moved and
 * dropped with it, so whoever draws that picture calls `add` once and has nothing to undo.
 */
import { Sprite, type Container } from 'pixi.js';
import type { AtlasRegistry } from '../../engine/atlas';
import type { Season } from '../../sim/weather';
import type { GameMap } from '../../world/tiles';
import { setOwnTint } from '../atmosphere';
import { underOf, type UnderPiece } from './under';

interface Rooted {
  of: Sprite;
  key: string;
  x: number;
  y: number;
  width: number;
  parts: { s: Sprite; piece: UnderPiece }[];
  /** what it was last placed for */
  at: { x: number; y: number };
  shown: boolean;
}

/** Frames in which every one has been looked at once. */
const ROUND = 16;

export class Undergrowth {
  private readonly list: Rooted[] = [];
  /** where in the list the next frame goes on */
  private next = 0;
  private season: Season = 'summer';

  constructor(
    private readonly atlas: AtlasRegistry,
    private readonly map: GameMap,
    private readonly ground: Container,
    private readonly objects: Container,
  ) {}

  get count() {
    let n = 0;
    for (const r of this.list) n += r.parts.length;
    return n;
  }

  /** Sprite `of`, picture `key`, is placed and scaled with its foot at map point (x, y). */
  add(of: Sprite, key: string, x: number, y: number) {
    if (!this.atlas.has('land_under/pool_0')) return;
    const width = Math.abs(of.scale.x) * of.texture.orig.width,
      r: Rooted = { of, key, x, y, width, parts: [], at: { x: NaN, y: NaN }, shown: true };
    this.make(r);
    if (r.parts.length) this.list.push(r);
  }

  private make(r: Rooted) {
    for (const { s } of r.parts) s.destroy();
    r.at.x = NaN;
    r.parts = underOf(this.map, this.season, r.key, r.x, r.y, r.width).map((piece) => {
      const f = this.atlas.get(piece.key),
        s = new Sprite({ texture: f.texture, cullable: true });
      s.eventMode = 'none';
      s.anchor.set(f.anchorX, f.anchorY);
      s.scale.set(piece.sx, piece.sy);
      s.alpha = piece.alpha;
      (piece.flat ? this.ground : this.objects).addChild(s);
      setOwnTint(s, piece.tint);
      return { s, piece };
    });
    // hidden again at once if what it belongs to is
    r.shown = true;
    this.follow(r);
  }
  private follow(r: Rooted) {
    const { of } = r,
      shown = of.visible && of.renderable && of.parent === this.objects;
    if (of.x !== r.at.x || of.y !== r.at.y) {
      r.at.x = of.x;
      r.at.y = of.y;
      for (const { s, piece } of r.parts) {
        s.position.set(Math.round(of.x + piece.dx), Math.round(of.y + piece.dy));
        if (!piece.flat) s.zIndex = of.zIndex + 0.3;
      }
    }
    if (shown === r.shown) return;
    r.shown = shown;
    for (const { s } of r.parts) s.visible = shown;
  }

  /**
   * Once a frame: a part of the list in turn, all of it in `ROUND` frames. A tree seldom goes, and a
   * quarter of a second more of its shade is not seen; thousands of them asked every frame were.
   */
  update() {
    const { list } = this;
    for (let n = Math.ceil(list.length / ROUND); n > 0 && list.length; n--) {
      if (this.next >= list.length) this.next = 0;
      const r = list[this.next];
      if (r.of.destroyed) {
        for (const { s } of r.parts) s.destroy();
        list[this.next] = list[list.length - 1];
        list.pop();
      } else {
        this.follow(r);
        this.next++;
      }
    }
  }

  setSeason(season: Season) {
    if (season === this.season) return;
    this.season = season;
    for (const r of this.list) if (!r.of.destroyed) this.make(r);
  }
}
