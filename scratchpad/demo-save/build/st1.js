// Stage 1: the hub. A through line on row 103 with a long passing loop; the platforms stand at the loop's
// middle, so a train at them fouls no switch. The depot's four gates are dead ends off two leads.
// building stock for the stages to come; the game's own stock is set at the end, once every depot stands
for (const id of ['wood', 'stone', 'iron', 'water', 'wheat', 'food', 'coal', 'diesel', 'sand', 'crude', 'iron_ore', 'copper_ore', 'wire']) g.stores.global.amounts.set(id, 2400);
straight('branch', [99, 103], [131, 103], 'central');
const dep = free(() => grantDepot(B, 'depot', 112, 99, 0));
if (!dep) say('DEPOT refused'); else NAMED.depot = dep.id;
const jw = sw([105, 103], 'W', 'N'), je = sw([127, 103], 'E', 'N');
if (jw) way('depotW', 'branch', [jw.exit, [111, 100]]);
if (je) way('depotE', 'branch', [je.exit, [114, 100]]);
// the depot's second track joins each lead beside its gate (a gate is a dead end: nothing runs through the shed)
if (!siding([108, 100], 'W', 'N', 1)) say('GATE W99');
if (!siding([116, 100], 'E', 'N', 1)) say('GATE E99');
loopAt('hub', [107, 103], [126, 103], 'S');
beside('hubStation', 'station', 'hub', -1);
beside('hubWarehouse', 'warehouse', 'hub', 1);
beside('townhall', 'town', 'hub', -6);
return { LOG };
