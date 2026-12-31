# Research: three fields paid for with goods

2026-12-23. The author asked for "a kind of research system like the one in Stellaris" and did not
see how it could scale. Three playable variants were made; the author chose this one ("tetszik a
demó planed, mehet az implementáció").

## What the player does

- Builds a **Laboratory** near a station. Trains bring it the goods of the age; what is unloaded
  within 7 tiles goes to research first, the rest on to contracts and the store. The global stock of
  Easy and Normal does not pay: a train has to bring it.
- Runs **three fields side by side**: Track and traffic, Engines and energy, Town and industry. Each
  has one card at work and asks for one good.
- Picks the next card when one is done, from up to three. None is lost: one that was passed over
  comes up less often. A field can be switched off, and its goods then go where they went before.

Research opens neither ages nor vehicles: residents open ages (`src/sim/ages.ts`), the workshop makes
vehicle recipes. A card changes how something the player already has works. A card that is only a
bigger number is not worth its place.

## How it scales

- **Price from pace.** An amount is what a few makers of the good (`makers` in
  `src/data/research.json`: 1 in Steam and Diesel, 2 at the end), at the level the age allows, turn
  out in `paceMinutes`. It is worked out from the content that runs, so a rebalance of the works moves
  the prices with it. Never a doubling per tier: a fixed price falls from a card in 47 minutes to one
  in 3.5 over a game, and doubling swings between 45 and 110.
- **Size counts half.** The amount grows with the square root of the residents against the age's
  usual number, between half and twice. A network twice the size is faster, but not twice.
- **Goods of the age.** Every price is in the goods of the age the player is in, so nothing old can be
  hoarded for it. On Easy the Track field asks for stone until the Magnetic Age:
  its only iron comes from the Stone Grinder, one from ten stone.
- **Staggered.** The first cards ask a third, two thirds and all of a full amount, so the fields do
  not end together: with a card every 40 minutes in a field there is a choice about every 13.
- **An end that goes on.** When a field's deck is empty it repeats a small one, each round 15% dearer,
  20 rounds at the most. New cards of a new age come before it.

40 minutes, not the 60 of the demo: the author set the ages shorter the same day (Steam and Diesel
1 to 1.5 hours each, Electric 2 to 2.5, Nuclear 1, Magnetic 1, Hyper the endgame), and at 60 a field
would finish one card in the Steam Age.

Measured on 2026-12-24 with the train loop's harvest and the finished ages, with a simulated player
whose goods arrive at once (Normal, 5 hours, seeds 4242, 77 and 9):

- Research that takes its share of what is made: most cards take 40 to 55 minutes, a Town card that
  waits for goods up to 110. Diesel opens at 1.1 to 1.2 hours, Electric at 2.7 to 3.0, the next age at
  3.8 to 4.2; without research at 1.1 to 1.3, 2.4 to 2.9 and 3.6 to 4.1.
- Research that comes before everything else: 35 to 50 minutes a card, but on two of the three seeds
  the Diesel Age grew to three hours, for the same iron builds the works.
- Research that gets only what is over a stock of 100: the ages keep their length, and the stone and
  wood cards wait until the Electric Age.

So the goods are a choice, as meant, and the ages do not need new goals for it. A real player's trains
bring less than this one's; "Research goods x" in Game tuning moves every price.

## The first 18 cards

Three per field for Steam and Diesel.

| Field   | Steam                                                   | Diesel                                                          |
| ------- | ------------------------------------------------------- | --------------------------------------------------------------- |
| Track   | Crushed Ballast: rain, snow and fog slow no train       | Braced Bridges: carry half as much again, nothing slows on them |
|         | Salvaged Rail: removed track, less what is worn off     | Treated Sleepers: track wears only under trains                 |
|         | Forest Trail: Narrow Gauge costs the same on any ground | Loading Cranes: freight is handled twice as fast                |
| Engines | Feedwater Heater: steam engines use half the water      | Oil Firing: steam engines also run on the diesels' fuel         |
|         | Wood Firing: steam engines also run on wood             | Common Control: double-headed trains pull with full effort      |
|         | Big Tender: twice the coal and water aboard             | Hill Gearing: climbs slow a train half as much                  |
| Town    | Market Day: residents pay 50% more one day, traders 25% | Overflow Sales: what a full store has no room for is sold       |
|         | Winter Crops: harvesters keep their pace in winter      | Open During Works: nothing closes while it is upgraded          |
|         | Tiled Stove: winter heating costs no more than autumn's | Distance Fares: fares grow twice as fast with distance          |

## The 12 cards of the later ages

Two per field for Electric, one for Nuclear and one for Magnetic, so that no age before the last is
without a new choice. The Hyper Age has the repeats and the cards passed over.

| Field   | Electric                                                 | Nuclear                                     | Magnetic                                             |
| ------- | -------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------- |
| Track   | Timetables: half the wait for full wagons                | Deep Cuttings: hill ground slows no train   | Banked Curves: curves slow no train                  |
|         | Rail Grinding: trains wear the track half as much        |                                             |                                                      |
| Engines | Regenerative Braking: electric engines use a third less  | Lean Rods: atomic engines use half the rods | Quick Start: trains pick up speed half as fast again |
|         | High-Capacity Cells: battery wagons hold twice as much   |                                             |                                                      |
| Town    | Prefabricated Parts: upgrades take half the time         | Saver Lamps: homes use half the power       | Welcome Office: new residents move in twice as fast  |
|         | Bulk Buying: what is bought on the market costs 20% less |                                             |                                                      |

Repeats: Track +2% loading, Engines -2% fuel, Town +2% paid by residents, a round.

## Where it lives

`src/sim/research.ts` (decks, prices, deliveries, save), `src/sim/researchEffects.ts` (what is on),
each effect where its rule is applied, `src/data/research.json` (cards, prices), save field `research`
(v38), tuning `researchCostMul`.
