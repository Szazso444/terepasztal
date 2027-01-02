import { HU } from './data/strings.hu';
import { chipToken } from './sim/chipToken';

/** An amount and the icon of the resource it counts, as the token the UI draws (`resTokens.ts`). */
const amountOf = (id: string, n: number | undefined, sign = '') =>
  chipToken({ id, amount: `${sign}${n ?? 0}`, short: false });
/** A resource named in a line of text: the token its icon alone is drawn from. */
const goodOf = (id: string) => chipToken({ id, amount: '', short: false });

/** The languages of the game. English is the default; the setting lives with the settings. */
export const LANGUAGES = ['en', 'hu'] as const;
export type Language = (typeof LANGUAGES)[number];
/** Each language under its own name, as the language control shows it. */
export const LANGUAGE_NAME: Record<Language, string> = { en: 'English', hu: 'Magyar' };
/** A stored value as a language: anything else, an older settings file's nothing, is English. */
export function languageOf(v: unknown): Language {
  return LANGUAGES.find((l) => l === v) ?? 'en';
}
/** Where the settings are stored (`readSettings`); read here for the one field the strings need. */
export const SETTINGS_KEY = 'terepasztal.settings';
function storedLanguage(): Language {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? languageOf((JSON.parse(raw) as { language?: unknown } | null)?.language) : 'en';
  } catch {
    return 'en';
  }
}
/**
 * The language on screen, now: read it where it matters, never keep it (`language()`). It is the
 * stored one as the page loads and changes in place when the player picks another
 * (`setLanguage`), with no reload. Nothing in the world or the save depends on it: what the
 * simulation keeps is in English, in `ENGLISH` and the data's names.
 */
let current: Language = storedLanguage();
export function language(): Language {
  return current;
}

/**
 * Age names by index (0 steam, 1 diesel, 2 electric, 3 nuclear, 4 magnetic, 5 hyper); ids match
 * `src/data/ages.json`.
 */
const AGE_NAMES: Record<string, string> = {
  steam: 'Steam Age',
  diesel: 'Diesel Age',
  electric: 'Electric Age',
  nuclear: 'Nuclear Age',
  magnetic: 'Magnetic Age',
  hyper: 'Hyper Age',
};
export const AGE_ORDER = ['steam', 'diesel', 'electric', 'nuclear', 'magnetic', 'hyper'];
/** A refusal that stands before another sentence ends with a stop. */
const sentence = (s: string) => (/[.?]$/.test(s) ? s : `${s}.`);
function ageLabel(t: number) {
  return AGE_NAMES[AGE_ORDER[t]] ?? `age ${t}`;
}
/** "a" or "an" before `word`, by its first letter: "an oil deposit", "a coal deposit". */
export function article(word: string) {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/**
 * All user-facing strings, in English. `data/strings.hu.ts` mirrors this table: the same keys and the
 * same functions (`Strings`). Read them through `STR`, in the language of the page load.
 */
const EN = {
  title: 'Terepasztal',
  /** how numbers read in this language (`src/ui/numberFormat.ts`) */
  format: {
    decimalMark: '.',
    thousandsMark: ',',
    money: (amount: string) => `$${amount}`,
    days: (days: string) => `${days}d`,
    /** a span of game time said roughly, one way wherever a contract's time is shown */
    daysAbout: (n: number) => (n === 1 ? 'about 1 day' : `about ${n} days`),
    hoursAbout: (n: number) => (n === 1 ? 'about 1 hour' : `about ${n} hours`),
    underHour: 'under an hour',
    hoursMinutes: (hours: number, minutes: string) => `${hours}h ${minutes}m`,
  },
  /** the loading screen (`src/ui/loadingScreen.ts`): one tip is shown, picked at random */
  loadingScreen: {
    /** names the progress bar for a screen reader */
    progress: 'Loading',
    /** the prompt that ends the loading: the click starts the fade, the reveal and the music */
    begin: 'Click to begin',
    tips: [
      'Crews eat wheat every day. Run out and production halves and trains slow.',
      'Space pauses the game, and + and − change the speed.',
      'M switches between the field view and the overview map.',
      'R rotates what you are placing, and Esc cancels it.',
      'WASD, the arrow keys or a middle-button drag move the camera, and the wheel zooms.',
      'Name a town when you place its station. You can rename it any time.',
      'Hover the age beside the date to see what the next age asks for.',
      'A train never starts a leg it could not finish and still reach fuel from.',
      'On a single line two trains can pass only at a passing loop: a switch, a straight stretch, a switch. Build one before a second train shares the line.',
    ],
  },
  hud: {
    money: 'Funds',
    weather: (season: string, weather: string) => `${season} · ${weather}`,
    /** the era widget's progress toward the next age, a whole percent */
    agePercent: (pct: number) => `${pct}%`,
    day: (d: number) => `Day ${d}`,
    /** by `SPEEDS` index; the buttons show them in `SPEED_ORDER` */
    speed: ['❚❚', '1x', '2x', '3x', '½x'],
    /** a speed button's tooltip: its label and the keys that set it */
    speedKey: (label: string, key: string) => `${label} speed (${key})`,
    pause: 'Pause (Space)',
    resume: 'Resume (Space)',
    /** by the clock whenever it is stopped: the pill says so in words, as the glyph alone does not */
    pausedPill: (key: string) => `Paused · press ${key}`,
    pausedPillTip: 'Time stands still. Build in peace; press Space or the play button to start it.',
    /** the note when the first dispatch of a new game starts the clock */
    runningNote: (key: string) => `Your first train starts the clock. Pause it with ${key}.`,
    /** the weather words of the top bar, by `WeatherKind` */
    sky: { clear: 'Clear', rain: 'Rain', fog: 'Fog', snow: 'Snow' } as Record<string, string>,
    weatherToggle: 'Weather',
    weatherToggleHint: 'Toggle rain, fog and seasons',
    /** the same, in a narrow top bar: the season and weather it no longer shows come first */
    weatherToggleHintNow: (now: string) => `${now}\nToggle rain, fog and seasons`,
    dayToggle: 'Day / night',
    dayToggleHint: 'Toggle the day and night cycle',
    /** the first sentence of the toast that tells an age was entered (`ages.arrived` says the rest) */
    ageUp: (t: number) => `The ${ageLabel(t)} begins.`,
    /** the Age goal alert: the next age's goals are met and it waits for the player to enter it */
    ageReady: (t: number) =>
      `The ${ageLabel(t)} is ready. Enter it with the button in the top bar.`,
  },
  /** the now-playing widget of the top bar (src/ui/nowPlaying.ts) */
  nowPlaying: {
    pause: 'Pause the music',
    play: 'Play the music',
    back: 'Previous track',
    /** the first track: there is nothing to go back to */
    noBack: 'No track played before this one',
    forward: 'Next track',
    /** no music file could be played, and the game's own loop plays */
    noTrack: 'Game loop',
    /** in the title's place: Music is off or at 0, or Master is */
    silent: 'Music off',
    /** the buttons say it while they are off */
    silentTip: 'Nothing to hear: Music or Master is off in Audio',
  },
  history: {
    undo: 'Undo',
    redo: 'Redo',
    /** the buttons' tooltips: the way, what it takes back, and the key */
    tip: (way: string, what: string, key: string) => `${way}: ${what} · ${key}`,
    idleTip: (what: string, key: string) => `${what} · ${key}`,
    undone: (what: string) => `Undone: ${what}`,
    redone: (what: string) => `Redone: ${what}`,
    nothingToUndo: 'Nothing to undo',
    nothingToRedo: 'Nothing to redo',
    /** what a step did, in the words its tooltip and toasts use */
    built: (what: string) => `Built ${what}`,
    demolished: (what: string) => `Demolished ${what}`,
    builtTiles: (n: number, what: string) => `Built ${n} ${n === 1 ? 'tile' : 'tiles'} of ${what}`,
    demolishedTiles: (n: number, what: string) =>
      `Demolished ${n} ${n === 1 ? 'tile' : 'tiles'} of ${what}`,
    upgradedTiles: (n: number, line: string) =>
      `Upgraded ${n} ${n === 1 ? 'tile' : 'tiles'} to ${line}`,
    downgradedTiles: (n: number, line: string) =>
      `Downgraded ${n} ${n === 1 ? 'tile' : 'tiles'} to ${line}`,
    upgradedTrack: 'Upgraded track',
    downgradedTrack: 'Downgraded track',
    track: 'track',
    road: 'road',
    raised: (name: string) => `Raised ${name}`,
    lowered: (name: string) => `Lowered ${name}`,
    upgradedTo: (name: string, level: number) => `Upgraded ${name} to level ${level}`,
    downgradedTo: (name: string, level: number) => `Downgraded ${name} to level ${level}`,
    renamed: (was: string, now: string) => `Renamed ${was} to ${now}`,
    recoloured: (train: string, colour: string) => `Marked ${train} ${colour}`,
    groundMoved: 'Reshaped the ground',
    bridgeOf: (line: string) => `${line} bridge`,
    tunnelOf: (line: string) => `${line} tunnel`,
    tunnelDug: 'Dug a tunnel',
    tunnelFilled: 'Filled a dug tile',
    /** why an undo or a redo cannot be done */
    builtOver: 'Something else has been built there since.',
    trainOn: (train: string) => `${train} stands on the track.`,
    trainAt: (train: string, station: string) => `${train} is at the platform of ${station}.`,
    contractNoTrain: (contract: string) => `No train can take up ${contract} again.`,
    short: (store: string, what: string) => `${store} is short of ${what}.`,
    /** the toast of a piece taken off by hand: what, what came back (empty: nothing), where to */
    removed: (what: string, refund: string, store: string | null) =>
      `${what}. ${
        refund
          ? `Refund ${refund}${store ? ` to ${store}` : ''}.`
          : 'No refund: the share is under one unit.'
      } Ctrl+Z brings it back.`,
    removedFree: (what: string) => `${what}. Ctrl+Z brings it back.`,
    painted: 'Painted the ground',
    filled: 'Filled the map',
    regenerated: 'Regenerated the map',
    removedThing: 'Removed a piece',
  },
  ages: {
    title: 'Ages',
    name: AGE_NAMES,
    // the age in one word, for a build tile's lock line
    short: {
      steam: 'Steam',
      diesel: 'Diesel',
      electric: 'Electric',
      nuclear: 'Nuclear',
      magnetic: 'Magnetic',
      hyper: 'Hyper',
    } as Record<string, string>,
    current: 'current',
    reached: 'reached',
    locked: 'not yet',
    start: 'Where every railway begins.',
    goal: {
      depots: 'Depots',
      population: 'Residents',
      earned: 'Earned in total',
      substations: 'Powered batteries',
      wires: 'Live electrified tiles',
      chunks: 'Chunks bought',
    } as Record<string, string>,
    /**
     * What the next age still asks for, and what moves it: the goal line and the era tooltip say it
     * (src/ui/ageTooltip.ts `needText`). `unit` follows the numbers, `how` is the action.
     */
    need: (age: string, current: string, target: string, unit: string, how: string) =>
      `${age}: ${current} / ${target} ${unit}. ${how}`,
    goalUnit: {
      depots: 'depots built',
      population: 'residents',
      earned: 'earned',
      substations: 'powered batteries',
      wires: 'live electrified tiles',
      chunks: 'chunks bought',
    } as Record<string, string>,
    goalHow: {
      depots: 'Build another Depot.',
      population: 'Build Houses.',
      earned: 'Sell goods and finish contracts.',
      substations: 'Build a Battery and connect it to a Power Plant.',
      wires: 'Chain Power Line poles from a Power Plant to the rails.',
      chunks: 'Buy land: open the overview map and click a neighbouring chunk.',
    } as Record<string, string>,
    /** the goal of residents that go without nothing, in houses of a level and above */
    served: {
      name: (level: number) =>
        level > 1 ? `Residents supplied, level ${level} houses` : 'Residents supplied',
      unit: (level: number) =>
        level > 1 ? `residents supplied in level ${level} houses` : 'residents supplied',
      how: (level: number, goods: string[]) =>
        `${level > 1 ? `Upgrade Houses to level ${level} and keep` : 'Build Houses and keep'} them in ${goods.map((g) => g.toLowerCase()).join(', ')}.`,
    },
    /** heads the goals that are alternatives of one another */
    anyOf: 'One of these:',
    /** the same heading once one of its goals is met */
    anyOfMet: 'One of these: met',
    /** the age whose goals are all met: it waits for the player to enter it */
    ready: 'ready',
    /** the era widget's button and the primary action of the age screen */
    enter: (age: string) => `Enter the ${age}`,
    /** the command refused: no age waits for the player */
    notReady: 'No age is ready to enter.',
    /**
     * The screen of the age that is ready (src/ui/ageScreen.ts): its title is the age's name, its
     * primary action `enter`.
     */
    screen: {
      lead: 'Every goal is met. The age begins when you enter it.',
      /** the secondary action: it closes the screen and the age keeps waiting */
      later: 'Later',
      laterHint: 'The age keeps waiting. Enter it from the top bar whenever you like.',
      goalsHead: 'Goals reached',
      bringsHead: 'What it brings',
      /** an age with nothing new of its own to list */
      nothingNew: 'No new works, stations or recipes of its own.',
      /** an age whose only news is the building level: said plainly, with where to use it */
      levelOnly: (n: number) =>
        `Nothing new to build or craft. The only change: your buildings can now be upgraded to level ${n}. Open a station or works to upgrade it.`,
    },
    /**
     * The toast after an age is entered (src/ui/ageUpText.ts), made from `ageNews`: the age's first
     * sentence (`hud.ageUp`), what is new with counts, where to look, and the building level.
     */
    arrived: {
      /** what is new, by kind; `n` things */
      track: (n: number) => `${n} track ${n === 1 ? 'type' : 'types'}`,
      stations: (n: number) => `${n} ${n === 1 ? 'station' : 'stations'}`,
      services: (n: number) => `${n} town ${n === 1 ? 'building' : 'buildings'}`,
      tools: (n: number) => `${n} ${n === 1 ? 'tool' : 'tools'}`,
      works: (n: number) => `${n} works`,
      recipes: (n: number) => `${n} works ${n === 1 ? 'recipe' : 'recipes'}`,
      electric: (n: number) => `${n} power ${n === 1 ? 'supply' : 'supplies'}`,
      engines: (n: number) => `${n} engine ${n === 1 ? 'recipe' : 'recipes'}`,
      wagons: (n: number) => `${n} wagon ${n === 1 ? 'recipe' : 'recipes'}`,
      contracts: (n: number) => `${n} contract ${n === 1 ? 'kind' : 'kinds'}`,
      /** the whole list: `list` is the parts joined */
      news: (list: string) => `New: ${list}.`,
      /** where the things are found; `places` are the `place` names that apply */
      where: (places: string) => `Find them in ${places}.`,
      place: {
        build: 'the build bar',
        panel: "a works' panel",
        craft: 'Crafting (recipes of this age open)',
        contracts: 'Contracts',
      },
      level: (n: number) => `Buildings can now be upgraded to level ${n}.`,
      /** an age that opens nothing but the next level */
      levelOnly: (n: number) =>
        `Nothing new to build or craft in it: only buildings can now be upgraded, to level ${n}.`,
    },
    /** read through `ageHint` (src/ui/ruleText.ts), which passes the hours between two checks */
    hint: (hours: number) =>
      `An age is ready once every goal listed for it is met. Goals are checked every ${hours === 1 ? 'hour' : `${hours} hours`}. A ready age does not begin by itself: a button takes the place of the progress bar beside the date, and the age begins when you enter it. An age that is ready behind it comes next. Engine and wagon recipes open with their age: you can unlock and build only those of the current age or an earlier one, and a recipe held from a later age waits, locked, until that age begins. An engine still needs a line that takes its class.`,
    /** a locked item of the build bar: the age that opens it, and the one to reach before that */
    unlocksIn: (age: string) => `Locked. Unlocks in the ${age}`,
    reachFirst: (age: string) => `Reach the ${age} first.`,
    /**
     * What is new in an age (src/ui/ageNews.ts), one line per kind: `{list}` is filled with the
     * things, named or, for a long list, as the count of its `...Count`.
     */
    news: {
      track: 'Track: {list}',
      stations: 'Stations: {list}',
      services: 'Town and services: {list}',
      tools: 'Tools: {list}',
      works: 'Works: {list}',
      recipes: 'Works recipes: {list}',
      electric: 'Electrification: {list}',
      engines: 'Engine recipes: {list}',
      wagons: 'Wagon recipes: {list}',
      contracts: 'Contracts: {list}',
      /** the level the buildings of the first age may reach: later ones start lower */
      level: (age: string, n: number) => `${age} buildings rise to level ${n}`,
      trackCount: (n: number) => `${n} kinds of track`,
      stationsCount: (n: number) => `${n} stations`,
      servicesCount: (n: number) => `${n} kinds of building`,
      toolsCount: (n: number) => `${n} tools`,
      worksCount: (n: number) => `${n} works`,
      recipesCount: (n: number) => `${n} recipes`,
      electricCount: (n: number) => `${n} supplies`,
      enginesCount: (n: number) => `${n} engines`,
      wagonsCount: (n: number) => `${n} wagons`,
      contractsCount: (n: number) => `${n} kinds`,
      need: 'New need: {list}',
      needItem: (good: string, level: number) => `${good}, from house level ${level}`,
      needsCount: (n: number) => `${n} needs`,
    },
  },
  overview: {
    price: (v: number) => `$${v.toLocaleString()}`,
    buyTitle: 'Buy chunk',
    buyConfirm: (v: string) => `Buy this chunk for ${v}?`,
    bought: 'Chunk charted. Neighbouring land is now visible.',
    growing: 'Charting new land beyond the edge of the map…',
    surveying: 'Surveying new land…',
    landOwned: 'New land is yours! Neighbouring chunks are now in sight.',
    /** the toast after the purchase, with what the chunk holds (`holdsLine`) */
    landOwnedWith: (holds: string) =>
      `New land is yours! ${holds} Neighbouring chunks are now in sight.`,
    /** what a chunk holds, said in the buy box and in the toast */
    holdsLand: (names: string) => `Mostly ${names}.`,
    holdsAnd: (a: string, b: string) => `${a} and ${b}`,
    holdsWater: (percent: number) => `${percent}% of it is water.`,
    holdsOnlyWater: 'Open water: nothing to build on.',
    /** after a loop error the map cannot grow now, since growing stores the game first */
    growHeld:
      'The map grows past its edge once you save the game and reload it. Until then nothing is saved automatically, because of the earlier error.',
    /** growing stores the game first, and that save was refused (storage full, a broken value) */
    growRefused:
      'The map could not grow past its edge: growing saves the game first, and the save was refused. It grows once a save goes through and the game is loaded again.',
    cannotAfford: (v: string) => `Need ${v} to buy this chunk`,
    chunkTitle: 'Uncharted chunk',
    chunkLines: (v: string) => [`Price ${v}`, 'Click to buy'],
    /** the tooltip of a station or train that left the map between the pick and the tooltip */
    gone: (kind: string, id: number) => `${kind} #${id}`,
    recordHint: 'R: record a new route for the selected train',
    recording: (n: string, stops: string) =>
      `Recording route for ${n}: ${stops || '(click stations in order)'} · R / Enter: finish · Esc: cancel`,
    recorded: (n: string, k: number) => `${n}: new route with ${k} stops`,
    selectHint: (n: string) => `${n} selected · click again to go there · R: record route`,
    hint: 'M / scroll in: return to field view',
  },
  tile: {
    /** a stretch below the ground through this tile: its ramp on it, or the line under it */
    belowRamp: (line: string) => `${line}: the ramp of a stretch below`,
    belowLine: (line: string) => `${line} runs below`,
    aboveRamp: (line: string) => `${line}: the ramp of a bridge`,
    aboveLine: (line: string) => `${line}: a bridge passes over`,
    /** a land terrain's name, the title of its tile, by `TERRAIN_NAMES` */
    terrain: {
      grass: 'Grass',
      forest: 'Forest',
      hill: 'Hill',
      water: 'Water',
      rock: 'Rock',
      sand: 'Sand',
      mountain: 'Mountain',
      ice: 'Glacier',
    } as Record<string, string>,
    /** the titles of the water tiles that have one of their own */
    waterfall: 'Waterfall',
    headwater: 'Headwater',
    /** the title of a snow tile: its terrain's name, then this */
    snow: (terrain: string) => `${terrain}, snow`,
    /** the title of water closed by ice, and the dim line under it */
    frozen: (terrain: string) => `${terrain}, frozen`,
    aboutFrozen: 'Boats wait for the thaw. A pump still draws from under the ice.',
    /** one dim line under the rows, by `TERRAIN_NAMES`; water has `water` below */
    about: {
      grass: 'Open ground. Most buildings and all track can go here.',
      forest: 'Trees. Lumber yards count it; buildings can stand here; track costs extra clearing.',
      hill: 'Rising ground. Quarries count it; track keeps to the elevation rules.',
      rock: 'Bare rock. Quarries count it; no building stands on it.',
      sand: 'Loose sand. Track and buildings can go here.',
      mountain: 'The raised heart of a rock field. Quarries count it; no building stands on it.',
      ice: 'Glacier ice. Nothing is built on it; its melt starts a river below.',
    } as Record<string, string>,
    /** the dim line of a headwater */
    aboutHeadwater: 'Where a river starts. Bridges cross it; pumps draw from it.',
    /** the row of a waterfall's drop, its value, and the term's tooltip */
    dropRow: 'Drop',
    drop: (n: number) => (n === 1 ? `${n} level` : `${n} levels`),
    dropAbout: (n: number, most: number) =>
      `A river falls ${n} ${n === 1 ? 'level' : 'levels'} here, from 1 to ${most}. ` +
      'Track crosses it on a bridge at the upper level; nothing is built on it.',
    /** the row of a headwater, and its value by kind */
    sourceRow: 'Source',
    source: { melt: 'melt below a glacier', spring: 'a spring on high ground' },
    /** the row of a river tile, and its value */
    flowRow: 'Flow',
    flow: (n: number) => `gathers ${n} tiles of rain`,
    /** the row of the elevation, and its value (the number is shown bold) */
    elevationRow: 'Elevation',
    level: (level: number) => `level ${level}`,
    /** the row on a snow tile, and its value: snow lies from the level after this one */
    snowLine: 'Snow line',
    aboveLevel: (level: number) => `above level ${level}`,
    /** what stands on the tile, by `PropKind`; a kind not listed shows as its id */
    prop: {
      tree: 'tree',
      pine: 'pine',
      rock: 'rock',
      bush: 'bush',
      birch: 'birch',
      spruce: 'spruce',
      oak: 'oak',
      palm: 'palm',
      cactus: 'cactus',
      deadtree: 'dead tree',
      flowers: 'flowers',
      reeds: 'reeds',
      boulder: 'boulder',
      coal: 'coal seam',
      oil: 'oil seep',
      wheat: 'wheat field',
      beech: 'beech',
      poplar: 'poplar',
      apple: 'apple tree',
      maple: 'maple',
      larch: 'larch',
      acacia: 'acacia',
      stump: 'stump',
      log: 'fallen log',
      fern: 'fern',
      mushrooms: 'mushrooms',
      heather: 'heather',
      dryshrub: 'dry shrub',
    } as Record<string, string>,
    uncharted: 'Uncharted: buy the chunk in the overview (M)',
    underSea: 'The sea covers part of this tile: nothing can be built here',
    track: (k: string) => `Track: ${k}`,
    powered: 'Powered rails',
    noTrack: 'No track can be laid here',
    trackCost: (m: number) => `Track costs ×${m}`,
    /** Narrow Gauge on ground that Forest Trail makes cheap */
    narrowCost: (m: number) => `Narrow Gauge ×${m}`,
    /** a worn piece: its health in percent and its state (`STR.wear.state`) */
    wear: (percent: number, state: string) => `Track health: ${percent}% (${state})`,
    water: 'Bridges only; pumps draw from it.',
    /** the row that names the tile's biome; its value is the biome as a term (`STR.biome`) */
    biome: 'Biome',
    /**
     * The ground a harvesting station counts, by `StationDef.terrain`, with the singular for one
     * tile and the plural for several (never a plural built by adding an s). Station texts use
     * them, and so does the placing tooltip.
     */
    phrase: {
      grass: { one: 'grass tile', many: 'grass tiles' },
      forest: { one: 'forest tile', many: 'forest tiles' },
      rock: { one: 'rock, hill or mountain tile', many: 'rock, hill and mountain tiles' },
      sand: { one: 'sand tile', many: 'sand tiles' },
      water: { one: 'water tile', many: 'water tiles' },
    } as Record<string, { one: string; many: string }>,
  },
  /**
   * The biome tooltip and the station tooltip it opens. A template's `{name}` is filled by the
   * tooltip (`fill` in src/ui/tooltipDoc.ts): a resource, a term or a bold number.
   */
  biome: {
    title: (name: string) => `${name} biome`,
    /** a production row: the resource, and the kind of station that makes it, as a term */
    production: '{res} from {station}',
    trackCost: 'Track cost',
    waterUse: "Steam engines' {res} use",
    speed: 'Train speed',
  },
  /**
   * The placing tooltip, the root of the tooltip stack while a harvest station's tool is in hand,
   * and the rows a harvest station's panel shares with it (#336). A template's `{name}` is filled
   * by the tooltip (`fill` in src/ui/tooltipDoc.ts): a bold number, or the ground a station counts
   * (`STR.tile.phrase`).
   */
  placing: {
    title: (station: string) => `${station} here`,
    /** one row per distance with matching ground: how many tiles, of what, how far */
    ring: '{n} {tiles} at {d}',
    placement: 'Placement',
    /** before a Placement held at its ceiling, or at its floor */
    atMost: 'at most',
    atLeast: 'at least',
    /** the Season row, named after the season, shown only when the season changes the yield */
    season: {
      spring: 'Spring',
      summer: 'Summer',
      autumn: 'Autumn',
      winter: 'Winter',
    } as Record<string, string>,
    /** the row of a harbour whose water is frozen */
    ice: 'Ice',
    /** the row of the tuning's production multiplier, shown only when it is not 1 */
    tuning: 'Game tuning',
    /** the total row's value */
    perWeek: '{amount} a week',
    click: 'Click to place.',
    /** the yield label floating over the tile, in whole units a week */
    label: (n: number) => `${n}/wk`,
  },
  /** what a Power Plant, a Battery or a pylon is wired to */
  powerNet: {
    joins: (list: string) => `Wired to: ${list}`,
    joinsNothing: 'Wired to nothing',
    pylons: (n: number) => `${n} ${n === 1 ? 'pylon' : 'pylons'}`,
    poles: (n: number) => `${n} ${n === 1 ? 'pole' : 'poles'}`,
    plants: (n: number) => (n === 1 ? 'a Power Plant' : `Power Plants (${n})`),
    batteries: (n: number) => `${n} ${n === 1 ? 'Battery' : 'Batteries'}`,
    plantAlone:
      'Carry it to a Battery with pylons or Power Line poles. While no Battery stands, poles beside the rails feed the wires.',
    batteryAlone: 'Needs pylons or Power Line poles from a Power Plant.',
    noPlant: 'No Power Plant behind these wires: carry them on to one.',
    behind: (rate: number) => `Its plants make ${amountOf('power', rate)} a week`,
    load: (pct: number) => `Trains draw ${pct}% of what it can pass`,
  },
  decorInfo: {
    reach: (r: number) => `Reach: ${r} tiles`,
    serves: (n: string) => `Serves: ${n}`,
    servesNone: 'No station in reach',
    live: 'Live: connected to a power plant',
    dead: 'Dead: no power plant on this network',
    signal: 'Red while the guarded tile is occupied',
  },
  signals: {
    /** compass words by rotation: 0 north, 1 east, 2 south, 3 west */
    directions: ['north', 'east', 'south', 'west'] as readonly string[],
    blockHint:
      'Guards the track ahead until the next same-direction signal. Select to highlight the block.',
    governs: (dir: string) => `Governs trains travelling ${dir}`,
    governsTravel: (dir: string) => `Governs travel ${dir}`,
    /** the hint line over the signal's ghost: the arrow on the track is the way it governs */
    turnArrow: 'R turns the arrow',
    rotate: 'Rotate direction',
    gone: 'That signal is no longer there',
    guideButton: 'Semaphore guide',
    guideTitle: 'Semaphores and track blocks',
    guidePlace:
      'Place semaphores on the rails from Tools. Press R before placement, or use Rotate direction after selecting a post. The direction shown in the selection panel is the direction of travel it governs.',
    guideDiagram:
      '→ A  ═════ protected block ═════  → B  ═════ next block ═════  → C\n       one train at a time                  another train may follow',
    guideAspects:
      'Both arms level: the protected block is occupied, and a train stops at the post before entering it. Red arm raised, yellow arm level: this block is clear but the next is occupied, so a train slows to a crawl at the post, then runs on. Red arm raised, yellow arm lowered: both are clear. A block ends at the next signal facing the same travel direction; with none, it runs to the end of the rails.',
    guideFence:
      'Fence a stretch by putting posts at its entry and exit. Leave at least your longest train plus one tile between posts. Select a signal to highlight its protected stretch. Posts work as soon as you place them, at every signalling level except Token; all track, signalled or not, still uses traffic reservations.',
    guideJunction:
      'Before a junction, put the entry signal on its approach and exit signals beyond each branch, leaving room for a complete train. A train reads a signal along its own route; the arms and the highlight follow the straight road through a switch. Junction reservations still require the exit clear for the whole train plus one tile, so a clear signal alone cannot force a train into a blocked crossing.',
    guideSingleLine:
      'On a two-way single line, put signals on both approaches to a passing loop, facing into the shared line. Keep the loop long enough for the entire train. The Token level above allows one train per shared plain section, but while Token is chosen trains ignore the signals, so use one or the other. Signals regulate entry; they cannot create a missing siding.',
  },
  hints: {
    camera: 'WASD / arrows / middle-drag: pan   wheel / PgUp PgDn: zoom   M: overview',
    /** the line under the overview, in place of the field's camera keys */
    overview: 'Click a chunk: buy it   M / wheel in: back to the field   Esc: menu',
    /** only a development build shows this one: the debug panel is not for players */
    debugKey: '`: debug',
    /** the line under it: the three keys a first game needs, as the player has bound them */
    firstKeys: (depot: string, market: string, pause: string) =>
      `${depot}: depot   ${market}: market   ${pause}: pause`,
  },
  debug: {
    title: 'Debug',
    fps: 'FPS',
    seed: 'Seed',
    entities: 'Entities',
    giveMoney: '+10,000 funds',
    nextAge: 'Next age',
    giveResources: '+200 resources',
    spawnContract: 'Spawn contract',
    offer: (name: string) => `Offer: ${name}`,
    depthOverlay: 'Depth-sort overlay',
    zoom: 'Zoom',
    camera: 'Camera',
    traffic: 'Traffic',
    recovery: 'Recovery',
    junctions: 'Junctions',
    tile: 'Tile',
    regenerate: 'New map (seed)',
    /**
     * toast for an error the game loop caught; shown once per distinct message. From the first one
     * the game stores nothing on its own until the page reloads; a save the player makes still does
     */
    frameError: (message: string) =>
      `Something went wrong: ${message}. The game keeps running, but nothing is saved automatically until the game is reloaded, and your last save is kept. The browser console has details.`,
    /** the painted landscape's status: loading, active, or failed with the reason */
    landscape: 'Landscape',
    landscapeLoading: 'loading',
    landscapeActive: 'active',
    landscapeFailed: (reason: string) => `failed: ${reason}`,
    /** toast when the painted landscape fails for the session and the per-tile ground stands in */
    landscapeLost:
      'The detailed terrain could not load, so simple ground is shown for this session. The browser console has details.',
  },
  /**
   * A train's note where it is not one of `traffic`'s: the simulation keeps a note in English, and
   * the save holds it; `noteText` (src/ui/noteText.ts) puts it in the language on screen.
   */
  trainNote: {
    service: 'Heading to nearby fuel / water service',
    onContract: (name: string) => `on contract: ${name}`,
    regularRun: 'back on the regular run',
    /** a contract train at its origin has no wagon free for the load: it puts what it carries down first */
    wagonsOccupied: (cargo: string) =>
      `wagons full of ${cargo}: putting it down at the destination first`,
    /** it could not put that load down on the way and gave the contract back */
    jobHandedBack: (cargo: string) =>
      `gave the contract back: wagons full of ${cargo} that no stop on the way takes`,
    noTrackToStop: 'no track to the chosen stop',
    noWork: 'no track to look after',
    noPlatform: (name: string) => `${name} has no platform`,
    /** track leads to its stop, over a line its class may not use */
    lineBars: (line: string) =>
      `The way to its stop runs over ${line}, which this train cannot use. Upgrade the line, or use another engine.`,
    /** track leads to its stop, over a bridge that does not carry its weight */
    bridgeBars: (capacity: number | string) =>
      `A bridge on the way to its stop carries only ${capacity} t, less than this train weighs.`,
    parked: 'parked: no way to the chosen stop',
    detouring: 'detouring around an oncoming train',
    rerouted: 'rerouted around traffic',
    noRods: 'No fuel rods',
    ranDry: 'Out of fuel or water',
    outOfFuel: 'out of fuel or water',
    noPower: 'no power on this line',
    noTubePower: 'no current in the tube: put a Tube Terminal of this line on the power grid',
    tooHeavy: 'too heavy for the engines',
    movingAway: 'moving out of the way',
  },
  traffic: {
    pullingAside: 'Pulling aside on a reserved escape route',
    /** an idle train leaves the track another train needs */
    makingWay: 'Nothing to haul: moving out of the way',
    /** an idle train has parked off every other train's route */
    madeWay: 'Parked out of the way',
    /** an idle train in another train's way waits for that train to clear its way aside */
    waitAside: 'In the way: waiting for room to move aside',
    /**
     * an idle train another train needs to pass has nowhere it can go: no siding or platform is
     * free and long enough, or it could get into one only by reversing partway, which no train does
     */
    noWayAside: 'In the way, with no siding or free platform it can pull into',
    /**
     * a train held in a jam none of its trains can pull aside from: no siding or loop off the
     * others' way holds one of them and leaves it a way on to its stop (a counted deadlock)
     */
    jammed:
      'Jammed: the line has no passing loop, so neither train can let the other by. Recall one of them at the depot to free the line, then build a passing loop: a track beside the line with a switch at each end',
    /**
     * a working train backed off again for the train it last backed off for, before reaching its
     * stop: the line has no siding or loop free for the two to pass (a counted deadlock)
     */
    keptBack:
      'Kept back: it gives way to the same train each time, with nowhere free to pass it. Build a passing loop',
    /** a train waiting where it pulled aside has no track on to its next stop from there */
    noWayOn: 'Pulled aside, with no track on to its next stop',
    replan: 'Escape route unavailable; waiting for a new plan',
    stalled: (name: string) => `${name}: escape stalled; released for replanning`,
    released: (name: string) => `${name}: escape route released`,
    recoverySummary: (groups: number, owners: string) =>
      `${groups} blocking groups · ${owners || 'no active escape'}`,
  },
  minimap: { title: 'Survey' },
  build: {
    pylonJoins: (list: string) => `Joins: ${list}.`,
    pylonAlone:
      'Joins nothing: a pylon reaches 8 tiles to a pylon, 4 to a Power Plant or a Battery.',
    pylonRun: (n: number, cost: string) => `${n} ${n === 1 ? 'pylon' : 'pylons'}: ${cost}`,
    pylonBroken: 'The line comes in two: the ground between takes no pylon.',
    offMap: 'Outside the map',
    locked: 'Uncharted region',
    /** the sea of the map's rounded corner or bay covers part of the tile */
    underSea: 'Under the sea: nothing can be built here',
    rock: 'Cannot lay track on rock',
    /** track tried on rock or a mountain where none of its ends joins a line already there */
    mountainLine: 'Mountain track must continue an existing line',
    needBridge: 'Water needs a bridge',
    tooSteep: 'Too steep for rails: straight track climbs one level per tile at most',
    /** Raise or Lower would take a tile past the top, the bottom or the cover of a tunnel */
    groundLimit: 'The ground can go no further here',
    /** Lower on a tile that touches water, or pulling one down */
    groundBesideWater: 'Ground touching water cannot be lowered',
    /** Raise, Lower or a dig's raise would tilt the ground under a piece that needs it level */
    groundBesideLevel: 'This would tilt the ground under what stands beside it',
    /** Raise or Lower on a water tile, or one that would have to move the water beside it */
    groundMovesWater: 'This would move the water: water cannot be raised or lowered',
    /** the Raise and Lower tools' line: how many tiles move, with the neighbours they take along, and the price */
    groundUp: (tiles: number, cost: string) =>
      `Raise: ${tiles} ${tiles === 1 ? 'tile' : 'tiles'}, ${cost}`,
    groundDown: (tiles: number, cost: string) =>
      `Lower: ${tiles} ${tiles === 1 ? 'tile' : 'tiles'}, ${cost}`,
    /** a Drill drag over a tile touching water, on a side or a corner */
    digBesideWater: 'Ground touching water cannot be dug',
    /** a Drill drag over the last row of the map, where the next ring may bring water */
    digAtEdge: 'The Drill keeps one tile off the edge of the map',
    /** a Drill drag over a tile dug on another floor, or cut */
    digOtherFloor: 'A tile can be dug on one floor only',
    /** a ramp whose tiles do not run in one straight line of the ramp's length */
    rampStraight: 'A ramp runs in a straight line, eight tiles long',
    /** a ramp that does not start on a room tile */
    rampStart: 'A ramp starts from a dug room tile',
    /** a ramp that would leave the floors, or climb more than one */
    rampRange: 'A ramp climbs one floor, and stays between floor 0 and floor 3',
    /** a curve, switch or crossing on a ramp tile */
    rampStraightOnly: 'A ramp takes straight track only',
    /** a Drill drag above floor 0 under ground lower than the cover; `ground` is the level needed */
    digGroundTooLow: (ground: number) =>
      `The ground here has to stand at level ${ground} or higher for this floor`,
    /** the Drill's line: what the drag makes, a count of 0 left out, and the money */
    digPlan: (dug: number, cut: number, raised: number, portals: number, cost: string) =>
      `Drill: ${[
        dug ? `dig ${dug}` : '',
        cut ? `cut ${cut}` : '',
        raised ? `raise ${raised}` : '',
        portals ? `${portals} ${portals === 1 ? 'portal' : 'portals'}` : '',
        cost,
      ]
        .filter(Boolean)
        .join(', ')}`,
    /** beside the stone: no store has room for it, or for all of it */
    stoneLost: 'No store takes this stone',
    stoneSome: (n: number) => `Only ${n} fits in the store`,
    /** the Drill over tiles dug already */
    digNothing: 'Nothing to dig here',
    /** how many tiles of the drag refuse; `reason` is the first one's, the others may differ */
    digRefused: (tiles: number, reason: string) =>
      tiles === 1 ? `1 tile refuses: ${reason}` : `${tiles} tiles refuse, the first: ${reason}`,
    /** Demolish over a dug or cut tile with no track on it */
    backFill: (refund: string) => `Back-fill: ${refund} back`,
    /** anything tried on a dug tile from outside: it has the mountain over it */
    overTunnel: 'A tunnel runs under this tile',
    /** anything but rail tried on a cut tile */
    inCutting: 'A cutting takes rail only',
    /** a curve, a switch or a crossing tried on a cut tile */
    cutStraight: 'A cutting takes straight rail only',
    /** anything but rail tried on the open tile a portal looks out at */
    portalFront: 'A tunnel opens here: this tile takes rail only',
    /** with the Drill on: track or a signal on open ground, or a piece across a tunnel's mouth */
    notDug: 'Ground stands in the way: drag a straight line through it to dig',
    /** a works tried on ground that is not dug, with the Drill on */
    roomNotDug:
      'With the Drill on, a works goes in a dug room: dig one with Rooms, or turn the Drill off',
    /** a works too tall for a room inside a mountain */
    tooTallInside: 'Too tall to stand inside a mountain',
    /** a works over two floors of a mountain, or on a ramp */
    roomLevel: 'A works inside stands on one floor, off the ramps',
    /** one line passing over another with no room for its ramps: how many tiles are wanting */
    noRampRoom: (n: number) =>
      `No room for the ramps: ${n} more straight ${n === 1 ? 'tile' : 'tiles'} with nothing on them, or the end of the line, needed`,
    tooHigh: 'What runs below stands too high: a line rises eight levels at most',
    /** anything that would take the room of a line that passes over another */
    intoRamp: 'A line passes over another here: keep this stretch as it is',
    crossTunnel: 'No line passes over another in a tunnel or a cutting',
    rampIntoCutting: 'The ramps would run into a tunnel cutting: cross farther from it',
    poleInWay:
      'A power pole with wires on it stands where the line passes overhead: remove it first',
    poleUnder: 'No pole fits here: a line passes overhead',
    wiresTooLow: 'The wires would not clear what passes overhead here',
    crossStation: 'No line passes over another in a station or on its platform tiles',
    threeLines: 'Two lines cross on a tile, never three: cross them one tile apart',
    bridgeStatus: (cost: string, tiles: number, above: number) =>
      `${cost}   ${tiles} tiles, ${above} of them above`,
    tunnelStatus: (cost: string, tiles: number, below: number) =>
      `${cost}   ${tiles} tiles, ${below} of them below`,
    bridgeHover: (min: number) =>
      `Drag to lay a bridge: at least ${min} tiles, a ramp at each end (B: tunnel)`,
    tunnelHover: (min: number) =>
      `Drag to lay a tunnel: at least ${min} tiles, a ramp at each end (B: ground)`,
    bridgeRemove: (refund: string, tiles: number) =>
      `Remove the whole bridge (${tiles} tiles): ${refund} back`,
    tunnelRemove: (refund: string, tiles: number) =>
      `Remove the whole tunnel (${tiles} tiles): ${refund} back`,
    bridgeSelected: (line: string, tiles: number) => `${line} bridge of ${tiles} tiles`,
    tunnelSelected: (line: string, tiles: number) => `${line} tunnel of ${tiles} tiles`,
    autoBridges: (n: number) => (n === 1 ? 'A bridge is put in' : `${n} bridges are put in`),
    autoTunnels: (n: number) => (n === 1 ? 'A tunnel is put in' : `${n} tunnels are put in`),
    tunnelInstead: 'B: tunnel instead',
    bridgeWhole: 'B: all of it as a bridge',
    boreShort: (n: number) =>
      `Too short to go below: ${n} more ${n === 1 ? 'tile' : 'tiles'} needed`,
    bridgeShort: (n: number) =>
      `Too short for a bridge: ${n} more ${n === 1 ? 'tile' : 'tiles'} needed`,
    rampRoom: (n: number) => `No room for the ramp: ${n} more ${n === 1 ? 'tile' : 'tiles'} needed`,
    boreShape: 'A stretch runs from one straight ramp to the other, without crossing itself',
    boreRampRock: 'No ramp stands on rock',
    underBridge: 'No room under the bridge here',
    boreThird: 'At most two bridges go above each other',
    levelsNeeded: (need: number, most: number) => `${need} levels needed, ${most} is the most`,
    tooTall: (name: string) => `${name} is too tall for a bridge to pass over`,
    bridgeStation: 'A bridge cannot pass over a station or its platform tiles',
    bridgeCutting: 'A bridge cannot pass over a tunnel cutting',
    poleBridge: 'A power pole with wires stands in the way of the bridge',
    rampThere: 'A ramp of another bridge or tunnel stands here',
    stationThere: 'A station stands here',
    boreEnds: 'Both ends of a bridge stand on the same level',
    boreRampNeeds: (why: string, n: number) =>
      `${why} (${n} more ${n === 1 ? 'tile' : 'tiles'} of ramp needed)`,
    boreRampWater: 'A ramp starts on dry land',
    boreRampLevel: 'A ramp needs level ground',
    boreRampInWay: (why: string) => `The ramp comes up here. ${why}`,
    boreRamp: 'The ramp of a bridge or a tunnel: nothing else goes here',
    boreCross: 'There is one level below: two lines cannot cross there',
    boreHere: 'A line runs below this tile',
    boreTrain: 'A train is on this bridge or in this tunnel',
    /** a piece of tube laid over another tube line */
    tubeAcross: 'Cross a tube with a crossing piece, or drag across it',
    /** a line laid through a depot of another gauge, or through its walls */
    depotThrough: "Only a depot's own track runs through it, from gate to gate",
    tubeNoWire: 'The tube carries its own current: it takes no wire',
    /** Maglev or Hyperloop track tried with the Drill on */
    drillLine: 'The Drill lays Narrow Gauge, Branch, Main and Trunk Line',
    /** Raise or Lower over ground that stays where it is */
    groundStays: 'Nothing moves here',
    /** how many tiles of the action refuse; `reason` is the first one's, the others may differ */
    groundRefused: (tiles: number, reason: string) =>
      tiles === 1
        ? `1 tile cannot move: ${reason}`
        : `${tiles} tiles cannot move, the first: ${reason}`,
    notLevel: 'Needs level ground: only straight track can climb a slope',
    notSmooth:
      'Curves and switches need smooth ground: only straights and crossings climb a slope, unless bridge platforms support every tile of the piece',
    deckLevels:
      'A supported piece must meet its rails at one level, no lower than the ground under it',
    trackInWay: 'Track in the way: remove it first',
    needWaterside: 'Must stand next to water',
    needTerrain: (t: string) => `Must stand on ${t}`,
    sameSupply: 'Already electrified this way',
    gaugeBreak: 'Narrow Gauge does not join the standard lines: cross them with a crossing piece',
    narrowLocked: 'Narrow gauge is not unlocked yet',
    /** a dragged run meets a curve or a switch: no crossing piece meets a line at an angle */
    crossAngle: 'Lines cross only at right angles',
    crossBridge: 'No crossing on a bridge: lines cross off the water',
    /** a dragged line turns where it would have to cross another network's line */
    crossCurve: 'A curve cannot cross a line: cross it on a straight',
    /** why a line stops, and the tile it stops at */
    atTile: (why: string, x: number, y: number) => `${why} (tile ${x}, ${y})`,
    /** a straight over the very crossing or straight it would lay */
    standsAlready: 'Already laid here',
    /** a dragged run meets a line of a class it has no crossing piece with */
    crossApart: (run: string, line: string) =>
      `${run} track cannot cross ${line} track: it needs a bridge or an underpass`,
    /** crossings a dragged run lays by itself where it meets a line at right angles */
    autoCrossings: (n: number) =>
      `+${n} crossing${n === 1 ? '' : 's'}, laid automatically, turned to the line`,
    reclassCost: (what: string, cost: string) => `${what}: ${cost}`,
    reclassFree: (what: string) => `${what}: free`,
    reclassIdle: (what: string) => `${what}: click a piece or drag along the line`,
    reclassSize: (line: string, need: number, n: number) =>
      `${line} curves and switches are ${need}×${need}, this one is ${n}×${n}: lay it again with Track`,
    /** a line heavier than a bridge carries, laid or converted on its platform; `needs` are the bridges that carry it */
    bridgeLine: (line: string, bridge: string, needs: readonly string[]) =>
      `The ${bridge} cannot carry the ${line}${needs.length ? `: it needs the ${needs.join(' or ')}` : ''}`,
    reclassLeft: (what: string, n: number) =>
      `${what}: ${n === 1 ? 'one piece' : `${n} pieces`} left as ${n === 1 ? 'it was' : 'they were'} (red)`,
    reclass: {
      separate: 'Only Branch, Main and Trunk Line convert into each other',
      size: 'This curve or switch is too small or too big for that line: lay it again',
      noLine: 'No line to convert to that way',
      nothing: 'Nothing to convert here',
      stretch: 'A bridge or a tunnel keeps its line: take it down and build it anew',
    } as Record<string, string>,
    /** the Repair tool: its line over the bar, and why a click mends nothing */
    repairCost: (cost: string) => `Repair: ${cost}`,
    repairIdle: 'Repair: click a piece or drag along the line',
    repairNothing: 'Nothing to repair here',
    repairNoStore: (missing: string) => `No store holds ${missing}`,
    bridgeOnWater: 'Bridges only span water',
    /** a level piece laid where a ramp to a raised bridge climbs */
    onRamp: 'Curves, switches and crossings stay level: a ramp to a raised bridge climbs here',
    /** why a bridge stays at its height (`Builder.checkRaise`) */
    raise: {
      none: 'No bridge here',
      highest: 'This bridge stands at the greatest height',
      lowest: 'This bridge stands at its lowest',
      roadOnRaised: 'A road stays at the height of its banks: lower this bridge first',
      road: 'A road stays at the height of its banks: this bridge cannot rise',
      station: 'A station stands on this bridge: it cannot rise',
      ramp: 'A curve, switch or crossing in the way must stay level: no ramp can reach this height',
      train: 'A train is on this bridge or its ramps',
    },
    occupied: 'Tile occupied',
    landmark: 'A landmark stands here',
    funds: 'Not enough funds',
    tierLocked: (t: number) => `Requires the ${ageLabel(t)}`,
    supplyLocked: "Not part of this game's production chain",
    notInGame: 'Not in the game yet',
    recipeLevel: (level: number) => `Needs level ${level}`,
    noRecipe: 'This building has no such recipe',
    worksGone: 'That building is no longer there',
    needDeposit: (k: string) => `Needs ${article(k)} ${k} deposit on the tile`,
    /**
     * Why nothing can be built on a terrain (`unbuildable` in src/sim/build.ts), by
     * `TERRAIN_NAMES`: one line per terrain, as the article differs.
     */
    nothingOn: {
      water: 'Nothing can be built on water.',
      rock: 'Nothing can be built on rock.',
      mountain: 'Nothing can be built on a mountain.',
      ice: 'Nothing can be built on ice.',
    },
    /**
     * A station with `standOn` tried on other ground, by `StationDef.id`: one line per station,
     * as its name and the ground it takes differ. One without a line here says `needGround`.
     */
    standOn: { pump: 'A water pump goes only on grass or forest.' } as Record<string, string>,
    /** a station with `standOn` and no line of its own there, tried on other ground */
    needGround: (grounds: readonly string[]) => `Must stand on ${grounds.join(' or ')}`,
    /**
     * A station that `needsWater` tried with no water on any of its four sides, by
     * `StationDef.id`. One without a line here says `needWaterside`.
     */
    besideWater: {
      pump: 'A water pump needs water right beside it.',
      harbour: 'A harbour needs open water behind it, three tiles deep, for its jetty and boats.',
    } as Record<string, string>,
    /** a harbour tried where a bridge or another harbour's jetty lies in the way of its own */
    jettyTaken: 'Something is in the way of the jetty',
    needTrack: 'Must touch track',
    /** a water tower, a coaling stage or a Fuel Pump turned away from the track beside it */
    facesTrack: 'Its front must face the track',
    depotLocked: (n: number) => `Next depot unlocks at ${n} owned chunks`,
    townTooClose: (d: number) => `Town stations keep ${d} tiles apart`,
    needTrackHere: 'Signals stand on track',
    /** a road tried on a tile that has one (src/sim/roads.ts) */
    roadHere: 'There is a road here already',
    /**
     * a road tried on a tile of a station, a works, a house or a service stop: a road meets a
     * building only at its street door, from the tile outside it (#408). A bridge platform is no
     * such building: it carries a road where it carries no rail (`bridgeCarriesRail`)
     */
    roadOnBuilding: 'A road goes round a building and meets it only at its door',
    /** a station, a works, a house or a service stop tried on a tile that holds a road (#408) */
    roadInWay: 'A road is in the way: remove it first',
    /** a road tried on a bridge platform that carries rail: a platform holds rail or a road (#493) */
    bridgeCarriesRail: 'This bridge carries rail: remove the track to lay a road on it',
    /** rail tried on a bridge platform that carries a road (#493) */
    bridgeCarriesRoad: 'This bridge carries a road: remove the road to lay track on it',
    /** the road tool over a bridge platform that takes a road: a road goes on the bridge (#495) */
    roadOnBridge: 'A road on the bridge',
    /**
     * A road and track on one tile make a level crossing: the road crosses a plain straight of
     * a line with level crossings at right angles (src/sim/roads.ts), whichever of the two is laid
     * second.
     */
    crossingStraight: 'A road crosses only plain straight track: no curve, switch or crossing',
    crossingLine: 'No level crossings on this line',
    crossingAlong: 'A road crosses track at right angles, never along it',
    /** the road tool's drag (#328): how many tiles its release lays, and `cost` (`fmtCost`) */
    roadLine: (tiles: number, cost: string) =>
      `${tiles} road ${tiles === 1 ? 'tile' : 'tiles'}: ${cost}`,
    /** the road tool's drag: how many of its tiles are not laid, and each reason once */
    roadNotLaid: (tiles: number, reasons: readonly string[]) =>
      `${tiles} ${tiles === 1 ? 'tile' : 'tiles'} not laid: ${reasons.join(' · ')}`,
    needResources: (m: string) => `Need ${m}`,
    /** building: no store within the reach holds the cost; `missing` is the nearest one's shortfall */
    noStoreInReach: (range: number, missing: string) =>
      `No store within ${range} tiles holds ${missing}`,
    /** building with a global stock: it lacks `missing` (`Builder.affordable`) */
    noStock: (missing: string) => `Not enough in the global stock: ${missing}`,
    /** the build card: the store that pays for the work on the hovered tile (`Builder.payerAt`) */
    paidFrom: (label: string) => `Paid from ${label}`,
    replace: (what: string, net: string) => `Replace ${what}: net ${net}`,
    levelOpens: (level: number, age: string) => `Level ${level} opens in the ${age}`,
    upgradingNow: 'Already being upgraded',
    cost: (v: string) => `Cost ${v}`,
    refund: (v: string) => `Refund ${v}`,
    free: 'free',
    rotate: 'R: rotate',
    /** a curve, switch or crossing was laid with no track beside it */
    pieceAlone: 'Laid, but it touches no track yet: join it to a line with a straight piece',
    /** a switch was laid beside a line that runs closer than its turn is wide */
    switchWaits:
      'Its branch ends half way to the line beside it: lay a switch there that faces this one and the two join',
    dragHint: 'drag to lay a line, or click two tiles for a route',
    /** the Bridge tool over a free tile, and over a bridge it can raise */
    bridgeDragHint: (tracks: number) =>
      `drag from bank to bank: ${tracks} track${tracks === 1 ? '' : 's'} · R: more tracks`,
    /** a drag of the Bridge tool: what it lays, and the key that adds a track beside it */
    bridgeRun: (tiles: number, tracks: number) =>
      `${tiles} bridge tile${tiles === 1 ? '' : 's'}, ${tracks} track${tracks === 1 ? '' : 's'}`,
    bridgeLanes: 'R: more tracks side by side',
    /** the Bridge tool with a stronger bridge in hand over one that stands */
    rebuildHint: (bridge: string, cost: string) =>
      `Click: rebuild the whole bridge as ${bridge} · ${cost}   Shift+click: raise it`,
    raiseHint: (cost: string) => `Shift+click: raise this bridge one height · ${cost}`,
    raiseFree: 'Shift+click: raise this bridge one height',
    lowerHint: 'Right-click: lower it one height',
    /** a dragged run's straights, its crossings and curves told apart */
    runPieces: (n: number, kind: string) => `${n} x ${kind}`,
    runCurves: (n: number) => `+${n} curve${n === 1 ? '' : 's'}`,
    /** while a drag turns: R swaps which leg runs first */
    dragTurn: 'R: turn at the other corner',
    /** a dragged line: its total, and what to do with it (`BuildController.updateLineDrag`) */
    lineTotal: (pieces: string, total: string) => `${pieces}: ${total}`,
    lineEscape: 'Esc: cancel the line',
    /** a route with two clicks (`BuildController.showRoute`) */
    routeGoal: 'Click to lay the route',
    routeEscape: 'Esc: cancel the route',
    routeNone: 'No route there',
    routeNoTunnel: 'No tunnel there without moving the ground: use the Drill',
    routeTunnels: (n: number) => `+${n} tunnel tile${n === 1 ? '' : 's'}`,
    routeClimbs: (n: number) => `${n} on a slope`,
    routeTunnelFailed: 'The tunnel is dug, but its rail could not be laid',
    routeBridges: (n: number) => `+${n} bridge tile${n === 1 ? '' : 's'}`,
    /** why the planner cannot make a line of the path the cursor took (`PlanRefusal`) */
    lineRefused: {
      empty: 'No line to lay',
      notAdjacent: 'The line must run tile to tile',
      revisit: 'The line may not cross itself',
      noCurves: 'This track has no curves: lay it straight',
      tooTight: 'The turn is too tight for this track: run straight a little longer',
    },
  },
  toolbar: {
    /** the categories of the build bar */
    track: 'Track',
    buildings: 'Buildings',
    /** the third category also holds the track and ground tools; it is named for what a player looks for in it */
    tools: 'Signals',
    works: 'Works',
    /** the types of Buildings */
    stations: 'Stations',
    town: 'Town',
    services: 'Fuel',
    /** the types of Tools */
    trackTools: 'Track',
    electrification: 'Electrification',
    ground: 'Ground',
    /** the types of Works */
    rawMaterials: 'Raw materials',
    processing: 'Processing',
    power: 'Power',
    demolish: 'Demolish',
    /**
     * What comes back is `rules.refundRate` of the listed cost (`Builder.refund`), so neither what a
     * level, a dear tile or a repeat added nor anything in the level editor, where `percent` is null.
     * `all`: Salvaged Rail is researched.
     */
    demolishTip: (percent: number | null, all = false) =>
      percent === null
        ? 'Click what you built to take it down.'
        : `Click what you built to take it down. ${percent}% of its listed cost comes back${all ? ', all of it for track' : ''}.`,
    /** the line over the bar while Demolish is on */
    demolishOn: (percent: number | null, all = false) =>
      percent === null
        ? 'Demolish: click what you built · X or Esc: stop'
        : `Demolish: click what you built · ${percent}% of its listed cost comes back${all ? ', all of it for track' : ''} · X or Esc: stop`,
    demolishKeys: 'X · Right-click or Delete removes with any tool',
    repair: 'Repair',
    /** hand repair is instant and dearer than a maintenance train; any store pays, however far */
    repairTip:
      'Click track, or drag along it, to mend it at once. Dearer than a maintenance train; the nearest store that holds the price pays, however far.',
    upgrade: 'Upgrade',
    downgrade: 'Downgrade',
    upgradeHint: 'Raises track one line: Branch to Main, Main to Trunk. Costs the difference.',
    downgradeHint: 'Lowers track one line: Trunk to Main, Main to Branch. Free.',
    /** Upgrade's cost line: the price depends on the piece */
    upgradeCost: 'the difference',
    raise: 'Raise',
    lower: 'Lower',
    raiseHint:
      'Raises the ground one level a tile, and the tiles around it as far as the slope needs. Every tile that moves costs money.',
    lowerHint:
      'Lowers the ground one level a tile, and the tiles around it as far as the slope needs. Every tile that moves costs money. Stone brought down to sea level turns to grass.',
    /** Raise and Lower's cost line: the price depends on how far the slope spreads */
    groundCost: 'per tile and level',
    drill: 'Drill',
    /** the three ways of a line's straight, and Demolish's switch for what runs below */
    wayGround: 'Ground',
    wayBridge: 'Bridge',
    wayTunnel: 'Tunnel',
    wayGroundTip: 'On the ground; a bridge is put in where the line may not cross another (B)',
    wayBridgeTip: 'Over everything: drag to lay a bridge with a ramp at each end (B)',
    wayTunnelTip: 'Under the ground and water: drag to lay a line with a ramp at each end (B)',
    wayDemolishTip: 'Take a tunnel by any of its tiles (B)',
    drillHint:
      'Digs rooms into a mountain on the floor chosen with [ and ], and turns every mountain to glass while it is on. Its Ramp mode digs a way between floors. Track tools then lay on dug tiles and in cuttings. Portals make themselves where a line comes out.',
    /** the Drill's cost line: the ghost over the map has the sum */
    drillCost: 'per tile',
    /** the Drill's floor, shown 0 to 3 as the refusals name it (`n` is 0-based, 0 at the ground's foot); [ and ] change it */
    drillFloor: (n: number) => `Floor ${n}`,
    drillFloorLower: 'Lower floor',
    drillFloorRaise: 'Raise floor',
    /** the Drill's two modes: digging rooms, and digging a ramp between floors */
    drillRooms: 'Rooms',
    drillRamp: 'Ramp',
    drillRoomsTip: 'Dig rooms on the chosen floor',
    drillRampTip: 'Dig a ramp from a room to the floor above or below',
    /** beside the Drill's modes while Ramp is on */
    drillRampHint:
      'Press on a room and drag along the way the ramp runs: it climbs a floor. Hold Shift to go down a floor instead.',
    select: 'Select',
    /** the toolbar category of roads, and the road tool in it (#328) */
    roads: 'Roads',
    road: 'Road',
    roadDesc:
      'Walkers prefer roads and go faster along them. A street door near a road is joined to it for free. Drag to lay a stretch of road.',
    cycleHint: '1–9 item · Shift+Q / E category · Tab next · R turn · Esc close',
    typeHint: 'Tab next · R turn · Esc close',
    /** the last line of a tooltip of the bar */
    keyHint: (key: string) => `Key ${key}`,
    typeKeys: 'Q / E',
    prevType: 'Previous type',
    nextType: 'Next type',
    typeStep: 'Steps through the types of this category; locked ones are skipped.',
    /** the headings of the build card */
    secCost: 'Cost',
    /** at the foot of a tool card whose text goes on below the edge */
    cardMore: 'More below: scroll',
    secMakes: 'Makes',
    /** above a recipe the works can be switched to */
    secAlso: 'Or switch to',
    fromLevel: (level: number) => `from level ${level}`,
    secWhere: 'Where it goes',
    secRun: 'The stretch you are laying',
    /** `BuildingDef.perWeek` counts runs of the recipe, not units of its output */
    batches: (n: number) => `${n} batches a week`,
    runSize: (tiles: number, curves: number) =>
      `${tiles} tile${tiles === 1 ? '' : 's'} · ${curves} curve${curves === 1 ? '' : 's'}`,
    /** the foot of the build card */
    foot: {
      run: 'Drag: lay a stretch, with a curve where it turns',
      drag: 'Drag: lay a stretch',
      /** Upgrade and Downgrade lay nothing: they work on track that stands */
      reclass: 'Click: one piece · Drag: along the line',
      ground: 'Click: one tile · Drag: along a line',
      /** the whole of a Drill drag is dug at once, when the button comes up */
      dig: 'Drag: dig a line, with one turn · Shift+drag: dig a whole room',
      click: 'Click: place',
      paint: 'Drag: paint',
      turn: 'R: turn',
      cancel: 'Right-click: remove or cancel',
    },
    bridges: 'Bridges over water',
    /** `carries` is `bridgeCarried` (src/ui/ruleText.ts) */
    bridgeDesc: (capacity: number, carries: string, flavor: string) =>
      `${capacity} t capacity. Carries ${carries}. Its track lies on the level over the water. ${flavor}`,
    place: {
      track: '✓ grass · forest · sand · hill\n✗ rock\nwater → bridge',
      tube: '✓ grass · forest · sand · hill · water\n✓ over track, roads, wires and tubes\n✗ rock, buildings\nB: Bridge or Tunnel, with 6 flat dry tiles of ramp at each end',
      guideway:
        '✓ grass · forest · sand · hill · water\n✓ over track, roads and guideways\n✗ rock\nB: Bridge or Tunnel, with 8 flat dry tiles of ramp at each end',
      bridge: 'Only on a water tile, joining track on both banks.',
      bridgePlatform:
        'A Bridge over water, a Viaduct on land or once raised. Drag from bank to bank to lay it with its rail; R lays up to 4 tracks side by side. Shift+click a bridge to raise it, right-click to lower it. Laid over a weaker bridge it rebuilds it.',
      station: '✓ grass · forest · sand · level hill\n+ track on one side → platform',
      /**
       * A station held to its own ground (`standOn`, `needsWater`), by `StationDef.id`; one
       * without a line here says `station`.
       */
      stationOn: {
        pump: '✓ grass · forest, beside water\n+ track on one side → platform',
        harbour:
          '✓ shore, 3 tiles of open water behind\n+ track on another side → platform\nR → other sides',
      } as Record<string, string>,
      depot: '2×2 free tiles\n4 gates on two sides ← track · R turns\n9 chunks bought → +1 depot',
      town: '✓ grass · forest · sand · level hill\n+ track on one side\n25 tiles or more from any other Townhouse',
      onTrack: '✓ on track · R turns',
      service: (r: number) => `✓ free tile\n≤ ${r} tiles from its stations`,
      /** a water tower, a coaling stage or a Fuel Pump (`facesTrack`) */
      facing: (r: number) =>
        `✓ free tile beside track, front to the rails\nR → other sides\n≤ ${r} tiles: stations draw on it too`,
      powerLine:
        'On track or any free tile. Poles link within 2 tiles of each other and of a Power Plant; rails within 1 tile of a live pole are powered. Once a Battery stands, only the wires in a Battery’s reach are.',
      building: '✓ grass · forest · sand · level hill',
      works: '✓ grass · forest · sand · level hill\n↔ nearest store · no track needed',
      laboratory: (reach: number) =>
        `✓ grass · forest · sand · level hill, beside a station\n≤ ${reach} tiles: takes what trains unload there`,
      deposit: (k: string) =>
        `✓ ${k} deposit, marked on the map\n↔ nearest store · no track needed`,
      plant:
        '✓ grass · forest · sand · level hill\n→ Power Line poles or pylons → Battery → rails, houses\nno Battery yet: poles beside the rails are enough',
      pylon:
        '✓ grass · forest · sand · level hill; not on track or road\n≤ 8 tiles: another pylon · ≤ 4: Power Plant, Battery\ndrag → a whole line',
      reclass:
        'Click a piece or drag along the line. A piece that does not fit stays as it was, shown in red.',
      ground:
        'On land with nothing built on it and no deposit, from sea level up to level 16. Water cannot be moved, and ground over a tunnel stays above its roof.',
      drill:
        'Into ground with nothing on it, from the Diesel Age on, for every line but Maglev and Hyperloop. Not touching water, and not on the edge of the map.',
      road: 'On grass, forest, sand or hill, never on a building: it meets one at its street door. Crosses plain straight Narrow Gauge, Branch or Main Line track at right angles, as a level crossing; never Trunk Line.',
    },
    trackDesc: {
      straight_branch: 'Branch Line straight. Drag to lay a stretch of track.',
      curve_branch:
        'Two by two tiles, radius one and a half: room for long trains to turn. The inner corner tile is blocked. R rotates.',
      switch_branch:
        'Two by two tiles: one line splits into two. Lay a straight beside its far end and the branch bends into a parallel track. R rotates through both handings.',
      switch3_branch:
        'Three by two tiles: a Branch Line splits three ways, a branch to each side of the straight. R rotates.',
      crossing_branch_branch: 'Two Branch Lines cross without connecting.',
      bridge_branch: 'Spans one tile of water. Only on water.',
      straight_narrow:
        'Narrow Gauge straight. Only narrow trains run on it. Drag to lay a stretch of track.',
      curve_narrow: 'Narrow Gauge quarter turn on one tile: for tight spaces. R rotates.',
      switch_narrow: 'Narrow Gauge switch on one tile. R rotates through both handings.',
      switch3_narrow:
        'Narrow Gauge three-way switch on one tile: one line splits three ways. R rotates.',
      crossing_narrow_narrow: 'Two Narrow Gauge lines cross at grade.',
      crossing_narrow_branch:
        'A Narrow Gauge line crosses a Branch Line at grade without joining it. R swaps which line runs which way.',
      straight_main:
        'Main Line straight: concrete sleepers on a wide bed, for Destroyers and smaller. Joins Branch and Trunk Line directly. Drag to lay a stretch of track.',
      curve_main:
        'Three by three tiles, radius two and a half: long trains take it faster. The inner tiles are blocked. R rotates.',
      switch_main:
        'Three by three tiles: a Main Line splits into two. Lay a straight beside its far end and the branch bends into a parallel track. R rotates through both handings.',
      switch3_main:
        'Five by three tiles: a Main Line splits three ways, a branch to each side of the straight. R rotates.',
      crossing_main_main: 'Two Main Lines cross without connecting.',
      crossing_branch_main:
        'A Branch Line crosses a Main Line without connecting. R swaps which line runs which way.',
      straight_trunk:
        'Trunk Line straight: heavy rail on wide concrete sleepers and dark basalt, for every class. Joins Branch and Main Line directly. Drag to lay a stretch of track.',
      curve_trunk:
        'Four by four tiles, radius three and a half: room for the longest trains. The inner tiles are blocked. R rotates.',
      switch_trunk:
        'Four by four tiles: a Trunk Line splits into two. Lay a straight beside its far end and the branch bends into a parallel track. R rotates through both handings.',
      switch3_trunk:
        'Seven by four tiles: a Trunk Line splits three ways, a branch to each side of the straight. R rotates.',
      straight_maglev:
        'Maglev Guideway straight, for maglev sets only. It needs no wire. It goes over railways, roads and other guideways by itself, and stands in water without a bridge. Drag to lay a stretch of guideway.',
      curve_maglev:
        'Five by five tiles of level ground, radius four and a half: a curve the maglev takes at speed. The inner tiles are blocked. R rotates.',
      switch_maglev:
        'Maglev switch, five by five tiles: the guideway splits into two. R rotates through both handings.',
      crossing_maglev_maglev:
        'One guideway rises over another: it needs six straight tiles on each side, or its end. Neither train waits. R swaps which one is above.',
      crossing_maglev_narrow:
        'Maglev Guideway rises over a Narrow Gauge line: it needs six straight tiles on each side, or its end. Neither train waits. R swaps which line runs which way.',
      crossing_maglev_branch:
        'Maglev Guideway rises over a Branch Line: it needs six straight tiles on each side, or its end. Neither train waits. R swaps which line runs which way.',
      crossing_maglev_main:
        'Maglev Guideway rises over a Main Line: it needs six straight tiles on each side, or its end. Neither train waits. R swaps which line runs which way.',
      crossing_maglev_trunk:
        'Maglev Guideway rises over a Trunk Line: it needs six straight tiles on each side, or its end. Neither train waits. R swaps which line runs which way.',
      switch3_maglev:
        'Maglev three-way switch: one guideway splits three ways, a branch to each side of the straight. R rotates.',
      crossing_trunk_trunk: 'Two Trunk Lines cross without connecting.',
      straight_hyperloop:
        'Hyperloop Tube on high pylons, for pods only. It runs straight: no curve, no switch. It passes over water without a bridge, over roads, wires and other lines. A live tube joining two Stations at least 40 tiles apart gives each three times the passengers. Drag to lay a stretch of tube.',
      crossing_hyperloop_narrow:
        'The tube passes over a Narrow Gauge line on its pylons. Neither waits for the other. R swaps which line runs which way.',
      crossing_hyperloop_branch:
        'The tube passes over a Branch Line on its pylons. Neither waits for the other. R swaps which line runs which way.',
      crossing_hyperloop_main:
        'The tube passes over a Main Line on its pylons. Neither waits for the other. R swaps which line runs which way.',
      crossing_hyperloop_trunk:
        'The tube passes over a Trunk Line on its pylons. Neither waits for the other. R swaps which line runs which way.',
      crossing_hyperloop_maglev:
        'The tube passes over a Maglev Guideway on its pylons. Neither waits for the other. R swaps which line runs which way.',
      crossing_hyperloop_hyperloop:
        'One tube rises over another: it needs five straight tiles on each side, or its end. Neither pod waits. R swaps which one is above.',
      crossing_branch_trunk:
        'A Branch Line crosses a Trunk Line without connecting. R swaps which line runs which way.',
      crossing_main_trunk:
        'A Main Line crosses a Trunk Line without connecting. R swaps which line runs which way.',
    } as Record<string, string>,
    trackClass: {
      narrow: 'Narrow Gauge',
      branch: 'Branch Line',
      main: 'Main Line',
      trunk: 'Trunk Line',
      maglev: 'Maglev Guideway',
      hyperloop: 'Hyperloop Tube',
    } as Record<string, string>,
    supply: {
      third_rail: 'Third rail',
      catenary: 'Catenary',
      hv_catenary: 'HV catenary',
    } as Record<string, string>,
    supplyDesc: {
      third_rail:
        'A live rail beside the track. Cheap, no masts, slow: contact-shoe stock only. Drag along track.',
      catenary:
        'Mast and wire per tile. The standard pantograph supply; high-speed sets run under it at the standard ceiling. Drag along track.',
      hv_catenary:
        'Heavier masts and wire for high-speed pantographs. Standard electrics cannot draw from it unless multi-system. Drag along track.',
    } as Record<string, string>,
    placeSupply: 'On track within six tiles of a powered battery to be live. R does nothing here.',
  },
  building: {
    title: (name: string, level: number) => `${name} · Level ${level}`,
    recipe: 'Recipe',
    /** the picker of a works with more than one recipe; its amounts are a week's */
    recipesHead: (level: number) => `Recipes, a week at level ${level}`,
    inUse: 'Running',
    use: 'Switch',
    recipeFrom: (level: number) => (level > 1 ? `From level ${level}` : 'Or'),
    recipeOpens: (level: number, recipe: string) => `Level ${level} opens: ${recipe}`,
    feedsGrid: 'Its power goes into the power lines.',
    rate: 'Current rate',
    maxRate: 'Full rate',
    status: 'Status',
    progress: 'Batch progress',
    crew: 'Crew',
    made: 'Produced so far',
    inStock: (n: string) => `${n} in store`,
    running: 'Running',
    full: 'Stopped: store full',
    goal: 'Waiting: the store keeps this material for your next train',
    starved: (n: string) => `Waiting for ${n}`,
    /**
     * The same status for the works tooltip, which shows the resource as an icon with its name
     * (`{res}`). Keep the two worded alike; a test holds them together.
     */
    waiting: 'Waiting for {res}',
    /** shown where the input a works waits for cannot be named */
    unknownInput: '?',
    or: 'or',
    /** a span by where it stands: a Bridge over water at height 0, else a Viaduct */
    bridgeName: (material: 'wood' | 'stone', viaduct: boolean) =>
      `${material === 'wood' ? 'Wooden' : 'Stone'} ${viaduct ? 'Viaduct' : 'Bridge'}`,
    deckHeight: 'Height',
    bridgeCapacity: 'Bridge capacity',
    /** the lines a bridge platform carries (`bridgeCarried`) */
    bridgeCarries: 'Carries',
    bridgeAll: 'every line',
    /** how many platforms the upgrade of a bridge strengthens at once */
    bridgeWhole: (n: number) => `The upgrade strengthens the whole bridge: ${n} tiles`,
    bridgeSome: (yes: string, no: string) => `${yes}; not ${no}`,
    /** `slowPct` is `BRIDGE_SLOW_FACTOR` in src/sim/bridges.ts as a percent (`bridgeLimit`) */
    bridgeLimit: (capacity: number, slowAbove: number, slowPct: number) =>
      `${capacity} t · ${slowPct}% speed above ${slowAbove} t`,
    /** the same with Braced Bridges researched: nothing slows down */
    bridgeFull: (capacity: number) => `${capacity} t · full speed`,
    /** the works tooltip's recipe line, each side a list of amounts and resources */
    recipeLine: '{input} → {output}',
    recipeAlt: '{input} (or {alt}) → {output}',
    bridgeHint:
      'Connected straight rails form a continuous span, and the weakest platform sets the route limit: an upgrade strengthens the whole bridge. Click it with a stronger bridge in hand to rebuild it, Shift+click to raise it.',
  },
  upgrade: {
    /**
     * `hours` is rounded up to a whole hour; with none left the time is not shown. An empty `cost`
     * (nothing to pay) is left out the same way.
     */
    button: (level: number, cost: string, hours: number) =>
      `Upgrade to level ${level}${cost ? ` · ${cost}` : ''}${hours > 0 ? ` · ${Math.ceil(hours)} h` : ''}`,
    /** Rounded up and never "0 h left": an upgrade still running has at least an hour to go. */
    running: (level: number, hours: number) =>
      `Upgrading to level ${level} · ${Math.max(1, Math.ceil(hours))} h left`,
    closed: 'Closed while it is upgraded',
    /** a construction site, in place of the hours: the units of material still to come */
    site: (units: number) => `Under construction · ${Math.ceil(units)} units of material to come`,
    done: (name: string, level: number) => `${name} is now level ${level}`,
    /** the same, with what the station gained: the parts are `gainStorage` and `gainOutput`, joined by a comma */
    doneGain: (name: string, level: number, gains: string) =>
      `${name} is now level ${level}: ${gains}`,
    gainStorage: (a: number, b: number) => `storage ${a} → ${b}`,
    gainOutput: (a: number, b: number) => `${a} → ${b} a week`,
  },
  notice: {
    more: (n: number) => `+${n} more`,
    outOfFuel: (n: string) => `${n}: out of fuel or water`,
    noRods: (n: string) => `${n}: no fuel rods`,
    noPower: (n: string) => `${n}: no power on this line`,
    overweight: (n: string) => `${n}: too heavy for its engines`,
    noRoute: (n: string) => `${n}: no route to its next stop`,
    noRouteTo: (n: string, stop: string) => `${n}: no route to ${stop}`,
    /** the button of the toast that says a train lost its route: it leads to the train */
    showTrain: 'Show',
    stuck: (n: string, sec: number) => `${n}: has not moved for ${sec} s`,
    ecoMode: (n: string) => `${n}: low on fuel, crawling to save it`,
    held: (n: string) => `${n}: held by traffic`,
    /** trains that block each other on a line with no passing loop, and what to build (`Fleet.jamGroups`) */
    jam: (names: string[], recall: string | null) =>
      `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} block each other on a single line. ${recall ? `At once: recall ${recall} to the depot and the others go on (cargo aboard is sold). ` : ''}Lasting fix: build a passing loop on the line: a track beside it with a switch at each end. A dead-end siding does not let them pass.`,
    /** the toast of a jam: short, the notice has the rest */
    jamToast: (names: string[], recall: string | null) =>
      `${names.join(' and ')} block each other on a single line.${recall ? ` Recall ${recall} to free it.` : ''}`,
    /** the button that asks to recall a train of a jam */
    recallTrain: (n: string) => `Recall ${n}`,
    junction: (level: string, x: number, y: number, trains: number, wait: number) =>
      `${level} junction at ${x},${y}: ${trains} trains, ${wait} s lost`,
    junctionLevel: {
      info: 'Busy',
      minor: 'Congested',
      major: 'Jammed',
      critical: 'Gridlocked',
    } as Record<string, string>,
    orphaned: (n: string) => `${n}: no platform track`,
    unwired: (n: string) => `${n}: no power line connected`,
    starved: (n: string, r: string) => `${n}: waiting for ${r}`,
    noStore: (n: string, range: number) => `${n}: no store within ${range} tiles`,
    full: (n: string) => `${n}: store full, output stopped`,
    storeFull: (n: string, goods: string) => `${n}: store full of ${goods}`,
    contractFailed: (n: string) => `Contract failed: ${n}`,
    contractDone: (n: string) => `Contract completed: ${n}`,
    contractAtRisk: (n: string) => `Contract running out of time: ${n}`,
    /** money under `rules.lowMoneyWarn` */
    lowMoney:
      'Money is running low, and at 0 the game is over. Sell goods at the Market or wait for a contract payout.',
    contractOffered: (n: string) => `New contract offered: ${n}`,
    /** the same, with what a missed deadline costs; or what it would do when the money cannot cover it */
    contractOfferedFine: (n: string, fine: string) =>
      `New contract offered: ${n}. Fine if missed: ${fine}`,
    contractOfferedRisk: (n: string, fine: string) =>
      `New contract offered: ${n}. Missing its deadline would end the game: you cannot cover the ${fine} fine`,
    arrived: (train: string, station: string) => `${train} arrived at ${station}`,
    contractNoTrain: (n: string) => `No train can work "${n}": wrong wagons, no rails or no range`,
    /** no free train for a contract because the trains that could take it are held in a jam */
    contractTrainsJammed: (n: string) =>
      `No free train for "${n}": the trains that could take it are jammed on a single line. Build a passing loop so they can pass`,
    /** no train for a contract: the one that had it gave it back, its wagons full of another cargo */
    contractTrainFull: (n: string, held: string) =>
      `No free train for "${n}": its train has its wagons full of ${held}. Once they are emptied it takes the contract up again`,
    famine: 'Crews are out of food',
    trackWearing:
      'Track is wearing out. Repair it by hand, or send a maintenance wagon from the depot.',
    trackBroken: (x: number, y: number) => `Track at ${x},${y} is broken and closed to trains`,
    trackBrokenMany: (n: number) => `${n} track pieces are broken and closed to trains`,
    repairUnpaid: (n: string) => `${n}: no store can pay for the repair`,
  },
  /** track wear: the states and the window of the first piece to fail */
  wear: {
    state: { healthy: 'sound', degraded: 'worn', unusable: 'broken' } as Record<string, string>,
    title: 'Track has failed',
    what: 'A piece of track has worn out and is closed.',
    traffic:
      'Trains on it crawl off. Others look for another way, or wait on the last sound piece until it is repaired.',
    help: 'Repair it by hand, or send a maintenance wagon from the depot.',
    /** the fresh ballast a ballast hopper left, on the tile tooltip */
    bedding: (days: number) => `Fresh ballast: ${days} more day${days === 1 ? '' : 's'}`,
    repair: 'Repair',
    repairHint: 'Pick the Repair tool and mend it by hand',
    depot: 'Depot',
    depotHint: 'Open the depot to send a maintenance wagon',
  },
  situations: {
    /** the situation window's heading and the pop-up's fallback title */
    title: 'Situations',
    goThere: 'Go there',
    nothing: 'Nothing changes',
    /** a situation that a chain started: the one before it */
    because: (title: string) => `Because of ${title}`,
    dayOf: (day: string, total: string) => `Day ${day} of ${total}`,
    pace: (days: string) => `${days} days at this pace`,
    chosen: 'Chosen',
    /** how long a running situation has and needs */
    left: (days: string) => `${days} d left`,
    clearedIn: (days: string) => `Cleared in ${days} d`,
    tooSlow: (days: string) => `Needs ${days} d: too slow`,
    /** the chip under the alert bar: what it opens */
    chip: (title: string, days: string) => `${title}: ${days} days left. Click to open`,
    lastResults: 'Last results',
    empty: 'Nothing is going on right now',
    price: (cost: string) => `Costs ${cost}`,
    reasons: {
      notEnoughMoney: (cost: string) => `Not enough money: it costs ${cost}`,
      tooEarly: 'Not yet available',
      ended: 'This is over',
    },
    results: {
      cleared: (title: string) => `${title}: cleared`,
      failed: (title: string) => `${title}: failed`,
      daysLeft: (days: string) => `${days} days left on it`,
      none: 'Nothing has happened yet',
    },
    outcome: {
      trains: (mul: string, span: string) => `Trains x${mul}${span}`,
      town: (mul: string, span: string) => `That town's stations x${mul}${span}`,
      station: (mul: string, span: string) => `That station x${mul}${span}`,
      lineSlow: (mul: string, span: string) => `Trains on the line x${mul}${span}`,
      weather: { rain: 'Rain', fog: 'Fog' },
      setWeather: (kind: string, span: string) => `${kind}${span}`,
      progress: (n: string) => `Progress ${n}`,
      span: (days: string) => ` for ${days} d`,
    },
    byId: {
      snowdrift: {
        title: 'Snowdrift on the line',
        text: (days: string) =>
          `Snow has drifted over the track and the trains crawl. Clear it within ${days} days.`,
        approaches: { shovel: 'Dig by hand', salt: 'Spread salt', plow: 'Send the plow' },
        stages: [
          { title: 'Half dug out', text: 'The crew is tiring. A spare pair of hands would help.' },
          { title: 'Nearly through', text: 'One stretch is left, and the wind is rising.' },
        ],
        choices: {
          spare_crew: 'Call a spare crew',
          shift_by_hand: 'Dig a longer shift',
          locals_help: 'Ask the locals',
          keep_pace: 'Keep the pace',
        },
        clear: 'The line is open again.',
        fail: 'The drift won. The trains crawl for a while.',
      },
      flood: {
        title: 'Flood at the bridge',
        text: (days: string) =>
          `The river is rising under the bridge and the trains slow down. Hold it back within ${days} days.`,
        approaches: { pumps: 'Run the pumps', sandbags: 'Stack sandbags', detour: 'Open a detour' },
        stages: [
          { title: 'Water is rising', text: 'The banks are giving way. Folk offer to help.' },
          { title: 'Debris at the piers', text: 'Logs are piling up against the bridge.' },
        ],
        choices: {
          volunteers: 'Call volunteers',
          wait_and_see: 'Wait and see',
          clear_debris: 'Clear the debris',
          let_it_pass: 'Let it pass',
        },
        clear: 'The water is down and the bridge holds.',
        fail: 'The flood won. The line crawls for a while.',
      },
      depot_strike: {
        title: 'Depot strike',
        text: (days: string) =>
          `The depot crew has downed tools and the trains run slower. Settle it within ${days} days.`,
        approaches: {
          talks: 'Talk it out',
          raise: 'Raise the wages',
          temp_crew: 'Hire a temp crew',
        },
        stages: [
          { title: 'The crew wants a word', text: 'Their representatives ask to meet you.' },
          { title: 'A bonus is on the table', text: 'The crew might settle for a little extra.' },
        ],
        choices: {
          meet_reps: 'Meet the representatives',
          stand_firm: 'Stand firm',
          offer_bonus: 'Offer a bonus',
          wait_them_out: 'Wait them out',
        },
        clear: 'The crew is back at work.',
        fail: 'The strike dragged on. Trains and towns suffer.',
      },
    },
  },
  events: {
    /** the pop-up's own title */
    title: 'Event',
    notEnoughMoney: (cost: string) => `Not enough money: it costs ${cost}`,
    /** the toast after a choice: the event, then what the player chose */
    chosen: (title: string, label: string) => `${title}: ${label}`,
    outcome: {
      nothing: 'Nothing changes',
      join: ', ',
      pay: (amount: string) => `Pay ${amount}`,
      gain: (amount: string) => `Gain ${amount}`,
      trains: (mul: string, span: string) => `Trains x${mul} ${span}`,
      town: (mul: string, span: string) => `That town's stations x${mul} ${span}`,
      station: (mul: string, span: string) => `That station x${mul} ${span}`,
      contractPay: (pct: string) => `Contract pay ${pct}%`,
      deadline: (days: string, n: number) =>
        `Deadline ${days} ${Math.abs(n) === 1 ? 'day' : 'days'}`,
      bonusOffer: (pct: string) => `A bonus offer paying ${pct}% more`,
      /** the length of a timed effect, as it follows its factor */
      span: (days: string, n: number) => `for ${days} ${n === 1 ? 'day' : 'days'}`,
    },
    byId: {
      festival: {
        title: 'Town fair',
        situation: 'A town fair is coming, and the folk would like more trains this week.',
        choices: { extra: 'Extra service', skip: 'Business as usual' },
      },
      storm_line: {
        title: 'Storm on the line',
        situation: 'A storm is sweeping the line. The dispatcher asks whether to run on.',
        choices: { slow: 'Slow down', run: 'Run on' },
      },
      rush_order: {
        title: 'Rush order',
        situation: 'A customer wants a delivery sooner, and will pay for it.',
        choices: { rush: 'Rush it', standard: 'Standard terms' },
      },
      halt_request: {
        title: 'Halt request',
        situation: 'A town asks for a special halt for a commuter service.',
        choices: { special: 'Run a special', decline: 'Decline' },
      },
      fog_morning: {
        title: 'Foggy morning',
        situation: 'Thick fog lies on the line. The signals are hard to read.',
        choices: { wait: 'Wait it out', press: 'Press on' },
      },
      farmers_market: {
        title: 'Farmers market',
        situation: 'Local growers offer extra freight if the station works a longer shift.',
        choices: { shift: 'Extra shift', decline: 'Decline' },
      },
      late_contract: {
        title: 'Late delivery',
        situation: 'A customer asks for more time on a delivery, for a smaller fee.',
        choices: { grant: 'Grant it', hold: 'Hold the date' },
      },
      inspector: {
        title: 'The inspector',
        situation: 'A routine inspection offers a fast sign-off for a fee, or a slow free one.',
        choices: { fast: 'Fast sign-off', wait: 'Wait' },
      },
      scrap_buyer: {
        title: 'Scrap dealer',
        situation: 'A dealer offers cash for the old scrap lying about the depot.',
        choices: { sell: 'Sell', keep: 'Keep it' },
      },
      snow_day: {
        title: 'Snow day',
        situation: 'A snowy week. The town wants the line kept open late.',
        choices: { run: 'Keep running', close: 'Close early' },
      },
    },
  },
  alerts: {
    title: 'Notifications',
    /** the top bar's button, which opens the settings of every alert, not the alerts themselves */
    menu: 'Alert settings',
    open: 'Open',
    matrix: 'Alerts and notices',
    defaults: 'Defaults',
    defaultsHint: 'Back to the starting channels and switches',
    situations: 'Situations',
    situationsHint: 'Running situations and how earlier ones ended',
    close: 'Close',
    goTo: 'Go to',
    criticalPause: 'Always pause on a critical alert',
    group: 'Group the same alert from many trains into one icon',
    /** a click cycling through the instances: what one says and its place among them */
    cycle: (text: string, at: number, of: number) => `${text} (${at}/${of})`,
    hidden: (n: number) => `${n} more`,
    plus: (n: number) => `+${n}`,
    type: {
      nofuel: 'Out of fuel or power',
      stuck: 'Train stuck',
      ctfail: 'Contract failed',
      lowmoney: 'Money running low',
      noroute: 'No route',
      trackbroken: 'Track broken',
      full: 'Storage full',
      starved: 'Works short of input',
      townshort: 'Town short of a need',
      contract: 'Contract at risk',
      jam: 'Junction congested',
      trackworn: 'Track wearing out',
      slow: 'Train running slow',
      research: 'Research waits for a choice',
      note: 'Note',
      done: 'Contract completed',
      offer: 'New contract offered',
      goal: 'Age goal reached',
      event: 'Events',
      arrived: 'Train arrived',
    },
    severity: {
      critical: 'Critical',
      problem: 'Problem',
      attention: 'Needs attention',
      info: 'Info',
    },
    channel: {
      popup: 'Popup',
      pause: 'Pause',
      icon: 'Alert icon',
      pin: 'Map pin',
      toast: 'Toast',
    },
  },
  /** The goal line under the top bar: the next step of a new game, one line (src/ui/goalLine.ts) */
  goal: {
    hide: 'Hide this line. View > Goal line brings it back.',
    menu: 'Goal line',
    menuHint: 'The next step of the game, as one line under the top bar',
    /** the pips: what each step is, as a tooltip */
    pips: {
      track: 'Lay track',
      station: 'Place a station',
      train: 'Dispatch a train',
      sell: 'Sell goods',
      town: 'Build a town station',
      contract: 'Accept a contract',
    } as Record<string, string>,
    /** shown a moment when a step completes */
    didStep: {
      track: 'Track laid',
      station: 'Station placed',
      train: 'Train dispatched',
      sell: 'First sale made',
      town: 'Town station ready',
      contract: 'Contract accepted',
    } as Record<string, string>,
    track: (key: string, cat: string) => `${key} ${cat} → drag from the depot gate`,
    station: (key: string, cat: string, name: string) => `${key} ${cat} → ${name} beside the track`,
    train: (key: string, cargo: string, dispatch: string) =>
      `${key} Depot → engine + wagons for ${cargo} → ${dispatch}`,
    sellWait: (key: string, market: string) => `Train → depot → ${market} (${key}) → money`,
    sellNow: (key: string, market: string) => `Goods ✓ → ${market} (${key}) → money`,
    town: (key: string, cat: string, name: string) =>
      `${key} ${cat} → ${name} beside the track → contracts`,
    contractWait: 'Contract offer · within a day',
    contractOffer: (key: string, contracts: string) => `${key} ${contracts} → accept the contract`,
    /** after the first contract: the money has a use. what to buy, where, why */
    grow: (key: string, price: string) => `${key} → more land · ${price}`,
    nextAge: (age: string, pct: number) => `${age} · ${pct}%`,
    /** the accepted contract as the goal: what, from where to where, how far, how long, what it pays */
    contractNow: (c: {
      amount: number;
      cargo: string;
      from: string;
      to: string;
      delivered: number;
      left: string;
      payout: string;
    }) =>
      `Contract: haul ${c.amount} ${c.cargo} from ${c.from} to ${c.to}. ${c.delivered} of ${c.amount} delivered, ${c.left} left, pays ${c.payout}.`,
    /** a train holds the contract: it takes the haul up after its current stop */
    trainOn: (train: string, from: string, to: string) =>
      `${train} takes it up after its current stop and runs ${from} to ${to}.`,
    /** the contract line itself: one short line, the rest is in its tooltip */
    contractLine: (c: {
      delivered: number;
      amount: number;
      cargo: string;
      to: string;
      left: string;
      payout: string;
    }) => `Contract: ${c.delivered} / ${c.amount} ${c.cargo} to ${c.to} · ${c.left} · ${c.payout}`,
    /** said on the line only when the player has to act: no train holds the contract */
    trainNoneShort: (key: string, cargo: string, dispatch: string) =>
      `No train yet: press ${key} (Depot), wagons for ${cargo}, ${dispatch}.`,
    /** a train holds it and goods have come in: it is under way */
    trainWorking: (train: string) => `${train} is hauling it.`,
    /** the quick-delivery bonus still open on the contract: in the line's tooltip */
    quickGoal: (bonus: string, left: string) =>
      `Deliver within ${left} for a quick-delivery bonus of ${bonus}.`,
    /** no train holds it: how to send goods to the contract's destination */
    trainNone: (key: string, cargo: string, dispatch: string, to: string) =>
      `No train has it yet: press ${key} (Depot), pick wagons that carry ${cargo} and ${dispatch}. A train with the right wagons takes the job and delivers to ${to} by itself.`,
    /** said for a while when the contract is finished */
    contractDone: (amount: number, cargo: string, to: string, paid: string) =>
      `Contract complete: ${amount} ${cargo} delivered to ${to}. ${paid}.`,
    /** said for a while when the contract failed: what went wrong, and what to do next time */
    contractFailed: (delivered: number, amount: number, cargo: string, fine: string) =>
      `Contract failed: ${delivered} of ${amount} ${cargo} came in before time ran out. Fine ${fine}. Next time check the size and the time left against your trains before accepting.`,
    /** the same where a miss costs nothing (Easy): no fine in it */
    contractFailedFree: (delivered: number, amount: number, cargo: string) =>
      `Contract failed: ${delivered} of ${amount} ${cargo} came in before time ran out, but it costs nothing this time. Next time check the size and the time left against your trains before accepting.`,
    contractFailedHeldFree: (delivered: number, amount: number, cargo: string, held: string) =>
      `Contract failed: ${delivered} of ${amount} ${cargo} came in. The train's wagons were full of ${held} and it could not put it down, so no ${cargo} could be loaded. Empty the wagons (or stop loading ${held} on the line) before taking the next contract.`,
    /** the same, when the train never loaded because its wagons held another cargo it could not put down */
    contractFailedHeld: (
      delivered: number,
      amount: number,
      cargo: string,
      fine: string,
      held: string,
    ) =>
      `Contract failed: ${delivered} of ${amount} ${cargo} came in. The train's wagons were full of ${held} and it could not put it down, so no ${cargo} could be loaded. Fine ${fine}. Empty the wagons (or stop loading ${held} on the line) before taking the next contract.`,
  },
  advisor: {
    button: 'Advisor',
    title: 'Advisor',
    silence: 'Silence',
    unsilence: 'Unsilence',
    silencedHint: 'The advisor is silenced. Unsilence it to see tips again.',
    allGood: 'Nothing to advise right now. Keep the trains rolling.',
    tips: {
      noPlatform: (n: string) =>
        `${n} has no track next to it. Lay a straight piece touching the station.`,
      noTrain:
        'Open the Depot (F), pick the locomotive and wagons and press Send out. The route is automatic.',
      idleStock: (n: number) =>
        `${n} ${n === 1 ? 'locomotive sits' : 'locomotives sit'} idle in the depot. Send ${n === 1 ? 'it' : 'them'} out to earn more.`,
      lowWheat: (store: string) =>
        `Food is running low at ${store}. Bring wheat from a farm and build a Windmill, or buy food on the Market (K).`,
      famine:
        'The crews need food: production halved. Supply a Windmill or buy food on the Market (K).',
      outOfFuel: (n: string) =>
        `${n} is out of fuel. Fill the store (Market K or a kiln for coal) or use Emergency refuel in the train details.`,
      lowCoal:
        'Coal is short. Build a Charcoal Kiln (Works) to turn wood into coal, or buy coal on the Market.',
      noWater:
        'No water source. Build a Water Pump station or a Water Tower so steam engines can refill.',
      unwired: (n: string) =>
        `${n} is not connected. Chain Power Line poles from it to the rails (Tools).`,
      noRods: (n: string) =>
        `${n} has no fuel rods. Bring some from a Fuel Works to the store of its depot, or buy them on the Market (K).`,
      noPower: (n: string) =>
        `${n} needs powered rails: build a Power Plant and Power Line poles along its route.`,
      chunk: (v: string) =>
        `You can afford a new chunk (${v}). Press M and click an Uncharted chunk to expand.`,
      offers: (n: number) =>
        `${n} contract ${n === 1 ? 'offer is' : 'offers are'} waiting in Contracts (C).`,
      failed: (n: string) =>
        `Contract "${n}" failed. Accept only contracts your trains already pass through, and watch the deadline.`,
      capFull: (r: string, store: string) =>
        `${store} is full of ${r}. A Warehouse raises a town's cap and holds goods of its own; or sell on the Market.`,
      // the global stock's room is its depots' (warehouses do not raise it)
      capFullStock: (r: string, store: string) =>
        `${store} is full of ${r}. Upgrade a Depot for more room; or sell on the Market.`,
      blocked: (n: string) =>
        `${n} is stuck behind another train. Add a passing loop with switches or a second track.`,
    },
  },
  outliner: {
    /** a train's status while its head is below the ground */
    below: (status: string) => `${status} · below`,
    tab: { trains: 'Trains', stations: 'Stations', contracts: 'Contracts', works: 'Works' },
    jobNote: (delivered: number, amount: number, left: string) =>
      `Contract: ${delivered} / ${amount} delivered, ${left} left`,
    scopeView: 'In view',
    scopeAll: 'All',
    inView: (n: number) => `${n} in view`,
    inAll: (n: number) => `${n} in all`,
    nothingInView: 'Nothing here in view. Pan the map or switch to All.',
    noTrains: 'No trains in service.',
    noStations: 'No stations yet.',
    noWorks: 'No works yet.',
    ungrouped: 'Ungrouped',
    colourGroup: (colour: string) => `${colour[0].toUpperCase()}${colour.slice(1)}`,
    stripeTip: 'Colour code: click to change',
    renameTip: 'Double-click to rename',
    contractTip: 'Open it in Contracts (C)',
    empty: 'empty',
    work: {
      repairing: 'Repairing track',
      toJob: 'Heading for worn track',
      toWait: 'Heading for its waiting place',
      waiting: 'Waiting for work',
    },
    storage: 'Storage',
    load: 'Load',
    nextStop: 'Next stop',
    perWeek: (amount: string) => `${amount} / wk`,
    level: (n: number) => `Lv ${n}`,
    /** a status in a word or two, where `depot.state` has the sentence */
    status: {
      moving: 'En route',
      loading: 'Loading',
      waiting: 'Waiting',
      yielding: 'Giving way',
      repairing: 'Repairing',
      idle: 'Idle',
      held: 'Held',
      noRoute: 'No route',
      stranded: 'Stranded',
      noFuel: 'Out of fuel',
      noPower: 'No power',
      overweight: 'Overweight',
    },
    stuck: 'Stuck',
    atRisk: 'At risk',
    closed: 'Closed',
    full: 'Full',
    noInput: 'No input',
    noStore: 'No store',
  },
  trainPanel: {
    /** what a train in each mode does, in a sentence, on the Overview (the author, 2026-12-09) */
    does: {
      schedule: 'Runs its stop list in order, round and round.',
      transport:
        'Carries passengers: goes where most people wait and takes them to the nearest other town.',
      contract: 'Works accepted contracts, from origin to destination; waits when there is none.',
      freight: 'Collects goods from the fullest producer and takes them to the nearest store.',
      maintenance: 'Looks after the track with its maintenance wagon.',
    } as Record<string, string>,
    tab: { overview: 'Overview', stops: 'Stops', consist: 'Consist' },
    follow: 'Follow with the camera',
    following: 'Following: the camera stays on this train until you move it. Click to stop.',
    close: 'Close',
    details: 'Open the Train screen; Esc comes back here',
    topSpeed: (speed: string) => `top speed ${speed}`,
    nextStop: 'Next stop',
    noStop: 'no stop',
    arrival: (tiles: number, time: string) =>
      `${tiles} ${tiles === 1 ? 'tile' : 'tiles'} · ≈ ${time}`,
    cargo: 'Cargo',
    runningEmpty: 'Running empty.',
    supplies: 'Supplies',
    tilesLeft: (n: number) => `≈ ${n} tiles left`,
    range: 'Range',
    unlimited: '∞',
    tiles: (n: number | string) => `${n} tiles`,
    electric: 'Power',
    week: 'A week, by the last loop',
    income: 'Income',
    afterFirstLoop: 'after the first loop',
    /** what a trip delivered and earned: a freight train earns no fare, so this is its answer */
    lastTrip: 'Last trip',
    thisTrip: 'This trip so far',
    tripDelivered: 'Delivered',
    tripWorth: 'Goods worth',
    tripPaid: 'Paid to you',
    stops: 'Stops',
    repeats: 'repeats',
    engine: 'Engine',
    pulls: 'Pulls',
    train: 'Train',
    wagons: 'Wagons',
    length: 'Length',
    weight: 'Weight',
    noWagons: 'no wagons',
    tons: (n: number) => `${n} t`,
    climb: (speed: string) => `On a climb it slows to ${speed}.`,
    openDepot: 'Open the Depot',
    editStops: 'Edit stops',
    problem: {
      noRods: 'No fuel rods are left for its reactor. It goes on by itself when some arrive.',
      noFuel: 'Its tanks ran dry on the line.',
      noPower:
        'No power reaches the line under it. Build a Power Plant and chain Power Line poles to the rails (Tools).',
      noRoute: 'No track leads to the next stop.',
      /** the same, with the stop named */
      noRouteTo: (stop: string) => `No track leads to ${stop}.`,
      stranded: 'The track under it is gone. Lay it again and the train runs on.',
      overweight: 'Its load is more than the engines can pull.',
      stuck: 'It has not moved for a long time.',
      stuckFor: (hours: number) => `Stuck for ${hours} h`,
      hungry: 'Crew hungry',
    },
  },
  stationPanel: {
    tab: {
      overview: 'Overview',
      cargo: 'Cargo',
      trains: 'Trains',
      expansion: 'Expansion',
      timetable: 'Timetable',
    },
    picture: (name: string, level: string, season: string) => `${name} · ${level} · ${season}`,
    stored: (stored: string, cap: string) => `${stored} / ${cap}`,
    /** a store's cap is per good: what the fullest good holds of it */
    storedAGood: (stored: string, cap: string) => `${stored} / ${cap} a good`,
    crew: 'Crew',
    /** whose week's ledger it is: a store's, never one station's */
    storeWeek: (store: string) => `${store}, this week`,
    townStore: (town: string) => `${town} town store`,
    ownStore: 'This store',
    nothingMoved: 'Nothing yet',
    production: 'Production in reach',
    perWeek: 'per week',
    tilesAway: (n: number) => `${n} ${n === 1 ? 'tile' : 'tiles'}`,
    residents: 'Residents in reach',
    waitingNow: 'Waiting now',
    nothingWaiting: 'Nothing is waiting.',
    cargoHere: 'Cargo at this station',
    thisWeek: 'this week',
    waiting: 'Waiting',
    inWeek: 'In',
    outWeek: 'Out',
    noCargo: 'No goods here yet.',
    /** a depot on Easy and Normal keeps no goods: they go to the one stock */
    inStock: 'Goods taken in here go to the global stock, which the top bar shows.',
    carriedTo: (place: string) => `Its workers carry what it makes to the store of ${place}.`,
    accepts: 'Takes',
    calling: 'Trains calling here',
    noTrains: 'No train calls here yet.',
    atPlatform: 'At the platform',
    queued: 'Waiting for a platform',
    arrives: (time: string) => `Arrives in ≈ ${time}`,
    onItsWay: 'On its way here',
    boundFor: (stop: string) => `Now bound for ${stop}`,
    onItsRoute: 'On its route',
    nextLevel: (level: number) => `Next: level ${level}`,
    topLevel: 'Top level',
    levels: 'Levels',
    levelShort: 'Lv',
    loadPerSec: 'Loading / s',
    makesAWeek: 'Makes a week',
    makesShort: 'Makes / wk',
    /** a passenger station's: the people around it can hold it lower */
    atMostAWeek: 'At most a week',
    atMostShort: 'At most / wk',
    adds: (goods: string) => `Adds ${goods}`,
    arrivals: 'Arrivals',
    noArrivals: 'No train is on its way here.',
    now: 'Now',
    inQueue: 'Queued',
    inAbout: (time: string) => `≈ ${time}`,
    leavesFor: (stop: string) => `then ${stop}`,
    platformUse: 'Platform use',
    inUse: 'In use',
    waitingForOne: 'Waiting for one',
  },
  trainSide: {
    tilesPerSec: 'tiles/s',
    speed: 'Speed',
    perTile: '/ tile',
    consumes: 'Consumes',
    collects: 'Collects',
    delivers: 'Delivers',
    onContract: (n: string, dest: string) => `on contract: ${n} → ${dest}`,
    queuedContracts: (n: number) => `+${n} queued`,
    refuelAll: 'Refuel all · 2×',
    refuelAllHint: 'Fill every train at twice the resource cost',
    refuelViewHint: 'Fill trains in view at twice the resource cost',
    refuelled: 'Trains refuelled to full at twice the resource cost',
    refuelShort: 'Not enough fuel and water to fill this group; no resources spent',
  },
  depot: {
    /** a wagon row, against what the route's first stop makes */
    carries: (cargo: string, station: string) => `Carries ${cargo}, which ${station} makes`,
    cannotCarry: (cargo: string) => `Cannot carry ${cargo}`,
    pulls: (tonnes: number) => `Pulls ${tonnes} t`,
    holds: (units: number) => `Holds ${units}`,
    serviceFold: (n: number) => `Maintenance and service (${n})`,
    serviceHide: 'Hide maintenance and service',
    /** the question at Dispatch when no wagon takes what the route's stops make */
    emptyTitle: 'This train would run empty',
    emptyText: (cargo: string, station: string) => `${station}: ${cargo} · no wagon for it`,
    emptyNoWagons: (cargo: string, station: string) => `${station}: ${cargo} · no wagons`,
    /** beside Dispatch: a train is already out on this line and no loop lets two pass */
    noPassing: 'Line taken ← passing loop',
    emptyYes: 'Send out anyway',
    jamTitle: 'This line is taken',
    jamNo: 'Not now',
    emptyNo: 'Change the wagons',
    title: 'Depot',
    trains: 'Trains in service',
    consist: 'Consist',
    route: 'Route (looped)',
    newTrain: 'New train',
    noTrains: 'No trains · engine + wagons → Send out',
    routeAuto: 'Automatic route',
    routeCustom: 'Custom route',
    routeDynamic: 'Dynamic',
    freeCount: (n: number) => `${n} free`,
    clearConsist: 'Clear',
    clearHint: 'Take every vehicle off the train',
    useDepot: (n: string) => `Use ${n}`,
    barredFold: (n: number) => `${n} more cannot roll out of this depot`,
    barredHide: 'Hide what cannot roll out',
    again: 'Same again',
    improve: 'Improve',
    improveHint: 'Change its engine or wagons, then swap it for the new one',
    improveChange: 'Change the engine or the wagons first.',
    againHint: 'One press: builds what is missing and sends out a train like this one',
    inCabTag: 'In-cab',
    customShort: '< 2 stops → automatic route',
    toRosterHint: 'Open this vehicle in the Roster, over the Depot; Back returns here',
    scopeHere: (n: number) => `This depot (${n})`,
    scopeAll: (n: number) => `All (${n})`,
    noTrainsHere: 'No trains from here yet',
    noHome: 'No depot',
    gaugeName: {
      regular: 'Standard gauge',
      narrow: 'Narrow gauge',
      maglev: 'Maglev',
      hyperloop: 'Hyperloop',
    } as Record<string, string>,
    trainCount: (n: number) => `${n} train${n === 1 ? '' : 's'}`,
    gateOpen: 'Gate free',
    gateShut: 'Gate busy',
    /** a train that has just rolled out still stands on the gate */
    gateBusyNow: 'Gate in use',
    /** under the route choice of a first train */
    firstTrainTip: 'First train → Freight: finds the goods itself',
    useFreight: 'Use Freight',
    stripHint: 'A click takes it off · drag or ← → moves it',
    rollOut: 'Roll-out',
    /** which side of the depot a gate is on, as the player sees it on screen */
    side: {
      upperLeft: 'upper-left',
      upperRight: 'upper-right',
      lowerLeft: 'lower-left',
      lowerRight: 'lower-right',
    } as Record<string, string>,
    gateAt: (d: string, side: string, first: string) => `${d}: ${side} gate, first stop ${first}`,
    gateOut: (d: string, side: string) => `${d}: ${side} gate`,
    /** the depot bar's word while no gate has track beside it */
    gateNoTrack: 'No track at the gate',
    show: 'Show',
    servedBy: (n: number) => `${n} station${n === 1 ? '' : 's'} on this depot's rails`,
    groupStatic: 'Static',
    groupDynamic: 'Dynamic',
    routeMode: {
      auto: 'Schedule (auto)',
      custom: 'Schedule (custom)',
      transport: 'Transport',
      contract: 'Contract',
      freight: 'Freight',
      maintenance: 'Maintenance',
    } as Record<string, string>,
    routeHint: {
      auto: 'All stations on the line, nearest first → depot',
      custom: 'Your stops, in your order',
      transport: 'Most people waiting → nearest other town · needs coaches',
      contract: 'Contract accepted → origin → destination → waits',
      freight: 'Fullest pile in reach → depot or warehouse with room',
      maintenance: 'Most worn track → repaired from the nearest store',
    } as Record<string, string>,
    dynamicTag: 'dynamic',
    routeAutoHint: 'All stations on the line → depot',
    locate: 'Locate',
    editRoute: 'Route',
    recall: 'Recall',
    locomotive: 'Locomotive',
    wagons: 'Wagons',
    noFreeLoco: 'No free engine ← recall or build one',
    noFreeWagons: 'No free wagons.',
    speed: 'Speed',
    power: 'Power',
    weight: 'Weight',
    empty: 'Empty',
    maxWagons: (n: number) => `This locomotive pulls at most ${n} wagons`,
    stops: 'Stops',
    /** the route's stop count, with the plural a count needs */
    stopCount: (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`,
    noStops: 'No stops. Add stations below.',
    addStop: 'Add stop',
    noStations: 'Build stations first.',
    applyRoute: 'Apply route',
    dispatch: 'Send out',
    /** the toast after a later train is sent out: where it goes, and the button that follows it */
    onItsWay: (name: string, stop: string) => `${name} is on its way to ${stop}`,
    onItsWayBare: (name: string) => `${name} is on its way`,
    follow: 'Follow',
    namePlaceholder: 'Train name',
    needTwoStops: 'Route needs at least two stops',
    routeApplied: (n: string) => `${n}: route updated`,
    inService: (n: string) => `${n} is out · recall it to change it`,
    wagonsCount: (n: number) => `${n} wagon${n === 1 ? '' : 's'}`,
    routeTab: 'Route',
    recallTitle: 'Recall train',
    confirmRecall: (n: string) => `Recall "${n}" to the depot?`,
    recallDetail: (units: number) =>
      `It leaves the line; its locomotives and wagons go back to the free stock. ${
        units > 0 ? `The cargo aboard (${units} u) is salvaged for money.` : 'Nothing is aboard.'
      }`,
    recallHint: 'Back to the depot; the cargo aboard is salvaged for money',
    locateHint: 'Close the Depot and follow the train on the map',
    detailsHint: 'Open the Train screen over the Depot; Back returns here',
    showHint: 'Look at the depot behind the screen and mark the gate the train would leave by',
    nameHint: 'Train name · 24 characters · empty = automatic',
    cartLine: (resource: string, cap: number) =>
      `Refuelling cart · ${amountOf(resource, cap, '+')}`,
    dynamicPlans: 'Plans its own stops · this list: Schedule only',
    stopSum: {
      loadNone: 'loads nothing',
      unloadAll: 'unloads all',
      unloadNone: 'unloads nothing',
      waitFull: 'waits for full wagons',
      refuel: 'refuels',
      pass: 'passes through',
      departForward: 'leaves forward',
      departReverse: 'leaves in reverse',
      atLeast: (s: number) => `at least ${s} s`,
      leaveAfter: (s: number) => `leaves after ${s} s`,
      plain: 'stops, loads, unloads',
    },
    next: 'next',
    moveUp: 'Move up',
    moveDown: 'Move down',
    lastStop: 'Already the last stop',
    firstStop: 'Already the first stop',
    removeStop: 'Remove the stop',
    add: 'Add',
    noPlatformHint: (n: string) => `${n} has no platform track`,
    stopLoad: 'Load',
    stopUnload: 'Unload',
    stopDepart: 'Depart',
    auto: 'Auto',
    nothing: 'Nothing',
    all: 'All',
    forward: 'Forward',
    reverse: 'Reverse',
    dwellMin: 'Stay at least',
    dwellMax: 'Leave after',
    dwellUnit: 's',
    dwellMinHint: 'Stay at least this many seconds, 0 to 600',
    dwellMaxHint: 'Leave after this many seconds at the latest, 0 to 600; 0: the usual limit',
    cargo: (n: number) => `${n}u aboard`,
    fuelHint: (v: string) => `Running cost per tile from ${v}`,
    details: 'Details',
    haul: (w: number, p: number) => `Wagons ${w} t of ${p} t the engines can haul (before cargo)`,
    physics: (effort: number, mass: number, accel: number, vmax: number) =>
      `Effort ${effort} · mass ${mass} t · ${accel.toFixed(2)} tiles/s² · top ${vmax.toFixed(2)} tiles/s`,
    deadWeight: (type: string) => `dead weight: no ${type.toLowerCase()} locomotive`,
    controlClass: (c: string) => `control class ${c}`,
    scheduleHint: 'Stops · loading · direction → train details',
    scheduleLiveHint:
      'Applies at once · per stop: load · unload · full wagons · refuel · direction',
    fuelTag: 'refuel',
    waterTag: 'water',
    opt: {
      loadAuto: 'Load: auto',
      loadNone: 'Load: nothing',
      unloadAuto: 'Unload: depot / warehouse / buyer',
      unloadAll: 'Unload: all',
      unloadNone: 'Unload: nothing',
      departAuto: 'Depart: auto',
      departForward: 'Depart: forward',
      departReverse: 'Depart: reverse',
      waitFull: 'Wait full',
      minDwell: 'Stay at least (s)',
      maxDwell: 'Leave after (s)',
      refuel: 'Refuel',
      pass: 'Pass through',
      plain: 'stop, load, unload',
    },
    salvaged: (v: string) => `Cargo aboard salvaged for ${v}`,
    state: {
      moving: 'En route',
      loading: 'At platform',
      waiting: 'Waiting for platform',
      yielding: 'Pulled aside for traffic',
      repairing: 'Repairing track',
      idle: 'Idle: nothing worth hauling yet',
      held: 'Held behind a train',
      noRoute: 'No route',
      stranded: 'Stranded',
      noFuel: 'Out of fuel',
      noPower: 'No power',
      overweight: 'Overweight',
    } as Record<string, string>,
  },
  modes: {
    leading: 'Leading',
    multiple: 'Multiple',
    doubleHeaded: 'Double-headed',
    standby: 'Standby',
    /** a standby unit that has stepped in */
    rescuing: 'standby, pulling',
    /** a working unit without usable power */
    dormant: 'no usable power',
    /** {doubled}: the percent `modesHint` reads from `physics.doubleHeadEfficiency` */
    hint: 'Multiple: same control class as the leader, full effort. Double-headed: {doubled}% of the summed effort. Standby: dead weight until the pulling units lose fuel or the wire.',
  } as Record<string, string>,
  contracts: {
    title: 'Contracts',
    offers: 'Offers',
    active: 'Active',
    history: 'Recent',
    accept: 'Accept',
    decline: 'Decline',
    deadline: 'Deadline once accepted',
    timeLeft: 'Time left',
    offerExpires: (t: string) => `offer expires in ${t}`,
    noOffers: 'No offers right now. New ones arrive every few hours.',
    needStations: 'Offers appear once a station produces something another station accepts.',
    noActive: 'No active contracts.',
    noHistory: 'Nothing delivered yet.',
    done: 'Delivered',
    failed: 'Deadline missed',
    expired: 'Expired',
    accepted: (n: string) => `${n} accepted`,
    activeFull: (n: number) =>
      `Your land supports ${n} active contract${n === 1 ? '' : 's'}. Finish one or buy land to take on more.`,
    /** a finished contract's toast: `paid` says what came in, in one line */
    completedPaid: (n: string, paid: string) => `${n} delivered. ${paid}`,
    /** no bonus applied: just the total */
    paid: (total: string) => `Paid ${total}`,
    /** a bonus applied: the total, the offered payout, then each bonus (`bonusQuick`, `bonusStreak`) */
    paidParts: (total: string, base: string, extras: string) =>
      `Paid ${total}: ${base} + ${extras}`,
    bonusQuick: (m: string) => `${m} quick`,
    bonusStreak: (m: string) => `${m} streak`,
    /** contracts completed in a row, and what the next one adds (a percent, no sign) */
    streakNext: (n: number, pct: string) => `Streak x${n}: next contract +${pct}%`,
    /** a failure or a cancellation ended a streak of n */
    streakLost: (n: number) => `Streak x${n} lost`,
    streakEnds: (n: number) => `Your streak (x${n}) ends.`,
    /** an offer's line: what a missed deadline costs; and when the money cannot cover it */
    fineIf: (fine: string) => `Fine if missed: ${fine}`,
    fineRisk: (fine: string) =>
      `Missing this deadline would end the game: you cannot cover the ${fine} fine`,
    /** an offer's one line of what being quick, and the streak so far, would add */
    quickOffer: (m: string) => `Quick delivery +${m}`,
    streakOffer: (n: number, m: string) => `Streak x${n} +${m}`,
    /** an active contract while the quick-delivery window is open: what it adds, how long it stays open */
    quickOpen: (bonus: string, left: string) => `Quick delivery +${bonus} · ${left} left`,
    /** where a miss costs nothing (Easy) */
    failedFree: (n: string) => `${n} failed`,
    failedMsg: (n: string, fine: string) => `${n} failed: fined ${fine}`,
    autoLabel: 'Auto-accept',
    autoSubOn: 'On: offers are accepted as they come.',
    autoSubOff: 'Off: offers wait here for you.',
    seeOffers: 'See offers',
    autoSubMixed: 'Each rarity follows its own setting.',
    perRarity: 'Per rarity: Settings',
    perRarityHint: 'Open the offer policy of each rarity on the Settings tab.',
    /** the tab with the offer policy of each rarity */
    settingsTab: 'Settings',
    autoAllTitle: 'Auto-accept every rarity?',
    autoAllText:
      'Each rarity now follows its own setting. This sets all five to Auto-accept and replaces what you chose for each.',
    autoAllYes: 'Set all five',
    /** an order's size: units and cargo */
    autoHint:
      'On: offers are accepted as they come, while your land has room for another active contract; the rest wait here. Off: offers wait here for you. Finer control per rarity is on the Settings tab.',
    stats: (done: number, failed: number) => `${done} delivered · ${failed} failed`,
    offersBadge: (n: number) => `${n} new`,
    sideEmpty: 'No active contracts.',
    sideEmptyOffers: 'Offers waiting on the board.',
    cancelFine: (fine: string) => `Cancel (fine ${fine})`,
    /** where cancelling costs nothing (Easy) */
    cancelFree: 'Cancel',
    cancelled: 'Cancelled',
    cancelledMsg: (n: string, fine: string) => `${n} cancelled: fined ${fine}`,
    cancelledFree: (n: string) => `${n} cancelled`,
    /** Cancel refused: the fine would take the last of the money. */
    cancelNoMoney: (fine: string) =>
      `Cannot cancel: the fine of ${fine} would take the last of your money. Missing the deadline would end the game, so deliver in time or earn more first`,
    cancelTitle: 'Cancel contract',
    confirmCancel: (n: string, fine: string) => `Cancel "${n}"? The fine is ${fine}.`,
    confirmCancelFree: (n: string) => `Cancel "${n}"? It costs nothing.`,
    /** The no of that question: the contract stays. */
    keepContract: 'Keep',
    train: 'Train',
    noTrain: 'No train can work this',
    rarity: {
      common: 'Common',
      uncommon: 'Uncommon',
      rare: 'Rare',
      epic: 'Epic',
      legendary: 'Legendary',
    } as Record<string, string>,
  },
  rollingStock: {
    loco: 'Locomotive',
    wagon: 'Wagon',
  },
  craft: {
    title: 'Crafting',
    quality: {
      N: 'Common',
      R: 'Uncommon',
      SR: 'Rare',
      SSR: 'Epic',
      L: 'Legendary',
    } as Record<string, string>,
    noPool: 'No models of this kind in this age.',
    /** the lock on an age's recipes: bought and built from that age on */
    lockedAge: (age: string) => `Recipes of this age open in the ${age}`,
    keep: 'Keep',
    recipeLearned: (name: string) => `Recipe learned: ${name}`,
    recipeRefund: (name: string, refund: string) => `${name} was already known: ${refund} refunded`,
    missing: (what: string) => `Missing: ${what}`,
    crafted: (name: string) => `${name} built and added to the roster`,
    /** the workshop's foot: the materials of the selected store, named */
    resources: (label: string) => `Materials at ${label}`,
    filter: {
      all: 'All railcraft',
      steam: 'Steam',
      diesel: 'Diesel',
      electric: 'Electric',
      bulk: 'Bulk wagons',
      mineral: 'Mineral wagons',
      liquid: 'Tank wagons',
      people: 'Passenger coaches',
    } as Record<string, string>,
    inspect: 'Inspect 3D',
  },
  vehicle: {
    body: (size: string, tiles: number, plan: string) =>
      `${size} · ${tiles} tile${tiles === 1 ? '' : 's'} · ${plan}`,
    weight: (t: number) => `${t} t empty`,
    loco: (type: string, speed: number, haul: number) =>
      `${type} · ${speed.toFixed(2)} tiles/s · ${haul} t haul`,
    bogie: (bogies: number, wheels: number) => `${bogies} × ${wheels} wheels`,
    axles: '2 axles · 4 wheels',
    fuel: (cap: number, perTile?: number) => `Fuel ${cap} · ${perTile} per tile`,
    water: (cap: number, perTile?: number) => `${amountOf('water', cap)} · ${perTile} per tile`,
    rods: (perWeek: number) => `${amountOf('fuel_rod', perWeek)} a week, from its own reactor`,
    /** what the fuel and water lines say after their label, for a row that has the label itself */
    tank: (cap: number, perTile?: number) => `${cap} · ${perTile} per tile`,
    /** the labels of the data sheet's rows, by what the row is */
    fact: {
      body: 'Body',
      weight: 'Weight',
      pulls: 'Pulls',
      wheels: 'Wheels',
      fuel: 'Fuel',
      reactor: 'Reactor',
      water: 'Water',
      carries: 'Carries',
      takes: 'Takes',
      skill: 'Skill',
      track: 'Track',
    } as Record<string, string>,
    wagon: (carries: string, units: number) => `${carries} · ${units} units`,
    mends: (times: number) => `mends track, ${times}× speed`,
    /** what a maintenance machine does that no other does, by `MendSkill` */
    skill: {
      junctions: 'twice as fast on switches and crossings',
      broken: 'twice as fast on broken track',
      wire: 'twice as fast under the wire',
      bedding: 'mended track wears 30% slower for 10 days',
      neighbours: 'mends the track on either side too, at half speed',
      early: 'looks after track from under 70%',
      cheap: 'repairs cost 25% less',
      thrifty: 'burns half the fuel on Maintenance',
      steady: 'keeps its speed on worn track on Maintenance',
    } as Record<string, string>,
    /** the body plans of `src/sim/body.ts`, by id */
    plan: {
      rigid: 'Rigid body',
      tender: 'Engine and tender',
      garratt: 'Garratt articulated',
      meyer: 'Meyer articulated',
    } as Record<string, string>,
    quality: 'Quality',
    kind: 'Kind',
    preview: 'Preview',
    properties: 'Properties',
    degrees: (n: number) => `${n}°`,
    note: (kind: string) => `Inspect 3D · ${kind}`,
    angle: 'Viewing angle',
    pause: 'Pause rotation',
    rotate: 'Rotate',
    hint: 'Rotating isometric preview · drag to turn',
  },
  roster: {
    help: 'Everything you own. Filter and sort; a spare copy can level a model; locomotives without in-cab signalling can be fitted with it here, for the in-cab signalling level. Trains are put together in the Depot.',
    sizeLabel: 'Size',
    sizes: { tiny: 'Tiny', small: 'Small', medium: 'Medium', large: 'Large' } as Record<
      string,
      string
    >,
    fitInCab: (cost: number) => `Fit in-cab signalling ($${cost.toLocaleString()})`,
    fitInCabHint:
      'Where the line is worked by in-cab signalling, an equipped locomotive may follow closer behind the train ahead.',
    fitted: (n: string) => `${n} fitted with in-cab signalling`,
    hasInCab: 'in-cab signalling fitted',
    alreadyFitted: 'Already fitted with in-cab signalling',
    noMoney: 'Not enough money',
    size: {
      tiny: 'tiny (half a tile)',
      small: 'small',
      medium: 'medium (2 tiles)',
      large: 'large (3 tiles)',
    } as Record<string, string>,
    title: 'Roster',
    kind: 'Kind',
    rarity: 'Rarity',
    sort: 'Sort',
    all: 'All',
    name: 'Name',
    level: 'Level',
    newest: 'Newest',
    freeOnly: 'Unassigned only',
    count: (n: number) => `${n} items`,
    countOf: (n: number, all: number) => `${n} of ${all} items`,
    /** the mark on a card that stands for `n` identical copies */
    stack: (n: number) => `x${n}`,
    empty: 'Nothing matches.',
    copies: (n: number) => `${n} ${n === 1 ? 'copy' : 'copies'}`,
    lv: (l: number) => `Lv ${l}`,
    levelUp: 'Level up',
    levelUpHint: 'Consumes one spare unassigned copy of this model',
    levelUpNeedsSpare: 'Needs a spare unassigned copy of this model',
    levelUpTitle: (name: string, from: number, to: number) =>
      `Level up ${name}: Lv ${from} → Lv ${to}?`,
    levelUpText: (loco: boolean, pct: number) =>
      `It gains ${pct}% ${loco ? 'speed and power' : 'capacity'}. A spare copy is used up: two copies become one.`,
    leveled: (name: string, level: number) => `${name} is now Lv ${level}`,
    capacity: 'Capacity',
    crew: 'crew',
    type: { steam: 'Steam', diesel: 'Diesel', electric: 'Electric', atomic: 'Atomic' } as Record<
      string,
      string
    >,
    carries: {
      liquid: `Liquids (${goodOf('water')}, ${goodOf('oil')}, ${goodOf('diesel')})`,
      mineral: `Minerals (${goodOf('coal')}, ${goodOf('stone')}, ${goodOf('iron')}, ores, ${goodOf('sand')})`,
      bulk: `Bulk (${goodOf('wood')}, ${goodOf('wheat')}, ${goodOf('wire')})`,
      people: 'Passengers',
    } as Record<string, string>,
    fuelLine: (l: {
      type: string;
      fuelCap?: number;
      fuelPerTile?: number;
      waterCap?: number;
      waterPerTile?: number;
      powerPerTile?: number;
      rodsPerWeek?: number;
    }) =>
      l.rodsPerWeek
        ? `Atomic · ${amountOf('fuel_rod', l.rodsPerWeek)} a week`
        : l.type === 'steam'
          ? `Steam · ${amountOf('coal', l.fuelCap)}, ${amountOf('water', l.waterCap)} · ${l.fuelPerTile}/${l.waterPerTile} per tile`
          : l.type === 'diesel'
            ? `Diesel · ${amountOf('oil', l.fuelCap)} · ${l.fuelPerTile} per tile`
            : `Electric · ${amountOf('power', l.powerPerTile)} per tile`,
    serviceLine: (service: string, cap: number) =>
      `Refuelling cart: ${amountOf(service === 'battery' ? 'power' : service === 'fuel' ? 'oil' : 'coal', cap, '+')}, 10% less use per cart (${service === 'coal' ? 'steam' : service === 'fuel' ? 'diesel' : 'electric'} engines only)`,
    maxLevel: 'Max level',
    assignedTo: (n: string) => `In service: ${n}`,
    inDepot: 'In depot',
  },
  settings: {
    signalling: 'Signalling',
    signalLevel: {
      auto: 'Automatic',
      token: 'Token',
      absolute_block: 'Absolute block',
      ctc: 'CTC',
      in_cab: 'In-cab',
    } as Record<string, string>,
    /** `gap`: the level's `HEADWAY`; `others`: what stock without in-cab keeps (`signalHint`) */
    signalHint: {
      auto: () => 'Trains close up behind the train ahead, with no set distance.',
      token: () => 'One train per plain section, whichever way it runs. Trains ignore semaphores.',
      absolute_block: (gap: number) => `Trains keep ${gap} tiles apart.`,
      ctc: (gap: number) => `Trains keep ${gap} tiles apart.`,
      in_cab: (gap: number, others: number) =>
        `Trains with an in-cab locomotive keep ${gap} tiles apart; the others keep ${others}.`,
    } as Record<string, (gap: number, others: number) => string>,
    signallingNote: 'Semaphores work at every level except Token.',
    title: 'Settings',
    saves: 'Saves',
    appliesAtOnce: 'Settings apply at once.',
    thisGame: 'This game',
    audio: 'Audio',
    master: 'Master volume',
    sfx: 'Effects',
    music: 'Music',
    /** the rows under Effects, each with what it covers */
    soundGroups: {
      weather: { label: 'Weather', covers: 'Wind and rain' },
      environment: { label: 'Environment', covers: 'Birds and crickets' },
      ui: { label: 'UI', covers: 'Buttons and screens' },
      building: { label: 'Building', covers: 'Laying and removing' },
      trains: { label: 'Trains', covers: 'Wheels, engines, whistles, arrivals' },
      money: { label: 'Money', covers: 'Deliveries, payouts, contracts' },
      events: { label: 'Events', covers: 'Ages, upgrades, land, crafting' },
    },
    audioNote:
      'The Steam Age plays four steam tracks and the later ages four others, in shuffled rounds. A row switched off keeps its level.',
    gameplay: 'Gameplay',
    language: 'Language',
    languageNote:
      'The change shows at once, with the game running; the choice is kept for the next visit.',
    /** the game or the setting could not be stored, so nothing changed */
    languageHeld:
      'The language changed for this visit only: the browser would not store the setting.',
    edgeScroll: 'Edge scrolling',
    autosave: 'Autosave (every minute)',
    dayNight: 'Day / night cycle',
    smoke: 'Locomotive smoke',
    buildingLife: 'Building life',
    buildingLifeHint: "Chimney smoke, the quarry crane and the windmill's sails",
    movingWater: 'Moving water',
    movingWaterHint: 'The sea, lakes, rivers and waterfalls',
    chunkPreview: 'See-through uncharted chunks',
    chunkPreviewHint:
      'The chunks beside your land show through a light veil, so you see what a chunk holds before you buy it',
    weather: 'Weather and seasons',
    showFps: 'Show FPS',
    controls: 'Controls',
    /**
     * The key table of the Controls tab, by group. `short` rows take half a line. Every key of the
     * keymap has its place here (`settingsKeys.test.ts`).
     */
    keyGroups: [
      {
        title: 'Camera',
        rows: [
          { keys: ['W A S D'], text: 'Pan the map; the arrow keys too' },
          { keys: ['Middle-drag'], text: 'Pan the map' },
          { keys: ['Wheel'], text: 'Zoom in and out' },
          { keys: ['PageUp', 'PageDown'], text: 'Zoom in and out, about the middle of the view' },
          {
            keys: ['Screen edge'],
            text: 'Rest the pointer at an edge to pan (Settings turns it off)',
          },
          { keys: ['M'], text: 'Overview map, and back' },
          { keys: ['R', 'Enter'], text: 'Overview: record stops for the picked train, finish' },
        ],
      },
      {
        title: 'Time',
        rows: [
          { keys: ['Space'], text: 'Pause and resume' },
          { keys: ['+', '−'], text: 'Faster, slower' },
        ],
      },
      {
        title: 'Screens',
        short: [
          { keys: ['F'], text: 'Depot' },
          { keys: ['C'], text: 'Contracts' },
          { keys: ['G'], text: 'Crafting' },
          { keys: ['V'], text: 'Roster' },
          { keys: ['K'], text: 'Market' },
          { keys: ['L'], text: 'Research' },
          { keys: ['`'], text: 'Debug panel' },
        ],
        rows: [
          { keys: ['Esc'], text: 'Close the top screen or panel; with nothing open, the Menu' },
        ],
      },
      {
        title: 'Building',
        rows: [
          { keys: ['1–5'], text: 'Open a build category' },
          { keys: ['1–9'], text: 'Pick an item of the open category' },
          { keys: ['Tab'], text: 'Next item; Shift+Tab the previous' },
          { keys: ['Q', 'E'], text: 'Previous and next type' },
          { keys: ['Shift+Q', 'Shift+E'], text: 'Previous and next category' },
          { keys: ['R'], text: 'Turn the piece' },
          { keys: ['B'], text: 'A line in hand: ground, bridge, tunnel' },
          { keys: ['U', 'Shift+U'], text: 'Upgrade and downgrade track' },
          { keys: ['X'], text: 'Demolish' },
          { keys: ['Right-click', 'Delete'], text: 'Remove' },
          { keys: ['Esc'], text: 'Close the tool' },
        ],
      },
      {
        title: 'Undo',
        rows: [
          { keys: ['Ctrl+Z'], text: 'Undo the last step' },
          { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], text: 'Redo it' },
        ],
      },
      {
        title: 'Mouse',
        rows: [
          {
            keys: ['Left-click'],
            text: 'Place the piece in hand, or pick a station, train or works',
          },
          { keys: ['Left-drag'], text: 'Lay track along the drag; let go to build it' },
          {
            keys: ['Right-click'],
            text: 'Cancel the tool; over a piece with a tool in hand it removes it (Ctrl+Z brings it back)',
          },
          { keys: ['Minimap click'], text: 'Move the camera there' },
          { keys: ['[', ']'], text: 'Drill: dig one floor shallower, one deeper' },
        ],
      },
    ],
    contractPolicy: 'Contract offers by rarity',
    contractPolicyHint:
      'Auto-accept takes the offer at once while your land has room for another active contract, and otherwise leaves it on the board; Ask leaves it on the board; Auto-deny drops it (free).',
    policy: { accept: 'Auto-accept', prompt: 'Ask', deny: 'Auto-deny' } as Record<string, string>,
    slots: 'Named saves',
    loadSlot: 'Load',
    deleteSlot: 'Delete',
    noSlots: 'No named saves yet. Use Save as... to make one.',
    saveAsOpens: 'Name this save in Saved games (32 characters)',
    slotSaved: (n: string) => `Saved as "${n}"`,
    /** Why Save now and Save as are off at the title screen with no game under it. */
    saveOff: 'No game is being played yet: Continue or start a new game, then save.',
    diagnostics: 'Copy diagnostics',
    diagnosticsHint:
      'Diagnostics = this save plus the traffic log (stuck episodes, blocked time, junctions). Paste it into a bug report.',
    copied: 'Copied to the clipboard',
    slotDeleted: (n: string) => `Deleted "${n}"`,
    confirmDelete: (n: string) => `Delete the save "${n}"?`,
    version: 'Save format',
    save: 'Save now',
    load: 'Load last save',
    newGame: 'New game',
    newGameNote: 'Generates a fresh map. Leave the seed empty for a random one.',
    seedPlaceholder: 'seed (optional)',
    confirmNew: 'Start a new game? The current save will be replaced on the next autosave.',
    supply: 'Production chain',
    transfer: 'Transfer',
    transferHint:
      'Export, Import and Copy diagnostics share this box: paste a save here to import it.',
    exportSave: 'Export to text',
    formatNote:
      'Every save carries a format version. Older saves are upgraded step by step on load; newer ones load as they are. Fields this build does not know are kept and written back.',
    olderToast: (v: number) => `Save converted from format v${v}: check the Notices`,
    newerToast: (v: number) => `Save from a newer build (format v${v}) loaded with defaults`,
    olderSave: (from: number, to: number, notes: string[]) =>
      `Deprecated save: written as format v${from}, loaded as v${to}. ${notes.length ? 'Filled in: ' + notes.join('; ') : 'Nothing needed filling in'}. Saving writes v${to}.`,
    newerSave: (from: number, to: number) =>
      `Save from a newer build: format v${from}, this build reads v${to}. Data it does not understand is kept and written back; features it relies on may be missing or defaulted.`,
    importSave: 'Import from text',
    confirmImport: 'Replace the current game with the pasted save?',
    saved: 'Game saved',
    migrated:
      'The map grew: your land now sits in the middle of a larger world. Trains returned to the depot.',
    loaded: 'Save loaded',
    saveFailed: 'Could not save (storage full or blocked)',
    /** A save the player asked for (Save now, Save as), refused because the game holds a NaN. */
    saveBroken: 'Could not save: the game holds a broken value. Your last save is kept.',
    /** An autosave refused for the same reason; shown once until some save has gone through. */
    autosaveBroken: 'Autosave stopped: the game holds a broken value. Your last save is kept.',
    /**
     * A save the game made on its own (the minute autosave, the ground stored on load) refused by
     * storage; shown once until some save has gone through.
     */
    autosaveFailed:
      'Autosave failed: storage is full or blocked, so progress since your last save is not kept. Deleting a named save can free space.',
    noSave: 'No save found',
    badSave: 'Save data unreadable',
  },
  saves: {
    autosave: 'Autosave',
    detail: (day: number, age: string, money: string) => `Day ${day} · ${age} · ${money}`,
    /** How long ago a save was written, from milliseconds; whole units, rounded down. */
    ago: (ms: number) => {
      if (!(ms >= 60_000)) return 'just now';
      const min = Math.floor(ms / 60_000);
      if (min < 60) return `${min} min ago`;
      const h = Math.floor(min / 60);
      if (h < 24) return `${h} h ago`;
      const d = Math.floor(h / 24);
      return `${d} day${d === 1 ? '' : 's'} ago`;
    },
    saved: (ago: string) => `saved ${ago}`,
    /**
     * Continue's time line at the title screen: it loads the stored game, which the minute
     * autosave and the pause menu's Save both write. A named save's row says `saved` instead.
     */
    lastAutosave: (ago: string) => `last autosave ${ago}`,
    /**
     * Continue over a game being played goes back to that game, not to a save; `ago` is when it
     * was last stored, null when it has not been.
     */
    inProgress: (ago: string | null) =>
      ago ? `in progress · last autosave ${ago}` : 'in progress',
    autosaveStatus: (on: boolean, ago: string | null) =>
      !on ? 'off' : ago ? `on · last saved ${ago}` : 'on · not saved yet',
    confirmOverwrite: (n: string) => `A save named "${n}" already exists. Replace it?`,
    /** Titles of the in-game dialog that asks before a save is replaced, deleted or loaded. */
    overwriteTitle: 'Replace save',
    deleteTitle: 'Delete save',
    loadTitle: 'Load save',
    importTitle: 'Import save',
    /** Asked before the settings screen's Load replaces a game in progress with the stored one. */
    confirmLoadLast: 'Load the last save? Unsaved progress in the current game is lost.',
    olderFormat: (v: number) => `format v${v}, upgraded on load`,
    newerFormat: (v: number) => `format v${v}, from a newer game`,
    refused: {
      json: 'That text is not save data.',
      notSave: 'That is not a Terepasztal save.',
      damaged: 'That save is damaged and was not loaded. Your game is unchanged.',
      storage: 'Could not store that save (storage full or blocked). Your game is unchanged.',
      tooLarge: "This save's map is larger than the game can build.",
    },
    /** `refund` is the money given back, formatted; with none its sentence is left out. */
    pruned: (list: string, refund: string) =>
      `This save held things the game no longer has. Removed: ${list}.${refund ? ` Refunded ${refund}.` : ''}`,
    /**
     * A loaded save stores the ground of `n` chunks in a form this game cannot read (damaged, or
     * written by a newer game): that land is generated again for this session, and the stored
     * ground is kept as it was.
     */
    groundUnreadable: (n: number) =>
      `The stored ground of ${n} chunk${n === 1 ? '' : 's'} of this map could not be read. That land was generated again for this session and may not match what was built on it; the stored ground is kept.`,
    /** The ground generated as a save loaded (an older save's, land the map grew) was not stored. */
    groundUnsaved:
      'Could not store the ground of the land just generated. It is stored with the next save that goes through.',
    /**
     * At start-up, `n` saves from before saves kept their ground could not be stored with it
     * (storage full or blocked); each gets it when it is loaded.
     */
    groundRefused: (n: number) =>
      `Storage is full or blocked: ${n} saved game${n === 1 ? '' : 's'} could not store the ground of ${n === 1 ? 'its' : 'their'} map. ${n === 1 ? 'It gets' : 'Each gets'} it when loaded.`,
  },
  /** The Saved games screen: one place to save under a name and to load. */
  savedGames: {
    title: 'Saved games',
    /** the empty named list, on the screen that has its own Save tab */
    noSaves: 'No named saves yet. Open the Save tab above and give one a name.',
    save: 'Save',
    load: 'Load',
    saveOff: 'No game is being played yet: Continue or start a new game, then save.',
    saveOffEditor: 'The level editor has no game to save: save the level from its own panel.',
    saveOffBankrupt: 'The game is over, so nothing is saved: the last save stays as it is.',
    saveAsWell: 'Save as',
    nameField: 'Save name',
    nameHint:
      'Click and type: 32 characters at most. Enter ends the typing, Esc gives the default back.',
    nameNote: 'Name for this save. An existing save with the same name is replaced.',
    clashNote: (n: string) => `Replaces the save "${n}" (asks first).`,
    pickNote: 'Click a save to use its name.',
    saveAsAction: 'Save as',
    saveAsHint: 'Save this game under the name',
    saveAsClash: 'Replace that save with this game; asks first',
    saveAsNoName: 'Type a name first',
    named: 'Named saves',
    autosave: 'Autosave',
    autosaveEvery: 'every minute',
    autosaveOff: 'off',
    noNamedPick: 'No named saves yet: this one will be the first.',
    /** The footer's line and the Load buttons' tips: what a load does where it is picked. */
    loadNote: {
      game: 'Loading replaces the game in progress (asks first).',
      stored:
        'Loading a named save replaces the saved game that Continue goes back to (asks first).',
      none: 'Loading starts the game at once.',
    },
    loadTip: {
      game: 'it replaces the game in progress, so it asks first',
      stored: 'it replaces the saved game that Continue goes back to, so it asks first',
      none: 'it starts the game at once',
    },
    loadThis: (effect: string) => `Load this save; ${effect}`,
    loadLastNone: 'No save found',
    loadLastStored: 'Load the autosave and play: what Continue loads',
    loadLastOver: 'Load the last save; it replaces the game in progress, so it asks first',
    deleteHint: 'Delete this save; asks first',
  },
  /** The New game screen. */
  newGameScreen: {
    title: 'New game',
    map: 'Map',
    seed: 'Seed',
    seedNote: 'Generates a fresh map. Leave the seed empty for a random one.',
    seedHint: 'Click and type: a number, or any text. Enter ends the typing.',
    start: 'Start',
    startHint: 'Start the new game',
    startAsks: 'Start the new game; it replaces the saved game, so it asks first',
    startAsksOver: 'Start the new game; it replaces the game in progress, so it asks first',
  },
  /** The picker shown after New game's Start (src/ui/difficultyScreen.ts): three cards, no second confirmation */
  difficulty: {
    title: 'Choose a difficulty',
    /** the pause menu's line: the difficulty this game is played on */
    playing: (name: string) => `Difficulty: ${name}`,
    subtitle: "This stays with your save. You can't change it later.",
    recommended: 'Recommended',
    pick: 'Play this',
    buildFrom: 'Build from',
    production: 'Production',
    changesTitle: 'What it changes',
    easy: {
      name: 'Easy',
      tagline: 'One shared stock',
      gist: 'Nothing to haul to build: all goods are shared at once, and production chains are short.',
      lines: [
        'Everything you produce goes straight into the shared stock.',
        'There are no warehouses.',
        'Production chains are short: fewer steps from raw material to finished goods.',
      ],
      changes: [
        'Start with $22,500 and twice the coal and water, but no wheat.',
        'Contracts pay 50% more and give you 50% longer.',
        'Events come half as often and never slow your line or your towns.',
        'Track wears half as fast, repairs cost half as much as on Normal.',
        'Trains burn 30% less fuel.',
        'Each age asks 30% less before you can enter it.',
        'No fine for a missed deadline, and none for cancelling.',
        'Land: $9,000 a chunk, dearer further out.',
      ],
      build: 'Shared stock',
      chain: 'Simple chains',
    },
    normal: {
      name: 'Normal',
      tagline: 'Haul it to the depot',
      gist: 'Your trains bring goods to a depot, and from there they can be used anywhere. Full production chains.',
      lines: [
        'Goods wait in warehouses and town stores until a train takes them to a depot.',
        'Goods in a depot can be spent anywhere.',
        'Towns draw what they lack from the shared stock.',
      ],
      changes: [
        'Start with $15,000.',
        'Contracts pay as listed, with the listed deadlines.',
        'Events as often as the game rolls them.',
        'Track wears at the normal rate; repairs cost 40% of the build price.',
        'Fuel as listed; the age goals as listed.',
        'Missed deadline: 15% of the payout; cancelling, half.',
        'Land: $12,000 a chunk, dearer further out.',
      ],
      build: 'Shared stock',
      chain: 'Full chains',
    },
    hard: {
      name: 'Hard',
      tagline: 'Every store on its own',
      gist: 'No shared stock: every store keeps its own goods, so you plan every supply line. Full production chains.',
      lines: [
        'There is no shared stock. Each store keeps its own goods.',
        'Building sites get their material from a store within 24 tiles.',
        'Towns must be supplied by train.',
      ],
      changes: [
        'Start with $9,500.',
        'Contracts pay 25% less, and deadlines are 20% shorter.',
        'Events come 50% more often, hit the line and the towns harder, and one left to run out costs cash.',
        'Track wears 50% faster, and repairs cost 60% of the build price.',
        'Trains burn 20% more fuel.',
        'Each age asks 30% more before you can enter it.',
        'Missed deadline: 30% of the payout; cancelling, half.',
        'Land: $16,000 a chunk, dearer further out.',
      ],
      build: 'Stores within 24 tiles',
      chain: 'Full chains',
    },
  },
  /** The screen money reaching 0 ends the game with. */
  bankrupt: {
    title: 'Bankrupt',
    lead: 'The money has run out, and the game is over.',
    day: 'Day reached',
    earned: 'Earned in all',
    note: 'The last save is still kept: load it, or go back to the main menu.',
  },
  menu: {
    tagline: 'Rails, contracts and industry',
    continue: 'Continue',
    newGame: 'New game',
    tuning: 'Game tuning',
    content: 'Content editor',
    credits: 'Credits',
    /** One entry for the two tools that change the rules instead of playing them. */
    sandbox: 'Sandbox',
    sandboxTip: 'Game tuning and the Content editor',
    sandboxNote: 'Tools that change the rules of the game rather than play it.',
    tuningHint: 'Sliders for the game rules, and saved presets',
    contentHint: 'The locomotives, wagons, goods and buildings as tables you can edit',
    newGameHint: 'A fresh map: a seed, then a difficulty',
    savedGamesHint: 'Load the autosave or a named save; delete named saves',
    levelsHint: 'Hand-made maps: play, edit, create or import one',
    /** The Continue button's tips: at boot, over a game in play, and with no save. */
    continueStored: 'Load the saved game and play on, at 1×',
    continueLive: 'Back to the game in progress, as you left it: the same speed, paused or running',
    continueNone: 'No save found. Start a new game, or load a saved one.',
    noSaveLine: 'No save found',
    modified: '(modified)',
    levels: 'Levels',
    noLevels: 'No saved levels yet. Create one below or import a level.',
    levelStations: (n: number) => `${n} station${n === 1 ? '' : 's'}`,
    play: 'Play',
    edit: 'Edit',
    delete: 'Delete',
    deleteLevelTitle: 'Delete level',
    confirmDelete: (n: string) => `Delete level "${n}"?`,
    playLevelTitle: 'Play level',
    editLevelTitle: 'Edit level',
    /** The editor's play test: its question replaces the stored game. */
    playTestTitle: 'Play test',
    newLevel: 'New level',
    blank: 'Blank',
    generated: 'Generated',
    importLevel: 'Import level',
    importHint: 'Paste a level JSON here',
    /** The Import level well's tooltip, for the box. */
    importBoxHint:
      'A level exported from the level editor; a level with the same id is replaced. Click, then paste (Ctrl+V) or type. Enter ends the typing.',
    importButtonHint: 'Add the level to the list',
    importEmptyHint: 'Paste a level JSON first',
    /** Asked before a pasted level takes the place of one of the same id. */
    replaceLevelTitle: 'Replace level',
    confirmReplaceLevel: (n: string) =>
      `A level with this id is already in the list ("${n}"). Replace it?`,
    /** The import could not be kept: storage is full or blocked. */
    importFailed: 'Could not keep the level (storage full or blocked)',
    levelSize: 'Size',
    levelMap: 'Map',
    levelBlankNote: 'A blank map of grass to paint and build on in the level editor.',
    levelGeneratedNote: 'A generated map from the seed, to change in the level editor.',
    newLevelHint: 'Open the level editor on the new map',
    playLevelHint: 'Play this level',
    playLevelAsks: 'Play this level; it replaces the saved game, so it asks first',
    playLevelOver: 'Play this level; it replaces the game in progress, so it asks first',
    editLevelHint: 'Open it in the level editor',
    deleteLevelHint: 'Delete this level; asks first',
    /** A new level's name until it is given one; `date` as the browser writes it. */
    levelDefaultName: (date: string) => `Level ${date}`,
    /** The Map choice of New level: size is "64 x 64", as the list's "64x64" is the game's own. */
    levelSizeOption: (n: number) => `${n} x ${n}`,
    paused: 'Paused',
    resume: 'Resume',
    saveAs: 'Save as...',
    loadGame: 'Load game',
    savedGames: 'Saved games',
    noSaves: 'No named saves yet. Use "Save as..." in the pause menu.',
    day: (d: number) => `Day ${d}`,
    confirmLoad: (n: string) => `Load "${n}"? Unsaved progress in the current game is lost.`,
    /** Loading a named save when no game is being played: it still replaces the stored game. */
    confirmLoadStored: (n: string) =>
      `Load "${n}"? It replaces the saved game that Continue goes back to.`,
    backToEditor: 'Back to editor',
    mainMenu: 'Main menu',
    /** New game, Play level and the editor's play test over a stored game, with none being played. */
    confirmReplace: 'This replaces the current saved game. Continue?',
    /**
     * New game and Play level over a game being played: it is replaced, whether or not a stored
     * game exists (`stored`), and only a stored game may be called saved.
     */
    confirmReplaceGame: (stored: boolean) =>
      stored
        ? 'This replaces the game in progress and the saved game. Progress since the last save or autosave is lost. Continue?'
        : 'This replaces the game in progress, which has not been saved or autosaved. Its progress is lost. Continue?',
    /** Edit level and New level over a game being played: it is left, the stored game is kept. */
    confirmLeaveGame:
      'This leaves the game in progress. Progress that is not saved or autosaved is lost. Continue?',
    menuButton: 'Menu',
    menuKeyHint: 'Esc opens and closes the menu when no tool is in hand',
    supply: 'Production chain',
    /** The New game block's choice of the rules the game starts with, shown once a tuning is saved. */
    newGameTuning: 'Tuning',
    newGameTuningHint:
      'The rules the new game starts with: the shipped rules, or a tuning kept in Game tuning',
    shippedRules: 'Shipped rules',
    /** `n` is the pick as it was named; the game was not started. */
    tuningUnusable: (n: string) =>
      `The tuning "${n}" could not be used, so no new game was started`,
    supplyModes: { simple: 'Simple', full: 'Full' } as Record<string, string>,
    supplyHint: {
      simple:
        'Kiln, grinder and refinery make coal, iron and oil from stored goods; diesels burn oil.',
      full: 'Collieries on hills, iron and copper mines, ironworks, oil derricks on seeps, a refinery making diesel, sand for grip and copper wire. Warehouses refuel only from what trains bring.',
    } as Record<string, string>,
  },
  credits: {
    title: 'Credits',
    intro: 'Terepasztal is built with the work of these creators. Thank you!',
    required: 'Used under a licence that asks for credit',
    requiredNote:
      "Changes: each model was cleaned up, scaled, repainted where needed and rendered into the game's sprites.",
    thanks: 'With thanks',
    thanksNote: 'These licences ask for no credit; their creators are listed here with our thanks.',
    by: (author: string) => `by ${author}`,
    usedFor: (names: string) => `In the game: ${names}`,
    source: 'Source',
    licence: 'Licence',
    /** a credit's kind, as `src/data/credits.json` names it */
    kind: { '3D model': '3D model', Music: 'Music', Icons: 'Icons', Fonts: 'Fonts' } as Record<
      string,
      string
    >,
  },
  prompt: {
    ok: 'OK',
    keep: 'Keep',
    yes: 'Yes',
    no: 'No',
    /** The answers of the dialog name what they do. */
    delete: 'Delete',
    load: 'Load',
    replace: 'Replace',
    import: 'Import',
    start: 'Start',
    play: 'Play',
    edit: 'Edit',
    leave: 'Leave',
    discard: 'Discard',
    buy: 'Buy',
  },
  kit: {
    esc: 'Esc',
    back: 'Back',
    close: 'Close',
    done: 'Done',
    backHint: 'Back · Esc',
    /** The × of a screen, with the hotkey that closes it too. */
    closeHint: (key: string | null) =>
      key && key !== 'Esc' ? `Close · Esc or ${key}` : 'Close · Esc',
    hotkey: (key: string) => `Hotkey: ${key}`,
    pausedHint:
      'The clock stands still while this screen is open, because it asks you to decide something. It goes on when you close it.',
    /** the running clock in the header of a screen that only shows things */
    runningHint: 'Time keeps running while this screen is open. Space pauses it.',
    clear: 'Clear',
  },
  editor: {
    fillAsk: 'Everything built and painted on the map is cleared. Fill it?',
    fillYes: 'Fill',
    stretchHolds: 'A bridge or a tunnel stands here: take it down before the ground changes',
    terrainDesc: 'Paint this terrain. Anything built on the tile is cleared.',
    title: 'Level editor',
    name: 'Name',
    size: 'Size',
    description: 'Description shown in the level list',
    start: 'Player start',
    startTier: 'Start age',
    brush: 'Terrain brush',
    brushHint:
      'Pick a terrain in the toolbar, drag to paint. Painting clears anything built on the tile.',
    fill: (t: string) => `Fill ${t}`,
    regenerate: 'Regenerate map',
    file: 'Level',
    save: 'Save level',
    saveAs: 'Save as...',
    playTest: 'Play test',
    exit: 'Exit to menu',
    saved: (n: string) => `Level "${n}" saved`,
    saveFailed: 'Could not save the level (storage full?)',
    badLevel: 'That is not a level file',
    unsaved: 'Unsaved changes will be lost. Continue?',
    unsavedTitle: 'Unsaved changes',
    hint: 'Editor: free building, all regions open, clock stopped. Esc for the menu.',
    terrain: 'Terrain',
    levelDown: 'Level -',
    levelUp: 'Level +',
    newName: 'Level name',
  },
  tuning: {
    title: 'Game tuning',
    newGameOnly: 'new game',
    note: 'Values tagged new game count only when a new game starts from a tuning that sets them.',
    reset: 'Reset this game to shipped rules',
    scope:
      'Changes apply to the game in play and are saved with it; they do not change what new games start from. A tuning kept as a preset can be picked under New game on the title screen.',
    presets: 'Presets',
    presetName: 'Preset name',
    savePreset: 'Save as preset',
    loadPreset: 'Load',
    deletePreset: 'Delete',
    noPresets: 'No presets yet. Save the current rules under a name to keep them.',
    overwritePresetTitle: 'Replace preset',
    confirmOverwritePreset: (n: string) => `A preset named "${n}" already exists. Replace it?`,
    deletePresetTitle: 'Delete preset',
    confirmDeletePreset: (n: string) => `Delete the preset "${n}"?`,
    presetSaved: (n: string) => `Preset "${n}" saved`,
    presetSaveFailed: (n: string) => `Could not save the preset "${n}" (storage full or blocked)`,
    loadPresetTitle: 'Load preset',
    confirmLoadPreset: (n: string) =>
      `Load the preset "${n}"? It replaces the tuning of the game in play and changes nothing for new games.`,
    presetLoaded: (n: string) => `Preset "${n}" loaded`,
    presetDeleted: (n: string) => `Preset "${n}" deleted`,
  },
  content: {
    title: 'Content editor',
    tabs: {
      locomotives: 'Locomotives',
      wagons: 'Wagons',
      cargo: 'Cargo',
      stations: 'Stations',
      contracts: 'Contracts',
      decor: 'Decor',
      buildings: 'Buildings',
      track: 'Track',
      crafting: 'Crafting',
      houses: 'Houses',
      landmarks: 'Landmarks',
      events: 'Events',
      situations: 'Situations',
    } as Record<string, string>,
    customActive: 'Custom content active',
    shipped: 'Shipped content',
    /** tooltip of a tab whose table this session loaded from a stored edit */
    customTab: 'Runs on your stored edit of this table',
    setAsideTitle: 'Stored edits not applied this session. Apply or Reset deletes them for good.',
    setAsideStale: (tab: string) => `${tab}: the shipped table changed after this edit was made`,
    setAsideInvalid: (tab: string, problems: string) =>
      problems ? `${tab}: the edit is invalid (${problems})` : `${tab}: the edit is invalid`,
    levels: 'Level table',
    entries: 'Entries',
    config: 'Configuration',
    duplicate: 'Duplicate',
    remove: 'Remove',
    add: 'Add entry',
    /** an optional field the entry leaves out: the game's own default applies */
    unset: 'default',
    /** a locomotive without its own length is as long as its size */
    unsetLength: 'from size',
    /** an optional flag set on the entry */
    flagOn: 'yes',
    flagOff: 'no',
    transfer: 'Transfer',
    /** After Import JSON: how many of the bundle's tables came in; Apply keeps them. */
    imported: (n: number) =>
      `${n} table${n === 1 ? '' : 's'} imported into the editor. Apply keeps them.`,
    export: 'Export JSON',
    import: 'Import JSON',
    jsonHint: 'bundle JSON',
    badJson: 'Invalid JSON',
    reset: 'Reset to shipped data',
    resetTitle: 'Discard custom content',
    confirmReset: 'Discard all custom content and reload?',
    apply: 'Apply and reload',
    /** The footer's line while nothing is wrong: what Apply does. */
    applyNote: 'Applying reloads the page; a game in play is saved first.',
    /** Apply waits: `n` boxes hold a value the form could not read, framed red. */
    refusedValues: (n: number) =>
      `${n} value${n === 1 ? '' : 's'} could not be read (the red box${n === 1 ? '' : 'es'}): fix ${n === 1 ? 'it' : 'them'} first`,
    /** After Import JSON: tables whose shape the editor cannot read were left out. */
    skipped: (n: number) =>
      `${n} table${n === 1 ? '' : 's'} left out: not in the shape the editor reads.`,
    /** In place of a table the editor cannot draw. */
    badShape:
      'This table is not in the shape the editor reads. Reset to shipped data, or import a corrected one.',
  },
  train: {
    title: 'Train',
    /** under a train's status: why it never loads, and how a loading train is doing */
    noWagonFor: (cargo: string) => `No wagon for ${cargo}`,
    loadingFill: (have: number, cap: number, cargo: string) => `Loading ${have}/${cap} ${cargo}`,
    leavesIn: (time: string) => `leaves in about ${time}`,
    /** a train held up by one ahead of it: whom it waits for, and why that one stands */
    waitingBehind: (name: string) => `Waiting behind ${name}`,
    waitingBehindLoading: (name: string) => `Waiting behind ${name}, which is loading`,
    consist: 'Consist and tanks',
    tripStats: 'Loop statistics',
    gone: 'This train is no longer in service.',
    overview: 'Overview',
    performance: 'Performance',
    status: 'Status',
    tanks: 'Tanks',
    tilesPerSecond: 'tiles/s',
    tilesPerSecondSq: 'tiles/s²',
    tile: 'tile',
    staticTag: 'static',
    engineModes: 'Engine modes',
    engineMode: 'Mode',
    engineOf: (i: number, n: number) => `engine ${i} of ${n}`,
    wagonOf: (i: number, n: number) => `wagon ${i} of ${n}`,
    speedAndPower: 'speed and power',
    capacity: 'capacity',
    type: 'Type',
    carries: 'Carries',
    size: 'Size',
    refuelCart: 'Refuelling cart',
    cargoAboard: 'Cargo aboard',
    runningEmpty: 'Running empty.',
    controlClassLabel: 'Control class',
    levelBase: 'Lv 1 · the model as built',
    levelGain: (level: number, pct: number, what: string) => `Lv ${level} · +${pct} % ${what}`,
    noTanks: 'No fuel or water tanks: an electric train runs on the wire.',
    tanksFull: 'The tanks are full.',
    nameEmpty: 'A train needs a name.',
    noColour: 'That is not one of the colour codes.',
    /** the colour codes, in the order of `TRAIN_COLOURS` */
    colour: ['grey', 'red', 'amber', 'green', 'blue', 'violet'],
    state: 'State',
    note: 'Note',
    speed: 'Top speed',
    crew: 'Crew',
    haul: 'Hauled weight / engine power (t)',
    engines: 'Engines',
    fuel: 'Fuel',
    water: 'Water',
    oil: 'Oil',
    power: 'Power',
    stockPower: (n: number) => `${n} on the grid`,
    battery: 'Battery carts',
    effort: 'Tractive effort',
    mass: 'Mass',
    acceleration: 'Acceleration',
    pulling: (n: number) => `${n} pulling`,
    locoLevel: (name: string, level: number) => `${name} Lv${level}`,
    standby: 'Standby',
    engage: 'Engage',
    perTile: 'Use per tile',
    range: 'Range on current tanks',
    tiles: 'tiles',
    routing: 'Routing',
    /** the crew owes more than a day of food (`Train.hungry`) */
    hungry: 'Crew hungry: runs slower until it reaches a store with food',
    clickHint: 'Click to select',
    /** the train tooltip's state and the station the train heads for */
    toward: '{state} → {station}',
    weightPower: (weight: number, power: number) => `${weight} / ${power} t`,
    mode: {
      schedule: 'Schedule',
      transport: 'Transport',
      contract: 'Contract',
      freight: 'Freight',
      maintenance: 'Maintenance',
    } as Record<string, string>,
    modeHint: {
      schedule: 'Follows the stop list below exactly.',
      transport: 'Dynamic: passengers between Stations.',
      contract: 'Dynamic: carries accepted contracts from origin to destination.',
      freight:
        'Dynamic: fullest pile first, tops up at another producer while room is left. The goods go to a store with room (depot, warehouse or Townhouse); nothing is taken out of a depot. Re-plans at every stop and refuels on its own.',
      maintenance:
        'Dynamic: looks after the track. Needs a maintenance wagon in the train; the train leaves this mode when the wagon is taken off.',
    } as Record<string, string>,
    lastLoop: 'Last loop',
    currentLoop: 'Current loop',
    noTrip: 'No completed loop yet.',
    distance: 'Distance',
    fuelUsed: 'Consumed',
    refuelled: 'Refuelled',
    gathered: 'Gathered',
    delivered: 'Delivered',
    worth: 'Goods worth',
    income: 'Income (fares, contract payouts)',
    emergency: 'Emergency refuel (2x cost)',
    emergencyHint:
      "Fills the tanks at double cost from the store in reach of the train: its town's, or the " +
      'nearest one within building reach. Its crew pays what it owes there.',
    /** Easy and Normal: the same button, the global stock behind the store */
    emergencyHintStock:
      'Fills the tanks at double cost from the store that supplies the train, and from the global ' +
      'stock for what that lacks. Its crew pays what it owes there.',
    emergencyDone: (s: string) => `Delivered by road: ${s}`,
    emergencyNone: 'Nothing to send in the store in reach',
    /** Easy and Normal: the store and the stock together hold too little to fill every tank */
    emergencyNoneStock:
      'The store and the global stock together hold too little to fill every tank; nothing was sent',
    emergencyNoStore: 'No store in reach of the train to send from',
  },
  market: {
    title: 'Market',
    /** the button of the toast at the first delivery of a good (the goal line says why) */
    sellThat: (good: string) => `Sell ${good}`,
    resource: 'Resource',
    have: 'In store',
    buyPrice: 'Buy price',
    sellPrice: 'Sell price',
    buy: 'Buy',
    sell: 'Sell',
    full: 'The store is full',
    nothingToBuy: 'Nothing to buy',
    nothingToSell: 'None in the store to sell',
    /** the market's head: the store it buys into and sells from (the selected one) */
    store: (label: string) => `Trading at ${label}.`,
    /** added to `store` on Hard only, where each store trades for itself */
    pickStore: 'Pick another store in Fleet or on the map.',
    /** the store the standing deals settle with (`TradeDesk.storeKey`) */
    dealsAt: (label: string) => `Deals settle at ${label}`,
    trend: 'Trend',
    driftPct: (p: number) => `${p >= 0 ? '+' : ''}${p}%`,
    /** read through `driftHint`: the fuels of this game's chain, the band of `DRIFT_MAX` */
    driftHint: (goods: string, pct: number) =>
      `Fuel prices (${goods}) wander up to ±${pct}% on a slow weekly walk. Buying what ran out raises any good's price, and it slides back when the buying stops.`,
    hint: 'Prices are per unit. A store holds up to its cap of each good.',
    autoBuy: 'Auto',
    /** the tooltip of the Auto column's heading: what the switch does, in one sentence */
    autoBuyTip: 'Auto-buy: buys this good at the market price by itself whenever it runs out.',
    autoBuyHint:
      'Auto-buy: when this good runs out it is bought at the market price, for works and trains alike, and the price climbs. Costly, and it can end in bankruptcy.',
    autoBuyFood: "The population's food is always bought when it runs out.",
    deals: 'Standing deals',
    spot: 'Spot prices',
    noStore: 'There is no store yet. Build a depot, a warehouse or a townhouse.',
    dealsHint: (d: number) =>
      `Buy or sell a set amount every ${d} day${d === 1 ? '' : 's'}, settled automatically at a slightly better rate than the spot market. Buying stops at the store's cap or when funds run out; selling takes what is on hand.`,
    dealBuy: 'Buy / cycle',
    dealSell: 'Sell / cycle',
    perCycle: 'Money / cycle',
    dealSummary: (v: string, days: number) =>
      `Net ${v} per cycle · next settlement in ${days} day${days === 1 ? '' : 's'}`,
    settled: (lines: string) => `Trade deals settled: ${lines}`,
  },
  res: {
    /** what a resource is spent on, a few words each: the tooltip's last row */
    neededFor: 'Needed for',
    makes: 'Makes',
    needs: {
      water: 'Steam engines',
      food: 'Residents · crews',
      stone: 'Trains · track · buildings',
      wood: 'Trains · buildings',
      coal: 'Trains · steam engine fuel',
      oil: 'Diesel engine fuel',
      iron: 'Trains · switches · signals',
      power: 'Electric engines',
      diesel: 'Diesel engine fuel',
      sand: 'Grip',
      wire: 'Electrification',
      uranium: 'Fuel rods',
      fuel_rod: 'Reactors · atomic engines',
      money: 'Recipes · land · goods',
    } as Record<string, string>,
    power: 'Power (battery)',
    population: 'Population',
    people: 'People',
    /** the population tooltip: food eaten, as "Eats: 12.0 food / week" */
    eats: 'Eats',
    perWeek: '/ week',
    /** the passengers tooltip: travellers waiting at the player's stations */
    waiting: 'Waiting at stations',
    famine: `NO ${goodOf('wheat')}`,
    openMarket: 'Open the market',
    have: 'In store / cap',
    /** the top bar's card: the good in every store together */
    allStores: (n: number) => `All stores: ${n}`,
    /** the same card: whose stock the bar shows, which Fleet picks */
    shownStore: (name: string) => `The bar shows: ${name}`,
    producedDay: 'Received / last week',
    consumedDay: 'Spent / last week',
    /**
     * The top bar's daily rate: what is made, used and taken, per game day, over the last days (at
     * most seven). The number beside a stock is the net of them; building is kept out of it.
     */
    netDay: 'Net / day',
    madeDay: 'Made / day',
    trainsInDay: 'Delivered by trains / day',
    usedDay: 'Used / day',
    trainsOutDay: 'Taken away by trains / day',
    builtToday: 'Spent on building today',
    /** the funds' rows, by what the money was for (`LedgerKind`); building is shown but not in the net */
    money: {
      sales: 'Sales / day',
      contracts: 'Contract payouts / day',
      fares: 'Fares / day',
      town: 'Sold to townspeople / day',
      gains: 'Rewards and gifts / day',
      purchases: 'Goods bought / day',
      upkeep: 'Upkeep and repairs / day',
      fines: 'Fines / day',
      losses: 'Losses from events / day',
      build: 'Spent on building / day',
      unbuild: 'Handed back by demolition / day',
    },
    netHint: 'Made and delivered, less used and taken away. What building takes is not counted.',
    /** a rate is averaged over the days there are: "the last 3.5 days" */
    netWindow: (days: string) => `Over the last ${days} game days`,
    /** the tooltip of a good being bought because it ran out: what that costs a game minute */
    buying: 'Being bought, money / game minute',
    buyingHint:
      'It ran out, so it is bought at the market price, and the price climbs. The cost is added up over the last game minute (60 s of game time, which passes faster at higher speeds).',
    /** the resource tooltip's links: what makes it, what uses it, where trains take it */
    madeBy: 'Made by',
    usedBy: 'Used by',
    takenAt: 'Trains take it at',
    funds: 'Funds',
  },
  /** train classes (specs/track-classes.md): the smallest track line a vehicle runs on */
  trainClass: {
    corvette: 'Corvette',
    frigate: 'Frigate',
    destroyer: 'Destroyer',
    cruiser: 'Cruiser',
    carrier: 'Carrier',
    hydrofoil: 'Hydrofoil',
    submarine: 'Submarine',
  } as Record<string, string>,
  /** tooltips of the line and class badges (src/ui/lineBadge.ts) */
  badge: {
    line: (cls: string) => `Built for ${cls} class trains.`,
    cls: (cls: string) => `${cls} class`,
    step: (step: number, of: number, line: string) =>
      `Size ${step} of ${of}. Needs ${line} or bigger.`,
    carrier: (step: number, of: number, line: string) =>
      `Size ${step} of ${of}, reactor-powered. Needs ${line}.`,
    ownNetwork: (line: string) => `Runs only on ${line}.`,
    age: 'Available from this age.',
    rarity: 'How rare the model is.',
    contractRarity: 'How rare the contract is.',
  },
  compat: {
    wrongNetwork: (line: string) => `not built for ${line}`,
    tooBig: (cls: string, line: string) => `${article(cls)} ${cls} is too big for ${line}`,
    runsOn: (cls: string, lines: string[]) =>
      lines.length ? `${cls} · runs on ${lines.join(', ')}` : `${cls} · runs on no track yet`,
    foreAft: (v: number, t: number) =>
      `bogies slide ${v.toFixed(2)} tiles along the body, limit ${t.toFixed(2)}`,
    gap: (v: number, t: number) =>
      `body sits ${v.toFixed(2)} tiles off the rail, limit ${t.toFixed(2)}`,
    lateral: (v: number, t: number) =>
      `centre bogie sits ${v.toFixed(2)} tiles off its socket, limit ${t.toFixed(2)}`,
    cannotUse: (name: string, cls: string, why: string) => `${name} cannot run on ${cls}: ${why}`,
    /** how a refusal names a gate: `gateNamed` says it by its side instead (src/ui/depotView.ts) */
    gateLabel: (x: number, y: number) => `Gate ${x},${y}`,
    gateNamed: (side: string) => `${side.charAt(0).toUpperCase()}${side.slice(1)} gate`,
    gateClass: (x: number, y: number, present: string, name: string, needs: string) =>
      `Gate ${x},${y}: ${present}; ${name} needs ${needs}`,
    gateNoTrack: (x: number, y: number) => `Gate ${x},${y}: no track`,
    gateStub: (x: number, y: number) => `Gate ${x},${y}: the track ends right after the gate`,
    gateTrainAhead: (x: number, y: number) =>
      `Gate ${x},${y}: a train stands in the way just past the gate`,
    gateRoom: (x: number, y: number, run: number, need: number) =>
      `Gate ${x},${y}: ${run.toFixed(1)} tiles of run, the consist is ${need.toFixed(1)} long`,
    gateRoomTrain: (x: number, y: number, run: number, need: number) =>
      `Gate ${x},${y}: a train stands in the way after ${run.toFixed(1)} tiles, the consist is ${need.toFixed(1)} long`,
    gateBusy: (x: number, y: number) => `Gate ${x},${y}: a train stands on it`,
    gateNoRoute: (x: number, y: number, s: string) =>
      `Gate ${x},${y}: no route to ${s} the consist may use`,
    blockedAt: (name: string, x: number, y: number, cls: string) =>
      `${name} cannot pass ${cls} at ${x},${y}`,
    deployable: 'Can roll out here',
  },
  fleet: {
    noDepot: 'Build a depot first: trains roll out of one',
    mixedGauge: 'A train cannot mix Narrow Gauge and standard stock.',
    mixedGaugeTrain: 'Narrow Gauge and standard stock in one train: recall it and build it again',
    wrongDepot: (name: string) => `${name} builds only trains of its own gauge.`,
    noNarrowDepot: 'Build a Narrow Depot first: Narrow Gauge trains roll out of one',
    noMaglevDepot: 'Build a Maglev Depot first: maglev sets roll out of one',
    noTubeTerminal: 'Build a Tube Terminal first: pods roll out of one',
    depotBusy: (n: string) => `Every gate at ${n} has a train on it`,
    depotNoGate: (n: string) => `${n} has no track at its gates`,
    depotNoRoute: (d: string, s: string) =>
      `No free gate at ${d} connects to ${s}. Lay track from a gate, or wait for a gate to clear.`,
    needLoco: 'A train needs at least one locomotive',
    tooManyLocos: (n: number) => `At most ${n} locomotives`,
    tooManyWagons: (n: number) => `At most ${n} wagons`,
    locoUnavailable: 'Locomotive unavailable',
    wagonUnavailable: 'Wagon unavailable',
    tooHeavy: (w: number, p: number) => `Wagons weigh ${w} t, engines haul ${p} t`,
    needTwoStops: 'Route needs at least two stations',
    needMaintenanceWagon: 'Maintenance needs a maintenance wagon in the train',
    missingStation: 'Missing station',
    noPlatform: (n: string) => `${n} has no platform track`,
    platformBusy: (n: string) => `A train stands on every platform at ${n}`,
    cannotPlace: 'Could not place train',
  },
  topbar: {
    /** the menu bar's entries (src/ui/menuBarModel.ts) */
    menuTip: 'Menu · Esc',
    audio: 'Audio',
    fleet: 'Fleet',
    economy: 'Economy',
    view: 'View',
    guide: 'Guide',
    /** their rows */
    save: 'Save',
    depot: 'Depot',
    /** the Fleet menu's line of a depot, right of its name */
    depotDetail: (gauge: string, trains: number) =>
      `${gauge} · ${trains} ${trains === 1 ? 'train' : 'trains'}`,
    depotHint: 'Open the Depot on this one and show its store on the resource bar',
    signals: 'Signals',
    contracts: 'Contracts',
    contractSettings: 'Contract settings',
    crafting: 'Crafting',
    roster: 'Roster',
    market: 'Market',
    research: 'Research',
    overview: 'Overview map',
    settings: 'Settings',
    cheat: 'Cheat',
    cheated: '+$10,000 and every resource topped up',
  },
  stores: {
    grid: 'Power grid',
    global: 'Global stock',
    /** the eaters at a store went short for too long (`StoreRegistry.tickUpkeep`) */
    famine: (name: string) => `${name}: the crews are out of food: production halved`,
    /** a store in famine has food again, or nobody left to feed */
    fed: (name: string) => `${name}: food is back; crews are fed again`,
    /** a works with no store in reach (`StoreRegistry.worksStore`) */
    noStoreNear: (range: number) => `No store within ${range} tiles`,
    /** a construction site short of material; `what` lists the goods and the units still to come */
    siteWaits: (what: string) => `Waiting for material: ${what}`,
  },
  town: {
    title: 'Towns',
    gone: 'That town is gone',
    nameEmpty: 'A town needs a name',
    none: 'No towns yet. Place a Townhouse, then a House and a warehouse within 7 tiles of it.',
    people: 'people',
    summary: (st: number, works: number, houses: number) =>
      `${st} station${st === 1 ? '' : 's'}, ${works} works, ${houses} house${houses === 1 ? '' : 's'}`,
    needs: (house: boolean, wh: boolean) =>
      `Not founded yet: needs ${[house ? 'a House' : '', wh ? 'a warehouse' : ''].filter(Boolean).join(' and ')} within 7 tiles`,
    /** the town store's fullest good against its cap per good */
    store: (fullest: number, cap: number) => `Store: up to ${fullest} of a good, cap ${cap} each`,
    /** the town's weekly balance: a row per good under these three heads */
    balance: 'Balance per week',
    made: 'Makes',
    used: 'Uses',
    net: 'Net',
    noBalance: 'Makes and uses nothing yet',
    /** power among what a town makes or uses, lowercase like the cargo names beside it */
    power: 'power',
    go: 'Go',
    rename: 'Rename',
    namePrompt: 'Name the town',
    nameHint:
      'Every station inside the town carries this name. Change it any time from the town panel.',
    renamed: (n: string) => `Town renamed to ${n}`,
    founded: (n: string) => `${n} is a town now`,
    housing: (res: number, cap: number, building: number) =>
      `Housing: ${res} / ${cap}${building ? ` (+${building} under construction)` : ''}`,
    growth: (perWeek: number) => `Growth: +${perWeek} people / week`,
    noGrowth: 'Growth: none (no food)',
    growthCapped: 'Growth stops at available housing capacity; food is required',
    growthShort: (goods: string) => `Growth: none (short of ${goods})`,
    capacityHint: 'Build or upgrade Houses to increase capacity',
    fullHousing: 'Housing full; build or upgrade Houses to provide room',
    newcomers: (town: string, n: number) => `${n} newcomers moved into ${town}`,
    firstTrain: (town: string, n: number) =>
      `The first train reached ${town}: ${n} newcomers moved in`,
  },
  /** The Laboratory's research (src/ui/researchView.ts) */
  research: {
    title: 'Research',
    fields: {
      track: 'Track and Traffic',
      machine: 'Engines and Energy',
      town: 'Town and Industry',
    },
    cards: {
      ballast: {
        name: 'Crushed Ballast',
        effect: 'Rain, snow and fog no longer slow your trains.',
      },
      salvaged_rail: {
        name: 'Salvaged Rail',
        effect: 'Removed track gives back its full list price, worn track less.',
      },
      forest_trail: {
        name: 'Forest Trail',
        effect: 'Narrow Gauge costs on any ground what it costs on grass.',
      },
      feedwater_heater: {
        name: 'Feedwater Heater',
        effect: 'Steam engines use half the water.',
      },
      wood_firing: {
        name: 'Wood Firing',
        effect: 'With no coal in store, steam engines burn wood.',
      },
      big_tender: {
        name: 'Big Tender',
        effect: 'Steam engines carry twice the coal and water.',
      },
      market_day: {
        name: 'Market Day',
        effect: 'One day a week residents pay 50% more and the market 25% more.',
      },
      winter_crops: {
        name: 'Winter Crops',
        effect: 'Harvesters make as much in winter as in spring.',
      },
      tiled_stove: {
        name: 'Tiled Stove',
        effect: 'Homes need no more heating in winter than in autumn.',
      },
      braced_bridges: {
        name: 'Braced Bridges',
        effect: 'Bridges carry half as much again, and slow no train.',
      },
      treated_sleepers: {
        name: 'Treated Sleepers',
        effect: 'Track wears only under trains, not with time.',
      },
      loading_cranes: {
        name: 'Loading Cranes',
        effect: 'Freight is loaded and unloaded twice as fast.',
      },
      oil_firing: {
        name: 'Oil Firing',
        effect: "With no coal in store, steam engines burn the diesels' fuel.",
      },
      multiple_control: {
        name: 'Common Control',
        effect: 'Double-headed trains pull with full effort from every engine.',
      },
      hill_gearing: {
        name: 'Hill Gearing',
        effect: 'Climbs slow a train half as much.',
      },
      overflow_sales: {
        name: 'Overflow Sales',
        effect: 'What a full store has no room for is sold at market price.',
      },
      open_during_works: {
        name: 'Open During Works',
        effect: 'Stations and works stay open while they are upgraded.',
      },
      distance_fares: {
        name: 'Distance Fares',
        effect: 'Fares grow twice as fast with the distance.',
      },
    },
    /** the small research a field repeats once its deck is empty */
    repeat: {
      track: { name: 'Loading Drill', effect: (pct: number) => `+${pct}% loading speed.` },
      machine: { name: 'Thrifty Firing', effect: (pct: number) => `Engines use ${pct}% less.` },
      town: { name: 'Better Trade', effect: (pct: number) => `+${pct}% paid by residents.` },
    },
    rounds: (name: string, n: number) => `${name} ×${n}`,
    pickOne: 'Pick one',
    each: 'each costs',
    take: 'Take goods',
    takeOf: (field: string) => `Take goods: ${field}`,
    offHint: 'Off: its goods go to contracts and the store.',
    finished: 'Finished',
    nothingLeft: 'Nothing left to research here for now.',
    /** where the Laboratory is in the build bar */
    where: (category: string, key: string, type: string) => `${category} (key ${key}) > ${type}`,
    noLab: (where: string) => `Build a Laboratory beside a station: ${where}.`,
    farLab: 'No station is near enough to your Laboratory, so no goods reach it.',
    notOffered: 'That card is not on offer.',
    waiting: 'Research waits for a choice',
    doneToast: (name: string, effect: string) => `Research done: ${name}. ${effect}`,
    stillNeeded: 'Still needed',
    pickWaiting: 'pick a card',
    nothingShort: 'nothing left',
    offShort: 'switched off',
    near: 'Stations near enough',
    noneNear: 'None. No goods reach this Laboratory.',
    open: 'Open Research',
  },
  council: {
    tab: 'Council',
    names: ['Village council', 'Town council', 'City government'] as readonly string[],
    none: 'Nobody governs this town: it grows only as you build.',
    does: [
      'Builds new houses and upgrades full ones when the town runs short of room. One work at a time.',
      'Also lays new streets. Two works at a time.',
      'Also upgrades the stations and works of the town. Three works at a time.',
    ] as readonly string[],
    buy: (name: string) => `Set up: ${name}`,
    next: 'Next level',
    price: 'Price',
    highest: 'The council is at its highest level',
    unfounded: 'The town is not founded yet: it needs a House and a warehouse',
    needResidents: (n: number) => `Needs ${n} residents`,
    governing: 'Governing',
    switchedOff: 'Switched off',
    switchOn: 'Switch on',
    switchOff: 'Switch off',
    reserve: 'Keep back of each good',
    reserveHint: 'The council spends only what the store holds above this. It never spends money.',
    doing: 'Building',
    state: 'Now',
    nothing: 'Nothing under way',
    work: (name: string, level: number, pct: number) =>
      level ? `${name} to level ${level} (${pct}%)` : `${name} (${pct}%)`,
    job: {
      house: 'a new house',
      upgrade: (level: number) => `a house to level ${level}`,
      street: 'a new street',
      works: (name: string, level: number) => `${name} to level ${level}`,
    },
    ready: (job: string) => `Next: ${job}`,
    busy: 'Every builder is at work',
    calm: (residents: number, capacity: number) =>
      `Nothing to build: the homes have room (${residents} of ${capacity})`,
    food: (have: number, need: number) =>
      `Waiting for food: ${have} in store, ${need} before it adds homes`,
    goods: (job: string) => `Waiting for ${job}, short of:`,
    cap: (cap: number, need: number) =>
      `The store holds ${cap} at most, price and reserve need ${need}: keep less back or add a warehouse`,
    noPlot: 'No free plot in reach',
    short: (good: string) => `People go without ${good.toLowerCase()}: no new homes until it comes`,
    unready: (good: string) => `Not enough ${good.toLowerCase()} here for the next house level`,
    ageLocked: (level: number) => `Homes are full: house level ${level} opens in a later age`,
    ranks: ['Hamlet', 'Village', 'Town', 'City'] as readonly string[],
    rankUp: (town: string, rank: number) =>
      `${town} is a ${['hamlet', 'village', 'town', 'city'][rank]} now`,
  },
  needs: {
    short: (town: string, good: string) => `${town} is short of ${good.toLowerCase()}`,
    leaving: (town: string, good: string) =>
      `People are leaving ${town}: not enough ${good.toLowerCase()}`,
    upgradeShort: (good: string) =>
      `Short of ${good.toLowerCase()}: all needs must be met for a full day first`,
    upgradeWait: 'All needs must be met for a full day first',
    title: 'Needs',
    percent: (n: number) => `${n}%`,
    /** under a need's bar: used a week, days of stock (null with none used), what a unit brings */
    facts: (perWeek: string, days: string | null, price: string) =>
      `${perWeek} a week · ${days === null ? 'none used now' : `stock for ${days} days`} · pays ${price} each`,
    weekly: (money: string) => `Residents pay about ${money} a week`,
    since: (days: number) =>
      days < 1 ? 'Short for under a day' : `Short for ${days} day${days === 1 ? '' : 's'}`,
    status: (since: string, then: string) => `${since}: ${then}`,
    stallSoon: (days: number) => `after ${days} day nobody moves in`,
    stalled: 'nobody moves in',
    leaveIn: (days: number) =>
      `nobody moves in; in ${days} day${days === 1 ? '' : 's'} people start to leave`,
    leavingNow: 'nobody moves in, and people are leaving',
    next: (level: number, goods: string) => `House level ${level} also asks for ${goods}`,
    goodAt: (good: string, makers: string) => (makers ? `${good} (${makers})` : good),
    homes: (level: number) => `Homes (level ${level}+)`,
    powered: 'The house has current',
    /** `line` and `battery` are the names the content gives the two */
    unpowered: (line: string, battery: string) =>
      `No current: it needs a ${line} within one tile, or a powered ${battery} in reach`,
  },
  house: {
    level: (l: number) => `Level ${l}`,
    residents: 'Residents',
    building: 'Under construction',
    stages: ['Foundations', 'Framing', 'Roofed'] as readonly string[],
    stage: (name: string, pct: number) => `${name} (${pct}%)`,
    finishedIn: (days: number) => `${days} day${days === 1 ? '' : 's'} to go`,
    growth: 'Next resident',
    growthIn: (days: number) => `in ${days} day${days === 1 ? '' : 's'}`,
    growthNoFood: 'no food, nobody moves in',
    growthNoTown: 'outside every town, so nobody moves in',
    growthShort: (goods: string) => `short of ${goods}, nobody moves in`,
    full: 'full',
    makeRoom: 'Upgrade this House to make room for more residents',
    autoUpgrade: (days: number) => `Upgrade to provide more homes (construction: ${days} days)`,
    maxed: 'Largest house',
    finished: 'A House is finished',
  },
  /** a harbour in the ice (sim/ice.ts); `tug`: its tug breaks a way out */
  harbour: {
    frozen: (name: string, tug: boolean) =>
      tug
        ? `${name} is frozen in. Its tug breaks a way out for the boats.`
        : `${name} is frozen in. The boats wait for the thaw, and the crew fishes through holes.`,
    open: (name: string) => `The ice is gone at ${name}. The boats sail again.`,
    note: (pct: number, tug: boolean) =>
      tug
        ? `Frozen in: the tug breaks a way out, ${pct}% of the catch`
        : `Frozen in: fishing through holes, ${pct}% of the catch. A level 2 harbour has a tug.`,
  },
  station: {
    /** a passenger Station's long-distance travellers, on its panel */
    longDistance:
      'Long-distance travellers: three times the passengers while the tube joins it to another station at least 40 tiles away where people live.',
    /** the same where too few people live around it for all of them */
    longDistanceCapped:
      'Long-distance travellers: the tube would bring three times the passengers, but too few people live around this station. More houses, more passengers.',
    depotName: 'Depot',
    renameTown: 'Rename town',
    town: 'Town',
    level: (l: number) => `Level ${l}`,
    biome: 'Biome',
    storage: 'Storage',
    platforms: 'Platforms',
    loadRate: 'Loading',
    perWeek: (v: number) => `${v} / week`,
    perSec: (v: number) => `${v} / s`,
    /** with Loading Cranes researched: passengers, then freight */
    perSecCranes: (people: number, freight: number) => `${people} / s · freight ${freight} / s`,
    maxed: 'Max level',
    demolish: 'Demolish',
    rename: 'Rename',
    renameTitle: 'Rename station',
    renameHint: 'The new name of this station.',
    nameEmpty: 'A station needs a name',
    noPlatform: 'No adjacent track!',
    orphaned: (n: string) => `${n} lost its platform track`,
    boost: (pct: number) => `Water tower: loading +${pct}%`,
    contracts: 'Contracts here',
    /**
     * A harvesting station's kind in the plural, by `StationDef.id`: written out, because adding
     * an s spells "quarrys". Every station with a `terrain` needs one, and so does every station
     * a biome's `production` names and every works tied to its ground (`tileGoods`).
     */
    plural: {
      farm: 'farm halts',
      lumber: 'lumber yards',
      quarry: 'quarries',
      pump: 'water pumps',
      harbour: 'harbours',
      mine: 'iron mines',
      sand_pit: 'sand pits',
      uranium_mine: 'uranium mines',
      copper_mine: 'copper mines',
      colliery: 'collieries',
      oil_derrick: 'oil derricks',
    } as Record<string, string>,
    /**
     * The station tooltip a biome tooltip opens: what the station makes at level 1 on bare
     * ground (`{amount}` a week, `{level}` 1), and what makes it more (`{tiles}` the ground it
     * counts, `{radius}` how far it looks).
     */
    makes:
      'Makes {res}: {amount} a week at level {level}, more with {tiles} within {radius} tiles (nearer ones count more) and in a biome that suits it.',
    /** the same for a station that counts no ground */
    makesAnywhere: 'Makes {res}: {amount} a week at level {level}.',
  },
  /**
   * Landmarks (`src/data/landmarks.json`, `src/sim/landmarks.ts`). A name and a story per content id;
   * the panel, the toasts and the tile notice read the rest. No cargo name is typed here: a line
   * that needs one takes it from the content, and money and cargo lists arrive already worded.
   */
  landmarks: {
    unknown: 'Unknown',
    /** the line a spotted landmark shows in place of its story */
    spotted: 'Something old stands out there. Stop a train at a station nearby to survey it.',
    names: {
      merchants_last_stop: "Merchant's Last Stop",
      overgrown_bathhouse: 'Overgrown Bathhouse',
      bellkeepers_refuge: "Bellkeeper's Refuge",
      flooded_archive: 'Flooded Archive',
      rootbound_workshop: 'Rootbound Workshop',
      cliffside_cable_station: 'Cliffside Cable Station',
      stormglass_observatory: 'Stormglass Observatory',
      ashen_conservatory: 'Ashen Conservatory',
      inverted_manor: 'Inverted Manor',
      sleeping_foundry: 'Sleeping Foundry',
      moonwell_pavilion: 'Moonwell Pavilion',
      house_between_seasons: 'House Between Seasons',
    } as Record<string, string>,
    /** what the player finds; Salvage and Restore are meant in railway terms: goods out, or goods in */
    stories: {
      merchants_last_stop:
        'A wagon inn the caravans left in a hurry, its ledgers still on the counter. Salvage the stock in its cellar, or deliver timber, stone and food to open the trading stop again and load faster nearby.',
      overgrown_bathhouse:
        'Roots have choked the spring channels of an old bathhouse. Salvage its cut stone, or deliver the materials to clear the pipes and the pools will draw bathers to your nearest station.',
      bellkeepers_refuge:
        'A lone bell tower on a ridge, its rope frayed. Salvage the iron fittings, or deliver wood and iron to hang the bell again; trains stop and load quicker within its sound.',
      flooded_archive:
        'Water has risen into the record halls of a buried archive. Salvage what the dry shelves still hold, or deliver stone, iron and coal for the pumps and sell the saved records.',
      rootbound_workshop:
        'A workshop lifted off its footings by tree roots, tools still in the vices. Salvage the timber, or deliver wood and water to free the machines; it then saws wood for your stores every day.',
      cliffside_cable_station:
        'The top station of a cable line, its winch seized and its cars stranded. Salvage the iron, or deliver iron, wood and coal to restart the winch; cargo loads much faster nearby.',
      stormglass_observatory:
        'An observatory of lenses and glass, dead since the last great storm. Salvage the instruments, or deliver stone and iron and keep the work going until a storm charges it; it then speeds up loading nearby.',
      ashen_conservatory:
        'A glasshouse that survived a fire, with a few seedlings alive under the ash. Salvage the frames, or deliver water, coal and wood to bring the heating back, and choose which crop it grows.',
      inverted_manor:
        'A manor that sits upside down, doors in the roof and chandeliers underfoot. Salvage its fittings for a large payment, or deliver stone, iron and wood to shore it up; curious visitors will come.',
      sleeping_foundry:
        'A foundry gone quiet mid-shift, its furnaces cold. Salvage the metal stock, or deliver coal, iron and water to wake it; it then smelts iron from your coal every day.',
      moonwell_pavilion:
        'A pavilion around a still well that mirrors the night sky. Salvage the old treasure at once, or deliver stone and water and finish the work at night; travellers will come to see it.',
      house_between_seasons:
        'A house with four wings, one for each season, where the weather inside never matches the weather outside. Salvage its stores, or deliver wood, stone, water and food to settle it, and choose what it gives.',
    } as Record<string, string>,
    /** in `LANDMARK_STAGES` order */
    stages: {
      hidden: 'Hidden',
      spotted: 'Spotted',
      surveyed: 'Surveyed',
      restoring: 'Restoring',
      restored: 'Restored',
      salvaged: 'Salvaged',
    } as Record<string, string>,
    paths: {
      restore: 'Restore',
      salvage: 'Salvage',
      /** the cost line of Restore: the goods to deliver, already listed */
      restoreCost: (needs: string) => `Deliver ${needs} by train`,
      /** the cost line of Salvage */
      salvageCost: 'Costs nothing, at once',
      /** the outcome line of a path: the effect line */
      gives: (what: string) => `Gives: ${what}`,
    },
    buttons: {
      start: 'Start restoring',
      salvage: 'Salvage',
      cancel: 'Cancel restoring',
      confirm: 'Confirm',
      keep: 'Keep going',
    },
    /** the confirmation of a final choice */
    confirm: {
      salvage: (name: string) =>
        `Salvage ${name}? It is final: the site is stripped, and a restore under way is lost.`,
      restore: (name: string) =>
        `Start restoring ${name}? The goods you deliver stay with the site.`,
      cancel: (name: string) =>
        `Cancel restoring ${name}? What was delivered is not refunded and cannot be taken back.`,
    },
    /** the pick of a Restore that has one (`pickKey`); the cargo name comes from the content */
    pick: {
      head: 'Choose what it gives',
      produce: (cargo: string) => `Produce ${cargo}`,
      boost: 'Faster loading nearby',
    },
    /** one cargo of the restore while it runs */
    progress: (cargo: string, delivered: number, required: number) =>
      `${cargo} ${delivered} / ${required}`,
    progressHead: 'Delivered',
    conditions: {
      night: 'It can only be finished at night, 20:00 to 05:00',
      storm: 'It can only be finished in a storm',
      holds: 'The condition holds now',
      waits: 'The condition does not hold yet',
    },
    /** the lasting or one-time effect, as one line each */
    effects: {
      grant: (what: string) => `One-time reward: ${what}`,
      produce: (cargo: string, perDay: number) => `Makes ${perDay} ${cargo} a day`,
      produceFrom: (cargo: string, perDay: number, used: string, usedPerDay: number) =>
        `Makes ${perDay} ${cargo} a day from ${usedPerDay} ${used}`,
      attraction: (perDay: number) => `${perDay} more passengers a day at the nearest station`,
      boost: (strength: number) => `Stations nearby load ${strength * 25}% faster`,
    },
    /** why a restored landmark made nothing in the last step (`ProduceReason`) */
    produceReasons: {
      store: 'No store within reach to work from',
      inputs: 'Missing what it works from',
      full: 'The store is full',
    } as Record<string, string>,
    /** command refusals by reason code (`LandmarkRefusal`) */
    refusals: {
      unknown: 'That landmark is gone',
      stage: 'That cannot be done at this stage',
      pick: 'Choose what it gives first',
    } as Record<string, string>,
    toasts: {
      surveyed: (name: string) => `${name} surveyed: see what it can become`,
      restored: (name: string) => `${name} restored`,
      salvaged: (name: string) => `${name} salvaged`,
      /** goods of a grant that found no store with room; `what` is the lost goods, already listed */
      lost: (name: string, what: string) => `${name}: ${what} lost, no store with room`,
    },
    /** the tile notice when a landmark is surveyed */
    notice: (name: string) => `${name} is surveyed`,
    /** the tile tooltip: the name, or Unknown while it is only spotted; then the stage */
    tooltip: (name: string, stage: string) => `${name} (${stage})`,
  },
  /**
   * The in-game Guide (src/ui/guideContent.ts). The words around what the data says: a `{name}` is
   * filled there (`fill` in src/ui/tooltipDoc.ts) with a number, a resource or a name from the data,
   * so no cost, count or name is typed here.
   */
  guide: {
    title: 'Guide',
    search: 'Search…',
    searchLabel: 'Search the Guide',
    noMatch: 'No page has that.',
    /** the note under the list: the chain the pages are written for */
    chain: (name: string) => `Production chain of this game: ${name}`,
    /** the last join of a list, and between alternatives */
    and: 'and',
    or: 'or',
    /** an empty table cell */
    none: '–',
    /** keys that do not read as their code, by `KeyboardEvent.code` */
    keyNames: {
      Space: 'Space',
      Escape: 'Esc',
      Tab: 'Tab',
      Enter: 'Enter',
      Backquote: '`',
    } as Record<string, string>,
    pages: {
      first: 'First minutes',
      track: 'Track and lines',
      stations: 'Stations, depots and towns',
      trains: 'Trains',
      signals: 'Signals',
      goods: 'Goods and production',
      needs: 'What people need',
      contracts: 'Contracts',
      market: 'Market and crafting',
      ages: 'Ages',
      research: 'Research',
      keys: 'Keys and controls',
    },
    /** what each action of `KEYMAP` does */
    keyAction: {
      debug: 'Debug panel',
      menuBack: 'Back',
      pauseOrClose: 'Close the top screen or tool; with nothing open, the Menu',
      overviewBack: 'Stop the recording, drop the picked train, or leave the map',
      depot: 'Depot',
      contracts: 'Contracts',
      crafting: 'Crafting',
      roster: 'Roster',
      market: 'Market',
      research: 'Research',
      overview: 'Overview map, and back',
      nextTool: 'Next item of the open category',
      prevTool: 'Previous item of the open category',
      upgradeTrack: 'Upgrade track',
      downgradeTrack: 'Downgrade track',
      prevType: 'Previous type',
      nextType: 'Next type',
      prevCategory: 'Previous category',
      nextCategory: 'Next category',
      demolish: 'Demolish',
      pause: 'Pause and resume',
      pieceOrCategory: 'An item of the open category',
      /** the same digits with no category open: not an action of its own (`keyRows`) */
      category: 'A build category, with none open',
      speedStep: 'Faster, slower',
      record: 'Record stops for the picked train',
      finishRoute: 'Finish the recording',
      undo: 'Undo the last step',
      redo: 'Redo it',
    } as Record<string, string>,
    research: {
      intro:
        'A Laboratory turns goods into research: new ways to use what you already have. Build it within {reach} tiles of a station.',
      bring: 'A train has to bring the goods to that station. The common stock does not pay.',
      fields: 'Three fields run side by side: {list}. Each asks for one good.',
      pick: 'When a field is free, pick its next card from up to three.',
      kept: 'Nothing is lost: a card you pass over comes back, only less often.',
      off: 'Switch a field off, and its goods go to contracts and the store again.',
      done: 'A finished card works at once and for good.',
      open: 'Open Research with the {key} key, or from the {menu} menu.',
    },
    first: {
      intro:
        'A new game gives you {money}, a {depot} with goods in its store, and a few engines and wagons for {line}. That is enough to get a first train earning.',
      haveHead: 'What you start with',
      goods: 'In the store: {list}.',
      copies: 'You hold {engines} of each engine and {wagons} of each wagon.',
      stepsHead: 'Your first train',
      look: 'Rest the pointer on the ground. The tooltip says what each tile gives.',
      lookGoods:
        'You get {forest} on forest, {rock} on rock, hills and mountains, {grass} on grass.',
      lay: 'Open {category} (key {key}) and pick {line}. Drag from the track at a gate of the {depot} to lay a stretch of track. Press {esc} to put the track tool down.',
      place:
        'Open {category} (key {key}), then {type}, and place a harvesting station ({list}) with the track touching one side. That track becomes its platform.',
      train:
        'Press {key} for the {depot}. Pick a locomotive, add wagons that carry the good, and press {dispatch}.',
      sell: 'What the train brings goes into the depot store. Press {key} for the {market} and sell some of it: that is your first income.',
      nextHead: 'What comes next',
      money:
        'Money comes from the {market}, from passengers and from {contracts}. Goods in a store earn nothing until they are sold.',
      reach: 'Building is paid from a store within {reach} tiles of the work.',
      food: 'Crews and residents eat {food} every week. A {windmill} makes it from {wheat}.',
      land: 'Press {key} for the overview map and click an uncharted chunk beside your land to buy it. The first ring costs {price}.',
      age: 'Rest on the age beside the date to see what each age asks for and what it brings. An age does not begin by itself: once its goals are met, a button beside the date enters it.',
      advisor: 'The {advisor} ({view} menu) tells you what to do next.',
    },
    track: {
      intro:
        'Track comes in lines. A line sets the size of its curves, its price, its speed and the trains it takes.',
      colLine: 'Line',
      colClass: 'Trains',
      colCurve: 'Curve',
      colCurveSpeed: 'Speed in a curve',
      colCost: 'Cost',
      colSpeed: 'Top speed, tiles/s',
      colAge: 'Opens in',
      noLimit: 'no limit',
      gaugeHead: 'Gauges and networks',
      narrow:
        '{narrow} is a network of its own. Only narrow trains run on it, and it joins no other line. It crosses {crossed} with a crossing piece.',
      standard: '{lines} are one network and join each other directly.',
      classes: 'A train runs on the line of its class and on every bigger line of its network.',
      alone: 'A network of its own, joining no other line: {lines}.',
      belowHead: 'Ground, bridge and tunnel',
      belowDrag:
        "With any line's straight in hand there are three ways: Ground, Bridge and Tunnel, chosen by the buttons or B, also in the middle of a drag. With Bridge or Tunnel one drag is one stretch: a ramp at each end and the line over or under everything between. With Ground the line lies on the land; where it may not cross another on the level (a guideway a railway, a road or a guideway; a tube another tube; a railway a guideway) a bridge is put in by itself, and B makes it a tunnel. Start or end a drag on the end of a line of the same kind and the stretch joins it.",
      belowPass:
        "A bridge passes over lines, roads, water, houses and low works, and a second bridge over the first; not over a station. A tunnel passes under everything but the Drill's work, and there is one level below. Ramps take free, level, dry ground, and nothing else goes on them; the wider the line's curve, the longer the ramp, and a higher bridge takes a longer one. Between the ramps a line curves as it does on the ground; the tube runs straight.",
      belowKeep:
        'A tile of a bridge or a tunnel costs twice a piece, a tunnel under water three times. Demolish takes a whole stretch: by a ramp or by the bridge itself, and a tunnel by any of its tiles while Demolish has Tunnel on. It stays while a train is in it. Stations and terminals stand on the surface.',
      tubeLaid:
        'The tube stands on high pylons and is dragged as one straight line: it has no curves and no switches. Drag it over anything: it passes over railways, roads, wires, water, a guideway and another tube, rising on its own ramps as far as it must, and what runs below never waits for a pod. It does not go through a building, or through any station but a Tube Terminal.',
      tubeTerminal:
        'A Tube Terminal stands on the line, at its ends or anywhere along it. Pods are bought and kept there, and it is a store of its own. A straight stretch is live while one of its terminals is on the power grid.',
      tubeRiders:
        'Pods carry people and light goods: food, goods, electronics, plastics and luxury goods. People board at a Station beside the tube.',
      curvesHead: 'Curves and switches',
      curves:
        'A curve or a switch fills a square of tiles, the size in the table, and the inner tiles of a curve stay blocked. A train takes a wide curve faster: the table gives the share of its speed it keeps.',
      pieces:
        'On {line} a straight costs {straight}, a curve {curve} and a switch {switch}. The table gives the other lines against it.',
      joins:
        'Two switches of one line that face each other join by their branches, on lines side by side as well as further apart. Hold the second one near the first: it moves to the place and shows the join.',
      slopesHead: 'Slopes',
      straights: 'Straight track and crossings may climb, one level per tile at most.',
      smooth: 'Curves and switches need smooth ground, or a bridge platform under every tile.',
      level: 'Stations, works, houses and services need level ground.',
      climb:
        'A train slows on a climb and runs faster coming down. Its panel says how slow it gets.',
      groundHead: 'Ground',
      ground:
        'The ground multiplies what track costs. Water needs a bridge. Rock and mountain take track only where it continues a line already there.',
      colGround: 'Ground',
      bridgesHead: 'Bridges over water',
      bridges:
        'Bridge platforms carry rails over water or a dip. A line of track dragged over water brings its bridge with it; the Bridge tool lays up to 4 tracks side by side (R). Above {share} of its capacity a train crosses at {speed} of its speed, and a train too heavy finds another route.',
      bridgesBraced:
        'Bridge platforms carry rails over water or a dip. A line of track dragged over water brings its bridge with it; the Bridge tool lays up to 4 tracks side by side (R). With Braced Bridges every train they carry crosses at full speed, and a train too heavy finds another route.',
      colBridge: 'Bridge',
      colCapacity: 'Capacity',
      colPrice: 'Cost',
      colCarries: 'Carries',
      /** a line some bridge cannot carry: it is laid only on the bridges that can */
      bridgeNeeds:
        '{line} is laid only on the {bridges}. A lighter bridge cannot carry it, and Upgrade leaves track on a lighter bridge as it is: rebuild the bridge first, with a click of the stronger one.',
      upgradeHead: 'Upgrading a line',
      upgrade: '{name} (key {key}):',
      upgradeSize:
        'Upgrading or downgrading a curve or switch to a line whose curves are another size needs the piece laid again.',
    },
    stations: {
      intro:
        'Trains call at stations. Every station but a depot must touch track when you place it: that track is its platform.',
      colStation: 'Station',
      colCost: 'Cost of the first',
      colMakes: 'Makes',
      colGround: 'Counts',
      colAge: 'Age',
      repeat:
        'Every further station, service, works, house, semaphore or pole of a kind costs more: {pct} of the first price for each one that stands, rounded up. Depots, track and bridges keep their price. The ground multiplies what a station costs, as it does for track.',
      depotsHead: 'Depots',
      depots:
        'Trains are built in a depot and roll out of its gates. A {depot} builds standard trains and a {narrow} narrow ones.',
      depotCount:
        'How many depots you may own follows your land: more chunks allow more, each gauge counted on its own.',
      depotStore: 'Goods unloaded at a gate enter its store, which holds {cap} of each good.',
      producersHead: 'What stations make',
      harvest:
        'A harvesting station counts its ground within {radius} tiles, nearer tiles more. At level 1 it makes {base} a week on plenty of ground, a Farm Halt or a Harbour {staple}; bare ground still gives {floor} of that, and a dense patch up to {ceil}.',
      placing:
        'The biome and the season change it too. The placing tooltip shows all of it before you click.',
      levelsHead: 'Levels',
      levels:
        'Stations, works and houses rise one level per age, from the age they appear in. A building being upgraded is closed until it is done; a depot upgrades at once.',
      levelsOpen:
        'Stations, works and houses rise one level per age, from the age they appear in. A building stays open while it is upgraded; a depot upgrades at once.',
      stopsAt: 'Some stop earlier: {list}.',
      stopsAtOne: '{name} at level {level}',
      colLevel: 'Level',
      colStorage: 'Storage',
      colLoad: 'Loading / s',
      colPlatforms: 'Platforms',
      colWeek: 'Makes / week',
      storesHead: 'Stores',
      stores:
        'Goods are kept in stores: one for each town, one for each depot and one for each warehouse outside a town.',
      storesSimple: 'In this production chain the stores on one rail network share their goods.',
      storesFull:
        'In this production chain every store stands alone: goods move between stores only by train.',
      townStore:
        'A town store holds {town} of each good, and every warehouse level in the town adds {warehouse}. A warehouse outside a town holds {warehouse} of each good per level.',
      reach:
        'Works and crews use their town store, or else the nearest store within {reach} tiles. Building is paid from the nearest store in that reach that holds the whole cost.',
      outlet:
        'A harvesting station inside a town carries what it makes straight to the town store.',
      townsHead: 'Towns',
      found:
        'Place a {townhouse}, then a {house} and a {warehouse} within {radius} tiles of it: that founds a town. Townhouses keep {spacing} tiles apart.',
      growth:
        "A house takes {built} days to build and opens with {first} residents. After that one resident moves in every {days} days while the town store has {food}, up to the house's capacity. Towns do not build houses themselves: place a {house}, or raise its level.",
      houses: 'A house holds, level by level: {list} residents.',
      passengers:
        'A {station} serves the homes within {reach} tiles. Join two of them with coaches and people travel; the fare grows with the distance.',
      servicesHead: 'Services',
      services:
        'A service building fills trains at the stations in its reach, from a store within {reach} tiles of it.',
      colService: 'Service',
      colReach: 'Reach, tiles',
      colGives: 'Gives',
    },
    trains: {
      /** a works that makes power from a level on */
      plantFrom: (name: string, level: number) => `${name} (level ${level})`,
      consistHead: 'Consists',
      build:
        'A new train is put together in the {depot}: the depot it rolls out of, its engines and wagons, its route and, if you like, its name. {dispatch} sends it out through a gate.',
      picked:
        'The Depot then shows the new train, and {again} starts another like it: the same models from the free stock, its route and depot.',
      limits: 'A train has at least one engine, and at most {locos} engines and {wagons} wagons.',
      haul: 'Engines haul a set weight, and the wagons must stay under it. A train takes on only the load its engines can haul.',
      speed:
        'A train runs at the speed of its slowest vehicle. More engines pull harder; they do not go faster.',
      colClass: 'Class',
      colRuns: 'Runs on',
      colWagons: 'Wagons',
      colGoods: 'Carry',
      fuelHead: 'Fuel and water',
      colEngine: 'Engine',
      colUses: 'Uses',
      steamUses: '{coal} or {wood}, and {water}',
      fillUp:
        'A train fills up at a stop with a store ({list}) and at a station in reach of a service building.',
      seek: 'A train running low looks for the nearest service or depot that holds what it needs, and goes there by itself.',
      carts:
        'A refuelling cart adds to the tanks of engines of its kind and cuts their use by {saving}, up to {cap} in all.',
      emergency: '{name}:',
      crew: 'Each crew member eats {n} {food} a week. A train pays at the next store where it fills up; owing more than a day of food, it runs at {pct} of its speed.',
      sand: 'In this production chain every train spreads {sand} on the rails and pays for it at the next store where it fills up.',
      atomicHead: 'Atomic engines',
      atomic:
        'The {loco} carries its own reactor: it needs no wire, coal, oil or water. Each one uses {n} {rod} a week from the store of its depot (the stock on Easy and Normal). With none left it stands until some arrive.',
      electricHead: 'Electric running',
      maglev:
        'Maglev sets need no wire and no {battery}: the guideway feeds them from the grid, so a power plant is all they ask. Their guideway is a network of its own. Drag it over a railway, a road or another guideway and it rises over it by itself: no train waits. A railway or a guideway takes a ramp of six straight tiles on each side, a road three (or up to where the line ends); no curve, switch or station goes into a ramp, and crossings close by share one hump. Over water it stands on its own piers, curves and switches too, with no bridge. No line passes over another in a station or in a tunnel. Stations, Warehouses and Town Halls are served from it like from any line.',
      tube: 'Long-distance travellers: a Station beside a live tube that joins it to another such Station at least 40 tiles away, with people living round it, has three times the passengers a week, though still no more than the people around it give. Pods need no wire: a Tube Terminal on the power grid feeds its whole straight stretch.',
      highVoltage:
        'To carry power far, put up {pylon}s from the plant: a span reaches {span} tiles, and {end} tiles at a plant or a {battery}. They power nothing on the ground and do not join poles. End the line at a {battery}: from there it feeds the wires, and poles beside it carry on.',
      electric:
        'Electric engines need live wire. Chain {pole} poles from a power source ({plant}) to a {battery}, then lay wire along the track: it is live within {radius} tiles of a powered battery.',
      colSupply: 'Supply',
      colCeiling: 'Speed limit, tiles/s',
      colAbout: 'What it is',
      routesHead: 'Routes and schedules',
      routes:
        'A train follows a schedule or plans its own stops. You pick the route in the Depot, and can change it later in the train details.',
      colRoute: 'Route',
      colWhat: 'What it does',
      record:
        'On the overview map (key {overview}) pick a train, press {record} and click stations to record new stops; {finish} finishes.',
      levelsHead: 'Levels',
      levels:
        'A spare copy of a model raises another one level, up to level {cap}. Each level adds {pct} to speed and power, or to capacity.',
      weather: 'Rain and fog slow trains a little, and so do some biomes.',
    },
    signals: {
      intro:
        'On track with no signals trains keep apart by themselves. How close they may follow is the signalling level, set in {fleet} › {signals}.',
      colLevel: 'Level',
      colHeadway: 'Gap, tiles',
      colWhat: 'What it does',
      inCab: 'Fitting it costs {cost}, in the {roster}.',
      postCost: 'The first semaphore costs {cost}; each one more adds {pct} of that, rounded up.',
    },
    goods: {
      intro: 'This game runs the {chain} production chain.',
      rawHead: 'Raw goods',
      colGood: 'Good',
      colMaker: 'Made by',
      colGround: 'From',
      worksHead: 'Works',
      works:
        'A works needs no track: it runs from its town store, or else the nearest store within {reach} tiles.',
      worksLevels: 'Each level adds {pct} to the batches a works makes in a week.',
      windmillLevels: 'A {windmill} also gets {n} more {food} out of each batch with every level.',
      colWorks: 'Works',
      colRecipe: 'Recipe',
      /** after a works' first recipe, one it can be switched to */
      other: '; or {recipe}',
      otherFrom: (level: number) => `; from level ${level}: {recipe}`,
      colBatches: 'Batches a week',
      colAge: 'Age',
      allHead: 'Every good',
      colMadeBy: 'Made by',
      colUsedBy: 'Used by',
      foodHead: 'Food',
      food: 'Residents and crews each eat {n} {food} a week from their store.',
      famine:
        'A store that runs out goes hungry: what is made around it falls to {pct} until food comes back.',
    },
    contracts: {
      intro:
        'A contract asks you to carry an amount of one good from one station to another by a deadline, for a payout. Offers wait on the board until you accept them or they run out.',
      ends: 'Offers come from what your stations make and what another station takes, and both need platform track. Only {ends} can end a contract: {shut} never do.',
      limit:
        'Your land limits open offers and active contracts alike: {base} on the start land, {per} more for each chunk you buy, rounded down, and {max} at most.',
      timing: 'The board looks for new offers every {days} days. An offer stays {life} days.',
      trains:
        'When you accept, the game hands the contract to the train best placed to work it, and a train on the Contract route is picked ahead of the rest. It goes back to its work afterwards.',
      policy: 'Each rarity has its own policy for new offers, set in {economy} › {settings}.',
      payHead: 'Pay and fines',
      pay: 'The payout grows with the amount, the price of the good, the distance, the rarity and the age.',
      ageScale:
        'The tables give the numbers of the {first}. Each age after it, up to the {last}, adds {amount} to the amounts and {pay} to the pay.',
      deadlineKinds:
        "Only a {kinds}'s deadline shortens with rarity, by the Deadline column; other deadlines stay as they are.",
      fines:
        'Missing the deadline costs {fail} of the payout, and cancelling costs {cancel}. Declining an offer is free.',
      lapse: 'If a station of a contract is demolished, the contract lapses with no fine.',
      colRarity: 'Rarity',
      colChance: 'Chance',
      colReward: 'Pay',
      colAmount: 'Amount',
      colDeadline: 'Deadline',
      colKind: 'Kind',
      colAge: 'From',
      colSize: 'Units',
      colPay: 'Pay',
    },
    market: {
      marketHead: 'The Market',
      where:
        'The {market} buys into and sells from the store shown on the resource bar. Pick a depot in {fleet} or on the {depot} screen, or select a townhouse, a depot or a warehouse on the map, and the bar shows its store.',
      whereSimple:
        'In this production chain the stores on one rail network count as one: the bar shows the same goods whichever of them you pick.',
      prices:
        "You pay {buy} of a good's base price and get {sell} of it. The table gives the prices a game starts with.",
      colGood: 'Good',
      colBuy: 'Buy',
      colSell: 'Sell',
      craftHead: 'Crafting',
      craft: '{crafting}: recipe → engine or wagon → {roster}',
      unlock: '{cards} cards → keep 1 = recipe · a card you know → {refund}',
      build:
        'Recipe + goods from the store → vehicle · rarer = dearer · first standard depot → 4 wagon recipes',
      anyAge:
        "Recipe's age: this one or earlier ✓ · later → waits for its age · engine ← fuel or wire + a line of its class",
      starters: 'Key {key} opens the {roster}.',
      colAge: 'Age',
      colEngine: 'Engine',
      colWagon: 'Wagon',
      colQuality: 'Quality',
      colCostMul: 'Cost',
      colSize: 'Size',
    },
    needs: {
      intro:
        'The people of a House use goods from the store of their town. A House of a higher level asks for everything the lower levels ask for, and more.',
      head: ['Need', 'From house level', 'Per resident a week', 'By season'] as readonly string[],
      rulesHead: 'When a need is not met',
      met: (share: string) => `A need is met while the people get ${share} of what they use.`,
      stall: (days: number) => `After ${days} day without, nobody moves into the House.`,
      leave: (days: number, share: string) =>
        `After ${days} days without, ${share} of the residents leave each day, at least one, down to what the level below holds.`,
      upgrade: 'A House rises a level only after a full day with every need met.',
      power:
        'Power reaches a House within one tile of a live Power Line, or within reach of a powered Battery.',
      payHead: 'Who pays',
      pay: 'The residents pay for what they take from your stores, every game hour. With under a day of stock they pay up to {short} the base price, with five days or more {glut}. Food bought from the market is not paid for.',
      off: 'Needs are turned off in the game tuning: people ask only for food.',
    },
    ages: {
      intro: 'Each age opens new things.',
      goals: 'To reach it: {goals}.',
    },
    keys: {
      fieldHead: 'In the field',
      overviewHead: 'On the overview map',
      menuHead: 'In the Menu and on the title screen',
      pointerHead: 'Camera and pointer',
    },
  },
  /** the workshop's model line, its side and the draw (src/ui/craftingScreen.ts) */
  workshop: {
    engines: 'Engines',
    wagons: 'Wagons',
    hint: '3 cards → keep 1 → new model',
    drawEngine: (price: string) => `New engine recipe: ${price}`,
    drawWagon: (price: string) => `New wagon recipe: ${price}`,
    freeEngine: 'Free draw: engine recipe',
    freeWagon: 'Free draw: wagon recipe',
    needMoney: (price: string) => `You need ${price}`,
    moreIn: (age: string) => `Nothing new to draw now. More in the ${age}`,
    noMore: 'Nothing new left to draw here',
    owned: (n: number) => `Owned ×${n}`,
    ready: 'Can build now',
    short: 'Needs material',
    unknown: 'Not known yet',
    later: (age: string) => `From the ${age} Age`,
    runsNow: (line: string) => `Runs now: ${line}`,
    runsFrom: (age: string, line: string) => `From the ${age}, on ${line}`,
    depotFree: (depot: string) => `Needs a ${depot}: costs nothing`,
    depotCost: (depot: string, cost: string) => `Needs a ${depot}: ${cost}`,
    first: 'First of its kind',
    same: 'Same as your best',
    faster: (n: number) => `${n}% faster`,
    slower: (n: number) => `${n}% slower`,
    pullsMore: (n: number) => `pulls ${n} t more`,
    pullsLess: (n: number) => `pulls ${n} t less`,
    carriesMore: (n: number) => `carries ${n} more`,
    carriesLess: (n: number) => `carries ${n} less`,
    vsBest: 'Against your best',
    cost: 'To build one',
    freeCopy: (n: number) => `${n} free in the shed, nothing to build`,
    want: 'Put it on a train',
    stock: 'Build one for stock',
    wish: (price: string) => `Draw its recipe: ${price}`,
    wishFree: 'Draw its recipe: free',
    wishHint: '3 cards, this one among them → keep 1',
    wishGoal: 'Make it my goal',
    drawFirst: 'Draw its recipe to build it',
    service: {
      coal: 'Extra coal for the engine',
      fuel: 'Extra fuel for the engine',
      battery: 'Extra charge for the engine',
    } as Record<string, string>,
    waits: (age: string) => `Waits for the ${age}`,
    pick: 'Keep one',
    goalCard: 'For your goal',
    newCard: 'New',
    knownCard: (refund: string) => `Known: gives ${refund}`,
  },
  /** the goal card under the goal line (ui/goalCard.ts) */
  goalCard: {
    caption: 'Your next train',
    nextTitle: 'Next train?',
    notNow: 'Not now',
    drop: 'Drop this goal',
    openHint: 'Your goal. Click to open the depot.',
    pick: 'Make this your goal',
    toBuild: 'to build',
    ready: 'Ready',
    buildAndSend: 'Build and send out',
    buildAndSwap: 'Build and swap',
    insteadOf: (engine: string, old: string, gain: string) => `${engine} ← ${old} · ${gain}`,
    gainLoad: (pct: number) => `hauls ${pct}% more`,
    gainSpeed: (pct: number) => `goes ${pct}% faster`,
    gainPower: (pct: number) => `pulls ${pct}% more`,
    gainNone: 'no better yet',
    stepTitle: (step: string, n: number, of: number) => `${step} ${n}/${of}`,
    readyToast: 'All the material is here. Your train can be built.',
    more: (n: number) => `+${n} more`,
    short: (n: number, good: string) => `${n} ${good} short`,
    openDepot: 'Open the depot',
    toWorkshop: 'Open Crafting',
    noEngine: 'No engine yet',
    mixed: 'Two gauges in one train',
    noRecipe: (name: string) => `You have no recipe for ${name} yet.`,
    waitsForAge: (name: string, age: string) => `${name} ← ${age}`,
    needsDepot: (depot: string) => `← ${depot} · free`,
    heavy: (weight: number, haul: number) => `Too heavy: ${weight} t / ${haul} t`,
    newEngine: 'New engine',
    needsRecipe: 'draw its recipe',
    drawRecipe: (name: string) => `${name} ← recipe`,
    drawFor: (money: string) => `Draw it · ${money}`,
    drawFree: 'Draw it · free',
    cardsWait: 'Cards to choose from',
    seeCards: 'See the cards',
    recipeCost: (name: string, money: string) => `${name} ← recipe · ${money}`,
    oneMoreYard: (name: string) => `+1 ${name} · fills the longer train`,
    layTrack: (line: string, depot: string) => `${depot} gate → ${line} track`,
    trackButton: 'Lay track',
    longTrack: (tiles: number) => `Gate → ${tiles} straight tiles of track`,
    putStop: (name: string) => `Put a station beside that track, such as ${article(name)} ${name}.`,
    carries: (n: number) => `Carries ${n}`,
    carriesMore: (n: number) => `Carries ${n} more than your biggest train`,
  },
  /** what a new train brought (ui/rewardCard.ts) */
  reward: {
    brought: (name: string) => `Your ${name} brought`,
    learned: (n: number) => `Your first Depot brought ${n} wagon recipes`,
    aDay: 'Your fleet brings a day',
    swapped: (name: string, old: string) => `Your ${name}, instead of ${old}, brought`,
    before: 'before',
    after: 'now',
    next: 'What next?',
    close: 'Close',
  },
  /** where a short good comes from and the one thing that helps (ui/adviceLine.ts) */
  supply: {
    aboutDays: (days: string) => `about ${days} ${days === '1' ? 'day' : 'days'}`,
    show: 'Show',
    sendTrain: 'Send a train',
    addStop: 'Add the stop',
    fillUp: 'Fill them up',
    orBuy: (units: string, money: string) => `or buy ${units} · ${money}`,
    needsFor: (name: string, amount: string) => `${name} ← ${amount}`,
    canStop: (train: string) => `→ ${train}`,
    stopAdded: (train: string, place: string) => `✓ ${train} now stops at ${place} too.`,
    noStopNow: 'No train can take that stop now.',
    refuelled: (n: number) => `✓ ${n} ${n === 1 ? 'train' : 'trains'} refuelled.`,
    rolledOut: (train: string) => `✓ ${train} rolls out.`,
    loopLaid: '✓ Passing loop laid.',
    worksStock: 'Works with your stock',
    takesGives: 'Takes from and gives to',
    yourStock: 'your stock',
    worksApart: (reach: number) => `Depot > ${reach} tiles · needs a train`,
    worksNowhere: (range: number, reach: number) =>
      `Stands still · Warehouse > ${range} tiles · Depot > ${reach} tiles`,
    buildNamed: (name: string) => `Build ${article(name)} ${name}`,
    buy: (units: string, money: string) => `Buy ${units} · ${money}`,
    sell: (units: string, money: string) => `Sell ${units} · ${money}`,
    waitsFor: (place: string, good: string) => `${place}: no ${good}`,
    full: (place: string) => `${place}: full`,
    noStore: (place: string) => `${place}: no store in reach`,
    upgrading: (place: string) => `${place}: upgrading`,
    haul: (good: string, place: string) => `${good} at ${place} · no train`,
    makes: (good: string, name: string) => `${good} ← ${name}`,
    makesMore: (good: string, name: string) => `+${good} ← ${name}`,
    besideDepot: 'no train needed',
    slow: (good: string, name: string) => `${good} is slow ← +1 ${name}`,
    canBuy: (good: string) => `${good} ← Market`,
    noMoney: (money: string, good: string) => `${money} ← ${good}`,
    serve: (good: string, place: string, train: string) => `${good} at ${place} → ${train}`,
    refuel: 'Store → trains',
    dry: (n: number, good: string) => `${n} ${n === 1 ? 'train' : 'trains'}: no ${good}`,
    fuelLow: (good: string) => `Trains: ${good} low`,
    onItsWay: (good: string) => `${good} on its way`,
    enough: (good: string, about: string) => `${good} in ${about}`,
    enoughShort: (about: string) => `in ${about}`,
    goalNeeds: (amount: string) => `Goal: ${amount}`,
    noTrainHere: 'No train',
    hereWaits: (good: string) => `No ${good}`,
    hereStarved: 'No material',
    hereFull: 'Full',
    hereNoStore: 'No store in reach',
    hereUpgrading: 'Upgrading',
    tipMakers: (n: number) => `${n} places make it`,
    aDay: (n: string) => `${n} a day`,
    stands: 'stands still',
    tipGoal: 'For your goal',
    tipYours: (name: string) => `Yours: ${name}`,
    inDays: (about: string) => `enough in ${about}`,
    inStore: (n: number, store: string) => `${n} in ${store}`,
    inYours: (n: number) => `${n} in your stock`,
    carryHint: 'Train → depot → your stock',
  },
  /** The depot's wish list, building and sending out (src/ui/depot.ts, depotGoal.ts) */
  depotGoal: {
    buildAndSend: 'Build and send out',
    makeGoal: 'Make it my goal',
    toMap: 'Back to the map',
    dropGoal: 'Drop the goal',
    isGoal: 'This is your goal.',
    nowGoal: 'Set as your goal.',
    suggested: 'Suggested',
    canBuild: '0 free, can be built',
    noRecipeCount: 'No recipe',
    withDepot: 'Comes with the Depot',
    emptyHint: 'Add an engine below.',
    needsWagon: 'Add a wagon below.',
    noWagon: (name: string) => `No wagon of yours fits this engine. Draw the recipe of ${name}.`,
    toBuild: (n: number) => `To build: ${n}`,
    enoughNow: 'The materials are here',
    enoughIn: (days: number) =>
      days < 1 ? 'Enough within a day' : `Enough in about ${Math.ceil(days)} days`,
    notComing: (good: string) => `Nothing brings ${good} yet`,
    short: 'Not enough materials yet.',
    noRecipe: (names: string) => `No recipe yet: ${names}.`,
    needsAge: (name: string, age: number) => `${name} waits for the ${ageLabel(age)}.`,
    needsDepot: (depot: string) => `Needs a ${depot}`,
    atDepot: (depot: string) => `Rolls out at ${depot}`,
    nothingSpent: (why: string) => `${sentence(why)} No material was used.`,
    builtStands: (why: string) => `${sentence(why)} What was built waits in the shed.`,
    savedHead: 'Saved trains',
    save: 'Save',
    saveHint: 'Keep this consist, under the train name if one is typed',
    savedName: (n: number) => `Consist ${n}`,
    savedFull: (n: number) => `${n} are saved already: delete one first.`,
    savedMark: (name: string) => `Saved as ${name}.`,
    deleteSaved: (name: string) => `Delete ${name}`,
    keepOpen: 'Keep the depot open',
  },
  /** the last step of the train loop: sending it out, and what the card says on the way */
  sendStep: {
    queued: 'Goes when the gate clears',
    layLineFor: (cost: string) => `Lay the track · ${cost}`,
    noStation: 'Track → station',
    noTrack: 'Gate → track',
    busy: 'Gate taken · free in a moment',
    noWay: 'No stop on that track for this train',
    jam: 'Line taken ← passing loop',
    layLoop: 'Lay a passing loop',
    loopHow:
      'Put a switch on the line, lay a second track beside it, and join it back with another switch.',
    sendAnyway: 'Send anyway',
    elsewhere: (depot: string) => `Leaves from ${depot}`,
    sendFrom: (depot: string) => `Send from ${depot}`,
    place: (name: string) => `Place ${article(name)} ${name}`,
    notYet: (what: string) => `Not yet. ${what}. It is your goal now.`,
    forGoal: (units: number, good: string, share: number) =>
      `${units} ${good}, ${share} of it for your goal`,
    firstGoods: (good: string) => `${good} ✓ → sell for money`,
    layLoopFor: (cost: string) => `Lay a passing loop · ${cost}`,
    ownLine: 'Free gate → new station',
    ownTrack: 'new line',
    /** the line is full and no loop fits: another train is put forward */
    otherTrain: 'Suggest another train',
    noWarehouse: (range: number) => `Stands still · Warehouse > ${range} tiles`,
    stepName: {
      recipe: 'Recipe',
      depot: 'Depot',
      track: 'Track',
      stop: 'Station',
      materials: 'Materials',
    },
    costs: 'Costs',
    brings: (n: number, goods: string) => `Brings up to ${n} ${goods}`,
    bringsMore: (n: number, goods: string, more: number) =>
      `Brings up to ${n} ${goods}, ${more} more than your biggest train`,
    or: ' or ',
    newEngineNamed: (name: string) => `New engine: ${name}`,
    engineNamed: (name: string) => name,
    moreCards: 'More cards',
    lessCards: 'Earlier cards',
  },
} as const;

/**
 * The strings the simulation keeps in its state, which reach the save, and compares: a train's
 * note. The screen shows them through `noteText`. Everything else reads `STR`.
 */
export const ENGLISH = EN;

/** A literal's type as what it is: a text that a translation may word its own way. */
type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => Widen<R>
    : T extends object
      ? { readonly [K in keyof T]: Widen<T[K]> }
      : T;
/** The shape of a translation: every key of the English table, each function with its arguments. */
export type Strings = Widen<typeof EN>;

/** A copy of the table, objects and arrays copied, text and functions shared. */
function copyTable<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copyTable) as T;
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copyTable(x)])) as T;
  return v;
}
/**
 * Lay `from` over `into` without replacing an object or an array of `into`: the sections stay the
 * same objects, so a module that kept `const T = STR.landmarks.toasts` reads the new language too.
 */
function overlay(into: Record<string, unknown>, from: Record<string, unknown>) {
  for (const [k, v] of Object.entries(from)) {
    const was = into[k];
    if (Array.isArray(v) && Array.isArray(was)) {
      was.length = 0;
      was.push(...copyTable(v));
    } else if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      was &&
      typeof was === 'object' &&
      !Array.isArray(was)
    )
      overlay(was as Record<string, unknown>, v as Record<string, unknown>);
    else into[k] = copyTable(v);
  }
}

/**
 * All user-facing strings, in the language on screen. One object for the life of the page: a
 * change of language (`setLanguage`) writes the other table into its sections, so a section kept
 * by reference follows. A text or a function read from it and kept does not: read them where
 * they are shown (`strings.test.ts` fails a module that keeps one at load).
 */
export const STR: typeof EN = copyTable(EN);

/** What a function of the table was called with, kept under the text it gave. */
interface Said {
  path: string[];
  args: unknown[];
}
/** The latest texts the table's functions gave, newest last: how a text on screen is said again. */
const said = new Map<string, Said>();
const SAID_CAP = 800;
/** Each function of the table, remembering what it says (`retranslate`). */
function remember(table: Record<string, unknown>, path: string[] = []) {
  for (const [k, v] of Object.entries(table)) {
    if (typeof v === 'function') {
      const fn = v as (...a: unknown[]) => unknown;
      const at = [...path, k];
      table[k] = (...args: unknown[]) => {
        const out = fn(...args);
        if (typeof out === 'string' && out) {
          said.delete(out);
          said.set(out, { path: at, args });
          if (said.size > SAID_CAP) said.delete(said.keys().next().value as string);
        }
        return out;
      };
    } else if (v && typeof v === 'object' && !Array.isArray(v))
      remember(v as Record<string, unknown>, [...path, k]);
  }
}
remember(STR as unknown as Record<string, unknown>);

/** Every plain text of the table by its place, for the text it has in the table now. */
function leaves(table: unknown, path: string[] = [], out = new Map<string, string[]>()) {
  if (typeof table === 'string') {
    if (!out.has(table)) out.set(table, path);
  } else if (table && typeof table === 'object' && !Array.isArray(table))
    for (const [k, v] of Object.entries(table)) leaves(v, [...path, k], out);
  return out;
}
/** The text at `path` in the table now: a plain text, or the function there. */
function at(path: string[]): unknown {
  let v: unknown = STR;
  for (const k of path) v = (v as Record<string, unknown> | undefined)?.[k];
  return v;
}
/** What the language left behind, to say a text in the new one (`retranslate`). */
let behind: { leaves: Map<string, string[]>; words: Map<string, string> } | null = null;
const wordSources: (() => { name: string }[])[] = [];
const wordRows = () => wordSources.flatMap((source) => source());
/** The entries that have a name in the language on screen (the content's): their names follow. */
export function wordsFrom(source: () => { name: string }[]) {
  wordSources.push(source);
}

/**
 * The same text in the language on screen now, for one said before the language changed: a text
 * of the table, the answer of one of its functions (said again with the arguments it had, each of
 * them said again where it was a text of the table or a name of the content), or a name of the
 * content. Null for one that cannot be told apart from what a player wrote.
 */
export function retranslate(text: string): string | null {
  if (!behind) return text;
  const again = (t: string, depth: number): string | null => {
    const call = said.get(t);
    if (call && depth < 6) {
      const fn = at(call.path);
      if (typeof fn !== 'function') return null;
      const args = call.args.map((a) => (typeof a === 'string' ? (again(a, depth + 1) ?? a) : a));
      return fn(...args) as string;
    }
    const place = behind!.leaves.get(t);
    if (place) {
      const now = at(place);
      if (typeof now === 'string') return now;
    }
    return behind!.words.get(t) ?? null;
  };
  return again(text, 0);
}

const localizers: (() => void)[] = [];
/**
 * Something that put the language on a table of its own when the page loaded (the content's
 * names, the tuning's labels) says here how to put it on again; `setLanguage` calls it after the
 * strings are written.
 */
export function onLanguage(redo: () => void) {
  localizers.push(redo);
}

/** Write the table of `to` into `STR` and let the localizers follow; false when it already was. */
export function setLanguage(to: Language): boolean {
  if (to === current) return false;
  const before = { leaves: leaves(STR), names: wordRows().map((r) => r.name) };
  current = to;
  overlay(STR as unknown as Record<string, unknown>, (to === 'hu' ? HU : EN) as never);
  remember(STR as unknown as Record<string, unknown>);
  for (const redo of localizers) redo();
  const rows = wordRows();
  behind = {
    leaves: before.leaves,
    words: new Map(
      before.names.flatMap((n, i) => (rows[i] && rows[i].name !== n ? [[n, rows[i].name]] : [])),
    ),
  };
  if (typeof document !== 'undefined') document.documentElement.lang = to;
  return true;
}
if (current === 'hu') {
  current = 'en';
  setLanguage('hu');
}
