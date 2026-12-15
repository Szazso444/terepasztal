// Stage 6: levels, then the fleet rolls out one train at a time.
const out = {};
for (const [k, lv] of [['hubStation', 3], ['hubWarehouse', 3], ['depot', 2], ['xdepot', 2], ['farmN1', 2], ['farmN2', 3], ['lumberNW', 3], ['sand', 2], ['quarryNE', 3], ['farmS', 2], ['farmSE', 3], ['lumberSE', 2], ['quarrySW', 2], ['mineIron', 2], ['hubExpress', 2], ['westExpress', 2], ['pumpS', 2], ['eastStation', 2]]) up(S(k), lv);
for (const k of ['west', 'south', 'se']) { up(B.stationById(NAMED[k].station), 2); up(B.stationById(NAMED[k].wh), 2); }
const D = NAMED.depot, X = NAMED.xdepot, Q = NAMED.ldepot, N = 1;
// On a network with a ring a train never turns round by itself while any way on exists, however long:
// a shuttle's end stops say `reverse`, so it runs back the way it came.
const stop = (id, o = {}) => ({ id, waitFull: false, minDwell: 8, maxDwell: 40, ...o });
const rev = (id, o = {}) => stop(id, { depart: 'reverse', ...o });
const load = (id, o = {}) => stop(id, { waitFull: true, maxDwell: 70, ...o });
const mk = (name, locos, wagons, stops, mode = 'schedule', depot = D) => { const r = train(name, locos, wagons, stops, mode, depot); if (!r.ok) say('TRAIN', name, r.why); return r.ok; };
const st = (k) => NAMED[k].station, wh = (k) => NAMED[k].wh;
// passengers
mk('Nyugati személy', ['mav375'], ['wooden_coach', 'wooden_coach', 'brake_van'], [rev(NAMED.hubStation), rev(st('west'))]);
mk('Tóparti sebes', ['f7'], ['wooden_coach', 'wooden_coach', 'wooden_coach'], [rev(NAMED.hubStation), stop(st('south')), rev(st('se')), stop(st('south'))]);
mk('Keleti parti', ['m62'], ['wooden_coach', 'wooden_coach', 'wooden_coach'], [rev(NAMED.hubStation), stop(NAMED.eastHalt), rev(NAMED.shoreEnd), stop(NAMED.eastHalt)]);
// goods on a timetable
mk('Erdei rönkös', ['sw1'], ['flatbed', 'flatbed', 'boxcar'], [load(NAMED.lumberNW, { depart: 'reverse' }), stop(NAMED.farmNW), rev(wh('west'))]);
mk('Felső-réti gabonás', ['jupiter'], ['boxcar', 'boxcar', 'flatbed'], [stop(NAMED.farmN1), rev(NAMED.farmN2), stop(D)]);
mk('Kőbányai nehéz', ['f7'], ['dump_hopper', 'dump_hopper', 'bathtub'], [load(NAMED.quarryNE, { depart: 'reverse' }), stop(D)]);
mk('Érces', ['gmam'], ['steel_hopper', 'steel_hopper', 'boxcar'], [rev(NAMED.farmSW), stop(NAMED.quarrySW), stop(NAMED.mineCopper), stop(NAMED.mineIron), rev(wh('south'))]);
mk('Erdőkerülő', ['sw1'], ['flatbed', 'flatbed', 'boxcar'], [load(NAMED.lumberSE, { depart: 'reverse' }), stop(D)]);
// the trunk: a diesel express on the north track until the wire is live, a heavy goods on the south one
// the express finds its own passengers (Transport mode): its track serves the two express halts and nothing else
if (!mk('Homokvári expressz', ['deltic'], ['pullman', 'pullman', 'steel_coach'], [], 'transport', X)) say('EXPRESS not in transport mode');
mk('Big Boy nehéztehervonat', ['big_boy'], ['heavy_flat', 'heavy_flat', 'bulkhead_flat', 'pressure_tank'], [stop(X, { minDwell: 20 }), stop(NAMED.sand, { minDwell: 20 }), stop(NAMED.westGoods, { minDwell: 20 })], 'schedule', X);
// supplies for the landmark's restoration, from the lake depot's stock
mk('Restaurátor', ['class08'], ['boxcar', 'steel_hopper', 'welded_tank'], [stop(Q), stop(NAMED.seasons, { load: 'none' }), stop(NAMED.farmSE)], 'schedule', Q);
// the garden railway
mk('Kisvasút fás', ['mav490'], ['narrow_box', 'narrow_box', 'narrow_box'], [load(NAMED.lumberHub), stop(N)], 'schedule', N);
mk('Kisvasút vizes', ['c50'], ['narrow_tank', 'narrow_tank', 'narrow_box'], [stop(NAMED.pumpHub), stop(NAMED.farmHub), stop(N)], 'schedule', N);
// worn rail on the north line, and the works train that looks after the worst of it
for (const [x, y] of span(80, 92, (yy) => [108, yy])) { const p = T(x, y); if (p?.wear) p.wear.health = 0.28 + ((y * 7) % 10) / 40; }
for (const [x, y] of span(60, 70, (xx) => [xx, 103])) { const p = T(x, y); if (p?.wear) p.wear.health = 0.45 + ((x * 3) % 10) / 50; }
mk('Pályafenntartó', ['maint_loco_branch'], ['maint_wagon_branch'], [], 'maintenance');
return { trains: g.fleet.trains.length, LOG };
