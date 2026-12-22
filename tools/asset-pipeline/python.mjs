import { spawnSync } from 'node:child_process';

// The interpreter the pipeline's Python-backed tests run. PYTHON overrides the platform default.
export const python = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

const probe = spawnSync(python, ['--version'], { encoding: 'utf8' });

// True when those suites should be skipped: no working interpreter, and not on CI. On CI a missing
// interpreter is a failure, so the copy of the game's rules is always checked there.
export const skipWithoutPython =
  (probe.error !== undefined || probe.status !== 0) && !process.env.CI;

if (skipWithoutPython)
  console.warn(
    `asset pipeline: no Python interpreter "${python}" found; its Python-backed suites are skipped here (set PYTHON to run them; CI always runs them)`,
  );
