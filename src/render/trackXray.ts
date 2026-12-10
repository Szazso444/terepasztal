import { Graphics, RenderTexture, Sprite, type Container, type Renderer } from 'pixi.js';

/** How strongly the laid track shows through what stands in front of it. */
export const XRAY_ALPHA = 0.6;

/** The sprite's place and size in a root's own space so that it covers the screen exactly. */
export function screenFit(root: { x: number; y: number; scale: { x: number } }) {
  const s = 1 / (root.scale.x || 1);
  return { x: -root.x * s, y: -root.y * s, scale: s };
}

/**
 * The laid track seen through hills and trees while a track tool is in hand (the author,
 * 2026-12-08): the track layer is drawn once more, into a picture the size of the screen, and that
 * picture is laid glassy over everything that stands. Where the track is in plain view the copy
 * lies on its own picture and changes nothing; where a mountain or a tree covers it, it shows
 * through. The copy is the layer itself, so slopes, tints and what the chunk cull hides follow
 * with no bookkeeping. It costs one more pass over the track layer, and only while it is on.
 *
 * Trains and what was built are no glass (the author, 2026-12-09: the trains looked see-through):
 * the box of each such thing on the screen is cut out of the picture. In plain view the cut shows
 * nothing, the copy being the track itself; behind a train or a works the track stays hidden.
 */
export class TrackXray {
  readonly sprite = new Sprite();
  private picture: RenderTexture | null = null;
  /** the boxes cut out of the picture, in the screen's pixels */
  private readonly cut = new Graphics();

  /** `root` carries the camera; `source` is its track layer; `layer` is over all that stands. */
  constructor(
    private readonly root: Container,
    private readonly source: Container,
    layer: Container,
  ) {
    this.sprite.alpha = XRAY_ALPHA;
    this.sprite.visible = false;
    this.sprite.cullable = false;
    this.sprite.eventMode = 'none';
    this.cut.blendMode = 'erase';
    layer.addChildAt(this.sprite, 0);
  }

  /** Once a frame, after the camera is laid out; `solid` is what the track does not show through. */
  draw(renderer: Renderer, on: boolean, solid: Iterable<Container> = []) {
    this.sprite.visible = on;
    if (!on) {
      // the picture is as big as the screen: it is not kept while nothing shows it
      this.picture?.destroy(true);
      this.picture = null;
      return;
    }
    const { width, height } = renderer.screen;
    if (!this.picture || this.picture.width !== width || this.picture.height !== height) {
      this.picture?.destroy(true);
      this.picture = RenderTexture.create({ width, height, resolution: renderer.resolution });
      this.sprite.texture = this.picture;
    }
    renderer.render({
      container: this.source,
      target: this.picture,
      clear: true,
      transform: this.root.localTransform,
    });
    this.cut.clear();
    let cuts = 0;
    for (const s of solid) {
      if (!s.visible || !s.renderable || s.destroyed) continue;
      const b = s.getBounds();
      if (b.width <= 0 || b.maxX < 0 || b.maxY < 0 || b.minX > width || b.minY > height) continue;
      this.cut.rect(b.minX, b.minY, b.width, b.height);
      cuts++;
    }
    if (cuts) {
      this.cut.fill(0xffffff);
      renderer.render({ container: this.cut, target: this.picture, clear: false });
    }
    const fit = screenFit(this.root);
    this.sprite.position.set(fit.x, fit.y);
    this.sprite.scale.set(fit.scale);
  }
}
