// Stage 7: the books of a long game: a roster with spares and levels, standing deals, offers on the board.
const out = {};
const now = g.clock.time;
// engines and stock waiting in the depots: the electrics stand ready for the day the wire goes live
const spares = ['tgv', 'ice1', 'taurus', 'v63', 'kando_v40', 're460', 'nklj_aeg', 'sd40', 'mallard', 'flying_scotsman', 'k4s', 'dda40x', 'mk48', 'rocket', 'pullman', 'pullman', 'steel_coach', 'steel_coach', 'pressure_tank', 'bolster_flat', 'battery_cart', 'fuel_cart', 'coal_cart', 'narrow_coach', 'narrow_coach', 'mine_tub', 'mine_tub', 'maint_wagon_narrow', 'maint_loco_narrow', 'brake_van'];
for (const id of spares) { g.inventory.add(id, now - 240 * (5 + (id.length * 7) % 60)); g.crafting.recipes.add(id); }
// a long-used roster has levelled its favourites
const lv = { f7: 3, m62: 3, mav375: 2, big_boy: 2, deltic: 2, wooden_coach: 3, boxcar: 3, steel_hopper: 2, flatbed: 2, sw1: 2, class08: 2, gmam: 2, jupiter: 2, dump_hopper: 2 };
for (const it of g.inventory.items?.values?.() ?? g.inventory.items ?? []) if (lv[it.defId]) it.level = lv[it.defId];
out.roster = (g.inventory.items?.size ?? g.inventory.items?.length);
out.recipes = g.crafting.recipes.size;
// standing weekly deals on the market: diesel and wire bought in, sand and stone sold on
g.trade.set('diesel', 30); g.trade.set('food', 200); g.trade.set('water', 200); g.trade.set('coal', 40);
g.trade.set('sand', -60); g.trade.set('stone', -40); g.trade.set('iron_ore', -30); g.trade.set('copper_ore', -20);
out.dealBalance = Math.round(g.trade.balancePerCycle());
// the stock of a railway that has hauled for a hundred and fifty days, within what the depots hold
const stock = { food: 11000, water: 11000, coal: 8000, diesel: 8000, wood: 7000, wheat: 7000, stone: 6000, iron: 5000, sand: 3500, crude: 6000, iron_ore: 2500, copper_ore: 2500, wire: 3500 };
for (const [id, n] of Object.entries(stock)) g.stores.global.amounts.set(id, Math.min(n, Math.floor(g.stores.global.cap(id) * 0.65)));
out.stock = Object.fromEntries([...g.stores.global.held()].map(([k, v]) => [k, Math.round(v)]));
// offers on the contract board
const made = [];
for (let i = 0; i < 6 && g.contracts.offers.length < 4; i++) { const c = g.contracts.generate(now, true); if (c) made.push(c.cargo ?? c.title ?? c.id); }
out.offers = g.contracts.offers.length; out.limit = g.contracts.limit();
// signalling: the Token level, so a shared single line has one owner at a time
out.signalling = g.settings.signalling ?? 'auto';
return { out, LOG };
