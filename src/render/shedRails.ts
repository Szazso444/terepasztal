import { DIR_DX, DIR_DY, DIRS } from '../engine/iso';
import { gaugeLine, gaugeNetwork, pieceClassFor } from '../sim/compat';
import { rotationAxis } from '../sim/rotation';
import { depotTrackTiles, stationGates, type Station } from '../sim/stations';
import { networkOf, type TrackClass, type TrackGraph } from '../world/track';

export interface ShedRail {
  x: number;
  y: number;
  frame: string;
}

/**
 * The rails a depot shows where its track runs, one straight for each of those tiles the player has
 * laid no track on: without them the line would stop at its doors. Each takes the line of the gate
 * it lies nearer to along its track, the other end's where that gate is bare, else the plainest
 * line of the depot's gauge. Track of another gauge on a gate does not run in. They are pictures
 * only. None for any other station.
 */
export function shedRails(
  s: Pick<Station, 'def' | 'x' | 'y' | 'rot'>,
  track: Pick<TrackGraph, 'get'>,
): ShedRail[] {
  if (!s.def.depot) return [];
  const tiles = depotTrackTiles(s.def, s.x, s.y, s.rot),
    covered = (x: number, y: number) => tiles.some((t) => t.x === x && t.y === y),
    alongX = rotationAxis(s.rot) === 0,
    gauge = s.def.gauge ?? 'regular',
    lineAt = (gate: { x: number; y: number }): TrackClass | undefined => {
      const piece = track.get(gate.x, gate.y),
        toShed = DIRS.find((d) => covered(gate.x + DIR_DX[d], gate.y + DIR_DY[d]));
      if (!piece || toShed === undefined || !piece.links.some((l) => l.includes(toShed))) return;
      const cls = pieceClassFor(piece, toShed);
      return networkOf(cls) === gaugeNetwork(gauge) ? cls : undefined;
    };
  return tiles
    .filter(({ x, y }) => !track.get(x, y))
    .map(({ x, y }) => {
      const far = (g: { x: number; y: number }) => Math.abs(g.x - x) + Math.abs(g.y - y),
        line = stationGates(s.def.id, s.x, s.y, s.rot)
          .filter((g) => (alongX ? g.y === y : g.x === x))
          .sort((a, b) => far(a) - far(b))
          .map(lineAt)
          .find((cls) => cls !== undefined);
      return { x, y, frame: `track/straight_${line ?? gaugeLine(gauge)}_${alongX ? 1 : 0}` };
    });
}
