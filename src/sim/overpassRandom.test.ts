// Random legal building with every line, roads, water, depots, switches and wires: whatever the
// builder lets stand has room, nothing that has risen comes down, nothing accepted takes turns, and
// the wires clear what is overhead.
import { beforeEach, expect, it, vi } from 'vitest';
import { Dir, DIR_DX, DIR_DY } from '../engine/iso';
import type { Rng } from '../engine/rng';
import { forAll, shrinkArray } from '../testing/property';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { clearance } from '../world/clearance';
import { levelAt, NO_LEVEL } from '../world/elevation';
import { passingOver, type Overpasses } from '../world/overpass';
import { baseLevel, railLevel, railProfile } from '../world/railProfile';
import { Terrain } from '../world/tiles';
import { TRACK_ITEMS, type TrackGraph, type TrackItem } from '../world/track';
import { powerLinks, powerNodes, type PowerNode } from './power';
import { DEFAULT_RULES, rules } from './rules';
import { depotTrackTiles } from './stations';
import { tubeLive } from './tube';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 40;
const ITEMS = TRACK_ITEMS.filter((i) =>
  ['narrow', 'branch', 'maglev', 'hyperloop'].includes(i.cls),
);
const straights = ITEMS.filter((i) => i.kind === 'straight');
const DECOR = ['power_line', 'power_line', 'pylon', 'signal'];

type Op =
  | { do: 'run'; x: number; y: number; item: TrackItem; rot: number; length: number }
  | { do: 'piece'; x: number; y: number; item: TrackItem; rot: number }
  | { do: 'road'; x: number; y: number; rot: number; length: number }
  | { do: 'decor'; x: number; y: number; id: string }
  | { do: 'station'; x: number; y: number; id: string; rot: number }
  | { do: 'works'; x: number; y: number; id: string }
  | { do: 'raise' }
  | { do: 'lift'; x: number; y: number }
  | { do: 'takeAway'; x: number; y: number };

function generate(rng: Rng) {
  const at = () => ({ x: rng.int(6, 26), y: rng.int(6, 26) });
  const op = (): Op => {
    const rot = rng.int(0, 3),
      roll = rng.next();
    if (roll < 0.5)
      return {
        do: 'run',
        ...at(),
        item: rng.pick(straights),
        rot: rot % 2,
        length: rng.int(3, 18),
      };
    if (roll < 0.72) return { do: 'piece', ...at(), item: rng.pick(ITEMS), rot };
    if (roll < 0.82) return { do: 'road', ...at(), rot: rot % 2, length: rng.int(1, 8) };
    if (roll < 0.9) return { do: 'decor', ...at(), id: rng.pick(DECOR) };
    if (roll < 0.95)
      return {
        do: 'station',
        ...at(),
        id: rng.pick(['depot', 'maglev_depot', 'tube_terminal']),
        rot,
      };
    if (roll < 0.96) return { do: 'raise' };
    if (roll < 0.975) return { do: 'lift', ...at() };
    if (roll < 0.99) return { do: 'takeAway', ...at() };
    return { do: 'works', ...at(), id: rng.pick(['substation', 'bridge_stone']) };
  };
  return {
    ground: Array.from({ length: rng.int(0, 3) }, () => at()),
    water: Array.from({ length: rng.int(0, 6) }, () => ({ ...at(), size: rng.int(1, 4) })),
    ops: Array.from({ length: rng.int(15, 40) }, op),
  };
}

function perform(w: SimWorld, o: Op) {
  const b = w.builder;
  if (o.do === 'run' || o.do === 'road') {
    for (let i = 0; i < o.length; i++) {
      const x = o.x + (o.rot ? i : 0),
        y = o.y + (o.rot ? 0 : i);
      // a run goes over what it meets with the crossing piece, as a drag lays it
      if (o.do === 'road') b.placeRoad(x, y);
      else if (!b.placeTrack(x, y, o.item, o.rot)) {
        const under = w.track.get(x, y);
        const over = ITEMS.find(
          (c) => c.kind === 'crossing' && c.cls === o.item.cls && c.cls2 === under?.cls,
        );
        if (under?.kind === 'straight' && under.rot % 2 !== o.rot && over)
          b.placeTrack(x, y, over, o.rot);
      }
    }
  } else if (o.do === 'raise') {
    // every platform there is, one height
    for (const d of [...b.buildings.values()]) b.raiseSpan(d.x, d.y);
  } else if (o.do === 'lift') {
    // the player lifts a short stretch of whatever lies there
    for (let i = 0; i < 4; i++) b.demolishTrack(o.x + i, o.y);
  } else if (o.do === 'takeAway') {
    // whatever of the other kinds stands near: a station, decor, a road, a platform, a deck's height
    const near = (t: { x: number; y: number }) => Math.abs(t.x - o.x) + Math.abs(t.y - o.y) < 8;
    const station = b.stations.find(near);
    if (station) b.removeStation(station);
    for (const d of [...b.decor.values()].filter(near).slice(0, 2)) b.removeDecor(d.x, d.y);
    for (const r of b.roads.list().filter(near).slice(0, 2)) b.removeRoad(r.x, r.y);
    for (const d of [...b.buildings.values()].filter(near)) {
      b.lowerSpan(d.x, d.y);
      b.removeBuilding(d.x, d.y);
    }
  } else if (o.do === 'piece') b.placeTrack(o.x, o.y, o.item, o.rot);
  else if (o.do === 'decor') b.placeDecor(o.x, o.y, o.id, 0);
  else if (o.do === 'station') b.placeStation(o.x, o.y, o.id, o.rot);
  else b.placeBuilding(o.x, o.y, o.id);
}

/** What is wrong with the world as it stands, or ''. */
function broken(w: SimWorld, stood: Set<number>): string {
  const plan = w.builder.overpasses(),
    road = (x: number, y: number) => w.builder.roads.has(x, y),
    bridge = (x: number, y: number) => !!w.builder.bridgeAt(x, y);
  for (const k of stood) {
    // a piece laid over a passage takes it away; one that stands must stay up
    if (!passingOver(w.track.pieces.get(k), road(k % SIZE, Math.floor(k / SIZE)))) stood.delete(k);
    else if (!plan.decks.has(k)) return `the passage at ${k} came down`;
  }
  // no pole stands up through a tube or a raised guideway
  for (const [k, d] of w.builder.decor)
    if (d.id === 'power_line' && (w.track.pieces.get(k)?.cls === 'hyperloop' || plan.raised.has(k)))
      return `a pole under a line at ${d.x},${d.y}`;
  // every tube a terminal stands on carries its current, the whole straight stretch
  for (const s of w.builder.stations)
    if (s.def.gauge === 'hyperloop')
      for (const t of depotTrackTiles(s.def, s.x, s.y, s.rot))
        for (const d of s.rot % 2 ? [Dir.N, Dir.S] : [Dir.W, Dir.E]) {
          let { x, y } = t;
          while (w.track.get(x, y)?.cls === 'hyperloop' && w.track.opensTo(x, y, d)) {
            if (!tubeLive(w.track, w.builder.stations, x, y, () => true))
              return `no current in the tube at ${x},${y}`;
            if (!w.track.connected(x, y, d)) break;
            x += DIR_DX[d];
            y += DIR_DY[d];
          }
        }
  let beds: ReturnType<typeof railProfile> | undefined;
  for (const [k, p] of w.track.pieces) {
    const x = k % SIZE,
      y = Math.floor(k / SIZE),
      pass = passingOver(p, road(x, y));
    if (!pass) continue;
    if (!plan.decks.has(k)) return `${x},${y} was taken on the level`;
    stood.add(k);
    beds ??= railProfile(
      w.map,
      w.track,
      bridge,
      w.builder.underground,
      (bx, by) => w.builder.bridgeAt(bx, by)?.deck,
      plan,
    );
    const along = (d: Dir) => d === Dir.E || d === Dir.W,
      upper = along(p.links[pass.link][0]),
      of = (alongX: boolean) => {
        const bed = beds!.get(k),
          one = bed && ((bed.axis === 'x') === alongX ? bed : bed.cross);
        return one ? railLevel(one, alongX ? x : y) : levelAt(w.map, x, y);
      },
      below =
        pass.lower === 'road'
          ? bridge(x, y)
            ? baseLevel(w.map, w.track, x, y, upper ? 'x' : 'y', bridge)
            : levelAt(w.map, x, y)
          : of(!upper),
      room = clearance(pass.line, of(upper), pass.lower, below);
    if (!(room > 0)) return `${x},${y}: ${pass.line} over ${pass.lower} has ${room}`;
  }
  return '';
}

/** Whether the builder would refuse the wires as they hang now. */
function wires(w: SimWorld): string | null {
  const nodes = powerNodes(
      w.builder.decor.values(),
      [...w.builder.buildings.values()].map((b) => ({ ...b, work: undefined })),
    ),
    links = powerLinks(nodes).map(([a, b]): [PowerNode, PowerNode] => [nodes[a], nodes[b]]),
    rule = w.builder as unknown as {
      wiresRefusal(t: TrackGraph, p: Overpasses, l: [PowerNode, PowerNode][]): string | null;
    };
  return rule.wiresRefusal(w.track, w.builder.overpasses(), links);
}

it('lets nothing stand without room, bring nothing down and take nothing on the level', () => {
  let passages = 0;
  forAll(
    generate,
    (c) => {
      const w = simWorld({ terrain: 'grass', size: SIZE });
      w.builder.free = true;
      const ground = (w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL));
      for (const g of c.ground)
        for (let y = g.y; y < SIZE - 2; y++)
          for (let x = g.x; x < SIZE - 2; x++) ground[y * SIZE + x] = 1;
      for (const p of c.water)
        for (let y = p.y; y < p.y + p.size; y++)
          for (let x = p.x; x < p.x + p.size; x++) {
            w.map.terrain[y * SIZE + x] = Terrain.Water;
            // some of the water is bridged before anything is laid over it
            if ((x + y) % 3 === 0) w.builder.placeBuilding(x, y, 'bridge_stone');
          }
      const stood = new Set<number>();
      for (const [i, o] of c.ops.entries()) {
        perform(w, o);
        const why = broken(w, stood) || wires(w);
        expect(why || '', `after op ${i} ${JSON.stringify(o)}`).toBe('');
      }
      passages += stood.size;
    },
    {
      seeds: Array.from({ length: 500 }, (_, i) => i + 1),
      shrink: function* (c) {
        for (const ops of shrinkArray(c.ops)) yield { ...c, ops };
        for (const water of shrinkArray(c.water)) yield { ...c, water };
        for (const ground of shrinkArray(c.ground)) yield { ...c, ground };
      },
    },
  );
  expect(passages).toBeGreaterThan(500);
}, 600_000);
