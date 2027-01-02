import { Container, Sprite, Texture } from 'pixi.js';
import { setOwnTint } from './atmosphere';
import { beamEnd, beamInWater, beamSnow } from '../art/trackIllustrated';

type Overlay = NonNullable<ReturnType<typeof beamSnow>>;
const textures = new Map<string, { texture: Texture; anchor: Overlay['anchor'] } | null>();
/** The picture `key`, made once by `make`; null where there is nothing to draw. */
function picture(key: string, make: () => Overlay | null) {
  let made = textures.get(key);
  if (made !== undefined) return made;
  const art = typeof document === 'undefined' ? null : make();
  made = art && {
    texture: Texture.from({
      resource: art.canvas,
      resolution: art.resolution,
      autoGenerateMipmaps: true,
    }),
    anchor: art.anchor,
  };
  textures.set(key, made);
  return made;
}

/** The colour snow takes where the concrete under it takes `tint`: half as much of it. */
export const snowTint = (tint: number) => ((tint >> 1) & 0x7f7f7f) + 0x7f7f7f;

interface Tile {
  frame: string;
  depth: number;
  tint: number;
  /** the beam in the water, then its ends */
  ends: Container[];
  snow: Container | null;
  /** puts a picture in its place, and gives what is shown for it */
  seat: (s: Sprite) => Container;
}

/**
 * What lies over the guideway's own pictures while it runs on the ground: the face where it stops,
 * towards the camera, its posts where they stand in water, and the snow along its kerbs. In `layer`, where the guideway
 * stands, over the piece of its tile. A raised guideway has both in its own pictures (`raisedBeam.ts`).
 */
export class GuidewayExtras {
  private readonly tiles = new Map<number, Tile>();
  private snow = 0;
  constructor(private readonly layer: Container) {}

  /**
   * Dress tile `i`, whose track shows `frame` at `depth`: with an end for each axis of `ends` (1: x,
   * 0: y), `wet` where it stands in water, each picture put in its place by `seat`.
   */
  set(
    i: number,
    frame: string,
    ends: readonly (0 | 1)[],
    wet: boolean,
    depth: number,
    tint: number,
    seat: (s: Sprite) => Container,
  ) {
    this.remove(i);
    const tile: Tile = { frame, depth, tint, ends: [], snow: null, seat };
    if (wet) {
      const s = this.sprite(tile, `wet ${frame}`, 0.1, () => beamInWater(frame));
      if (s) tile.ends.push(s);
    }
    for (const dir of ends) {
      const s = this.sprite(tile, `end${dir}${wet}`, 0.2, () => beamEnd(dir, wet));
      if (s) tile.ends.push(s);
    }
    this.tiles.set(i, tile);
    this.whiten(tile);
  }
  private sprite(tile: Tile, label: string, over: number, make: () => Overlay | null) {
    const art = picture(label === 'snow' ? tile.frame : label, make);
    if (!art) return null;
    const s = new Sprite({ texture: art.texture, cullable: true });
    s.anchor.copyFrom(art.anchor);
    const shown = tile.seat(s);
    shown.zIndex = tile.depth + over;
    this.layer.addChild(shown);
    // under the colour of the hour where the layer has one (atmosphere.ts), as the guideway is
    setOwnTint(shown, label === 'snow' ? snowTint(tile.tint) : tile.tint);
    return shown;
  }
  private whiten(tile: Tile) {
    if (this.snow > 0) tile.snow ??= this.sprite(tile, 'snow', 0.3, () => beamSnow(tile.frame));
    if (!tile.snow) return;
    tile.snow.alpha = this.snow;
    tile.snow.visible = this.snow > 0;
  }
  remove(i: number) {
    const tile = this.tiles.get(i);
    if (!tile) return;
    for (const s of [...tile.ends, tile.snow]) s?.destroy();
    this.tiles.delete(i);
  }
  /** How much snow lies, 0 to 1. */
  setSnow(snow: number) {
    if (snow === this.snow) return;
    this.snow = snow;
    for (const tile of this.tiles.values()) this.whiten(tile);
  }
  /** The colour of the guideway's concrete on each tile, as the night has it. */
  tint(of: (i: number) => number) {
    for (const [i, tile] of this.tiles) {
      tile.tint = of(i);
      for (const s of tile.ends) setOwnTint(s, tile.tint);
      if (tile.snow) setOwnTint(tile.snow, snowTint(tile.tint));
    }
  }
}
