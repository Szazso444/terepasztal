import type { GameMap } from '../world/tiles';
import type { Decor } from './build';
import type { Building } from './buildings';
import { decorDef } from './build';
import { buildingDef, buildingSpan, givesPower, buildingLevel } from './buildings';
import { shutByWork } from './upgrade';

/**
 * Electric network, at two voltages. Poles (power-line decor), pylons, power plants and Batteries
 * are its nodes. A plant is any works that makes power (`givesPower`). A component with at least
 * one plant is live. Rebuilt whenever decor or buildings change. A plant or Battery being upgraded
 * is closed and is no node at all. A node of more than one tile (a plant, a Battery) is its whole
 * footprint.
 *
 * Low voltage: poles, plants and Batteries connect when the gap between their footprints is
 * `WIRE_GAP` at most, and every tile within one tile of a live one is powered.
 *
 * High voltage: pylons carry power far and hand it to nothing on the ground. A pylon connects to a
 * pylon across `PYLON_GAP` (only to its nearest neighbours, so that a row wires up as a row) and to
 * a plant or a Battery across `PYLON_END_GAP`. It does not connect to a pole.
 */
export const WIRE_GAP = 2;
export const PYLON_GAP = 8;
export const PYLON_END_GAP = 4;

export interface PowerNode {
  /** the corner of its footprint */
  x: number;
  y: number;
  plant: boolean;
  pylon?: boolean;
  battery?: boolean;
  /** tiles along x and y (missing: one each) */
  w?: number;
  h?: number;
}
/** Chebyshev gap between two nodes' footprints: 0 where they overlap, 1 beside each other. */
function gap(a: PowerNode, b: PowerNode) {
  const dx = Math.max(0, a.x - (b.x + (b.w ?? 1) - 1), b.x - (a.x + (a.w ?? 1) - 1));
  const dy = Math.max(0, a.y - (b.y + (b.h ?? 1) - 1), b.y - (a.y + (a.h ?? 1) - 1));
  return Math.max(dx, dy);
}
/** Squared distance between the centres of two footprints. */
function distance2(a: PowerNode, b: PowerNode) {
  const dx = a.x + ((a.w ?? 1) - 1) / 2 - (b.x + ((b.w ?? 1) - 1) / 2);
  const dy = a.y + ((a.h ?? 1) - 1) / 2 - (b.y + ((b.h ?? 1) - 1) / 2);
  return dx * dx + dy * dy;
}
export interface PowerEdge {
  a: PowerNode;
  b: PowerNode;
  live: boolean;
  /** a high-voltage span: one end at least is a pylon */
  hv: boolean;
}

/** The nodes the decor and buildings on the map make. */
export function powerNodes(decor: Iterable<Decor>, buildings: Iterable<Building>): PowerNode[] {
  const nodes: PowerNode[] = [];
  for (const d of decor) {
    const def = decorDef(d.id);
    if (def.power) nodes.push({ x: d.x, y: d.y, plant: false });
    else if (def.highVoltage) nodes.push({ x: d.x, y: d.y, plant: false, pylon: true });
  }
  for (const b of buildings) {
    if (shutByWork(b.work, buildingLevel(b))) continue;
    const def = buildingDef(b.id);
    const { w, h } = buildingSpan(def, b.rot ?? 0);
    if (givesPower(b)) nodes.push({ x: b.x, y: b.y, plant: true, battery: !!def.substation, w, h });
    else if (def.substation) nodes.push({ x: b.x, y: b.y, plant: false, battery: true, w, h });
  }
  return nodes;
}

/** Union-find over the indices 0..n-1. */
function unions(n: number) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  return { find, join: (i: number, j: number) => void (parent[find(i)] = find(j)) };
}

/** Which nodes are wired together, as pairs of indices into `nodes`. */
export function powerLinks(nodes: readonly PowerNode[]): [number, number][] {
  const pairs: [number, number][] = [];
  const low: number[] = [];
  const pylons: number[] = [];
  nodes.forEach((n, i) => (n.pylon ? pylons : low).push(i));
  for (let a = 0; a < low.length; a++)
    for (let b = a + 1; b < low.length; b++)
      if (gap(nodes[low[a]], nodes[low[b]]) <= WIRE_GAP) pairs.push([low[a], low[b]]);
  if (!pylons.length) return pairs;
  // A span is left out when a third pylon reaches both its ends by two shorter spans: the current
  // goes that way round, so what is connected stays the same.
  const reaches = (i: number, j: number) => gap(nodes[i], nodes[j]) <= PYLON_GAP;
  const strung = unions(nodes.length);
  for (const i of pylons)
    for (const j of pylons) {
      if (j <= i || !reaches(i, j)) continue;
      const far = distance2(nodes[i], nodes[j]);
      const between = pylons.some(
        (k) =>
          k !== i &&
          k !== j &&
          distance2(nodes[i], nodes[k]) < far &&
          distance2(nodes[j], nodes[k]) < far &&
          reaches(i, k) &&
          reaches(j, k),
      );
      if (between) continue;
      pairs.push([i, j]);
      strung.join(i, j);
    }
  // a plant or a Battery takes one drop from each row of pylons in reach: from its nearest pylon
  for (const i of low) {
    const end = nodes[i];
    if (!end.plant && !end.battery) continue;
    const nearest = new Map<number, number>();
    const closer = (a: number, b: number) =>
      distance2(end, nodes[a]) - distance2(end, nodes[b]) ||
      nodes[a].y - nodes[b].y ||
      nodes[a].x - nodes[b].x;
    for (const p of pylons) {
      if (gap(end, nodes[p]) > PYLON_END_GAP) continue;
      const row = strung.find(p);
      const best = nearest.get(row);
      if (best === undefined || closer(p, best) < 0) nearest.set(row, p);
    }
    for (const p of nearest.values()) pairs.push([i, p]);
  }
  return pairs;
}

/** What a pylon put on the tile would be wired to. */
export function pylonJoins(
  x: number,
  y: number,
  decor: Iterable<Decor>,
  buildings: Iterable<Building>,
): PowerNode[] {
  const nodes = powerNodes(decor, buildings).filter((n) => !(n.pylon && n.x === x && n.y === y));
  const at = nodes.push({ x, y, plant: false, pylon: true }) - 1;
  return powerLinks(nodes)
    .filter(([a, b]) => a === at || b === at)
    .map(([a, b]) => nodes[a === at ? b : a]);
}

/** The axis a pylon's line runs on: that of the longer way its spans to `others` reach. */
export function lineAxis(at: PowerNode, others: readonly PowerNode[]): 'x' | 'y' {
  let along = 0;
  for (const o of others) along += Math.abs(o.x - at.x) - Math.abs(o.y - at.y);
  return along < 0 ? 'y' : 'x';
}

/** How a node stands in the network. */
export interface PowerLink {
  /** a plant is on its part of the network */
  fed: boolean;
  /** what it is wired to directly */
  poles: number;
  pylons: number;
  plants: number;
  batteries: number;
  /** the corners of the plants on its part of the network, itself among them if it is one */
  sources: { x: number; y: number }[];
}

export class PowerGrid {
  private powered: Uint8Array;
  private edgeList: PowerEdge[] = [];
  private nodes: PowerNode[] = [];
  /** per node, the component it belongs to */
  private part: number[] = [];
  /** connections between nodes (for drawing wires) */
  edges() {
    return this.edgeList;
  }
  /** number of plants connected to a live component (all plants, by definition) */
  plants = 0;
  /** poles and Batteries */
  poles = 0;
  constructor(readonly map: GameMap) {
    this.powered = new Uint8Array(map.w * map.h);
  }

  rebuild(decor: Iterable<Decor>, buildings: Iterable<Building>, extra: readonly PowerNode[] = []) {
    this.powered.fill(0);
    const nodes = [...powerNodes(decor, buildings), ...extra];
    this.nodes = nodes;
    this.poles = nodes.filter((n) => !n.plant && !n.pylon).length;
    this.plants = nodes.filter((n) => n.plant).length;
    const pairs = powerLinks(nodes);
    const parts = unions(nodes.length);
    for (const [i, j] of pairs) parts.join(i, j);
    this.part = nodes.map((_, i) => parts.find(i));
    const live = new Set<number>();
    nodes.forEach((n, i) => {
      if (n.plant) live.add(this.part[i]);
    });
    this.edgeList = pairs.map(([i, j]) => ({
      a: nodes[i],
      b: nodes[j],
      live: live.has(this.part[i]),
      hv: !!(nodes[i].pylon || nodes[j].pylon),
    }));
    nodes.forEach((n, i) => {
      if (n.pylon || !live.has(this.part[i])) return;
      for (let dy = -1; dy <= (n.h ?? 1); dy++)
        for (let dx = -1; dx <= (n.w ?? 1); dx++) {
          const x = n.x + dx;
          const y = n.y + dy;
          if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) continue;
          this.powered[y * this.map.w + x] = 1;
        }
    });
  }

  /** The node with its corner on the tile, as it stands in the network; null when there is none. */
  linkAt(x: number, y: number): PowerLink | null {
    const at = this.nodes.findIndex((n) => n.x === x && n.y === y);
    if (at < 0) return null;
    const node = this.nodes[at];
    const sources = this.nodes
      .filter((n, i) => n.plant && this.part[i] === this.part[at])
      .map((n) => ({ x: n.x, y: n.y }));
    const link = { fed: sources.length > 0, poles: 0, pylons: 0, plants: 0, batteries: 0, sources };
    for (const e of this.edgeList) {
      const other = e.a === node ? e.b : e.b === node ? e.a : null;
      if (!other) continue;
      if (other.pylon) link.pylons++;
      else if (other.plant) link.plants++;
      else if (other.battery) link.batteries++;
      else link.poles++;
    }
    return link;
  }

  /** The axis the line through a pylon or a pole runs on. */
  postAxis(x: number, y: number): 'x' | 'y' {
    const at = this.nodes.find((n) => !n.plant && !n.battery && n.x === x && n.y === y);
    if (!at) return 'x';
    return lineAxis(
      at,
      this.edgeList.flatMap((e) => (e.a === at ? [e.b] : e.b === at ? [e.a] : [])),
    );
  }

  isPowered(x: number, y: number) {
    if (x < 0 || y < 0 || x >= this.map.w || y >= this.map.h) return false;
    return this.powered[y * this.map.w + x] === 1;
  }
  /** Tiles for the overview / minimap. */
  *poweredTiles(): IterableIterator<{ x: number; y: number }> {
    for (let i = 0; i < this.powered.length; i++)
      if (this.powered[i]) yield { x: i % this.map.w, y: Math.floor(i / this.map.w) };
  }
}
