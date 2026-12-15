// Stage 5: what a long game has built round the rails: works, power, wires, roads, homes, signals.
const out = {};
// ---- roads: a street through the hub's town, south over the garden railway and the channel on a road bridge to Déliszeg
const road = (tiles) => free(() => {
  for (const [x, y] of tiles) if (ter(x, y) === 3 && !B.bridgeAt(x, y)) B.placeBuilding(x, y, 'bridge_wood', 0);
  return B.placeRoads(tiles.map(([x, y]) => ({ x, y })), { x: tiles[0][0], y: tiles[0][1] }).length;
});
out.roads = {
  high: road(span(108, 126, (x) => [x, 108])),
  south: road(span(108, 131, (y) => [110, y])),
  delta: road(span(110, 104, (x) => [x, 131])),
  west: road(span(60, 74, (x) => [x, 100])),
  lake: road(span(152, 166, (x) => [x, 148])),
};
// ---- works
works('windmill', 'windmill', 112, 96, 4);
works('windmill2', 'windmill', 106, 136, 4);
works('kiln', 'kiln', 60, 98, 4);
works('grinder', 'grinder', 166, 147, 4);
works('colliery', 'colliery', 99, 96, 6);
works('ironworks', 'ironworks', 106, 140, 4);
works('wireMill', 'wire_mill', 108, 132, 4);
works('derrickHub', 'oil_derrick', 121, 107, 4);
works('derrickWest', 'oil_derrick', 100, 109, 3);
works('derrickSE', 'oil_derrick', 158, 163, 5);
works('derrickEast', 'oil_derrick', 135, 107, 4);
works('refinery', 'diesel_refinery', 114, 107, 4);
// the mills that feed four towns are at their third level
free(() => { for (const b of B.buildings.values()) if (b.id === 'windmill') { B.upgradeBuilding(b); B.upgradeBuilding(b); } });
// ---- power: a plant by the hub, a hydro plant on the river, batteries along the electrified lines
works('powerPlant', 'power_plant', 110, 109, 1);
works('hydro', 'hydro_plant', 98, 114, 4);
const batteries = [];
for (const x of [58, 70, 82, 94, 106, 118, 129]) { const b = works('battery' + x, 'substation', x, 105, 1); if (b) batteries.push([b.x, b.y]); }
// the pole line follows the batteries along row 105; the plant stands three tiles off it, one pole short
let poles = 0;
free(() => { for (let x = 56; x <= 130; x += 2) for (const [px, py] of [[x, 105], [x, 104], [x, 106], [x + 1, 105], [x - 1, 105], [x + 1, 104], [x + 1, 106]]) if (B.checkDecor(px, py, 'power_line', 0).ok && B.placeDecor(px, py, 'power_line', 0)) { poles++; break; } });
// no gap in the line: while its poles and batteries fall into separate groups, the shortest chain of free
// tiles from one group to the next gets poles (over the river they stand on a bridge deck)
free(() => {
  const cheb = (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]));
  for (let pass = 0; pass < 20; pass++) {
    const nodes = [...(Array.isArray(B.decor) ? B.decor : [...B.decor.values()]).filter((d) => d.id === 'power_line' && d.y >= 100 && d.y <= 110 && d.x >= 50 && d.x <= 135).map((d) => [d.x, d.y]), ...batteries];
    const comp = nodes.map((_, i) => i);
    const find = (i) => (comp[i] === i ? i : (comp[i] = find(comp[i])));
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (cheb(nodes[i], nodes[j]) <= 2) comp[find(i)] = find(j);
    const mine = nodes.filter((_, i) => find(i) === find(0)), others = nodes.filter((_, i) => find(i) !== find(0));
    if (!others.length) break;
    // breadth-first over the tiles a pole may stand on, two tiles a step
    const key = (p) => p[0] + ',' + p[1], from = new Map(), queue = [];
    for (const n of mine) { from.set(key(n), null); queue.push(n); }
    let end = null;
    while (queue.length && !end) {
      const cur = queue.shift();
      for (const t of near(cur[0], cur[1], 2)) {
        if (t[0] < 50 || t[0] > 135 || t[1] < 100 || t[1] > 110 || from.has(key(t)) || !B.checkDecor(t[0], t[1], 'power_line', 0).ok) continue;
        from.set(key(t), cur);
        if (others.some((o) => cheb(o, t) <= 2)) { end = t; break; }
        queue.push(t);
      }
    }
    if (!end) { say('POLES gap stays', mine.length, others.length); break; }
    for (let t = end; t && from.get(key(t)) !== null; t = from.get(key(t))) if (B.placeDecor(t[0], t[1], 'power_line', 0)) poles++;
  }
});
out.power = { batteries: batteries.length, poles };
// ---- wires: high voltage over the express track, plain wire over the through line and the west line, third rail on the garden railway
const wire = (kind, tiles) => free(() => { let n = 0; for (const [x, y] of tiles) if (T(x, y) && B.checkSupply(x, y, kind).ok && B.placeSupply(x, y, kind)) n++; return n; });
out.wires = {
  hv: wire('hv_catenary', span(56, 103, (x) => [x, 106])),
  plain: wire('catenary', [...span(54, 131, (x) => [x, 103]), ...span(54, 75, (x) => [x, 104]), ...span(107, 126, (x) => [x, 104]), ...LINESD.depotW.path.map((t) => [t.x, t.y]), ...span(105, 111, (x) => [x, 100]), ...span(108, 111, (x) => [x, 99]), [105, 102], [106, 102]]),
  rail: wire('third_rail', span(99, 121, (x) => [x, 111])),
};
// ---- homes
out.houses = { hub: housing('hub', 2, 5), west: housing('west', -2, -3), south: housing('south', 5, 0), se: housing('se', 3, -3) };
out.pop = g.houses.residentsTotal();
// ---- reinforced spans: the lake bridge's platforms are at their second level, a few at the third
let reinforced = 0;
free(() => { for (const b of B.buildings.values()) if (b.id === 'bridge_stone' && b.y === 151 && b.x >= 111 && b.x <= 131) { B.upgradeBuilding(b); if (b.x % 5 === 0) B.upgradeBuilding(b); reinforced++; } });
out.reinforced = reinforced;
// ---- semaphores on the express track: block posts along it, two for each way
const post = (x, y, rot) => free(() => { for (const [tx, ty] of near(x, y, 2)) if (ty === y && plain(tx, ty) && B.checkDecor(tx, ty, 'signal', rot).ok && B.placeDecor(tx, ty, 'signal', rot)) return [tx, ty]; return null; });
out.signals = [[92, 106, 3], [76, 106, 3], [72, 106, 1], [86, 106, 1]].map(([x, y, r]) => post(x, y, r));
// ---- a three-way switch: the three stub roads at the end of the landmark branch
out.threeWay = put(170, 182, 'switch3', 0);
if (out.threeWay === true) out.yard = [straight('branch', [169, 183], [165, 183]), straight('branch', [173, 183], [177, 183]), straight('branch', [171, 184], [171, 184])];
// ---- the landmark is surveyed from its halt and its restoration is under way (it will feed the town when done)
const lm = g.landmarks.items.find((i) => i.def === 'house_between_seasons');
if (lm && S('seasons')) {
  const { pickKey } = await import('/src/sim/landmarks.ts');
  g.landmarks.refreshVisibility(() => true);
  g.landmarks.onArrive(S('seasons'));
  out.landmark = [lm.stage, g.landmarks.start(lm.id, pickKey({ kind: 'produce', cargo: 'food', perDay: 6 }))];
  g.world.setLandmarks(g.landmarks.items);
}
// ---- the grid is one pole short: no battery is powered, so no wire is live and the Electric Age holds.
// The tile that closes it is found by trying: a pole there, and every battery lights up.
const live = () => g.catenary.substations.filter((s0) => s0.powered).length;
out.liveBefore = live();
const plant = NAMED.powerPlant;
if (plant) free(() => {
  for (const [x, y] of near(plant[0] + 1, plant[1] - 2, 3)) {
    if (!B.checkDecor(x, y, 'power_line', 0).ok) continue;
    const d = B.placeDecor(x, y, 'power_line', 0);
    const n = live();
    B.removeDecor(x, y);
    if (d && n === g.catenary.substations.length) { NAMED.missingPole = [x, y]; out.missingPole = [x, y, n]; break; }
    if (d && n > (out.bestPole?.[2] ?? 0)) out.bestPole = [x, y, n];
  }
});
out.liveAfter = live();
return { out, LOG };
