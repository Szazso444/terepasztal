# Town growth: a council that builds by itself

2026-12-21. Decided without a review round, as the task asked; the calls are noted here.

## What and why

The owner: settlements should develop by themselves, get prettier and more developed, when
resources are abundant, once town governance has been unlocked at the town hall. Upgrading by
hand stays as it is. Governance is an addition: bought per town, switched on and off at will.

Automatic growth existed once (`348ada25`) and was removed (`38ba5bc6`). It was free, could not
be switched off, drew `Math.random`, and grew towns whether the player wanted it or not. The
council is the opposite on each count: paid, opt-in, seeded, and bounded by a reserve.

## Approaches

1. **A council in the simulation** (`src/sim/council.ts`) that meets on a game-time schedule and
   starts the same works the player could start, under its own rules. Chosen: one place holds the
   rules, the panel reads the same decision the meeting runs, and it is testable headless.
2. Growth inside `HouseRegistry.tick` again. Smaller, but houses cannot see stations, works,
   stores' reserves or roads without knowing everything, and "why it stands still" has no home.
3. A growth meter per town filled by surplus goods, paying out buildings. Simple to read, but it
   is a second economy beside the one the player already has, and it hides what was spent.

## The council

Three levels, bought at the town hall (a founded town, enough residents, money and goods from the
store that would pay for any building work there; money and goods scale with `buildCostMul`):

| Level | Name (hu)    | Needs         | Price                                  | Does                                | Works at once | Meets every   |
| ----- | ------------ | ------------- | -------------------------------------- | ----------------------------------- | ------------- | ------------- |
| 1     | Elöljáróság  | 50 residents  | €1 500, 80 wood, 60 stone              | builds houses, upgrades full houses | 1             | 12 game hours |
| 2     | Tanács       | 150 residents | €4 000, 160 wood, 150 stone, 30 iron   | also lays streets                   | 2             | 6 game hours  |
| 3     | Magisztrátus | 400 residents | €10 000, 250 wood, 300 stone, 120 iron | also upgrades stations and works    | 3             | 4 game hours  |

Level 1 both builds and upgrades because house levels open one per age: a council that only
upgraded would do nothing in the first age.

**Works at once** counts every work under way in the town, the player's too: the builders are the
same people.

**It acts only when the town is short of room**: residents at 80 % of the capacity of all its
houses, the unfinished ones included. **The town widens before it rises**: while a plot is left, no
house goes to level 2, 3, 4, 5 or 6 before the town has 8, 14, 22, 32 or 44 homes. With homes enough
it is a new house or an upgrade, whichever is nearer the town hall, so the middle grows tall and the
edge stays loose.

## Abundance

- **Reserve**, set per town: 50, 100, 200 (default), 400 or 800. After paying, the store it draws
  on still holds at least that much of every good the price names. It never spends money and never
  buys at the market (it takes only what the store holds).
- **Food**: it adds room only while that store holds two weeks of food for every place in the
  homes it feeds (full ones assumed), the crews and the new places. A famine stops it.
- The store is what the town itself draws on: its own store, and behind it the global stock on
  Easy and Normal (`StoreRegistry.drawsFrom`).

The council pays the plain price. Its houses do not count towards the player's repeat surcharge
(`repeatCostStep`), so the town growing never makes the player's next house dearer.

## Where it builds

A plot is a free, level, unlocked grass or sand tile of the town (no forest is felled, no deposit
covered) that is also:

- more than one tile (Chebyshev) from every rail, station footprint and works footprint;
- not the tile outside any door;
- not on the **town's square**: the ground before the town hall's front door, three tiles deep (the
  door behind counts when rails run along the front), and a second tile before the two sides that
  face the camera, where a tall house would hide the hall. The dressing sets out the market, the
  fountain and the lamps there;
- not a passage: the open tiles around it stay connected to each other without it, so no way
  across the land is ever closed;
- with a side open for its own door (a road, or open ground).

Score: −0.35 per tile from the town hall, +2 for a door on a street, +0.7 per neighbouring house
(three at most), and a seeded jitter of up to 1.2 from the map seed. The door turns to the street,
else to the open side nearest the hall. A house whose door is beside a road gets that one road
tile; it never lays a long spur.

**Streets** (level 2): when a house is wanted and no plot has its door on a street, the council
lays up to 3 road tiles in a straight line from a road of the town (or from the town hall's door),
keeping the same clearances, never beside another road, and only where plots open up beside it.
It pays the road's stone above the reserve.

**Civic works** (level 3): works (not bridges or power) and stations (not depots) of the town, the
lowest level first, one at a time, on every other meeting before homes; a station with a train
standing at it is left alone. A building closes while it is upgraded, as for the player's upgrade.

The council never demolishes anything.

## What the player sees

- A **Council** tab on the town hall's panel: buy or raise the level, switch it off and on, set
  the reserve, and three lines: what is being built, what it waits for, why it stands still.
- **Town ranks** by residents, a pure function (`src/sim/townRank.ts`): hamlet (under 50),
  village (50), town (200), city (600). A notice when a town first reaches a rank; the rank stands
  on the town's banner on the far map and on its card in the town list. Ranks need no council.

## Save

`SAVE_VERSION` 35, field `council`: per town its level, switch, reserve, best rank told and last
meeting. The step from 34 gives an empty list, so an old save has no council anywhere. A house
the council built carries `council: true` in `houses`.

## Rejected

- A council money budget for buying missing goods: it would drain cash quietly and push market
  prices up. Abundance means goods on hand. It can come later as its own switch.
- Free growth above some surplus: nothing to decide, and the player's stock would not move.
- Demolishing and rebuilding for better layouts: it destroys things the player may rely on.
- Construction sites with couriers for council works on Hard: the council has the goods in hand
  and pays at once; the house still takes its construction time.
- Levels of streets, parks and public buildings of its own: for a later step.
