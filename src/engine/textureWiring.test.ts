// Game.init hands the atlas its pager, and needs a WebGL renderer to run, so nothing headless can
// ask a game whether it did. This reads the source: crude, but without the line every vehicle
// sheet stays whole on the card and no other test notices.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const game = readFileSync('src/game.ts', 'utf8')
  // comments do not count: a line commented out is a line gone
  .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

describe('the wiring of the vehicle pictures into the game', () => {
  it('pages the atlas’s vehicle sheets through VehicleTextures', () => {
    for (const line of [
      /new VehicleTextures\(/,
      /this\.atlas\.pager = vehicles;/,
      /this\.vehicleTextures = vehicles;/,
      /trainRenderer\.textures = this\.vehicleTextures;/,
      /this\.vehicleTextures\?\.look\(/,
      /this\.vehicleTextures\?\.step\(\);/,
    ])
      expect(
        game,
        `src/game.ts no longer has ${line.source}. If the wiring moved or was renamed, update this test; if it was dropped, the vehicle sheets (engine/vehicleTextures.ts) stay whole on the card`,
      ).toMatch(line);
  });
});
