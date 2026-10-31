// Vitest setup file: the tests that predate the game modes pin store-by-store rules, which are
// Hard's, so every test starts on Hard. A test of another mode sets it itself.
import { beforeEach } from 'vitest';
import { setGameMode } from '../sim/gameMode';

beforeEach(() => setGameMode('hard'));
