# terepasztal

Isometric train logistics with a crafted roster. Vite + TypeScript + PixiJS v8, no other runtime
dependencies. Retro 2:1 isometric look with procedurally generated art.

```
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production bundle in dist/
npm test         # vitest, once
npm run lint
```

Every pull request runs typecheck, lint, tests, build and a formatting check
(`.github/workflows/ci.yml`).

## Development

Work is done by a team of role agents (Core, Engine, World, Gameplay, Rendering, UI/UX, Art, QA,
Verification) on task branches that merge into `develop`; `main` gets releases. `AGENTS.md` is the
entry point for anyone changing the code, `docs/process/lifecycle.md` the process, and `CORE.md`
the current state and decisions.

## Versions

See `CHANGELOG.md` for what each version and pull request added. Only `v0.1.0` is tagged today,
on `83a4c68` (the merge of pull request #6, in `main`); v0.2.0 to v0.8.0 are labels given after
the fact and have no tag. Every release from the next one on is tagged `vX.Y.Z`
(`docs/process/lifecycle.md`, step 9).

## Menus, tuning and editing

- **Main menu** on boot: continue, new game (seed, then a difficulty), game
  tuning, content editor, settings, and the level list (play, edit, delete, create blank or
  generated, import JSON). Esc or the Menu button opens the pause menu in play.
- **Game tuning**: live sliders for economy, contracts, trains, time, weather, events and map generation;
  stored with the save.
- **Content editor**: edit or add locomotives, wagons, cargo, stations, contracts, decor and track
  data inside the client; applies on reload, export/import as JSON.
- **Level editor**: paint terrain, build anything for free, set the player's start, save and
  play-test levels; export/import as JSON.

## Gameplay loop

- **Resources** replace money for building: water, wheat, stone, wood, and later coal, oil, iron.
  A **difficulty** is picked when a game starts and stays with the save. **Easy**: one shared stock,
  no warehouses, simple chains. **Normal**: full chains; goods wait in warehouses and town stores
  until a train takes them to a depot, and what a depot holds joins the shared stock, which pays
  for building anywhere; a works within 8 tiles of a depot works from that stock and into it. **Hard**: full chains and no shared stock; each store keeps its own goods
  and building takes material from a store within 24 tiles. The top bar shows the stock (Hard: the
  selected store). Crews eat wheat every day; run out and production halves, trains slow. Running
  out of money ends the game (bankruptcy).
- **Depot**: an engine shed. A new game starts with a one-track Narrow Depot (the two-by-two,
  four-gate Depot when Narrow Gauge is barred in tuning); another depot is allowed per nine chunks
  of land. New trains roll out of the depot you pick, and each depot is a store of its own.
- **Towns**: a Town Station (25 tiles from any other) with a Townhouse and a Warehouse within seven
  tiles founds a town; name it when placing (rename any time). Stations inside carry the town's
  name, the overview colours its reach and the left-hand panel lists population, output and use.
- **Ages**: every game starts in the **Steam Age**. The next age is ready once its goals are met
  (in `src/data/ages.json`, checked every in-game hour). Every goal counts residents whose needs are
  met, in houses of a level or above: the **Diesel Age** 330 at level 1, the **Electric Age** 700 at
  level 2, the **Nuclear Age** 1,300 at level 3, the **Magnetic Age** 600 at level 4 and the
  **Hyper Age** 400 at level 5, on Normal. The Hyper Age is the last one, and the game goes on in
  it: there is no final goal and no end screen. A
  ready age does not begin by itself: a button beside the date ("Enter the Diesel Age") opens a
  screen with its picture and what it brings, and you enter it there. Each age unlocks its works,
  stations, station levels, contract templates and lines; the top bar shows the current age and
  hovering it lists the goals with progress bars.
- **Bridges**: a wooden bridge carries the Narrow Gauge, Branch and Main Line; the Trunk Line runs
  only on a stone bridge (`maxLine` of the bridge in `src/data/buildings.json`).
- **Works**: Charcoal Kiln (wood → coal), Stone Grinder (stone → iron), Oil Refinery
  (coal + water → oil), Power Plant (coal or oil + wood + water → power). The Market (`K`) buys
  and sells any resource for money; fuel prices (oil, diesel, crude) wander up to ±40 % on a slow
  daily walk.
- **Production chain** (set by the difficulty, stored in the save): **Simple** (Easy) is the
  above. **Full** (Normal and Hard) adds a second data set (`src/data/*_full.json`, entries marked
  `supply: "full"`): Colliery on coal seams (marked on hills), Iron Mine and Ironworks (iron ore +
  coal → iron), Oil Derrick on oil seeps → Refinery (crude → diesel), Sand Pit (every train
  spreads a little sand for grip), Copper Mine → Wire Mill (wire for electrification). Diesel
  engines burn diesel instead of oil, and warehouses only refuel trains from what other trains
  brought them.
- **Fuel**: steam burns coal (or wood) and water, diesel burns oil, electrics need power and a
  live Power Line network (poles within two tiles of each other and a Power Plant). Tanks fill at
  Depots, at stations near a Coaling Stage or Water Tower, and from a town Warehouse's own store
  (topped up from the stockpile in the Simple production chain); a train never starts a leg it
  could not finish and still reach fuel from.
- **Trains**: Static **Schedule** follows your stop list (load, unload, wait full, dwell times,
  refuel, direction). Dynamic **Production** sweeps producers into warehouses, **Collection**
  empties warehouses into depots, **Transport** carries passengers between towns; all three
  re-plan at every stop and refuel on their own.
- **Traffic**: single track is handed out in whole sections, so trains never meet head-on inside
  one; waiting trains pull into sidings and loops, idle trains make room. Stuck trains raise a
  notice; the debug panel and `game.traffic.report()` give the statistics.
  Stops, load/unload, wait for full, refuel and departure direction are edited in the train
  details. The right-hand panel lists the trains on screen (all of them in the overview) with
  tanks, use per tile, fuel type and weekly estimates; hover one to trace its path.
- **Chunks**: the map is bought chunk by chunk from the overview (M). Owning a chunk reveals all
  eight neighbours; prices grow with distance from the start. Buying at the edge grows the world
  by a ring of chunks, without end.
- **Biomes**: plains, forest, desert, taiga, swamp and ocean are climates that change production,
  track cost, water use and speed (see `src/data/biomes.json`). Lake, River, Beach and Mountain are
  landforms laid over them: pumps draw more from a lake or a river; a beach gives quarries less and
  pumps salt water; a mountain gives quarries more, costs half again for track, slows trains and
  leaves pumps little. Rivers run from the hills into lakes or the sea, over waterfalls, and
  glaciers on the high mountains feed them; islands are generated too.
- **People**: the population idles around its buildings by day, gathers nearby and waits at
  stations for coaches; towns produce passengers who pay a fare when they reach another town.
- **Alerts and Advisor**: blockers show up as icons in the alert bar, one for each kind, and as
  markers on both maps; a click on an icon goes through them, and the Notifications screen sets
  what each kind does. The Advisor (top right) explains what to do and can be silenced.
- **Lines**: six kinds of track. **Narrow Gauge** (1×1 curves) is its own gauge and joins only
  narrow. **Branch**, **Main** and **Trunk Line** make up the standard network (curve and switch
  footprints 2×2, 3×3, 4×4) and are built from the Steam, Diesel and Electric Age; track upgrades
  one line at a time (`U`, `Shift+U`). **Maglev Guideway** (Magnetic Age) and **Hyperloop Tube**
  (Hyper Age) are networks of their own, and neither crosses another line of its kind on the level.
  Cost multipliers run 0.6, 1, 1.5, 2.5, 4 and 4 (`LINES` in `src/world/track.ts`). Every footprint,
  radius and cost derives from the line's number `n`.
- **Hyperloop** (Hyper Age): the tube stands on high pylons and runs straight only. It passes over
  other lines, roads and water without a bridge, and what runs below never waits for a pod. Pods
  are bought and kept in **Tube Terminals**, which also feed their straight stretch from the power
  grid; pods take no wire, carry people and light goods, and passengers board at Stations beside
  the tube. Two such Stations at least 40 tiles apart get long-distance travellers, three times
  their passengers, as far as the people living around them go.
- **Ground, bridge and tunnel:** with a straight of any line in hand, the buttons or `B` choose the
  way. A bridge passes over everything, a tunnel under it, each one drag with a ramp at each end; on
  the ground the game puts a bridge in by itself where the line may not cross another
  (`docs/railway-guide.md`).
- **Luxury** (Hyper Age): the Luxury Works makes luxury goods of electronics and plastics, which
  the people of a level 6 House ask for.
- **Track planner**: drag lays straights; clicking the Track tool on one tile and then another
  lays the cheapest route between them, with the line's curves, a bridge where it meets water and
  a tunnel through ground it cannot climb. The ghost prices the whole, which is laid whole or not
  at all.
- **Switches**: besides the two-way switch there is a three-way switch (one line splits three
  ways) for several lines.
- **Bridges**: raised platforms over water, wood or stone, each with a weight capacity; a
  consist over four fifths of it crosses at half speed, a heavier one cannot cross. Decks can be
  raised.
- **Drill and tunnels** (from the Diesel Age): the Drill digs rooms into mountains on four floors
  (0 to 3; `[` and `]` change the floor) and a Ramp mode digs a way between floors (Shift: down).
  Track and works can be built on dug tiles, and portals make themselves where a line comes out.
- **Track wear**: Narrow Gauge, Branch, Main and Trunk Line pieces wear with use; a piece at zero
  closes to traffic. Mend it with the **Repair** tool (instant, dearer) or send **maintenance
  trains** (a maintenance wagon or locomotive from the depot) that look after the worst pieces.
  Maglev and Hyperloop do not wear.
- **Rolling stock in train classes**: Corvette (narrow), Frigate, Destroyer, Cruiser and Carrier
  (standard), Hydrofoil (maglev), Submarine (hyperloop). A class runs on its line or any bigger
  one of its network; a badge shows what a vehicle needs. Bodies are rigid and never change
  length; bogies sit at fixed distances along the rails and the body centres itself on the track
  (`src/sim/body.ts`). A compatibility table built at boot from reference curves decides what
  fits, and the depot says which gate a consist can leave by and why not.
- **Crafting**: unlock a recipe with money (three cards, keep one), craft copies with iron, wood,
  stone and coal; failure chance grows with quality. Unlimited copies; spares level a model.
- **Electrification**: third rail, catenary and HV catenary over track, live within reach of a
  battery on a powered pole grid; batteries have a throughput the trains under them share.
- **Towns grow**: townhouses build in stages, hold 10 / 25 / 50 residents by level, fill slowly
  while fed and spawn near track and other houses as traffic grows.
- **Semaphores**: home and distant arms on a post, animated between danger, caution and clear.
- **Roster**: about fifty locomotives from the Rocket to the TGV, including maintenance engines,
  and wagons of several kinds plus service carts (coal, fuel, battery) that stretch a matching
  engine's range.
- **Weather and seasons**: rain and fog come and go, and wind runs from calm to storm on a curve
  fixed by the map seed; rain makes wind likelier. Trees, flowers and grass bend in the gusts that
  run over the map. Valley mist lies on water and low ground. Four seasons of six days each (tuning)
  shift the odds of rain and fog and change what some stations produce. Fruit trees blossom in
  spring, leaves turn and blow off in autumn, and in winter it snows instead of raining, with snow
  on the ground, the trees and the roofs.
- **Ice**: the frost of winter builds up day by day, faster while it snows, and closes the waters
  one after another: ponds first, lakes from their shores inward, brooks before large rivers, the
  taiga long before the plains, the sea only on a cold coast, and the desert never. Rivers carry
  plates of ice, and in spring the ice breaks up and drifts off. A harbour that is frozen in lands
  about a third of its catch and its boats wait at the jetty; from level 2 its tug breaks a way out.
  People skate on frozen water near their houses and fish through holes by a frozen harbour.
- **Events and situations**: ten small events ask a question with choices and a pop-up (off in
  tuning). **Situations** last days: a snowdrift, a flood or a depot strike shows a progress bar
  and several approaches you can switch between at any time, each with its own speed and price;
  staging points pause for a choice. The Situations window and a chip under the alert bar list
  the running ones and how earlier ones ended. Failing costs time, never money.
- **Research**: a Laboratory within seven tiles of a station takes the goods of the age off the trains
  that unload there. Three fields run side by side (track and traffic, engines and energy, town and
  industry); each finished card offers up to three more, and each changes how something you already
  have works: steam engines that burn wood, track that gives back its full list price, works that stay
  open while they are upgraded. 18 cards for the Steam and Diesel Ages, then small repeats.
- **Landmarks**: twelve rare sites (an overgrown bathhouse, a stormglass observatory, ...) hide on
  the map. A station within seven tiles spots and surveys one; then salvage it for goods, or
  deliver what it needs to restore it for a lasting bonus.

## Controls

| Action   | Keys                                                                                                                                |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Pan      | WASD / arrows / middle-drag / edge scroll                                                                                           |
| Zoom     | mouse wheel (0.5x-4x); past 0.5x it goes on out, at the same angle, to the overview of the whole known land                         |
| Overview | `M` toggles it (Esc, scroll in or click the map to return); `R` records stops for the picked train, `Enter` finishes                |
| Build    | `1`-`5` open a category, `1`-`9` pick an item, `Tab` / `Shift+Tab` next / previous item, `Q` `E` type, `Shift+Q` `Shift+E` category |
| Place    | drag to lay straights, or click two tiles for a route, `R` turn, `U` / `Shift+U` upgrade / downgrade track, `[` `]` Drill floor     |
| Remove   | `X` demolish, right-click / Delete remove, Esc close the tool                                                                       |
| Undo     | Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo, or the buttons in the top bar                                                             |
| Time     | Space pause, `+` `-` faster / slower, or the speed buttons in the top bar                                                           |
| Screens  | `F` depot, `C` contracts, `G` craft, `V` roster, `K` market, `L` research, `` ` `` debug; Esc closes the top one                    |

## Layout

- `src/engine` loop, camera, input, iso math, atlas pipeline, audio hooks, RNG
- `src/world` map generation, tiles, regions, track graph, pathfinding
- `src/sim` clock, economy, stockpile, stations, buildings, power grid, trains, fleet, traffic control, towns, contracts, build rules, save format (versioned, migration registry, unknown fields preserved)
- `src/gacha` items, inventory, crafting
- `src/render` world, overview, trains, fx
- `src/ui` DOM overlay screens and panels
- `src/art` procedural placeholder generators (one file per atlas group)
- `src/data` all content as JSON

## Assets

Sprites are generated at runtime by the procedural generators in `src/art`, following the art
direction in `docs/art-direction/README.md`: pastoral industry and folk warmth, one upper-left
light, broad colour clusters and selective contours. Sound effects are synthesized by the Web
Audio synthesizer in `src/engine/synth.ts`. Nothing is taken from other games. Sprites and
individual sound effects can be overridden file by file (see below).

Music follows the age. The Steam Age plays its own four tracks (`STEAM_TRACKS`, in
`public/assets/audio/music/steam/`); every later age plays the general four (`GENERAL_TRACKS`: Pastoral
Pulse and its three arrangements Meadow Bell, Slow Siding and Open Line, in `public/assets/audio/music`)
until it gets files of its own. Titles are in `src/engine/musicPlaylist.ts`. A set opens on its first
track once a tab, as `sessionStorage` remembers, and then plays all its tracks in shuffled rounds. Each
of the six ages can have its own set in `public/assets/audio/music/<age id>/`. Entering an age with a
different set crossfades the track playing into that set's first track over four seconds, and the
age-up sound ducks the music over it as it does any music; going from one age to another with the
same set changes nothing. A loaded game starts on its age's set at once. If every file of an age's
set fails to play, the general set takes over, and if those fail too, the synthesized ambient loop in `src/engine/synth.ts`
plays, so a build without any music file still has music. The top bar shows what plays, with back,
pause and forward. The Audio screen sets the volumes, Master over Music and Effects and Effects
over Weather, Environment, UI, Building, Trains and Events, each row with a slider and a switch
(`src/engine/audioGroups.ts`).

## Replacing placeholder art

Each atlas group (`terrain`, `props`, `track`, `structures`, `rolling`, `wagons`, `fx`, `icons`,
`people`) is loaded from `public/assets/<group>.png` + `public/assets/<group>.json` when present
and generated procedurally otherwise. The JSON is
`{ "frames": { "<name>": { "x", "y", "w", "h", "ax", "ay" } } }` where `ax`/`ay` is the anchor in
pixels from the frame's top-left. Frame names are listed by the generators in `src/art`.

Drop `public/assets/audio/<event>.ogg` (event names in `src/engine/audio.ts`) to replace a
synthesized sound. Music files are listed by path in `src/engine/musicPlaylist.ts`: `GENERAL_TRACKS`
is the set of every age without files and `AGE_MUSIC` holds each age's set, keyed by the age ids in
`src/data/ages.json`. To give an age its own music, put the files in
`public/assets/audio/music/<age id>/` and list them under that age as
`/assets/audio/music/<age id>/<file>.mp3`; the first one listed plays first.

## Modelling tools

`.mcp.json` wires Claude Code up to MCP for Blender and Chrome DevTools MCP. MCP for Unity is not in
the shared files: Unity's own setup registers it on each machine, since it only answers where Unity
runs. `docs/mcp-setup.md` covers the same for Codex, the Blender addon, the Unity package and its
per-machine registration, and the camera, facing and anchor rules that make a Blender render drop
straight into `public/assets`.

`npm run pack-atlas -- <group>` packs a folder of rendered frames (`art-src/<group>/*.png`, with
one `atlas.json` carrying the group's anchor) into `public/assets/<group>.png` + `.json`. It trims
each frame, corrects the anchor for the trim, and is deterministic, so re-packing unchanged art
changes nothing. It copies `partial` and `resolution` from `atlas.json`, and refuses to overwrite a
`<group>.json` that holds frames or a resolution the pack does not supply (`--replace` forces it).

In a dev build the PixiJS browser extension can inspect the scene graph; the hook-up is stripped
from production bundles.

`docs/live-loop.md` describes the tight loop: Claude Code running locally with voice dictation
against the dev server, where an edit reloads the page and the running game carries over instead
of starting again.

See `MILESTONES.md` for progress notes and the post-merge fix pass.
