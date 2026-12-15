// Stage 4: towns and the stations of the industries. Every platform a train halts at stands at the middle
// of its loop or on a dead end, on the through track's side; the loop's lane stays clear for passing.
const out = {};
out.hub = townOf('hub', 'Kisvasút', 'townhall', 'hubStation', 'hubWarehouse', [3, 2, 2, 2, 1, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 3]);
beside('westStation', 'station', 'westTown', -1); beside('westWh', 'warehouse', 'westTown', 1); beside('westHall', 'town', 'westTown', 6);
out.west = townOf('west', 'Homokvár', 'westHall', 'westStation', 'westWh', [2, 1, 1, 1, 2, 1, 1, 1]);
beside('southStation', 'station', 'south', -1); beside('southWh', 'warehouse', 'south', 1); beside('southHall', 'town', 'south', 5);
out.south = townOf('south', 'Déliszeg', 'southHall', 'southStation', 'southWh', [3, 2, 1, 1, 1, 1, 1, 2, 1, 1]);
beside('seStation', 'station', 'se', -1); beside('seWh', 'warehouse', 'se', 1); beside('seHall', 'town', 'se', -6);
out.se = townOf('se', 'Tópart', 'seHall', 'seStation', 'seWh', [2, 2, 1, 1, 1, 1, 1, 1, 2]);
// the express terminals on the trunk tracks: passengers on the northern one, goods on the southern
stn('hubExpress', 'station', 99, 105, 1, 'Kisvasút Expressz');
stn('westExpress', 'station', 60, 105, 1, 'Homokvár Expressz');
stn('westGoods', 'warehouse', 60, 108, 1);
// industries
stn('sand', 'sand_pit', 67, 108, 1);
stn('lumberNW', 'lumber', 42, 63, 2);
stn('farmNW', 'farm', 42, 90, 3);
stn('farmN1', 'farm', 108, 92, 3);
stn('farmN2', 'farm', 108, 82, 3);
stn('northHalt', 'station', 108, 78, 3, 'Felső-rét');
stn('farmS', 'farm', 102, 147, 1);
beside('farmSE', 'farm', 'landmark', 0);
beside('lumberSE', 'lumber', 'ring2', 0);
stn('shoreEnd', 'station', 154, 144, 1, 'Erdőszél');
stn('quarryNE', 'quarry', 156, 72, 3);
for (const k of [0, 1, -1, 2, -2, 3, -3]) { const keep = LOG.length; if (beside('eastHalt', 'station', 'ring', k, 'Keleti part')) { LOG.length = keep; break; } }
// nothing stands on rock: the pits stand on the levelled ground at the rock field's edge and dig within their reach
stn('quarrySW', 'quarry', 93, 144, 1);
stn('mineIron', 'mine', 95, 144, 1);
stn('mineCopper', 'copper_mine', 94, 146, 1);
stn('farmSW', 'farm', 53, 145, 2);
stn('seasons', 'station', 171, 180, 2, 'Évszakok háza');
// the garden railway's halts
stn('lumberHub', 'lumber', 121, 111, 2);
stn('farmHub', 'farm', 104, 111, 1);
stn('pumpHub', 'pump', 99, 111, 2);
// service: water and coal for the steam engines, fuel pumps for the diesels, each by a stop
const service = (key, ids) => { const s0 = S(key); for (const id of ids) decor(id, s0.x, s0.y, 3, 1); };
service('hubWarehouse', ['water_tower', 'fuel_stop', 'fuel_pump']);
service('westStation', ['water_tower', 'fuel_stop']);
service('southWh', ['water_tower', 'fuel_stop', 'fuel_pump']);
service('seWh', ['fuel_pump', 'water_tower']);
service('farmN2', ['water_tower', 'fuel_stop']);
service('farmSW', ['water_tower', 'fuel_stop']);
service('quarryNE', ['fuel_pump']);
service('westGoods', ['water_tower', 'fuel_stop']);
service('lumberNW', ['fuel_pump']);
out.towns = g.towns.towns.map((t) => t.name);
out.stations = B.stations.length;
out.plats = Object.fromEntries(['hubStation', 'hubWarehouse', 'westStation', 'westWh', 'sand', 'southStation', 'southWh', 'seStation', 'seWh', 'farmSE', 'eastHalt', 'lumberSE', 'quarrySW', 'mineIron', 'mineCopper', 'hubExpress', 'westExpress', 'westGoods'].map((k) => [k, S(k) ? B.platformTiles(S(k)).map((p) => p.x + ',' + p.y).join(' ') : null]));
return { out, LOG };
