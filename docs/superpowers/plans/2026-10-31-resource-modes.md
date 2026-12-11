# Resource Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three difficulties fixed at game start, a global stock in Easy and Normal, food bought at 0 with auto-buy for the rest, bankruptcy in every mode, construction sites in Hard.

**Architecture:** `gameMode()` is module state like `supplyMode()` and stays separate from it, because old Simple saves become Normal and keep their chains. The global stock is one real `Store` keyed `global`, kept beside `grid` in `StoreRegistry`, so removing a depot never moves goods out of it. The existing lookups (`townStore`, `supplierFor`, `dockOf`) keep answering with a place's own store; whoever consumes wraps that in a `DrawingStore` through `stores.drawsFrom(own)`, which takes from the own store, then the global stock, then the market.

**Tech Stack:** TypeScript, PixiJS v8, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-30-resource-modes-design.md`

## Global Constraints

- Work on a new branch `gameplay/306-resource-modes` from `core/306-resource-modes-spec`, which carries the spec and this plan, with `origin/develop` merged in first. Use the worktree `G:DEVwtstores`, never `G:DEVTerepasztal	erepasztal`.
- Helpers named in a test snippet and defined by no task (`normalWorld`, `tickDays`, `barOn` and the like) are local to that test file.
- Before running tests: `export TEMP=/g/DEV/wt/tmp-stores TMP=/g/DEV/wt/tmp-stores`. Python is not installed.
- Gate after each stage: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npx vitest run src`. Pipe nothing into them: a pipe hides the exit code.
- The goldens in `src/sim/trafficSoak.test.ts` are a contract only the author may change. Task 6 stops and asks.
- Every player-facing string goes in `src/strings.ts` and `src/data/strings.hu.ts`, a new tunable also in `src/data/names.hu.ts`. Code, comments and commits are in English.
- `SAVE_VERSION` is 23 as this plan is written. Develop moves: use the next free number.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Stop at the end of each stage: run the gate, report, and open a PR only on the author's yes. Re-merge develop and rerun the gate right before any merge.

## Review Focus

- The last depot is removed in Normal: the goods stay in the global stock, its cap is 0 and building still pays from it. Test in Task 2.
- The global stock is at its limit: a train cannot unload and loses nothing, and automatic freight does not load at a store when no depot has room. Tests in Tasks 2 and 7.
- A steam engine at a stop with no coal but wood in stock burns the wood and buys nothing. Test in Task 10.
- A save or a level with 0 money does not end at load, and no click of the player's can reach 0. Tests in Task 11.
- An upgrade, placement or undo of a Hard site gives back all that was delivered, and a site survives a save. Tests in Task 16.

---

## Stage 1: Normal, the global stock

### Task 1: The game mode

**Files:**

- Create: `src/sim/gameMode.ts`, `src/testing/storeRules.ts`
- Modify: `vitest.config.ts`, `src/testing/simWorld.ts`, `src/sim/save.ts`, `src/game.ts`, `src/main.ts`, `src/intent.ts`
- Test: `src/sim/gameMode.test.ts`, `src/sim/save.test.ts`

**Interfaces:**

- Produces: `type GameMode = 'easy' | 'normal' | 'hard'`, `GAME_MODES`, `DEFAULT_MODE = 'normal'`, `gameMode()`, `setGameMode(m: GameMode | undefined | null)`, `supplyOfMode(m): SupplyMode`, `hasGlobalStock(): boolean`, `SaveGame.mode`, `new Game(spec, supply, mode)`, `simWorld({ mode })`.

- [ ] **Step 1: Write the failing tests**

```ts
it('falls back to Normal for anything that is no mode', () => {
  setGameMode('hard');
  setGameMode(undefined);
  expect(gameMode()).toBe('normal');
});
it('takes the chains from the mode', () => {
  expect(supplyOfMode('easy')).toBe('simple');
  expect(supplyOfMode('normal')).toBe('full');
  expect(supplyOfMode('hard')).toBe('full');
});
it('has a global stock in Easy and Normal only', () => {
  setGameMode('hard');
  expect(hasGlobalStock()).toBe(false);
  setGameMode('easy');
  expect(hasGlobalStock()).toBe(true);
});
```

In `save.test.ts`: a v23 save with `supply: 'simple'` migrates to `mode: 'normal'` and keeps `supply: 'simple'`.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/gameMode.test.ts src/sim/save.test.ts`
Expected: FAIL, `gameMode` not defined.

- [ ] **Step 3: Implement**

`src/sim/gameMode.ts` in the shape of `supply.ts`. `src/testing/storeRules.ts` runs `beforeEach(() => setGameMode('hard'))`, and `vitest.config.ts` names it in `setupFiles`, with a comment: the tests that predate the modes pin store-by-store rules, which are Hard's. `simWorld` takes `mode` and sets it where it sets the supply mode.

Save: `mode` in `SaveGame` and the parts map beside `supply`, migration from 23: `j.mode = 'normal'`. In `Game`: the constructor sets the mode first, `toJSON` writes it, and the load sets it before `this.stores.load`; the supply line sits after that call today and moves with it. `main.ts` keeps a `mode` beside `supply` for every path: save and intent give theirs, a level runs Normal. `Intent` `new` gains `mode?: GameMode`.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/gameMode.test.ts src/sim/save.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src vitest.config.ts
git commit -m "Game mode: easy, normal and hard, fixed for a save"
```

### Task 2: The global stock in the registry

**Files:**

- Modify: `src/sim/stores.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/sim/stores.test.ts`

**Interfaces:**

- Consumes: `hasGlobalStock()`, `gameMode()`.
- Produces: `StoreRegistry.global: Store` (key `global`, `StoreKind` gains `'global'`), `dockOf(depot)` answering `global` outside Hard.

- [ ] **Step 1: Write the failing tests**

Use a `normalWorld()` helper in the test file: `simWorld({ mode: 'normal' })` with two depots, one town, one warehouse outside it.

```ts
it('caps the stock at what the depots hold', () => {
  const { stores } = normalWorld();
  expect(stores.global.cap('wood')).toBe(2 * rules.depotCap);
});
it('docks every depot at the one stock and keeps no store of a depot', () => {
  const { stores, depots } = normalWorld();
  expect(depots[0].dock).toBe(stores.global);
  expect(depots[1].dock).toBe(stores.global);
  expect(stores.byKey(`st:${depots[0].id}`)).toBeUndefined();
});
it('shows the stock whatever was selected, and offers no other', () => {
  const { stores, town } = normalWorld();
  stores.selected = stores.byKey(`town:${town.id}`)!;
  expect(stores.selected?.key).toBe('global');
  expect(stores.choices().map((s) => s.key)).toEqual(['global']);
});
it('keeps the goods when the last depot goes, with no room left', () => {
  const { stores, removeDepots } = normalWorld();
  stores.global.amounts.set('wood', 500);
  removeDepots();
  expect(stores.global.get('wood')).toBe(500);
  expect(stores.global.cap('wood')).toBe(0);
  expect(stores.global.add('wood', 10)).toBe(0);
});
it('lets a station refuse what the stock has no room for', () => {
  const { stores, depots } = normalWorld();
  stores.global.amounts.set('wood', stores.global.cap('wood'));
  expect(depots[0].store('wood', 10)).toBe(0);
});
it('moves a saved depot store into the stock, and a warehouse keeps its own', () => {
  const { stores, depots, warehouse } = normalWorld();
  stores.load([
    { key: `st:${depots[0].id}`, amounts: { wood: 40 }, famine: false },
    { key: `st:${depots[1].id}`, amounts: { wood: 2 }, famine: false },
    { key: `st:${warehouse.id}`, amounts: { stone: 7 }, famine: false },
  ]);
  expect(stores.global.get('wood')).toBe(42);
  expect(stores.byKey(`st:${warehouse.id}`)?.get('stone')).toBe(7);
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/stores.test.ts`
Expected: FAIL, `global` undefined.

- [ ] **Step 3: Implement in `stores.ts`**

- `global` is built in the constructor. `refresh` puts it in the `stores` map only while `hasGlobalStock()`, so a Hard save and every test on Hard keep their lists. `clear` empties it, flows included.
- Its cap: the sum of `rules.depotCap * s.level` over the depots, counted in `refresh` the way `plants` is. Power 0. The grid and it are skipped by `nearest`, `choices` and `selected`'s search.
- `refresh` wants no depot store while `hasGlobalStock()`.
- `dockOf`: a depot's is `global` while `hasGlobalStock()`.
- `selected` answers `global` while `hasGlobalStock()` and its setter does nothing; `choices()` answers `[global]`.
- `label(global)` is `STR.stores.global` (`Global stock` / `Közös készlet`).
- `heirAt`: a key naming a depot, or no place, goes to `global` while `hasGlobalStock()`. `load` and `refresh` go through it, so the save needs no store migration.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/stores.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Stores: one global stock in place of the depots' own"
```

### Task 3: Drawing on the stock

**Files:**

- Modify: `src/sim/stores.ts`, `src/sim/step.ts`, `src/sim/houses.ts`, `src/sim/trains.ts`, `src/sim/fleet.ts`
- Test: `src/sim/stores.test.ts`, `src/sim/trainStores.test.ts`

**Interfaces:**

- Consumes: `StoreRegistry.global`.
- Produces: `class DrawingStore extends Ledger implements ResourceStore`, `StoreRegistry.drawsFrom(own: ResourceStore | null): ResourceStore | null`.

- [ ] **Step 1: Write the failing tests**

```ts
it('takes from the own store first, then the stock, and adds to the own store alone', () => {
  const { stores, town } = normalWorld();
  const own = stores.byKey(`town:${town.id}`)!;
  own.amounts.set('food', 3);
  stores.global.amounts.set('food', 10);
  const at = stores.drawsFrom(own)!;
  expect(at.take('food', 5)).toBe(5);
  expect(own.get('food')).toBe(0);
  expect(stores.global.get('food')).toBe(8);
  at.add('food', 4);
  expect(own.get('food')).toBe(4);
  expect(stores.global.get('food')).toBe(8);
});
it('stops a works when its own store is full, however much the stock holds', () => {
  const { stores, town } = normalWorld();
  const own = stores.byKey(`town:${town.id}`)!;
  own.amounts.set('wood', own.cap('wood'));
  stores.global.amounts.set('wood', 1000);
  const at = stores.drawsFrom(own)!;
  expect(at.get('wood') + 1 <= at.cap('wood')).toBe(false);
});
it('feeds a town with an empty store from the stock', () => {
  const { stores, town } = normalWorld();
  stores.global.amounts.set('food', 10);
  stores.tickUpkeep(
    weekSeconds(),
    new Map([[stores.drawsFrom(stores.byKey(`town:${town.id}`)!)!, 4]]),
  );
  expect(stores.global.get('food')).toBeCloseTo(10 - 4 * rules.wheatPerCrew);
});
it('declares famine on the town when the stock has no food either', () => {
  const { stores, town } = normalWorld();
  const own = stores.byKey(`town:${town.id}`)!;
  stores.tickUpkeep(weekSeconds(), new Map([[stores.drawsFrom(own)!, 4]]));
  stores.tickUpkeep(weekSeconds(), new Map([[stores.drawsFrom(own)!, 4]]));
  expect(own.famine).toBe(true);
});
it('is the store itself on Hard', () => {
  setGameMode('hard');
  const { stores, depot } = storeWith({});
  expect(stores.drawsFrom(depot)).toBe(depot);
});
```

In `trainStores.test.ts`, on Normal: a train at a fuel stop outside every town, with no store within `rules.fuelReach`, fills up from the global stock; a train at a Townhouse takes its town's store first, then the stock. An emergency refuel takes from its supplier, then the stock; with wood in stock but no water it takes nothing and the train stays out of fuel.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/stores.test.ts src/sim/trainStores.test.ts`
Expected: FAIL, `drawsFrom` not defined.

- [ ] **Step 3: Implement**

`DrawingStore(own, backing)`:

- `get` is own plus backing; `cap` is own's cap plus `backing.get(id)`, so that `cap - get` stays the own store's room (`tickBuildings` reads room that way). Say so in a comment.
- `add` goes to own, `take` to own then backing, with `haul` passed on. `held` adds both up, `famine` and `key` are own's, `weeklyFlow` own's.
- `membersOf` answers own's members, so `feed` can declare famine.

`drawsFrom(own)` answers null for null; on Hard, and for `global` itself, answers own; else one `DrawingStore` per own, kept in a map cleared where `worksOf` is.

Call sites:

- `step.ts`: `eaters` and the famine check on a station wrap `townStore` and `supplierFor`.
- `houses.ts` `store(h)` wraps `townStore`.
- `worksStore`: `withGrid(drawsFrom(base))`.
- `trains.ts` `stationStore` wraps the dock. `fuelSupplierFor` answers `global` while `hasGlobalStock()`, so the reach no longer applies. The town-store fallback in `depart` wraps too.
- `fleet.ts` `supplierOf`: `drawsFrom(supplierFor(...)) ?? stores.global` while `hasGlobalStock()`.
- `Fleet.emergencyRefuel` works on a preview first, as `refuelAll` does: with less than every tank needs, it takes nothing at all and the train stays out of fuel. `src/ui/trainScreen.ts` keeps calling it.

`Station.dock` and `Station.outlet` stay raw: trains unload into the own store and load from it.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/stores.test.ts src/sim/trainStores.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Stores: towns, works and trains draw what they lack from the stock"
```

### Task 4: Building pays from the stock

**Files:**

- Modify: `src/sim/stores.ts`, `src/sim/build.ts`, `src/ui/buildInfo.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/sim/build.test.ts`

**Interfaces:**

- Consumes: `StoreRegistry.global`.
- Produces: `StoreRegistry.payerFor` answering `global` while `hasGlobalStock()`, `STR.build.noStock(what)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('builds anywhere from the stock, however far the nearest store', () => {
  const w = simWorld({ mode: 'normal' });
  w.stores.global.amounts.set('wood', 999);
  w.stores.global.amounts.set('stone', 999);
  const far = w.builder.placeStation(farX, farY, 'warehouse');
  expect(far).not.toBeNull();
  expect(w.stores.global.get('wood')).toBeLessThan(999);
});
it('names what the stock lacks, and takes nothing from a warehouse', () => {
  const w = simWorld({ mode: 'normal' });
  warehouseWith(w, { wood: 999, stone: 999 });
  const c = w.builder.affordable({ wood: 10 }, 5, 5);
  expect(c.ok).toBe(false);
  expect(c.reason).toBe(STR.build.noStock(`10 ${cargoWord('wood')}`));
});
it('gives a refund back to the stock', () => {
  const w = simWorld({ mode: 'normal' });
  w.stores.global.amounts.set('wood', 999);
  w.stores.global.amounts.set('stone', 999);
  const s = w.builder.placeStation(farX, farY, 'warehouse')!;
  const left = w.stores.global.get('wood');
  w.builder.removeStation(s);
  expect(w.stores.global.get('wood')).toBeGreaterThan(left);
});
```

`farX`, `farY`: a tile beyond `rules.buildReach` of every store in the world. Add `warehouseWith` to `src/testing/storeFixtures.ts` in the shape of `townWith`.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/build.test.ts`
Expected: FAIL, the far placement answers null.

- [ ] **Step 3: Implement**

- `payerFor` checks `global` alone while `hasGlobalStock()`.
- `Builder.affordable`'s refusal uses `STR.build.noStock` there.
- `Builder.pay` finds the payer through a new `stores.payerOf(key, x, y)`: `global` for its key, else today's `nearest` search.
- `Builder.refund` gives to `global` while `hasGlobalStock()`.
- `buildInfo.ts` reads `stores.global` for the store-in-reach lines while `hasGlobalStock()`.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/build.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Building pays from the global stock, anywhere"
```

### Task 5: The top bar

**Files:**

- Modify: `src/ui/resourceBar.ts`, `src/ui/panels.ts`, `src/ui/townPanel.ts`
- Test: `src/ui/resourceBar.test.ts`

**Interfaces:**

- Consumes: `stores.selected`, `stores.choices()`.
- Produces: nothing later tasks use.

- [ ] **Step 1: Write the failing test**

```ts
it('shows no store button with one choice', () => {
  const bar = barOn(simWorld({ mode: 'normal' }));
  expect(bar.root.querySelector<HTMLElement>('.res-store')!.style.display).toBe('none');
});
it('keeps the store button on Hard', () => {
  const bar = barOn(hardWorldWithTwoStores());
  expect(bar.root.querySelector<HTMLElement>('.res-store')!.style.display).toBe('');
});
```

- [ ] **Step 2: Run it**

Run: `npx vitest run src/ui/resourceBar.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

The store button shows only with more than one choice. The town panel's Go looks at the town and stops changing what the top bar shows while `hasGlobalStock()`. Anything else that picked a store through `stores.selected =` already does nothing there (Task 2).

- [ ] **Step 4: Run it, then look at it**

Run: `npx vitest run src/ui/resourceBar.test.ts`
Expected: PASS. Then start a new game through the `preview_start` dev server and check that the top bar shows the stock and the starting goods.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Top bar: the global stock, with no store picker"
```

### Task 6: Retire rail pooling

No game reaches `joinByRails` any more: Normal and Easy have the stock, Hard runs store by store, and old Simple saves load as Normal.

**Files:**

- Modify: `src/sim/stores.ts`, `src/sim/supply.ts`, `src/sim/trade.ts`, `src/sim/fleet.ts`, `src/game.ts`, and the tests that name pools: `src/sim/narrowDepot.test.ts`, `notices.test.ts`, `stores.test.ts`, `trainStores.test.ts`, `undo.test.ts`, `src/ui/stationView.test.ts`, `src/world/pathfinding.test.ts`

**Interfaces:**

- Produces: `StorePool`, `poolOf`, `networkPool`, `nets` and `joinByRails` are gone; callers use the store. `follow()` stays only while something still needs it, else it goes too.

- [ ] **Step 1: Remove them and move the callers**

Delete the pooling tests whose subject is gone. Tests that only stood on a pool go to a plain store.

- [ ] **Step 2: Run the soak**

Run: `npx vitest run src/sim/trafficSoak.test.ts`
Expected: the Simple runs differ, as their depots no longer share goods.

- [ ] **Step 3: STOP and ask the author**

Show, run by run, the golden, the new summary and the trace of why it moved. Re-record only on the author's yes, entry by entry, with a comment naming #306.

- [ ] **Step 4: Run the gate and commit**

Run the Global Constraints gate. Expected: all pass.

```bash
git add -A src
git commit -m "Stores: rail pooling goes, no game reaches it"
```

**End of Stage 1.** Stop as the Global Constraints say.

---

## Stage 2: Hauling and showing it

### Task 7: Automatic freight from stores to depots

**Files:**

- Modify: `src/sim/stations.ts`, `src/sim/fleet.ts`, `src/sim/trains.ts`
- Test: `src/sim/freight.test.ts`

**Interfaces:**

- Consumes: `hasGlobalStock()`, `Station.dock`.
- Produces: `Station.uploadPile: boolean`, true while `hasGlobalStock()` and the station's dock is a town's or a warehouse's store, never `global`.

- [ ] **Step 1: Write the failing tests**

In `freight.test.ts`, in `simWorld({ mode: 'normal' })` with one freight train on rails joining a warehouse holding wood and a depot:

```ts
it('goes to a store holding goods, and takes them to a depot', () => {
  expect(fleet.chooseNext(empty)).toBe(warehouse.id);
  runUntilUnloaded(world, train);
  expect(world.stores.global.get('wood')).toBeGreaterThan(0);
});
it('never takes goods from a store to another store', () => {
  addWarehouseNearer(world);
  const loaded = trainLoadedAt(warehouse);
  expect(fleet.chooseNext(loaded)).toBe(depot.id);
});
it('leaves a store alone while no depot has room', () => {
  world.stores.global.amounts.set('wood', world.stores.global.cap('wood'));
  expect(fleet.chooseNext(empty)).toBeNull();
});
it("takes a producer's pile to the nearest store, as before", () => {
  const loaded = trainLoadedAt(producer);
  expect(fleet.chooseNext(loaded)).toBe(warehouse.id);
});
it('leaves stores alone on Hard', () => {
  setGameMode('hard');
  expect(fleet.chooseNext(empty)).not.toBe(warehouse.id);
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/freight.test.ts`
Expected: FAIL, the train never picks the warehouse.

- [ ] **Step 3: Implement**

- `chooseNext`, empty branch: take a station that is `pickupPile || uploadPile`. For `uploadPile` the dump is a depot only, and with no dump the station is skipped.
- `chooseNext`, loaded branch: when any wagon's origin is a store, `dumpFor` looks at depots only and the top-up is skipped. Give `dumpFor` a filter parameter.
- `tickLoad`: `roaming && !st.pickupPile` also lets `uploadPile` through.

A town's goods all count as surplus: what it then lacks it draws from the stock, so nothing is lost.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/freight.test.ts src/sim/trafficSoak.test.ts`
Expected: PASS. The soak runs on Hard, so its goldens stay.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Freight: automatic trains carry stored goods up to the depots"
```

### Task 8: What a warehouse holds, a town's balance

**Files:**

- Modify: `src/ui/townRates.ts`, `src/ui/townPanel.ts`, `src/ui/stationView.ts`, `src/ui/stationPanel.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/ui/townRates.test.ts`, `src/ui/stationView.test.ts`

**Interfaces:**

- Produces: `townBalance(made: Record<string, number>, used: Record<string, number>): { id: string; made: number; used: number; net: number }[]`, largest deficit first, leaving out ids `rateLabel` skips and goods under half a unit both ways.

- [ ] **Step 1: Write the failing tests**

```ts
it('nets what a town makes against what it uses, the worst deficit first', () => {
  expect(townBalance({ food: 10, wood: 40 }, { food: 25, wood: 5 })).toEqual([
    { id: 'food', made: 10, used: 25, net: -15 },
    { id: 'wood', made: 40, used: 5, net: 35 },
  ]);
});
it('leaves out what hardly moves', () => {
  expect(townBalance({ food: 0.2 }, {})).toEqual([]);
});
```

In `stationView.test.ts`: a warehouse outside towns lists what it holds; a depot on Normal lists no goods of its own.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/ui/townRates.test.ts src/ui/stationView.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

Keep `towns.production` and `towns.consumption` as the source. Replace the panel's makes and uses lines with one row per good from `townBalance`: the good's icon, made, used, net in red or green, in the panel's existing style. The Townhouse's station view shows the same rows. A warehouse's and a Townhouse's view list what the store holds.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/ui/townRates.test.ts src/ui/stationView.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Town balance per good, and what a warehouse holds"
```

### Task 9: The balance on the big map

The spec puts this look on a review page with in-game renders before it is locked.

**Files:**

- Modify: `src/render/overviewRenderer.ts`, `src/game.ts`
- Test: `src/render/overviewRenderer.test.ts`

**Interfaces:**

- Consumes: `townBalance`.
- Produces: `OverviewTown.balance: { id: string; net: number }[]`.

- [ ] **Step 1: Write the failing test**

A town's overview entry lists its `net` per good, worst first, at most 3.

- [ ] **Step 2: Run it**

Run: `npx vitest run src/render/overviewRenderer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the data and two looks under a dev flag**

Under each town label: A, the three worst nets as an icon and a signed number; B, only the deficits, as red icons. Both use the UI workshop's skin.

- [ ] **Step 4: Publish a review page and STOP**

Render both in the running game at the overview's zoom levels, publish the pictures as an artifact, and ask the author which stays. Lock that one, remove the flag and the other.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Big map: a town's balance under its name"
```

**End of Stage 2.** Stop as the Global Constraints say.

---

## Stage 3: Market purchase and bankruptcy

### Task 10: Buying what ran out

**Files:**

- Modify: `src/sim/rules.ts`, `src/data/names.hu.ts`, `src/sim/trade.ts`, `src/sim/stores.ts`, `src/sim/buildings.ts`, `src/sim/trains.ts`, `src/sim/economy.ts`, `src/game.ts`, `src/testing/simWorld.ts`, `src/ui/marketScreen.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/sim/trade.test.ts`, `src/sim/stores.test.ts`, `src/sim/trainStores.test.ts`

**Interfaces:**

- Consumes: `DrawingStore`.
- Produces:
  - `interface StoreMarket { buys(id: string): boolean; buy(id: string, units: number): number }`, `StoreRegistry.market: StoreMarket | null` (null unless set, so that tests without a market keep their meaning; `simWorld({ market: true })` sets it).
  - `ResourceStore.buys?(id: string): boolean`.
  - `TradeDesk.autoBuy: Set<string>` (saved, omitted while empty), `TradeDesk.buysShort(id: string): boolean`, true for food and for what is in `autoBuy`.
  - `TradeDesk.buyShort(id: string, units: number, economy: Economy): number`, `TradeDesk.shortMul(id: string): number`, `TradeDesk.spending(): Map<string, number>` (money a minute, per good).
  - `Economy.charge(v: number): void`, taking money with no check.
  - Rules: `shortPriceRise: 0.002` a unit, `shortPriceMax: 5`, `shortPriceSlide: 1` week.

- [ ] **Step 1: Write the failing tests**

```ts
it('buys what the stock lacks at the market price, and the price climbs', () => {
  const desk = new TradeDesk();
  const eco = new Economy();
  const before = desk.spotQuote('food').buy;
  expect(desk.buyShort('food', 100, eco)).toBe(100);
  expect(eco.money).toBeCloseTo(25000 - 100 * before, 1);
  expect(desk.spotQuote('food').buy).toBeGreaterThan(before);
});
it('stops climbing at the cap', () => {
  const desk = new TradeDesk();
  desk.buyShort('food', 1e6, new Economy());
  expect(desk.shortMul('food')).toBe(rules.shortPriceMax);
});
it('slides back once the good is no longer bought', () => {
  const desk = new TradeDesk();
  desk.buyShort('food', 100, new Economy());
  const high = desk.shortMul('food');
  desk.tick(weekSeconds(), storesStub, new Economy());
  desk.tick(2 * weekSeconds(), storesStub, new Economy());
  expect(desk.shortMul('food')).toBeLessThan(high);
});
it('saves the climb, and a fresh desk saves as it did', () => {
  expect(new TradeDesk().toJSON()).not.toHaveProperty('short');
});
it('draws own store, then stock, then market, on Normal', () => {
  const { stores, town, bought } = normalWorldWithMarket();
  const own = stores.byKey(`town:${town.id}`)!;
  own.amounts.set('food', 1);
  stores.global.amounts.set('food', 1);
  expect(stores.drawsFrom(own)!.take('food', 5)).toBe(5);
  expect(bought()).toEqual({ food: 3 });
});
it('draws own store, then market, on Hard', () => {
  setGameMode('hard');
  const { stores, depot, bought } = hardWorldWithMarket({ food: 1 });
  expect(stores.drawsFrom(depot)!.take('food', 5)).toBe(5);
  expect(bought()).toEqual({ food: 4 });
});
it('never buys for building', () => {
  const w = simWorld({ mode: 'normal', market: true });
  const before = w.economy.money;
  expect(w.builder.affordable({ wood: 10 }, 5, 5).ok).toBe(false);
  expect(w.economy.money).toBe(before);
});
it('stops a works at 0, whatever it could buy', () => {
  const w = normalWorldWithMarket();
  const b = sawmillIn(w, { wood: 0 });
  tickBuildings([b], (x) => w.stores.worksStore(x), weekSeconds());
  expect(b.reason).toBe('inputs');
  expect(w.economy.money).toBe(rules.startMoney);
});
it('runs a works on bought inputs once auto-buy is on for them', () => {
  const w = normalWorldWithMarket();
  w.trade.autoBuy.add('wood');
  const b = sawmillIn(w, { wood: 0 });
  tickBuildings([b], (x) => w.stores.worksStore(x), weekSeconds());
  expect(b.reason).toBe('');
  expect(b.made).toBeDefined();
});
it('takes no more than it holds of a good it does not buy', () => {
  const { stores, town } = normalWorldWithMarket();
  const own = stores.byKey(`town:${town.id}`)!;
  own.amounts.set('wood', 2);
  expect(stores.drawsFrom(own)!.take('wood', 5)).toBe(2);
  expect(own.get('wood')).toBe(0);
});
```

In `trainStores.test.ts`:

```ts
it('burns the wood in stock rather than buying coal', () => {
  w.trade.autoBuy.add('coal');
  w.stores.global.amounts.set('wood', 500);
  steam.fuelPreference = 'coal';
  steam.refuel(w.stores.drawsFrom(w.stores.global)!, { fuel: true, water: false });
  expect(bought().coal ?? 0).toBe(0);
});
it('goes to a fuel stop with nothing in stock only under auto-buy', () => {
  expect(steam.fuelDetourFor(ctxWithEmptyStock)).toBeNull();
  w.trade.autoBuy.add('coal');
  expect(steam.fuelDetourFor(ctxWithEmptyStock)).not.toBeNull();
});
it('runs out and stands when nothing fills it', () => {
  steam.coal = 0;
  tick(steam);
  expect(steam.state).not.toBe('moving');
});
```

Name the second one after the method that holds `hasFuel` today.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/trade.test.ts src/sim/stores.test.ts src/sim/trainStores.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `TradeDesk`: `priceMul` is the fuel walk times `shortMul`. `buyShort` charges `units * spotQuote(id).buy`, then multiplies the mul by `1 + rules.shortPriceRise * units`, capped. `tick` slides every good not bought since the last tick toward 1 by `exp(-dt / (rules.shortPriceSlide * weekSeconds()))`, dropping it at 1.001 or below. `toJSON` writes `short` only when not empty; `load` reads it. `spending()` adds a rolling minute of `buyShort` money.
- `DrawingStore` takes a `market`: `take` buys the rest of a good `market.buys(id)` says yes to, and of any other takes what is there, so nothing goes below zero. `buys(id)` asks the market. `spend` skips the `canAfford` gate only when every good short is one it buys. `drawsFrom` wraps `global` and Hard's stores too once a market is set.
- `tickBuildings.inputsAt`: stock first as today, then the set whose short goods are all ones `st.buys?.(id)` says yes to, else null: a works with nothing bought stops.
- `Train.refuel`: the kinds the store holds come first in `order`, so a market never buys over what is in stock. `hasFuel` is also true when `store.buys?.(kind)`.
- Market screen: an auto-buy switch per good, off by default, with the kit's switch and a tip saying it is costly and can end in bankruptcy (`STR.market.autoBuy`, `STR.market.autoBuyHint`). Food shows it on and locked. The switch goes through `src/sim/commands.ts` like the other market actions.
- `Game` sets the market in play mode: `{ buys: (id) => trade.buysShort(id), buy: (id, n) => trade.buyShort(id, n, economy) }`.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/trade.test.ts src/sim/stores.test.ts src/sim/trainStores.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Market: what runs out is bought, and the price climbs"
```

### Task 11: Bankruptcy

**Files:**

- Create: `src/ui/bankruptScreen.ts`
- Modify: `src/sim/economy.ts`, `src/sim/trade.ts`, `src/sim/commands.ts`, `src/game.ts`, `src/ui/panels.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/sim/economy.test.ts`, `src/sim/trade.test.ts`, `src/ui/screensDom.test.ts`

**Interfaces:**

- Consumes: `Economy.charge`.
- Produces: `Economy.onBankrupt: (() => void) | null`, `Economy.bankrupt: boolean` (not saved).

- [ ] **Step 1: Write the failing tests**

```ts
it('goes bankrupt once, when a charge reaches 0', () => {
  const e = new Economy();
  const hit = vi.fn();
  e.onBankrupt = hit;
  e.money = 10;
  e.charge(10);
  e.charge(5);
  expect(hit).toHaveBeenCalledTimes(1);
  expect(e.bankrupt).toBe(true);
});
it('does not end a game that loads at 0', () => {
  const e = new Economy();
  const hit = vi.fn();
  e.onBankrupt = hit;
  e.load({ money: 0 });
  e.earn(0);
  expect(hit).not.toHaveBeenCalled();
});
it('refuses a spend that would reach 0, so no click ends the game', () => {
  const e = new Economy();
  e.money = 100;
  expect(e.spend(100)).toBe(false);
  expect(e.money).toBe(100);
  expect(e.spend(99)).toBe(true);
});
it('gives no goods for a deal the money cannot pay', () => {
  const desk = dealBuying('wood', 1);
  const eco = new Economy();
  eco.money = desk.buyPrice('wood');
  settle(desk, eco);
  expect(stock.get('wood')).toBe(0);
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/economy.test.ts src/sim/trade.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `Economy.charge` fires `onBankrupt` the first time money stands at 0 or below after a charge. Nothing else fires it, so a load never does.
- `canAfford` is `money > v`. `trade.ts` and `commands.ts` add the goods only when `spend` said yes.
- `BankruptScreen` is a modal `Screen` with no ×: the title `Bankrupt` / `Csőd`, the day and the money earned, buttons Load game and Main menu.
- `Game`: on `onBankrupt` it pauses, shows the screen and refuses every save from then on, autosave included, with `economy.bankrupt` checked at the head of `writeGame`.

- [ ] **Step 4: Run them, then look at it**

Run: `npx vitest run src/sim/economy.test.ts src/sim/trade.test.ts src/ui/screensDom.test.ts`
Expected: PASS. Then in the dev server take the stock and the money down with the debug panel, and check that the screen comes and that Load game works.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Bankruptcy: money reaching 0 ends the game"
```

### Task 12: Warnings

**Files:**

- Modify: `src/sim/rules.ts`, `src/data/names.hu.ts`, `src/ui/resourceBar.ts`, `src/ui/tooltipContent.ts`, `src/sim/notices.ts`, `src/game.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/ui/resourceBar.test.ts`, `src/sim/notices.test.ts`

**Interfaces:**

- Consumes: `TradeDesk.spending()`.
- Produces: rule `lowMoneyWarn: 2500`; `ResourceBar.update` takes what is being bought as a last argument, `Map<string, number>` of money a minute per good.

- [ ] **Step 1: Write the failing tests**

```ts
it('marks in red what is being bought, with its cost a minute in the tip', () => {
  updateBar(bar, new Map([['food', 120]]));
  expect(cell('food').classList.contains('buying')).toBe(true);
  expect(tipOf('food')).toContain(fmtMoney(120));
});
it('raises one notice at low money, and clears it when the money is back', () => {
  tick({ money: rules.lowMoneyWarn - 1 });
  expect(notices.list.filter((n) => n.key === 'lowMoney')).toHaveLength(1);
  tick({ money: rules.lowMoneyWarn + 1 });
  expect(notices.list.filter((n) => n.key === 'lowMoney')).toHaveLength(0);
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/ui/resourceBar.test.ts src/sim/notices.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement in the existing notice and tooltip patterns**

- [ ] **Step 4: Run the gate**

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Warnings: what is being bought, and low money"
```

**End of Stage 3.** Stop as the Global Constraints say.

---

## Stage 4: The picker and Easy

### Task 13: The picker

The demo at `https://claude.ai/artifact/EmUomdNojiAGxXTYwmYTDa` is the approved look. Read it with the Artifact tool and move its cards over, not its page. The status line is demo only.

**Files:**

- Create: `src/ui/difficultyScreen.ts`
- Modify: `src/ui/newGameScreen.ts`, `src/ui/menu.ts`, `src/ui/style.css`, `src/game.ts`, `src/main.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/ui/screensDom.test.ts`

**Interfaces:**

- Consumes: `GameMode`, `supplyOfMode`, `Intent.new.mode`.
- Produces: `MainMenuActions.newGame(seed: string, mode: GameMode, tuning: string | null)`, `Game.newGame(seedText, mode)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('offers three cards, Normal framed as recommended', () => {
  const s = open(new DifficultyScreen(actions));
  expect(s.root.querySelectorAll('.card')).toHaveLength(3);
  expect(s.root.querySelector('.reco .reco-label')?.textContent).toBe(STR.difficulty.recommended);
  expect(s.root.querySelector('.reco .card')?.getAttribute('data-mode')).toBe('normal');
});
it('starts at once on a pick', () => {
  click('[data-mode=hard]');
  expect(actions.pick).toHaveBeenCalledWith('hard');
});
it('picks by keys 1 to 3', () => {
  press('1');
  expect(actions.pick).toHaveBeenCalledWith('easy');
});
it('leaves the chain out of New game', () => {
  expect(open(new NewGameScreen(ngActions)).root.textContent).not.toContain(
    STR.newGameScreen.chain,
  );
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/ui/screensDom.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `NewGameScreen` keeps the seed and the tuning and loses the chain. Its Start opens `DifficultyScreen`, and a pick calls `actions.newGame(seed, mode, tuning)`, where the title's questions are asked as today.
- Back and Escape go back one screen, under the one Back rule of the screens: that is New game, and from there the title.
- `Game.newGame` sends `{ action: 'new', seed, mode, supply: supplyOfMode(mode) }`.
- CSS: the demo's `.card`, `.plate`, `.reco`, `.reco-label` and the rest, renamed to `.diff-*` so they cannot meet other rules, on the tokens already in `style.css`.
- Copy from the demo, with the summary lines in Hungarian too.

- [ ] **Step 4: Run them, then compare with the demo**

Run: `npx vitest run src/ui/screensDom.test.ts`
Expected: PASS. Then screenshot the screen from the dev server, at desktop width and at 375 px, and put it next to the demo.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Difficulty picker: three cards before the world loads"
```

### Task 14: Easy

**Files:**

- Modify: `src/sim/rules.ts`, `src/data/names.hu.ts`, `src/sim/stores.ts`, `src/sim/towns.ts`, `src/ui/townPanel.ts`, `src/ui/buildBar.ts`, `src/sim/build.ts`
- Test: `src/sim/stores.test.ts`, `src/sim/towns.test.ts`, `src/sim/build.test.ts`

**Interfaces:**

- Consumes: `gameMode()`.
- Produces: rule `easyStockCap: 100000`, `offeredInMode(def): boolean` in `src/sim/gameMode.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('on Easy', () => {
  it('keeps no store but the stock and the grid', () => {
    const w = easyWorldWithTown();
    expect(
      w.stores
        .all()
        .map((s) => s.key)
        .sort(),
    ).toEqual(['global', 'grid']);
  });
  it("puts a harvester's goods straight into the stock, in a town or not", () => {
    tick(harvesterOutsideTowns);
    expect(w.stores.global.get('wood')).toBeGreaterThan(0);
    expect(harvesterOutsideTowns.totalStored()).toBe(0);
  });
  it('sends no freight train to a harvester', () => {
    expect(harvesterOutsideTowns.pickupPile).toBe(false);
  });
  it('offers no warehouse, and refuses to place one', () => {
    expect(offeredInMode(stationDef('warehouse'))).toBe(false);
    expect(w.builder.placeStation(5, 5, 'warehouse')).toBeNull();
  });
  it('founds a town with no warehouse', () => {
    expect(w.towns.founded(town)).toBe(true);
  });
  it('has one large limit', () => {
    expect(w.stores.global.cap('wood')).toBe(rules.easyStockCap);
  });
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/stores.test.ts src/sim/towns.test.ts src/sim/build.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `refresh` wants no town or warehouse store on Easy, and the cap of `global` is `rules.easyStockCap`.
- `townStore` answers `global` where a town covers the tile.
- `supplierFor` and `dockOf` of a Townhouse answer `global`.
- `bindStations` gives every producing station `outlet = global`.
- `offeredInMode` is false for a def with `stockpile` that is no Townhouse, while Easy. `buildBar.ts` filters on it where it filters on `inSupplyMode`, and `build.ts` refuses in the same two places.
- `founded` needs no warehouse on Easy, and the town panel calls `towns.founded` instead of working it out itself.

- [ ] **Step 4: Run the gate**

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Easy: everything goes straight into the stock, no warehouses"
```

**End of Stage 4.** Stop as the Global Constraints say.

---

## Stage 5: Hard, construction sites

### Task 15: A site is a work that waits for material

**Files:**

- Modify: `src/sim/rules.ts`, `src/data/names.hu.ts`, `src/sim/upgrade.ts`
- Test: `src/sim/upgrade.test.ts`

**Interfaces:**

- Produces:
  - `interface Site { need: Cost; got: Cost }`, `Work.site?: Site`.
  - `startSite(toLevel: number, need: Cost): Work`, `siteShort(w: Work): Cost`.
  - `deliverToSite(w: Work, from: readonly ResourceStore[], units: number): number`, which takes up to `units` in all from the stores in order and returns what it moved; the work is done when nothing is short.
  - Rule: `siteRate: 40` units a day.

- [ ] **Step 1: Write the failing tests**

```ts
it('advances with what arrives, not with time', () => {
  const w = startSite(1, { wood: 10 });
  expect(advanceWork(w, 1e6)).toBe(false);
  deliverToSite(w, [looseStore({ wood: 10 })], 10);
  expect(siteShort(w)).toEqual({});
  expect(advanceWork(w, 0)).toBe(true);
});
it('shows progress by material', () => {
  const w = startSite(1, { wood: 10, stone: 10 });
  deliverToSite(w, [looseStore({ wood: 5 })], 99);
  expect(workProgress(w)).toBeCloseTo(0.25);
});
it('takes from the nearest store first, and what is short stays short', () => {
  const near = looseStore({ wood: 3 });
  const far = looseStore({ wood: 3 });
  const w = startSite(1, { wood: 10 });
  expect(deliverToSite(w, [near, far], 4)).toBe(4);
  expect(near.get('wood')).toBe(0);
  expect(far.get('wood')).toBe(2);
  expect(siteShort(w)).toEqual({ wood: 6 });
});
it('keeps a site through a save', () => {
  const w = startSite(2, { wood: 10 });
  deliverToSite(w, [looseStore({ wood: 4 })], 4);
  expect(workFromJSON(workToJSON(w), 1, 6)?.site).toEqual({ need: { wood: 10 }, got: { wood: 4 } });
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/upgrade.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement in `upgrade.ts`**

`workFromJSON` accepts `to === level` for a site, as a new placement waits at the level it will open with. A work with no site behaves as it does today.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/upgrade.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Sites: a work that waits for its material"
```

### Task 16: Placing as a site

**Files:**

- Modify: `src/sim/build.ts`, `src/sim/houses.ts`, `src/game.ts`
- Test: `src/sim/build.test.ts`, `src/sim/undo.test.ts`, `src/sim/save.test.ts`

**Interfaces:**

- Consumes: `startSite`, `deliverToSite`, `siteShort`.
- Produces: `Builder.sitesOn: boolean` (false unless set; `Game` sets it on Hard, `simWorld({ sites: true })` for tests, so the tests of store rules keep paying at once), `PlacementCheck.site?: boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
it('places a station as a site, at no cost, even with nothing in reach', () => {
  const s = w.builder.placeStation(farX, farY, 'warehouse')!;
  expect(s.closed).toBe(true);
  expect(w.stores.totals().size).toBe(0);
});
it('finishes when the stores in reach have delivered it all', () => {
  const s = placeWithStoreInReach({ wood: 999, stone: 999 });
  tickDays(w, 10);
  expect(s.closed).toBe(false);
  expect(s.level).toBe(1);
});
it('carries on when a train fills a store in reach', () => {
  const s = placeWithStoreInReach({});
  tickDays(w, 2);
  expect(s.closed).toBe(true);
  storeInReach.add('wood', 999);
  storeInReach.add('stone', 999);
  tickDays(w, 10);
  expect(s.closed).toBe(false);
});
it('gives back all that was delivered when a site is removed', () => {
  const s = placeWithStoreInReach({ wood: 999, stone: 999 });
  tickDays(w, 1);
  w.builder.removeStation(s);
  expect(storeInReach.get('wood')).toBe(999);
});
it('gives back all that was delivered on an undo', () => {
  const s = placeWithStoreInReach({ wood: 999, stone: 999 });
  tickDays(w, 1);
  commands.undo();
  expect(storeInReach.get('wood')).toBe(999);
});
it('sites an upgrade, a works and a house the same way', () => {
  expect(upgradedStation.work?.site).toBeDefined();
  expect(placedWorks.work?.site).toBeDefined();
  expect(placedHouse.work?.site).toBeDefined();
});
it('pays for track at once from a store in reach', () => {
  expect(w.builder.placeTrackKind(x, y, 'straight', 0)).toBe(true);
  expect(storeInReach.get('wood')).toBeLessThan(999);
});
it('never sites the start depot', () => {
  expect(game.builder.depots()[0].closed).toBe(false);
});
it('keeps a half-built site through a save', () => {
  const s = roundTrip(w).builder.stationById(site.id)!;
  expect(s.work?.site?.got).toEqual(site.work!.site!.got);
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/build.test.ts src/sim/undo.test.ts src/sim/save.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `Builder.siteCheck(cost, x, y)`: with `sitesOn` and not `free`, `{ ok: true, cost, site: true }`, else `affordable`. Station, works, house and upgrade checks use it. Track, roads and other decor stay on `affordable`. `pay` answers true for a site and takes nothing.
- Placement sets `work = startSite(level, cost)` on the station, building or house. A depot's upgrade stays at once, as it takes no time today. `ensureDepot` places through the free path, so the start depot is never a site.
- `tickWorks` calls `deliverToSite(work, stores.nearest(x, y), rules.siteRate * gameDt / daySeconds())` for every work with a site, before `advanceWork`.
- Finishing a site with `to` at the current level opens it without raising the level.
- A new `Builder.dropSite(work, x, y)` gives back all of `got`, past the refund rate, and the three removal paths and the undo path call it. The cost of a site is not refunded: it was never paid.
- A house's own construction time starts when its site is done.

- [ ] **Step 4: Run them**

Run: `npx vitest run src/sim/build.test.ts src/sim/undo.test.ts src/sim/save.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Hard: stations, works, houses and upgrades go up as sites"
```

### Task 17: Showing a site

**Files:**

- Modify: `src/sim/people.ts`, `src/sim/build.ts`, `src/ui/stationView.ts`, `src/ui/buildingPanel.ts`, `src/ui/tooltipContent.ts`, `src/strings.ts`, `src/data/strings.hu.ts`
- Test: `src/sim/walkers.test.ts`, `src/ui/stationView.test.ts`

**Interfaces:**

- Consumes: `siteShort`.
- Produces: `People.courier(from: { x: number; y: number }, to: { x: number; y: number }): void`, a walker of the `railway_worker` profession who walks from the store to the site and is gone on arrival. Not saved, like every person. `STR.stores.siteWaits(what: string)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('walks a courier to the site and lets it go there', () => {
  people.courier(store, site);
  expect(people.list).toHaveLength(1);
  tickUntilArrived(people);
  expect(people.list).toHaveLength(0);
});
```

In `stationView.test.ts`: a site with a shortfall says what it is waiting for, with `STR.stores.siteWaits`.

- [ ] **Step 2: Run them**

Run: `npx vitest run src/sim/walkers.test.ts src/ui/stationView.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`Builder` sends one courier per site per `rules.siteRate` units moved, at most one a game hour. The panels and the tooltip of a closed place show `siteWaits` while it is short, and the bar over the world (`Work` bars) already follows `workProgress`.

- [ ] **Step 4: Run the gate, then publish a review page and STOP**

Expected: all pass. Render a site at its start, half delivered and waiting, with couriers on the way, publish the pictures as an artifact, and ask the author whether the carrying reads.

- [ ] **Step 5: Commit**

```bash
git add -A src
git commit -m "Sites: carriers on the way, and what a site waits for"
```

**End of Stage 5.** Stop as the Global Constraints say.

---

## Left out on purpose

- Spec section 13, work trains: deferred by the author.
- Spec section 14, balancing, the tempo model included. The numbers this plan sets (`shortPriceRise`, `shortPriceMax`, `shortPriceSlide`, `lowMoneyWarn`, `easyStockCap`, `siteRate`) are starting values for it.
- Famine stays in the code. With a market set nothing goes short, so it no longer happens in play. Removing it moves the soak's goldens, so it waits for the author.
