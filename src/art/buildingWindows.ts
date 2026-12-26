import WINDOWS from './buildingWindows.json';

/**
 * Where the glass is in the pictures drawn from a 3D model of our own: the works of the later ages
 * and the Tube Terminal (assets/source/models). Taken from the model's own glass, as seen in each
 * picture, so that Rendering can light it at night. Each pane is a polygon `[x, y, x, y, ...]` in
 * texels from the frame's top-left. A few windows are left out: they stay dark.
 */
export interface WindowPanes {
  /** windows in a wall, as bright as a house's */
  lit?: readonly (readonly number[])[];
  /** pale glazing that only glows: rooflights, a saw-tooth roof, a glasshouse, a glass stair */
  dim?: readonly (readonly number[])[];
}

const PANES = WINDOWS as Record<string, WindowPanes>;

/** The panes of an atlas frame, or undefined. Every level of a building shows the same picture. */
export function windowPanes(frame: string): WindowPanes | undefined {
  const key = frame.replace(/(_lv\d+|_\d+)(?=(_r[1-3])?$)/, '');
  return Object.hasOwn(PANES, key) ? PANES[key] : undefined;
}
