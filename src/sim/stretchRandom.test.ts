import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir, DIR_DX, DIR_DY, DIRS, opposite } from '../engine/iso';
import { Rng } from '../engine/rng';
import { straightBore } from '../testing/bores';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { isOff } from '../world/below';
import { rampLength, STANDARD_RISE } from '../world/clearance';
import { Terrain } from '../world/tiles';
import { TRACK_CLASSES } from '../world/track';
import { Commands } from './commands';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
});

const SIZE = 64;
const GOODS = ['wood', 'stone', 'iron', 'electronics'];
/** A grass map strewn with lines of every class, roads, water, houses and poles, and a depot. */
function world(rng: Rng) {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  const depot = w.builder.placeStation(2, 2, 'depot', 0)!;
  for (let k = 0; k < 14; k++) {
    const d = rng.pick([Dir.E, Dir.S]),
      cls = rng.pick(TRACK_CLASSES),
      x = rng.int(8, 40),
      y = rng.int(8, 40),
      what = rng.pick(['line', 'line', 'line', 'road', 'water', 'house'] as const);
    for (let i = 0, n = rng.int(3, 20); i < n; i++) {
      const tx = x + DIR_DX[d] * i,
        ty = y + DIR_DY[d] * i,
        rot = d === Dir.E ? 1 : 0;
      if (what === 'road') w.builder.placeRoad(tx, ty);
      else if (what === 'water') {
        if (!w.track.has(tx, ty)) w.map.terrain[ty * SIZE + tx] = Terrain.Water;
      } else if (what === 'house') w.builder.placeDecor(tx, ty, 'townhouse', 0);
      else w.builder.placeTrack(tx, ty, { kind: 'straight', cls }, rot);
    }
  }
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const id of GOODS) stock.amounts.set(id, 100_000);
  w.builder.free = false;
  return { ...w, stock };
}
const state = (w: SimWorld & { stock: { amounts: Map<string, number> } }) => ({
  pieces: [...w.track.pieces]
    .map(([k, p]) => [k, p.kind, p.cls, p.rot, p.bore, p.mouth, p.leads])
    .sort((a, b) => (a[0] as number) - (b[0] as number)),
  stretches: w.builder.boresToJSON(),
  decor: [...w.builder.decor.keys()].sort(),
  goods: GOODS.map((id) => w.stock.amounts.get(id)),
  money: w.economy.money,
});

/** Every tile joined to (x, y), by key. */
function reached(w: SimWorld, x: number, y: number) {
  const seen = new Set([w.track.key(x, y)]),
    todo = [{ x, y }];
  for (let t = todo.pop(); t; t = todo.pop())
    for (const d of DIRS) {
      if (!w.track.connected(t.x, t.y, d)) continue;
      const n = w.track.next(t.x, t.y, d),
        k = w.track.key(n.x, n.y);
      if (!seen.has(k) && w.track.connected(n.x, n.y, opposite(d))) {
        seen.add(k);
        todo.push({ x: n.x, y: n.y });
      }
    }
  return seen;
}

describe('stretches over random worlds', () => {
  for (const way of ['over', 'under'] as const)
    for (const cls of TRACK_CLASSES)
      it(`${cls} ${way}: meets no other line, has room, and is undone, saved and refunded`, () => {
        let built = 0;
        for (let seed = 1; seed <= 60 && built < 6; seed++) {
          const rng = new Rng(seed * 7919 + TRACK_CLASSES.indexOf(cls)),
            w = world(rng),
            commands = new Commands(w);
          for (let tries = 0; tries < 60; tries++) {
            const d = rng.pick(DIRS),
              length = 2 * rampLength(cls, STANDARD_RISE + rng.int(0, 1) * 4) + rng.int(1, 8),
              path = straightBore(rng.int(6, 56), rng.int(6, 56), d, length, cls).path;
            const c = w.builder.checkBore(path, cls, way);
            if (!c.ok) continue;
            const before = state(w),
              ground = [...w.track.pieces.keys()];
            commands.act(() => w.builder.placeBore(path, cls, way));
            const after = state(w),
              why = `seed ${seed}, try ${tries}`;
            built++;
            // nothing that was there has changed
            const now = new Map(after.pieces.map((p) => [p[0], p]));
            for (const p of before.pieces) expect(now.get(p[0] as number), why).toEqual(p);
            // the line through it meets nothing of what was there but at its two ends
            const own = reached(w, path[0][0], path[0][1]);
            const bore = w.builder.bores[w.builder.bores.length - 1],
              mine = new Set(w.builder.stretchTiles(bore).map((t) => w.track.key(t.x, t.y)));
            for (const k of own) if (!mine.has(k)) expect(ground.includes(k), why).toBe(true);
            for (const t of w.builder.stretchTiles(bore)) {
              if (!isOff(t.y) || way !== 'over') continue;
              for (const dir of DIRS)
                if (w.track.connected(t.x, t.y, dir)) {
                  const n = w.track.next(t.x, t.y, dir);
                  expect(mine.has(w.track.key(n.x, n.y)), why).toBe(true);
                }
            }
            // every line under a bridge has room there
            if (way === 'over')
              for (const [x, y] of path.map((p) => [p[0], p[1]])) {
                const under = w.track.get(x, y);
                if (under && !under.bore)
                  expect(w.builder.underDeck(x, y, [under.cls]), why).toBeNull();
              }
            // saved and read back, it is the same
            const next = simWorld({ terrain: 'grass', size: SIZE });
            next.map.terrain.set(w.map.terrain);
            for (const tuple of w.track.tuples()) next.track.placeTuple(tuple);
            next.builder.loadBores(JSON.parse(JSON.stringify(w.builder.boresToJSON())));
            expect(next.builder.boresToJSON(), why).toEqual(w.builder.boresToJSON());
            const shape = (s: SimWorld, k: number) => {
              const p = s.track.pieces.get(k);
              return p && [p.cls, p.bore, p.mouth, p.leads];
            };
            for (const k of mine) expect(shape(next, k), why).toEqual(shape(w, k));
            // undone it is the world as it was, and redone the world as built
            expect(commands.history.undo(), why).toEqual({ ok: true });
            expect(state(w), why).toEqual(before);
            expect(commands.history.redo(), why).toEqual({ ok: true });
            expect(state(w), why).toEqual(after);
            // taken up it gives back no more than it took
            expect(w.builder.removeBore(path[0][0], path[0][1]), why).toBe(true);
            const gone = state(w);
            gone.goods.forEach((n, i) => expect(n!, why).toBeLessThanOrEqual(before.goods[i]!));
            expect(gone.money, why).toBeLessThanOrEqual(before.money);
            expect(gone.pieces, why).toEqual(before.pieces);
            break;
          }
        }
        expect(built).toBeGreaterThanOrEqual(3);
      }, 60_000);
});
