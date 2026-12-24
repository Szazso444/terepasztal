// The one click on a marked place: the rails it lays reach the place, and the station stands there.
import { afterEach, describe, expect, it } from 'vitest';
import { newGame } from '../testing/modeRun';
import { DEFAULT_RULES, rules } from './rules';
import { setGameMode } from './gameMode';
import { setSupplyMode } from './supply';
import { trackTo } from './stopSpots';
import { knownGround } from './territory';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(undefined);
  setSupplyMode(undefined);
});

describe('trackTo', () => {
  it.each([4242, 7, 1234])('seed %i: the best lumber or quarry place is one click away', (seed) => {
    const { w } = newGame('normal', seed, 'competent');
    const { builder, fleet } = w;
    let laid = 0;
    for (const defId of ['lumber', 'quarry']) {
      const spot = knownGround(builder, defId).find(
        (s) => !s.toBuy && trackTo({ builder, fleet }, defId, s)?.affordable,
      );
      if (!spot) continue;
      const plan = trackTo({ builder, fleet }, defId, spot)!;
      expect(plan.pieces.length).toBeGreaterThan(0);
      expect(builder.placeLine(plan.pieces)).toBe(true);
      const rot = [0, 1, 2, 3].find((r) => builder.checkStation(spot.x, spot.y, defId, r).ok);
      expect(rot, `${defId} at ${spot.x},${spot.y}`).toBeDefined();
      const s = builder.placeStation(spot.x, spot.y, defId, rot)!;
      expect(s.terrainFactor).toBeCloseTo(spot.factor, 9);
      // a depot's rails get there, so that a train can
      const reached = builder.depots().some((d) =>
        d
          .gateTiles()
          .filter((g) => w.track.has(g.x, g.y))
          .some((g) =>
            builder
              .platformTiles(s)
              .some((p) =>
                new Set(fleet.reachableTiles([g.y * w.track.w + g.x])).has(p.y * w.track.w + p.x),
              ),
          ),
      );
      expect(reached, `${defId}: rails from a depot`).toBe(true);
      laid++;
    }
    expect(laid).toBeGreaterThan(0);
  });
});
