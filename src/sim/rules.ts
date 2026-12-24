/**
 * Tunable game rules. Multipliers and world parameters that the in-client tuning screen can
 * change; consumers read the live `rules` object at use time, so most changes apply instantly.
 * Map parameters only matter when a new map is generated.
 *
 * The live `rules` start every page load as the shipped rules (`DEFAULT_RULES`), overlaid with
 * the tuning staged for that load when there is one: `stageNewGameTuning` hands a saved preset
 * across the reload a new game costs, and the load takes it once. Nothing is kept as the tuning
 * new games start from, so a number once dragged never starts a later game. What the tuning
 * screen changes lives in `rules` for the session. Each save carries the rules its game was
 * played with, and loading one applies them to that session only (`applyGameRules`). Named
 * presets (`RULE_PRESETS_KEY`) are the saved tunings, kept apart in localStorage.
 */
export interface Rules {
  startMoney: number;
  buildCostMul: number;
  /** multiplies the game time an upgrade takes; 0 makes every upgrade instant */
  upgradeTimeMul: number;
  refundRate: number;
  runningCostMul: number;
  spotPriceMul: number;
  /** what one unit bought because it ran out adds to its price (`TradeDesk.buyShort`) */
  shortPriceRise: number;
  /** the most buying what ran out multiplies a price by */
  shortPriceMax: number;
  /** weeks for that climb to slide most of the way back once the good is no longer bought */
  shortPriceSlide: number;
  /** money below this raises the low-money warning (`Notices`): bankruptcy is near */
  lowMoneyWarn: number;
  trainSpeedMul: number;
  /** top speed on Branch Line, locomotive speed units (Main and Trunk Line have no cap) */
  lineSpeedBranch: number;
  /** top speed on Narrow Gauge, locomotive speed units */
  lineSpeedNarrow: number;
  /** extra route cost per line size a train runs above its own class's line (0.25 = +25 %) */
  smallOnBigLine: number;
  /** 1: narrow track and the narrow depot can be built; the hook for a later unlock rule */
  narrowUnlocked: number;
  /** 1: each line is built only from its age on (Main Diesel, Trunk Electric, ...); 0: every line at once */
  lineAgeLocks: number;
  loadRateMul: number;
  /**
   * Game seconds the first train of a new game waits for full wagons at each stop before it leaves
   * on what it has (the Depot sets it on that train's stops; later trains keep a day's wait)
   */
  firstTrainWaitSeconds: number;
  productionMul: number;
  capacityMul: number;
  /** open offers, and active contracts the player may hold, on the start chunk alone */
  contractOfferCount: number;
  /** offers (and active contracts) added per chunk owned beyond the first, rounded down */
  contractOffersPerChunk: number;
  /** most open offers, and most active contracts, however much land is owned */
  contractOfferMax: number;
  contractRefreshDays: number;
  deadlineMul: number;
  payoutMul: number;
  failPenaltyMul: number;
  /** share of a payout added when a contract is finished within `contractSpeedWithin` of its deadline */
  contractSpeedBonus: number;
  /** the part of the deadline (from accepting) a contract must be finished in for the speed bonus */
  contractSpeedWithin: number;
  /** share of the payout each contract completed in a row before it adds (a failure ends the run) */
  contractStreakStep: number;
  /** the most the run of on-time contracts adds, as a share of the payout */
  contractStreakMax: number;
  daySeconds: number;
  seasonDays: number;
  rainChanceMul: number;
  fogChanceMul: number;
  /** 1: small events with choices may fire (`src/sim/events.ts`); 0 turns them off */
  eventsOn: number;
  /** 1: no event or situation starts before the first contract is done (or day `eventsHoldMaxDays`) */
  eventsAfterFirstContract: number;
  /** the day the hold above ends if no contract was done by then */
  eventsHoldMaxDays: number;
  /** multiplies how often an event fires; 0 also stops them */
  eventRateMul: number;
  /**
   * multiplies the harm a situation does that was not the player's choice (the slowing of the line,
   * the trains and the town while it runs, and what its failure leaves behind); 0 = none
   */
  eventLossMul: number;
  /** money a situation takes when it fails (in the money of the age; never below the reserve) */
  eventFailFine: number;
  mapSize: number;
  waterLevel: number;
  hillLevel: number;
  rockLevel: number;
  forestDensity: number;
  /** multiplies every landmark's roll band and the site-led chance; 0 places none */
  landmarkChance: number;
  wheatPerCrew: number;
  /** multiplies every need of the houses but food (`src/sim/needs.ts`); 0 turns the needs off */
  needsMul: number;
  /** units of each good a town's store holds before any warehouse */
  townStoreCap: number;
  /** tiles round a store within which building draws on it (Chebyshev) */
  buildReach: number;
  /**
   * Normal: a works with no town in reach that stands within this many tiles of a depot, nearer it
   * than any warehouse, runs from the global stock and puts its output there
   * (`StoreRegistry.worksSupplier`); 0 is off
   */
  depotWorksReach: number;
  /** units of material a construction site takes in a day (Hard; `deliverToSite`) */
  siteRate: number;
  /**
   * tiles round a store within which a coaling stage, a water tower or a supplied station outside
   * every town fills trains from it (Chebyshev; `StoreRegistry.fuelSupplierFor`)
   */
  fuelReach: number;
  /** units a warehouse holds per level (any goods, in total) */
  warehouseCap: number;
  /** units of each good a depot holds */
  depotCap: number;
  /** units of each good the one stock holds on Easy, whatever depots stand */
  easyStockCap: number;
  /** each further station / service / works of the same kind costs this much more (fraction of base) */
  repeatCostStep: number;
  /** multiplies the whole track cost matrix */
  trackCostScale: number;
  /** multiplies all track wear; 0 turns wear off */
  trackWearMul: number;
  /** HP of a piece of each line (`maxHp`) */
  trackHpNarrow: number;
  trackHpBranch: number;
  trackHpMain: number;
  trackHpTrunk: number;
  /** wear multiplier of each line (`lineWearMul`) */
  trackWearNarrow: number;
  trackWearBranch: number;
  trackWearMain: number;
  trackWearTrunk: number;
  /** HP a train takes per tonne of its mass, before the line multiplier */
  trackWearPerTonne: number;
  /** share of its maximum HP a piece loses each game day, standing or not */
  trackTimeWear: number;
  /** health share below which a piece is degraded: trains slow down on it and it wears faster */
  trackDegradedAt: number;
  /** health share below which a healthy piece counts as close to degraded (maintenance trains) */
  trackCloseAt: number;
  /** share of its top speed a train keeps on a degraded piece */
  trackDegradedSpeed: number;
  /** wear multiplier of a degraded piece, on train and time wear alike */
  trackDegradedWear: number;
  /** tiles a second a train crawls on an unusable piece */
  trackCrawlSpeed: number;
  /** share of a piece's build cost a maintenance train charges for 100 % of its HP */
  trackRepairPrice: number;
  /** game seconds a maintenance train needs for 100 % of a piece's HP */
  trackRepairSeconds: number;
  /** game seconds between two looks for work of a maintenance train with none */
  trackLookSeconds: number;
  /** game seconds a maintenance train at work on a piece may hold another train up */
  trackYieldSeconds: number;
  /** what a hand repair costs, as a multiple of the train price */
  trackHandRepairMul: number;
  /** price of fitting in-cab signalling equipment to one locomotive */
  inCabCost: number;
  /** multiplies the starting wood, stone and iron */
  startingResourceScale: number;
  /** multiplies the starting coal and water */
  startSuppliesMul: number;
  /** multiplies what every age asks of the player to be ready (residents, chunks, money earned ...) */
  ageGoalMul: number;
  /** multiplies the goods every research card asks for */
  researchCostMul: number;
  powerCap: number;
  /** price of the first ring of chunks around the start; each ring further multiplies it */
  chunkCost: number;
  chunkCostMul: number;
  /** share by which each chunk bought makes the next dearer */
  chunkCostStep: number;
  /** price of moving one level of ground with Raise or Lower, per tile per level */
  groundCost: number;
  /** price of digging one tile with the Drill */
  drillCost: number;
  /** price of a portal, which makes itself where a dug line breaks out onto a slope */
  portalCost: number;
  /** stone added to the stock by each tile dug */
  drillStone: number;
  startStock: number;
}

export interface RuleMeta {
  key: keyof Rules;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  hint?: string;
  /** takes effect only for a newly generated map */
  newGame?: boolean;
}

export const DEFAULT_RULES: Rules = {
  startMoney: 15000,
  buildCostMul: 1,
  upgradeTimeMul: 1,
  refundRate: 0.5,
  runningCostMul: 0.25,
  spotPriceMul: 1,
  shortPriceRise: 0.002,
  shortPriceMax: 5,
  shortPriceSlide: 1,
  lowMoneyWarn: 2500,
  trainSpeedMul: 1,
  lineSpeedBranch: 2,
  lineSpeedNarrow: 1.2,
  smallOnBigLine: 0.25,
  narrowUnlocked: 1,
  lineAgeLocks: 1,
  loadRateMul: 1,
  firstTrainWaitSeconds: 120,
  productionMul: 1,
  capacityMul: 1,
  contractOfferCount: 1,
  contractOffersPerChunk: 0.5,
  contractOfferMax: 6,
  contractRefreshDays: 21,
  deadlineMul: 1,
  payoutMul: 1,
  failPenaltyMul: 1,
  contractSpeedBonus: 0.2,
  contractSpeedWithin: 0.5,
  contractStreakStep: 0.05,
  contractStreakMax: 0.25,
  daySeconds: 240,
  seasonDays: 6,
  rainChanceMul: 1,
  fogChanceMul: 1,
  eventsOn: 1,
  eventsAfterFirstContract: 1,
  eventsHoldMaxDays: 20,
  eventRateMul: 1,
  eventLossMul: 1,
  eventFailFine: 0,
  mapSize: 160,
  waterLevel: 0.36,
  hillLevel: 0.64,
  rockLevel: 0.76,
  forestDensity: 0.56,
  landmarkChance: 1,
  wheatPerCrew: 1,
  needsMul: 1,
  townStoreCap: 300,
  buildReach: 24,
  depotWorksReach: 8,
  siteRate: 40,
  fuelReach: 8,
  warehouseCap: 1000,
  depotCap: 3000,
  easyStockCap: 100000,
  repeatCostStep: 0.1,
  trackCostScale: 1,
  trackWearMul: 1,
  trackHpNarrow: 600,
  trackHpBranch: 1000,
  trackHpMain: 2000,
  trackHpTrunk: 3500,
  trackWearNarrow: 1,
  trackWearBranch: 1,
  trackWearMain: 1.3,
  trackWearTrunk: 1.6,
  trackWearPerTonne: 0.015,
  trackTimeWear: 0.004,
  trackDegradedAt: 0.3,
  trackCloseAt: 0.45,
  trackDegradedSpeed: 0.6,
  trackDegradedWear: 2,
  trackCrawlSpeed: 0.25,
  trackRepairPrice: 0.4,
  trackRepairSeconds: 25,
  trackLookSeconds: 30,
  trackYieldSeconds: 5,
  trackHandRepairMul: 2,
  inCabCost: 6000,
  startingResourceScale: 2.5,
  startSuppliesMul: 1,
  ageGoalMul: 1,
  researchCostMul: 1,
  powerCap: 100,
  chunkCost: 5000,
  chunkCostMul: 1,
  chunkCostStep: 0.12,
  groundCost: 100,
  drillCost: 500,
  portalCost: 2000,
  drillStone: 2,
  startStock: 1,
};

/**
 * What each difficulty changes of the rules, on top of the shipped ones (`DEFAULT_RULES`, which
 * are Normal's): a new game takes them at the start (`applyModeRules`), the Game tuning screen
 * can change any of them for that game, and the save carries them like every other rule, so a
 * game that was started keeps the numbers it began with. Normal changes nothing. The goods
 * logistics each mode runs on are `src/sim/gameMode.ts`'s, not rules.
 *
 * | | Easy | Normal | Hard |
 * | start money | x1.5 | | x0.625 (9,500: the nearest round number) |
 * | contract payout, fine | x1.5, none | | x0.75, x2 |
 * | contract deadlines | x1.5 | | x0.8 |
 * | events: rate, harm, fine | x0.5, none, none | x1, x1, none | x1.5, x1.5, a fine |
 * | track wear, repair price | x0.5, 0.2 | x1, 0.4 | x1.5, 0.6 |
 * | fuel use | x0.7 | | x1.2 |
 * | start coal and water | x2 | | |
 * | age goals | x0.7 | | x1.3 |
 * | first-ring chunk price | 9,000 | 12,000 | 16,000 |
 * | house needs beyond food | x0.75 | x1 | x1.25 |
 */
export const MODE_RULES: Record<GameMode, Partial<Rules>> = {
  easy: {
    startMoney: 22500,
    payoutMul: 1.5,
    failPenaltyMul: 0,
    deadlineMul: 1.5,
    eventRateMul: 0.5,
    eventLossMul: 0,
    trackWearMul: 0.5,
    trackRepairPrice: 0.2,
    runningCostMul: 0.175,
    startSuppliesMul: 2,
    ageGoalMul: 0.7,
    chunkCost: 3500,
    needsMul: 0.75,
  },
  normal: {},
  hard: {
    startMoney: 9500,
    startSuppliesMul: 1.5,
    payoutMul: 0.75,
    failPenaltyMul: 2,
    deadlineMul: 0.8,
    eventRateMul: 1.5,
    eventLossMul: 1.5,
    eventFailFine: 600,
    trackWearMul: 1.5,
    trackRepairPrice: 0.6,
    runningCostMul: 0.3,
    ageGoalMul: 1.3,
    chunkCost: 6000,
    needsMul: 1.25,
  },
};

/** The rules a new game of `mode` starts with: the shipped ones and the mode's changes. Pure. */
export function modeRules(mode: GameMode): Rules {
  return rulesFrom({ ...DEFAULT_RULES, ...MODE_RULES[mode] });
}

export const RULE_META: RuleMeta[] = [
  {
    key: 'startMoney',
    label: 'Starting funds',
    group: 'Start',
    min: 0,
    max: 500000,
    step: 1000,
    newGame: true,
  },
  {
    key: 'buildCostMul',
    label: 'Build cost x',
    group: 'Economy',
    min: 0,
    max: 5,
    step: 0.05,
    hint: '0 = free building',
  },
  {
    key: 'upgradeTimeMul',
    label: 'Upgrade time x',
    group: 'Economy',
    min: 0,
    max: 4,
    step: 0.1,
    hint: 'game time an upgrade keeps a building closed; 0 = every upgrade is instant',
  },
  { key: 'refundRate', label: 'Refund rate', group: 'Economy', min: 0, max: 1, step: 0.05 },
  { key: 'runningCostMul', label: 'Fuel use x', group: 'Economy', min: 0, max: 5, step: 0.005 },
  {
    key: 'wheatPerCrew',
    label: 'Food per person per week',
    group: 'Economy',
    min: 0,
    max: 5,
    step: 0.1,
  },
  {
    key: 'needsMul',
    label: 'Needs of the houses x',
    group: 'Economy',
    min: 0,
    max: 3,
    step: 0.05,
    hint: 'what residents use beyond food; 0 turns it off',
  },
  {
    key: 'townStoreCap',
    label: 'Town store (Townhouse)',
    group: 'Economy',
    min: 0,
    max: 5000,
    step: 50,
  },
  {
    key: 'buildReach',
    label: 'Building draws from stores within',
    group: 'Economy',
    min: 0,
    max: 100,
    step: 1,
    hint: 'tiles from a store',
  },
  {
    key: 'siteRate',
    label: 'Construction site takes in a day',
    group: 'Economy',
    min: 1,
    max: 400,
    step: 1,
    hint: 'units of material, on Hard',
  },
  {
    key: 'depotWorksReach',
    label: 'Works beside a depot use the stock within',
    group: 'Economy',
    min: 0,
    max: 50,
    step: 1,
    hint: 'Normal mode, tiles from a depot; 0 = off',
  },
  {
    key: 'fuelReach',
    label: 'Trackside fuel draws from stores within',
    group: 'Economy',
    min: 0,
    max: 50,
    step: 1,
    hint: 'tiles from a store, outside towns',
  },
  {
    key: 'warehouseCap',
    label: 'Warehouse store per level',
    group: 'Economy',
    min: 0,
    max: 5000,
    step: 100,
  },
  {
    key: 'depotCap',
    label: 'Depot store cap',
    group: 'Economy',
    min: 0,
    max: 20000,
    step: 250,
  },
  {
    key: 'easyStockCap',
    label: 'Easy stock cap',
    group: 'Economy',
    min: 0,
    max: 1000000,
    step: 10000,
  },
  {
    key: 'repeatCostStep',
    label: 'Extra cost per repeat build',
    group: 'Economy',
    min: 0,
    max: 2,
    step: 0.05,
  },
  {
    key: 'inCabCost',
    label: 'In-cab signalling fit-out',
    group: 'Economy',
    min: 0,
    max: 50000,
    step: 500,
  },
  {
    key: 'trackCostScale',
    label: 'Track cost scale',
    group: 'Economy',
    min: 0.25,
    max: 4,
    step: 0.25,
  },
  {
    key: 'startingResourceScale',
    label: 'Starting resource scale',
    group: 'Economy',
    min: 0.25,
    max: 4,
    step: 0.25,
  },
  {
    key: 'startSuppliesMul',
    label: 'Starting coal and water x',
    group: 'Start',
    min: 0,
    max: 5,
    step: 0.25,
    newGame: true,
  },
  {
    key: 'ageGoalMul',
    label: 'Age goals x',
    group: 'Economy',
    min: 0.25,
    max: 3,
    step: 0.05,
    hint: 'what each age asks to be ready, times this; 1 = the goals as listed',
  },
  {
    key: 'researchCostMul',
    label: 'Research goods x',
    group: 'Economy',
    min: 0.25,
    max: 4,
    step: 0.05,
    hint: 'the goods a research card asks for, times this; a card already at work keeps its amount',
  },
  {
    key: 'chunkCost',
    label: 'Chunk price (first ring)',
    group: 'Economy',
    min: 0,
    max: 200000,
    step: 1000,
  },
  {
    key: 'chunkCostMul',
    label: 'Chunk price added per ring (×first)',
    group: 'Economy',
    min: 1,
    max: 4,
    step: 0.1,
  },
  {
    key: 'chunkCostStep',
    label: 'Chunk price added per chunk bought',
    group: 'Economy',
    min: 0,
    max: 1,
    step: 0.01,
  },
  { key: 'powerCap', label: 'Power battery', group: 'Economy', min: 0, max: 2000, step: 50 },
  {
    key: 'groundCost',
    label: 'Raise or lower ground, per tile per level',
    group: 'Economy',
    min: 0,
    max: 2000,
    step: 10,
  },
  {
    key: 'drillCost',
    label: 'Drill, per tile dug',
    group: 'Economy',
    min: 0,
    max: 5000,
    step: 50,
  },
  {
    key: 'portalCost',
    label: 'Tunnel portal',
    group: 'Economy',
    min: 0,
    max: 20000,
    step: 100,
  },
  {
    key: 'drillStone',
    label: 'Stone from each tile dug',
    group: 'Economy',
    min: 0,
    max: 20,
    step: 1,
  },
  {
    key: 'startStock',
    label: 'Starting goods x',
    group: 'Start',
    min: 0,
    max: 10,
    step: 0.5,
    newGame: true,
  },
  { key: 'spotPriceMul', label: 'Spot price x', group: 'Economy', min: 0, max: 5, step: 0.1 },
  {
    key: 'shortPriceRise',
    label: 'Price rise per unit bought short',
    group: 'Economy',
    min: 0,
    max: 0.02,
    step: 0.001,
  },
  {
    key: 'shortPriceMax',
    label: 'Highest price bought short x',
    group: 'Economy',
    min: 1,
    max: 20,
    step: 0.5,
  },
  {
    key: 'shortPriceSlide',
    label: 'Price slides back over (weeks)',
    group: 'Economy',
    min: 0.25,
    max: 8,
    step: 0.25,
  },
  {
    key: 'lowMoneyWarn',
    label: 'Low-money warning below',
    group: 'Economy',
    min: 0,
    max: 20000,
    step: 100,
  },
  { key: 'payoutMul', label: 'Contract payout x', group: 'Contracts', min: 0, max: 5, step: 0.1 },
  {
    key: 'failPenaltyMul',
    label: 'Miss penalty x',
    group: 'Contracts',
    min: 0,
    max: 5,
    step: 0.1,
    hint: 'multiplies the fine for a missed deadline, a share of the payout; cancelling costs half the fine; 0 = no fine, no cancel fee',
  },
  {
    key: 'contractSpeedBonus',
    label: 'Quick-delivery bonus',
    group: 'Contracts',
    min: 0,
    max: 1,
    step: 0.05,
    hint: 'share of the payout added when a contract is finished within the part of its deadline below; 0 = none',
  },
  {
    key: 'contractSpeedWithin',
    label: 'Quick delivery within (share of deadline)',
    group: 'Contracts',
    min: 0,
    max: 1,
    step: 0.05,
    hint: 'counted from accepting; 0.5 = the first half of the deadline',
  },
  {
    key: 'contractStreakStep',
    label: 'Streak bonus per contract in a row',
    group: 'Contracts',
    min: 0,
    max: 0.5,
    step: 0.01,
    hint: 'share of the payout each contract completed in a row adds to the next ones; a missed or cancelled contract ends the run',
  },
  {
    key: 'contractStreakMax',
    label: 'Streak bonus, most',
    group: 'Contracts',
    min: 0,
    max: 2,
    step: 0.05,
    hint: 'the most the run of contracts in a row adds, as a share of the payout',
  },
  {
    key: 'deadlineMul',
    label: 'Deadline length x',
    group: 'Contracts',
    min: 0.2,
    max: 5,
    step: 0.1,
  },
  {
    key: 'contractOfferCount',
    label: 'Open offers on the start chunk',
    group: 'Contracts',
    min: 1,
    max: 12,
    step: 1,
    hint: 'also the active contracts you may hold there; land bought adds more; never above "Most open offers", this start value included',
  },
  {
    key: 'contractOffersPerChunk',
    label: 'Open offers per chunk bought',
    group: 'Contracts',
    min: 0,
    max: 2,
    step: 0.05,
    hint: 'adds to offers and active contracts, rounded down; 0 = land adds none',
  },
  {
    key: 'contractOfferMax',
    label: 'Most open offers',
    group: 'Contracts',
    min: 1,
    max: 24,
    step: 1,
    hint: 'the cap on offers and on active contracts, however much land you own',
  },
  {
    key: 'contractRefreshDays',
    label: 'Offer refresh (days)',
    group: 'Contracts',
    min: 1,
    max: 90,
    step: 1,
  },
  {
    key: 'trainSpeedMul',
    label: 'Train speed x',
    group: 'Trains & stations',
    min: 0.2,
    max: 4,
    step: 0.1,
  },
  {
    key: 'lineSpeedBranch',
    label: 'Branch Line speed',
    group: 'Trains & stations',
    min: 0.5,
    max: 5,
    step: 0.1,
  },
  {
    key: 'lineSpeedNarrow',
    label: 'Narrow line speed',
    group: 'Trains & stations',
    min: 0.3,
    max: 5,
    step: 0.1,
  },
  {
    key: 'smallOnBigLine',
    label: 'Small train on big line',
    group: 'Trains & stations',
    min: 0,
    max: 2,
    step: 0.05,
    hint: "extra route cost per line size above the train class's own; 0.25 = +25 %",
  },
  {
    key: 'narrowUnlocked',
    label: 'Narrow gauge available (0 or 1)',
    group: 'Trains & stations',
    min: 0,
    max: 1,
    step: 1,
  },
  {
    key: 'lineAgeLocks',
    label: 'Lines open by age (0 or 1)',
    group: 'Trains & stations',
    min: 0,
    max: 1,
    step: 1,
    hint: 'Main Line from the Diesel Age, Trunk Line from the Electric Age; 0 opens every line at once',
  },
  {
    key: 'firstTrainWaitSeconds',
    label: 'New train waits (game s)',
    group: 'Trains & stations',
    min: 10,
    max: 240,
    step: 10,
    hint: 'how long a train sent out on an automatic route waits for full wagons at a stop before it leaves on what it has (its first round: 45 at most); 240 is a whole day',
  },
  {
    key: 'loadRateMul',
    label: 'Loading speed x',
    group: 'Trains & stations',
    min: 0.2,
    max: 5,
    step: 0.1,
  },
  {
    key: 'productionMul',
    label: 'Production x',
    group: 'Trains & stations',
    min: 0,
    max: 5,
    step: 0.1,
  },
  {
    key: 'capacityMul',
    label: 'Storage capacity x',
    group: 'Trains & stations',
    min: 0.2,
    max: 5,
    step: 0.1,
  },
  {
    key: 'daySeconds',
    label: 'Day length (real seconds at 1x)',
    group: 'Time & weather',
    min: 30,
    max: 1200,
    step: 10,
  },
  {
    key: 'seasonDays',
    label: 'Season length (days)',
    group: 'Time & weather',
    min: 1,
    max: 30,
    step: 1,
  },
  {
    key: 'rainChanceMul',
    label: 'Rain chance x',
    group: 'Time & weather',
    min: 0,
    max: 3,
    step: 0.1,
  },
  {
    key: 'fogChanceMul',
    label: 'Fog chance x',
    group: 'Time & weather',
    min: 0,
    max: 3,
    step: 0.1,
  },
  {
    key: 'eventsAfterFirstContract',
    label: 'No events before the first contract (0 or 1)',
    group: 'Time & weather',
    min: 0,
    max: 1,
    step: 1,
    hint: 'events and situations wait until the first contract is done, so the first days are not interrupted',
  },
  {
    key: 'eventsHoldMaxDays',
    label: 'Longest event hold (days)',
    group: 'Time & weather',
    min: 1,
    max: 60,
    step: 1,
    hint: 'the hold above ends on this day even if no contract was done',
  },
  {
    key: 'eventsOn',
    label: 'Events (0 or 1)',
    group: 'Time & weather',
    min: 0,
    max: 1,
    step: 1,
    hint: 'small events with a choice; 0 turns them off',
  },
  {
    key: 'eventRateMul',
    label: 'Event rate x',
    group: 'Time & weather',
    min: 0,
    max: 3,
    step: 0.1,
    hint: 'about one event every 2.5 days at 1; 0 stops them',
  },
  {
    key: 'eventLossMul',
    label: 'Event losses x',
    group: 'Time & weather',
    min: 0,
    max: 3,
    step: 0.1,
    hint: 'how hard a snowdrift, flood or strike slows the line and the town; 0 = it only costs time',
  },
  {
    key: 'eventFailFine',
    label: 'Fine for a failed situation',
    group: 'Time & weather',
    min: 0,
    max: 5000,
    step: 50,
    hint: 'money it takes when it is left to run out; 0 = none',
  },

  {
    key: 'mapSize',
    label: 'Map size (tiles)',
    group: 'Map',
    min: 32,
    max: 480,
    step: 32,
    newGame: true,
  },
  {
    key: 'waterLevel',
    label: 'Water level',
    group: 'Map',
    min: 0.1,
    max: 0.6,
    step: 0.01,
    newGame: true,
  },
  {
    key: 'hillLevel',
    label: 'Hill level',
    group: 'Map',
    min: 0.45,
    max: 0.9,
    step: 0.01,
    newGame: true,
  },
  {
    key: 'rockLevel',
    label: 'Rock level',
    group: 'Map',
    min: 0.5,
    max: 1,
    step: 0.01,
    newGame: true,
  },
  {
    key: 'forestDensity',
    label: 'Forest threshold',
    group: 'Map',
    min: 0.3,
    max: 0.9,
    step: 0.01,
    newGame: true,
    hint: 'lower = more forest',
  },
  {
    key: 'trackWearMul',
    label: 'Track wear x',
    group: 'Track wear',
    min: 0,
    max: 5,
    step: 0.1,
    hint: 'multiplies all wear, from trains and from time; 0 turns wear off',
  },
  {
    key: 'trackHpNarrow',
    label: 'Narrow Gauge piece HP',
    group: 'Track wear',
    min: 100,
    max: 20000,
    step: 100,
  },
  {
    key: 'trackHpBranch',
    label: 'Branch Line piece HP',
    group: 'Track wear',
    min: 100,
    max: 20000,
    step: 100,
  },
  {
    key: 'trackHpMain',
    label: 'Main Line piece HP',
    group: 'Track wear',
    min: 100,
    max: 20000,
    step: 100,
  },
  {
    key: 'trackHpTrunk',
    label: 'Trunk Line piece HP',
    group: 'Track wear',
    min: 100,
    max: 20000,
    step: 100,
  },
  {
    key: 'trackWearNarrow',
    label: 'Narrow Gauge wear x',
    group: 'Track wear',
    min: 0.1,
    max: 5,
    step: 0.1,
  },
  {
    key: 'trackWearBranch',
    label: 'Branch Line wear x',
    group: 'Track wear',
    min: 0.1,
    max: 5,
    step: 0.1,
  },
  {
    key: 'trackWearMain',
    label: 'Main Line wear x',
    group: 'Track wear',
    min: 0.1,
    max: 5,
    step: 0.1,
  },
  {
    key: 'trackWearTrunk',
    label: 'Trunk Line wear x',
    group: 'Track wear',
    min: 0.1,
    max: 5,
    step: 0.1,
  },
  {
    key: 'trackWearPerTonne',
    label: 'Wear per tonne of train',
    group: 'Track wear',
    min: 0,
    max: 0.2,
    step: 0.005,
    hint: 'HP a train takes per tonne of its mass, before the line multiplier',
  },
  {
    key: 'trackTimeWear',
    label: 'Wear per day (share of max HP)',
    group: 'Track wear',
    min: 0,
    max: 0.05,
    step: 0.001,
    hint: 'every piece loses this share each game day, trains or none',
  },
  {
    key: 'trackDegradedAt',
    label: 'Degraded below (share of HP)',
    group: 'Track wear',
    min: 0.05,
    max: 0.6,
    step: 0.05,
  },
  {
    key: 'trackCloseAt',
    label: 'Close to degraded below (share of HP)',
    group: 'Track wear',
    min: 0.1,
    max: 0.9,
    step: 0.05,
    hint: 'maintenance trains look after a piece from here on',
  },
  {
    key: 'trackDegradedSpeed',
    label: 'Degraded track speed x',
    group: 'Track wear',
    min: 0.1,
    max: 1,
    step: 0.05,
  },
  {
    key: 'trackDegradedWear',
    label: 'Degraded track wear x',
    group: 'Track wear',
    min: 1,
    max: 5,
    step: 0.25,
  },
  {
    key: 'trackCrawlSpeed',
    label: 'Crawl speed on unusable track',
    group: 'Track wear',
    min: 0.05,
    max: 1,
    step: 0.05,
    hint: 'tiles a second',
  },
  {
    key: 'trackRepairPrice',
    label: 'Train repair price (share of build cost)',
    group: 'Track wear',
    min: 0,
    max: 2,
    step: 0.05,
    hint: 'for 100 % of the piece HP',
  },
  {
    key: 'trackRepairSeconds',
    label: 'Train repair time (game seconds)',
    group: 'Track wear',
    min: 1,
    max: 300,
    step: 1,
    hint: 'for 100 % of the piece HP',
  },
  {
    key: 'trackLookSeconds',
    label: 'Maintenance train looks for work (game seconds)',
    group: 'Track wear',
    min: 5,
    max: 300,
    step: 5,
    hint: 'how often a train with no work looks again',
  },
  {
    key: 'trackYieldSeconds',
    label: 'Maintenance train gives way after (game seconds)',
    group: 'Track wear',
    min: 1,
    max: 20,
    step: 1,
    hint: 'how long it may hold a train up, on any piece but an unusable one',
  },
  {
    key: 'trackHandRepairMul',
    label: 'Hand repair price x',
    group: 'Track wear',
    min: 1,
    max: 10,
    step: 0.5,
    hint: 'a multiple of the train repair price',
  },
  {
    key: 'landmarkChance',
    label: 'Landmark chance x',
    group: 'Map',
    min: 0,
    max: 3,
    step: 0.1,
    newGame: true,
    hint: '0 = no rare landmarks in newly generated land',
  },
];
/** The labels as the code has them, in English: what the language is put over, again and again. */
const RULE_META_ENGLISH = RULE_META.map((m) => ({ ...m }));
/** Put the language on screen on the tuning's labels, groups and hints. */
function localizeRules() {
  RULE_META.forEach((m, i) => {
    Object.assign(m, RULE_META_ENGLISH[i]);
    if (language() !== 'hu') return;
    m.group = HU_RULE_GROUPS[m.group] ?? m.group;
    Object.assign(m, HU_RULES[m.key]);
  });
}
localizeRules();
onLanguage(localizeRules);

/**
 * The key the stored tuning used to live under. Nothing reads or writes it any more; a page load
 * deletes it, so numbers dragged under an older build do not start any game.
 */
export const RULES_KEY = 'terepasztal.rules';
/** sessionStorage key of the tuning staged for the next page load (`stageNewGameTuning`). */
export const NEW_GAME_TUNING_KEY = 'terepasztal.newGameTuning';

function sanitize(r: Partial<Rules>): Rules {
  const out: Rules = { ...DEFAULT_RULES };
  for (const m of RULE_META) {
    const v = r[m.key];
    if (typeof v === 'number' && Number.isFinite(v))
      (out as unknown as Record<string, number>)[m.key] = Math.min(m.max, Math.max(m.min, v));
  }
  out.mapSize = Math.max(32, Math.round(out.mapSize / 32) * 32);
  return out;
}

/** The defaults overlaid by `saved`, clamped to each rule's range. Pure. */
export function rulesFrom(saved?: Partial<Rules>): Rules {
  return sanitize({ ...DEFAULT_RULES, ...saved });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Delete the tuning an older build stored. It is dropped, not converted: nothing reads it. */
function discardStoredTuning() {
  try {
    localStorage.removeItem(RULES_KEY);
  } catch {
    /* no storage, or it refuses: nothing was read from it either */
  }
}

/**
 * Take the tuning staged for this page load, exactly once: the staged value is removed as it is
 * read. It is no tuning at all when absent, malformed, or when sessionStorage is missing, throws
 * or will not remove it (the next load would find it again).
 */
function takeStagedTuning(): Partial<Rules> | undefined {
  try {
    const raw = sessionStorage.getItem(NEW_GAME_TUNING_KEY);
    if (raw === null) return undefined;
    sessionStorage.removeItem(NEW_GAME_TUNING_KEY);
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? (v as Partial<Rules>) : undefined;
  } catch {
    return undefined;
  }
}

discardStoredTuning();
/** The tuning this page load was started with, taken once, before anything can stage another. */
const loadTuning = takeStagedTuning();

/**
 * The rules this page load starts from: the shipped rules, overlaid with the tuning staged for
 * this load when it has one (clamped to each rule's range, no value remapped). It reads no
 * stored tuning. A tuning staged since the load is for the next one, and changes made to the
 * live `rules` do not show here, so it returns the same rules whenever it is called.
 */
export function readRules(): Rules {
  return rulesFrom(loadTuning);
}

/**
 * The live rules object, built from `readRules()` at load. Change it through `setRules`,
 * `applyRulePreset` or `applyGameRules`, never by replacing it: most simulation modules hold
 * this reference.
 */
export const rules: Rules = readRules();

/**
 * Change the live rules for this session, each value clamped to its range. Nothing is stored:
 * the next page load starts from the shipped rules again.
 */
export function setRules(patch: Partial<Rules>) {
  Object.assign(rules, sanitize({ ...rules, ...patch }));
}

/** Put a saved game's rules in force for this session; nothing is stored. */
export function applyGameRules(saved?: Partial<Rules>) {
  Object.assign(rules, rulesFrom(saved));
}

/**
 * The live rules go back to the shipped rules, and to the running difficulty's changes on them.
 * Nothing is stored, so no storage is touched.
 */
export function resetRules() {
  Object.assign(rules, rulesFrom());
  setRules(MODE_RULES[gameMode()]);
}

/**
 * A new game of `mode` takes the mode's rules. What the player tuned for this game (the tuning
 * staged for this load, `stageNewGameTuning`) is theirs: a rule it set away from the shipped
 * value stays as it set it.
 */
export function applyModeRules(mode: GameMode) {
  const tuned = rulesFrom(loadTuning);
  const patch: Partial<Rules> = {};
  for (const [k, v] of Object.entries(MODE_RULES[mode]) as [keyof Rules, number][])
    if (loadTuning === undefined || tuned[k] === DEFAULT_RULES[k]) patch[k] = v;
  setRules(patch);
}

/** The keys of `r` (the live rules by default) that differ from the defaults. */
export function rulesDiffer(r: Rules = rules): (keyof Rules)[] {
  return (Object.keys(DEFAULT_RULES) as (keyof Rules)[]).filter(
    (k) => JSON.stringify(r[k]) !== JSON.stringify(DEFAULT_RULES[k]),
  );
}

// ---------------------------------------------------------------------------------------------
// Named presets: whole tunings the player keeps under a name, in localStorage apart from the
// live rules. A preset reaches a game by `applyRulePreset` (this session) or `stageNewGameTuning`
// (the next page load).

export const RULE_PRESETS_KEY = 'terepasztal.rulePresets';
/** Longest preset name, in characters. */
export const RULE_PRESET_NAME_MAX = 32;

interface RulePreset {
  savedAt: number;
  rules: Partial<Rules>;
}

/**
 * A preset name as stored: trimmed, cut to `RULE_PRESET_NAME_MAX` characters and trimmed again,
 * so a name cut just after a space is stored in the form every lookup asks for.
 */
function presetName(name: string): string {
  return Array.from(String(name).trim()).slice(0, RULE_PRESET_NAME_MAX).join('').trim();
}

/**
 * The stored presets. A value that is not valid JSON or not `{ format: 1, presets: {...} }` reads
 * as none; a single entry without a numeric `savedAt` and a `rules` object is skipped.
 */
function readPresets(): Map<string, RulePreset> {
  const out = new Map<string, RulePreset>();
  try {
    const raw = localStorage.getItem(RULE_PRESETS_KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (!isRecord(v) || v.format !== 1 || !isRecord(v.presets)) return out;
    for (const [name, p] of Object.entries(v.presets))
      if (isRecord(p) && typeof p.savedAt === 'number' && Number.isFinite(p.savedAt))
        if (isRecord(p.rules)) out.set(name, { savedAt: p.savedAt, rules: p.rules });
  } catch {
    /* unreadable: no presets */
  }
  return out;
}

function writePresets(presets: Map<string, RulePreset>): boolean {
  try {
    localStorage.setItem(
      RULE_PRESETS_KEY,
      JSON.stringify({ format: 1, presets: Object.fromEntries(presets) }),
    );
    return true;
  } catch {
    return false;
  }
}

/** The saved presets, newest first. */
export function listRulePresets(): { name: string; savedAt: number }[] {
  return [...readPresets()]
    .map(([name, p]) => ({ name, savedAt: p.savedAt }))
    .sort((a, b) => b.savedAt - a.savedAt || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Keep `r` (the live rules by default) under `name`, replacing a preset of that name. */
export function saveRulePreset(name: string, r: Rules = rules): boolean {
  const n = presetName(name);
  if (!n) return false;
  const presets = readPresets();
  presets.set(n, { savedAt: Date.now(), rules: rulesFrom(r) });
  return writePresets(presets);
}

/** The preset's rules, clamped to each rule's range, or null when there is no such preset. */
export function readRulePreset(name: string): Rules | null {
  const p = readPresets().get(presetName(name));
  return p ? rulesFrom(p.rules) : null;
}

/**
 * Put the whole preset, clamped to each rule's range, in force for this session. Nothing is
 * stored; false, with the live rules untouched, when there is no such preset.
 */
export function applyRulePreset(name: string): boolean {
  const r = readRulePreset(name);
  if (!r) return false;
  setRules(r);
  return true;
}

/**
 * Hand a saved preset to the next page load, which is what a new game costs: its rules (read and
 * clamped now, not the name) go to sessionStorage, and that load takes them once as its starting
 * rules. `null` clears any staged tuning, so the next load starts from the shipped rules. False,
 * with nothing staged, for a name that is no preset or when sessionStorage refuses. It never
 * writes localStorage.
 */
export function stageNewGameTuning(name: string | null): boolean {
  const r = name === null ? null : readRulePreset(name);
  try {
    if (r) sessionStorage.setItem(NEW_GAME_TUNING_KEY, JSON.stringify(r));
    else sessionStorage.removeItem(NEW_GAME_TUNING_KEY);
    return name === null || r !== null;
  } catch {
    try {
      sessionStorage.removeItem(NEW_GAME_TUNING_KEY);
    } catch {
      /* it refuses that too; the failure is reported either way */
    }
    return false;
  }
}

export function deleteRulePreset(name: string): boolean {
  const presets = readPresets();
  if (!presets.delete(presetName(name))) return false;
  return writePresets(presets);
}
export function daySeconds() {
  return rules.daySeconds;
}

/**
 * What "Fuel use x" leaves of an engine's own coal, water and oil tanks: they shrink with the burn,
 * so that a new engine does not wait for a tankful it will never need. A save at 1 keeps its tanks.
 */
export function tankMul(): number {
  const use = rules.runningCostMul;
  return use > 0 ? Math.min(1, Math.max(0.1, use * 1.6)) : 1;
}
/** An engine's tank as it stands in a game: the content's figure times `tankMul`. */
export function tankCap(base: number | undefined): number {
  return Math.round((base ?? 0) * tankMul());
}

/** A locomotive with its tanks as they are in this game, for the lines that show them. */
export function withTankCaps<T extends { fuelCap?: number; waterCap?: number }>(l: T): T {
  return { ...l, fuelCap: tankCap(l.fuelCap), waterCap: tankCap(l.waterCap) };
}

/** Economic rates use seven in-game days; seasons and daylight retain their calendar. */
export function weekSeconds() {
  return daySeconds() * 7;
}
import { HU_RULES, HU_RULE_GROUPS } from '../data/names.hu';
import { language, onLanguage } from '../strings';
import { gameMode, type GameMode } from './gameMode';
