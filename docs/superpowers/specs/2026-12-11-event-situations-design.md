# Situations: events that run for days

Author: Zsolt, with Claude. Date: 2026-12-11.
Status: draft for the author's review (issue #821). It changes no code.

Written against `develop` at `SAVE_VERSION` 31 (`src/sim/save.ts:43`), where the small events of
`2026-12-08-events-design.md` already live (`src/sim/events.ts`, `src/data/events.json`,
`src/engine/eventDesk.ts`, `src/ui/eventPopup.ts`). Pull request #787 takes save version 32, so
situations take **33**. Every symbol named here exists on `develop`; the new ones are marked "new".

## 1. Goal and non-goals

**Goal.** A _situation_ is an event that takes days to deal with, as in Stellaris. It starts with a
pop-up, shows a progress bar, and the player can switch between several _approaches_ at any time,
each with its own speed and price. Along the bar sit _stages_; reaching one pauses the game for a
small choice. Clearing the situation pays a visible, immediate reward; failing it leaves a
consequence that is a nuisance, never a bill. The end of one situation can bring the next
(a _chain_). Weather can start a situation, and a situation can set the weather.

The ten quick events stay as they are, beside the situations. They are the small, one-shot
decisions; situations are the occasional bigger thing to manage.

**Non-goals.**

- Failing never costs money, on any difficulty. A failure is a line slowed or closed for a couple
  of days, trains slower, a town less busy for a while. The only money a situation takes is what
  the player chose to pay for an approach.
- Nothing harmful beyond the events rule: a situation never destroys or removes track, a train, a
  station or a building (a closed effect list, section 5).
- No reputation, no new currency, no "reward later". Rewards are money, a bonus contract offer or
  a timed bonus, and they arrive the moment the situation is cleared.
- No branching story. A chain is a fixed next situation with a chance, not a tree of the player's
  choices (open question 6).
- No change to map generation, and no new weather kind (section 4).

## 2. The model

### 2.1 A situation as data

Content is data (AGENTS.md): `src/data/situations.json` (new), loaded through `src/data/content.ts`
like `events.json`: a key `situations` in `ContentBundle` and `CONTENT_KEYS`, an entry beside
`events: () => eventsJson`, a block in `validateContent`, so the content editor reads it. The table
holds ids and numbers; every text is in `src/strings.ts` under a group `situations` (new).

```jsonc
{
  "rate": { "firstDay": 3, "cooldownDays": 1.5, "maxRunning": 2 },
  "situations": [
    {
      "id": "snowdrift",
      "perDay": 0.3, // chance per game day while eligible, before eventRateMul
      "cooldownDays": 10, // before this id may start again
      "deadlineDays": 5, // days to clear it, from the start
      "when": { "needs": ["station"], "season": ["winter"], "minTrains": 1 },
      "place": { "kind": "line", "radius": 5 },
      "while": [{ "kind": "lineSlow", "mul": 0.7 }], // runs for as long as it is open
      "approaches": [{ "id": "shovel", "cost": 0, "perDay": 18 }],
      "stages": [{ "at": 30, "choices": [] }],
      "clear": [], // the reward
      "fail": [], // the consequence
      "next": [{ "id": "flood", "on": "any", "chance": 0.5, "delayDays": 1 }],
    },
  ],
}
```

Fields:

| Field           | Meaning                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| `id`            | stable id; the strings and the save use it                                                    |
| `perDay`        | how often it starts while its `when` holds (section 3); small for big situations              |
| `cooldownDays`  | the id does not start again for this many days after it began                                 |
| `deadlineDays`  | game days from the start until it fails with progress below 100                               |
| `when`          | the events' `EventWhen` (`needs`, `season`, `weather`, `minAge`, `minTrains`), with new needs |
| `place`         | where it happens, picked once at the start (section 5.2)                                      |
| `while`         | effects held while it is open and lifted when it ends (section 5)                             |
| `approaches`    | two to three ways to work on it; at least one costs 0 (section 2.3)                           |
| `stages`        | progress marks, each with a choice (section 2.4)                                              |
| `clear`, `fail` | effects when it ends in each way                                                              |
| `next`          | situations it may bring (section 3.3)                                                         |

The age scale that scales an event's money (`ageScale`, `src/sim/events.ts`) scales every `cost`
and every `money` amount here, so a table is written in first-age money.

### 2.2 Runtime state

`src/sim/situations.ts` (new) holds `SituationSystem`, built like `EventSystem`: plain functions
over small interfaces, state all plain data, so Node tests run it. It holds:

- the RNG (`new Rng(seed ^ SITUATIONS_SEED)`, a new constant apart from `EVENTS_SEED` 0x3e7e and the
  weather's 0x77ea), the hourly check clock `nextCheck`, `lastStarted` per id, `lastAny`;
- `running: RunningSituation[]` (new), one per open situation:
  `{ uid, id, startedDay, progress, approach, paid, stagesDone, place, targets, chainDepth, cause }`
  where `progress` is 0 to 100, `approach` an approach id, `paid` the approach ids already paid for
  in this situation (so a switch back is free), `stagesDone` the count of stage marks passed,
  `place` the picked tiles and focus (section 5.2), `targets` the picked town as for events,
  `chainDepth` 0 for a situation the check started and the link number for a chained one, and
  `cause` the id of the situation that chained it, or null (the "Because of ..." line);
- `pending: Pending[]` (new), the pop-ups waiting to be shown: a start pop-up, a stage pop-up or a
  result. Only the first is shown at a time;
- `chained: { id, startDay, depth, cause }[]` (new), situations the chains scheduled for a later
  day, carrying the link number and the earlier situation's id so the chain limit and the pop-up
  line survive the wait;
- `lingering: { mul, until, tiles }[]` (new), the `lineSlow` effects of a `fail` or `clear` that
  outlive the situation (every other timed effect goes to the `Modifier` list below). Once a situation ends, its place goes with it, so
  a lingering `lineSlow` carries its own copy of the tile keys; `tileMul` reads the running
  situations' `while` and approach effects and these. They are pruned when `until` passes;
- `weatherHold` (new): the weather a situation set and until when (section 5.3);
- the timed modifiers of events (`Modifier` in `src/sim/events.ts`) are reused for `trainSpeed`,
  `townPassengers` and `stationRate`; they stay in `EventSystem` so there is one list.

### 2.3 Progress and approaches

Progress is a number from 0 to 100. Each fixed step adds `perDay * dtDays` of the chosen
approach's rate, where `dtDays` is the step's game seconds over `daySeconds()` (`src/sim/rules.ts`).
So progress follows game time and is the same at every game speed. It never goes down on its own.

An approach is `{ id, cost, perDay, minAge?, effects? }`:

- `cost` is paid once, when the player _switches to_ it (and at the start, if it is the first pick),
  with the reserve rule of events (`choiceAvailable`, `reserveOf`): a paid approach is offered only
  when the player can pay it and keep the reserve, and its card is greyed with the reason when not.
  Switching back to an approach already paid for in this situation is free (no refund either).
- `perDay` is its speed in progress points per game day.
- `effects` (optional) are held while it is the chosen approach, such as "trains x0.95", and lifted
  when the player switches away.
- At least one approach of every situation costs 0 and is slow enough that, alone, it needs about
  1.1 times the deadline, so it fails by a little; with the stage choices that cost no money
  (section 2.4) it clears before the deadline. The free road works, but wants the stage help. A
  situation can always be answered for nothing.
- The player may switch at any time while the game runs or is paused, from the situation window
  (section 6.2). The switch takes effect at the next step.

### 2.4 Stages

A stage is `{ at, choices }`: when progress first reaches `at` (a number from 1 to 99), the stage
fires, once, and a small pop-up with two or three choices opens (and pauses, section 4). A choice is
`{ id, effects }`. A choice can use the effect `progress` (new) to move the bar a little (at most
plus or minus 15), and any effect of section 5. As with events, every stage has a choice that costs
nothing. If one step passes several stages, they queue in order.

On the progress track the stages are drawn as icons at their `at` position, lit once passed
(section 6.2).

### 2.5 How it ends

- **Cleared**: progress reaches 100. The `clear` effects run at once, the `while` effects and the
  approach's effects lift, and a toast and a result line show the reward with icons.
- **Failed**: the game day reaches `startedDay + deadlineDays` with progress below 100. The `fail`
  effects run, the `while` effects lift, a toast says what the consequence is and for how long.
  Fail effects never include a negative `money` (the validation rejects it, section 8).
- Either way `lastStarted` keeps the day, and `next` is rolled (section 3.3).
- A situation whose place no longer exists (a bridge was removed by the player) ends as cleared with
  no reward: it was not the player's fault, and it is not a punishment.

## 3. Triggers and frequency

### 3.1 The hourly check

As for events, one check per game hour in the fixed step (`SimStep.step`), only in play mode, with
a clock of its own, `nextSituationCheck` (new). It draws only when a roll is allowed:
`eventsOn` is 1, `eventRateMul` above 0, a station and a running train exist, the game day is past
`rate.firstDay`, fewer than `rate.maxRunning` (2) situations run, and `rate.cooldownDays` have
passed since the last start of any situation.

Then, for each situation in table order whose `when` holds and whose own cooldown is over, one draw
decides whether it starts: chance `perDay * eventRateMul / 24` for the hour. At most one situation
starts per check (the first whose draw succeeds). So frequency is per situation: a big one has
`perDay` 0.08, a small one 0.3, and `eventRateMul` scales them all, as it does the quick events.
Turning situations off changes nothing else in a run, because the RNG is its own.

Same id twice at once never happens: a running id is not eligible.

### 3.2 Weather starts a situation

`when.weather` is the existing `EventWhen.weather` (`rain`, `fog`, `storm`; a storm is rain with
`wind.level === 'storm'`, `src/sim/wind.ts`). Weather can also be a _trigger boost_: a situation may
list `perDayInWeather: { "storm": 0.25 }` (new) which replaces `perDay` while that weather holds.
The Flood uses it (section 7.2).

**There is no snow.** `WeatherKind` is `'clear' | 'rain' | 'fog'` (`src/sim/weather.ts:6`) and
nothing renders snow. Winter exists only as a season (`seasonOf`, `SEASON_FX.winter` tints the
ground). So "snowy" is a situation's _name and banner_, and its trigger is `season: ["winter"]`; it
needs no weather kind. Adding snow as a weather kind would touch the weather, the wind, the
renderers and the art, and is out of scope (open question 1).

### 3.3 Chains

`next` entries are `{ id, on: "clear" | "fail" | "any", chance, delayDays }`. When a situation ends
in a way that matches, each entry rolls `chance` on the situation RNG; a success puts
`{ id, startDay: today + delayDays }` in `chained`. On that day the situation starts as if the check
had picked it, but ignoring its `perDay`, its `firstDay`, the global cooldown and `maxRunning`
(a chain may take a third slot, at most one extra), while still needing its `when` to hold (if it
does not, for example there is no bridge, the chain quietly ends). A chained start is shown in the
pop-up as "Because of ..." with the earlier situation's name. A chain is at most three links; a
situation cannot chain to an id already running.

## 4. Pause behaviour

The author's rule: a new event and a new stage pause the game; a running situation does not.

| Moment                                | Pauses?                                                 |
| ------------------------------------- | ------------------------------------------------------- |
| A new quick event opens               | yes (as now, `EventDesk`)                               |
| A situation starts (the start pop-up) | yes, until the first approach is picked                 |
| A stage is reached (the stage pop-up) | yes, until a choice is made                             |
| A situation is running, bar moving    | no                                                      |
| A result (cleared or failed)          | no; a toast and the window line, with no choice to make |
| The situation window is open          | no; the window is a panel and does not stop the clock   |

`EventDesk` (`src/engine/eventDesk.ts`) already stops the clock, remembers the speed and restores it
on the answer. It is generalised (part 12, section 10) from "one open event" to "the first pending
item": it takes a `source` that yields the next pop-up, whichever system it comes from, and the
queue is ordered by arrival (an event first, then situation items). While one is shown the others
wait; when all are answered the speed returns once. A pop-up muted in the `event` alert row (section 6.5; one row for events and situations, so one
mute) takes the free choice at once, as for events: the first approach with cost 0, or the stage's
free choice.
A game loaded with a pending item shows it on the next `pump`, as events do.

## 5. Effects

Situations reuse the effect kinds of `EventEffect` (`src/data/content.ts`) and add a few. Every one
goes through an existing system.

| Kind             | Status | What it does                                                                                  | Runs through                                              |
| ---------------- | ------ | --------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `money`          | reused | gain `amount`; a negative one only in an approach's `cost` or a stage choice, never in `fail` | `Economy.earn`, `Economy.spend`                           |
| `offerContract`  | reused | a bonus offer, `payoutMul` times the usual                                                    | `ContractBoard.generate`                                  |
| `townPassengers` | reused | the picked town's stations make `mul` times the output for `days`                             | the timed modifier on `gdt` (`Modifier`)                  |
| `trainSpeed`     | reused | all trains `mul` times as fast for `days`                                                     | the timed modifier on the step's `speed`                  |
| `note`           | reused | a toast line only                                                                             | `Notices.push`                                            |
| `lineSlow`       | new    | trains on the situation's tiles run `mul` times as fast                                       | a per-tile factor read by the fleet's speed (section 5.1) |
| `setWeather`     | new    | the weather shown and used is `weather` at `intensity` for `days`                             | an overlay on `Weather` (section 5.3)                     |
| `progress`       | new    | move the situation's bar by `amount`                                                          | `SituationSystem` only; a stage choice or approach effect |

`contractPayout` and `contractTime` are not used by situations (they need a contract in the
context; a stage choice may still use them if the author wants, with the events' limits).

**Limits (new `SITUATION_LIMITS` beside `EVENT_LIMITS`).** `while` and `fail` modifiers last at most
5 game days with a factor between 0.25 and 1.5 (events keep 3 days and 0.7 to 1.5; a situation is
the bigger thing and may be harsher while it lasts). A `fail` effect is only one of `lineSlow`,
`trainSpeed`, `townPassengers`, `setWeather`, `note`. `progress` is within plus or minus 15.
`clear` money is at most 2000 first-age money. Two modifiers of one kind, target and
_source_ do not stack: the newer replaces the older, as for events. The source (new field on
`Modifier`, absent for quick events) is `{ uid, list }`: the running situation's `uid` and which of
its lists set it (`while`, `approach`, `stage`, `clear` or `fail`), so two situations never replace
each other's modifiers, and when a situation ends its `while` and `approach` modifiers (matched by
`uid`) are lifted while its `clear` and `fail` ones run their time; different sources multiply (the strike's `while` 0.9 and
`temp_crew`'s 1.03 give 0.927), and the product of all train-speed factors is kept between 0.25 and
1.5.

**Nothing destroyed.** No kind removes, damages or deletes anything. The effect list is closed and
pinned by a test (section 8). "A line closed for 2 days" is `lineSlow` with a very low `mul`, 0.25:
trains crawl but nothing blocks and no train is trapped (open question 2 asks whether a true
closure is wanted).

### 5.1 `lineSlow` and the place

`lineSlow` slows trains on a _set of track tiles_, the situation's `place.tiles`. The seam is the
fleet's speed: the step already passes `weather.speedFactor()` times the events' `speedMul` to
`fleet.tick`; a train's speed on its own tile is further multiplied by `SituationSystem.tileMul(
x, y)` (new), which is 1 off the set. The lookup is a `Set` of `y * width + x` keys per running
situation, so it costs one hash per moving train per step. Gameplay confirms the exact point in
`src/sim/fleet.ts` and `src/sim/body.ts`; a body's length never changes (AGENTS.md), only the speed
it advances at.

### 5.2 Picking the place

A `place` is `{ kind, radius? }` and is picked once at the start with the situation RNG, from what
exists, stored in the running state so a load gives the same tiles:

| Kind     | Candidates                                                                    | Tiles taken                                               |
| -------- | ----------------------------------------------------------------------------- | --------------------------------------------------------- |
| `line`   | open stations with track                                                      | the track tiles within `radius` path steps of the station |
| `bridge` | each connected run of `bridge` pieces (`TrackKind`, `src/world/track.ts:130`) | all tiles of that run plus 2 tiles of approach each side  |
| `depot`  | a depot station (`src/sim/startDepot.ts`)                                     | none (network-wide effects); the depot tile is the focus  |

`focus` is the tile the "Go there" button centres (`Camera.centerOn`, `src/engine/camera.ts:49`).
If no candidate exists the situation is not eligible: the needs `station`, `bridge` and `depot`
(new members of `EVENT_NEEDS`) answer this. Tiles are read from the track graph
(`src/world/track.ts`); the picking is a pure function over a small interface so it tests without
the world.

### 5.3 `setWeather`

`Weather` rolls its next kind from its own RNG at `nextChangeAt` (`src/sim/weather.ts:90`).
Overwriting `kind` would shift every later weather draw and break the rule that the situation RNG
changes nothing else. So `setWeather` is an _overlay_ (new `Weather.hold(kind, intensity, untilDay)`
and `Weather.release()`): while it lasts the weather reports and renders the held kind and strength
(`speedFactor`, the rain and fog shown, the wind's rain push), and the underlying rolls go on
untouched; when it ends the roll that was underneath shows. The hold is saved in the situations
part, and `Game` re-applies it after a load. Only `rain` and `fog` can be held (a storm is rain at
full intensity, with the wind following by its existing rule).

## 6. UI

The game is in English. The pictures are cheap: no per-feature art budget, and Codex can repaint
them later without code changes (section 6.4).

### 6.1 The pop-up, reworked (events and situations)

`src/ui/eventPopup.ts` keeps its form (a `Screen` on `ScreenManager`, `keepsTool`, footer buttons)
and grows:

- a **banner** across the top: a picture per event or situation id (section 6.4);
- the text under it; then the choices as **big cards**, not a plain footer row: each card has an
  icon, a label, and the outcome line from `src/ui/eventView.ts`, which lists each effect as an
  icon plus a number ("coin +400", "train x0.85 for 2 d");
- an **effect icon and colour per effect**: green for good, red for bad, grey for neutral. The
  polarity is derived from the effect (a `money` above 0, a `mul` above 1 on speed or output, a
  `progress` above 0 is good; the reverse is bad; `note` is neutral), by one pure function
  `effectTone(effect)` (new) so a label cannot disagree with its colour;
- **number keys 1 to 3** pick the choice with that number, shown as a small key badge on the card;
  a greyed (unaffordable) choice ignores its key;
- **no X and no Escape**: a choice is required. This is settled for the quick events too (#820, PR #823 removes their X); the
  existing behaviour that "a pop-up the player closed some other way comes back" is no longer
  reachable from the UI. The text never says a choice "costs no money"; a free card shows no price
  badge and its outcome line is its other effects, or a neutral "Nothing changes".

The start pop-up of a situation shows its approach cards (up to three, with cost and speed as a
"x days at this pace" number computed from `perDay`) and requires a pick; the stage pop-up shows
its two or three choices the same way and also shows the bar with the new mark lit.

### 6.2 The situation window

A `Screen` (new, `src/ui/situationWindow.ts`, id `situations`), of the notification family, not
modal over the clock: it does not pause. It shows one card per running situation:

- banner strip, title, and the "Because of ..." line if it was chained;
- the **progress bar** with stage icons along the track (lit when passed) and a deadline marker;
  under it "day 2 of 5" and a projected finish at the current pace;
- **approach cards** with large icons, each with its speed, price and held effects; the chosen one
  is highlighted; a click switches (and pays), a greyed card gives its reason;
- the held effects (`while`) as icon + tone chips, so the player sees what the situation is doing;
- a **Go there** button that pans the camera to `focus` (callback into `Game`, `centerOn`).

Below the running cards, a short list of the last results (cleared with the reward, failed with the
consequence and the days left on it). The list is for the session and the save keeps only the last
five.

**Where it opens from.** The alert bar (`src/ui/alertBar.ts`) is the row of alert icons that the
Notifications screen (`src/ui/notificationsScreen.ts`) configures. A situation chip (new, the same
`al-face` shape) joins that row while any situation runs: the banner's tiny icon, a count, and the
smallest days-left number. Clicking it opens the window. The Notifications screen gets a line that
opens it as well, so it is also reachable when nothing runs (it then shows the results list). Each
running situation also appears as a small button beside the existing alert icons, with its own
progress ring, so the player does not need to open the window to see how it goes.

### 6.3 Toasts

A situation's start, a stage reached, a result and a chain use `Notices.push` as now, but a toast
line gains an optional list of icon tokens (`{ icon, tone }[]`) next to its text, drawn by the toast
(`src/ui/toast.ts`) as small coloured chips: "Snowdrift cleared: coin +500, offer +1". No toast
pauses the game and none needs an answer.

### 6.4 Where the pictures come from

Two sets, both generated, nothing hand-drawn per item, and no new runtime dependency:

- **Icons**: about 24 inline SVG strings in `src/ui/eventIcons.ts` (new), one per concept (coin,
  train, speed up, speed down, clock, town, contract, weather rain, fog, wind, snow flake, water,
  bridge, line, depot, crew, tools, shovel, warning, stage flag, check, cross, key badge). Each is a
  single-path 24 by 24 shape that takes `currentColor`; the tone sets the colour from CSS custom
  properties (green, red, grey) that already exist for the alert severities where possible. The
  existing atlas icons in `src/art/icons.ts` are 16 px pixel sprites for the HUD and the map; they
  do not scale to cards, so inline SVG is the cheaper route for the DOM. A snowflake icon exists as
  an icon even though there is no snow weather.
- **Banners**: one per event and situation id, drawn at run time on a small canvas or as an SVG
  scene by `src/art/eventBanners.ts` (new, Art; it returns an SVG string and UI/UX only mounts it): a sky gradient by season, a ground line, and two or three
  simple shapes chosen by the id (drift mounds, a bridge with water, a gate with a sign). A banner
  is an _override point_: if `public/assets/event_<id>.webp` exists (a flat name, so Art's `public/assets` glob owns it and
  `ownership.json` needs no change), it is used instead; the loader is in `src/art/eventBanners.ts`
  (part 11), which tries the image and falls back to the generated one; Codex paints those later and nothing else changes. A missing file is not an
  error. A third-party picture goes in `src/data/credits.json` in the same change (AGENTS.md).

### 6.5 Alerts and strings

No new alert type: situations use the existing `event` row (`ALERT_TYPES`, `ALERT_DEFS`,
`src/sim/alerts.ts`), whose `popup` channel the player can mute in the Notifications screen. Muting
it takes the free approach and the free stage choices at once, as for quick events. Hungarian mirrors every key (`src/data/strings.hu.ts`),
which the typecheck enforces. Strings are flat under `situations`: a title, a text, a name per
approach, a title and text per stage, a result line for each end, for each id, and the generic
parts (buttons, "Go there", reasons, the "Because of" line). Numbers in a text come from the data.

## 7. The first three situations

Money is first-age money, scaled by `ageScale`. Rates: progress points per game day. Texts are
placeholders; the final text is for UI/UX and the author. The default `seasonDays` is 6
(`SEASON_DAYS`), so a winter is 6 days: a winter situation has to be frequent in that time.

### 7.1 Snowdrift on the line

A drift blocks the line near a station. It starts in winter, and it can lead to the flood.

```jsonc
{
  "id": "snowdrift",
  "perDay": 0.3,
  "cooldownDays": 10,
  "deadlineDays": 5,
  "when": { "needs": ["station"], "season": ["winter"], "minTrains": 1 },
  "place": { "kind": "line", "radius": 5 },
  "while": [{ "kind": "lineSlow", "mul": 0.7 }],
  "approaches": [
    { "id": "shovel", "cost": 0, "perDay": 18 },
    { "id": "salt", "cost": 150, "perDay": 32 },
    { "id": "plow", "cost": 350, "perDay": 45, "effects": [{ "kind": "trainSpeed", "mul": 0.97 }] },
  ],
  "stages": [
    {
      "at": 30,
      "choices": [
        {
          "id": "spare_crew",
          "effects": [
            { "kind": "money", "amount": -100 },
            { "kind": "progress", "amount": 10 },
          ],
        },
        {
          "id": "shift_by_hand",
          "effects": [
            { "kind": "trainSpeed", "mul": 0.97, "days": 1 },
            { "kind": "progress", "amount": 6 },
          ],
        },
      ],
    },
    {
      "at": 65,
      "choices": [
        {
          "id": "locals_help",
          "effects": [
            { "kind": "progress", "amount": 10 },
            { "kind": "townPassengers", "mul": 0.95, "days": 1 },
          ],
        },
        { "id": "keep_pace", "effects": [] },
      ],
    },
  ],
  "clear": [
    { "kind": "money", "amount": 500 },
    { "kind": "offerContract", "payoutMul": 1.3 },
  ],
  "fail": [
    { "kind": "lineSlow", "mul": 0.25, "days": 2 },
    { "kind": "townPassengers", "mul": 0.8, "days": 2 },
  ],
  "next": [
    { "id": "flood", "on": "clear", "chance": 0.35, "delayDays": 1 },
    { "id": "flood", "on": "fail", "chance": 0.7, "delayDays": 1 },
  ],
}
```

The free approach alone needs 5.6 days against a 5-day deadline (1.1 times); the two stage choices
that cost no money add 6 and 10 points, so with them the shovel clears in 4.7 days. The paid ones
save days.
Fail: the line crawls for 2 days (the author's "closed for 2 days") and the nearest town is 20 %
quieter for 2 days. Clear: 500 now and a richer contract on the board, both visible at once.
The flood chain is the "thaw": a melt after the winter; it is likelier when the drift was left.

### 7.2 Flood at the bridge

Water rises at a bridge. It is big and rare, and it can also start on its own from heavy weather.

```jsonc
{
  "id": "flood",
  "perDay": 0.06,
  "perDayInWeather": { "storm": 0.25 },
  "cooldownDays": 14,
  "deadlineDays": 4,
  "when": { "needs": ["bridge"], "minTrains": 2 },
  "place": { "kind": "bridge" },
  "onStart": [{ "kind": "setWeather", "weather": "rain", "intensity": 0.8, "days": 2 }],
  "while": [{ "kind": "lineSlow", "mul": 0.5 }],
  "approaches": [
    { "id": "pumps", "cost": 0, "perDay": 23 },
    { "id": "sandbags", "cost": 350, "perDay": 42 },
    {
      "id": "detour",
      "cost": 200,
      "perDay": 34,
      "effects": [{ "kind": "trainSpeed", "mul": 0.95 }],
    },
  ],
  "stages": [
    {
      "at": 25,
      "choices": [
        {
          "id": "volunteers",
          "effects": [
            { "kind": "townPassengers", "mul": 1.1, "days": 2 },
            { "kind": "progress", "amount": 10 },
          ],
        },
        { "id": "wait_and_see", "effects": [] },
      ],
    },
    {
      "at": 60,
      "choices": [
        {
          "id": "clear_debris",
          "effects": [
            { "kind": "money", "amount": -150 },
            { "kind": "progress", "amount": 12 },
          ],
        },
        { "id": "let_it_pass", "effects": [] },
      ],
    },
  ],
  "clear": [
    { "kind": "money", "amount": 700 },
    { "kind": "offerContract", "payoutMul": 1.4 },
  ],
  "fail": [
    { "kind": "lineSlow", "mul": 0.25, "days": 2 },
    { "kind": "townPassengers", "mul": 0.8, "days": 3 },
  ],
  "next": [],
}
```

`onStart` (new) lists effects that run once at the start; here the situation sets the weather, the
other direction of the link. The pumps alone need 4.3 days against 4; with the free volunteers (+10)
they clear in 3.9. A flood started by a chain ignores `when.weather` and `perDay` but still needs
a bridge.

### 7.3 Depot strike

The crew at the depot walk out. No place on the map but the depot; the effect is on the whole
network, mild, and it asks for patience or a pay deal.

```jsonc
{
  "id": "depot_strike",
  "perDay": 0.08,
  "cooldownDays": 16,
  "deadlineDays": 5,
  "when": { "needs": ["depot"], "minTrains": 3, "minAge": 1 },
  "place": { "kind": "depot" },
  "while": [{ "kind": "trainSpeed", "mul": 0.9 }],
  "approaches": [
    { "id": "talks", "cost": 0, "perDay": 17.5 },
    { "id": "raise", "cost": 600, "perDay": 45 },
    {
      "id": "temp_crew",
      "cost": 350,
      "perDay": 30,
      "effects": [{ "kind": "trainSpeed", "mul": 1.03 }],
    },
  ],
  "stages": [
    {
      "at": 35,
      "choices": [
        { "id": "meet_reps", "effects": [{ "kind": "progress", "amount": 14 }] },
        { "id": "stand_firm", "effects": [{ "kind": "trainSpeed", "mul": 0.97, "days": 1 }] },
      ],
    },
    {
      "at": 70,
      "choices": [
        {
          "id": "offer_bonus",
          "effects": [
            { "kind": "money", "amount": -200 },
            { "kind": "progress", "amount": 12 },
          ],
        },
        { "id": "wait_them_out", "effects": [] },
      ],
    },
  ],
  "clear": [
    { "kind": "money", "amount": 400 },
    { "kind": "trainSpeed", "mul": 1.1, "days": 3 },
  ],
  "fail": [
    { "kind": "trainSpeed", "mul": 0.85, "days": 3 },
    { "kind": "townPassengers", "mul": 0.85, "days": 3 },
  ],
  "next": [],
}
```

Talks alone need 5.7 days against 5; with the free `meet_reps` (+14) they clear in 4.9. The strike fits the
second age or later (`minAge` 1) because it needs a crewed depot. Clear: money and a visible
"trains x1.1 for 3 days" for the crew's goodwill.

## 8. Save

Situations have state that must survive a save: the RNG, the check clock, `lastStarted` and
`lastAny`, the running situations with progress, approach, stages done and place, the pending
pop-ups, the scheduled chains, the weather hold and the last five results.

**It needs a new top-level part, so a new save version.** Following AGENTS.md:

- `SAVE_VERSION` goes to 33 in `src/sim/save.ts`. #787 takes 32 and lands first; if it does not,
  the part that lands second takes the next number and renumbers its step.
- A `MIGRATIONS` entry with `from: 32` that sets `situations` to its defaults (no RNG state, so the
  seeded stream starts fresh; no running situations) and does nothing else. Its `note` says
  situations start fresh.
- `situations` is added to `SAVE_PART_KEYS`, which puts it in `KNOWN_SAVE_KEYS`; the `SaveParts`
  type then requires it (see the next point).
- The part's fields are the RNG state, `nextCheck`, `lastStarted`, `lastAny`, `running` (with
  `paid`, `chainDepth` and `cause`), `pending`, `chained` (with `depth` and `cause`), `lingering`
  (with its own tile keys), `weatherHold` and the last results.
- `Modifier.source` travels in the `events` part: `EventSystem.toJSON` writes it and `load` keeps
  it; a modifier without one (every save before v33) reads as a quick event's. The field is
  optional, so no step is needed for it.
- `SaveParts.situations` is optional until the wiring part has landed, because `src/game.ts`
  (Engine) builds the save; a small Gameplay part then makes it required (section 10).
- The part holds ids and numbers, never text. An id the content table no longer has is dropped on
  load with its pop-up; a running situation of an unknown id is dropped; a malformed field keeps its
  fresh value (as `EventSystem.load` does).
- With `eventsOn` 0 the part exists and holds its defaults.

## 9. Testing

All headless and deterministic, in the standard of `docs/process/verification.md`: fixed seeds, no
`Math.random`, no wall clock, invariants and not snapshots. The system takes small interfaces, so
Node runs it. The map generation goldens are untouched: situations never use the world's RNG.

| Invariant                                                                                                                                                                                                                                                                          | Test                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Same seed and same fixed steps give the same situations, places and chain outcomes; at game speed 1x and 3x the sequence and the progress are the same                                                                                                                             | `src/sim/situations.test.ts`     |
| `eventsOn` 0 or `eventRateMul` 0: nothing starts, and the weather, contract and events RNGs draw as with situations on                                                                                                                                                             | same                             |
| Never before `firstDay`, never above `maxRunning` (a chain at most one more), never two of one id, never within an id's own cooldown                                                                                                                                               | same                             |
| The per-day rate of each situation is near its `perDay` over several seeds; a big one starts less often than a small one (a failing seed is printed)                                                                                                                               | same                             |
| Progress rises by `perDay * dtDays` of the chosen approach, never falls except by a `progress` effect, and finishes at the same game day at any step size                                                                                                                          | same                             |
| A stage fires once, in order, when progress first crosses `at`; several in one step queue in order                                                                                                                                                                                 | same                             |
| It clears exactly when progress reaches 100 and fails exactly at `startedDay + deadlineDays` below 100; the `while` effects lift in both cases                                                                                                                                     | same                             |
| For any money, a paid approach or stage choice is refused below the reserve; no `fail` effect, and no code path of a failure, spends money; never below zero                                                                                                                       | same, `src/data/content.test.ts` |
| Every shipped situation has a free approach whose own time (100 over its `perDay`) is 1.05 to 1.2 times the deadline, and that clears before the deadline once the progress of the money-free stage choices is added; two or three approaches; every stage has a money-free choice | `src/data/content.test.ts`       |
| Every `fail` effect is in the allowed set; `lineSlow` and modifiers stay in `SITUATION_LIMITS`; the effect kind list is pinned and none destroys anything                                                                                                                          | `src/sim/situations.test.ts`     |
| `tileMul` is 1 off the place and the `mul` on it, and a vehicle's body length is unchanged by it                                                                                                                                                                                   | `src/sim/situations.test.ts`     |
| Place picking is deterministic, picks only existing candidates, and a situation with no candidate is not eligible; a vanished place ends it cleared, no reward                                                                                                                     | same                             |
| A chain schedules after the delay, needs its `when`, never exceeds three links, never starts a running id                                                                                                                                                                          | same                             |
| `setWeather` overlay leaves the weather RNG state unchanged and ends on time                                                                                                                                                                                                       | `src/sim/weather.test.ts`        |
| The desk takes pending items in arrival order, stops the clock once, restores the speed after the last, and takes the free choice when muted                                                                                                                                       | `src/engine/eventDesk.test.ts`   |
| `effectTone` is green for gains, red for losses, grey for `note`, for every kind; the outcome line names every number its effects carry                                                                                                                                            | `src/ui/eventView.test.ts`       |
| A save round trip keeps the RNG, clocks, running state, pending items and chain schedule; the step from 32 to 33 adds only defaults; `situations` is in `KNOWN_SAVE_KEYS`                                                                                                          | `src/sim/save.test.ts`           |
| Every id has strings in `STR` and in the Hungarian table; every effect kind has an icon                                                                                                                                                                                            | `src/data/content.test.ts`       |
| If a new rule is added (section 11 question 4), its `RULE_META` range holds its default                                                                                                                                                                                            | `src/sim/rules.test.ts`          |

The art checks of CORE.md A44 do not apply: no atlas frame, count or anchor changes.

## 10. Parts and build order

Each part is one pull request under about 400 changed lines. `src/game.ts` changes only as wiring,
and last.

| #   | Role                                | Part                                                                                                                                                                                                                                                                                                                                                | Blocked by    |
| --- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | Gameplay                            | `src/sim/situations.ts` (types, picking, the roll, progress, stages, ends, chains, effects over small interfaces), `SITUATION_LIMITS`, the `source` field on `Modifier`, the needs `station`, `bridge`, `depot`, `perDayInWeather`, `onStart`, `situations.json` with only `depot_strike` (it needs nothing new) and its validation in `content.ts` | none          |
| 2   | Gameplay                            | `lineSlow`: the per-tile factor in the fleet's speed, `tileMul`, `lingering`, old behaviour kept when no situation runs                                                                                                                                                                                                                             | 1             |
| 3   | Gameplay                            | `Weather.hold` overlay and `setWeather` (`src/sim/weather.ts`)                                                                                                                                                                                                                                                                                      | none          |
| 4   | Gameplay                            | icon tokens on `Notice` in `src/sim/notices.ts`                                                                                                                                                                                                                                                                                                     | none          |
| 5   | Gameplay                            | the flood in `situations.json`                                                                                                                                                                                                                                                                                                                      | 1, 2, 3       |
| 6   | Gameplay                            | the snowdrift in `situations.json`, with its chain to `flood`                                                                                                                                                                                                                                                                                       | 1, 2, 5       |
| 7   | Gameplay                            | the save: `SAVE_VERSION` 33, the `situations` part (optional in `SaveParts`), its `from: 32` step, `toJSON` and `load`; the step hook (`nextSituationCheck`) in `StepHooks`                                                                                                                                                                         | 1, 2, 3, #787 |
| 8   | UI/UX with Gameplay (`scope:cross`) | strings in `src/strings.ts` and the Hungarian mirror in `src/data/strings.hu.ts` (the typecheck ties them, so one pull request; `strings.hu.ts` is Gameplay's), `src/ui/eventIcons.ts`, `effectTone` and the outcome lines in `src/ui/eventView.ts`                                                                                                 | 1, 5, 6       |
| 9   | UI/UX                               | the pop-up rework: banner slot, cards, number keys, for events and situations (`src/ui/eventPopup.ts`)                                                                                                                                                                                                                                              | 8             |
| 10  | UI/UX                               | the situation window, the alert bar chip, the Notifications line, icon toasts (`src/ui/situationWindow.ts`, `alertBar.ts`, `toast.ts`)                                                                                                                                                                                                              | 4, 8, 9       |
| 11  | Art                                 | `src/art/eventBanners.ts` generated banners per id (an SVG string UI/UX mounts), and the loader for the flat override `public/assets/event_<id>.webp` (Codex paints later)                                                                                                                                                                          | 8             |
| 12  | Engine                              | `src/engine/eventDesk.ts` generalised to a queue of pending items; wiring in `src/game.ts`: build the system and its RNG, step hook, save part, the window, "Go there", pause and restore                                                                                                                                                           | 7, 9, 10, 11  |
| 13  | Gameplay                            | `SaveParts.situations` becomes required                                                                                                                                                                                                                                                                                                             | 12            |
| 14  | Verification                        | `src/sim/situations.test.ts`, the table checks (strings, balance), `eventDesk`, `eventView`, save and weather overlay tests                                                                                                                                                                                                                         | 1 to 13       |

Parts 1, 3 and 4 start at once; 2 follows 1, 5 and 6 follow in turn, and 8 to 11 follow part 8 (part 10 also part 4). Verification may start its pure tests early and finishes last. The seam in `src/game.ts`
(part 12) comes last, after the owner modules are on `develop` with the old behaviour untouched, as
the splitting rule asks: nothing the player sees changes until the system is wired. Part 9 reworks
the quick events' pop-up too (the X is already gone with #820); it is the one visible change before part 12, and Engine's
`EventDesk` already copes with a pop-up that cannot be closed by hand. The banners (part 11) carry
no ownership change: the drawing is Art's in `src/art`, the mounting UI/UX's.

## 11. Open questions for the author

1. **Snow as a weather kind?** It does not exist; "Snowdrift" would be a winter situation with no
   snow falling. _Recommendation:_ yes for the first build, as a name, banner and icon only; add a
   snow weather kind later as its own issue.
2. **A true line closure?** The spec's "closed" is `lineSlow` at 0.25. A real closure needs a
   block in traffic control and a rule for a train already inside. _Recommendation:_ keep the crawl
   for now; a closure is a follow-up once Gameplay has studied the traffic sections.
3. **Does paying to switch approach refund anything?** _Recommendation:_ no refund, and switching
   back to one already paid for in this situation is free, so the player is not punished for
   changing their mind but cannot cash in on it.
4. **Separate tuning rules for situations?** `eventsOn` and `eventRateMul` scale both. A
   `situationRateMul` would let the player turn the bigger ones down alone. _Recommendation:_ not
   yet; one knob is simpler, and the per-situation `perDay` is in the content editor.
5. **May a stage choice cost money?** The author allowed an approach cost; a stage choice with a
   small cost (100 to 200) is in the examples. _Recommendation:_ yes, under the reserve rule, with a
   free choice always present, as for events.
6. **Chains: only forward, or tied to the player's choices?** The spec lets a chain depend on
   `clear` or `fail`. _Recommendation:_ keep that, nothing else; a chain tied to a specific stage
   choice needs a saved history and more tests.
7. **No X on the quick events too?** Settled: #820 (PR #823) removes it; the situation pop-ups follow.
8. **Banners in `src/ui` or `src/art`?** The generated banners are drawing code, Art's craft, but
   they live in the DOM layer. _Recommendation:_ Art owns `src/art/eventBanners.ts` returning an
   SVG string, and UI/UX only mounts it; this keeps the ownership map unchanged.
9. **Where does the window open on a small screen?** _Recommendation:_ as a side panel docked
   under the alert bar on wide screens and a full-width sheet below 700 px, as other panels do.
10. **Hungarian with the English?** _Recommendation:_ together, as for events; the typecheck
    forces it.
