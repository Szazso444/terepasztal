import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import type { PowerGrid, PowerNode } from '../sim/power';
import { TrackGraph } from '../world/track';
import { OverheadLines } from './overheadLines';
import { planOverhead, planSteps, tileLines, type OverheadSource } from './overheadPlan';
import { PowerLines } from './powerLines';
import { Rescaler, StrokeMesh } from './wireStroke';

/** `rows` straight lines of wire, `long` tiles each. */
function world(rows: number, long: number) {
  const track = new TrackGraph(120, 120),
    wired: { x: number; y: number; kind: 'catenary' }[] = [];
  const lay = (x: number, y: number) => {
    track.place(x, y, 'straight', 1);
    wired.push({ x, y, kind: 'catenary' });
  };
  for (let r = 0; r < rows; r++) for (let x = 2; x < 2 + long; x++) lay(x, 3 + r * 3);
  const source = (): OverheadSource => ({
    track,
    wired,
    live: () => true,
    rail: () => 0,
    tunnel: () => false,
    ground: () => null,
  });
  return { track, lay, source };
}
const zs = (c: Container) => c.children.map((v) => v.zIndex).sort((a, b) => a - b);

describe('what the wires cost', () => {
  it('plans the same in steps as at once', () => {
    const { source } = world(3, 40),
      steps = planSteps(source());
    let step = steps.next(),
      n = 0;
    while (!step.done) [step, n] = [steps.next(), n + 1];
    expect(n).toBeGreaterThan(20);
    expect(step.value).toEqual(planOverhead(source()));
  });

  it('spreads a new plan over frames, and shows the old wires until it is done', () => {
    const { lay, source } = world(3, 40),
      layer = new Container(),
      lines = new OverheadLines(layer);
    lines.follow(source);
    lines.update(0);
    const before = lines.size;
    lines.budgetMs = 0;
    lines.sliceFrom = 0;
    lay(42, 3);
    lines.refresh();
    lines.update(0);
    expect(lines.size).toBe(before);
    for (let i = 0; i < 5000; i++) lines.update(0);
    const fresh = new Container(),
      other = new OverheadLines(fresh);
    other.follow(source);
    other.update(0);
    expect(lines.size).toBe(other.size);
    expect(zs(layer)).toEqual(zs(fresh));
  });

  it('gets a plan done even while the world keeps changing', () => {
    const { source } = world(3, 40),
      lines = new OverheadLines(new Container());
    lines.follow(source);
    lines.update(0);
    lines.budgetMs = 0;
    lines.sliceFrom = 0;
    for (let i = 0; i < 6; i++) {
      lines.refresh();
      lines.update(0);
    }
    expect((lines as unknown as { job: unknown }).job).toBeNull();
  });

  it('tells the lines of a tile again when another piece is laid on it', () => {
    const { track } = world(1, 3),
      before = tileLines(track, 2, 3);
    expect(tileLines(track, 2, 3)).toBe(before);
    track.removeAt(2, 3);
    track.place(2, 3, 'straight', 0);
    expect(tileLines(track, 2, 3)[0][0].x).not.toBe(before[0][0].x);
  });

  it('keeps the pictures of the power network that did not change', () => {
    const at = (x: number): PowerNode => ({ x, y: 3, plant: false }),
      nodes = [2, 5, 8, 11].map(at),
      edges = nodes.slice(1).map((b, i) => ({ a: nodes[i], b, live: true, hv: false })),
      grid = (n: number) => ({ edges: () => edges.slice(0, n) }) as unknown as PowerGrid,
      lines = new PowerLines(new Container(), (n) => ({
        x: (n.x - n.y) * 32,
        y: (n.x + n.y) * 16,
      }));
    lines.rebuild(grid(2));
    const before = [...lines.pictures];
    lines.rebuild(grid(3));
    const kept = before.filter((v) => !v.destroyed);
    expect(kept.length).toBeGreaterThan(0);
    for (const v of kept) expect(lines.pictures).toContain(v);
    lines.rebuild(grid(2));
    expect(lines.pictures).toHaveLength(before.length);
  });

  it('brings a mesh off the screen to the new scale when it comes to it', () => {
    const line = (x: number) =>
        new StrokeMesh(
          [
            {
              pts: [
                { x, y: 0 },
                { x: x + 20, y: 10 },
              ],
              width: 0.5,
            },
          ],
          4,
        ),
      near = line(0),
      far = line(5000),
      widths = (m: StrokeMesh) => [...m.geometry.positions],
      [nearBefore, farBefore] = [widths(near), widths(far)];
    let x = 0;
    const view = () => ({ x, y: -50, w: 400, h: 100 }),
      rescaler = new Rescaler();
    rescaler.all([near, far], 1, view);
    expect(widths(near)).not.toEqual(nearBefore);
    expect(widths(far)).toEqual(farBefore);
    x = 4900;
    rescaler.tick(view);
    expect(widths(far)).not.toEqual(farBefore);
  });
});
