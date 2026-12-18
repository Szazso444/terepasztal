import { Container, Graphics } from 'pixi.js';

/** An outlined, filled polygon for `DirMarks`, in world pixels. */
export interface MarkPolygon {
  pts: { x: number; y: number }[];
  color: number;
  /** how much of the fill shows; 0.95 when left out */
  alpha?: number;
}

/**
 * Arrows and other flat marks drawn over the world for the build tools (the way a signal governs,
 * the open ends of a piece), above the ghosts. `set` replaces what is drawn; an empty list clears.
 */
export class DirMarks {
  private readonly g = new Graphics();
  private shown = false;

  constructor(private readonly parent: Container) {
    this.g.visible = false;
    parent.addChild(this.g);
  }

  set(polys: readonly MarkPolygon[]) {
    if (!polys.length) {
      if (this.shown) {
        this.g.clear();
        this.g.visible = false;
        this.shown = false;
      }
      return;
    }
    this.g.clear();
    // the ghosts are added as they are needed: the marks go back on top of them
    this.parent.addChild(this.g);
    for (const p of polys) {
      this.g.poly(p.pts.flatMap((q) => [q.x, q.y]));
      this.g.fill({ color: p.color, alpha: p.alpha ?? 0.95 });
      this.g.poly(p.pts.flatMap((q) => [q.x, q.y]));
      this.g.stroke({ width: 1.5, color: 0x14110c, alpha: 0.9 });
    }
    this.g.visible = true;
    this.shown = true;
  }
}
