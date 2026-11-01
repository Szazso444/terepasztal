import type { AtlasGenerator } from '../engine/atlas';
import { generateTerrainAtlas } from './terrain';
import { generatePropsAtlas } from './props';
import type { TrackClass } from '../world/track';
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

/**
 * One line's worn frames in one state: drawn when a piece first needs them, not at the start
 * (`AtlasRegistry.drawLate`), in steps, since the game is running by then.
 */
export function wornTrackGroup(line: TrackClass, state: WornState) {
  return {
    name: `track-${line}-${state}`,
    generate: async () =>
      generateTrackInSteps(await loadTrackMaterials(import.meta.env.BASE_URL, state), {
        line,
        state,
      }),
  };
}

function emptyAtlas() {
  const image = document.createElement('canvas');
  image.width = image.height = 1;
  return { image, frames: {} };
}
