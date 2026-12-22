import { HALF_W } from '../engine/iso';

/**
 * The terrain dressing kit: painted fences, hedges, stone walls, dirt paths, crop patches, hay and
 * small goods (`public/assets/dressing.png` + `.json`, packed from `assets/source/terrain-dressing-*`
 * at four texels per world pixel). It is decoration only: it is placed at draw time from data that
 * already exists (dressingRules.ts) and never takes part in what a player can do.
 *
 * Without the files the group is empty (`src/art/index.ts`), the frames are missing and nothing is
 * drawn.
 */
export const DRESSING_GROUP = 'dressing';

/** The frame key of a kit piece. */
export const dressingKey = (name: string) => `${DRESSING_GROUP}/${name}`;

export type Family = 'fence' | 'picket' | 'hedge' | 'wall';

/**
 * Horizontal world px between the end posts of one segment of each family, as measured on the
 * pictures (docs in the pictures' report): a segment covers half a tile edge for the fence, a little
 * less for the two others. One tile step along an axis moves 32 world px across the screen
 * (`HALF_W`), so this is also the step along the run, in tiles, times 32.
 */
export const SEGMENT_PX: Record<Family, number> = {
  fence: 16,
  picket: 16,
  hedge: 14,
  wall: 13.5,
};

/** The step of a run of `family` along its axis, in tiles. */
export const segmentStep = (family: Family) => SEGMENT_PX[family] / HALF_W;

export const CROPS = [
  'crop_wheat',
  'crop_seedlings',
  'crop_plough',
  'crop_cabbage',
  'crop_stubble',
] as const;
export const HAY = ['haystack_round', 'hay_rick', 'hay_bales', 'wheat_sheaves'] as const;
export const GOODS = ['crate', 'crate_stack', 'sacks', 'barrels'] as const;
export const GARDEN_CROPS = ['crop_cabbage', 'crop_seedlings', 'crop_plough'] as const;

/**
 * The yard pieces (painted from `sheet-yard`, the second kit): flat flower beds, orchard trees, and
 * the small things a cottage yard has. A piece that lies along one tile axis comes in both: the
 * `_A` picture runs down to the right ("\", along x), the `_B` one down to the left ("/", along y).
 */
export const FLOWER_BEDS = ['yard_flowers_red', 'yard_flowers_blue'] as const;
export const ORCHARD = ['yard_tree_apple', 'yard_tree_blossom'] as const;
export const YARD_PIECES = [
  'yard_well',
  'yard_skeps',
  'yard_scarecrow',
  'yard_rain_barrel',
  'yard_compost',
  'yard_washing_A',
  'yard_washing_B',
  'yard_handcart_A',
  'yard_handcart_B',
  'yard_barrow_A',
  'yard_barrow_B',
  ...ORCHARD,
] as const;
/** The picture of `base` that runs along `axis` of the tiles (`yard_washing` -> `yard_washing_A`). */
export const alongAxis = (base: string, axis: 'x' | 'y') => `${base}_${axis === 'x' ? 'A' : 'B'}`;

/**
 * The town pieces (`tools/yard-props.mjs`): what a grown house, a town hall, a station and a works
 * yard get. The bench, the planter and the stacked timber lie along one tile axis and come in both.
 */
export const TOWN_PIECES = [
  'picket_A',
  'picket_B',
  'yard_cobble',
  'doorstep',
  'shed',
  'lamp_post',
  'gate_lamp',
  'bench_A',
  'bench_B',
  'planter_A',
  'planter_B',
  'shrub_pink',
  'shrub_white',
  'topiary',
  'tub_geranium',
  'hand_crane',
  'timber_logs_A',
  'timber_logs_B',
  'timber_planks_A',
  'timber_planks_B',
  'fountain',
  'tree_green',
  'tree_autumn',
  'tree_birch',
] as const;
/** The things of a town square (`tools/yard-props.mjs`): markets, monuments, cafe tables. */
export const SQUARE_PIECES = [
  'stall_fruit_A',
  'stall_fruit_B',
  'stall_bread_A',
  'stall_bread_B',
  'stall_flowers_A',
  'stall_flowers_B',
  'kiosk',
  'bandstand',
  'statue',
  'post_clock',
  'poster_column',
  'cafe_table',
  'street_pump',
  'flower_round',
  'box_hedge_A',
  'box_hedge_B',
  'bike_rack_A',
  'bike_rack_B',
  'tree_guard',
  'memorial',
] as const;
/** What stands out in the country: at farms, by the lanes, at the edge of the woods, on the shore. */
export const COUNTRY_PIECES = [
  'haystack_pole',
  'sheaves_big',
  'beehives_A',
  'beehives_B',
  'signpost',
  'shrine',
  'wall_gap_A',
  'wall_gap_B',
  'hay_cart_A',
  'hay_cart_B',
  'shepherd_hut_A',
  'shepherd_hut_B',
  'log_trough_A',
  'log_trough_B',
  'high_seat',
  'fallen_tree_A',
  'fallen_tree_B',
  'campfire',
  'rowing_boat_A',
  'rowing_boat_B',
  'jetty_A',
  'jetty_B',
] as const;
/** What lies about at a depot, a warehouse, a lumber camp and a quarry. */
export const WORKS_PIECES = [
  'sleepers_A',
  'sleepers_B',
  'rail_pile_A',
  'rail_pile_B',
  'track_hut_A',
  'track_hut_B',
  'coal_bunker_A',
  'coal_bunker_B',
  'ballast_heap',
  'tool_chests_A',
  'tool_chests_B',
  'log_stack_A',
  'log_stack_B',
  'board_stack_A',
  'board_stack_B',
  'sawdust',
  'stone_blocks',
  'brick_pallet',
  'barrel_heap_A',
  'barrel_heap_B',
  'oil_drums',
  'derrick_A',
  'derrick_B',
  'girders_A',
  'girders_B',
  'flywheel_A',
  'flywheel_B',
  'grindstone_A',
  'grindstone_B',
  'sack_heap',
  'workbench_A',
  'workbench_B',
  'log_sledge_A',
  'log_sledge_B',
] as const;
export const SHRUBS = ['shrub_pink', 'shrub_white'] as const;
export const STREET_TREES = ['tree_green', 'tree_autumn', 'tree_birch'] as const;
/** The pieces with a lantern: they are lit at dusk. Height of the light above the foot, world px. */
export const LAMP_HEIGHT: Readonly<Record<string, number>> = {
  lamp_post: 28,
  gate_lamp: 22,
  post_clock: 24,
};

/** Every picture the placement rules can emit (the test reads the packed atlas against it). */
export const EMITTABLE = [
  'fence_A',
  'fence_B',
  'fence_gate',
  'fence_gate_B',
  'hedge_A',
  'hedge_B',
  'hedge_end_xm',
  'hedge_end_xp',
  'hedge_end_ym',
  'hedge_end_yp',
  'wall_A',
  'wall_B',
  'wall_pillar',
  'path_A',
  'path_B',
  'path_bend_high',
  'path_bend_low',
  'path_bend_left',
  'path_bend_right',
  'path_T_n',
  'path_T_e',
  'path_T_s',
  'path_T_w',
  'path_cross',
  'path_end_n',
  'path_end_e',
  'path_end_s',
  'path_end_w',
  'path_patch',
  ...CROPS,
  ...HAY,
  ...GOODS,
  'rocks_small',
  'rocks_large',
  'trough',
  'woodpile',
  ...FLOWER_BEDS,
  ...YARD_PIECES,
  ...TOWN_PIECES,
  ...SQUARE_PIECES,
  ...COUNTRY_PIECES,
  ...WORKS_PIECES,
] as const;

/** The soft contact shadow under a standing piece; one picture, scaled. */
export const SHADOW_FRAME = 'shadow_soft';

/** Width in world px of the contact shadow each standing piece throws. */
export const SHADOW_WIDTH: Readonly<Record<string, number>> = {
  haystack_round: 20,
  hay_rick: 17,
  hay_bales: 12,
  wheat_sheaves: 11,
  crate: 8,
  crate_stack: 13,
  sacks: 11,
  barrels: 11,
  rocks_small: 8,
  rocks_large: 14,
  trough: 11,
  woodpile: 12,
  wall_pillar: 6,
  yard_well: 13,
  yard_skeps: 11,
  yard_scarecrow: 6,
  yard_rain_barrel: 10,
  yard_compost: 14,
  yard_washing_A: 20,
  yard_washing_B: 20,
  yard_handcart_A: 15,
  yard_handcart_B: 15,
  yard_barrow_A: 11,
  yard_barrow_B: 11,
  yard_tree_apple: 16,
  yard_tree_blossom: 16,
  shed: 24,
  lamp_post: 7,
  gate_lamp: 9,
  bench_A: 15,
  bench_B: 15,
  planter_A: 15,
  planter_B: 15,
  shrub_pink: 12,
  shrub_white: 12,
  topiary: 9,
  tub_geranium: 10,
  hand_crane: 20,
  timber_logs_A: 22,
  timber_logs_B: 22,
  timber_planks_A: 22,
  timber_planks_B: 22,
  fountain: 27,
  tree_green: 17,
  tree_autumn: 17,
  tree_birch: 12,
  stall_fruit_A: 23,
  stall_fruit_B: 23,
  stall_bread_A: 23,
  stall_bread_B: 23,
  stall_flowers_A: 23,
  stall_flowers_B: 23,
  kiosk: 17,
  bandstand: 31,
  statue: 10,
  post_clock: 6,
  poster_column: 9,
  cafe_table: 17,
  street_pump: 12,
  flower_round: 23,
  box_hedge_A: 21,
  box_hedge_B: 21,
  bike_rack_A: 20,
  bike_rack_B: 20,
  tree_guard: 21,
  memorial: 18,
  haystack_pole: 19,
  sheaves_big: 14,
  beehives_A: 19,
  beehives_B: 19,
  signpost: 12,
  shrine: 10,
  wall_gap_A: 24,
  wall_gap_B: 24,
  hay_cart_A: 23,
  hay_cart_B: 23,
  shepherd_hut_A: 25,
  shepherd_hut_B: 25,
  log_trough_A: 19,
  log_trough_B: 19,
  high_seat: 16,
  fallen_tree_A: 21,
  fallen_tree_B: 21,
  campfire: 18,
  rowing_boat_A: 21,
  rowing_boat_B: 21,
  jetty_A: 26,
  jetty_B: 26,
  sleepers_A: 21,
  sleepers_B: 21,
  rail_pile_A: 24,
  rail_pile_B: 24,
  track_hut_A: 23,
  track_hut_B: 23,
  coal_bunker_A: 22,
  coal_bunker_B: 22,
  ballast_heap: 19,
  tool_chests_A: 14,
  tool_chests_B: 14,
  log_stack_A: 21,
  log_stack_B: 21,
  board_stack_A: 21,
  board_stack_B: 21,
  sawdust: 19,
  stone_blocks: 19,
  brick_pallet: 15,
  barrel_heap_A: 16,
  barrel_heap_B: 16,
  oil_drums: 14,
  derrick_A: 19,
  derrick_B: 19,
  girders_A: 22,
  girders_B: 22,
  flywheel_A: 14,
  flywheel_B: 14,
  grindstone_A: 14,
  grindstone_B: 14,
  sack_heap: 17,
  workbench_A: 22,
  workbench_B: 22,
  log_sledge_A: 20,
  log_sledge_B: 20,
};
