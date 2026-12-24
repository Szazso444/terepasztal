/**
 * The toast after the player enters an age, made from `ageNews` so it cannot promise what the age
 * does not open: the count of each new kind, where to find them, and the building level. An age
 * with nothing but the level (Nuclear, Hyper) says exactly that. DOM-free, so Node tests read it.
 */
import { nextAge } from '../sim/ages';
import { STR } from '../strings';
import { ageNews } from './ageNews';

/** Where the new things of an age are found. */
type Place = 'build' | 'panel' | 'craft' | 'contracts';

/** The sentence about what an age opened, after its first sentence (`STR.hud.ageUp`). */
export function ageNewsSentence(index: number): string {
  const n = ageNews(index);
  const A = STR.ages.arrived;
  const track = n.lines.length + n.bridges.length;
  const parts: [string, Place][] = [];
  const add = (count: number, text: (c: number) => string, place: Place) =>
    count > 0 && parts.push([text(count), place]);
  add(track, A.track, 'build');
  add(n.stations.length, A.stations, 'build');
  add(n.decor.length, A.services, 'build');
  add(n.tools.length, A.tools, 'build');
  add(n.works.length, A.works, 'build');
  add(n.recipes.length, A.recipes, 'panel');
  add(n.supplies.length, A.electric, 'build');
  add(n.locos.length, A.engines, 'craft');
  add(n.wagons.length, A.wagons, 'craft');
  add(n.contracts.length, A.contracts, 'contracts');
  const level = n.level > 1 ? A.level(n.level) : '';
  if (!parts.length) return n.level > 1 ? A.levelOnly(n.level) : '';
  const places = ['build', 'panel', 'craft', 'contracts'] as const;
  const where = places.filter((p) => parts.some(([, q]) => q === p)).map((p) => A.place[p]);
  return [A.news(parts.map(([t]) => t).join(', ')), A.where(where.join(', ')), level]
    .filter(Boolean)
    .join(' ');
}

/** The whole toast for the age at `index`; the last one says that the player got to the end. */
export function ageUpText(index: number): string {
  const last = nextAge(index) === null ? STR.ages.last : '';
  return [STR.hud.ageUp(index), last, ageNewsSentence(index)].filter(Boolean).join(' ');
}
