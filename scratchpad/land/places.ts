// Where a biome's places stand on a map; see places.mjs.
import { generateMap } from '../../src/world/mapgen';
import { placeAt, placesFor, bookAt, PLACE_BOOKS } from '../../src/render/land/places';
import { parcelAt, boundsOf } from '../../src/render/land/meadows';
const seed = Number(process.argv[2] ?? 4242),
  book = PLACE_BOOKS[process.argv[3] ?? 'plains'],
  map = generateMap(seed, { w: 160, h: 160 } as never),
  seen = new Map<string, string[]>(),
  add = (k: string, x: number, y: number) => seen.set(k, [...(seen.get(k) ?? []), `${x},${y}`]);
let tiles = 0,
  pieces = 0;
const parcels = new Map<object, number>();
for (let y = 0; y < map.h; y++)
  for (let x = 0; x < map.w; x++) {
    if (bookAt(map, x, y) !== book) continue;
    tiles++;
    pieces += placesFor(map, x, y, {
      occupied: () => false,
      paved: () => false,
      deck: () => false,
    } as never).length;
    const p = placeAt(map, x, y);
    if (p) add(book.places.find((b) => b.pieces[0].id === p[0].id)?.name ?? p[0].id, x, y);
    const q = parcelAt(seed, x + map.originX, y + map.originY);
    if (q) parcels.set(q, (parcels.get(q) ?? 0) + 1);
  }
console.log(`${seed}: ${tiles} tiles, ${pieces} pieces, origin ${map.originX},${map.originY}`);
for (const [k, v] of seen) console.log(k, v.length, v.join(' '));
for (const [q, n] of parcels) {
  const p = q as ReturnType<typeof parcelAt> & object;
  const all = (p.x1 - p.x0) * (p.y1 - p.y0);
  if (n > all * 0.7)
    console.log(
      p.use,
      p.bloom,
      `${p.x0 - map.originX},${p.y0 - map.originY}..${p.x1 - map.originX},${p.y1 - map.originY}`,
      [...boundsOf(seed, p).values()].flat().length,
    );
}
