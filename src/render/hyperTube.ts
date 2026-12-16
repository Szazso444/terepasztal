import { Container, Sprite, Texture } from 'pixi.js';
import { depthKey, HALF_H, HALF_W } from '../engine/iso';

/*
 * The Hyperloop Tube: a glazed pipe on concrete saddles, standing over the ground. Each tile of the
 * line has two pictures in the objects layer: the far half (supports, far hoops, the dark inside)
 * under the cars and the near half (glass, hoops, rails) over them, so a pod runs inside the tube.
 * The near half fades out round the selected pod.
 */

/** Screen px of one tile of height, in the game's 2:1 projection. */
const UP = HALF_W * 1.2247;
/** The tube's radius, and the height of its axis over the ground, in tiles. */
export const TUBE_R = 0.2;
export const TUBE_AXIS = 0.36;
/** How far over the ground a pod in the tube is drawn, in world px. */
export const TUBE_FLOOR_PX = (TUBE_AXIS - TUBE_R * 0.55) * UP;
/** The cars' layers are 14 and 15 and a car stands up to half a tile from a tile's middle. */
const BACK_LAYER = -40,
  FRONT_LAYER = 70;
/** The near half shows from this angle to its opposite: the camera looks down from +x, +y. */
const SEEN = Math.atan2(0.8165, 1);
/** Within this many tiles of the selected pod the near half is gone; it is whole again by FADE_TO. */
export const OPEN_FROM = 1.6,
  FADE_TO = 2.6;

/** How much of the near half shows `d` tiles from the selected pod. */
export function nearAlpha(d: number) {
  return Math.min(1, Math.max(0, (d - OPEN_FROM) / (FADE_TO - OPEN_FROM)));
}

/** 1: the line runs along x on this tile; 0: along y. */
export type TubeDir = 0 | 1;
/** The direction of a tube tile from its track frame, undefined for every other frame. */
export function tubeDir(frame: string | null): TubeDir | undefined {
  const m = frame && /^track\/straight_hyperloop_(\d)/.exec(frame);
  return m ? ((Number(m[1]) % 2) as TubeDir) : undefined;
}

const W = 112,
  H = 80,
  OX = 56,
  OY = 54,
  SS = 3;

interface Art {
  back: Texture;
  front: Texture;
}

function drawTube(dir: TubeDir): Art | null {
  if (typeof document === 'undefined') return null;
  // along the line and across it (toward the camera), in world px per tile
  const a = dir ? { x: HALF_W, y: HALF_H } : { x: -HALF_W, y: HALF_H },
    cr = dir ? { x: -HALF_W, y: HALF_H } : { x: HALF_W, y: HALF_H };
  const at = (t: number, across: number, z: number) => ({
    x: OX + a.x * t + cr.x * across,
    y: OY + a.y * t + cr.y * across - z * UP,
  });
  const ring = (t: number, th: number, r = TUBE_R) =>
    at(t, r * Math.cos(th), TUBE_AXIS + r * Math.sin(th));
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = W * SS;
    cv.height = H * SS;
    const c = cv.getContext('2d')!;
    c.scale(SS, SS);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    return { cv, c };
  };
  const poly = (c: CanvasRenderingContext2D, pts: { x: number; y: number }[], fill: string) => {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  };
  const arc = (
    c: CanvasRenderingContext2D,
    t: number,
    from: number,
    to: number,
    colour: string,
    width: number,
    r = TUBE_R,
  ) => {
    c.beginPath();
    for (let k = 0; k <= 16; k++) {
      const p = ring(t, from + ((to - from) * k) / 16, r);
      if (k) c.lineTo(p.x, p.y);
      else c.moveTo(p.x, p.y);
    }
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.stroke();
  };
  const along = (
    c: CanvasRenderingContext2D,
    th: number,
    colour: string,
    width: number,
    r = TUBE_R,
  ) => {
    const p = ring(-0.5, th, r),
      q = ring(0.5, th, r);
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(q.x, q.y);
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.stroke();
  };
  const shell = (from: number, to: number) => {
    const pts = [];
    for (let k = 0; k <= 16; k++) pts.push(ring(-0.5, from + ((to - from) * k) / 16));
    for (let k = 16; k >= 0; k--) pts.push(ring(0.5, from + ((to - from) * k) / 16));
    return pts;
  };
  const far0 = SEEN + Math.PI / 2,
    far1 = SEEN + (Math.PI * 3) / 2,
    near0 = SEEN - Math.PI / 2,
    near1 = SEEN + Math.PI / 2;
  // one slim hoop midway between two flanges: the glass is most of the tube
  const HOOPS = [-0.5, 0.5];

  // ---- far half: the saddle, the inside, the far hoops
  const far = make();
  {
    const c = far.c;
    // the concrete saddle under the flange in the tile's middle
    const hw = 0.085,
      hd = 0.17,
      top = TUBE_AXIS - TUBE_R * 0.62;
    const lit = '#c2c0b8',
      shade = '#8e8c86',
      cap = '#d6d4cc';
    // the face toward the camera across the line, then the one along it
    const faceAcross = [at(-hw, hd, 0), at(hw, hd, 0), at(hw, hd, top), at(-hw, hd, top)],
      faceAlong = [at(hw, -hd, 0), at(hw, hd, 0), at(hw, hd, top), at(hw, -hd, top)];
    // light comes from the upper left: the face that looks left is lit
    poly(c, faceAcross, dir ? lit : shade);
    poly(c, faceAlong, dir ? shade : lit);
    poly(c, [at(-hw, -hd, top), at(hw, -hd, top), at(hw, hd, top), at(-hw, hd, top)], cap);
    // the dark inside of the pipe
    c.globalAlpha = 0.3;
    poly(c, shell(far0, far1), '#27405a');
    c.globalAlpha = 1;
    // the solid strip the pods run on, and the far rail
    along(c, -Math.PI / 2, '#9aa2aa', 3.2);
    along(c, -Math.PI / 2, '#c9cfd5', 1.4, TUBE_R * 0.94);
    along(c, Math.PI * 0.86, '#aeb7c0', 0.8);
    for (const t of HOOPS) arc(c, t, far0, far1, '#93a0ac', 0.9);
    arc(c, 0, far0, far1, '#8795a2', 1.7, TUBE_R * 1.04);
  }

  // ---- near half: glass, hoops, rails
  const near = make();
  {
    const c = near.c;
    c.globalAlpha = 0.3;
    poly(c, shell(near0, near1), '#c4e2f2');
    c.globalAlpha = 0.16;
    poly(c, shell(near0, near0 + 0.7), '#3d5d78');
    c.globalAlpha = 0.55;
    along(c, SEEN + 0.95, '#ffffff', 1.5);
    c.globalAlpha = 0.25;
    along(c, SEEN + 0.55, '#ffffff', 2.4);
    c.globalAlpha = 1;
    for (const th of [SEEN + 1.25, SEEN + 0.1, SEEN - 0.95]) {
      along(c, th, '#5f6d7a', 1.1);
      along(c, th, th > SEEN ? '#f3f6f8' : '#c3ccd4', 0.6);
    }
    const hoop = (t: number, width: number, r: number) => {
      arc(c, t, near0, near1, '#55626e', width + 0.9, r);
      arc(c, t, near0, SEEN - 0.2, '#b9c3cc', width, r);
      arc(c, t, SEEN - 0.2, near1, '#f4f7f9', width, r);
    };
    for (const t of HOOPS) hoop(t, 0.7, TUBE_R);
    hoop(0, 1.9, TUBE_R * 1.05);
  }
  return { back: Texture.from(far.cv), front: Texture.from(near.cv) };
}

interface Piece {
  back: Sprite;
  front: Sprite;
  x: number;
  y: number;
}

/** The tubes standing in `layer`, one piece per tile of the line. */
export class HyperTubes {
  private art: (Art | null | undefined)[] = [undefined, undefined];
  private pieces = new Map<number, Piece>();
  private opened: { x: number; y: number } | null = null;
  constructor(private readonly layer: Container) {}

  /** Stand a piece on tile `key` at tile (x, y), its foot at world px `p`; `dir` undefined: none. */
  set(key: number, x: number, y: number, p: { x: number; y: number }, dir: TubeDir | undefined) {
    this.remove(key);
    if (dir === undefined) return;
    const art = (this.art[dir] ??= drawTube(dir));
    if (!art) return;
    const sprite = (t: Texture, depth: number) => {
      const s = new Sprite({ texture: t, cullable: true });
      s.anchor.set(OX / W, OY / H);
      s.scale.set(1 / SS);
      s.position.set(p.x, p.y);
      s.zIndex = depthKey(x, y, depth);
      this.layer.addChild(s);
      return s;
    };
    const piece = {
      back: sprite(art.back, BACK_LAYER),
      front: sprite(art.front, FRONT_LAYER),
      x,
      y,
    };
    this.pieces.set(key, piece);
    this.fade(piece);
  }
  remove(key: number) {
    const p = this.pieces.get(key);
    if (!p) return;
    p.back.destroy();
    p.front.destroy();
    this.pieces.delete(key);
  }
  has(key: number) {
    return this.pieces.has(key);
  }
  /** Open the near half round tile point `at` (the selected pod), or close it again with null. */
  open(at: { x: number; y: number } | null) {
    if (!at && !this.opened) return;
    this.opened = at;
    for (const p of this.pieces.values()) this.fade(p);
  }
  private fade(p: Piece) {
    const o = this.opened;
    p.front.alpha = o ? nearAlpha(Math.hypot(p.x - o.x, p.y - o.y)) : 1;
  }
  setVisible(on: boolean) {
    for (const p of this.pieces.values()) p.back.renderable = p.front.renderable = on;
  }
}
