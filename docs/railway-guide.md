# Building a railway that keeps moving

## Towns, housing and food

**Townhouse** is the civic anchor: it keeps the town's name, identity and seven-tile catchment.
Put a **House** and a **Warehouse** within that area to found the town. The Townhouse has no
passenger cargo. Build a separate **Station**, connected to track, for passenger service, and
run coaches between Stations with Dynamic — Transport or a schedule. Passenger production
depends on finished housing within seven tiles of the Station.

Stations, works and houses gain one level per age, from the age they first appear in: nothing
can be upgraded in the Steam Age, a Farm Halt reaches level 2 in the Diesel Age and level 6 in
the Hyper Age, and a Refinery of the Diesel Age reaches level 5 at most. A building that already
stands above its age's level, from an old save or a level file, keeps its level and is offered
the next one when that age comes. A building with a last age stops there: the Charcoal Kiln ends
at level 3, in the Electric Age, and shows Max level from then on, in the editor too. A kiln that
already stands above level 3 keeps its level and is offered no further one. Bridges keep their own
four levels in every age.

An upgrade is paid when it starts and takes game time: 6, 9, 12, 18 and 24 game hours to levels
2 to 6, from a quarter of a day to a whole one (the **Upgrade time** tuning value scales them; at
0 every upgrade is instant). The building is closed until the work is done and keeps its old
level meanwhile: a station or works makes nothing and has no crew to feed, a Power Plant gives
no power and a Battery feeds no wire, and a House takes no newcomers but keeps its residents.
Nobody lives at a closed station or works, and nobody sets out from one to gather: the people
who lived there move to the open place nearest to where they stand. Trains still stop at a
closed station and load what it holds, but deliver nothing there, and a train set to wait for a
full load does not wait for output that will not come. A second upgrade waits until the first
is done, and a building removed during its upgrade is gone with the work. The Depot's upgrade is
instant and free.

Houses hold 20, 60, 140, 300, 520 and 800 residents at levels 1–6. Select a completed House
and use its **Upgrade** button to pay for the next level. Its appearance progresses from house
to apartments, high-rise and skyscraper; levels 5 and 6 keep the skyscraper. Residents fill
available homes while food is available; the game does not construct free housing or grant free
upgrades. Where a sliding 6×6 area holds at least 200 town residents, the ground round the houses
above level 1, the streets and the town's square are paved; the rest keeps its grass and gardens.
Paving is cosmetic and does not replace rails.

Bring wheat from a Farm Halt to a Depot, then build a **Windmill** from Works. Its base recipe
is one wheat to five food, at up to 60 batches per week. Levels 2–6 improve that ratio to 7,
9, 11, 13 and 15 food; each upgrade also increases throughput by half the base rate. Residents
and crews each use one food per week at default tuning. Food can also be bought on the Market.

A **Harbour** brings in fish as food from the first age on. It stands between a rail and open
water: the track runs along its front, and behind it the water must be three tiles deep and as
wide as the building, two for the jetty and one for the boats to pass. It turns its back to the
water by itself; **R** tries the other sides that fit. No bridge can cross its jetty. The boats
that sail from it are only for show.

Refineries now need two stone per batch, alongside their previous inputs.

Production, consumption and market deals use seven-day weeks. Production and upkeep flow
through the week; standing deals settle once a week, and fuel prices also change weekly.
Resource quantities turn green for a positive net flow and red for a negative one. Hover to
see actual amounts received and spent over the last seven days, including construction and
refuelling. The rolling history starts when the game is loaded; initial stock is excluded.

## Fuel service

Put a **Water Tower** and **Coaling Stage** within two tiles of the rail on an accessible service
track. They transfer water and fuel from your stockpile; they do not produce those resources.
Placing them together provides a complete steam service stop. A loop or siding is useful so
a servicing train does not obstruct the main line.

Trains check reserves while travelling and before departures. They start looking around 40%
remaining, or sooner when the planned leg requires more reserve, then choose a nearby service
reachable along usable track. When fuel and water services are separate, the limiting reserve
is filled first. The scheduled destination and cargo program resume after servicing, including
dynamic routes. Keep resources stocked and leave a usable route to service: an empty tank or
an isolated service track still needs assistance.

**Refuel all · 2×** in the train-list header is emergency delivery. In field view it fills only
the listed trains; in overview it fills the fleet. It costs twice the usual amount of resources.
If there is not enough stock to fill every selected train, it charges nothing and changes no
tanks. Normal service has the ordinary resource cost.

## Semaphores as block boundaries

Choose **Tools → Track → Semaphore** in the build bar and place a post on track. Rotate with
**R** before placement, or select it afterwards and use **Rotate direction**. The panel names
the governed travel direction and highlights the protected stretch. **Signals** in the top bar's
Fleet menu opens the same practical guidance inside the game, with the signalling level.

```text
travel →  A ═════ block A–B ═════ B ═════ block B–C ═════ C
                  one train                  next block
```

A post guards the rail beyond it up to the next post governing travel along that route.
The exit post's tile belongs to the guarded stretch too, so the previous train must clear it.

- **Red / horizontal home arm:** another train occupies the protected block. Stop before entry.
- **Yellow / caution:** this block is clear, but the following block is occupied. Approach slowly.
- **Green / raised arms:** both blocks are clear. Reservations and junction checks still apply.

Put posts at the entry and exit of the stretch you want to protect. Space them at least one
full train length plus a tile apart. Before a junction, place the entry post on its approach;
put exit posts beyond each branch, with room for the complete train to leave the junction.
Posts operate in **Automatic** mode as soon as they are placed. Track without posts keeps
ordinary traffic reservations.

For two-way single track, provide passing loops long enough for the entire consist. Put posts
on both approaches, facing into the shared line. The **Token** level, chosen in Fleet › Signals,
gives one train ownership of a shared plain section until its rear clears. Semaphores alone cannot
provide the missing space needed for two oncoming trains to pass. At a switch the selected
post's preview follows the straight continuation; a train checks the branch on its actual path.

The debug traffic panel shows blocking groups and active escape owners. Recovery reserves
one escape route per conflicting group, and can first move a queue that obstructs another
train's retreat. If no reachable siding fits the full train, add a longer loop or another route.
A train only backs into a siding it can leave towards its next stop, so a siding whose switch
faces away from where the train is going does not count. When no train in the way has room to
pull aside, the traffic counts a deadlock and each train held in it says it is jammed, with no
siding it can pull into to let the other train by. A train that has to back off for the same
train again before it reaches its stop is kept back: it still gives way, so the other runs on,
but the traffic counts a deadlock and the train says it gives way to the same train each time,
with nowhere free to pass it. A free siding or a passing loop on that line lets the two pass.

A roaming train with nothing worth hauling waits where it stopped without keeping the station's
platform. When another train needs the track it stands on, it moves aside, into a siding when
one is free and it can come back out of it to the station, and waits there until there is work. Trains never reverse partway along a move, so
a train uses a siding only when it can run straight into it: give each busy line a dead-end
siding as long as the whole train, its switch facing the station the train idles at, so a train
leaving it turns straight in. A siding it could reach only by running past the switch and
backing in does not count. Without one, the train note says it is in the way with no siding or
free platform it can pull into. A dead-end siding does not let two working trains pass each
other on single track; that still needs a passing loop.

## Hyperloop Tube

The tube belongs to the Hyper Age. It is laid by dragging one straight line: it has no curves and
no switches. It stands on pylons and passes over every other line, roads, wires and water without
a bridge; a train below and a pod above never wait for each other. It does not cross another tube
on the level, a building or a station other than a Tube Terminal.

A **Tube Terminal** stands on the tube, at the ends of a line or anywhere along it. Pods are
bought and kept there, and it is a store of its own. A straight stretch is live while one of its
terminals is on the power grid; a pod on a dead stretch stops and says so. Pods carry people and
light goods (food, goods, electronics, plastics, luxury) and load faster than other trains. A pod
waits 20 seconds at most for its cars to fill.

Passengers board at a **Station** beside the tube. When a live stretch joins two such Stations at
least 40 tiles apart, each gets long-distance travellers: three times its passengers a week,
never more than the people living around it give.

## Ground, bridge and tunnel

With a straight of any of the six lines in hand, three buttons choose the way, and **B** goes round
them, also in the middle of a drag. The choice is kept for each line until the game is closed.

**Ground** lays the line as before. Where a drag would meet a line it may not cross on the level (a
guideway meeting a railway, a road or a guideway; a tube meeting a tube; a railway meeting a
guideway), a bridge goes in by itself, ramp, crossing and ramp, with one stretch for crossings close
together. A railway dragged straight across a railway's straight lays their crossing piece on the
level. Before letting go, **B** makes those tunnels. The tube stands over railways, roads and
ground guideways as it is. Where there is no room for a bridge's ramps, nothing is laid and the
drag says how many tiles it is short, and where. A route laid by two clicks does the same as a drag
along its path, and goes another way where there is no room.

With **Bridge** or **Tunnel** the whole drag is one stretch: a ramp at each end and the line over or
under everything between. A drag that starts or ends on the end of a standing line of the same kind
joins it.

| Line     | Tiles of each ramp at the standard rise |
| -------- | --------------------------------------- |
| Narrow   | 4                                       |
| Branch   | 5                                       |
| Main     | 6                                       |
| Trunk    | 7                                       |
| Guideway | 8                                       |
| Tube     | 6                                       |

The standard rise is four levels; the tube's least is two. A bridge rises as far as what it passes
needs, up to eight, with longer ramps the higher it goes, and both its ends stand on the same level.
A railway over a guideway rises five levels and over a tube seven. Ramps are straight and take free,
level, dry ground; between them a line curves as it does on the ground, and the tube runs straight.

- A bridge passes over lines, roads, water, houses and low works, and a second bridge over the
  first. Nothing passes over a station, and a building too tall for eight levels refuses it. What is
  built under a bridge later has to fit under it.
- A tunnel passes under everything but the Drill's work. There is one level below: two lines cannot
  cross there. The weather does not reach a train in it, and its sound comes muffled.
- A tile off the ground costs twice a piece, a tunnel under water three times. Demolish takes the
  whole stretch, by a ramp or by the bridge itself; a tunnel also by any of its tiles while
  Demolish has **Tunnel** on. It gives back the share track gives back, stays while a train is on
  it, and undo takes it as one step. A stretch keeps its line: Upgrade leaves it as it is.
- Stations and terminals stand on the surface only. The level editor offers neither way off it.

## Crossing pieces that lift

Older saves hold crossing pieces between a guideway or a tube and what it crosses, and the tube's
piece is still laid over a railway, a road or a ground guideway. The upper line then rises over it on its own ramps: the tube is above
the guideway, the guideway above railways and roads; of two guideways or two tubes the one laid
later goes over. Neither train waits.

| What passes over what                          | Levels it rises | Straight tiles each side |
| ---------------------------------------------- | --------------- | ------------------------ |
| Guideway over a railway or a guideway          | 4               | 6                        |
| Guideway over a road                           | 1               | 3                        |
| Tube over a railway, a road, a ground guideway | 0               | none                     |
| Tube over a tube                               | 2               | 5                        |
| Tube over a raised guideway                    | 4               | 6                        |

A raised platform or a slope under the crossing adds to the rise, up to eight levels; past that the
crossing is refused. The ramps are plain straight tiles, or end with the line: no curve, switch,
station or platform goes into one, no pole stands under the raised beam, and crossings close
together share one hump. No line passes over another inside a station, on its platform tiles, in a
tunnel or in a cutting, and two lines cross on a tile, never three. A maglev does not slow on its
ramps.

A road or a platform built under a standing guideway, or a platform raised under it or the tube, lifts it on ramps as long as a bridge's for
that rise, where the line has room for them, and on the ramps of the table where it has not. Humps of
an older save stay as they are until something is built under them.

Over water the guideway stands on its own piers as the tube does, its curves and switches too. Both
may pass over a platform that carries rails or a road. The order does not matter: a platform with
its rail or road, or a bare one, goes in under a standing guideway or tube where there is room, and
raising it takes the line up with it. A power pole with no wires on it is taken away where a line
comes to stand overhead; one with wires keeps its place, and the line is refused. Lifting track
along one line of a crossing takes that line out and leaves the other: a single click on a crossing
whose two lines both run on takes the one on top.

Wires are judged as they hang: a pole or pylon is refused where its wires would not clear a tube or
a raised guideway, and a Power Plant's or a Battery's wires pass over neither. A crossing of an
older save with no room for its ramps stays on the level, and there the trains take their turn.

## Bridges

From **Track**, build Wooden Bridge or Stone Bridge platforms on water. Then lay ordinary
track on them. Straight rails on consecutive platforms of the same material join visually
into timber trusses or masonry arches with supports. Regular and high-speed rails can both
use a platform; normal class transitions are still required where classes meet.

A platform that carries no rail can carry a road instead, and townsfolk walk over a road bridge,
keeping to the road along the deck. They never walk on a bare platform or on one with rails.

| Platform      | Base material cost | Capacity | Half speed above |
| ------------- | ------------------ | -------- | ---------------- |
| Wooden Bridge | 24 wood            | 180 t    | 144 t            |
| Stone Bridge  | 35 stone           | 650 t    | 520 t            |

The limit uses the entire consist's mass: locomotives, wagons and cargo. An overweight route
is excluded from pathfinding. Above 80% capacity, crossing speed is halved until the rear
leaves the bridge. A train exactly at capacity may cross at half speed.

Select a platform to inspect its limit and pay for reinforcement. Each level adds 25% of the
base capacity, up to level 4, and adds visible reinforcement once the work is done; trains keep
crossing at the old limit while it runs. Upgrade every platform in the crossing for heavier
traffic: its weakest platform remains the limiting one. Remove track before demolishing its
platform. The removal tool removes the rails first on an occupied deck.

## Mountain track

Track can be laid on **Rock** and **Mountain**, but only as the continuation of a line: every
piece there needs one of its ends joined to the end of a line already standing. Draw a line up
from the foot of the mountain, or on from track already on it; drawn from the far end, it is
refused with "Mountain track must continue an existing line". Track beside the tile that runs
past it does not count. The editor keeps the same rule. The rule is for drawing: a piece stays
where it stands when the track around it is removed, and a saved game comes back with the rock
and mountain under its track, signals included.

The slope rules are those of any hill. Straights, crossings and transitions climb at most a level
per tile; curves and switches need a level tile, which on a mountain means its flat top. Bridge
platforms, stations, works, decor and power poles do not stand on rock or mountain, but signals
and electrification on mountain track work as on any track.

Track costs 1.35× on rock and 1.65× on a mountain, times the biome's track cost: in the Mountain
biome (×1.5), about 2.0× and 2.5×. A train whose head is in the Mountain biome runs at 0.9 of its
speed, and climbing halves that, to 0.45. With the Hill Gearing research a climb takes off half
as much.

## Crafting and old saves

The Craft screen filters steam, diesel, electric and wagon cargo types and searches by model.
Each recipe shows its size, mass and useful properties. Click the vehicle image or **Inspect
3D** to rotate the complete procedural railcraft through its isometric headings; drag or use
the angle slider to inspect the wheels, bogies and articulated sections.

Old saves retain their Townhouses, names and town membership. Their former passenger stores
are removed, and obsolete passenger contracts expire without fines. Add passenger Stations
and update old passenger schedules to use them. Existing fixed bridge tracks become wooden
platforms with straight rails and the new capacity limits. Housing is retained, with the new
capacities; food reserves are added to ease the switch from raw wheat. Buying an edge chunk
uses a short world reload and preserves the selected running speed.
