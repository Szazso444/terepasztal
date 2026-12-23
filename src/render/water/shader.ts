import { EDGE_SEA, EDGE_THINS, EDGE_WANDER } from './edge';
import { FAR, LAG_MAX, NEAR, SHELF_MAX } from './field';
import { NOISE_SIZE } from './noise';
import type { Uniforms, WaterPart } from './parts';

/**
 * The water's shader, put together from its parts (parts.ts). It draws one mesh over the painted
 * ground and under everything that stands on it (waterMesh.ts): the still water, the rivers and
 * the first NEAR tiles of the land beside them.
 *
 * THE CONTRACT OF A PART
 *
 * A part is one file: GLSL that defines `void <name>(inout Water w)`, and in TypeScript its
 * uniforms, its textures and what it does each frame. What belongs to boats, birds and jetties is no
 * part: boats.ts lays it over this drawing, only where they are. The parts are called in the order of
 * WATER_PARTS: bottom, depth, shelter, surface, surf, shoreFoam, sky. Each finds in `w` what those
 * before it left and changes it. All functions share one name space, so a part's own helpers,
 * constants and uniforms start with its name (`surfLace`, `uSurfSpeed`).
 *
 * `w`, read only by agreement:
 *   p      map point in tiles (a tile's middle is a whole number); screen right is +x -y, down +x +y
 *   at     the same in the world: read noise by this, so a map that grows moves nothing
 *   px     the point in world pixels, on the water's level: x right, y down
 *   shore  tiles to the painted shore line, within 1.5 either side: + water, - land (rivers too)
 *   far    tiles to it out on the water, 0 to 8; 0 on land
 *   depth  0 at the shore to 1 off the shelf; the shelf's edge is irregular and wide
 *   way    toward the nearest shore, in tiles, up to length 1; short in the middle of a sound
 *   lag    tiles a swell has fallen behind here, which bends it to the shore
 *   shelf  the shelf's width in tiles
 *   sand, rock, green   what the nearest shore is of, together 1
 *   river, lake, sea    whose water it is, together 1; soft over a tile at a mouth
 *   wet    1 on water, 0 on land, soft over the painter's own edge
 *   seen   0 where a nearer bank hides the point or a fall's foam lies, and where the sea past the
 *          map's edge thins out; the assembly applies it
 *   past   tiles past the map's outline, below 0 on the map: the drawing goes on over the sea round
 *          it (edge.ts), where a part's own picture of the map (`(w.p + 0.5) / uMap`) only repeats
 *          its last row
 *   calm   1 in the still water of a harbour, 0 outside (shelter.ts writes it): waves fade by it
 *   texel  tiles a screen pixel spans: what is finer than about 2 of it only shimmers
 * and written by the parts:
 *   color  what the mesh shows, plain (not multiplied by alpha)
 *   alpha  how much it hides of the painted ground. On water 0.6 tiles and more from the shore it
 *          has to be 1: the painter goes on with the ground only that far (bed.ts). On land it is
 *          0 until a part lays something there.
 *   glow   light added on top whatever alpha is, as it should look on screen: the night overlay,
 *          which multiplies everything under it, is taken out of it beforehand. It can get no
 *          brighter than the overlay's own colour (NIGHT_TINT in fx.ts, about 0.43 0.5 0.75).
 *
 * A part with light brighter than that gives `light`: GLSL that defines `vec3 <name>Light(in Water
 * w)`. It is drawn by a second mesh over the night overlay, added, at night only, with the same
 * `w` before any part has written to it. That mesh does not exist while no part has `light`, and it
 * costs a second pass over the view while it is dark. The night overlay lies under everything that
 * stands on the map, so in either way boats, trees and houses stand in front of the light, but
 * track, piers and the shadows on the ground lie under it.
 *
 * What every part can call:
 *   void lay(inout Water w, vec3 c, float a)   lays colour c over what is there with cover a: the
 *                                              way to put foam or wet sand down, on land too
 *   void layTexel(inout Water w, vec4 t, float a)   the same for a texel of a canvas texture,
 *                                              whose colour comes multiplied by its alpha
 *   vec4 noiseAt(vec2 tiles, float size)       the shared noise, repeating every `size` tiles:
 *                                              r soft clouds, g the same of another seed, both
 *                                              about 0.5; b the walls between bubbles, 1 on a
 *                                              wall (about 16 bubbles a side); a fine grain
 *   float bump(vec2 tiles, float size)         noiseAt r's slope lit from the upper left, about 0
 *   vec2 downwind(vec2 v)                      v split along the wind (x) and across it (y)
 *   vec2 waterField(vec2 p)                    where map point p lies on uNear, uLie and uWay
 *   float near01(float from, float to, float v)   smoothstep
 * and read: uTime (s), uWind (xy the way it blows in tiles, z strength 0 to 1), uRain 0 to 1,
 * uNight 0 to 1, uTint (the night overlay's colour), uLife (1 near, 0 in the far view), uZoom
 * (screen pixels per world pixel), and the light, which comes from the upper left of the screen:
 * SUN, a unit vector in tiles that points to it.
 *
 * Cost: this runs for every pixel of open sea, which has the depth at 1. Prefer one more channel of
 * a noise lookup to arithmetic, and leave early (`if (w.far > 2.0) return;`) where a part has
 * nothing to do. `noiseAt`, `bump` and `textureLod` may stand in such a branch; `texture` and
 * dFdx may not: they need the pixels beside, so look up first and branch after.
 */
export const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vTile;
out vec2 vPx;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vTile = aUV;
  vPx = aPosition;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

/** The night from which the light over it is drawn: before that the night hides nothing. */
export const LIGHT_FROM = 0.5;

const f = (n: number) => n.toFixed(5);
const HEADER = `
precision highp float;
in vec2 vTile;
in vec2 vPx;
out vec4 finalColor;
uniform sampler2D uNear;
uniform sampler2D uLie;
uniform sampler2D uWay;
uniform sampler2D uNoise;
const vec2 SUN = vec2(-1.0, 0.0);
struct Water {
  vec2 p; vec2 at; vec2 px;
  float shore; float far; float depth;
  vec2 way; float lag; float shelf;
  float sand; float rock; float green;
  float river; float lake; float sea;
  float wet; float texel; float seen; float past; float calm;
  vec3 color; float alpha; vec3 glow;
};
float near01(float from, float to, float v) { return smoothstep(from, to, v); }
void lay(inout Water w, vec3 c, float a) {
  a = clamp(a, 0.0, 1.0);
  float all = a + w.alpha * (1.0 - a);
  w.color = mix(w.color, c, all > 0.0 ? a / all : 0.0);
  w.alpha = all;
}
void layTexel(inout Water w, vec4 t, float a) {
  lay(w, t.rgb / max(t.a, 0.004), t.a * a);
}
float noiseLod;
vec4 noiseAt(vec2 tiles, float size) {
  return textureLod(uNoise, tiles / size, max(0.0, noiseLod - log2(size)));
}
float bump(vec2 tiles, float size) {
  return noiseAt(tiles - SUN * size * 0.012, size).r - noiseAt(tiles + SUN * size * 0.012, size).r;
}
vec2 downwind(vec2 v) {
  return vec2(dot(v, uWind.xy), dot(v, vec2(-uWind.y, uWind.x)));
}
`;
const READ = `
// where map point p lies on the field's pictures, which go on past the map's outline
vec2 waterField(vec2 p) { return (p + 0.5 + uRim) / (uMap + 2.0 * uRim); }
Water readWater() {
  Water w;
  noiseLod = log2(${f(NOISE_SIZE / 32)} / uZoom);
  vec2 uv = waterField(vTile);
  vec2 past = max(-0.5 - vTile, vTile + 0.5 - uMap);
  vec4 near = textureLod(uNear, uv, 0.0);
  // the open sea, the most of what is drawn: no shore near enough to tell anything of it
  vec4 lie = vec4(1.0, 0.0, 0.0, 1.0), way = vec4(0.5, 0.5, 0.0, 0.6);
  if (near.b < 0.998 || near.g < ${f((FAR - 0.6) / FAR)} || near.a > 0.0) {
    lie = textureLod(uLie, uv, 0.0);
    way = textureLod(uWay, uv, 0.0);
  }
  w.p = vTile;
  w.at = vTile + uOrigin;
  w.px = vPx;
  w.shore = (near.r - 0.5) * ${f(2 * NEAR)};
  w.far = near.g * ${f(FAR)};
  w.depth = near.b;
  w.river = near.a;
  w.sand = lie.r;
  w.rock = lie.g;
  w.green = max(0.0, 1.0 - lie.r - lie.g);
  w.lake = lie.b * (1.0 - near.a);
  w.sea = (1.0 - lie.b) * (1.0 - near.a);
  w.way = way.rg * 2.0 - 1.0;
  w.lag = way.b * ${f(LAG_MAX)};
  w.shelf = way.a * ${f(SHELF_MAX)};
  w.wet = smoothstep(-0.03, 0.03, w.shore);
  w.calm = 0.0;
  w.past = max(past.x, past.y);
  w.seen = smoothstep(0.46, 0.56, lie.a);
  if (w.past > 0.0) {
    // round at the map's corners
    w.past = length(max(past, vec2(0.0)));
    float haze = w.past + ${f(EDGE_WANDER)} * smoothstep(0.0, 6.0, w.past) * smoothstep(0.25, 0.75, noiseAt(w.at, 64.0).g);
    w.seen *= uRimShown * smoothstep(uRim - 0.5, ${f(EDGE_THINS)}, haze);
  }
  w.texel = 1.0 / (32.0 * uZoom);
  w.color = vec3(0.0);
  w.alpha = 0.0;
  w.glow = vec3(0.0);
  return w;
}
`;

/** What every shader of the water begins with: the shared functions, and the reading of the field. */
export const waterHead = () =>
  `#version 300 es\nprecision highp float;\n${declare(COMMON())}${HEADER}${READ}`;
/** Declares uniforms in GLSL. */
export const declared = (uniforms: Uniforms) => declare(uniforms);

/** The uniforms every part can read. */
export const COMMON = (): Uniforms => ({
  uTime: { value: 0, type: 'f32' },
  uWind: { value: new Float32Array([1, 0, 0]), type: 'vec3<f32>' },
  uRain: { value: 0, type: 'f32' },
  uNight: { value: 0, type: 'f32' },
  uTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
  uLife: { value: 1, type: 'f32' },
  uZoom: { value: 1, type: 'f32' },
  uMap: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
  uRim: { value: EDGE_SEA, type: 'f32' },
  uRimShown: { value: 1, type: 'f32' },
  uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
});

const GLSL_TYPE: Record<string, string> = {
  f32: 'float',
  i32: 'int',
  'vec2<f32>': 'vec2',
  'vec3<f32>': 'vec3',
  'vec4<f32>': 'vec4',
  'mat3x3<f32>': 'mat3',
};
const declare = (uniforms: Uniforms) =>
  Object.entries(uniforms)
    .map(([name, u]) => {
      const type = GLSL_TYPE[u.type];
      if (!type) throw Error(`the water's shader knows no uniform type ${u.type} (${name})`);
      return `uniform ${type} ${name}${(u.size ?? 1) > 1 ? `[${u.size}]` : ''};`;
    })
    .join('\n');

/** The fragment shader of `parts`; `light` for the pass over the night. */
export function assemble(
  parts: readonly WaterPart[],
  samplers: (part: WaterPart) => readonly string[],
  light = false,
): string {
  const used = light ? parts.filter((p) => p.light) : parts,
    pieces = used.map(
      (p) => `
// ---- ${p.name}
${declare(p.uniforms?.() ?? {})}
${samplers(p)
  .map((s) => `uniform sampler2D ${s};`)
  .join('\n')}
${light ? `${p.lit ?? `bool ${p.name}Lit() { return true; }`}\n${p.light}` : p.glsl}`,
    );
  const body = light
    ? `
  finalColor = vec4(0.0);
  if (!(${used.map((p) => `${p.name}Lit()`).join(' || ')})) return;
  Water w = readWater();
  vec3 sum = vec3(0.0);
${used.map((p) => `  sum += ${p.name}Light(w);`).join('\n')}
  finalColor = vec4(sum * w.seen, 0.0);`
    : `
  Water w = readWater();
${used.map((p) => `  ${p.name}(w);`).join('\n')}
  float a = clamp(w.alpha, 0.0, 1.0) * w.seen;
  // the sea before the map lies over the night overlay, and takes its colour here
  bool before = vTile.x > uMap.x - 0.5 || vTile.y > uMap.y - 0.5;
  finalColor = vec4(clamp(w.color, 0.0, 1.0) * a * (before ? uTint : vec3(1.0))
    + w.glow * w.seen / (before ? vec3(1.0) : max(uTint, vec3(0.05))), a);`;
  return `${declare(COMMON())}${HEADER}${READ}${pieces.join('\n')}
void main() {${body}
}`.replace(/^/, '#version 300 es\nprecision highp float;\n');
}
