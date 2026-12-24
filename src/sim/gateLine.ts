/**
 * Track out of a depot's free gate laid in one step, as a passing loop is (`passingLoop.ts`): the
 * straight the next train needs, with room beside it for a station. Laid through the builder's own
 * `placeLine`, so it is judged, paid and undone like a dragged run.
 */
import type { Cost } from '../data/content';
import { DIRS, DIR_DX, DIR_DY, opposite, type Dir } from '../engine/iso';
import { pieceLinks, rotationCount, type TrackClass } from '../world/track';
import type { Builder, LinePiece } from './build';
import type { Station } from './stations';

export interface GateLinePlan {
  pieces: LinePiece[];
  cost: Cost;
  affordable: boolean;
  /** the gate it starts from */
  gate: { x: number; y: number };
}

/** Tiles laid past the train's own length, for a station the train stands at clear of the shed. */
const SPARE = 6;

function straight(d: Dir): number {
  for (let rot = 0; rot < rotationCount('straight'); rot++)
    if (pieceLinks('straight', rot).some((l) => l.includes(d) && l.includes(opposite(d))))
      return rot;
  return 0;
}

/** Which way a gate faces: off the shed. */
export function outward(
  depot: Pick<Station, 'covers'>,
  gate: { x: number; y: number },
): Dir | undefined {
  return DIRS.find((d) => depot.covers(gate.x - DIR_DX[d], gate.y - DIR_DY[d]));
}

/**
 * The line for a train `length` tiles long out of one of `gates`: the longest the ground gives, up
 * to what is wanted; null where no gate has ground enough.
 */
export function planGateLine(
  builder: Pick<Builder, 'checkLine' | 'track'>,
  depot: Pick<Station, 'covers'>,
  gates: readonly { x: number; y: number }[],
  cls: TrackClass,
  length: number,
): GateLinePlan | null {
  const least = Math.ceil(length) + 1;
  for (let n = least + SPARE - 1; n >= Math.max(least, 4); n--)
    for (const gate of gates) {
      const d = outward(depot, gate);
      if (d === undefined) continue;
      const pieces: LinePiece[] = [];
      let blocked = false;
      for (let i = 0; i < n; i++) {
        const x = gate.x + DIR_DX[d] * i;
        const y = gate.y + DIR_DY[d] * i;
        // the gate's own straight, or a stub laid before, is there already
        if (builder.track.has(x, y)) blocked ||= pieces.length > 0;
        else
          pieces.push({
            kind: 'track',
            x,
            y,
            item: { kind: 'straight', cls, cls2: cls },
            rot: straight(d),
          });
      }
      if (blocked || !pieces.length) continue;
      const check = builder.checkLine(pieces);
      // ground that takes it: only the price may stand in the way
      if (!check.ok && check.at !== undefined) continue;
      return { pieces, cost: check.cost, affordable: check.ok, gate };
    }
  return null;
}
