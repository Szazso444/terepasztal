// Stage 2: the lines out of the hub. The long runs are laid dead straight, since only straights climb a
// slope, and the planner makes the bends between them.
const R = {};
// west along row 103, then north up column 42 to the forests
// the mounds where the towns of the west and the lake shore will stand are levelled first, with the Lower tool
R.levelledTowns = flatten(62, 99, 70, 102) + flatten(158, 146, 169, 151);
R.west = straight('branch', [98, 103], [46, 103], 'west') && straight('branch', [42, 98], [42, 60], 'west') && join([46, 103], [42, 98], 'branch', 'west');
R.levelledEast = flatten(131, 99, 135, 104);
R.east = straight('branch', [135, 100], [146, 100], 'east') && join([131, 103], [135, 100], 'branch', 'east');
const jnn = sw([129, 103], 'W', 'N');
R.north = !!jnn && way('north', 'branch', [jnn.exit, [108, 95], [108, 76]]);
// south down column 102, over the channel, and east along row 151 over the lake; the mounds in the way are levelled first
R.levelled = flatten(92, 143, 104, 151);
const js = sw([102, 103], 'E', 'S');
R.south = !!js && straight('branch', [102, 105], [102, 148], 'south') && straight('branch', [106, 151], [176, 151], 'south') && join([102, 148], [106, 151], 'branch', 'south');
// the lake depot at the far end of the lake line: the trains of the south-east are built and turned here
const ldep = free(() => grantDepot(B, 'depot', 178, 150, 0));
if (!ldep) say('LDEPOT refused'); else { ldep.name = 'Tópart Depot'; NAMED.ldepot = ldep.id; }
const jn = swAny(span(139, 141, (x) => [x, 100]), 'W', 'N');
R.ne = !!jn && way('ne', 'branch', [jn.exit, [132, 78], [138, 72], [164, 72]]);
// the east shore line: off the east line, down the shore, over the strait and into the forest. It ends there, a
// few tiles short of the lake line: closed into a ring, trains would run it both ways and meet head-on, so it
// stays a branch, and every train on it turns at its end
const jr = swAny(span(143, 145, (x) => [x, 100]), 'W', 'S');
R.ring = !!jr && straight('branch', [jr.exit[0], 102], [jr.exit[0], 123], 'ring') && straight('branch', [149, 126], [152, 126], 'ring') && straight('branch', [154, 129], [154, 145], 'ring')
  && join([jr.exit[0], 123], [149, 126], 'branch', 'ring') && join([152, 126], [154, 129], 'branch', 'ring');
// the branch to the House Between Seasons, the landmark on the southern shore: it leaves the lake line facing the depot
const jl = sw([171, 151], 'E', 'S');
R.landmark = !!jl && straight('branch', [jl.exit[0], 153], [jl.exit[0], 181], 'landmark');
// the lake depot's second track joins the line beside its gate
if (!siding([174, 151], 'W', 'N', 1)) say('GATE lake');
// the express depot and its two trunk tracks west to the sands: gates laid as trunk first, so big engines may leave
free(() => { for (const [x, y] of [[103, 106], [103, 107], [106, 106], [106, 107]]) if (!B.placeTrack(x, y, item('straight', 'trunk'), 1)) say('XGATE', x, y); });
const xdep = free(() => grantDepot(B, 'depot', 104, 106, 0));
if (!xdep) say('XDEPOT refused'); else { xdep.name = 'Express Depot'; NAMED.xdepot = xdep.id; }
R.trunk1 = straight('trunk', [102, 106], [56, 106]);
R.trunk2 = straight('trunk', [102, 107], [56, 107]);
// the garden railway of the first days: narrow gauge out of the old depot, over the south line on the level
R.tramE = straight('narrow', [114, 111], [121, 111], 'tramE');
R.tramW = straight('narrow', [109, 111], [99, 111], 'tramW');
return { R, LOG, len: Object.fromEntries(Object.entries(LINESD).map(([k, v]) => [k, v.path.length])) };
