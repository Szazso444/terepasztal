# Tunnels, step 2: stacked floors and ramps

Author: Zsolt, with Claude. Date: 2026-12-01.
Status: draft for the author's review. It changes no code.

Builds on `2026-10-30-tunnels-design.md` (step 1), as merged on `develop`. "S1" points there.
The functions it builds on are named where they matter.

## 1. Goal and non-goals

**Goal.** A mountain holds several floors of track, one over another, joined by ramps, so a
junction yard can sit under a yard. The Drill picks the floor it digs on, the glass shows the
floors, and a portal can open on a higher floor of a tall mountain.

Step 2 delivers:

- Floors at rail levels 0, 4, 8 and 12 (section 2).
- Ramps between two floors (section 4).
- A floor choice in the Drill, and glass that shows the floors (section 5).
- Portals on any floor (section 6).
- Two floors crossing over one another, as a second sub-step (section 3).

**Non-goals.**

- Ore veins, mines and works inside a mountain. They get a spec of their own; step 2 only leaves
  room for them (a dug tile is a room with a floor).
- Stations, depots and buildings inside: still refused, as in S1 section 4.
- Surface track over a dug tile. S1 section 2 stands: a dug tile takes nothing above it.
- Prices and wear, as in S1.

## 2. How floors are numbered

The store already holds a rail level, not a floor number: `Underground.floorAt` returns 0 to
`MAX_LEVEL` (`src/sim/underground.ts:192`), `dig` accepts any of them (`:208`), and a portal keeps
its `floor` (`:40`). So the save needs no new number; step 2 only starts using more of the range.

| Floor | Rail level | Lowest ground over it (`TUNNEL_COVER` 3) | Fits under `MAX_LEVEL` 16 |
| ----- | ---------- | ---------------------------------------- | ------------------------- |
| 0     | 0          | 3                                        | yes                       |
| 1     | 4          | 7                                        | yes                       |
| 2     | 8          | 11                                       | yes                       |
| 3     | 12         | 15                                       | yes, on the tallest rock  |

- **A floor is a cube.** It is 4 levels (40 px, `ELEV_PX`) from rail to rail, and a portal's crown
  is 34 px over the rail (S1 section 5), so a train fits with no slab between floors. (author, S1
  decisions)
- **Level 16 is not a floor.** Its cover would stand at 19. The top floor is 3, and only where the
  ground over it can reach 15, which a generated tower (shape D, S1 section 3a) can.
- **Rooms and ramp tiles.** A room tile has a rail level that is a multiple of 4. A ramp tile has
  the level its rail has at that tile (section 4). Both are stored as `floorAt` stores them today.
  "Floor n" in the interface is level `4n`; the player never sees a raw level.
- **Cover everywhere.** Every dug tile, ramp tiles included, keeps ground at its own bed + 3 or
  higher. `TUNNEL_COVER`, Lower's refusal and the Drill's low-ground raise are already per tile and
  need no change.

## 3. One graph, or not

**Today** `TrackGraph` holds one piece per tile: `pieces` is a map keyed `y * w + x`
(`src/world/track.ts:316`) and `get(x, y)` is how pathfinding, signals, traffic sections and
`railProfile` find a piece. That is why S1 could stay one graph. Two floors over one tile are two
pieces on one key, which that map cannot hold.

**Proposal: two sub-steps, one graph.**

| Sub-step | Rule                                                         | Graph change                 |
| -------- | ------------------------------------------------------------ | ---------------------------- |
| 2a       | Floors may not overlap in plan: a tile is on one floor only. | none; `pieces` stays by tile |
| 2b       | Two floors may cross over one another; a piece has a floor.  | the key gains a floor, below |

2a is a real game: a mountain with a lower and an upper yard side by side, joined by a ramp, a
spiral of ramps, a line that climbs inside the rock and leaves from a high portal. It needs no
change to the graph, pathfinding, signals or traffic.

2b changes the key. The cleanest form keeps every consumer on tile keys and makes the key space
bigger: `key = floor * w * h + y * w + x`, with `get(x, y, floor = 0)`. A spike (World, nothing
merged) lists every `get(x, y)` and every `k % w` decode first (`railProfile.ts:159` is one) and
reports the size before 2b is committed to. If it is too large, 2a ships alone and 2b waits for
its own spec. A second graph per floor is rejected: a ramp, a route and a signal block would each
have to span two graphs.

## 4. Ramps

A ramp is a straight run of dug tiles that climbs from one floor to the next. It reuses the
surface incline rules in `docs/rail-inclines.md`: `railProfile` finds the grade, with a vertical
curve on the first and last tile and a constant grade between.

| Rule        | Value                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Rise        | 4 levels, floor n to n+1. A ramp never climbs two floors at once.                                                            |
| Length      | 8 tiles, `RAMP_LENGTH`, a tuning constant: half a level a tile, gentler than the surface's steepest (one level a tile).      |
| Shape       | One straight line. No curve, switch, crossing or signal on a ramp tile. The ends are room tiles on the two floors.           |
| Footprint   | 8 tiles by 1 along an axis, all dug, none touching water, none on the map's edge, each with cover over its own bed.          |
| Classes     | The Drill's own: narrow, branch, main, trunk (`DRILL_LINES`). The grade does not depend on the class.                        |
| How it digs | One drag in the Drill's Ramp mode from a room tile; up or down follows the drag. The ghost shows each tile, level and price. |
| Speed       | The surface grade cap applies as on a surface incline.                                                                       |
| Price       | Per tile as a dug tile (placeholder), plus the raise the cover needs, as S1.                                                 |

Ramp tiles are the only tiles dug at a level that is not a multiple of 4. The store needs no new
field: `floorAt` returns the rail level and `railProfile` reads it through `BedsUnder`
(`src/world/railProfile.ts:41`), so the rail follows the stored beds.

**Back-fill.** A ramp tile with no track back-fills as in S1, but the whole ramp goes or the
back-fill refuses, so no stub is left. A tile with track refuses.

## 5. The Drill and the glass

**Choosing a floor.** The Drill has a floor, 0 to 3, shown in the toolbar and changed with two
arrows and the `[` and `]` keys. It is a tool setting, not saved. Rooms are dug at that floor's
level. Floor 0 keeps S1's low-ground rule (the dig raises the ground at Raise's price). Floors
above 0 refuse instead; see open question 3.

**Floors beside each other.** An edge between two dug tiles on different floors is a wall, as the
edge to an undug tile is in S1 section 5, unless a ramp runs across it.

**Glass.** Step 1 turns every mountain to glass with the Drill on. Step 2 adds:

| Part                          | Draws as                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------ |
| The chosen floor              | as S1: a room with a floor and see-through walls, full strength                |
| Floors under the chosen floor | the same, darker, 0.5 alpha                                                    |
| Floors over the chosen floor  | outlines only, 0.25 alpha, so they do not hide the work                        |
| Ramps and track               | in the strength of the floor they are nearer to                                |
| Trains                        | always drawn, over the glass as in S1; those off the chosen floor at 0.6 alpha |

Order uses `depthKey`, which follows rail height, so a floor above sorts above one below with no
new key. Picking takes the chosen floor first.

## 6. Portals on higher floors

A portal faces open ground at its floor's level. Two places assume one floor: `DIG_FLOOR`
(`src/sim/underground.ts:22`, used at `:398` to give a new portal its floor) and `CUT_FLOOR`
(`src/world/railProfile.ts:48`). Step 2 replaces both with the floor of the tile.

| Rule    | Value                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------- |
| Where   | A room tile on floor n whose side faces a tile with ground at level 4n or lower, with the rail able to go on, as S1.      |
| Mouth   | The first tile at rail + 3 or higher going in, as S1 section 5. On a flank at floor 2 or 3 that is a cliff face.          |
| Cutting | A cut stores its floor, so the relief carves down to that bed, not to level 0. The save is in section 9.                  |
| After   | The line goes on over open ground by surface rules; past a drop of more than one level a tile it needs a viaduct (S1 3a). |
| Faces   | As S1: +x and +y faces are drawn, -x and -y are not.                                                                      |
| Mask    | A portal masks cars on its own floor, and cars on a ramp tile within 2 levels of it, and no others.                       |

## 7. Crossings of two floors

Needs 2b. In 2a the Drill refuses a tile dug on another floor, with its own reason string.

In 2b a tile may be dug on two floors when their beds differ by at least 4 levels (a cube each)
and each has its own cover; the upper room is the lower one's ceiling. A ramp tile over a room
follows the same rule at its own level. Two lines on different floors never join at a crossing,
only by a ramp. A level crossing on one floor works as today.

## 8. Trains hidden and masked

- A car inside with no part at a portal is hidden, and rails inside too, as S1.
- With the Drill on, a car off the chosen floor draws at 0.6 alpha (section 5).
- Masks and `hideAt` still apply within about four tiles of a portal, and now match its floor, so
  a car on floor 2 over a floor 0 portal is neither masked nor hidden by it.
- A car on a ramp counts for the floor whose level it is nearer to.

## 9. Save

`UndergroundJSON` (`src/sim/underground.ts:79`) holds dug tiles as `[x, y, floor]`, cut tiles as
`[x, y]` and portals with a floor. Two things change:

- Cuts gain a floor, `[x, y, floor]`, read as floor 0 where missing.
- 2b only: track pieces gain a floor where the save lists them, read as 0.

One `SAVE_VERSION` step (25 now) in `MIGRATIONS` fills in defaults only: floor 0 on every cut and,
with 2b, on every piece. It never assumes a field a later version adds; unknown fields pass
through. If 2a ships alone the step still ships, for the cuts. A save with floors opened by step 1
code would be misread; saves go forward only, as always.

## 10. Errors and edge cases

- **Ground too low for the floor** (floor 3 under a hill of level 10) refuses with a reason; nothing
  is dug or charged.
- **Raise and Lower** keep their rules; a Lower that would take a floor's cover refuses and lists
  the tiles.
- **A ramp with one refused tile** refuses whole.
- **Back-fill of a floor under another** (2b) is refused while track lies on either.
- **Map expansion**: dug tiles are never on the map's edge, so growth changes nothing here.
- **Old saves**: all floor 0, nothing changes.
- **The editor**: painting a tile clears its dug state on every floor.
- **A train on a removed ramp** behaves as on removed track.
- **Load repair**: `repairBuiltTiles` keeps the ground over every dug tile, now per floor.

## 11. Testing

Deterministic tests, on invariants:

- Cover: for every dug tile of any floor the ground is at least its bed + 3, whatever order Drill,
  Raise and Lower run in.
- Levels: a room's stored level is a multiple of 4, 0 to 12; a ramp rises by equal steps from floor
  n to n+1.
- A ramp's rail is continuous with the rooms at both ends and climbs no faster than the surface
  grade; `railProfile` agrees with the stored beds (`railProfile.test.ts` is the model).
- An edge between two floors is a wall unless a ramp crosses it; a portal links only on its own
  face and floor.
- A dig, ramp or back-fill that breaks any rule moves nothing and charges nothing.
- 2a: no tile is on two floors. 2b: floors over one tile stay 4 levels apart, and a route on one
  floor is unchanged by a floor above or below it.
- Save: round trip of a stacked store; a step 1 save loads as floor 0; the registry test holds.
- A train goes floor 0 to floor 3 and back over three ramps in the same time as on flat track of
  the same length.
- The golden hashes in `mapgen.test.ts` do not move; step 2 changes no generation.

Each visual ships through a review page of in-game renders before it is locked.

## 12. Parts and build order

| Unit                        | Role      | Does                                            |
| --------------------------- | --------- | ----------------------------------------------- |
| `railProfile`, cut floor    | World     | cut bed by floor; 2b: the floor in the key      |
| `underground.ts`, `Builder` | Gameplay  | floors, ramps, portals per floor, the save step |
| Glass, masks, trains        | Rendering | section 5 strengths, floor aware masks          |
| Floor choice, Ramp mode     | UI/UX     | toolbar, keys, strings, refusals                |
| Art                         | Art       | none in 2a: a ramp is track in a dug tile       |

Each its own pull request, old behaviour kept until the consumers move:

1. Floors in the store: cut floor, portal floor, the save step. No visible change.
2. The Drill's floor choice, rooms on floors 1 to 3, the glass strengths.
3. Ramps: footprint rules, profile, back-fill.
4. Portals and masks on higher floors.
5. The 2b spike, then the key change, then crossings; only after the author has seen 2a.

## 13. Open questions for the author

1. **Floor names.** Recommend showing floors 1 to 4 (levels 0, 4, 8, 12), as "floor 0" reads as
   nothing there. The code keeps levels.
2. **Ramp length.** 8 tiles at half a level a tile, or 4 at one. Recommend 8: gentler, closer to
   the surface terraces, and one constant to change later.
3. **Does the Drill raise ground for floors above 0?** Recommend no: it refuses and says how high
   the ground must be. Raising a plain to level 15 by accident would be a huge bill; Raise exists
   for someone who means it.
4. **Crossings at all in step 2.** Recommend shipping 2a, looking at it, then deciding on 2b after
   the spike. The graph key is the one costly change and 2a does not need it.
5. **Where a ramp may start.** Any room tile, or only a line's end. Recommend any room tile,
   the same rule as laying a piece on a dug tile.
6. **Floors below sea level.** Recommend none in step 2; the bottom stays 0 and depth is a
   different feature.
7. **Strength of floors over the chosen one.** Recommend outlines at 0.25 alpha, tried on the
   review page before the number is locked; it is one tuning value.
