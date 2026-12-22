import type { HarbourAt, WaterFrame, WaterPart } from './parts';

/**
 * The still water of a harbour: on both sides of its jetty, before the quay. It only sets
 * `w.calm`, by which the parts after it take their waves down.
 */
/** Harbours the shader can take at a time: those nearest to the middle of the view. */
export const HARBOURS = 4;

const nearest: HarbourAt[] = [];
/** Writes the harbours nearest to the middle of the view into `at` and says how many. */
export function harboursInto(at: Float32Array, frame: WaterFrame): number {
  const { view, harbours } = frame,
    cx = view.x + view.w / 2,
    cy = view.y + view.h / 2,
    // tiles from the middle of the view beyond which no part of a harbour's water shows
    reach = (view.w + view.h * 2) / 64 + 4,
    mx = cx / 64 + cy / 32,
    my = cy / 32 - cx / 64;
  nearest.length = 0;
  for (const h of harbours) {
    // raised water lies a little higher on the screen: the reach has room for that
    if (Math.hypot(h.x - mx, h.y - my) > reach + 4) continue;
    let k = nearest.length;
    const away = Math.hypot(h.x - mx, h.y - my);
    while (k > 0 && Math.hypot(nearest[k - 1].x - mx, nearest[k - 1].y - my) > away) k--;
    nearest.splice(k, 0, h);
    if (nearest.length > HARBOURS) nearest.length = HARBOURS;
  }
  for (let k = 0; k < nearest.length; k++) {
    const h = nearest[k];
    at[k * 4] = h.x;
    at[k * 4 + 1] = h.y;
    at[k * 4 + 2] = h.outX;
    at[k * 4 + 3] = h.outY;
  }
  return nearest.length;
}

export const shelter: WaterPart = {
  name: 'shelter',
  uniforms: () => ({
    uShelterCount: { value: 0, type: 'i32' },
    uShelterAt: { value: new Float32Array(4 * HARBOURS), type: 'vec4<f32>', size: HARBOURS },
  }),
  update(frame, u) {
    u.uShelterCount = harboursInto(u.uShelterAt as Float32Array, frame);
  },
  glsl: `
void shelter(inout Water w) {
  for (int i = 0; i < uShelterCount; i++) {
    vec4 h = uShelterAt[i];
    vec2 d = w.p - h.xy;
    float far = dot(d, h.zw), side = abs(d.y * h.z - d.x * h.w);
    if (far < 0.0 || far > 3.6 || side > 2.2) continue;
    w.calm = max(w.calm, near01(3.5, 2.2, far) * near01(2.1, 1.0, side));
  }
}`,
};
