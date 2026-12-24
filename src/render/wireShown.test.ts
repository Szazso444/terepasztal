import { describe, expect, it } from 'vitest';
import { Container, Matrix } from 'pixi.js';
import type { PowerGrid, PowerNode } from '../sim/power';
import { TrackGraph } from '../world/track';
import { ChunkCull } from './chunkCull';
import { OverheadLines } from './overheadLines';
import type { OverheadSource } from './overheadPlan';
import { PowerLines } from './powerLines';
import { FAR_SCALE, StrokeMesh, stripGeometry, type Stroke } from './wireStroke';

type View = { x: number; y: number; w: number; h: number };
type Inside = { strokes: readonly Stroke[]; scaleAt: number; columns: number };

const SCREEN = { w: 1280, h: 720 };

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Does any stretch of the line `s` that is drawn at `scale` lie in the view? */
function crossesView(s: Stroke, scale: number, v: View) {
  if (s.fine && scale < FAR_SCALE) return false;
  return s.pts.some(
    (p, i) =>
      i > 0 &&
      Array.from({ length: 9 }, (_, k) => k / 8).some((u) => {
        const x = s.pts[i - 1].x + (p.x - s.pts[i - 1].x) * u,
          y = s.pts[i - 1].y + (p.y - s.pts[i - 1].y) * u;
        return x > v.x && x < v.x + v.w && y > v.y && y < v.y + v.h;
      }),
  );
}

/** Every mesh with a line in the view must be drawn, and drawn as its lines are. */
function check(layer: Container, scale: number, v: View, told: string) {
  let seen = 0;
  for (const m of layer.children) {
    if (!(m instanceof StrokeMesh) || !m.visible || !m.renderable) continue;
    const { strokes, scaleAt, columns } = m as unknown as Inside;
    if (!strokes.some((s) => crossesView(s, scale, v))) continue;
    seen++;
    expect(m.culled, `${told}: culled`).toBe(false);
    expect(Math.abs(scale - scaleAt), `${told}: scale`).toBeLessThan(scaleAt * 0.09);
    const want = stripGeometry(strokes, scaleAt, columns).positions,
      // from either side of the far threshold the same lines are left out
      got = m.geometry.positions;
    expect(got.length, `${told}: quads`).toBe(want.length);
    expect(
      got.every((n, i) => n === want[i]),
      `${told}: shape`,
    ).toBe(true);
  }
  return seen;
}

function world() {
  const track = new TrackGraph(80, 80),
    wired: { x: number; y: number; kind: 'catenary' }[] = [];
  const lay = (x: number, y: number) => {
    track.place(x, y, 'straight', 1);
    wired.push({ x, y, kind: 'catenary' });
  };
  for (let x = 4; x < 44; x++) lay(x, 20);
  const source = (): OverheadSource => ({
    track,
    wired,
    live: () => true,
    rail: () => 0,
    tunnel: () => false,
    ground: () => null,
  });
  const pylons: PowerNode[] = [4, 14, 24, 34, 44, 54].map((x) => ({
    x,
    y: 14,
    plant: false,
    pylon: true,
  }));
  return { lay, source, pylons };
}

describe('every wire in the view', () => {
  it('is drawn with its shape after any run of zooms, jumps, pans, edits and replans', () => {
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed),
        { lay, source, pylons } = world(),
        layer = new Container(),
        cull = new ChunkCull(layer),
        overhead = new OverheadLines(layer),
        power = new PowerLines(layer, (n) => ({ x: (n.x - n.y) * 32, y: (n.x + n.y) * 16 }));
      let zoom = 4,
        at = { x: 0, y: 600 },
        edges = 3,
        tile = 44;
      const view = (): View => ({
          x: at.x - SCREEN.w / zoom / 2,
          y: at.y - SCREEN.h / zoom / 2,
          w: SCREEN.w / zoom,
          h: SCREEN.h / zoom,
        }),
        string = () =>
          power.rebuild({
            edges: () =>
              pylons.slice(1, edges + 1).map((b, i) => ({
                a: pylons[i],
                b,
                live: true,
                hv: true,
              })),
          } as unknown as PowerGrid);
      overhead.view = view;
      power.view = view;
      overhead.budgetMs = 0;
      overhead.sliceFrom = 0;
      overhead.follow(source);
      // the game may start at any zoom, the far view too
      const zooms = [0.4, 0.75, 1.5, 3, 6];
      zoom = zooms[Math.floor(r() * zooms.length)];
      overhead.zoom(zoom);
      power.zoom(zoom);
      string();
      for (let step = 0; step < 60; step++) {
        const what = r(),
          jump = () => {
            at = { x: (r() - 0.2) * 1800, y: 300 + r() * 900 };
          };
        if (what < 0.2) zoom = zooms[Math.floor(r() * zooms.length)];
        else if (what < 0.4) {
          // the camera and the zoom in one frame
          zoom = zooms[Math.floor(r() * zooms.length)];
          jump();
        } else if (what < 0.55) jump();
        else if (what < 0.8) at = { x: at.x + (r() - 0.5) * 300, y: at.y + (r() - 0.5) * 200 };
        else if (what < 0.86) {
          lay(tile++, 20);
          overhead.refresh();
        } else if (what < 0.92) {
          edges = 1 + Math.floor(r() * 5);
          string();
        } else if (what < 0.96) overhead.setNight(r() < 0.5 ? 0 : 1);
        else power.setNight(r() < 0.5 ? 0 : 1);
        // one frame, as the game runs it
        overhead.zoom(zoom);
        power.zoom(zoom);
        for (let k = 0; k < 400 && (step % 7 === 0 || k < 1); k++) overhead.update(0);
        cull.update(
          SCREEN.w,
          SCREEN.h,
          new Matrix(zoom, 0, 0, zoom, -view().x * zoom, -view().y * zoom),
        );
        seen += check(layer, zoom, view(), `seed ${seed} step ${step} zoom ${zoom}`);
      }
    }
    expect(seen).toBeGreaterThan(1000);
  });
});
