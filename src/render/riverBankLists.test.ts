/**
 * The banks look only at the tiles with something that stands in water or moves. The oracle is the
 * walk over every tile: the same list of what stands, and the same sprites shown, faded and raised,
 * as tiles are built and cleared, the view changes its distance and the boats their water.
 */
import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { DIR_DX, DIR_DY } from '../engine/iso';
import { Rng } from '../engine/rng';
import { harboursOf, seaward, type Harbour } from '../sim/harbour';
import { stationDef } from '../sim/stations';
import { generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import { RiverBanks, type BankHost } from './riverBankView';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The update and the list as a walk over every tile. */
function walking(view: Any) {
  // the first update hides what the lanes hide
  view.plans = -1;
  view.listStanding = () => {
    view.standing.length = 0;
    for (const list of view.tiles.values())
      for (const p of list) if (p.stands) view.standing.push(p.stands);
    view.standing.push(...view.floaters.piles);
  };
  view.update = (dt: number, clock: number, near: boolean, moving: boolean) => {
    view.makeRoom();
    view.listStanding();
    const turned = near !== view.shown || view.plans !== view.floaters.plans;
    view.shown = near;
    view.plans = view.floaters.plans;
    view.since += dt;
    if (!turned && (!near || view.since < 0.15)) return;
    view.since = 0;
    for (const [i, list] of view.tiles)
      for (const p of list) {
        if (turned)
          for (const s of [p.body, p.shade, p.foam, p.under, p.glow, p.pool])
            if (s)
              s.visible =
                (near || (p.far && s !== p.foam)) && !(p.loose && view.floaters.lanes.has(i));
        if (p.foam) p.foam.alpha = moving ? 0.8 + 0.2 * Math.sin(clock * 1.1 + p.phase) : 0.9;
        if (p.rides !== null && p.body)
          p.body.y = p.rides + (moving ? 0.7 * Math.sin(clock * 1.4 + p.phase) : 0);
      }
  };
  return view as RiverBanks;
}

const seen = (view: Any) => ({
  standing: view.standing,
  sprites: [...view.tiles].map(([i, list]: [number, Any[]]) => [
    i,
    list.map((p) =>
      [p.body, p.shade, p.foam, p.under, p.glow, p.pool].map((s) => s && [s.visible, s.alpha, s.y]),
    ),
  ]),
});

/** Harbours with water for their jetty, apart from one another. */
function harbours(map: GameMap): Harbour[] {
  const out: Harbour[] = [],
    wet = (x: number, y: number) => map.terrain[y * map.w + x] === Terrain.Water;
  for (let y = 3; y < map.h - 4 && out.length < 5; y += 2)
    for (let x = 3; x < map.w - 4 && out.length < 5; x += 2)
      for (let rot = 0; rot < 4; rot++) {
        const w = rot % 2 ? 1 : 2,
          h = rot % 2 ? 2 : 1,
          dir = seaward(rot),
          [harbour] = harboursOf([{ x, y, w, h, rot, def: stationDef('harbour') }]);
        if (
          !wet(x, y) &&
          harbour.water.every((t) => wet(t.x, t.y) && wet(t.x + DIR_DX[dir], t.y + DIR_DY[dir])) &&
          out.every((o) => Math.abs(o.x - x) + Math.abs(o.y - y) > 8)
        ) {
          out.push(harbour);
          break;
        }
      }
  return out;
}

describe('the lists of the banks', () => {
  it('give what a walk over every tile gives', () => {
    const map = generateMap(7, { w: 64, h: 64 }),
      built = new Set<number>();
    const host = (): BankHost => ({
      atlas: {
        has: () => true,
        get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5 }),
      } as Any,
      map,
      objects: new Container(),
      ground: new Container(),
      lights: new Container(),
      context: {
        occupied: (x, y) => built.has(y * map.w + x),
        paved: () => false,
        deck: () => false,
      },
      revealed: () => true,
      surface: (x, y) => ({ x: (x - y) * 32, y: (x + y) * 16 }),
      tint: () => 0xffffff,
      behindRails: () => false,
      foams: () => false,
      hidden: () => false,
    });
    const fast = new RiverBanks(host()),
      slow = walking(new RiverBanks(host())),
      both = [fast, slow],
      rng = new Rng(3),
      ports = harbours(map);
    expect(ports.length).toBeGreaterThan(1);
    for (const view of both)
      for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) view.build(x, y);
    let near = true,
      clock = 0,
      most = 0;
    for (let step = 0; step < 150; step++) {
      for (let k = rng.int(0, 4); k > 0; k--) {
        const x = rng.int(0, map.w - 1),
          y = rng.int(0, map.h - 1),
          i = y * map.w + x;
        if (rng.chance(0.4)) built.add(i);
        else built.delete(i);
        const gone = rng.chance(0.2);
        for (const view of both)
          if (gone) view.drop(i);
          else view.build(x, y);
      }
      if (rng.chance(0.08)) {
        const some = ports.filter(() => rng.chance(0.5));
        for (const view of both) view.floaters.setHarbours(some);
      }
      if (rng.chance(0.1)) near = !near;
      const dt = rng.range(0, 0.12),
        sails = rng.chance(0.7);
      clock += dt;
      for (const view of both) {
        view.update(dt, clock, near, true);
        if (sails) view.floaters.update(dt, dt, clock, near, true, null);
      }
      expect(seen(fast)).toEqual(seen(slow));
      most = Math.max(most, fast.standing.length);
    }
    expect(most).toBeGreaterThan(20);
  }, 60_000);
});
