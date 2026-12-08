# Small events with choices

Author: Zsolt, with Claude. Date: 2026-12-08.
Status: draft for the author's review (issue #772). It changes no code.

Written against `develop` at `SAVE_VERSION` 29 (`src/sim/save.ts:41`). Every symbol named here
exists there; the few new names are marked "new".

## 1. Goal and non-goals

**Goal.** Now and then the game stops a moment and says: a short situation, two or three choices,
each with a clear cost and gain. The player decides, a small effect runs, play goes on. It breaks
up the loop of contracts and building (`2026-10-27-production-loop-design.md`) with a small
decision that is not about track.

**Non-goals.**

- Nothing harmful. An event never destroys or removes track, a train, a station or a building, and
  never takes more money than the player can spare (section 4).
- No new currency. Reputation is gone (`Economy.addReputation` is a no-op, `src/sim/economy.ts`),
  tickets and gacha are gone (crafting replaced them). Events pay and charge money, move contract
  terms and set short modifiers; that is all.
- No story, no chains of events, no branching trees. One event, one choice, one outcome.
- No disaster the player cannot answer. Every event has a choice that costs nothing.
- No change to map generation. Events never touch the world's tiles.

## 2. When an event fires

Events are checked once per in-game hour of play. The check lives in the simulation step
(`SimStep.step`, `src/sim/step.ts`) beside the age check (`nextAgeCheck`, which also runs only in
play mode) and keeps a clock of its own, `nextEventCheck` (new).

| Rule             | Value                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------- |
| First event      | not before game day 2.5 and not before the player owns a station and a running train   |
| Rate             | one event about every 2.5 game days on average (`eventsPerDay` 0.4)                    |
| Cooldown         | 1 game day after the last event, however the dice fall                                 |
| One at a time    | a new event waits while one is open                                                    |
| Same event again | an event id does not return for 8 game days (its own `cooldownDays` can raise this)    |
| Only in play     | play mode only; the editor never fires one                                             |
| Screens          | an event does not open while a screen or dialog is up; it waits (as `AlertPopup.pump`) |

On each check, if the first-event and cooldown rules allow, one roll of the events RNG decides
whether an event fires (chance `eventsPerDay * eventRateMul / 24` per hour, so the mean matches the
table). If it fires, the eligible events are those whose conditions hold (section 3); one is picked
by weight from the same RNG. Nothing eligible: nothing fires, and the next check is an hour later.

**Rules (new, in `src/sim/rules.ts`).** Two entries in `Rules`, `DEFAULT_RULES` and `RULE_META`, in
the group "Time & weather" (or a new group "Events"), so they are tunable and travel with the save
like every rule:

- `eventsOn`: 1 or 0. 0 turns events off entirely; no check runs and nothing fires. Min 0, max 1,
  step 1, as `narrowUnlocked` is.
- `eventRateMul`: multiplies `eventsPerDay`. Min 0, max 3, step 0.1, as `rainChanceMul` is. 0 also
  stops events.

Turning events off must change nothing else in a run: the events RNG is its own (section 3), so
the contracts, the weather and everything else draw the same numbers with events on or off.

## 3. An event as data

Content is data (AGENTS.md), so events are a JSON table, `src/data/events.json`, loaded through
`src/data/content.ts` like `contracts.json`: a new key `events` in `ContentBundle` and
`CONTENT_KEYS`, an `events: () => eventsJson` entry beside `contracts: () => contractJson`, and a
block in `validateContent`. The in-client content editor then reads it like the other tables.
The table holds ids and numbers; the text is in `src/strings.ts` (section 5), because every
player-facing string lives there.

```jsonc
{
  "rate": { "perDay": 0.4, "firstDay": 2.5, "cooldownDays": 1 },
  "events": [
    {
      "id": "festival",
      "weight": 3,
      "cooldownDays": 12,
      "when": { "needs": ["townStation"], "season": ["summer", "autumn"] },
      "choices": [
        {
          "id": "extra",
          "effects": [
            { "kind": "townPassengers", "mul": 1.5, "days": 3 },
            { "kind": "money", "amount": -400 },
          ],
        },
        { "id": "skip", "effects": [] },
      ],
    },
  ],
}
```

**Conditions (`when`)** are headless checks over the game's state; an event fires only when every
listed one holds. Each is answered by an object that exists:

| Condition      | Holds when                                                          | Read from                                    |
| -------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| `townStation`  | a town exists whose station is not closed                           | `TownRegistry.towns`, `Station.closed`       |
| `openContract` | at least one active contract                                        | `ContractBoard.active`                       |
| `openOffer`    | at least one open offer                                             | `ContractBoard.offers`                       |
| `season`       | the current season is in the list                                   | `seasonOf(clock.day)` (`src/sim/weather.ts`) |
| `weather`      | the weather is `rain`, `fog`, or a storm (`wind.level === 'storm'`) | `Weather.kind`, `Weather.wind.level`         |
| `minAge`       | the age tier is at least the number                                 | `Economy.tier`                               |
| `minTrains`    | at least N trains                                                   | `src/sim/fleet.ts`                           |
| `producer`     | a station that makes goods is open                                  | `Builder.stations`, `Station.producedCargo`  |

**Choices.** Two or three, each an id and a list of effects (section 4). A choice that costs money
is offered only when the player can pay it with the reserve kept; its button is greyed with the
reason when not. At least one choice of every event costs nothing and risks nothing, so an event
can always be closed for free.

**Effect targets.** An effect that names a thing (a town, a contract, a station) takes it from the
event's context, picked once when the event fires and kept with it. The event's `when` lists what
it needs, and the pick is stored in the open event (section 6).

**Determinism.** The events get an RNG of their own, `new Rng(this.seed ^ <a new constant>)` (new),
made beside the weather's (`new Rng(this.seed ^ 0x77ea)`, `src/game.ts`) and saved with its state.
All choosing (fire or not, which event, which town) goes through it, and the check runs in the
fixed step, so the same seed and the same play give the same events at any game speed. Nothing
reads `Math.random` or the wall clock.

## 4. Effects, only through systems that exist

An effect is one of a small closed set of kinds. Each is a call into a system the game has; none
adds a mechanism except the one timed modifier below.

| Kind             | What it does                                                          | Runs through                                                         |
| ---------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `money`          | gain `amount` (positive) or pay it (negative)                         | `Economy.earn`, `Economy.spend`                                      |
| `contractPayout` | the chosen contract pays `mul` more or less                           | `Contract.payout`                                                    |
| `contractTime`   | the chosen contract's deadline moves by `days`                        | `Contract.expires`, `daySeconds()`                                   |
| `offerContract`  | a bonus contract is added to the board as an offer, richer than usual | `ContractBoard.generate`, then `Contract.payout` and `expires`       |
| `townPassengers` | the chosen town's stations make `mul` times the output for `days`     | a timed modifier on the `gdt` handed to `Station.tick`               |
| `stationRate`    | the chosen station makes `mul` times the output for `days`            | the same modifier                                                    |
| `trainSpeed`     | all trains run `mul` times as fast for `days`                         | a timed modifier on the `speed` that `SimStep` hands to `fleet.tick` |
| `note`           | no game change; a toast line only                                     | `Notices.push` (`src/sim/notices.ts`)                                |

`trainSpeed` goes where the weather already goes: the step computes `weather.speedFactor()` (rain
slows trains by up to 12 %) and passes it to `fleet.tick`; the event factor multiplies it. No
train's own limits change.

A weather-setting effect is deliberately not in the first set: nothing needs it (question 6).
Track wear is not on `develop`; if it lands, events still do not touch it.

**Rules that keep it small:**

- **No destruction.** No effect kind removes, damages or slows a piece of track, a train, a
  station or a building. The effect type has no such member.
- **No bankruptcy.** A choice with a cost is available only when `Economy.money - cost` leaves the
  reserve, `max(500, 10 % of money)`. A cost grows with the age by the factor contracts use
  (`PAY_PER_AGE`, `src/sim/contracts.ts`). Money never goes below zero through an event.
- **Modifiers are timed and small.** A modifier lives at most 3 game days and its multiplier stays
  within 0.7 to 1.5. Two modifiers of one kind and target do not stack: the newer replaces the
  older.
- **Contract effects are fair.** `contractPayout` is at most plus 40 % or minus 20 %. `contractTime`
  adds at most 2 days or takes at most 1 day and never leaves less than half a day. An effect on a
  contract that is no longer an offer or active is skipped.
- **Later is visible.** "Money now against more later" is a choice between `money` now and a
  modifier or bonus offer the player can see and meet. There is no hidden debt.

New state: `src/sim/events.ts` (new) holds `EventSystem`: the RNG, the clocks, the last time each
event fired, the open event, and the timed modifiers (`kind`, `target`, `mul`, `until`). Its logic
(eligibility, the roll, applying an effect) is plain functions over small interfaces, so it tests
without the game (section 8).

## 5. The choice UI

**A DOM screen**, `src/ui/eventPopup.ts` (new), in the form of `AlertPopup` (`src/ui/alertPopup.ts`):
a `Screen` with `id` `event-popup`, a frame size S or M, `keepsTool = true` so a build tool in hand
stays there, the situation text as its body, and one button per choice in the footer
(`frameFooter`, `FootSpec`). It opens through `ScreenManager.open` and takes its turn when no other
screen or dialog is up, as `AlertPopup.pump` does.

- **It pauses the game while open.** The player must be able to read it, and a choice needs a still
  world. It sets the clock to 0 (`GameClock.setSpeed`) and puts the earlier speed back on close,
  as the menus do (`menuPausedSpeed`, `src/game.ts`). Question 3 asks whether it should.
- **Each choice** shows a label and a one-line outcome in plain numbers ("Pay 400; passengers x1.5
  for 3 days"). One pure function, `src/ui/eventView.ts` (new), builds the outcome line from the
  effects, so a label cannot disagree with its effect. Only the situation and the choice labels are
  authored text.
- **After the choice** a toast says what happened (`Notices.push`, kind `info`).
- **Alerts.** A new alert type `event` in `ALERT_TYPES` and a row in `ALERT_DEFS`
  (`src/sim/alerts.ts`), severity `info`, channels `popup` and `toast` by default, lets the player
  mute the pop-up in the Notifications screen, as for `goal`. A muted event takes its first choice,
  which is always free, at the moment it would have opened.

**Strings.** Every text is in `src/strings.ts`, flat, under a new group `events`: a title, a
situation and a label per choice for each event id, plus the generic parts (buttons, the "not
enough money" reason, the toast). `src/data/strings.hu.ts` mirrors `Strings` key for key, so a
missing Hungarian string fails the typecheck. Numbers in a text come from the data, not the string.

## 6. Save

The event system has state that must survive a save: its RNG state, the check clock, the last time
each event fired, the open event with its picked town and contract, and the timed modifiers. A
save made while a pop-up is open opens it again on load; a load that lost a modifier would change
the run.

**It needs a new top-level part, so a new save version.** Track wear (#647) already claims 30 with `from: 29`; whichever lands second takes the next number and renumbers its step. Written here as 30. Following AGENTS.md:

- `SAVE_VERSION` goes to 30 in `src/sim/save.ts`.
- A `MIGRATIONS` entry with `from: 29` (after the `from: 28` step) that sets `events` to its
  defaults and does nothing else. Its `note` says events start fresh.
- `events` is added to `SAVE_PART_KEYS`, which puts it in `KNOWN_SAVE_KEYS`; the `SaveParts` type
  then requires it, so a save cannot be written without it.
- `src/sim/save.test.ts` already fails if a version has no step.
- The save holds ids and numbers, never text, so a language change does not matter. An event id the
  content table no longer has is dropped on load, with its open pop-up.

The author said old saves are not a priority: the migration is only what the rule asks. With
`eventsOn` 0 the part still exists and holds its defaults.

## 7. A first set of events

Ten events. Money is for the first age and scales with the age as section 4 says. Every event has a
free choice (the last one listed, or marked). "Town" is a town with an open station.

| #   | Id               | Trigger                               | Gist                                                                       | Choices and effects                                                                                                |
| --- | ---------------- | ------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | `festival`       | summer or autumn, a town              | A town fair wants more passenger service this week.                        | **Extra service:** pay 400, that town's stations x1.5 for 3 days. **Business as usual:** nothing.                  |
| 2   | `storm_line`     | storm                                 | A storm is on the line; the dispatcher asks whether to run on.             | **Slow down:** trains x0.85 for 1 day, a bonus offer. **Run on:** nothing.                                         |
| 3   | `rush_order`     | an open offer                         | A customer wants a delivery faster and will pay for it.                    | **Rush it:** that offer's deadline minus 1 day, its pay +35 %. **Standard terms:** nothing.                        |
| 4   | `halt_request`   | a town, at least 2 trains             | A town asks for a halt for a commuter service.                             | **Run a special:** pay 300, a bonus offer. **Decline:** nothing.                                                   |
| 5   | `fog_morning`    | fog                                   | Thick fog on the line.                                                     | **Wait it out:** trains x0.9 for 1 day, gain 150 for caution. **Press on:** nothing.                               |
| 6   | `farmers_market` | spring or summer, a producing station | Local growers offer extra freight if the station works longer.             | **Extra shift:** pay 250, that station x1.4 for 2 days. **Decline:** nothing.                                      |
| 7   | `late_contract`  | an active contract                    | A customer asks for more time on a delivery, for less pay.                 | **Grant it:** that contract's deadline +2 days, its pay -15 %. **Hold the date:** nothing.                         |
| 8   | `inspector`      | at least 3 trains                     | A routine inspection offers a fast sign-off for a fee, or a slow free one. | **Fast sign-off:** pay 300. **Wait:** trains x0.95 for 1 day, gain 200 for the saved fee.                          |
| 9   | `scrap_buyer`    | age 1 or later                        | A dealer offers cash for old scrap near a depot.                           | **Sell:** gain 300. **Keep it:** a bonus offer.                                                                    |
| 10  | `snow_day`       | winter, a town                        | A snowy week; the town wants the line kept open late.                      | **Keep running:** pay 350, that town's stations x1.4 for 3 days. **Close early:** trains x0.9 for 1 day, gain 150. |

The choices follow two patterns (pay now for more activity, or take a small safe gain and a small
slowdown), and none is obviously right. The gists are placeholders; the final text is for UI/UX
and the author.

## 8. Testing

All headless and deterministic, in the standard of `docs/process/verification.md` (fixed seeds, no
`Math.random`, no wall clock, invariants not snapshots). The system takes small interfaces, not the
whole game, so Node can run it.

| Invariant                                                                                                                                                        | Test                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Same seed and same fixed steps give the same events and targets                                                                                                  | `src/sim/events.test.ts`                         |
| At game speed 1x and 3x the sequence of events is the same (the check is in the fixed step)                                                                      | same                                             |
| `eventsOn` 0 or `eventRateMul` 0: no event over a long run, and the weather and contract RNGs draw as with events on                                             | same                                             |
| Never before the first-event limit, never two within the cooldown, never two open, no id inside its own cooldown                                                 | same                                             |
| The mean rate is near `eventsPerDay` over several seeds (a failing seed is printed)                                                                              | same                                             |
| Every shipped event has two or three choices, one of them free, only known effect kinds, and a string for its id in `STR` and in the Hungarian table             | `src/data/content.test.ts`                       |
| For any money from 0 up no effect takes money below zero or below the reserve, or leaves a modifier beyond 0.7 to 1.5 or 3 days                                  | `src/sim/events.test.ts`                         |
| A contract effect never leaves less than half a day, and skips a contract that is not an offer or active                                                         | same                                             |
| The list of effect kinds is pinned; none removes or damages track, a train, a station or a building                                                              | same                                             |
| The outcome line of every choice names every number its effects carry                                                                                            | `src/ui/eventView.test.ts`                       |
| A save round trip keeps the RNG, the clock, an open event and the modifiers; the chain from 29 reaches 30 adding only defaults; `events` is in `KNOWN_SAVE_KEYS` | `src/sim/save.test.ts`, `src/sim/events.test.ts` |
| The two new rules are in `RULE_META` with ranges that hold their defaults                                                                                        | `src/sim/rules.test.ts`                          |

The map generation goldens (`src/world/mapgen.test.ts`) are not touched: events never use the
world's RNG.

## 9. Parts and build order

Each part is one pull request under about 400 changed lines. `src/game.ts` changes only as wiring.

| #   | Role         | Part                                                                                                                                                                                                         | Blocked by |
| --- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| 1   | Gameplay     | `src/sim/events.ts` (types, eligibility, the roll, effects over small interfaces, modifiers), the two rules in `src/sim/rules.ts`, the `events` table with the ten events and its validation in `content.ts` | none       |
| 2   | Gameplay     | the `event` alert type and `ALERT_DEFS` row in `src/sim/alerts.ts`                                                                                                                                           | none       |
| 3   | Gameplay     | the save: `SAVE_VERSION` 30, the `events` part, its `from: 29` step, `toJSON` and `load` on `EventSystem`                                                                                                    | 1          |
| 4   | Gameplay     | the step: `nextEventCheck` and a hook in `StepHooks` (as `season`), the modifiers applied to the `speed` and `gdt` the step hands on                                                                         | 1          |
| 5   | UI/UX        | strings in `src/strings.ts` and `src/data/strings.hu.ts`, `src/ui/eventView.ts` and `src/ui/eventPopup.ts`                                                                                                   | 1, 2       |
| 6   | Verification | `src/sim/events.test.ts`, the table checks in `src/data/content.test.ts`, `src/ui/eventView.test.ts`, the save and speed-independence tests                                                                  | 1, 3, 4, 5 |
| 7   | Engine       | wiring in `src/game.ts`: make the `EventSystem` and its RNG beside the weather's, give the step its hook and the save its part, open the popup, pause and restore the speed                                  | 3, 4, 5    |

Parts 1 and 2 start at once; 3, 4 and 5 run in parallel after them. The seam in `src/game.ts` (part 7) comes last, after the owner modules are on `develop` with the old behaviour untouched, as the
splitting rule asks: nothing the player sees changes until the system is wired. Verification may
start part 6's pure tests from part 1's interfaces and finish after 7.

## 10. Open questions for the author

1. **May an event cost money?** Section 4 allows small costs with a reserve. _Recommendation:_ yes;
   a trade-off with no cost is not a choice. Keep every cost under the reserve rule and a few
   hundred in the first age.
2. **Is "reputation later" in or out?** Reputation is gone. _Recommendation:_ out. "Later" is a
   timed modifier or a bonus offer the player can see, which needs no new state.
3. **Does an event pause the game?** _Recommendation:_ yes, restoring the speed on close; an event
   that lapses while the player looks away would punish them. The alert row lets a player turn the
   pop-up off, and then the free choice is taken.
4. **How often?** One about every 2.5 game days, none before day 2.5. _Recommendation:_ start
   there; `eventRateMul` tunes it without a build.
5. **Is a free choice in every event a fixed rule?** _Recommendation:_ yes, so an event is never a
   tax and can always be closed for nothing.
6. **A weather-setting effect.** _Recommendation:_ leave it out of the first build; no first event
   needs it, and part 4 stays smaller.
7. **Hungarian with the English, or after?** _Recommendation:_ together; the typecheck forces it,
   and one pass is cheaper than two.
8. **Events in the content editor?** _Recommendation:_ yes through the existing table path, but as
   a follow-up after the table and its validation land.
9. **Chains (a later event follows an earlier choice)?** _Recommendation:_ no. They need a saved
   choice history and a way to test paths; the first version is complete without them.
