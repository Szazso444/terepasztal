# Tunnels 2b spike: how big is the floor in the track key

Author: World agent, for issue #792. Date: 2026-12-09.
Status: report. It changes no code.

Answers the spike that section 3 of `2026-12-01-tunnels-step-2-design.md` asks for before 2b is
committed to. Step 2a (floors side by side, a tile on one floor only) is merged. 2b would let two
floors cross over one tile, so a track piece must carry a floor. The proposal is one graph and a
wider key, `key = floor * w * h + y * w + x`, with `get(x, y, floor = 0)`.

Measured on `origin/develop` at `b4f582f` (`SAVE_VERSION` 30; pull request #787 takes 31).

## 1. Method

- Every property access on a value whose type is `TrackGraph` (or `Pick<TrackGraph, ...>`) in
  `src`, tests excluded, found with the TypeScript checker, so aliases (`ctx.track`,
  `this.builder.track`, `judge.track`) are caught. `w`, `h` and `version` reads are left out:
  they are not a tile address.
- Every tile-key encode (`y * w + x`, `track.key(x, y)`, `this.key(x, y)`) and decode (`k % w`,
  `Math.floor(k / w)`) found by pattern in the files that mention track, plus every
  `Map<number, ...>`, `Set<number>` and `w * h` array in them.
- Each site is classified: **N** needs the floor, **Z** can stay floor 0 (it works unchanged
  because an inline `y * w + x` is a floor 0 key), **U** unrelated to track (terrain, biome,
  decor, props, ground levels, buildings: they share the formula, not the data).
- Classification is by file, and by line for the five files that mix track with other tiles
  (`build.ts`, `game.ts`, `worldRenderer.ts`, `underground.ts`, `buildLog.ts`), using the text of
  the line. It is a heuristic: expect an error of a few percent either way. The per-file line
  lists are in section 8 so each call can be checked.

The `TrackGraph` surface (`src/world/track.ts:368`): `pieces` (a `Map<number, TrackPiece>`),
`key`, `get`, `set`, `remove`, `has`, `railOn`, `place`, `removeAt`, `unitTiles`, `anchorOf`,
`memberLinks`, `switchExit`, `refreshSwitchForms`, `opensTo`, `connected`, `reach` (takes and
returns keys), `exits`, `segGeom`, `resolveRoutes`, `segLength`, `tiles`, `anchors`, `tuples`,
`placeTuple`. All but the last four and `resolveRoutes` take an `(x, y)`.

## 2. Counts

Typed `TrackGraph` accesses outside `track.ts` and tests: 247 sites (`get` 93, `has` 25, `key`
22, `connected` 18, `exits` 15, `unitTiles` 13, `place` 8, `opensTo` 8, `tiles` 7, `anchorOf` 7,
`segLength` 6, `railOn` 6, `pieces` 6, `segGeom` 4, others 1 to 3). `track.key` is called in 22
places; the rest of the encodes are inline `y * w + x`, a private `key()` copy in `traffic.ts`,
`signals.ts`, `junctions.ts`, `roads.ts`, `build.ts` and `underground.ts`, or `idx(map, x, y)` in
the renderer.

All sites together (API access, encode or decode, key-indexed collection; a line counts once):
**873 sites in 52 files** (247 API, 372 encode or decode, 281 collection declarations or uses,
some lines being two kinds).

| Classification        | Sites | Files |
| --------------------- | ----: | ----: |
| N, needs the floor    |   514 |    21 |
| Z, can stay floor 0   |   114 |    15 |
| U, unrelated to track |   245 |    21 |

A file with more than one class counts in each, so the file column does not sum to 52.

| Role (file owner)                                       |   N |   Z |   U | Files |
| ------------------------------------------------------- | --: | --: | --: | ----: |
| Gameplay                                                | 380 |  60 |  81 |    22 |
| World                                                   |  62 |   5 |   3 |     7 |
| UI/UX                                                   |  35 |   9 |   5 |     8 |
| Engine (`game.ts`, `loadRepair.ts`, `musicPlaylist.ts`) |  20 |  15 |  23 |     3 |
| Rendering                                               |  17 |  16 | 133 |    10 |
| Verification                                            |   0 |   9 |   0 |     2 |

Gameplay holds 74 percent of the N sites; `trains.ts` (84), `fleet.ts` (53), `build.ts` (52),
`traffic.ts` (44), `maintenance.ts` (40), `recovery.ts` (29), `signals.ts` (23), `junctions.ts`
(22) and `wear.ts` (17) are 364 of the 514. Rendering is mostly terrain keys (U); its track caches
are few.

Tests are not in these counts: 84 test files build a `TrackGraph` or call `track.get` or
`track.place`, about 730 calls. With a defaulted floor they keep working; with a required floor
they all change.

## 3. What else 2b touches

The key is the smaller half. A tile is addressed as `{ x, y }` almost everywhere (323 uses of
the `{ x: number; y: number }` shape in 75 files), and 2b needs a floor in that address, not just
in the map key.

- **Pathfinding state.** `findPath` states are `(y * track.w + x) * 4 + dir`
  (`pathfinding.ts:39`), decoded at 56 and 100; `recovery.ts:227` has its own copy;
  `trains.ts:2299` uses `track.key(...) * 4 + in`; `signals.ts:111` and `:232` use
  `key * 4 + out`. `PathSegment` and `PathStart` are `{ x, y, in, out }` (`pathfinding.ts:5`):
  they need a `floor`, or a path cannot tell a tile's two floors apart. Callers pass targets as
  `(x, y) => set.has(y * w + x)` (platform and gate tests, 6 places in `trains.ts`, 4 in
  `fleet.ts`); those stay valid as floor 0 only while stations stay on the surface.
- **Signals.** A signal is a decor entry `[x, y, id, rot]` (`save.ts:102`); `SignalNet` keys
  posts, blocks, aspects, watchers and tokens by tile key (`signals.ts:37` to `:266`); `game.ts`
  keys `signalAspect` and `semaphoreArms` by tile (`game.ts:1654` to `:1674`). A signal needs a
  floor and its save entry a fifth field.
- **Traffic sections, claims, reservations, occupancy.** `traffic.ts` keys sections, claims,
  recoveries and contested tiles by tile key (22 `this.key` uses); `PathTiles.keys` is an
  `Int32Array` of keys (`trains.ts:340`); `fleet.ts` keeps occupancy (`occ`) and `reserved` by key
  (`fleet.ts:412`, `:810`, `:861`); `junctions.ts` areas and queues likewise. All N. Key range is
  no problem: the largest map is 480 x 480 (`rules.ts` `mapSize`), times 4 floors times 4 edges
  is under 4 million, inside an `Int32Array`.
- **Crossings.** `crossings.ts` (level crossings) and the road network (`roads.ts`) are surface:
  Z. The spec's rule that two lines on different floors never join is a check beside
  `classesJoin` in `connected()` and `reach()`. `findPath` today tests only that pieces open to
  each other (the known trap); 2b makes that gap load-bearing, so `findPath` must test the floor
  of the neighbour too.
- **`railProfile`.** It iterates `track.pieces` and decodes `k % map.w` at `:157`, `:173`,
  `:238` and `:392`, builds `Map<number, RailBed>` keyed by tile, and asks
  `BedsUnder.floorAt(x, y)`. The bed map, `lineProfile` and the climb scan (`axesAt`) all need
  the floor; the bed at a tile becomes one per floor. The same map feeds the renderer's
  `setRailBeds` and the train grade lookup. `docs/rail-inclines.md` says the profile is
  recomputed from the whole track; that stays true.
- **Wear.** `TrackWear` (`wear.ts`) keys `failed`, `gates` and `unusable` by tile key, decodes at
  `:194`, and reads pieces by `track.get`. N, 17 sites. `PieceWear` lives on the piece, so health
  needs no new field.
- **Underground store.** `UndergroundStore` (`underground.ts`) keeps `dug: Map<key, floor>` and
  `cuts: Map<key, floor>`: one floor per tile, which is exactly what 2b ends. It becomes a set of
  `(key, floor)`, and `floorAt(x, y)` and `cutAt` become a question per floor. 11 N sites; the
  other 30 are the ground-level planes, which stay one per tile.
- **Build and undo.** `build.ts` (52 N sites) validates and lays pieces, copies a probe
  `TrackGraph` (`:937`, `:1385`), and checks `unitTiles`. `buildLog.ts` snapshots tiles for undo
  (the track part is 3 sites; the rest is surface state). The Drill's rules for a second floor
  over a dug tile (spec section 7) are new code on top.
- **Renderers.** `worldRenderer.ts` caches by tile index: `trackSprites`, `trackMeshes`,
  `trackFrames`, `trackHighlight`, `decks`, `deckMeshes`, `railBeds` (13 N sites). The other
  `Map<number, ...>` uses there are props, platforms, fog, landmarks and so on: U. The setters
  take `(x, y, frame)` (`setTrack` at `:2188`), so the game's call sites change too.
  `trainRenderer.ts` reads beds at 4 sites. The glass, masks and portals are keyed by tile and
  have to match a floor (spec section 8). Draw order of two stacked tracks on one tile needs a
  rule: a second sprite per tile, at another depth.
- **UI picking.** The cursor gives a tile; which floor was meant? `buildController.ts` (21 N
  sites: ghost marks keyed `p.y * map.w + p.x`, `track.get` for hit tests), `routePlan.ts` (14:
  the route planner over `findPath`). A floor choice already exists in the Drill; the track tools
  would need it too.
- **Save.** Track is `TrackTuple[]` = `[x, y, kind, rot, cls, cls2, health]` (`track.ts:144`);
  2b appends a floor, read as 0, so older saves load unchanged. Beyond the piece list, these hold
  tile coordinates and need a floor where they can be off the surface: signals (decor tuples),
  each train's `way` (`wayJSON`, a `PathSegment[]`), `retreat`, `want` (`[x, y]` pairs,
  `trains.ts:4090`), the trail and park points (`parkAt`), the stations' gates, and cuts. A new
  `SAVE_VERSION` step is needed: develop is at 30 and #787 takes 31, so 2b is **32 or later**
  (and the spec's cut-floor step, if not in yet, comes first). The step only fills defaults
  (floor 0), as the rules ask, and any new top-level key goes in `KNOWN_SAVE_KEYS`.
- **Map generation and goldens.** Untouched: the `mapgen.test.ts` hashes do not move.

## 4. Where it goes wrong quietly

1. **A default floor of 0 fails silently.** A consumer that forgets the floor reads the surface
   track and the code still compiles. A train on floor 1 would see floor 0's pieces. With 514
   sites that is a real chance.
2. **Decodes break the other way.** `k % w` still gives `x`, but `Math.floor(k / w)` gives
   `floor * h + y`, out of bounds: `get(x, y)` returns `undefined` and the code reads it as "no
   track". None of the decodes would throw.
3. **Identity by `{ x, y }`.** Comparisons such as `f.x === t.x && f.y === t.y`
   (`routePlan.ts:126`) and `PathSegment` equality compare tiles without a floor. A grep cannot
   find these, as they have no common shape.
4. **Fleet and traffic are the risk.** They hold the invariants that took many fixes (sections,
   claims, recovery, junction queues). Changing every key there at once is the part to protect
   with tests.
5. **`findPath` and `connected()` already disagree** (known trap): `findPath` ignores
   `classesJoin`. 2b adds a second thing they must agree on, the floor.
6. **A ramp bug strands trains.** A ramp is the only way floors join; a fault there leaves trains
   in a room with no way out, so ramps need the same path tests as a switch.

## 5. Options

| Option                                    | What it is                                                                                                                    | Size                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A. Widened key, as the spec proposes      | `key = floor * w * h + ...`, `get(x, y, floor = 0)`, floor on `PathSegment`, signals, saves                                   | 21 N files, about 510 sites                                     |
| B. Widened key with a required floor      | as A, but `floor` is a required argument: first a mechanical pass with 0 everywhere, then the compiler lists every site       | the same, in a safe order                                       |
| C. A second `pieces` map for upper floors | `TrackGraph` keeps surface pieces as now and an `upper` map for floors above; consumers ask for a floor only where it matters | the same N files; two code paths in every path-walking consumer |
| D. Ship 2a alone                          | no change to the graph                                                                                                        | none                                                            |

C is the narrower form, and it does not save much. Anything that walks a path (trains, fleet,
traffic, recovery, signals, maintenance) must handle both maps, so the N files stay the same; the
only saving is in the 114 Z sites, which A does not touch either. C also leaves two code paths for
one thing, which is what the spec rejected for two graphs.

## 6. Recommendation

1. **Ship 2a alone now** (option D) and let the author play it, as open question 4 of the spec
   already recommends. 2b is not a small key change: it is a new tile identity for every consumer
   in Gameplay and a new rule for pathfinding, and its value rests on a feature (a yard under a
   yard) nobody has seen yet.
2. **If the author wants 2b, take option B**, not C and not the default-floor form of A: widen the
   key, make the floor a required argument, and add an optional `floor` (read as 0) to
   `PathSegment`, `PathStart` and the signal and train save tuples. An optional field costs
   nothing for surface tiles and keeps old saves and old tests valid. Land the compiler-driven
   pass first, with no change of behaviour, so the diff of every later pull request is about
   floors alone.
3. **Give it its own spec**, as the 2026-12-01 document says: this report settles the size, not
   the design of crossings, draw order or picking.

Rough size of option B: 21 files with N sites (about 510 sites) plus about 10 files that move
only through a type change, so around 30 files, and the 84 test files that build a graph. About
8 pull requests, in this order:

1. World: required `floor` on `TrackGraph`, key and `tiles()` decode, every caller passes 0. It
   compiles only when every consumer is edited, so it touches Gameplay, Rendering, UI/UX and
   Engine files (mechanical; Core splits it by role or lands it as one cross-role change).
2. World: `PathSegment` and `findPath` with a floor, a floor test in `connected`, `reach` and
   `findPath`; `railProfile` per floor.
3. Gameplay: traffic, signals, junctions, recovery, wear, maintenance and fleet on floor-aware
   keys.
4. Gameplay: `UndergroundStore` as `(key, floor)`, the Drill's crossing rules, build and undo.
5. Gameplay: save v32 or later, with the migration step and its test.
6. Rendering: per-floor track caches, draw order, glass and masks.
7. UI/UX: the floor in the track tools, picking, the route planner.
8. Verification: crossing and ramp tests (a train crosses over a room, two floors never join, a
   save round trip).

Three of these (1, 3 and 4) are large. The total is comparable to the Drill itself, Step 1 and 2a
together.

## 7. Notes on this report

- `docs/superpowers/**` belongs to Core in `tools/agents/ownership.json`, not to World. The brief
  names this path, so the file is written here; the scope check will flag it on a pull request
  and Core decides.
- Numbers come from tooling run on this branch; the scripts are not committed.

## 8. Inventory by file

Role is the file's owner. Sites is the number of lines; each class lists its line numbers.
`N` needs the floor, `Z` can stay floor 0, `U` is unrelated to track.

| File                             | Role         | Sites | Class and lines                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ------------ | ----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/render/worldRenderer.ts`    | Rendering    |    93 | N 13: 348, 350, 352, 353, 397, 399, 436, 1608, 1807, 1848, 1924, 2277, 2369; U 80: 312, 313, 314, 347, 356, 358, 364, 372, 376, 401, 412, 413, 415, 425, 427, 429, 431, 444, 473, 620, 628, 641, 642, 646, 650, 657, 664, 666, 681, 689, 708, 711, 712, 726, 759, 771, 783, 787, 788, 793, 799, 1030, 1035, 1036, 1197, 1199, 1200, 1206, 1207, 1233, 1253, 1266, 1368, 1397, 1404, 1561, 1641, 1805, 1816, 1827, 1828, 1830, 1860, 2018, 2027, 2028, 2033, 2144, 2233, 2237, 2284, 2285, 2338, 2575, 2614, 2616, 2698, 2699, 2771, 2943 |
| `src/sim/build.ts`               | Gameplay     |    85 | N 52: 339, 384, 386, 388, 393, 433, 440, 444, 448, 514, 574, 581, 763, 774, 884, 998, 999, 1006, 1062, 1080, 1089, 1098, 1158, 1160, 1206, 1233, 1237, 1258, 1267, 1269, 1276, 1278, 1326, 1386, 1423, 1606, 1616, 1737, 1781, 1805, 2006, 2064, 2067, 2102, 2168, 2206, 2330, 2335, 2344, 2389, 2428, 2429; U 33: 238, 272, 322, 353, 794, 812, 819, 820, 825, 843, 844, 938, 943, 961, 989, 1758, 1863, 1882, 1906, 1909, 2008, 2331, 2334, 2345, 2348, 2357, 2358, 2362, 2395, 2457, 2462, 2467, 2471                                 |
| `src/sim/trains.ts`              | Gameplay     |    84 | N 84: 340, 390, 533, 648, 675, 677, 679, 777, 782, 856, 857, 862, 877, 885, 915, 919, 920, 928, 936, 1213, 1225, 1419, 1422, 1424, 1425, 1447, 1559, 1584, 1764, 1766, 1778, 1786, 1972, 1973, 2129, 2133, 2140, 2278, 2279, 2280, 2296, 2299, 2302, 2309, 2310, 2311, 2314, 2324, 2349, 2362, 2401, 2497, 2543, 2746, 2747, 2844, 2846, 2851, 2899, 2980, 2988, 3192, 3560, 3565, 3567, 3595, 3657, 3658, 3659, 3660, 3676, 3677, 3692, 3828, 3829, 3830, 3832, 3833, 3838, 3905, 3907, 3908, 3909, 4180                                |
| `src/sim/fleet.ts`               | Gameplay     |    53 | N 53: 78, 87, 181, 184, 188, 189, 197, 237, 305, 310, 315, 380, 383, 389, 390, 412, 482, 492, 801, 810, 837, 855, 857, 861, 878, 889, 935, 939, 960, 1097, 1104, 1106, 1139, 1267, 1319, 1362, 1364, 1365, 1372, 1375, 1398, 1444, 1447, 1449, 1452, 1453, 1457, 1458, 1459, 1464, 1467, 1472, 1473                                                                                                                                                                                                                                      |
| `src/sim/traffic.ts`             | Gameplay     |    44 | N 44: 58, 65, 156, 157, 165, 179, 192, 195, 197, 199, 201, 205, 206, 220, 221, 223, 226, 237, 239, 246, 264, 289, 296, 328, 379, 382, 465, 474, 488, 512, 513, 514, 518, 519, 521, 533, 539, 545, 574, 636, 637, 638, 682, 765                                                                                                                                                                                                                                                                                                           |
| `src/sim/underground.ts`         | Gameplay     |    41 | N 11: 199, 201, 220, 223, 227, 231, 249, 250, 261, 262, 505; U 30: 175, 177, 179, 184, 204, 269, 304, 343, 383, 431, 443, 478, 486, 508, 514, 524, 586, 617, 623, 633, 707, 794, 812, 813, 820, 825, 832, 833, 841, 855                                                                                                                                                                                                                                                                                                                  |
| `src/sim/maintenance.ts`         | Gameplay     |    40 | N 40: 54, 77, 83, 84, 94, 96, 98, 99, 102, 103, 104, 105, 124, 127, 145, 147, 149, 157, 172, 174, 176, 178, 183, 184, 188, 197, 201, 203, 206, 232, 233, 239, 245, 246, 248, 252, 253, 255, 257, 259                                                                                                                                                                                                                                                                                                                                     |
| `src/game.ts`                    | Engine       |    38 | N 20: 326, 624, 627, 1174, 1372, 1495, 1498, 1502, 1633, 1654, 1659, 1674, 1715, 1851, 1863, 2086, 2156, 2856, 2995, 3003; U 18: 287, 325, 639, 646, 1531, 1537, 1610, 1617, 1618, 1655, 1822, 1876, 1903, 1944, 2858, 2859, 3023, 3382                                                                                                                                                                                                                                                                                                  |
| `src/render/terrainRelief.ts`    | Rendering    |    32 | U 32: 87, 89, 117, 119, 133, 183, 186, 226, 231, 240, 249, 267, 268, 278, 295, 298, 313, 321, 338, 378, 387, 414, 470, 511, 544, 549, 552, 588, 646, 680, 690, 717                                                                                                                                                                                                                                                                                                                                                                       |
| `src/sim/recovery.ts`            | Gameplay     |    29 | N 29: 16, 29, 51, 53, 54, 57, 97, 100, 104, 110, 111, 161, 167, 174, 190, 198, 199, 227, 239, 241, 249, 254, 260, 261, 269, 271, 280, 294, 297                                                                                                                                                                                                                                                                                                                                                                                           |
| `src/world/railProfile.ts`       | World        |    25 | N 25: 101, 102, 103, 113, 151, 152, 154, 157, 158, 159, 173, 174, 175, 188, 190, 215, 220, 225, 231, 238, 378, 379, 392, 418, 425                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/sim/roads.ts`               | Gameplay     |    25 | Z 25: 63, 76, 84, 92, 106, 107, 114, 121, 125, 126, 127, 137, 143, 224, 250, 253, 254, 255, 271, 274, 279, 281, 282, 312, 323                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/sim/signals.ts`             | Gameplay     |    23 | N 23: 37, 39, 42, 50, 56, 85, 87, 101, 111, 128, 133, 143, 145, 147, 158, 159, 170, 180, 227, 232, 238, 247, 266                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/sim/junctions.ts`           | Gameplay     |    22 | N 22: 92, 94, 127, 135, 146, 148, 150, 152, 168, 178, 179, 184, 185, 187, 188, 197, 255, 273, 297, 392, 393, 395                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/ui/buildController.ts`      | UI/UX        |    21 | N 21: 146, 542, 557, 916, 925, 1058, 1217, 1219, 1367, 1369, 1480, 1481, 1512, 1515, 1517, 1520, 1521, 1571, 1575, 1580, 1671                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/sim/wear.ts`                | Gameplay     |    17 | N 17: 87, 92, 108, 114, 116, 120, 132, 156, 165, 176, 180, 191, 194, 195, 196, 223, 227                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/world/pathfinding.ts`       | World        |    16 | N 16: 39, 40, 41, 43, 56, 57, 64, 69, 71, 72, 73, 100, 101, 109, 137, 138                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/world/track.ts`             | World        |    16 | N 16: 363, 369, 376, 380, 384, 389, 393, 433, 444, 558, 559, 560, 575, 576, 579, 717                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/sim/buildLog.ts`            | Gameplay     |    15 | N 3: 153, 177, 238; U 12: 210, 212, 224, 321, 323, 363, 364, 366, 393, 433, 451, 481                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/engine/loadRepair.ts`       | Engine       |    15 | Z 15: 66, 68, 70, 79, 83, 86, 94, 97, 106, 122, 132, 156, 159, 161, 166                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/ui/routePlan.ts`            | UI/UX        |    14 | N 14: 37, 38, 40, 46, 70, 71, 80, 84, 94, 95, 126, 127, 132, 134                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/render/overviewRenderer.ts` | Rendering    |    11 | Z 11: 100, 101, 102, 109, 149, 150, 151, 230, 299, 350, 405                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/sim/crossings.ts`           | Gameplay     |    11 | Z 11: 151, 156, 158, 170, 183, 193, 200, 214, 215, 220, 235                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/sim/bridges.ts`             | Gameplay     |     9 | Z 9: 37, 39, 46, 54, 97, 101, 110, 140, 166                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/sim/stores.ts`              | Gameplay     |     8 | Z 8: 414, 415, 416, 550, 566, 571, 580, 1012                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/testing/trafficScenario.ts` | Verification |     8 | Z 8: 88, 118, 120, 121, 125, 151, 152, 277                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/render/wheatField.ts`       | Rendering    |     8 | U 8: 635, 669, 670, 674, 675, 686, 782, 783                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/editor/editor.ts`           | UI/UX        |     6 | Z 6: 42, 57, 67, 96, 105, 127                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/render/landscape.ts`        | Rendering    |     6 | U 6: 229, 238, 240, 658, 842, 860                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/world/reclass.ts`           | World        |     5 | N 5: 91, 103, 105, 106, 109                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/sim/contractDispatch.ts`    | Gameplay     |     5 | Z 5: 194, 195, 214, 222, 223                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/engine/musicPlaylist.ts`    | Engine       |     5 | U 5: 125, 156, 167, 260, 261                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/render/bridgeLayout.ts`     | Rendering    |     5 | Z 5: 123, 124, 125, 131, 134                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/world/routeFinder.ts`       | World        |     5 | Z 5: 114, 115, 116, 117, 226                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/render/trainRenderer.ts`    | Rendering    |     4 | N 4: 100, 107, 109, 402                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/sim/holdGround.ts`          | Gameplay     |     4 | U 4: 30, 33, 65, 66                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `src/render/buildingYard.ts`     | Rendering    |     3 | U 3: 340, 395, 419                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/ui/minimap.ts`              | UI/UX        |     3 | Z 3: 117, 118, 119                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/sim/mountainTrack.ts`       | Gameplay     |     2 | N 2: 31, 36                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/render/scatter.ts`          | Rendering    |     2 | U 2: 55, 68                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/render/tunnelPortals.ts`    | Rendering    |     2 | U 2: 248, 263                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/ui/depot.ts`                | UI/UX        |     2 | U 2: 150, 156                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/world/landmarks.ts`         | World        |     2 | U 2: 182, 296                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/testing/simWorld.ts`        | Verification |     1 | Z 1: 273                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/sim/biomes.ts`              | Gameplay     |     1 | U 1: 29                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/sim/body.ts`                | Gameplay     |     1 | U 1: 652                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/sim/stations.ts`            | Gameplay     |     1 | Z 1: 378                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/sim/step.ts`                | Gameplay     |     1 | Z 1: 182                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/ui/depotView.ts`            | UI/UX        |     1 | U 1: 429                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/ui/stationView.ts`          | UI/UX        |     1 | U 1: 56                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/ui/tileTooltip.ts`          | UI/UX        |     1 | U 1: 151                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `src/world/trackGeom.ts`         | World        |     1 | U 1: 190                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
