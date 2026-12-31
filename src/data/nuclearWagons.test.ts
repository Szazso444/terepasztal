import { describe, expect, it } from 'vitest';
import { content } from './content';

const wagon = (id: string) => content.wagons.find((w) => w.id === id)!;

describe('the Nuclear Age’s own tank and coach', () => {
  for (const [id, carries, before] of [
    ['heavy_water_tanker', 'liquid', 'heavy_tanker'],
    ['panorama_coach', 'people', 'double_deck_coach'],
  ])
    it(`${id} is a Trunk Line wagon worth more than ${before}`, () => {
      const w = wagon(id),
        old = wagon(before);
      expect(w).toMatchObject({ tier: 3, class: 'carrier', size: 'medium', carries });
      expect(w.capacity).toBeGreaterThan(old.capacity);
      expect(w.capacity / w.weight).toBeGreaterThan(old.capacity / old.weight);
    });
});
