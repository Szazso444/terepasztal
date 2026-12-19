import { BUILDING_ROTATIONS } from './rotation';

/**
 * The one rule by which a building beside the rails turns to face them: the water tower, the
 * coaling stage and the fuel pump (`facesTrack` decor) and a depot (the one station with a picture
 * for every side) all ask it. A rotation faces track when `touches` says that what the building
 * shows at that rotation (a decor's front tile, a depot's gates) meets rail on the surface.
 * The rotations come back in the order r0 to r3, so a choice among them is the same every time.
 */
export function facingRotations(touches: (rot: number) => boolean): number[] {
  const out: number[] = [];
  for (let rot = 0; rot < BUILDING_ROTATIONS; rot++) if (touches(rot)) out.push(rot);
  return out;
}

/**
 * The rotation a building takes among `rots`, those that face track: `rot` while it is one of
 * them (so a pointer moving over a tile with track on two sides does not flip it back and forth,
 * and a hand turn stays), else the first of them; with `turn` (R pressed) the next of them. With
 * none it stays as it is, and the ghost shows the reason.
 */
export function chooseFacing(rots: readonly number[], rot: number, turn: boolean): number {
  if (!rots.length) return rot;
  const i = rots.indexOf(rot);
  if (i < 0) return rots[0];
  return turn ? rots[(i + 1) % rots.length] : rot;
}
