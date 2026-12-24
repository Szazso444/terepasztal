# Resource modes: a global stock, three difficulties and bankruptcy

Part of #306. This replaces section 6 (town stores) of
`2026-10-27-production-loop-design.md`, and its section 12 where they meet. The rest of that spec
stands. PR #589 built section 6; this spec builds on its code.

Picker demo: https://claude.ai/artifact/EmUomdNojiAGxXTYwmYTDa

## 1. Why

The author played the result of #589 and rejected it: a top bar showing one store at a time is not
how resources should read. Spending should come from one global stock, and getting goods into that
stock should be the logistics game. The same choice does not suit every player, so it becomes a
difficulty chosen when a game starts.

The speed of the early game is accepted: a slow start is fine, and the tempo is balanced later.

## 2. The three modes

The mode is chosen once, before the world loads, and stays with the save.

|                      | Easy                     | Normal (default)                 | Hard                        |
| -------------------- | ------------------------ | -------------------------------- | --------------------------- |
| Icon                 | one thick dot            | star: thick centre, small points | small points, all connected |
| Model                | Stellaris                | central upload to depots         | Workers & Resources         |
| Warehouses           | none                     | local buffers                    | separate stores             |
| Global stock         | everything, at once      | what trains bring to a depot     | none                        |
| Building pays from   | global stock, anywhere   | global stock, anywhere           | a store within 24 tiles     |
| Buildings appear     | at once                  | at once                          | as construction sites       |
| A town's shortage    | global stock             | own store, then global stock     | own store only              |
| Production chains    | Simple                   | Full                             | Full                        |
| Market purchase at 0 | food, the rest by choice | food, the rest by choice         | food, the rest by choice    |
| Bankruptcy           | yes                      | yes                              | yes                         |

The mode replaces today's Simple/Full choice on the new-game screen. The chains follow from the
mode, so `SupplyMode` stays as the data set in use and is no longer chosen by itself. A new game by
default therefore moves from Simple to Full chains.

## 3. The picker

- A window of three cards, as in a roguelike's choice screen, shown after the New Game screen's
  seed and tuning, before the world loads. Picking a card starts the game; there is no second
  confirmation.
- **Back** under the cards returns to the New Game screen, and from there to the main menu.
- Each card has the mode's icon, its name, a one-line summary and a short list of what it does.
- Normal stands in a frame of its own, with "Recommended" set in the frame's top line. The three
  cards keep one size.
- The icons draw how goods move: one pool, a hub, or every store linked to every other.
- Keys: 1 to 3 pick, Escape goes back.

## 4. Normal: central upload

**The way of goods:**

1. A harvester in a town's reach works into that town's store. One outside towns fills its own
   storage, and a train collects it.
2. Every warehouse, in a town or alone, is a local buffer. What it holds does not show in the top
   bar and cannot be spent. When it is full, the production feeding it stops.
3. Goods that reach a depot by train join the global stock at once. All depots share that one stock.

**Freight.** Automatic freight trains carry goods from producers to stores, and from stores to
depots, with no schedule needed. This reverses the ruling in #589 that dynamic freight never picks
up from stores. Scheduled routes can do the same by hand, and can carry goods out of a depot.

**What draws from where:**

- Building, upgrades and crafting: the global stock, anywhere. The 24-tile reach does not apply.
- Houses and works: their town's store first. What it lacks comes at once from the global stock,
  with no fee or limit.
- A works outside every town and within `rules.depotWorksReach` tiles of a depot (8; 0 is off):
  the global stock, and what it makes joins it at once. Decided by the author on 2026-12-23, so
  that iron and coal need no second train. Raw goods still reach the stock only by train.
- Train fuel: the global stock, at any depot or fuel stop.
- Emergency refuel: the store that supplies the train, then the global stock. If they cannot fill it,
  it takes nothing, and the engine stands until it is refuelled.

So a town can run a deficit in one good and a surplus in another, like a Stellaris planet. Drawing
from the stock is instant while filling it takes a train, so an unconnected town lives off the
stock. That is the reason to connect it.

## 5. The order of supply

For anything consumed continuously (food, heating, fuel, works' inputs):

- **Normal:** own store, then global stock.
- **Easy:** global stock.
- **Hard:** own store.

What happens when that runs out depends on the good:

- **What the population needs** (food today) is always bought at the market price.
- **Everything else stops.** A works stands still, an engine runs out and stands until it is
  refuelled. No amount ever goes below zero.
- **Auto-buy.** The Market screen has an auto-buy switch per good, off by default. With it on, that
  good is bought too, for works and trains alike. It is costly and can end in bankruptcy.

## 6. Market purchase and bankruptcy

- What is bought (section 5) is bought at the market price, continuously.
- Buying pushes the good's price up. It uses and extends the drift the market already keeps
  (`Trade.priceMul`). Once the good is no longer at 0, the price slides back to normal.
- **Building does not buy.** Construction needs the material in stock. Otherwise one large build
  could bankrupt the player by accident.
- **Money reaching 0 ends the game**, in every mode, with a bankruptcy screen.
- **Warning.** The top bar marks in red what is being bought and shows what it costs a minute.
  Low money raises a separate warning. Bankruptcy must never arrive unannounced.

## 7. Easy

- All production goes straight into the global stock, including harvesters outside towns.
- There is no warehouse: the building is not offered, and a Townhouse has no store.
- Trains still carry passengers, mail and contracts. Goods need no hauling.
- Bankruptcy applies here too, so Easy needs generous starting money or low upkeep to work for
  creative building. That is settled in balancing.

## 8. Hard: construction sites

- There is no global stock. Every store keeps its own goods, as built in #589, and the top bar shows
  the selected store.
- Placing a station, works, house or upgrade makes a **construction site**, at no cost.
- Material comes from stores within 24 tiles, carried visibly by carts or workers. The site is
  finished when all of it has arrived.
- A site short of material waits and says what it is missing. It carries on when a train fills a
  store in reach. Removing a site returns what was delivered.
- **Track** stays instant, paid from the nearest store within 24 tiles. Otherwise a long line would
  wait for carts tile by tile.
- Nothing tops up a town by itself: towns are supplied by train, or the shortage is bought (section 5).
- Train fuel comes from a store within `fuelReach`, as built in #589.

## 9. Showing it

- **Top bar:** the global stock, with no store picker (Easy and Normal). Hard keeps the picker.
- **Town:** per good, what it produces, what it uses and the balance, both on the big map and when
  the town is selected. The look goes on a review page with in-game renders before it is locked.
- **Warehouse:** selecting one shows what it holds, so the player can see where goods are waiting.

## 10. Capacity

- **Normal:** the global stock's limit is the sum of the depots' capacity, and depots can be
  upgraded. The limit only stops uploads: at the limit a train cannot unload, and no goods are lost.
  Warehouse and town store capacity stay as built (`warehouseCap` a level; 300 + 1 000 a level).
- **Easy:** one large shared limit.
- **Hard:** each store's own capacity, as built.

## 11. Saves

- A save records its mode. The picker does not appear for a saved game.
- Older saves load as Normal: goods in depots join the global stock, goods in warehouses stay there.
  Old Simple saves become Normal as well, because Easy has no place for their warehouses. They keep
  their Simple chains, so the mode and the data set are stored separately.

## 12. Order of work

1. Normal: global stock, upload at depots, town deficits, on the code of #589.
2. Automatic store-to-depot freight, and the town balance display.
3. Market purchase and bankruptcy.
4. The picker and Easy.
5. Hard with construction sites.
6. Later: section 13.

## 13. Later: work trains (deferred, not rejected)

The author likes this and it stays on the table for Hard: track becomes construction too. A work
train carries material to the railhead and the line grows from where it stands. Hard's construction
sites are meant to be built on for this. It needs a work train, a railhead and a set of new rules.

## 14. Left to balancing

- How much the price rises per unit bought and how fast it slides back.
- When the low-money warning shows.
- Starting money, and upkeep in Easy.
- Depot capacity and upgrades; the delivery rate to construction sites.
- Whether many towns drawing on the stock at once spiral too fast. Watch this in play.
- The tempo in section 5 of the production-loop spec was measured without hauling to a depot, so
  its model must be rerun.
