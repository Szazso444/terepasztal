// Vitest setup file: the tests that predate the game modes pin store-by-store rules, which are
// Hard's, so every test starts on Hard. A test of another mode sets it itself. They predate the
// needs of houses too, which a test of those turns on.
import { beforeEach } from 'vitest';
import { setGameMode } from '../sim/gameMode';
import { rules } from '../sim/rules';

beforeEach(() => {
  setGameMode('hard');
  rules.needsMul = 0;
});
