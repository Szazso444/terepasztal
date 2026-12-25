/**
 * Switches and level crossings keep their track class's gauge (#367, item 18: "as wide as their
 * track"). Only exported geometry is checked: `RAIL_OFFSET` (half the gauge), the switch pieces'
 * rail lines (`tilePaths`, `unitRailPaths`) and footprints (`CLASS_N`, `footprintOf`), the level
 * crossing deck (`LEVEL_CROSSING_ACROSS`, `LEVEL_CROSSING_MARGIN`) and `railReach`. No pixels.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILDABLE_CLASSES,
  CLASS_N,
  TRACK_CLASSES,
  TRACK_ITEMS,
  footprintOf,
  isUnitKind,
  rotationCount,
  type TrackClass,
} from '../world/track';
import { unitDef, unitRailPaths, type SwitchForm } from '../world/trackGeom';
import {
  BED_SHOULDER,
  LEVEL_CROSSING_ACROSS,
  LEVEL_CROSSING_CLASSES,
  LEVEL_CROSSING_MARGIN,
  RAIL_OFFSET,
  beamGap,
  carriesBeam,
  levelCrossingFrame,
  railReach,
  tilePaths,
} from './trackIllustrated';

const EPS = 1e-9;
const SWITCHES = TRACK_ITEMS.filter((i) => i.kind === 'switch');
const FORMS: SwitchForm[] = ['turn', 'parallel'];
/** A straight along each tile axis, and the unit vector across it. */
const STRAIGHTS = [
  { name: 'along +tx', along: { x: 1, y: 0 }, side: { x: 0, y: 1 } },
  { name: 'along +ty', along: { x: 0, y: 1 }, side: { x: 1, y: 0 } },
];

describe('rail offsets', () => {
  it('are 0.16 for regular and high speed lines and 0.08 for narrow', () => {
    // the Hyperloop Tube has no rails (tubeArt.ts)
    for (const cls of BUILDABLE_CLASSES.filter((c) => c !== 'hyperloop'))
      expect(RAIL_OFFSET[cls], cls).toBeCloseTo(CLASS_N[cls] === 1 ? 0.08 : 0.16, 12);
    expect(RAIL_OFFSET.narrow).toBeCloseTo(RAIL_OFFSET.branch / 2, 12);
  });

  it('keep each rail inside its ballast bed', () => {
    for (const cls of TRACK_CLASSES) expect(RAIL_OFFSET[cls], cls).toBeLessThan(BED_SHOULDER[cls]);
  });
});

describe('switch pieces', () => {
  it('are offered for narrow and for regular lines', () => {
    const classes = SWITCHES.map((i) => i.cls);
    expect(classes).toContain('narrow');
    expect(classes).toContain('branch');
  });

  for (const cls of new Set(SWITCHES.map((i) => i.cls))) {
    const n = CLASS_N[cls];
    it(`${cls}: footprint is ${n}x${n} in every rotation`, () => {
      expect(isUnitKind('switch', cls), `${cls} is a multi-tile piece`).toBe(n > 1);
      for (let rot = 0; rot < rotationCount('switch'); rot++) {
        const fp = footprintOf(0, 0, 'switch', rot, cls);
        const xs = fp.map((t) => t.x),
          ys = fp.map((t) => t.y);
        expect(fp, `${cls} rot ${rot}`).toHaveLength(n * n);
        expect(new Set(fp.map((t) => `${t.x},${t.y}`)).size, `${cls} rot ${rot}`).toBe(n * n);
        expect(Math.max(...xs) - Math.min(...xs), `${cls} rot ${rot}`).toBe(n - 1);
        expect(Math.max(...ys) - Math.min(...ys), `${cls} rot ${rot}`).toBe(n - 1);
        if (n === 1) expect(fp).toEqual([{ x: 0, y: 0 }]);
      }
    });
  }

  it('one-tile switches draw every rail line with their own class, inside the tile', () => {
    for (const it of SWITCHES.filter((i) => !isUnitKind('switch', i.cls)))
      for (let rot = 0; rot < rotationCount('switch'); rot++) {
        const paths = tilePaths(it, rot);
        expect(paths.length, `${it.cls} rot ${rot}`).toBeGreaterThan(0);
        for (const p of paths) {
          expect(p.cls, `${it.cls} rot ${rot}`).toBe(it.cls);
          for (const q of p.points) {
            expect(Math.abs(q.x), `${it.cls} rot ${rot}`).toBeLessThanOrEqual(0.5 + EPS);
            expect(Math.abs(q.y), `${it.cls} rot ${rot}`).toBeLessThanOrEqual(0.5 + EPS);
          }
        }
      }
  });

  it('multi-tile switches lay their rails inside the n x n block, in both forms', () => {
    for (const cls of new Set(SWITCHES.map((i) => i.cls))) {
      const n = CLASS_N[cls];
      if (n === 1) continue;
      for (let rot = 0; rot < rotationCount('switch'); rot++)
        for (const form of FORMS) {
          const where = `${cls} rot ${rot} ${form}`;
          expect(unitDef('switch', n, rot, form).members, where).toHaveLength(n * n);
          // the block's tile centres run 0..n-1, its edges sit half a tile outside them
          for (const pts of unitRailPaths('switch', n, rot, form))
            for (const q of pts)
              for (const v of [q.x, q.y]) {
                expect(v, where).toBeGreaterThanOrEqual(-0.5 - EPS);
                expect(v, where).toBeLessThanOrEqual(n - 0.5 + EPS);
              }
        }
    }
  });
});

describe('level crossing deck', () => {
  it('reaches 0.1 tile outside each rail: 0.26 regular, 0.18 narrow from the centre line', () => {
    expect(LEVEL_CROSSING_MARGIN).toBeCloseTo(0.1, 12);
    for (const cls of LEVEL_CROSSING_CLASSES)
      expect(LEVEL_CROSSING_ACROSS[cls], cls).toBeCloseTo(RAIL_OFFSET[cls] + 0.1, 12);
    expect(LEVEL_CROSSING_ACROSS.branch).toBeCloseTo(0.26, 12);
    expect(LEVEL_CROSSING_ACROSS.main).toBeCloseTo(0.26, 12);
    expect(LEVEL_CROSSING_ACROSS.narrow).toBeCloseTo(0.18, 12);
  });

  it('is narrower on narrow track and stays inside the ballast bed', () => {
    expect(LEVEL_CROSSING_ACROSS.narrow).toBeLessThan(LEVEL_CROSSING_ACROSS.branch);
    for (const cls of LEVEL_CROSSING_CLASSES)
      expect(LEVEL_CROSSING_ACROSS[cls], cls).toBeLessThanOrEqual(BED_SHOULDER[cls] + EPS);
  });

  it('covers each rail past its strokes, so the railheads sit clear of the deck edge', () => {
    for (const cls of LEVEL_CROSSING_CLASSES)
      for (const { name, along, side } of STRAIGHTS)
        for (const sign of [1, -1]) {
          const reach = railReach(cls, along, { x: side.x * sign, y: side.y * sign });
          const where = `${cls} ${name} ${sign}`;
          expect(reach, where).toBeGreaterThan(0);
          // the outermost stroke of the outer rail ends inside the deck
          expect(RAIL_OFFSET[cls] + reach, where).toBeLessThan(LEVEL_CROSSING_ACROSS[cls]);
          // and the inner rail's stroke does not cross the centre line
          expect(RAIL_OFFSET[cls] - reach, where).toBeGreaterThan(0);
        }
  });

  it('lies over a straight of its own class, named by class and rotation', () => {
    for (const cls of LEVEL_CROSSING_CLASSES as readonly TrackClass[])
      for (let rot = 0; rot < rotationCount('straight'); rot++) {
        expect(levelCrossingFrame(cls as (typeof LEVEL_CROSSING_CLASSES)[number], rot)).toBe(
          `track/level_crossing_${cls}_${rot}`,
        );
        for (const p of tilePaths({ kind: 'straight', cls }, rot)) expect(p.cls).toBe(cls);
      }
  });
});

describe('a guideway across a railway', () => {
  // half of the widest body that runs on rails, 3.2 m, in tiles of 6.24 m
  const BODY = 0.26;
  it.each(['narrow', 'branch', 'main', 'trunk'] as const)(
    'stops clear of the %s bed and its trains, inside the tile',
    (cls) => {
      expect(beamGap(cls)).toBeGreaterThan(BED_SHOULDER[cls]);
      expect(beamGap(cls)).toBeGreaterThan(BODY);
      // room for the end's support, two halves of 0.045
      expect(beamGap(cls) + 0.09).toBeLessThanOrEqual(0.5 + 1e-9);
    },
  );
});

describe('a piece with a guideway', () => {
  it('holds a maglev at the height of its beam whatever else crosses there', () => {
    for (const it of TRACK_ITEMS)
      expect(carriesBeam(it), JSON.stringify(it)).toBe(it.cls === 'maglev' || it.cls2 === 'maglev');
    // the tube is the first line of the piece, the guideway the second
    expect(carriesBeam({ cls: 'hyperloop', cls2: 'maglev' })).toBe(true);
    expect(carriesBeam(undefined)).toBe(false);
  });
});
