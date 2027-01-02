import { describe, expect, it } from 'vitest';
import { Container, Matrix, Rectangle, Sprite, Texture, TextureSource } from 'pixi.js';
import type { FrameInfo } from '../engine/atlas';
import { depthKey, HALF_W } from '../engine/iso';
import { AtmosphereTint, setOwnTint } from './atmosphere';
import { ChunkCull } from './chunkCull';
import { bodyStrips, depthOn, shareOfStrip, Slices, stripsOf } from './slices';
import { lineDepth } from './lineDepth';
import { SwingSprite } from './swingSprite';

const foot = (x: number, y: number, w: number, h: number) => ({
  x0: x,
  y0: y,
  x1: x + w,
  y1: y + h,
});
/** A picture `w` x `h` world px, in twice as many texels each way. */
const picture = (w: number, h = 80) =>
  new Texture({
    source: new TextureSource({ width: 1024, height: 1024 }),
    frame: new Rectangle(40, 60, w * 2, h * 2),
    orig: new Rectangle(0, 0, w, h),
  });

const GROUND = { stands: () => false, fenced: () => false },
  BEAM = { stands: () => true, fenced: () => false };

/** A building's picture on `w` x `h` tiles with its front tile at (fx, fy), anchored at its middle. */
function building(fx: number, fy: number, w: number, h: number, wide: number) {
  const layer = new Container(),
    s = new Sprite(picture(wide)),
    f = foot(fx - w + 1, fy - h + 1, w, h);
  layer.addChild(s);
  s.anchor.set(0.5, 0.8);
  // the middle of the footprint
  const cx = fx - (w - 1) / 2,
    cy = fy - (h - 1) / 2;
  s.position.set((cx - cy) * HALF_W, (cx + cy) * 16);
  s.zIndex = depthKey(fx, fy, 20);
  const slices = new Slices(layer);
  slices.set(s, f);
  slices.follow();
  return { layer, s, slices, f };
}

describe('the strips a wide building is drawn in', () => {
  it('cover the whole width once, from the left to the right', () => {
    for (const [w, h] of [
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 2],
      [2, 3],
      [4, 2],
    ]) {
      const strips = stripsOf(foot(5, 9, w, h));
      expect(strips).toHaveLength(w + h - 1);
      expect(strips[0].from).toBe(-Infinity);
      expect(strips[strips.length - 1].to).toBe(Infinity);
      for (let i = 1; i < strips.length; i++) expect(strips[i].from).toBe(strips[i - 1].to);
    }
  });

  it('sort each part with the tile of the front sides it stands on', () => {
    const f = foot(5, 9, 3, 2);
    for (const strip of stripsOf(f)) {
      // a point under the strip's middle, on the side that faces the camera
      const corner = (f.x1 - f.y1) * HALF_W,
        from = Math.max(strip.from, -3 * HALF_W),
        to = Math.min(strip.to, 2 * HALF_W),
        right = (from + to) / 2 / HALF_W;
      const x = right < 0 ? f.x1 + right : f.x1,
        y = right > 0 ? f.y1 - right : f.y1,
        tile = depthKey(Math.ceil(x) - 1, Math.ceil(y) - 1, 20),
        front = depthKey(f.x1 - 1, f.y1 - 1, 20);
      expect(front - strip.under, `${strip.from}..${strip.to} at ${corner}`).toBe(tile);
    }
  });

  it('show the picture whole: their shares meet and add up to all of it', () => {
    const strips = stripsOf(foot(0, 0, 3, 2)),
      shares = strips.map((s) => shareOfStrip(s, -110, 190)).filter((s) => s !== null);
    expect(shares[0][0]).toBe(0);
    expect(shares[shares.length - 1][1]).toBe(1);
    for (let i = 1; i < shares.length; i++) expect(shares[i][0]).toBeCloseTo(shares[i - 1][1]);
  });
});

describe('a picture drawn in strips', () => {
  it('stands where it stood: every strip shows its own part of it in place', () => {
    const { s, slices } = building(12, 7, 3, 2, 190),
      parts = slices.of(s),
      whole = s.getBounds();
    expect(parts.length).toBeGreaterThan(1);
    expect(Math.min(...parts.map((p) => p.getBounds().minX))).toBeCloseTo(whole.minX);
    expect(Math.max(...parts.map((p) => p.getBounds().maxX))).toBeCloseTo(whole.maxX);
    for (const p of parts) {
      const b = p.getBounds(),
        share = (b.minX - whole.minX) / (whole.maxX - whole.minX);
      expect(b.minY).toBeCloseTo(whole.minY);
      expect(b.maxY).toBeCloseTo(whole.maxY);
      expect(p.texture.source).toBe(s.texture.source);
      expect((p.texture.frame.x - s.texture.frame.x) / s.texture.frame.width).toBeCloseTo(share);
    }
    expect(s.culled).toBe(true);
  });

  it('follows its owner: place, colour, light and picture', () => {
    const { s, slices } = building(12, 7, 2, 2, 120);
    s.tint = 0x8899aa;
    s.alpha = 0.5;
    s.position.y -= 9;
    s.zIndex += 0.3;
    slices.follow();
    for (const p of slices.of(s)) {
      expect([p.tint, p.alpha, p.position.y]).toEqual([0x8899aa, 0.5, s.position.y]);
      expect((((p.zIndex - s.zIndex) % 100) + 100) % 100).toBeCloseTo(0);
    }
    s.texture = picture(100, 60);
    slices.follow();
    for (const p of slices.of(s)) expect(p.texture.source).toBe(s.texture.source);
    s.visible = false;
    slices.follow();
    expect(slices.of(s).some((p) => p.visible)).toBe(false);
  });

  it('is whole again on one tile, and gone with its owner', () => {
    const { layer, s, slices } = building(12, 7, 2, 2, 120);
    slices.set(s, foot(12, 7, 1, 1));
    expect(s.culled).toBe(false);
    expect(layer.children).toEqual([s]);
    slices.set(s, foot(11, 6, 2, 2));
    slices.follow();
    expect(layer.children.length).toBeGreaterThan(1);
    s.destroy();
    slices.follow();
    expect(layer.children).toHaveLength(0);
  });
});

describe('the colour of a picture drawn in strips', () => {
  it('is that of the hour and its own, in view and out of it, though the picture itself is culled', () => {
    const layer = new Container(),
      atmosphere = new AtmosphereTint(layer),
      cull = new ChunkCull(layer),
      slices = new Slices(layer);
    atmosphere.follow(cull);
    atmosphere.apply(0xffffff);
    const plain = layer.addChild(new Sprite({ texture: picture(190), cullable: true })),
      owner = layer.addChild(new Sprite({ texture: picture(190), cullable: true }));
    slices.set(owner, foot(0, 0, 3, 1));
    const frame = () => {
      slices.follow();
      cull.update(800, 600, new Matrix());
    };
    const colours = () => new Set(slices.of(owner).map((p) => p.tint));
    frame();
    for (const hour of [0x5c6bad, 0x20304f, 0xffffff]) {
      atmosphere.apply(hour);
      frame();
      expect(plain.tint).toBe(hour);
      expect(colours()).toEqual(new Set([hour]));
    }
    atmosphere.apply(0x5c6bad);
    setOwnTint(owner, 0xff0000);
    frame();
    expect(colours()).toEqual(new Set([0x5c0000]));
    // whole again it goes on with the rest
    slices.drop(owner);
    frame();
    expect(owner.culled).toBe(false);
    atmosphere.apply(0xffffff);
    expect(owner.tint).toBe(0xff0000);
  });
});
describe('a picture that is given back', () => {
  // what is still drawn from a source that is gone stops the whole frame
  const lost = (layer: Container) =>
    layer.children.filter((c) => !(c as Sprite).texture.source.style).length;

  it('leaves no strip of itself behind when its building goes', () => {
    const { layer, s } = building(9, 9, 2, 2, 120),
      { texture } = s;
    expect(layer.children.length).toBeGreaterThan(1);
    s.destroy();
    texture.destroy(true);
    expect(layer.children).toHaveLength(0);
  });

  it('gives its strips the next picture before the old one goes', () => {
    const { layer, s, slices } = building(9, 9, 2, 2, 120),
      old = s.texture;
    s.texture = picture(100);
    slices.redraw(s);
    old.destroy(true);
    expect(slices.of(s).length).toBeGreaterThan(1);
    expect(lost(layer)).toBe(0);
  });
});

describe('the strips a vehicle is drawn in', () => {
  const HEADINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2],
    LENGTHS = [0.6, 1.6, 2.4, 3.93];
  /** The ground a strip stands on: tiles along the line. */
  const cars = function* () {
    for (const angle of HEADINGS)
      for (const L of LENGTHS)
        for (let k = 0; k < 10; k++) {
          const along = Math.abs(Math.cos(angle)) > 0.5,
            x = along ? 20 + k / 10 : 20,
            y = along ? 20 : 20 + k / 10,
            own = depthKey(x, y, 15);
          for (const guideway of [false, true]) {
            const strips = bodyStrips(x, y, angle, L, own, guideway ? BEAM : GROUND) ?? [
              { from: -Infinity, to: Infinity, under: 0, along: 0, half: L / 2 },
            ];
            yield { x, y, along, angle, L, own, guideway, strips };
          }
        }
  };

  it('cover the body once, each no longer than a tile', () => {
    for (const { strips, L } of cars()) {
      expect(strips[0].from).toBe(-Infinity);
      expect(strips[strips.length - 1].to).toBe(Infinity);
      for (let i = 1; i < strips.length; i++) expect(strips[i].from).toBeCloseTo(strips[i - 1].to);
      expect(strips.reduce((n, s) => n + s.half * 2, 0)).toBeCloseTo(L);
      for (const s of strips) expect(s.half * 2).toBeLessThanOrEqual(1);
    }
  });

  /**
   * The strip pictures of the buildings along the line, as the tiles (across, along) they stand on:
   * a building's part over a tile is as wide as the tile, one tile either way across the screen.
   */
  it('lie over every building behind the line and under every one before it', () => {
    for (const { x, y, along, own, strips, guideway } of cars())
      for (const s of strips) {
        const z = own - s.under,
          mid = s.from === -Infinity || s.to === Infinity ? null : (s.from + s.to) / 2;
        if (mid === null) continue;
        // where this strip is on the screen, from the middle of tile (20, 20)
        const sx = (x - y) * HALF_W + mid;
        for (let q = 16; q <= 26; q++) {
          for (const side of [-1, 1]) {
            const tx = along ? q : 20 + side,
              ty = along ? 20 + side : q;
            if (Math.abs((tx - ty) * HALF_W - sx) >= HALF_W) continue;
            const building = depthKey(tx, ty, 20);
            if (side < 0) expect(z, `${guideway} ${tx},${ty}`).toBeGreaterThan(building);
            else expect(z, `${guideway} ${tx},${ty}`).toBeLessThan(building);
          }
        }
      }
  });

  it('lie over the guideway they ride and under the one before it', () => {
    for (const { x, y, own, strips, guideway, angle } of cars()) {
      if (!guideway) continue;
      for (const s of strips) {
        const z = own - s.under;
        for (let d = s.along - s.half + 0.01; d < s.along + s.half; d += 0.05) {
          const px = Math.round(x + d * Math.cos(angle)),
            py = Math.round(y + d * Math.sin(angle));
          expect(z).toBeGreaterThan(lineDepth(px, py) + 1);
          // and under all that stands before the line: a tree there is at 10 or more
          expect(z).toBeLessThan(depthKey(px + 1, py + 1, 0));
        }
      }
    }
  });

  it('give what stands on the roof the depth of the part it stands on', () => {
    const own = depthKey(20, 20, 15),
      strips = bodyStrips(20, 20, 0, 3.93, own, GROUND)!;
    for (const s of strips) expect(depthOn(strips, own, s.along, 0)).toBeCloseTo(own - s.under);
    // over two parts, the nearer one's
    const [a, b] = strips;
    expect(depthOn(strips, own, (a.along + b.along) / 2, 0.1)).toBe(
      Math.max(own - a.under, own - b.under),
    );
    expect(depthOn(null, own, 1, 0.1)).toBe(own);
  });

  it('show a rendered picture in place, mirrored or not, and nothing twice', () => {
    for (const flip of [false, true]) {
      const layer = new Container(),
        slices = new Slices(layer),
        s = layer.addChild(new SwingSprite()),
        own = depthKey(20, 20, 15);
      s.show(
        { texture: picture(140, 70), w: 140, h: 70, anchorX: 0.4, anchorY: 0.7 } as FrameInfo,
        flip,
      );
      s.position.set(9, 640);
      s.zIndex = own;
      s.tint = 0x778899;
      const strips = bodyStrips(20, 20, 0, 3.93, own, GROUND);
      slices.carry(s, 9, strips);
      slices.follow();
      const parts = slices.of(s) as SwingSprite[],
        whole = s.getBounds();
      expect(parts).toHaveLength(strips!.length);
      let x = whole.minX,
        u = flip ? 1 : 0;
      parts.forEach((p, i) => {
        const b = p.getBounds(),
          uv = p.geometry.uvs;
        expect(b.minX).toBeCloseTo(x);
        expect(uv[0]).toBeCloseTo(u);
        expect([b.minY, b.maxY]).toEqual([whole.minY, whole.maxY]);
        expect(p.zIndex).toBeCloseTo(own - strips![i].under);
        expect(p.tint).toBe(0x778899);
        x = b.maxX;
        u = uv[2];
      });
      expect(x).toBeCloseTo(whole.maxX);
      expect(u).toBeCloseTo(flip ? 0 : 1);
      slices.carry(s, 9, null);
      expect(layer.children).toEqual([s]);
      expect(s.culled).toBe(false);
    }
  });
});
