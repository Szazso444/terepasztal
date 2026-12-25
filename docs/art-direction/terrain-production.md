# Illustrated terrain: production integration

Implements the approved v4 direction plus the user's subsequent refinements:
mixed light/balanced/rich patches, painted stones, slightly softer interlocks and
foundation features following the actual model silhouette.

## Runtime

- `terrainMaterials.ts` samples the approved source art in irregular world-space
  patches. Each patch interior shows one unblended, bilinear source sample at full
  contrast; only a warped seam of .16 patch cells blends neighbouring patches. The old
  four-offset average and the pull toward a base colour are gone.
- Each patch has six seeded source offsets, and the slow `grassDetail` field picks the
  calmest, median or busiest of them (block contrast of the packed art). Nothing resets on
  tile borders or changes when the camera moves.
- The illustrated tiles are pixel art at about four source pixels per art pixel. The packer
  now rounds them into smooth painted contours (`tools/pixel-art.mjs`, radius 3), the
  approved "both smooth" style; see the art-direction README.
  `SURFACE_RATE` shows one art pixel per world pixel, the density of the placed
  sprites; the previous scale showed about 2.2, which read as blocks once sharp.
- Material ownership uses the approved irregular interlock. Only a .06-tile strip
  at the displaced boundary blends colours. Coast displacement is narrower.
- What the open land is made of is set out in "The land" below.
- Small stones are baked into the ground image. Grass strokes are cached vector
  geometry within each terrain chunk so they remain legible at high zoom without
  multiplying the size of every terrain texture. Neither creates simulation props.
- `Landscape` paints 8×8 chunks in a pool of workers (one per core less one, at
  most six), caches them and culls them. The chunks in the camera's view paint
  first, nearest the centre first, and each chunk shows as soon as it is painted;
  the native tiles cover only the chunks still waiting. Paints are deterministic,
  so the pool produces the same pixels as one worker. Changes invalidate nearby
  chunks; seasonal changes repaint revealed chunks. Stale worker results are
  discarded.
- City paving (`src/render/townPaving.ts`, #443) is painted by the same workers onto the same
  relief surface, as a function of the map point and the paved tiles (`cityTiles`) alone, so
  neighbouring chunks agree pixel for pixel. Small setts, about a tenth of a tile, lie in a fan of
  arcs, lit from the upper left, in warm stone a value step below the house walls and never
  brighter than the semantic colours; a slow tint runs across the paving as one colour cluster,
  with a lighter and a darker sett now and then. The outline wobbles slightly and rounds its
  convex corners (concave corners stay sharp). Over the last quarter tile inside it the paving
  wears out: the ground shows in the joints and whole setts are missing. Outside it a fringe of
  packed earth fades into the ground. Each street door on a paved tile gets a doorstep, a rounded
  box of the same setts reaching a quarter tile out over the tile it faces. The paving is lit by
  its level like the ground and covers a town tile's water; the season tints the ground under it,
  not the setts. Tufts, stones and scatter stay off it and the packed earth round it.
- The 3×3 `terrain/city_*` frames (`src/art/terrain.ts`) no longer show city paving. They remain
  only as the fallback ground sprite of a paved tile (`groundFrame` in
  `src/render/worldRenderer.ts`), shown when the landscape worker fails and under a chunk not yet
  painted, so their art is not to be removed.
- The painter's ray march skips heights above each cell's highest point
  (`terraceCaps`), and lands on exactly the height the full march finds.
  `scratchpad/perf/` times a 128 × 128 world (`run.mjs`, in the browser) and hashes
  every painted chunk (`paint.mjs`, under Node), so a painter change can be shown
  to keep its pixels.
- Close views (above 1.4 screen pixels per world pixel, device pixel ratio included)
  add double-resolution copies of the 48 chunks nearest the view centre, about
  2.5 MB each. The base cache stays underneath and is shown again on zooming out.
  After an edit, a chunk shown sharp is repainted sharp first, so it never drops
  back to the base cache. Base chunks read a half-size copy of the sheet so they
  stay filtered; both copies select identical patches.
- Native tiles remain a fallback while loading, for newly revealed chunks, and if
  the worker or texture asset cannot load. Workers/textures/geometry are disposed
  with the scene. No new runtime dependency was added.
- `SurfaceAssets.groundContour` reads the actual bottom alpha silhouette. Broken
  soil, grass and tiny stone marks stay within roughly three world pixels of that
  contour. This replaces the two generic anchor-centred scuffs. The existing subtle
  base-pixel fade remains; it does not blur the walls or roof.

## The land

Grass, forest floor, sand, moss and turf come from `src/render/land/`. `ground.ts` is the
machinery, `strokes.ts` the brush strokes, `places.ts` what gathers on the ground; each biome has a
file of its own beside them (`plains`, `forest`, `desert`, `taiga`, `swamp`, `stone` for the high
country and `mesa`, the red country, which waits for its biome) and a table in `places/`.

- **Form.** `swells(wx, wy)` gives broad hollows and rises at three sizes (25, 8 and 2.6 tiles), a
  function of the world's position alone. They are lit softly from the left (15 % at most), and the
  light fades to a third beside the edge of a level: levels stay the clearest form on the ground.
- **Layers.** A biome lays two to eight grounds over each other. A layer says where it lies from a
  `Spot`: the form there and how much sand, wood, cold land, marsh, stone and water is within three
  tiles. Its edge breaks up (`edge`: `tongues` for what grows, `drifts` for sand, `grit` for stone)
  and has a lit rim and a thin shade (`rim`, below 0 for a layer that lies lower). `tone` is the
  layer's colour; the painted sheet gives it only its light and dark (`grain`).
- **Strokes.** Clumps of grass, leaves, moss, pebbles, ripples and plates of dried mud, drawn once as light and
  cover and laid in the layer's own colours, row by row from the back. The world's screen plane has
  the places for them (8 x 4 px for the body, 30 x 15 px for finds), so every chunk lays the same
  ones. `defineStroke` brings in another shape. They go under yards, roads, paving and snow, take
  the light of a slope, and stop at the water and on rock.
- **Borders.** Where two biomes meet each claims a point by its share of the land within two tiles
  and by swells of its own; the stronger claim has it, and the two mesh along the tongues. Rock tiles
  take part with their turf, never with their rock faces. Shores and rivers are as they were.
- **Drifts and places.** `places.ts` sets out stretches of one plant with quiet ground between, and
  small places (haystacks and a cart, a shepherd's hut and its fire, a fallen tree among ferns, a
  cactus garden), a few tiles apart and each only where it fits. Every piece belongs to the tile its
  foot is on and gives way to what is built there. `riverBankView.ts` draws them. The small things
  the map strews evenly over open land (stumps, flowers, bushes) are drawn in some stretches only
  (`lonely`); the props themselves stay.
- **The grassland's plan.** `meadows.ts` says, from the world's seed and position alone, where a
  parcel with its hedges lies and what it is used for (hay, grazing, flowers), where a wild meadow
  flowers and in which one colour, where the belts of tall grass run along the ground's form, and
  where animals have trodden a path. The ground (`plains.ts`), the things (`places/plains.ts`, through
  a table's `plan`) and the herds and butterflies (`meadowLife.ts`) all read it.
- **What it costs.** A tile whose picture reads one ground only (`plainTile`) is painted without the
  blend of borders, and a layer that cannot show between four points of the lattice is not asked for.
- **Seasons.** A biome's file is a function of the season: flowers in spring, straw in summer, fallen
  leaves in autumn. Winter's snow lies in the hollows first, throws a thin shade at its far edge, is
  blue where the ground turns from the light, and long blades stand out of it.
- **Pictures of a biome's own.** `tools/land-sprites.mjs <biome>` cuts the sheets of
  `assets/source/land-<biome>/` into the atlas group `land_<biome>`; its header says how.
- **Looking at it.** `node scratchpad/land/paint.mjs out.png seed=777 at=12,42 zoom=1.5
season=autumn` paints a place of a real map under Node, with what stands on it, in half a minute;
  `--time` measures the painter on forty fixed chunks.

## Connected hills

`terrainRelief.ts` derives a shared corner lattice from existing hill/mountain tiles.
Discrete levels use 10 world pixels; hill interiors can reach two levels, mountain
interiors four. Neighbours share corner values and edge interpolation exactly.
Bilinear corner interpolation with bounded rounded crowns produces slopes,
shoulders, saddles, ridges and plateaus without internal triangle-fan creases.
Lighting samples a wider neighbourhood to soften tile-edge changes in slope.
Sparse small centre peaks and illustrated summit caps break the repeated hill stamp.
The original mountain artwork supplies the caps, with a softened lower contour.
Rocky surfaces are predominantly grass, with irregular world-space islands of the
existing rock material and grass tufts between them. Islands are fully rock inside
with a narrow irregular edge. Rock is mapped screen-aligned like the illustrated
tiles, at about six source pixels per screen pixel, so its painted boulder faces keep
the upper-left light of the mountain art instead of reading as rotated paving.
It is still ground texture: the concept's standing outcrops with vertical cliff
faces and silhouettes need separate outcrop sprites, not a surface texture.

This is a render-derived elevation system, not new gameplay gradients. Existing
hill cost/buildability rules apply. Rail and structure excavation constrains all
four corners and the centre to zero. The entire track footprint stays flat. Prop,
structure, person and effect anchors sample the same surface. Terrain mouse picking
uses its inverse projection. Mountain silhouette caps are decorative on unbuildable
terrain. Steep rail grades, tunnels and bridges across height bands are not introduced.

Terrain/biome/variant planes, generation hashes and save version are unchanged.
Shared heights are reconstructed deterministically on load from terrain and the
existing excavated footprints. World-space sampling preserves texture placement
when a saved map expands around its origin.

## Assets and regeneration

`npm run art:terrain` packages ten source surfaces into
`public/assets/terrain-surfaces.png` with a provenance manifest. Illustrated tiles
keep only the opaque centre window the sampler reads (`WINDOW`, matching
`SURFACE_WINDOW`) at native detail, area-reduced or linearly enlarged into
512×512 cells; rock keeps the whole image. Original grass,
forest, desert, taiga, swamp, sand, water and road art comes from `base-v1`.
`assets/source/terrain-production/rock-surface.png` was generated with built-in
ImageGen using the approved hill and mountain as style references. Exact request:
`assets/source/terrain-production/rock-prompt.json`. The user-provided red foundation
markup is retained as `foundation-reference.png`. The generated concept board in
`terrain-v4` remains reference material, not a production atlas.

## Verification and delivery

- 168 unit tests pass in this checkout, including rounded-crown continuity, edge
  continuity, whole-footprint excavation, projection stability/picking, shared source
  coordinates, detail variation, narrow blend invariants and sampling that never
  leaves the opaque painted tile. Existing generation golden hashes still pass.
- Typecheck, ESLint, production build and formatting checks pass. The existing
  large-bundle warning remains.
- `scratchpad/terrain-production/verify.mjs`: 256 chunks, no repaint during panning,
  a nine-chunk local edit, actual Builder track placement/removal, flat rail contact,
  stale-worker rejection, season tint preserving water, and disposal.
- `production.mjs`: normal production entry point (160×160 starting-region expansion),
  active painter and native fallback when the surface PNG is unavailable. No browser
  errors in either path.
- `capture.mjs`: ten actual generated 128×128 world renders, with 114 connected rail
  pieces and 20 structures, unchanged map planes and common human scale checks.
- Four controlled detail views, one cropped foundation close-up and the normal
  playable build are also in `scratchpad/terrain-production/gallery.html`.
- `sharpness/`: before/after pairs of the sharpness pass from the same captures.
- Delivery: `G:/DEV/Terepasztal/renders/terrain-production/` (copied by `publish.mjs`
  when that drive exists).

The full-map software-browser cache measured about eight seconds during QA; the
sharpness pass keeps base paint cost level (23 s against 26 s before, on a slower
Linux container). A double-resolution chunk costs about four base chunks. The
game continues using fallback tiles while it loads. Camera movement reuses the
cache. Exact timings depend on hardware and the number of revealed regions.

## Hills, rails on slopes and scatter (approved 2026-09-26)

- **Level height 1/4 of a tile side** (9.8 world px), chosen from the 1/10, 1/5, 1/4 and 1/3
  comparison. A tile edge rises one or two levels (seeded per edge); mountains reach four.
  Every tile is lit by its own slope, and rock shows on steep faces instead of random islands.
  `DEFAULT_RELIEF` in `terrainRelief.ts`; the earlier style stays expressible for comparison.
- **Rails no longer cut hills.** Built tiles keep the hill's corner heights and only lose the
  small crown. Straight track may climb one level across a tile; curves, switches, crossings,
  stations, buildings and placed decor need a level tile at any height (`groundAllows`,
  enforced through `Builder.groundCheck`). Track sprites pitch along their own axis; every
  train part and bogie stands on the surface under it, pitched along its own heading.
  Saves are unchanged: heights still derive from terrain.
- **Scatter** (`scatter.ts`): visual-only nature placed where it belongs — reeds on shores,
  young trees at forest edges, boulders at steep faces and mountain feet; flowers and bushes
  gather by `land/places.ts`. Seeded by world position; nothing on
  generated props, track, stations, buildings, decor or town paving. No map generation change.
- Evidence: `scratchpad/hill-levels/renders/` (level heights, `rails-climb-z*.jpg`).

## Locked hill style: terraces at 1/4 levels with rock banks (approved 2026-09-27)

`DEFAULT_RELIEF` = `{ step: TILE_SIDE_PX / 4, maxRise: 1, faces: true, shape: 'terraces',
bank: 0.5, rims: true }`. Every hill tile is a level plateau at its own level (9.8 world px per
level); neighbouring tiles differ by at most one level; the change is a rounded bank half a tile
wide, centred on the shared edge; banks show rock; rim light on slope tops, soft shade at feet.
Chosen from the comparison in `scratchpad/hill-levels/renders/shape-*.jpg`
("terraces-quarter"). The corner-slope style remains selectable for comparison only.

### Follow-ups on the locked style (2026-09-27)

- Rock only on stacked banks: a single one-level bank stays grass with an occasional noise
  outcrop; banks that stack two levels within about a tile, and every mountain bank, are rock.
  Boulders scatter along stacked banks. `everyBankRock` in the relief style restores the old rule
  for comparison.
- Dark ground takes only part of a slope's shade, forest ground at most half, or banks turned from
  the light show as black bands across a wood.
- The map's edge: an irregular coast of the sea's colour reaches in over the ground (`paintCoast`,
  `src/render/edgeCoast.ts`), under all that stands on it, and the strip past the edge starts from
  the same colour and fades in bands (`src/render/edgeStripMesh.ts`): an eighth of a tile wide near
  the map, half a tile farther out, round the corners in an L. No haze is laid over either. A line
  of the coast's colour, ten pixels wide, closes the seam along the two lower edges, where the strip
  is cut at the map's outline and the ground's last rows would show as a dashed line.
- Rock is as it was before 2026-12-20. A painted, graded and outlined rock was tried for a day and
  the author took it back: every mountain tile turned to stone, so the grassy tops and with them the
  steps of the mountain were gone, and it read as paint on a flat picture. Keep the grass on the
  treads and the rock on the steep banks: that is what makes a mountain look tall.
- The black wedges, straight cuts and slits seen at chunk borders are the landscape while it
  fills in, not seams: a painted chunk leaves clear pixels where a neighbour owns the ground, and its
  own fallback tiles were hidden already. `Landscape.covers` keeps them up until the ring of chunks
  round the tile is painted.
- The map's edge (follow-up): the sea is solid from just past the outline to a shore that wanders
  in from it by up to 0.6 tile (`coastShore`, deterministic, back on the outline at the corners), so
  the ground's last pixels no longer show as a dotted hairline, and the strip past it has one fill
  for ground and water, so no ghost of a tile shows in the dark.
- Borders wander (2026-12-20, critic T3). Where one material meets another the painter used the
  tile's own diamond, with a fine warp of a third of a tile, so a long border ran as a ruler-straight
  diagonal or as a regular stair. `borderWander` (`src/render/terrainMaterials.ts`) adds an offset
  of up to 1.1 tiles either way in three swells (0.55 over some eleven tiles bends a long border,
  0.4 over four makes it meander, 0.15 over one and a quarter roughens it): smooth noise of the
  world position alone, so every chunk and every worker reads the same one, its lattice turned off
  the tile axes so the swells are not square. A coast takes 65 % of it, eased in over the half tile
  beside the shore, and next to a river, a glacier or stone it dies away to nothing within two
  tiles (`calmOf`: the channel is cut to the tile's own geometry, and a mountain's edge has to stand
  where its steps are). It is draw time only: the terrain
  and biome planes, and so the map generation's golden hashes, are untouched. A bridge's picture
  is keyed to the tiles in `WATER_TILES` (four before and six past it), which make the water under
  it. Trees and other dressing still
  stand on whole tiles: the forest's _floor_ wanders, the tree sprites on it do not.
- The map's outer shore (follow-up 2): `coastShore` has inlets that cut up to 0.8 tile deeper than the
  slow swell, headlands between them that stay on the outline, and a ripple of 0.14 tile on the line
  (up to 1.5 tiles in; `COAST_TILES` is how far in the coast is painted again when ground moves). The
  sea of the edge (`SEA_RGB`, #123c57) is the open sea's own deep blue, so the map's water runs on into it.
- Open ground drifts (2026-12-21, critic round art2-3). The wander bends a border by a tile or so,
  but a biome's edge in the generated map runs dead straight over forty tiles and still read as a
  ruler line at the far zoom: sand rectangles, a taiga edge along one tile axis. `borderDrift`
  (`terrainMaterials.ts`) adds one very slow swell of up to 2.6 tiles (smooth noise some
  twenty-five tiles across, steepest a third of a tile per tile, so a border bends and never folds)
  on top of the wander, to the ground only: it is nothing within `DRIFT_FROM` = 2.5 tiles of water,
  ice or stone (a rock or mountain tile, whose relief the material has to follow) and whole from
  `DRIFT_FULL` = 6.5 (`driftShare`, from a chamfer distance per map, kept with its terrain plane like
  `calmOf`). So the shore, the river banks, the bridges' `REACH` and the stone's own edge are as
  they were; only borders between two kinds of open ground move. Draw time only. Trees and
  dressing still stand on whole tiles, so a forest's floor may now run up to two tiles past its
  trees or stop short of them.
- Still water has a shore line of its own (2026-12-22, `src/render/water/shore.ts`): the sea's and
  the lakes' tiles blurred over about a tile, the line moved by world noise in three sizes, and the
  middle of every tile given back to what the tile is. The painter, the bridges, the banks and the
  water's shader read this one function. A beach's inland border is made the same way. Rivers keep
  the channel cut to their tiles; the last tile opens into the line.
- The water is drawn by a shader over the painted ground (2026-12-22, `src/render/water/`): from a
  field of the distance to the shore, the depth and what the shore is of (`field.ts`) it draws the
  bottom, the water's colour by depth and its motion. `shader.ts` holds the contract its parts keep.
  Under its edge the painter goes on with the bottom for 0.6 tile (`bed.ts`). Without WebGL the
  painted water shows, as before.
- Islands and beaches (2026-12-22). The painter lays their sand in one family of colour, damp and
  darker at the water, pale and dry inland, with low dunes and wind ripples, and on an island its
  green over the sand in tongues (`Shore.green`), with a lit rim (`src/render/beachPaint.ts`).
  `src/render/isle.ts` sets out what stands there: stones that go down into the water on the weather
  side, palms and shrubs on the green, dune grass at the sand's edge, wrack at the tide's reach, and
  one spot to an island (one in about six tiles of a mainland beach) with a hut, a boat or a wreck.
  The pictures are the atlas group `isle` (`tools/isle-sprites.mjs`). All of it is a function of the
  seed, the position and the terrain, and gives way to whatever is built.
- What the shader lays on the map comes from three sheets painted once at the start, as numbers that
  repeat both ways: stones in groups and the floor of sand and weed (`bottomPaint.ts`), drawn as the
  camera sees them and lit from the upper left, and the swells, small waves and dashes of the open
  water (`surfacePaint.ts`), drawn with the wind blowing down the sheet. A group of stones shows or
  hides as a whole. A lake has the sea's colours and is only shallower (`LAKE_DEPTH`, `field.ts`).
- The water's drawing goes on seven tiles past the map's outline (`edge.ts`) and thins out over the
  edge strip, and the coast along the outline is part of its field: a shore with shallows and a
  bottom like any other. `paintCoast` is drawn only where the shader is not. Even where `coastShore`
  lies on the outline the water stands 0.36 to 0.8 tile in (`coastShallows`), seen through: such a
  tile is still land and may be built on.
- Dusk, night and rain change the water beyond the tint over the whole picture
  (`src/render/water/sky.ts`): at dusk violet deep water under a rose and apricot sheen toward the
  low sun on the left; at night blue-black open water with the moon's path, which keeps its place in
  the view; every boat's lantern, harbour lamp and lit window near water (`shoreLights.ts`) drawn
  out downward, and the lighthouse's beam; in rain a grey-green sea with rings and squalls. The
  glints, of three sizes, and the rings are painted once (`skyPaint.ts`) and come and go by their
  turn. A fair day costs nothing.
- The map's corners are round (2026-12-21): `coastShore` is the arc of a circle of `CORNER_RADIUS`
  = 4 tiles at each corner, the bays are broader (1.3 tiles) and the inlets deeper (1.3) than they
  were (0.6, 0.8), up to `COAST_WOBBLE` = 4 tiles in, and `seaCovers` hides a tree or stone whose
  base would stand in the sea (the sprites the ground carries cannot stand in water).
- Summit sprites fade into the rock over a band twice as tall. Plateau tops of grass ground stay
  grass, as in the locked version (`everyBankRock` keeps the locked bank rule selectable).
- Tile levels live in `src/world/elevation.ts` (hills 2, mountains 4, neighbours within one
  level). The tooltip shows the tile's elevation as a level; sea level is 0. No metres.
- Rails follow the incline rules in `docs/rail-inclines.md`: each straight line has one
  continuous height profile, track pieces bend with it as meshes, and bridges carry a level
  across dips. Curves, switches, stations, decor and buildings need a tile that no bank reaches
  into. Trains run at half speed on a climbing tile and 1.2x descending.
- Shipped (approved in review round 2): shaded slope grass (`bankGrass: dark`), levels 6% lighter
  each above ground (`heightLight: 0.06`), and snow by the tile's own biome: patches on the snow
  line level, full snow a level above (4/5 by default, taiga 3/4, desert 5/6).
- Shipped (round 3): `biomeTops`, mountain and rock ground between stones in the biome's own
  ground (desert sand, taiga moss).
- Shipped (round 4): `summitMatch: 1`, the summit sprites recoloured to the terrain rock and snow
  and lit with the height light of the level they stand on.
- Preview-only style flags: `shadows`; `paintedPeaks` (summits rise as ridged rock cones painted with the
  terrain's rock and snow instead of the illustrated sprites). Soil skirts were dropped. Renders and the train climb at 1/4
  vs 1/8 levels: `scratchpad/hill-levels/renders/look-*.jpg`, `train-*.jpg`
  (`climb.mjs`), review page `scratchpad/hill-levels/review.html`.
