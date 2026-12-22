import { mapWorldBounds, tileToWorld, worldToTile } from './iso';

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const;

/** How far past the playable diamond the camera's centre may stand, in tiles. */
export const CAMERA_MARGIN_TILES = 3;

/**
 * The nearest point to (x, y) whose tile lies within the `w` x `h` map plus `margin` tiles on every
 * side: the playable world is a diamond in world pixels, and the camera's centre never leaves it,
 * so the view always overlaps the map and the black corners of the bounding rectangle stay out of
 * its middle. A point that is not a number becomes the map's centre.
 */
export function clampToWorld(
  x: number,
  y: number,
  w: number,
  h: number,
  margin = CAMERA_MARGIN_TILES,
): { x: number; y: number } {
  if (w <= 0 || h <= 0) return { x, y };
  if (!Number.isFinite(x) || !Number.isFinite(y)) return tileToWorld((w - 1) / 2, (h - 1) / 2);
  const t = worldToTile(x, y);
  const tx = Math.max(-margin, Math.min(w - 1 + margin, t.x));
  const ty = Math.max(-margin, Math.min(h - 1 + margin, t.y));
  return tx === t.x && ty === t.y ? { x, y } : tileToWorld(tx, ty);
}

/** About how much closer each far step is than the next one out: as far apart as the field's own. */
const FAR_RATIO = 1.36;
/** The whole land is never shown closer than this, so the far steps always lead further out. */
export const FAR_MAX = 0.34;
/** Nor further than this: beyond it the markers would cover the land. */
export const FAR_MIN = 0.1;
/**
 * Screen the panels take from the whole-land view, in pixels, and how far it may slide under them.
 * The wider ones stand at the right, so the land's middle lies `left` of the screen's.
 */
const FAR_INSET = { x: 380, y: 130, left: 120 };
const FAR_SLACK = { x: 260, y: 90 };
/** How fast the view closes in on its zoom, a second: a wheel step, and a flight over the map. */
const WHEEL_PACE = 13;
const FLIGHT_PACE = 6.5;

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * RTS camera: centre point in world pixels plus a discrete zoom. Past the widest field zoom it goes
 * on out, at the same angle, in `farSteps` more steps until the land known so far fits the screen
 * (`farLevel`); `farness` says how far out it is, for what fades in and out on the way.
 */
export class Camera {
  x = 0;
  y = 0;
  /** Animated zoom (closes in on the step value). */
  zoom = 1;
  viewW = 1280;
  viewH = 720;
  /** Steps past the widest field zoom; 0 in the field. */
  farLevel = 0;
  private step = 2;
  private bounds: Box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  /** The land the whole view shows, in world pixels; the map until `setLand` says otherwise. */
  private land: Box = this.bounds;
  private mapW = 0;
  private mapH = 0;
  /**
   * The world point the zoom moves about and where it stands from the middle of the screen. A
   * flight (`home`) brings it to the middle as it goes; a wheel step leaves it under the pointer.
   */
  private hold: { x: number; y: number; ox: number; oy: number; home: boolean } | null = null;

  setMapSize(w: number, h: number) {
    this.bounds = mapWorldBounds(w, h);
    this.land = this.bounds;
    this.mapW = w;
    this.mapH = h;
  }
  /** The tile rectangle the farthest view fits: every chunk seen so far. */
  setLand(r: { x: number; y: number; w: number; h: number }) {
    const b = mapWorldBounds(r.w, r.h);
    const o = tileToWorld(r.x, r.y);
    this.land = {
      minX: b.minX + o.x,
      maxX: b.maxX + o.x,
      minY: b.minY + o.y,
      maxY: b.maxY + o.y,
    };
  }
  /** The step of `ZOOM_STEPS` the field is seen at. Setting it comes back from the far view. */
  get zoomIndex() {
    return this.step;
  }
  set zoomIndex(i: number) {
    this.step = i;
    this.farLevel = 0;
    this.hold = null;
  }
  /** The zoom of the farthest step: the known land fits the screen between the panels. */
  get farZoom() {
    const { land } = this;
    const fit = Math.min(
      Math.max(200, this.viewW - FAR_INSET.x) / Math.max(1, land.maxX - land.minX),
      Math.max(200, this.viewH - FAR_INSET.y) / Math.max(1, land.maxY - land.minY),
    );
    return Math.max(FAR_MIN, Math.min(FAR_MAX, fit));
  }
  /** Steps from the widest field zoom out to the whole land: more the more land there is. */
  get farSteps() {
    return Math.max(2, Math.round(Math.log(ZOOM_STEPS[0] / this.farZoom) / Math.log(FAR_RATIO)));
  }
  get targetZoom() {
    if (!this.farLevel) return ZOOM_STEPS[this.step];
    const out = Math.min(1, this.farLevel / this.farSteps);
    return ZOOM_STEPS[0] * (this.farZoom / ZOOM_STEPS[0]) ** out;
  }
  /** 0 at the widest field zoom and closer, 1 where the whole land shows; even in zoom steps. */
  get farness() {
    const span = Math.log(ZOOM_STEPS[0] / this.farZoom);
    return Math.max(0, Math.min(1, Math.log(ZOOM_STEPS[0] / this.zoom) / span));
  }
  /** `steps` in or out about a screen point (the middle without one), on into the far view. */
  zoomBy(steps: number, anchorX?: number, anchorY?: number): boolean {
    const at = this.step - this.farLevel;
    const to = Math.max(-this.farSteps, Math.min(ZOOM_STEPS.length - 1, at + steps));
    if (to === at) return false;
    this.step = Math.max(0, to);
    this.farLevel = Math.max(0, -to);
    if (anchorX !== undefined) {
      const p = this.screenToWorld(anchorX, anchorY!);
      const ox = anchorX - this.viewW / 2;
      this.hold = { x: p.x, y: p.y, ox, oy: anchorY! - this.viewH / 2, home: false };
    } else this.hold = null;
    return true;
  }
  /** Glide until (wx, wy) is in the middle, at a step of the field or at a far level. */
  flyTo(wx: number, wy: number, to: { step: number } | { far: number }) {
    if ('step' in to) {
      this.step = to.step;
      this.farLevel = 0;
    } else {
      this.step = 0;
      this.farLevel = to.far;
    }
    const p = this.worldToScreen(wx, wy);
    this.hold = { x: wx, y: wy, ox: p.x - this.viewW / 2, oy: p.y - this.viewH / 2, home: true };
  }
  /** Glide out until the whole land shows, in the middle of what the panels leave free. */
  flyOut() {
    const { minX, maxX, minY, maxY } = this.land;
    const x = (minX + maxX) / 2 + this.shift / this.farZoom;
    this.flyTo(x, (minY + maxY) / 2, { far: this.farSteps });
  }
  /** `FAR_INSET.left`, less where the screen has no room for it. */
  private get shift() {
    return Math.min(FAR_INSET.left, this.viewW * 0.08);
  }
  /** Where the view will stand: the end of a flight under way, else where it is now. */
  get destination(): { x: number; y: number; step: number } {
    const { x, y } = this.hold?.home ? this.hold : this;
    return { x, y, step: this.step };
  }
  /** The view is on its way to another zoom or place. */
  get moving() {
    return this.zoom !== this.targetZoom || !!this.hold?.home;
  }
  update(dt: number) {
    const tz = this.targetZoom;
    const pace = this.hold?.home ? FLIGHT_PACE : WHEEL_PACE;
    const left = Math.exp(-dt * pace);
    // in even ratios, so a step looks as quick far out as it does close up
    const off = Math.log(this.zoom / tz) * left;
    this.zoom = Math.abs(off) < 0.002 ? tz : tz * Math.exp(off);
    const h = this.hold;
    if (!h) {
      if (this.farLevel) this.clamp();
      return;
    }
    if (h.home) {
      h.ox *= left;
      h.oy *= left;
      if (Math.hypot(h.ox, h.oy) < 0.5) h.ox = h.oy = 0;
    }
    this.x = h.x - h.ox / this.zoom;
    this.y = h.y - h.oy / this.zoom;
    this.clamp();
    if (this.zoom === tz && (!h.home || (!h.ox && !h.oy))) this.hold = null;
  }
  pan(dxScreen: number, dyScreen: number) {
    const dx = dxScreen / this.zoom;
    const dy = dyScreen / this.zoom;
    // a flight ends where the player takes over; a wheel step goes on about the point as moved
    if (this.hold?.home) this.hold = null;
    else if (this.hold) {
      this.hold.x += dx;
      this.hold.y += dy;
    }
    this.x += dx;
    this.y += dy;
    this.clamp();
  }
  centerOn(wx: number, wy: number) {
    this.hold = null;
    this.x = wx;
    this.y = wy;
    this.clamp();
  }
  clamp() {
    // the span the centre may stand in so the view stays on [lo, hi] and `margin` past it; its
    // middle, give or take `slack`, if that is smaller
    const span = (lo: number, hi: number, half: number, slack = 0, right = 0, margin = 64) => {
      const mid = (lo + hi) / 2 + right;
      const reach = Math.max(slack, (hi - lo) / 2 - half + margin);
      return [mid - reach, mid + reach] as const;
    };
    const hw = this.viewW / 2 / this.zoom;
    const hh = this.viewH / 2 / this.zoom;
    const { bounds: b, land: l, farness: f } = this;
    // the farther out, the more the view belongs to the known land and not to the dark round it
    const along = (field: readonly number[], far: readonly number[], v: number) =>
      Math.max(mix(field[0], far[0], f), Math.min(mix(field[1], far[1], f), v));
    const farX = span(l.minX, l.maxX, hw, FAR_SLACK.x / this.zoom, this.shift / this.zoom);
    this.x = along(span(b.minX, b.maxX, hw), farX, this.x);
    this.y = along(
      span(b.minY, b.maxY, hh),
      span(l.minY, l.maxY, hh, FAR_SLACK.y / this.zoom),
      this.y,
    );
    const c = clampToWorld(this.x, this.y, this.mapW, this.mapH);
    this.x = c.x;
    this.y = c.y;
  }
  screenToWorld(sx: number, sy: number) {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.x,
      y: (sy - this.viewH / 2) / this.zoom + this.y,
    };
  }
  worldToScreen(wx: number, wy: number) {
    return {
      x: (wx - this.x) * this.zoom + this.viewW / 2,
      y: (wy - this.y) * this.zoom + this.viewH / 2,
    };
  }
  /** Visible rectangle in world pixels. */
  viewRect() {
    const hw = this.viewW / 2 / this.zoom;
    const hh = this.viewH / 2 / this.zoom;
    return { x: this.x - hw, y: this.y - hh, w: hw * 2, h: hh * 2 };
  }
}
