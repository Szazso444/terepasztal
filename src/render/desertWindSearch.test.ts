import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { tileToWorld, worldToTile } from '../engine/iso';
import { Rng } from '../engine/rng';
import { windLevelOf, type WindState } from '../sim/wind';
import { DesertWind, desertLanes, type Lane } from './desertWind';

type Open = (x: number, y: number) => boolean;
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The search of the lanes as it was: an object for every point, and at once, drawn or not. */
class OldSearch {
  lanes: Lane[] = [];
  private found: { x: number; y: number; from: number } | null = null;
  constructor(private open: Open) {}
  invalidate() {
    this.found = null;
  }
  update(wind: WindState, view: View) {
    if (wind.strength <= 0 || view.w > 6000) return;
    const c = worldToTile(view.x + view.w / 2, view.y + view.h / 2),
      f = this.found;
    if (f && Math.hypot(f.x - c.x, f.y - c.y) < 4 && Math.abs(f.from - wind.fromRad) < 0.2) return;
    const a = worldToTile(view.x, view.y),
      b = worldToTile(view.x + view.w, view.y + view.h),
      r = worldToTile(view.x + view.w, view.y),
      l = worldToTile(view.x, view.y + view.h),
      xs = [a.x, b.x, r.x, l.x],
      ys = [a.y, b.y, r.y, l.y];
    const seen = (x: number, y: number) => {
      const p = tileToWorld(x, y);
      return (
        p.x > view.x - 96 &&
        p.x < view.x + view.w + 96 &&
        p.y > view.y - 96 &&
        p.y < view.y + view.h + 96 &&
        this.open(x, y)
      );
    };
    this.lanes = desertLanes(
      seen,
      {
        x0: Math.min(...xs) - 6,
        y0: Math.min(...ys) - 6,
        x1: Math.max(...xs) + 6,
        y1: Math.max(...ys) + 6,
      },
      wind.tile,
    );
    this.found = { x: c.x, y: c.y, from: wind.fromRad };
  }
}

/** A desert of 60 x 60 tiles with things standing on it, as `seed` has it. */
function desert(rng: Rng): { open: Open; taken: Set<number> } {
  const taken = new Set<number>(),
    share = rng.range(0, 0.15);
  for (let i = 0; i < 3600; i++) if (rng.chance(share)) taken.add(i);
  const open = (x: number, y: number) => {
    const tx = Math.round(x),
      ty = Math.round(y);
    return tx >= 0 && ty >= 0 && tx < 60 && ty < 60 && !taken.has(ty * 60 + tx);
  };
  return { open, taken };
}

function wind(strength: number, from: number): WindState {
  const dir = { x: Math.cos(from), y: Math.sin(from) },
    t = worldToTile(dir.x, dir.y),
    n = Math.hypot(t.x, t.y);
  return {
    level: windLevelOf(strength),
    strength,
    gust: strength,
    fromRad: from,
    dir,
    tile: { x: t.x / n, y: t.y / n },
  } as WindState;
}

describe('the search of the desert lanes', () => {
  it('finds the lanes it found, as view and wind change, in every wind that shows them', () => {
    let drawn = 0,
      lanes = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rng = new Rng(seed),
        { open, taken } = desert(rng),
        old = new OldSearch(open),
        now = new DesertWind(new Container(), open, (x, y) => tileToWorld(x, y));
      const inner = now as unknown as { pictures: unknown; lanes: Lane[] };
      const white = [Texture.WHITE, Texture.WHITE, Texture.WHITE];
      inner.pictures = { balls: white, sand: white, light: Texture.WHITE, shadow: Texture.WHITE };
      const view = { x: 0, y: 900, w: rng.range(500, 1600), h: rng.range(300, 900) };
      let strength = 0.5,
        from = 1;
      for (let frame = 0; frame < 150; frame++) {
        if (rng.chance(0.4)) {
          view.x += rng.range(-150, 150);
          view.y += rng.range(-90, 90);
        }
        // calm spells, where the wind still has some strength, and none at all
        if (rng.chance(0.15)) strength = rng.pick([0, 0.05, 0.1, 0.4, 0.7, 1]);
        if (rng.chance(0.1)) from += rng.range(-0.5, 0.5);
        if (rng.chance(0.03)) {
          taken.add(rng.int(0, 3599));
          old.invalidate();
          now.invalidate();
        }
        const w = wind(strength, from);
        old.update(w, view);
        now.update(0.05, w, view);
        if (strength > 0 && w.level !== 'calm') {
          drawn++;
          lanes += old.lanes.length;
          expect(inner.lanes).toEqual(old.lanes);
        }
      }
    }
    expect(drawn).toBeGreaterThan(500);
    expect(lanes).toBeGreaterThan(5000);
  });

  it('asks nothing of the ground in a wind that draws nothing', () => {
    let asked = 0;
    const sand = new DesertWind(
      new Container(),
      () => (asked++, true),
      (x, y) => tileToWorld(x, y),
    );
    sand.update(0.05, wind(0.1, 1), { x: 0, y: 0, w: 800, h: 600 });
    expect(asked).toBe(0);
  });
});
