import { describe, it, expect, vi } from 'vitest';
import { simWorld, line, station } from '../testing/simWorld';

vi.mock('../engine/audio', () => ({ sfx: vi.fn(), audio: {} }));

describe('Builder.serviceTiles', () => {
  it('lists, for every tile a service reaches, exactly what serviceAt says is offered there', () => {
    const w = simWorld({ size: 80, terrain: 'grass' });
    w.builder.free = true;
    for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
    line(w, 4, 10, 60);
    line(w, 4, 14, 60);
    station(w, 'depot', 2, 10);
    station(w, 'depot', 30, 16);
    // a coaling stage and a water tower reaching the same tiles, one of each alone, and one off the rails
    expect(w.builder.placeDecor(20, 12, 'fuel_stop', 0)).not.toBeNull();
    expect(w.builder.placeDecor(21, 12, 'water_tower', 0)).not.toBeNull();
    expect(w.builder.placeDecor(45, 12, 'water_tower', 0)).not.toBeNull();
    expect(w.builder.placeDecor(50, 30, 'fuel_stop', 0)).not.toBeNull();

    const tiles = w.builder.serviceTiles();
    expect(tiles.length).toBeGreaterThan(10);
    const seen = new Set<string>();
    for (const t of tiles) {
      const key = `${t.x},${t.y}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(t, key).toEqual({ x: t.x, y: t.y, ...w.builder.serviceAt(t.x, t.y) });
      expect(t.fuel || t.water, key).toBe(true);
    }
    // and no tile that offers something is missing from the list
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 80; x++) {
        const at = w.builder.serviceAt(x, y);
        if (at.fuel || at.water) expect(seen.has(`${x},${y}`), `${x},${y}`).toBe(true);
      }
  });
});
