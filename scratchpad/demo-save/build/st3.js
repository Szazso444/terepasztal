// Stage 3: passing loops, the quarry spur and the tunnel.
const L = {};
L.westTown = loopAt('westTown', [54, 103], [75, 103], 'S');
L.westHub = loopBy('westHub', 'west', [92, 103], 14);
L.nw = loopBy('nw', 'west', [42, 74], 18);
L.north = loopBy('north', 'north', [116, 98], 16);
L.south = loopAt('south', [102, 122], [102, 143], 'E');
L.se = loopAt('se', [151, 151], [168, 151], 'S');
L.ne = loopBy('ne', 'ne', [132, 84], 16);
L.ring = loopAt('ring', [144, 102], [144, 117], 'W');
L.ring2 = loopAt('ring2', [154, 129], [154, 142], 'E');
L.east = loopBy('east', 'ne', [146, 69], 14);
L.landmark = loopBy('landmark', 'landmark', [171, 168], 14);
// the quarry spur leaves the south line westward below the town, onto the rock field; the tunnel line runs on from it
const jq = sw([102, 144], 'N', 'W');
const spur = !!jq && straight('branch', [100, 145], [73, 145], 'quarry');
// the tunnel starts where the rock field still lies on the plain's level, so the rail runs level under the ridge
const tunnel = spur && drillLine('branch', [72, 145], [52, 145], 'quarry');
return { loops: LOOPS, spur, tunnel, LOG };
