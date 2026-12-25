// A second reference player: it does only what the game tells it. It follows the starter steps
// (track, a farm, the first train), takes a goal `nextGoals` offers, and every ten game seconds
// does the one thing the goal card says for the step in the way or for the scarcest good, then
// builds and sends when the card says it is ready. What comes of nothing it is told is a fault of
// the advice, and it is logged (`LoopLog`).
//
// What it decides itself, as the card leaves it to the player: where a station, works or depot
// stands, where track runs, and, when the game warns that two trains cannot pass, the passing loop
// the guide describes (a switch, a straight stretch, a switch).

import { LoopPlayer, type LoopOptions } from './trainLoopPlayer';
import { nextGoals, suggestTrain } from '../sim/suggestTrain';
import { goalSteps } from '../sim/goalSteps';
import { TrainLoop } from '../sim/trainLoop';
import { saleForMoney, type Fix, type SupplyAdvice } from '../sim/supplyAdvice';
import { goalPlan, sendDepot, stationPrice, type Blocker, type TrainGoal } from '../sim/trainGoal';
import { stepBlocker } from '../ui/goalCardView';
import { firstLineStops } from '../ui/depotView';
import { depotSpot, goalStop, stopAt } from '../sim/stopSpots';
import { craftTier } from '../gacha/crafting';
import { itemKind } from '../gacha/items';
import { STATION_DEFS, stationDef, stationGates, type Station } from '../sim/stations';
import { depotSiteBlocked, grantDepot } from '../sim/startDepot';
import { content } from '../data/content';
import { pieceCost, pieceLinks, type TrackItem, type TrackKind } from '../world/track';
import { DIRS, DIR_DX, DIR_DY, opposite, Dir } from '../engine/iso';

interface Tile {
  x: number;
  y: number;
}
const k = (t: Tile) => t.y * 100000 + t.x;
const dirOf = (a: Tile, b: Tile) =>
  DIRS.find((d) => DIR_DX[d] === b.x - a.x && DIR_DY[d] === b.y - a.y)!;
const step = (t: Tile, d: Dir): Tile => ({ x: t.x + DIR_DX[d], y: t.y + DIR_DY[d] });
const BLOCKERS: Blocker['kind'][] = [
  'mixed',
  'recipe',
  'age',
  'depot',
  'gate',
  'room',
  'stop',
  'heavy',
];
/** tiles of the straight stretch of a passing loop, between its switches */
const LOOP = 5;
/** money the player does not spend at the market */
const RESERVE = 500;
/** A purchase up to this price is made out of the reserve, as long as as much again is left. */
const SMALL_BUY = 150;
/** game seconds after the goal is gone before the card offers the next trains */
const OFFER_AFTER = 12;

export interface Line {
  depot: Station;
  gate: Tile;
  cls: 'narrow' | 'branch';
  /** the laid tiles past the gate, in order */
  tiles: Tile[];
  loops: number;
}

export interface Sent {
  minute: number;
  /** model ids built for it; empty when it was all free stock */
  built: string[];
  engines: number;
  wagons: number;
  why: 'starter' | 'haul' | 'goal';
}
export interface Episode {
  key: string;
  from: number;
  minutes: number;
  /** what came of doing it, the last time */
  did: string;
}
export interface LoopLog {
  sent: Sent[];
  /** everything the card said, merged while it said the same */
  said: Episode[];
  /** what was done: placed, laid, drawn, bought */
  acts: string[];
}

export interface ObedientOptions extends LoopOptions {
  /** take the bigger goal when two are offered */
  big?: boolean;
}

export class ObedientPlayer extends LoopPlayer {
  readonly loop: TrainLoop;
  readonly log: LoopLog = { sent: [], said: [], acts: [] };
  protected readonly own: Line[] = [];
  private free0 = 0;
  private readonly big: boolean;

  constructor(opts: ObedientOptions) {
    super({ ...opts, bare: true });
    this.big = !!opts.big;
    this.turnSeconds = 10;
    const w = this.w;
    this.loop = new TrainLoop(w, () => w.clock.time);
    this.step.hooks.worksRest = (b, store) => this.loop.keepsBack(b, store);
  }

  private gaveUp = -10;
  private now() {
    return Math.round(this.minute * 10) / 10;
  }
  private act(text: string) {
    this.log.acts.push(`${this.now()} ${text}`);
  }
  private say(key: string, did: string) {
    const last = this.log.said[this.log.said.length - 1];
    if (last && last.key === key) {
      last.minutes = Math.round((this.minute - last.from) * 10) / 10;
      last.did = did;
      // nobody waits for one train for ever: after six minutes the player asks for another offer
      if (last.minutes >= 6 && this.loop.goal && this.minute - this.gaveUp > 6) {
        this.gaveUp = this.minute;
        this.act('put the goal down');
        this.loop.setGoal(null);
      }
    } else this.log.said.push({ key, from: this.now(), minutes: 0, did });
  }

  // ------------------------------------------------------------------ track
  private gatesLeft(depot: Station) {
    return depot.gateTiles().filter((g) => !this.own.some((l) => k(l.gate) === k(g)));
  }
  private outward(depot: Station, g: Tile) {
    return DIRS.find((d) => depot.covers(g.x - DIR_DX[d], g.y - DIR_DY[d]))!;
  }
  private put(t: Tile, kind: TrackKind, cls: 'narrow' | 'branch', links: Dir[][]) {
    const item = { kind, cls, cls2: cls } as TrackItem;
    const rot = [0, 1, 2, 3].find((r) => {
      const has = pieceLinks(kind, r);
      return links.every((w) => has.some((l) => w.every((d) => l.includes(d))));
    });
    if (rot === undefined) return false;
    const was = this.w.track.get(t.x, t.y);
    const old = was && { kind: was.kind, cls: was.cls, cls2: was.cls2, rot: was.rot };
    if (was) {
      // a one-tile piece goes over another; a wide one needs the tile clear, and is not begun
      // without the material to put the old piece back
      if (this.w.builder.placeTrack(t.x, t.y, item, rot)) return true;
      const price = { ...pieceCost(kind, cls) };
      for (const [id, v] of Object.entries(pieceCost(was.kind, was.cls)))
        price[id] = (price[id] ?? 0) + 2 * v;
      if (cls === 'narrow' || kind !== 'curve' || !this.bank.canAfford(price)) return false;
      this.w.builder.removeTrack(t.x, t.y);
    }
    if (this.w.builder.placeTrack(t.x, t.y, item, rot)) return true;
    // what could not be changed is left as it was
    if (old) this.w.builder.placeTrack(t.x, t.y, old as TrackItem, old.rot);
    return false;
  }
  private lay3(p: Tile, t: Tile, n: Tile, cls: 'narrow' | 'branch') {
    const kind = p.x === n.x || p.y === n.y ? 'straight' : 'curve';
    return this.put(t, kind, cls, [[dirOf(t, p), dirOf(t, n)]]);
  }

  /** Lay `tiles` after what the line has; the last one runs on straight. */
  private grow(line: Line, tiles: Tile[]) {
    if (!tiles.length) return 0;
    const all = [line.gate, ...line.tiles, ...tiles];
    let laid = 0;
    // the line's old end turns toward the new tiles
    for (let i = Math.max(1, line.tiles.length); i < all.length; i++) {
      const p = all[i - 1];
      const t = all[i];
      const n = all[i + 1] ?? { x: 2 * t.x - p.x, y: 2 * t.y - p.y };
      if (!this.lay3(p, t, n, line.cls)) break;
      if (i > line.tiles.length) {
        line.tiles.push(t);
        this.railSet.add(k(t));
        laid++;
      }
    }
    return laid;
  }

  /** Straight on from the line's end (or gate), up to `n` tiles of free ground. */
  private straightOn(line: Line, n: number) {
    const all = [line.gate, ...line.tiles];
    const end = all[all.length - 1];
    const d = line.tiles.length
      ? dirOf(all[all.length - 2], end)
      : this.outward(line.depot, line.gate);
    const out: Tile[] = [];
    let t = end;
    while (out.length < n) {
      t = step(t, d);
      if (!this.free(t.x, t.y)) break;
      out.push(t);
    }
    return this.grow(line, out);
  }

  private newLine(depot: Station, gate: Tile): Line {
    const cls = depot.def.gauge === 'narrow' ? 'narrow' : 'branch';
    const line: Line = { depot, gate, cls, tiles: [], loops: 0 };
    // the gate's own straight is there already
    this.own.push(line);
    this.railSet.add(k(gate));
    return line;
  }

  /** Run the line on to beside `site`. */
  protected toward(line: Line, site: Tile) {
    if (line.cls !== 'narrow') return this.straightOn(line, 6) > 0;
    const all = [line.gate, ...line.tiles];
    const end = all[all.length - 1];
    const d = line.tiles.length
      ? dirOf(all[all.length - 2], end)
      : this.outward(line.depot, line.gate);
    let from = end;
    if (!line.tiles.length) {
      from = step(line.gate, d);
      if (!this.free(from.x, from.y)) return false;
      this.grow(line, [from]);
      if (!line.tiles.length) return false;
    }
    const beside = (x: number, y: number) => Math.abs(x - site.x) + Math.abs(y - site.y) === 1;
    if (beside(from.x, from.y)) return true;
    const blocked = new Set([k(site)]);
    const leg = this.route(from, d, beside, blocked);
    // nobody runs a narrow line round half the start land
    if (!leg || leg.tiles.length > 45) return false;
    this.grow(line, leg.tiles.slice(1));
    return beside(line.tiles.at(-1)!.x, line.tiles.at(-1)!.y);
  }

  /** Run the line on to a straight with room beside it: the nearest one the ground has. */
  private stretch(line: Line, n: number): boolean {
    const all = [line.gate, ...line.tiles];
    if (all.length < 2) return false;
    const end = all[all.length - 1];
    const fwd = dirOf(all[all.length - 2], end);
    const clear = (v: Tile) => this.free(v.x, v.y);
    const spots = this.tiles()
      .map((t) => ({ t, d: Math.abs(t.x - end.x) + Math.abs(t.y - end.y) }))
      .filter((p) => p.d >= 1 && p.d <= 14)
      .sort((a, b) => a.d - b.d);
    let tries = 0;
    for (const { t: from } of spots)
      for (const d of DIRS) {
        if ((DIR_DX[d] === 0) === (DIR_DY[d] === 0)) continue;
        const run: Tile[] = [from];
        while (run.length < n) run.push(step(run[run.length - 1], d));
        const sided = DIRS.some(
          (s) =>
            (DIR_DX[s] === 0) !== (DIR_DY[s] === 0) &&
            s !== d &&
            s !== opposite(d) &&
            run.every((v) => clear(step(v, s))),
        );
        if (!sided || !run.every(clear)) continue;
        if (++tries > 40) return false;
        const blocked = new Set(run.slice(1).map(k));
        const before = step(from, opposite(d));
        const leg = this.route(
          end,
          fwd,
          (x, y, h) => x === from.x && y === from.y && h === d,
          blocked,
        );
        if (!leg || !clear(before)) continue;
        const tiles = [...leg.tiles.slice(1), ...run.slice(1)];
        return this.grow(line, tiles) === tiles.length;
      }
    return false;
  }

  /**
   * Buy what a few pieces of track lack, at the trade desk: the card names no price for them, and
   * a player with money does not leave a line unlaid for a handful of iron.
   */
  private pay(pieces: [TrackKind, number][], cls: 'narrow' | 'branch'): boolean {
    const cost: Record<string, number> = {};
    for (const [kind, n] of pieces)
      for (const [id, v] of Object.entries(pieceCost(kind, cls)))
        cost[id] = (cost[id] ?? 0) + v * n;
    for (const [id, v] of Object.entries(cost)) {
      const lack = Math.ceil(v - this.bank.get(id));
      if (lack > 0 && !this.purchase(id, lack)) return false;
    }
    return true;
  }

  /**
   * The game warned that the trains cannot pass: the passing loop it offers. Where it offers none
   * for want of a straight, the line is run on to a stretch that has room.
   */
  protected unjam(goal: TrainGoal): string {
    let offer = this.loop.passingLoop(goal);
    if ('reason' in offer && offer.reason === 'noStraight') {
      const depot = sendDepot(goal, this.w);
      const gate =
        depot &&
        (this.w.fleet.previewModels(goal.locos, goal.wagons, [], depot.id, 'schedule').gate ??
          this.w.fleet.lines(depot)[0]?.gate);
      const line = this.own.find((l) => gate && k(l.gate) === k(gate));
      if (line && this.pay([['straight', LOOP + 14]], line.cls) && this.stretch(line, LOOP + 4))
        offer = this.loop.passingLoop(goal);
    }
    // no loop to be had: the card's trains cannot run, so the goal is put down for another
    if ('reason' in offer) {
      this.loop.setGoal(null);
      return `no passing loop: ${offer.reason}`;
    }
    if (!offer.affordable) {
      for (const [id, v] of Object.entries(offer.cost)) {
        const lack = Math.ceil(v - this.bank.get(id));
        if (lack > 0 && !this.purchase(id, lack)) return 'no money for a passing loop';
      }
    }
    const laid = this.loop.layLoop(goal);
    if ('reason' in laid || !laid.affordable) return 'cannot lay the passing loop';
    this.act(`passing loop at ${laid.at.x},${laid.at.y}`);
    return 'laid a passing loop';
  }

  /** Buy at the trade desk, never the last of the money. */
  private purchase(id: string, units: number, keep = RESERVE): boolean {
    const cost = units * this.w.trade.spotQuote(id).buy;
    if (this.w.economy.money - cost < keep || !this.w.economy.spend(cost, 'purchase')) return false;
    this.bank.add(id, units);
    this.act(`buy ${units} ${id}`);
    return true;
  }

  // ------------------------------------------------------------------ placing
  private tryStation(id: string, t: Tile) {
    const b = this.w.builder;
    if (!this.standsOn(t, id)) return false;
    // the number at the pointer says it: nobody puts down a yard that makes next to nothing
    if (stationDef(id).terrain && this.factor(t, id) < 0.25) return false;
    for (const rot of [0, 1, 2, 3]) {
      if (!b.checkStation(t.x, t.y, id, rot).ok) continue;
      const s = b.placeStation(t.x, t.y, id, rot);
      if (!s) return false;
      if (!b.platformTiles(s).length) {
        b.removeStation(s);
        continue;
      }
      if (id === 'warehouse') this.warehouse = s;
      this.note(id);
      this.act(`placed ${id} at ${t.x},${t.y}`);
      return true;
    }
    return false;
  }

  /** Lines a new yard of `good` may go on: a free gate first, then where a train can take it. */
  private linesFor(depot: Station, good: string): Line[] {
    const takes = (l: Line) =>
      this.w.fleet.trains.some(
        (t) =>
          t.wagons.some((w) => w.def.accepts?.includes(good)) &&
          t.schedule.some((s) => {
            const st = this.w.builder.stationById(s.stationId);
            return (
              !!st &&
              this.w.builder.platformTiles(st).some((p) => l.tiles.some((r) => k(r) === k(p)))
            );
          }),
      );
    const lines = this.own
      .filter((l) => l.depot === depot)
      .sort((a, b) => Number(takes(b)) - Number(takes(a)) || a.tiles.length - b.tiles.length);
    const gate = this.gatesLeft(depot)[0];
    return gate ? [this.newLine(depot, gate), ...lines] : lines;
  }

  /**
   * A yard where the ground is good, as a player does who sees the yield before placing: the best
   * few sites not far off, the line run to the first of them it reaches.
   */
  private placeYard(depot: Station, id: string): string {
    // what the build menu asks for, not a free placement
    const why = this.cannotPay(id);
    if (why) return why;
    const good = stationDef(id).produces[0].cargo;
    const dist = (t: Tile) => Math.abs(t.x - depot.x) + Math.abs(t.y - depot.y);
    const score = (t: Tile) => this.factor(t, id) - 0.012 * dist(t);
    const sites = this.tiles()
      .filter((t) => dist(t) > 5 && dist(t) < 40 && this.standsOn(t, id))
      .map((t) => ({ t, s: score(t) }))
      .sort((a, b) => b.s - a.s)
      // the best of each patch of ground, so that one out of reach does not stand for all
      .filter(
        (v, i, all) =>
          all.findIndex((o) => o.t.x >> 2 === v.t.x >> 2 && o.t.y >> 2 === v.t.y >> 2) === i,
      )
      .slice(0, 60);
    // only a narrow line bends to a site; a wider one is grown straight (`placeStop`)
    const lines = this.linesFor(depot, good).filter((l) => l.cls === 'narrow');
    let done = '';
    for (const { t } of sites) {
      for (const line of lines) {
        this.pay(
          [
            ['straight', 24],
            ['curve', 4],
          ],
          line.cls,
        );
        if (this.toward(line, t) && this.tryStation(id, t)) {
          done = 'laid track and placed';
          break;
        }
      }
      if (done) break;
    }
    for (const l of lines) if (!l.tiles.length) this.own.splice(this.own.indexOf(l), 1);
    return done || `no spot for ${id}`;
  }

  /**
   * A yard on the good ground the game marks, from the rails a train runs on already: beside them,
   * or at the end of a branch, as a player lays one with a switch.
   */
  private branchTo(id: string): boolean {
    const { builder, fleet } = this.w;
    const ways = this.w.fleet.trains.flatMap((t) => {
      const depot = t.depotId === null ? undefined : builder.stationById(t.depotId);
      const gate = depot && fleet.gateOfOwn(t);
      if (!depot || !gate) return [];
      const stop = stopAt(depot, id, { builder, fleet }, Math.ceil(t.length) + 3, [gate]);
      const at = stop.spots[0] ?? stop.line?.at;
      return at ? [{ stop, at, ground: this.factor(at, id) }] : [];
    });
    ways.sort((a, b) => b.ground - a.ground);
    for (const { stop, at } of ways.slice(0, 2)) {
      if (!stop.line) {
        if (stop.spots.some((v) => this.tryStation(id, v))) return true;
        continue;
      }
      for (const [good, v] of Object.entries(stop.line.cost)) {
        const lack = Math.ceil(v - this.bank.get(good));
        if (lack > 0) this.purchase(good, lack);
      }
      if (!builder.placeLine(stop.line.pieces)) continue;
      for (const t of stop.line.pieces) this.railSet.add(k(t));
      this.act(`branched off with ${stop.line.pieces.length} track`);
      if (this.tryStation(id, at)) return true;
    }
    return false;
  }

  /** A station beside the track, on the best ground; the track is run out to better ground. */
  private placeStationNear(id: string): string {
    if (stationDef(id).terrain && stationDef(id).produces.length && !stationDef(id).staple) {
      const why = this.cannotPay(id);
      if (why) return why;
      if (this.branchTo(id)) return 'laid track and placed';
      const done = this.placeYard(this.depot, id);
      if (done.endsWith('placed')) return done;
    }
    const why = this.cannotPay(id);
    if (why) return why;
    const narrow = this.own.filter((l) => l.cls === 'narrow');
    const d = this.depot;
    const score = (t: Tile) =>
      (id === 'pump' || id === 'warehouse' ? 1 : this.factor(t, id)) -
      (id === 'warehouse' ? 0.05 : 0.02) * (Math.abs(t.x - d.x) + Math.abs(t.y - d.y));
    const beside = new Map<number, Tile>();
    for (const l of this.own)
      for (const r of l.tiles)
        for (const dir of DIRS) {
          const t = step(r, dir);
          if (!this.railSet.has(k(t)) && this.standsOn(t, id)) beside.set(k(t), t);
        }
    const near = [...beside.values()].sort((a, b) => score(b) - score(a));
    // a warehouse goes beside the track there is, near the depot
    if (id === 'warehouse') for (const t of near) if (this.tryStation(id, t)) return 'placed';
    const all = this.tiles()
      .filter((t) => Math.abs(t.x - d.x) + Math.abs(t.y - d.y) > 3 && this.standsOn(t, id))
      .sort((a, b) => score(b) - score(a));
    if (!all.length && !near.length) return 'no ground for it';
    // a line of its own where a gate is free: a train of its own can then serve it
    const gate = this.gatesLeft(this.depot)[0];
    const want = all[0];
    const good = near.length && (!want || score(near[0]) >= score(want) - 0.3);
    const unserved = near.find((t) => this.lineUnserved(t));
    if (good && (!gate || (unserved && score(unserved) >= score(near[0]) - 0.3))) {
      for (const t of unserved ? [unserved, ...near] : near)
        if (this.tryStation(id, t)) return 'placed';
    }
    for (const site of all.slice(0, 3)) {
      const lines = [...narrow].sort((a, b) => a.tiles.length - b.tiles.length);
      const idle = lines.filter((l) => !this.trainOn(l));
      const line = gate ? this.newLine(this.depot, gate) : (idle[0] ?? lines[0]);
      if (!line) break;
      this.pay(
        [
          ['straight', 16],
          ['curve', 4],
        ],
        'narrow',
      );
      const reached = this.toward(line, site);
      if (reached && this.tryStation(id, site)) return 'laid track and placed';
      if (gate && !line.tiles.length) this.own.splice(this.own.indexOf(line), 1);
      if (gate) break;
    }
    for (const t of near) if (this.tryStation(id, t)) return 'placed';
    return 'no spot for it';
  }

  /** A station out of a gate that leads nowhere yet (else beside the depot's line). */
  private placeStop(depot: Station, id: string): string {
    const why = this.cannotPay(id);
    if (why) return why;
    if (stationDef(id).terrain && !stationDef(id).staple) {
      const done = this.placeYard(depot, id);
      if (done.endsWith('placed')) return done;
    }
    const gate = this.w.fleet.freeGates(depot)[0];
    if (!gate) return 'no free gate';
    const line = this.own.find((l) => k(l.gate) === k(gate)) ?? this.newLine(depot, gate);
    if (line.tiles.length > 5) {
      const near = line.tiles.slice(4).flatMap((r) => DIRS.map((dir) => step(r, dir)));
      if (near.some((t) => !this.railSet.has(k(t)) && this.tryStation(id, t))) return 'placed';
    }
    if (line.cls !== 'narrow' && line.tiles.length < 30) {
      this.pay([['straight', 30]], line.cls);
      this.straightOn(line, 30 - line.tiles.length);
    }
    // the best ground beside the line there is
    const along = line.tiles
      .flatMap((r) => DIRS.map((dir) => step(r, dir)))
      .sort((a, b) => this.factor(b, id) - this.factor(a, id));
    for (const t of along) {
      // past the gate's own room, so a train standing there leaves the gate clear
      const far = Math.abs(t.x - gate.x) + Math.abs(t.y - gate.y) > 4;
      if (far && !this.railSet.has(k(t)) && this.tryStation(id, t)) return 'placed';
    }
    const sites = this.tiles()
      .filter((t) => Math.abs(t.x - gate.x) + Math.abs(t.y - gate.y) > 5 && this.standsOn(t, id))
      .map((t) => ({
        t,
        d: Math.abs(t.x - gate.x) + Math.abs(t.y - gate.y) - 8 * this.factor(t, id),
      }))
      .sort((a, b) => a.d - b.d);
    this.pay(
      [
        ['straight', 16],
        ['curve', 4],
      ],
      'narrow',
    );
    for (const { t } of sites.slice(0, 6))
      if (this.toward(line, t) && this.tryStation(id, t)) return 'laid track and placed';
    return `no spot for ${id}`;
  }

  /** The station beside new rails at the end of one of the depot's lines. */
  private runOn(depot: Station, id: string): string {
    for (const l of this.own.filter((v) => v.depot === depot && v.tiles.length)) {
      const had = l.tiles.length;
      this.pay([['straight', 8]], l.cls);
      this.straightOn(l, 8);
      const beside = l.tiles.slice(had - 1).flatMap((v) => DIRS.map((d) => step(v, d)));
      if (beside.some((t) => !this.railSet.has(k(t)) && this.tryStation(id, t)))
        return 'ran the line on and placed';
    }
    return `no spot for ${id}`;
  }

  private trainOn(l: Line) {
    const on = new Set(l.tiles.map(k));
    return this.w.fleet.trains.some((t) =>
      t.schedule.some((s) => {
        const st = this.w.builder.stationById(s.stationId);
        return st && !st.def.depot && this.w.builder.platformTiles(st).some((p) => on.has(k(p)));
      }),
    );
  }
  private lineUnserved(t: Tile) {
    return this.own.some(
      (l) =>
        !this.trainOn(l) && l.tiles.some((r) => Math.abs(r.x - t.x) + Math.abs(r.y - t.y) === 1),
    );
  }

  private cannotPay(id: string): string | null {
    const works = content.buildings.some((b) => b.id === id);
    const dear = !works && !this.bank.canAfford(stationPrice(id, this.w.builder));
    return this.covered(id) && !dear ? null : `cannot pay for ${id}`;
  }

  private place(maker: 'station' | 'works', defId: string): string {
    if (maker === 'station') return this.placeStationNear(defId);
    const why = this.cannotPay(defId);
    if (why) return why;
    if (this.addWorks(defId)) {
      this.act(`placed ${defId}`);
      return 'placed';
    }
    const def = content.buildings.find((b) => b.id === defId)!;
    return `no spot for ${defId}${def.terrain ? ` on ${def.terrain}` : ''}`;
  }

  private placeDepot(gauge: string): string {
    const def = STATION_DEFS.find((s) => s.depot && (s.gauge ?? 'regular') === gauge)!.id;
    // where the card marks a place, there
    const at = depotSpot(this.loop, def);
    const marked = at && grantDepot(this.w.builder, def, at.x, at.y, at.rot);
    if (marked) {
      for (const g of marked.gateTiles()) this.railSet.add(k(g));
      this.act(`placed ${def} at ${at.x},${at.y}, where it was marked`);
      return 'placed';
    }
    const c = this.depot;
    const further = this.w.builder.stations.some((s) => s.def.id === def);
    const spots = this.tiles()
      .map((t) => ({ t, d: Math.max(Math.abs(t.x - c.x), Math.abs(t.y - c.y)) }))
      // a further one stands clear of the rails there are, with room for lines of its own
      .filter((p) => p.d >= 4 && (!this.own.length || this.clearOfRails(p.t, further ? 7 : 1)))
      .sort((a, b) => a.d - b.d);
    for (const sides of [2, 1])
      for (const { t } of spots)
        for (const rot of [0, 1]) {
          if (depotSiteBlocked(this.w.builder, def, t.x, t.y, rot) !== null) continue;
          const gates = stationGates(def, t.x, t.y, rot);
          // one with room for a long straight out of a gate
          const xs = gates.map((g) => g.x);
          const ys = gates.map((g) => g.y);
          const tall = Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs);
          const mid = tall
            ? (Math.max(...ys) + Math.min(...ys)) / 2
            : (Math.max(...xs) + Math.min(...xs)) / 2;
          const away = (g: Tile) =>
            tall ? (g.y < mid ? Dir.N : Dir.S) : g.x < mid ? Dir.W : Dir.E;
          const room = gates.filter((g) => this.straight(g, away(g), sides > 1 ? 9 : 16));
          // on both sides of it, where there is such ground
          const ways = new Set(room.map(away));
          if (ways.size < sides || gates.some((g) => this.railSet.has(k(g)))) continue;
          const depot = grantDepot(this.w.builder, def, t.x, t.y, rot);
          if (!depot) continue;
          for (const g of depot.gateTiles()) this.railSet.add(k(g));
          this.act(`placed ${def} at ${t.x},${t.y}`);
          return 'placed';
        }
    return 'no spot for a depot';
  }
  /** The card's one press: the track the game lays for the goal out of a gate. */
  private layOut(goal: TrainGoal, depotId: number): boolean {
    // the card names the price of the rails: what is short is bought, as for any track
    const planned = this.loop.gateLine(goal);
    if (planned && !planned.affordable)
      for (const [id, v] of Object.entries(planned.cost)) {
        const lack = Math.ceil(v - this.bank.get(id));
        if (lack > 0) this.purchase(id, lack);
      }
    const laid = this.loop.layGateLine(goal);
    if (!laid) return false;
    const depot = this.w.builder.stationById(depotId)!;
    const line = this.own.find((l) => k(l.gate) === k(laid.gate)) ?? this.newLine(depot, laid.gate);
    for (const t of laid.pieces) {
      this.railSet.add(k(t));
      if (k(t) !== k(laid.gate)) line.tiles.push({ x: t.x, y: t.y });
    }
    this.act(`laid ${laid.pieces.length} track out of a gate`);
    return true;
  }
  private clearOfRails(t: Tile, n: number) {
    for (let y = t.y - n; y <= t.y + n + 1; y++)
      for (let x = t.x - n; x <= t.x + n + 1; x++) if (this.railSet.has(k({ x, y }))) return false;
    return true;
  }
  private straight(from: Tile, d: Dir, n: number) {
    let t = from;
    for (let i = 0; i < n; i++) {
      t = step(t, d);
      if (!this.free(t.x, t.y)) return false;
    }
    return true;
  }

  private layAtGate(depotId: number, tiles: number, at?: Tile): string {
    const depot = this.w.builder.stationById(depotId)!;
    const own = at && this.own.find((l) => k(l.gate) === k(at));
    if (own) tiles = Math.max(2, tiles - own.tiles.length);
    let line = own ?? this.own.find((l) => l.depot === depot);
    if (!line) {
      const gate = this.gatesLeft(depot)
        .map((g) => ({ g, ok: this.straight(g, this.outward(depot, g), tiles) }))
        .sort((a, b) => Number(b.ok) - Number(a.ok))[0]?.g;
      if (!gate) return 'no gate left';
      line = this.newLine(depot, gate);
    }
    if (!this.pay([['straight', tiles]], line.cls)) return 'no money for track';
    const n = this.straightOn(line, tiles);
    if (n) this.act(`laid ${n} ${line.cls} track at depot ${depotId}`);
    return n ? 'laid track' : 'cannot lay track';
  }

  // ------------------------------------------------------------------ trains
  private record(built: string[], goal: TrainGoal, why: Sent['why']) {
    this.log.sent.push({
      minute: this.now(),
      built,
      engines: goal.locos.length,
      wagons: goal.wagons.length,
      why,
    });
  }

  private sendGoal(goal: TrainGoal, why: Sent['why']): string {
    // as the depot screen: the first train's waits are cut short (`firstLineStops`)
    const depot = this.w.builder.stationById(goal.depotId ?? -1);
    const stops =
      !this.w.fleet.trains.length && depot ? firstLineStops(this.w.fleet.autoSchedule(depot)) : [];
    const res = this.loop.buildAndSend(goal, { stops });
    if (res.kind === 'sent') {
      this.record(res.built, goal, why);
      this.trains.push(res.train);
      return 'sent';
    }
    if (res.kind !== 'refused') return res.kind;
    // the gate's words: track that ends at the gate is laid on
    const from = sendDepot(goal, this.w);
    if (from)
      for (const g of from.gateTiles()) {
        const line = this.own.find((l) => k(l.gate) === k(g));
        if (line && line.tiles.length >= 8) continue;
        const l = line ?? this.newLine(from, g);
        this.pay([['straight', 8]], l.cls);
        if (this.straightOn(l, 8 - l.tiles.length)) break;
      }
    return `refused: ${res.reason}`;
  }

  /** "Send a train": the depot opens with what it suggests. */
  private sendSuggested(at: number | null, why: Sent['why']): string {
    const depots = this.w.builder.depots();
    for (const depot of depots) {
      const goal = suggestTrain(depot, this.w);
      if (!goal) continue;
      if (at !== null) {
        const stops = this.w.fleet.autoSchedule(depot);
        if (!stops.some((s) => s.stationId === at)) continue;
      }
      if (this.loop.jams(goal)) return this.unjam(goal);
      return this.sendGoal(goal, why);
    }
    return this.w.inventory.free('loco').length
      ? 'no suggested train goes there'
      : 'no free engine for a suggested train';
  }

  // ------------------------------------------------------------------ the card
  private fix(fix: Fix): string {
    switch (fix.kind) {
      case 'wait':
        return 'waited';
      case 'fuel': {
        // for a train that stands the last money is spent
        const { next } = fix;
        if (next.kind === 'buy' && fix.trains.length)
          return this.purchase(next.good, next.units, 0) ? 'buy' : 'no money';
        return this.fix(next);
      }
      case 'refuel': {
        const done = this.loop.refuel();
        if (done.length) this.act(`refuel ${done.join()}`);
        return done.length ? 'refuelled' : 'cannot refuel';
      }
      case 'serve': {
        const t = this.loop.serve(fix.at);
        if (t) this.act(`added a stop at ${fix.at.name} to ${t.name}`);
        return t ? 'added a stop' : 'cannot add the stop';
      }
      case 'standing':
        if (fix.next) return this.fix(fix.next);
        if (fix.why === 'full') return this.sendSuggested(null, 'haul');
        if (fix.why === 'noStore') return this.placeStationNear('warehouse');
        return 'looked at it';
      case 'haul':
        return this.sendSuggested(fix.at.id, 'haul');
      case 'build':
        return fix.next ? this.fix(fix.next) : this.place(fix.maker, fix.defId);
      case 'more':
        return this.place(fix.maker, fix.defId);
      case 'land': {
        const { regions, economy } = this.w;
        const price = regions.price(fix.chunk);
        if (!economy.spend(price)) return 'no money for land';
        regions.own(fix.chunk);
        this.act(`bought land for ${Math.round(price)}`);
        return 'bought land';
      }
      case 'buy':
      case 'sell': {
        const { trade, economy } = this.w;
        const q = trade.spotQuote(fix.good);
        // nobody keeps the last of the money when the card asks for a few pieces more
        const small = fix.units * q.buy <= SMALL_BUY;
        if (fix.kind === 'buy')
          return this.purchase(fix.good, fix.units, small ? SMALL_BUY : RESERVE)
            ? 'buy'
            : 'no money';
        economy.earn(this.bank.take(fix.good, fix.units) * q.sell, 'trade');
        this.act(`${fix.kind} ${fix.units} ${fix.good}`);
        return fix.kind;
      }
    }
  }

  private static label(fix: Fix): string {
    const own =
      fix.kind === 'standing'
        ? `standing ${fix.at.name.replace(/ \d+$/, '')} ${fix.why} ${fix.good ?? ''}`
        : fix.kind === 'haul' || fix.kind === 'serve'
          ? `${fix.kind} ${fix.at.name}`
          : fix.kind === 'fuel'
            ? `${fix.trains.length ? 'dry' : 'low'} ${fix.good} > ${ObedientPlayer.label(fix.next)}`
            : fix.kind === 'refuel'
              ? 'refuel'
              : fix.kind === 'build' || fix.kind === 'more'
                ? `${fix.kind} ${fix.defId}`
                : fix.kind === 'land' || fix.kind === 'buy' || fix.kind === 'sell'
                  ? `${fix.kind} ${fix.good}`
                  : 'wait';
    if (fix.kind === 'fuel') return own;
    const next = 'next' in fix && fix.next ? ` > ${ObedientPlayer.label(fix.next)}` : '';
    return own + next;
  }

  private blocker(b: Blocker, goal: TrainGoal): string {
    switch (b.kind) {
      case 'recipe': {
        const { crafting } = this.w;
        const kind = itemKind(b.defId);
        const tier = craftTier(b.defId);
        if (!crafting.pending) {
          const off = crafting.drawOff(kind, tier);
          const sale =
            off === 'funds' &&
            saleForMoney(
              crafting.unlockPrice(kind, tier),
              this.w,
              goalPlan(goal, this.w).cost,
              true,
            );
          if (sale) return this.fix(sale);
          if (off) return `draw off: ${off}`;
          if (!crafting.draw(kind, tier)) return 'draw failed';
        }
        const cards = crafting.pending!.cards;
        const pick = cards.includes(b.defId)
          ? b.defId
          : (cards.find((c) => !crafting.knows(c)) ?? cards[0]);
        crafting.choose(pick, this.bank);
        this.act(`drew ${pick} for ${b.defId}`);
        return 'drew';
      }
      case 'depot':
        return this.placeDepot(b.gauge);
      case 'gate':
        return this.layAtGate(b.depotId, 8);
      case 'room':
        if (this.layOut(goal, b.depotId)) return 'laid track';
        return this.layAtGate(b.depotId, b.tiles + 2, b.gate);
      case 'yard': {
        const why = this.cannotPay(b.defId);
        if (why) return why;
        const marked = goalStop(this.loop, goal);
        if (marked.defId === b.defId && marked.spots.some((t) => this.tryStation(b.defId, t)))
          return 'placed';
        if (this.layOut(goal, b.depotId)) return 'laid track';
        const depot = this.w.builder.stationById(b.depotId)!;
        // beside the rails there are, else at the end of new ones
        const beside = this.own
          .filter((l) => l.depot === depot && l.tiles.length)
          .flatMap((l) => l.tiles.slice(4).flatMap((v) => DIRS.map((d) => step(v, d))))
          .filter((v) => !this.railSet.has(k(v)) && this.factor(v, b.defId) >= 0.6)
          .sort((x, y) => this.factor(y, b.defId) - this.factor(x, b.defId));
        if (beside.some((v) => this.tryStation(b.defId, v))) return 'placed';
        let did = this.placeYard(depot, b.defId);
        // a wide line is grown straight
        if (!did.endsWith('placed')) did = this.placeStop(depot, b.defId);
        // with every gate taken a line is run on past its end
        if (!did.endsWith('placed')) did = this.runOn(depot, b.defId);
        if (!did.endsWith('placed')) {
          // the other goal on offer, for a while
          this.noYard = this.w.clock.time + 240;
          this.loop.setGoal(null);
        }
        return did;
      }
      case 'stop': {
        // where the card marks a place, there; else the track it lays in one press
        const at = goalStop(this.loop, goal);
        const why = this.cannotPay(at.defId);
        if (at.spots.length) {
          if (why) return why;
          if (at.spots.some((t) => this.tryStation(at.defId, t))) return 'placed';
        }
        if (this.layOut(goal, b.depotId)) return 'laid track';
        return this.placeStop(this.w.builder.stationById(b.depotId)!, at.defId);
      }
      default:
        this.loop.setGoal(null);
        return 'gave the goal up';
    }
  }

  /** The starter steps of the goal line: track, a farm, the first train. */
  private starter(): boolean {
    if (this.log.sent.length) return false;
    if (!this.own.length || !this.w.builder.stations.some((s) => !s.def.depot))
      this.say('starter: track and farm', this.placeStationNear('farm'));
    else this.say('starter: train', this.sendSuggested(null, 'starter'));
    return true;
  }

  private scarcest(goal: TrainGoal) {
    return this.loop.allRows(goal).find((r) => r.short > 0);
  }

  /** no yard could be placed: goals that ask for one are passed over until then, s */
  private noYard = 0;

  private jamSince = 0;
  /** The red notice of trains that block each other for two minutes: the one it names is recalled. */
  private unblock(): boolean {
    const { fleet, clock } = this.w;
    const stuck = fleet.trains.filter((t) => fleet.jams.has(t.id));
    if (!stuck.length) this.jamSince = clock.time;
    if (clock.time - this.jamSince < 120) return false;
    this.jamSince = clock.time;
    const last = stuck[stuck.length - 1];
    fleet.recall(last);
    this.act(`recalled ${last.name}`);
    return true;
  }

  private card() {
    const w = this.w;
    if (this.unblock()) return;
    const trouble = this.loop.fuelTrouble();
    if (trouble?.trains.length)
      return this.say(ObedientPlayer.label(trouble.fix), this.fix(trouble.fix));
    // coal running low: its source is the first step; what cannot be done yet waits for material
    if (trouble) {
      const did = this.fix(trouble.fix);
      // the warning stands beside the goal card: what cannot be done about it leaves the goal
      if (!did.startsWith('no ')) return this.say(ObedientPlayer.label(trouble.fix), did);
    }
    let goal = this.loop.goal;
    if (!goal) {
      if (!this.free0) this.free0 = w.clock.time;
      if (w.clock.time - this.free0 < OFFER_AFTER) return;
      const all = nextGoals(w);
      const others = all.filter((g) => !g.yard || g.replaces === undefined);
      const offered = w.clock.time < this.noYard && others.length ? others : all;
      goal = offered[this.big && offered.length > 1 ? 1 : 0];
      if (!goal) return this.say('no goal offered', '-');
      this.loop.setGoal(goal);
      const old = goal.replaces === undefined ? '' : ` replaces ${goal.replaces}`;
      this.act(`goal ${goal.locos.join('+')} | ${goal.wagons.join(',')}${old}`);
    }
    this.free0 = 0;
    const plan = this.loop.plan(goal);
    if (plan.ready && goal.locos.length) {
      // water that runs low holds back no train that has its coal
      if (trouble?.good === 'coal') return this.say('ready, but no coal for it', 'waited');
      if (this.loop.jams(goal))
        return this.say('ready, but the trains cannot pass', this.unjam(goal));
      return this.say('ready', this.sendGoal(goal, 'goal'));
    }
    const steps = goalSteps(goal, w);
    const s = steps?.find((v) => !v.done) ?? null;
    const early = s ? stepBlocker(s) : null;
    const b =
      early ??
      [...plan.blockers].sort((x, y) => BLOCKERS.indexOf(x.kind) - BLOCKERS.indexOf(y.kind))[0];
    if (b) {
      const did = this.blocker(b, goal);
      this.say(`step: ${b.kind} ${'defId' in b ? b.defId : ''}`, did);
      // what cannot be paid yet: the card names the scarcest of what the way takes, and its source
      const lack = did.startsWith('cannot') && this.loop.goal === goal && this.scarcest(goal);
      if (lack) this.fix(this.loop.advice(lack.id, lack.need).fix);
      return;
    }
    const row = plan.rows.find((r) => r.short > 0);
    if (!row) return this.say('nothing short, not ready', '-');
    const advice: SupplyAdvice = this.loop.advice(row.id, row.need);
    // of the two ways the card offers, buying when the money is there to spare
    const fix =
      advice.alternative?.kind === 'buy' && w.economy.money > 2 * advice.alternative.money
        ? advice.alternative
        : advice.fix;
    this.say(`${row.id}: ${ObedientPlayer.label(fix)}`, this.fix(fix));
  }

  protected override decide() {
    this.loop.tick();
    if (!this.starter()) this.card();
  }
}
