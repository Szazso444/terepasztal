import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { rampLength } from '../world/clearance';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
});

const BRIDGE_ROW = 20,
  TUNNEL_ROW = 40,
  START = 10;
/** A grass map with a Branch Line bridge and a Branch Line tunnel, each nine tiles off the ground. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  const length = 2 * rampLength('branch') + 9;
  for (const [row, way] of [
    [BRIDGE_ROW, 'over'],
    [TUNNEL_ROW, 'under'],
  ] as const) {
    const path = straightBore(START, row, Dir.E, length, 'branch').path;
    expect(w.builder.placeBore(path, 'branch', way), way).toBe(true);
  }
  return w;
}
const middle = START + rampLength('branch') + 4;
const PLACES = {
  'bridge ramp': { x: START + 1, y: BRIDGE_ROW },
  'under the deck': { x: middle, y: BRIDGE_ROW },
  'tunnel ramp': { x: START + 1, y: TUNNEL_ROW },
  'over the tunnel': { x: middle, y: TUNNEL_ROW },
} as const;
type Place = keyof typeof PLACES;

/** Each tool that changes one tile, as the player's hand calls it; true when it did something. */
const TOOLS: Record<string, (w: SimWorld, x: number, y: number) => unknown> = {
  straight: (w, x, y) => w.builder.placeTrack(x, y, { kind: 'straight', cls: 'branch' }, 0),
  'main straight': (w, x, y) => w.builder.placeTrack(x, y, { kind: 'straight', cls: 'main' }, 1),
  curve: (w, x, y) => w.builder.placeTrack(x, y, { kind: 'curve', cls: 'narrow' }, 0),
  switch: (w, x, y) => w.builder.placeTrack(x, y, { kind: 'switch', cls: 'branch' }, 1),
  crossing: (w, x, y) =>
    w.builder.placeTrack(x, y, { kind: 'crossing', cls: 'branch', cls2: 'branch' }, 0),
  signal: (w, x, y) => w.builder.placeDecor(x, y, 'signal', 0),
  'power pole': (w, x, y) => w.builder.placeDecor(x, y, 'power_line', 0),
  house: (w, x, y) => w.builder.placeDecor(x, y, 'townhouse', 0),
  works: (w, x, y) => w.builder.placeBuilding(x, y, 'workshop', 0),
  platform: (w, x, y) => w.builder.placeBuilding(x, y, 'bridge_wood', 0),
  station: (w, x, y) => w.builder.placeStation(x, y, 'depot', 0),
  road: (w, x, y) => w.builder.placeRoad(x, y),
  wire: (w, x, y) => w.builder.placeSupply(x, y, 'catenary'),
  'raise ground': (w, x, y) => w.builder.reshapeGround([{ x, y }], 1),
  'lower ground': (w, x, y) => w.builder.reshapeGround([{ x, y }], -1),
  drill: (w, x, y) => w.builder.dig([{ x, y }], 0),
  'drill ramp': (w, x, y) => w.builder.checkRamp({ x, y }, Dir.E, 1).ok,
  upgrade: (w, x, y) => w.builder.reclassTrack([{ x, y }], 'up'),
  downgrade: (w, x, y) => w.builder.reclassTrack([{ x, y }], 'down'),
};

/** What a plain ground of grass takes of them, with no track on it to signal or to wire. */
const RAIL = ['straight', 'main straight', 'curve', 'switch', 'crossing'];
/**
 * What each place takes; every other tool is refused there. A wire goes along a stretch as along
 * track. Under a deck the ground takes what does not reach up into it and no wire of a power line;
 * over a tunnel it is ground like any.
 */
const TAKES: Record<Place, readonly string[]> = {
  'bridge ramp': ['wire'],
  'under the deck': [...RAIL, 'house', 'road'],
  'tunnel ramp': ['wire'],
  'over the tunnel': [
    ...RAIL,
    'power pole',
    'house',
    'works',
    'platform',
    'station',
    'road',
    'raise ground',
  ],
};

/** The stretches and their pieces: what no tool may change. */
function stretches(w: SimWorld) {
  return JSON.stringify([
    w.builder.boresToJSON(),
    [...w.track.pieces]
      .filter(([, p]) => p.bore)
      .map(([k, p]) => [k, p.kind, p.cls, p.rot, p.bore, p.mouth, p.leads]),
  ]);
}

describe('a tool on a tile of a stretch', () => {
  it('leaves the stretch as it stands, and does only what the place takes', () => {
    const took: Record<string, string[]> = {};
    for (const place of Object.keys(PLACES) as Place[])
      for (const [name, use] of Object.entries(TOOLS)) {
        const w = world(),
          { x, y } = PLACES[place],
          before = stretches(w),
          result = use(w, x, y);
        expect(stretches(w), `${name}, ${place}`).toBe(before);
        if (result) (took[place] ??= []).push(name);
      }
    for (const place of Object.keys(PLACES) as Place[])
      expect((took[place] ?? []).sort(), place).toEqual([...TAKES[place]].sort());
  });

  it('is taken up whole by the tools that lift track, from a ramp alone', () => {
    for (const place of Object.keys(PLACES) as Place[])
      for (const lift of ['removeTrack', 'demolishTrack'] as const) {
        const w = world(),
          { x, y } = PLACES[place];
        w.builder[lift](x, y);
        expect(w.builder.bores.length, `${lift}, ${place}`).toBe(place.endsWith('ramp') ? 1 : 2);
      }
    const w = world();
    for (const { x, y } of Object.values(PLACES)) {
      w.builder.removeRoad(x, y);
      w.builder.removeDecor(x, y);
      w.builder.removeBuilding(x, y);
      w.builder.removeSupply(x, y);
      w.builder.fillDug(x, y);
    }
    expect(w.builder.bores).toHaveLength(2);
  });
});
