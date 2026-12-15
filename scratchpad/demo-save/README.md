# Demo save: late Diesel, Electric Age

A game to show the project with, built on `develop` as it stood on 2026-12-15 (save version 33).
Seed 444, Normal difficulty (the full production chain), day 152, 25 chunks owned on a 7×7 chunk
world, four towns, 39 stations, 14 trains.

| File                                 | State                                                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `late-diesel-electric-age.save.json` | **A.** Electric Age. Everything for electrification stands, but the pole grid is one pole short, so no battery is powered and no wire is live.      |
| `late-diesel-powered.save.json`      | **B.** The same world a few days on: the grid closed, more plants, a TGV and a V63 under the wire. A powered battery is the Nuclear Age's one goal. |

## Loading

With the dev server running (`npm run dev`), open
`http://localhost:5173/scratchpad/demo-save/load.html` and pick a save. It replaces the game the
browser would continue (the autosave under `terepasztal.save`); saved slots are untouched.

Without the dev server (a production build, another machine): Settings › Import from text, and
paste the file's contents.

## Why A stops one pole short

The Nuclear Age opens at one powered battery (`src/data/ages.json`), checked every game hour. A
game with a live wire is therefore never in the Electric Age for long. In A the Power Plant stands
three tiles off the pole line: a Power Line on tile **110,107** (between the plant and the poles
north of it; the debug panel, `` ` ``, shows the tile under the cursor) powers all seven batteries,
the wires go live, and the next hourly check opens the Nuclear Age. The electric engines wait in
the roster: TGV, ICE 1, Taurus, V63, Kandó V40, Re 460 and the narrow NKLJ AEG.

## What is on the map

Tile coordinates, as the debug panel shows them.

| Where                                     | What                                                                                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hub, 99–131,103                           | Kisvasút: through line with a 20-tile passing loop, platforms at its middle, the Depot on two dead-end leads, water tower, coaling stage, fuel pump, Windmill, Colliery, Refinery     |
| West line, row 103, then column 42        | Homokvár (levelled site), loops, Lumber Yard and Farm Halt in the north-west, Kiln                                                                                                    |
| Express tracks, rows 106–107, x 56–103    | Two Trunk Line tracks from the Express Depot (gates laid as Trunk first, so Destroyers and Cruisers can leave): the Deltic express in Transport mode, a Big Boy on the goods track    |
| South line, column 102                    | Level crossings over both Trunk tracks and the narrow gauge, a stone bridge over the channel, Déliszeg, Ironworks, Wire Mill                                                          |
| Quarry spur and tunnel, row 145, x 52–101 | Quarry, Iron Mine and Copper Mine on levelled ground beside the rock field, mountain track over it, a 13-tile tunnel with cuttings under the ridge, a Farm Halt beyond                |
| Lake line, row 151, x 106–176             | A 21-tile stone bridge (platforms reinforced to levels 2 and 3), Tópart, the Tópart Depot                                                                                             |
| Landmark branch, column 171               | The House Between Seasons: surveyed, restoration under way, supplied by the Restaurátor train; a three-way switch and three stub roads at 170–172,182                                 |
| North line                                | Two Farm Halts and a halt; worn rail at 108,80–92 for the maintenance train                                                                                                           |
| North-east line                           | Quarry at 156,72                                                                                                                                                                      |
| East shore line                           | Off the east line down the shore to the forest: a halt, a Lumber Yard, the end halt Erdőszél                                                                                          |
| Garden railway, row 111                   | Narrow gauge either side of the first depot, Lumber Yard, Farm Halt and Water Pump, third rail                                                                                        |
| Power, row 105                            | Seven Batteries and the pole line from x 56 to 130, Power Plant at 111,109, Hydro Plant at 98,114; high-voltage catenary on the express track, catenary on the through and west lines |
| Roads                                     | Hub street on row 108, a road south down column 110 over the narrow gauge on the level and over the channel on a wooden road bridge                                                   |
| Semaphores                                | Three posts on the express track at 72, 76 and 86,106                                                                                                                                 |

Also in the save: 6 contract offers, standing market deals, a roster of 100 vehicles with levelled
favourites and 50 known recipes, four oil derricks on seeps, ground lowered with the Lower tool at
four sites.

## How it was built

Not by hand, and not by writing a save file: `build/` drives the running game through its own
parts (the Builder, the route planner, `Fleet.create`, the Drill), with the Builder's `free` flag
set as the level editor sets it, and exports with `Game.exportSave`. `build/rebuild.sh` replays it
from `build/base.save.json`, a new game on seed 444 that bought its 16 extra chunks through
`Game.buyChunk`. Money, age, day, stock, residents, house and station levels and track wear are set
directly (`st0.js`, `st4.js`, `st6.js`, `st7.js`).

Two things the build learned that a player would want to know:

- A train only turns round when no way on exists, however long the way on is. A line closed into a
  ring therefore sends shuttles the long way round and into each other. The east shore line stops
  a few tiles short of the lake line for that reason, and every shuttle's end stops say Reverse.
- A train halts with its head at the platform, so a platform near a switch leaves the consist
  across it. The platforms here stand at the middle of long loops, on the through track's side.

## Limits

- The traffic was run for 20 game minutes after the build and again after each load: every train
  kept moving, with two counted deadlocks that cleared by themselves. It was not run for hours.
- Built and checked in a container with no GPU. SwiftShader's texture limit leaves the track atlas
  black there, so the track was checked through the track graph and the trains, never by eye.
- B is in the Nuclear Age, as the game's own rule makes it once a battery is powered.
