/** Which file makes the ground of which material (landscapeModel.ts). */
import { Material } from '../landscapeModel';
import { desert } from './desert';
import { forest } from './forest';
import type { LandBook } from './ground';
import { mesa } from './mesa';
import { plains } from './plains';
import { stone } from './stone';
import { swamp } from './swamp';
import { taiga } from './taiga';

export const LANDS: ReadonlyMap<number, LandBook> = new Map([
  [Material.Grass, plains],
  [Material.Forest, forest],
  [Material.Desert, desert],
  [Material.Taiga, taiga],
  [Material.Swamp, swamp],
  [Material.Alpine, stone],
  [Material.Mesa, mesa],
]);
