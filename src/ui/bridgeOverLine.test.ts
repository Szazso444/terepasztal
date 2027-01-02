// The Bridge tool dragged across a guideway or a tube that stands already: one drag lays the
// platforms and the rail, with the crossing piece, as a rail drag does.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Commands } from '../sim/commands';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { STR } from '../strings';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { NO_LEVEL } from '../world/elevation';
import { Terrain } from '../world/tiles';
import { checkBridgeDrag } from './autoCrossing';
import { bridgeDrag, bridgePieces } from './bridgeDrag';
import { bridgeGhostTiles, dragDecks, texturedBridge } from './placedPicture';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 48,
  AT = 24;
const LINE = [AT - 1, AT, AT + 1].map((y) => ({ x: AT, y, rot: 0 as const }));

/** Water in the column the drag runs down, `upper` standing along AT from `from` to `to`. */
function world(upper: 'maglev' | 'hyperloop', from = 12, to = 36) {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  w.map.terrain[AT * SIZE + AT] = Terrain.Water;
  w.builder.free = true;
  for (let x = from; x <= to; x++)
    expect(w.builder.placeTrack(x, AT, { kind: 'straight', cls: upper }, 1)).toBe(true);
  const depot = station(w, 'depot', 4, 4),
    store = w.stores.byKey(`st:${depot.id}`)!;
  for (const good of ['wood', 'stone', 'iron', 'electronics']) store.amounts.set(good, 500);
  w.builder.free = false;
  w.economy.tier = 5;
  w.regions.unlocked.forEach((_, i) => w.regions.own(i));
  const held = () => Object.fromEntries(store.held());
  return { ...w, held };
}
/** What a drag along `line` lays, as the Bridge tool asks for it. */
const drag = (w: SimWorld, line = LINE) =>
  checkBridgeDrag(w.builder, bridgePieces(bridgeDrag(w.builder, line), 'bridge_stone'));
const stands = (w: SimWorld) =>
  JSON.stringify([
    [...w.track.pieces].sort((a, b) => a[0] - b[0]).map(([k, p]) => [k, p.kind, p.cls, p.cls2]),
    [...w.builder.buildings.values()].map((b) => [b.id, b.x, b.y]),
  ]);

describe.each(['maglev', 'hyperloop'] as const)('a bridge drag across a standing %s', (upper) => {
  it('lays platform, rail and crossing in one step, at the price shown, and takes it back', () => {
    const w = world(upper),
      before = stands(w),
      had = w.held();
    const { check, pieces } = drag(w);
    expect(check.reason).toBeUndefined();
    const decks = dragDecks(bridgeDrag(w.builder, LINE), 'bridge_stone'),
      ghost = bridgeGhostTiles(w.builder, decks, pieces);
    expect(decks.some((d) => d.y === AT)).toBe(true);
    // nothing is laid by looking
    expect(stands(w)).toBe(before);
    const commands = new Commands(w);
    expect(commands.act(() => w.builder.placeLine(pieces))).toBe(true);
    expect(w.track.get(AT, AT)).toMatchObject({ kind: 'crossing', cls: upper, cls2: 'branch' });
    expect(w.builder.overpasses().decks.has(AT * SIZE + AT)).toBe(true);
    decks.forEach((t, i) =>
      expect(ghost[i], `${t.y}`).toEqual(texturedBridge(w.builder, w.builder.buildingAt(AT, t.y)!)),
    );
    // the price shown, less what the straight it replaced gives back
    const after = w.held();
    let spent = 0;
    for (const [good, n] of Object.entries(check.cost)) {
      spent += had[good] - after[good];
      expect(had[good] - after[good], good).toBeGreaterThanOrEqual(0);
      expect(had[good] - after[good], good).toBeLessThanOrEqual(n);
    }
    expect(spent).toBeGreaterThan(0);
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(stands(w)).toBe(before);
    expect(w.held()).toEqual(had);
    expect(commands.history.redo()).toEqual({ ok: true });
    expect(w.held()).toEqual(after);
  });

  it('where no line may pass over another, lays nothing and says why', () => {
    // a station beside the crossing: its platform is the tile the two would cross on
    const w = world(upper);
    w.builder.free = true;
    station(w, 'station', AT, AT + 1);
    w.builder.free = false;
    const line = LINE.slice(0, 2);
    const { check, pieces } = drag(w, line);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain(STR.build.crossStation);
    const before = stands(w);
    expect(w.builder.placeLine(pieces)).toBe(false);
    expect(stands(w)).toBe(before);
  });
});
