import type { AtlasGenerator } from '../engine/atlas';
import { generateTerrainAtlas } from './terrain';
import { generatePropsAtlas } from './props';
import { TRACK_ITEMS, type TrackClass } from '../world/track';
import {
  generateIllustratedTrackAtlas,
  generateTrackInSteps,
  wornPages,
  type JoinSet,
  type WornState,
} from './trackIllustrated';
import { loadTrackMaterials, type TrackMaterials } from './trackMaterials';
import { generateStructuresAtlas } from './structures';
import { generateRollingAtlas, generateWagonAtlas } from './rolling';
import { generateFxAtlas } from './fx';
import { generateLightAtlas } from './light';
import { generateSteamAtlas } from './steam';
import { generateAnimalsAtlas } from './animals';
import { generateWildlifeAtlas } from './wildlife';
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
      generateIllustratedTrackAtlas(await loadTrackMaterials(import.meta.env.BASE_URL), 'ground'),
  },
  // the lines on a beam (the Maglev Guideway): tall frames, in a texture of their own
  { name: 'guideway', generate: () => generateIllustratedTrackAtlas(undefined, 'beam') },
  { name: 'structures', generate: generateStructuresAtlas },
  { name: 'rolling', generate: generateRollingAtlas },
  { name: 'wagons', generate: generateWagonAtlas },
  { name: 'fx', generate: generateFxAtlas },
  // the glow of lamps and their light on the ground, sampled smoothly
  { name: 'light', generate: generateLightAtlas },
  // the billows of the engines' smoke, painted at four texels per pixel (src/render/fx.ts, Smoke)
  { name: 'steam', generate: generateSteamAtlas },
  // the sheep and cows by the farms, painted at two texels per pixel
  { name: 'animals', generate: generateAnimalsAtlas },
  // the wild animals and the birds (src/render/wildlife.ts, birdFlocks.ts)
  { name: 'wildlife', generate: generateWildlifeAtlas },
  { name: 'icons', generate: generateIconsAtlas },
  { name: 'people', generate: generatePeopleAtlas },
  // placeholder tunnel frames: the glass rooms, the portal throat and ring, brick and coping
  { name: 'tunnel', generate: generateTunnelAtlas },
  // Illustrated bridge kit (tools/bridge-kit.mjs); without the file, bridges stay procedural.
  { name: 'bridges', generate: emptyAtlas },
  // The painted landmarks (tools/landmark-sprites.mjs); plain stand-ins without the file.
  { name: 'landmarks', generate: generateLandmarksAtlas },
  // Terrain dressing (src/render/dressing.ts): painted fences, hedges, walls, paths, crops, hay and
  // goods; without the file nothing is drawn.
  { name: 'dressing', generate: emptyAtlas },
  // The painted signs of the far map and of the menu and build bars (tools/interface-icons.mjs);
  // without the file the line icons of src/ui stand in.
  { name: 'signs', generate: emptyAtlas },
  // The rocks, reeds and shrubs of the river banks and lake shores (tools/bank-sprites.mjs;
  // src/render/riverBank.ts places them); without the file the shore keeps its reed tufts.
  { name: 'banks', generate: emptyAtlas },
  // What stands on islands and beaches (tools/isle-sprites.mjs; src/render/isle.ts places it): palms,
  // shrubs, sea rocks, wrack, boats pulled up, a hut; without the file they stay bare.
  { name: 'isle', generate: emptyAtlas },
  // The wood's own trees, shrubs and places (tools/land-sprites.mjs forest; src/render/land/places/forest.ts).
  { name: 'land_forest', generate: emptyAtlas },
  // The things, plants and stones of high ground (tools/land-sprites.mjs; src/render/land/places).
  { name: 'land_stone', generate: emptyAtlas },
  // Dark sea rocks, sunken stones, reed beds and spray (tools/searock-sprites.mjs;
  // src/render/seaRocks.ts places them); without the file the sea has none.
  { name: 'searocks', generate: emptyAtlas },
  // The red country's things (tools/land-sprites.mjs mesa; src/render/land/places/mesa.ts sets them)
  // and the birds that circle over the land (tools/land-sprites.mjs birds; src/render/soaring.ts).
  { name: 'land_mesa', generate: emptyAtlas },
  { name: 'land_birds', generate: emptyAtlas },
  // The sand desert's things (tools/land-sprites.mjs desert; src/render/land/places/desert.ts).
  { name: 'land_desert', generate: emptyAtlas },
  // The grassland's own things (tools/land-sprites.mjs plains; src/render/land/places/plains.ts sets
  // them, meadowLife.ts moves its beasts and butterflies).
  { name: 'land_plains', generate: emptyAtlas },
  // The shade and the long grass at the foot of trees and bushes, for every green biome
  // (tools/land-sprites.mjs under; src/render/land/under.ts); without the file they have none.
  { name: 'land_under', generate: emptyAtlas },
  // The boats at every heading (tools/boat-sprites.mjs; src/render/boatView.ts draws them); without
  // the file no boat is on the water.
  { name: 'boats', generate: emptyAtlas },
];

/** The paint of a worn state each line it draws must have. */
const WORN_PAINT = ['bed', 'edge', 'sleeper', 'tufts'] as const;

/**
 * The paint of a state for one line's worn frames. Paint that did not load fails them: frames drawn
 * without it would stay in the cache, and the tint goes on standing in. The lines a mixed crossing of
 * this line meets count too.
 */
async function wornPaint(line: TrackClass, state: WornState): Promise<TrackMaterials> {
  const materials = await loadTrackMaterials(import.meta.env.BASE_URL, state);
  const items = TRACK_ITEMS.filter((it) => it.cls === line);
  for (const drawn of new Set(items.flatMap((it) => [it.cls, it.cls2 ?? it.cls])))
    for (const paint of WORN_PAINT)
      if (!materials.lines[drawn]?.[paint])
        throw new Error(`no ${state} ${paint} of ${drawn}, needed by the ${line} frames`);
  return materials;
}

/**
 * One line's worn frames in one state, a group per page: drawn when a piece first needs them, not at
 * the start (`AtlasRegistry.drawLate`), and in steps, since the game is running by then.
 */
export function wornTrackGroups(line: TrackClass, state: WornState) {
  let paint: Promise<TrackMaterials> | null = null;
  return Array.from({ length: wornPages(line) }, (_, page) => ({
    name: `track-${line}-${state}-${page}`,
    generate: async () =>
      generateTrackInSteps(await (paint ??= wornPaint(line, state)), { line, state, page }),
  }));
}

/** Two joined switches of a line in one state (`JoinSet`), drawn late as the worn frames are. */
export function joinTrackGroup(set: JoinSet) {
  const { line, state, join, rot } = set;
  return {
    name: `track-${line}-join${join}-${rot}-${state}`,
    generate: async () =>
      generateTrackInSteps(
        await (state === 'healthy'
          ? loadTrackMaterials(import.meta.env.BASE_URL)
          : wornPaint(line, state)),
        set,
      ),
  };
}

function emptyAtlas() {
  const image = document.createElement('canvas');
  image.width = image.height = 1;
  return { image, frames: {} };
}
