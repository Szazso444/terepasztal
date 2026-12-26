import { describe, expect, it } from 'vitest';
import { Container, Sprite } from 'pixi.js';
import { AtmosphereTint, multiplyTint } from './atmosphere';
import { RiverBanks } from './riverBankView';

const NIGHT = 0x6e80bf,
  SEASON = 0xf8f2dc;

describe('a season that turns at night', () => {
  it('leaves the bank plants under the night at once', () => {
    const objects = new Container(),
      atmosphere = new AtmosphereTint(objects);
    atmosphere.apply(NIGHT);
    const body = objects.addChild(new Sprite()),
      still = { setTint: () => {} },
      view = Object.create(RiverBanks.prototype) as RiverBanks;
    Object.assign(view as object, {
      tiles: new Map([[0, [{ body }]]]),
      floaters: still,
      spray: still,
    });
    view.setTint(SEASON);
    expect(body.tint).toBe(multiplyTint(SEASON, NIGHT));
    // and by day it shows the season's own colour
    atmosphere.apply(0xffffff);
    expect(body.tint).toBe(SEASON);
  });
});
