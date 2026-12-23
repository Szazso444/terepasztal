import { Graphics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tileToWorld } from '../engine/iso';
import { Terrain } from '../world/tiles';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { townBalance } from '../ui/townRates';
import {
  OverviewRenderer,
  balanceChips,
  overviewBalance,
  settleLabels,
  type OverviewSource,
  type OverviewStation,
  type OverviewTown,
  type OverviewTrain,
  type OverviewView,
} from './overviewRenderer';

describe('a town on the overview', () => {
  it('lists its net per good, worst first, at most 3', () => {
    const made = { wood: 10, stone: 4, coal: 2, water: 40, wheat: 6 };
    const used = { wood: 4, stone: 14, coal: 3, water: 10, wheat: 6, food: 8 };
    const rows = overviewBalance(townBalance(made, used));
    expect(rows).toEqual([
      { id: 'stone', net: -10 },
      { id: 'food', net: -8 },
      { id: 'coal', net: -1 },
    ]);
  });

  it('keeps a short list whole, and an empty one empty', () => {
    expect(overviewBalance(townBalance({ wood: 5 }, {}))).toEqual([{ id: 'wood', net: 5 }]);
    expect(overviewBalance([])).toEqual([]);
  });

  it('prints the net the way the town panel does: each side rounded first', () => {
    // 1.4 against 1.6 is -1 in the panel (1 - 2), not the -0.2 that rounds to nothing
    const rows = townBalance({ wood: 1.4 }, { wood: 1.6 });
    expect(overviewBalance(rows)).toEqual([{ id: 'wood', net: -1 }]);
  });
});

describe('the balance chips of a town', () => {
  const balance = [
    { id: 'stone', net: -10 },
    { id: 'coal', net: 0 },
    { id: 'wood', net: 6 },
  ];

  it('show every good with a signed number, toned by its sign', () => {
    expect(balanceChips(balance)).toEqual([
      { id: 'stone', text: '-10', tone: 'bad' },
      { id: 'coal', text: '0', tone: 'dim' },
      { id: 'wood', text: '+6', tone: 'good' },
    ]);
  });

  it('are none for a town with no balance', () => {
    expect(balanceChips([])).toEqual([]);
  });
});

describe('labels settling around the name and chips of a town', () => {
  const chips = { x: 100, y: 50, w: 60, h: 17 };

  it('leave a label clear of the chips where it is', () => {
    expect(settleLabels([chips], [{ x: 300, y: 55, w: 70, h: 12 }])).toEqual([55]);
    expect(settleLabels([chips], [{ x: 100, y: 80, w: 70, h: 12 }])).toEqual([80]);
  });

  it('drop a station label that lies on the chips to just below them', () => {
    // Csertelek's chips over "Narrow Depot": the label starts on the chips and ends below them
    expect(settleLabels([chips], [{ x: 110, y: 55, w: 70, h: 12 }])).toEqual([67]);
  });

  it('still keep the labels clear of one another', () => {
    const [a, b] = settleLabels(
      [chips],
      [
        { x: 110, y: 55, w: 70, h: 12 },
        { x: 112, y: 56, w: 70, h: 12 },
      ],
    );
    expect(a).toBe(67);
    expect(b).toBe(79);
  });

  it('do nothing for labels that were clear to begin with', () => {
    expect(
      settleLabels(
        [],
        [
          { x: 0, y: 0, w: 10, h: 10 },
          { x: 50, y: 0, w: 10, h: 10 },
        ],
      ),
    ).toEqual([0, 0]);
  });
});

describe('the overview redrawing its shapes', () => {
  const W = 16;
  /** the far view of the whole map, standing still */
  const VIEW: OverviewView = { zoom: 0.5, x: 0, y: 0, farness: 1 };
  const world = () => {
    const track = [
      { x: 1, y: 1, links: [[0, 2]] as [number, number][] },
      { x: 2, y: 1, links: [[0, 2]] as [number, number][] },
    ];
    let version = 1;
    const stations: OverviewStation[] = [{ id: 1, x: 3, y: 3, name: 'A', level: 1 }];
    const trains: OverviewTrain[] = [{ id: 1, x: 13, y: 2, name: 'T', tone: 'good' }];
    const towns: OverviewTown[] = [
      {
        id: 1,
        station: 9,
        x: 8,
        y: 8,
        radius: 3,
        name: 'Town',
        color: 0xff0000,
        founded: true,
        population: 10,
        rank: 'Village',
        balance: [],
      },
    ];
    const source: OverviewSource = {
      trackTiles: () => track,
      trackVersion: () => version,
      stations: () => stations,
      trains: () => trains,
      markers: () => [],
      towns: () => towns,
      money: () => 100,
    };
    const map = emptyMap(7, W, W, Terrain.Grass);
    const regions = new RegionState(map, 9);
    const r = new OverviewRenderer(map, regions, source, {
      ground: tileToWorld,
      rail: tileToWorld,
    });
    const lay = () => {
      track.push({ x: 3, y: 1, links: [[0, 2]] });
      version++;
    };
    return { r, lay, trains, towns };
  };
  let clears: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    // a canvas that measures every text as the same box, so labels lay out without a DOM
    const ctx = {
      fillRect() {},
      measureText: () => ({
        width: 40,
        actualBoundingBoxAscent: 8,
        actualBoundingBoxDescent: 2,
        fontBoundingBoxAscent: 8,
        fontBoundingBoxDescent: 2,
      }),
      getImageData: () => ({ data: new Uint8ClampedArray(4 * 64 * 64) }),
    };
    // a sign's picture that never finishes loading
    vi.stubGlobal(
      'Image',
      class {
        decode = () => new Promise(() => {});
      },
    );
    vi.stubGlobal('CanvasRenderingContext2D', class {});
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
    });
    clears = vi.spyOn(Graphics.prototype, 'clear');
  });
  afterEach(() => {
    clears.mockRestore();
    vi.unstubAllGlobals();
  });

  it('draws nothing again for a second frame with the same inputs', () => {
    const { r } = world();
    r.refresh(VIEW);
    clears.mockClear();
    r.refresh(VIEW);
    expect(clears).not.toHaveBeenCalled();
  });

  it('draws again the shape whose input changed, and only that one', () => {
    const { r, lay, towns } = world();
    r.refresh(VIEW);
    clears.mockClear();
    lay();
    r.refresh(VIEW);
    expect(clears).toHaveBeenCalledTimes(2); // the rails: their dark casing and the line on it
    clears.mockClear();
    towns[0].radius = 4;
    r.refresh(VIEW);
    expect(clears).toHaveBeenCalledTimes(1);
  });

  it('keeps a moving train drawn: it moves its node, not its shape', () => {
    const { r, trains } = world();
    r.refresh(VIEW);
    clears.mockClear();
    trains[0].y = 3;
    r.refresh(VIEW);
    expect(clears).not.toHaveBeenCalled();
  });

  it('takes the wash off a chunk the pointer left while the borders were drawn again', () => {
    const { r } = world();
    const wash = (r as unknown as { hoverG: Graphics }).hoverG;
    r.refresh(VIEW);
    r.hoverChunk = 0;
    r.refresh(VIEW);
    expect(wash.context.instructions.length).toBeGreaterThan(0);
    r.hoverChunk = -1;
    r.refresh({ ...VIEW, zoom: VIEW.zoom * 2 });
    expect(wash.context.instructions).toHaveLength(0);
  });
});
