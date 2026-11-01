import type { AtlasGenerator } from '../engine/atlas';
import { generateTerrainAtlas } from './terrain';
import { generatePropsAtlas } from './props';
import { TRACK_ITEMS, type TrackClass } from '../world/track';
import {
  generateIllustratedTrackAtlas,
  generateTrackInSteps,
  type WornState,
} from './trackIllustrated';
import { loadTrackMaterials } from './trackMaterials';
import { generateStructuresAtlas } from './structures';
import { generateRollingAtlas, generateWagonAtlas } from './rolling';
import { generateFxAtlas } from './fx';
import { generateIconsAtlas } from './icons';
import { generatePeopleAtlas } from './people';
import { generateLandmarksAtlas } from './landmarks';
import { generateTunnelAtlas } from './tunnelArt';

/**
 * Atlas groups. A real `/public/assets/<name>.png` + `.json` pair overrides the generator for that
 * group only; frame names inside must match the ones the generators emit.
 */
export const ATLAS_GROUPS: { name: string; generate: AtlasGenerator }[] = [
  { name: 'terrain', generate: generateTerrainAtlas },
  { name: 'props', generate: generatePropsAtlas },
  // the painted track materials, where they load (public/assets/track-materials)
  {
    name: 'track',
    generate: async () =>
      generateIllustratedTrackAtlas(await loadTrackMaterials(import.meta.env.BASE_URL)),
  },
  { name: 'structures', generate: generateStructuresAtlas },
  { name: 'rolling', generate: generateRollingAtlas },
  { name: 'wagons', generate: generateWagonAtlas },
  { name: 'fx', generate: generateFxAtlas },
  { name: 'icons', generate: generateIconsAtlas },
  { name: 'people', generate: generatePeopleAtlas },
  // placeholder tunnel frames: the glass rooms, the portal throat and ring, brick and coping
  { name: 'tunnel', generate: generateTunnelAtlas },
  // Illustrated bridge kit (tools/bridge-kit.mjs); without the file, bridges stay procedural.
  { name: 'bridges', generate: emptyAtlas },
  // The painted landmarks (tools/landmark-sprites.mjs); plain stand-ins without the file.
  { name: 'landmarks', generate: generateLandmarksAtlas },
];

/** The paint of a worn state each line it draws must have. */
const WORN_PAINT = ['bed', 'edge', 'sleeper', 'tufts'] as const;

/**
 * One line's worn frames in one state: drawn when a piece first needs them, not at the start
 * (`AtlasRegistry.drawLate`), in steps, since the game is running by then. Paint that did not load
 * fails the set: frames drawn without it would stay in the cache, and the tint goes on standing in.
 * The lines a mixed crossing of this set meets count too.
 */
export function wornTrackGroup(line: TrackClass, state: WornState) {
  return {
    name: `track-${line}-${state}`,
    generate: async () => {
      const materials = await loadTrackMaterials(import.meta.env.BASE_URL, state);
      const items = TRACK_ITEMS.filter((it) => it.cls === line);
      for (const drawn of new Set(items.flatMap((it) => [it.cls, it.cls2 ?? it.cls])))
        for (const paint of WORN_PAINT)
          if (!materials.lines[drawn]?.[paint])
            throw new Error(`no ${state} ${paint} of ${drawn}, needed by the ${line} frames`);
      return generateTrackInSteps(materials, { line, state });
    },
  };
}

function emptyAtlas() {
  const image = document.createElement('canvas');
  image.width = image.height = 1;
  return { image, frames: {} };
}
