# Térkép: one camera from the field to the countries

Author: Zsolt, with Claude. Date: 2026-11-01.
Status: the design was approved in chat on 2026-11-01. This written spec awaits the author's review.
It changes no code.

Evidence: the throwaway trial on `rendering/map-trial` (`G:\DEV\wt\map-trial`, never merged) and its
shots in `renders/ui-redesign/map-trial/`. The author tried it and said "Jó lesz így a térkép".

## 1. Goal and non-goals

**Goal.** The Large map goes. In its place the normal camera zooms out through five ranges, from the
model railway to a political map, in one view with layers. Everything the Large map could do works
on the far ranges. The name is Térkép in Hungarian and Map in English.

**What the author asked for:**

- The five ranges of section 2.
- Town borders along tile edges.
- Rails coloured by line type, as their icons are: Narrow green and so on.
- Trains that can be followed on the far ranges, showing their class, how many engines, and the
  consist with what it carries.
- Country borders that are logical: a clear answer to how far a country reaches.

**Decided in chat:**

- Counties and countries are cartography and statistics, not game rules.
- One view with layers, no separate screen. The wheel is the transition.
- Ranges split the span from zoom 0.5 to map fit into four equal log steps, so a growing map keeps
  all five.

**Non-goals, for later and undecided:**

- Town management: the next spec, after this one. It replaces the town list described here.
- Towns joined economically, sharing stores and specialising. The recommendation is a group of towns
  the player forms, not one tied to generated country lines, which could split a network unfairly.
  This spec gives it nothing to depend on.
- Hand-drawn territories and multiplayer borders.

## 2. The five ranges

`t` runs from 0 at zoom 0.5 to 4 at the zoom where the whole map fits, in equal steps of log zoom.
Every change follows the eased zoom, so stopping halfway holds still.

| Range | `t`            | What shows                                                                                                                                           |
| ----- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | above zoom 0.5 | Everything, as today                                                                                                                                 |
| 2     | 0 to 1         | Trees, houses, buildings and scatter have gone. Tiles, biomes, real track, stations and trains stay. Town borders, town names and train chips appear |
| 3     | 1 to 2         | Real track, stations and trains give way to coloured lines, dots and train triangles, over the terrain                                               |
| 4     | 2 to 3         | The paper map, flat, tinted by county, with county borders and names                                                                                 |
| 5     | 3 to 4         | Tinted by country, with heavy country borders and country names. County borders stay faint                                                           |

The trial's numbers stand: fades centred on `t` = 1, 2 and 3 with a half width of 0.16; objects fade
over `t` 0 to 0.32, so nothing changes at zoom 0.5 and above; wheel stops at `t` 0.35, 1.35, 2.35,
3.35 and 4; fit margin 0.92, and the fit stays at or under zoom 0.3 however large the window is.

## 3. Camera and input

- **Wheel.** Zooms about the pointer through the far stops, eased at the trial's rate. A followed
  train stays in the middle and stays followed on every range.
- **`M`.** Flies to the start of range 4 in 0.9 s, and back to where it left from. A flight drops
  following.
- **Pan.** Keys, edge scroll and middle drag work on every range. The camera clamps to the map.
- **Build tools.** They work on ranges 1 and 2, which show the real ground. A tool in hand stops the
  wheel at range 2, so a scroll never loses it. `M` puts the tool down and flies, as it does today.
- **Build bar.** It hides from range 3 and returns below it, following the `symbols` fade.
- **Tile tooltips.** They stop from range 3.
- **Window resize or a grown map.** The far stops are worked out again. The camera keeps its stop.

## 4. What the map draws

**Rails.**

- Each line takes its icon's bed colour, `--line-narrow` to `--line-hyperloop`. Pixi reads the same
  values from one table, and a test holds that table to `style.css`.
- Width grows with the line: 3, 4, 5.5 and 7 px on the screen for Narrow, Branch, Main and Trunk, 7
  for Maglev and Hyperloop.
- Every line has a cream casing, so the dark Trunk Line stands clear of the dark borders.
- The line's own icon repeats along it about every 160 screen px on ranges 3 and 4, so nobody has to
  learn the colours. It goes on range 5.
- A switch tile draws each branch in its own class.

**Stations.** Dots as in the trial: a town is a cream ring with its colour at the centre, a depot a
square, anything else a small circle. A warehouse keeps its fill mark from the Large map.

**Town borders.** The border runs along tile edges. The tile set is `TownRegistry.townAt`'s, so
overlapping reaches split as they do in the game. One neutral line, dark with a cream core, on
ranges 2 to 5. Hovering or selecting a town fills its area lightly and draws the line in the town's
colour. No other colour coding. On range 2 and 3 the line follows the ground, on the paper it lies
flat.

**Labels.** Town names as plates over the terrain and paper labels on the paper. County and country
names shrink with the map on the screen and step aside for a town's name, as in the trial.

**Train marks.** From range 3 a small triangle on the line stands for the train, in its stripe colour
(`TRAIN_COLOURS`), pointing where it runs. From range 2 a chip stands above the train, in screen
pixels:

| Range | Chip                                                                                                                                                             |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2, 3  | Class icon, engine count, then one small block per wagon holding its cargo's icon. A wagon that is empty is a hollow block. Past 6 wagons the blocks end with +N |
| 4     | Class icon, the main cargo's icon, wagon count                                                                                                                   |
| 5     | No chip: the triangle alone                                                                                                                                      |

- The main cargo is the one on the most wagons, the first on a tie, none when all are empty.
- Trains that would overlap merge into a chip that says "3 trains". The selected train never merges.
- Hovering a chip or cluster gives a tooltip: name, the consist picture (`consistStrip`), cargo and
  next stop. A cluster lists its trains. Clicking a cluster zooms in one stop about it.

## 5. Counties and countries

Both are worked out from the seed in world coordinates and never saved. A tile keeps its county when
the map grows.

**A county** is about one chunk of land.

- Seeds lie on a jittered grid of 32 tiles in world coordinates, as in the trial.
- Each seed floods outward over its own fixed square, 48 tiles out from the seed on every side. The
  tile goes to the seed that reaches it cheapest.
- A step costs 1 on open land, more on hills and rock, 5 on a mountain, 8 on a river or lake, 12 on
  the sea. These are starting values, tuned on the review page.
- Crossing a barrier costs more than walking round it, so borders settle on rivers, ridges and
  coasts without any special rule.

**A country** is about five counties, and it ends at the first big natural barrier.

- Seeds lie on a coarser jittered grid of 72 tiles.
- Each county joins the cheapest country seed. The cost between two neighbouring county seeds is
  their distance plus the barriers met on the straight line between them.
- A country's border is therefore always a county border.
- A large island holds a country seed of its own and becomes a country. A small island has none and
  joins the nearest country across the water.

**Stability.** The flood must not read anything that depends on how far the map reaches.

- It reads the ground before streams, which depends on the world tile alone (`Field` in
  `mapgen.ts`, its `GROUND` stage), plus the river plan of the 11 x 11 chunk river region, which is
  the same for every map.
- Short streams beyond that region are not borders.
- This needs a small new export from `mapgen.ts`, which can read the ground outside the map.
- The result is tested: a grown map gives every old tile the same county and country.

**Drawing.** A border is drawn on a tile edge between two areas. Sea and lake tiles carry no border,
and a river tile counts as land, so a border along a river stays visible on its bank. The paper
takes the county's tint on range 4 and the country's on range 5, water excepted.

**Names and colours.**

- Lists in `src/data/mapNames.ts`, proper nouns, the same in both languages: about 60 county names
  in the style the mock used, and about 36 invented country names.
- A name comes from the grid cell through a fixed shuffle, so it repeats only far away and stays put
  when the map grows.
- Colours come from the cell as well, so neighbours differ. Blues stay out: on paper they read as
  water.

## 6. What moves from the Large map

| Today                                                                    | On the Térkép                                                                                        |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Buy a chunk: hover shows the price, click asks to confirm                | The same on ranges 3 to 5, with the chunk outlined on hover                                          |
| Uncharted land                                                           | Shaded on the paper, and as it looks today on the terrain                                            |
| Click a train: select, trace its path. Click again: go there             | The same on ranges 3 to 5, on a chip, a cluster's list or a triangle. Going there flies to range 1   |
| `R`: record a route by clicking stations, Enter or `R` ends, Esc cancels | The same, with the same banner                                                                       |
| Click a station: go there                                                | Opens its panel. A second click flies there, as with a train                                         |
| Click empty ground: go there                                             | Nothing: the wheel is the way in. It closes a selection                                              |
| Contract lines, alert markers, power lines                               | Layers, section 7                                                                                    |
| Town list on the left                                                    | Shown from range 3. Go still works, and pans instead of leaving the map. Town management replaces it |
| An alert's Go: pans the map and stays                                    | The same on ranges 3 to 5. On ranges 1 and 2 as in the field today                                   |
| Hovered train's predicted path                                           | Drawn on the map                                                                                     |
| The menu's Large map                                                     | Map, with its `M` key                                                                                |

`OverviewRenderer` and the `viewBlend` state machine are removed once everything above works, along
with the strings and CSS only they used. 23 files name the overview today: panels, the outliner,
follow camera, keymap, menu bar, tooltips and the Guide among them. Each is checked.

## 7. Layers and statistics

**Layers.** A small panel from range 3, with switches kept in the settings:

| Layer          | Default |
| -------------- | ------- |
| Trains         | on      |
| Contracts      | on      |
| Warehouse fill | on      |
| Power lines    | off     |

Lines, stations, towns, alerts and borders always show.

**Statistics.** Hovering land on range 4 gives its county, on range 5 its country: the name, towns,
population, stations, trains inside, and track length by line. The numbers are counted as the
tooltip opens. Clicking a county or country does nothing yet.

## 8. Saves, text and the Guide

- The saved camera keeps `zoomIndex`, which may now be negative for a far stop. An old save has
  none and loads as it did. A far stop past the end falls to the last one.
- Layers are settings, not part of a save.
- All text goes in `strings.ts` and `strings.hu.ts`.
- The Guide's map page, the key lists and the hints are rewritten to match, and anything that says
  Large map or field view changes.

## 9. Structure

- `src/engine/mapRanges.ts`: ranges, stops and fades, pure.
- `src/world/cartography.ts`: counties and countries, pure, run in a worker at load. Until it
  answers, ranges 4 and 5 show the paper without borders.
- `src/render/map/`: one file for each of paper, lines, borders, marks and labels, under a `MapView`
  that takes its facts through a small interface, as the overview's source does.
- A chip model, pure: a train's facts and a range in, what to show out. Clustering is pure as well.

**What the trial did that must not stay:**

| Trial                                             | Real version                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| A demo world built past the rules                 | Real saves and rules only                                           |
| Far zoom not saved                                | Saved, section 8                                                    |
| Rails and borders rebuilt as the zoom moves       | Built when the track or the data changes, never because of the zoom |
| Dots and icons redrawn into `Graphics` each frame | Pooled sprites, moved each frame, no heap churn                     |
| Cartography on the main thread                    | In a worker                                                         |
| Trains and stations moved to a `keep` layer       | They stay in the depth-sorted layer. Objects fade in place          |
| Nothing clickable on ranges 3 to 5                | Section 6                                                           |
| Placeholder names, 12 cycled county names         | Section 5                                                           |

**Performance.** 60 fps at 1080p on every range, moving and still, on a 16 x 16 chunk map with 50
trains. No steady heap growth. The landscape's painted chunks stay within their cache limit on
ranges 2 and 3 and are not drawn once the paper is opaque.

## 10. Testing

**Unit tests.**

- Ranges and fades: `t`, stops and monotonic fades, on small and huge maps.
- Cartography: every tile has one owner; a grown map keeps every old tile's county and country;
  with a fixed seed, more border length lies on barriers than in the trial's plain nearest-seed
  areas; a country is a set of whole counties; names stay when the map grows.
- Chips and clusters: what each range shows, 0 wagons, more than 6 wagons, mixed and empty cargo,
  the selected train staying out of a cluster.
- Line colours against `style.css`.
- Keys and tools: `M`, the wheel stopping at range 2 with a tool in hand.
- Saves: a far stop round trip, an old save.

**Render checks.** Real Chrome on the real GPU, per the machine rules. All five ranges and the band
between each pair, at 1280 x 720 and 1920 x 1080, on a 5 x 5 and a 16 x 16 chunk map, go on a review
page for the author before the look is locked. The frame rate is measured on the same runs.

## 11. Order of work

Each step leaves the game working, and the Large map stays until step 4.

1. Cartography, pure and in a worker, with its tests and a debug view for tuning the costs.
2. The far camera and the objects' fade, ranges 1 and 2.
3. The map look: paper, lines, town borders, dots, labels.
4. The Large map's functions move over, then it is removed.
5. Train marks, chips and clusters.
6. Layers, statistics, names, the Guide.
