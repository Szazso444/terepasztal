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
    // a fuel building stands beside track and faces it: a coaling stage and a water tower side by
    // side, a tower alone on the other line, and none off the rails
    const place = (x: number, y: number, id: string) =>
      w.builder.placeDecor(x, y, id, w.builder.trackFacingRots(x, y)[0] ?? 0);
    expect(place(20, 11, 'fuel_stop')).not.toBeNull();
    expect(place(21, 11, 'water_tower')).not.toBeNull();
    expect(place(45, 13, 'water_tower')).not.toBeNull();
    expect(place(50, 30, 'fuel_stop')).toBeNull();

    const tiles = w.builder.serviceTiles();
    expect(tiles.length).toBeGreaterThan(3);
    const seen = new Set<string>();
    for (const t of tiles) {
      const key = `${t.x},${t.y}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(t, key).toEqual({ x: t.x, y: t.y, faced: t.faced, ...w.builder.serviceAt(t.x, t.y) });
      expect(t.fuel || t.water, key).toBe(true);
    }
    // each building's faced tile is listed as one, and every station tile that offers something is listed
    for (const [x, y] of [
      [20, 10],
      [21, 10],
      [45, 14],
    ])
      expect(tiles.find((t) => t.x === x && t.y === y)?.faced, `${x},${y}`).toBe(true);
    for (const st of w.builder.stations)
      for (const p of w.builder.platformTiles(st)) {
        const at = w.builder.serviceAt(p.x, p.y);
        if (at.fuel || at.water) expect(seen.has(`${p.x},${p.y}`), `${p.x},${p.y}`).toBe(true);
      }
  });
});
