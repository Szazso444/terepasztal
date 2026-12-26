// The ground of a real map as a picture, painted under Node in seconds, without a browser.
//
//   node scratchpad/land/paint.mjs <out.png> [seed=4242] [at=74,71] [size=1600x900] [zoom=1.5]
//        [season=summer] [things=1] [track=x,y,n] [mesa=1]
//   node scratchpad/land/paint.mjs --time [scale=1]     # ms per chunk over the 40 fixed chunks
//   node scratchpad/land/paint.mjs --batch shots.txt    # one line of the arguments above per picture
//
// `at` is the tile in the middle and `zoom` the game's own (0.75 far, 1.5 middle, 2 close). With
// `things=1` the props, banks, wild plants and places stand on it, as the game puts them there (no
// buildings, no wind, no season on the pictures). `mesa=1` puts the red country in the desert's place. ROOT=<dir> paints with the code of another tree.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)),
  repo = resolve(here, '../..'),
  root = resolve(process.env.ROOT ?? repo),
  out = resolve(repo, `node_modules/.cache/land-${process.pid}.mjs`);
mkdirSync(dirname(out), { recursive: true });
await build({
  entryPoints: [resolve(here, 'harness.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  external: ['pngjs'],
  define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.DEV': 'false' },
  logLevel: 'error',
  plugins: [
    {
      name: 'root',
      setup(b) {
        b.onResolve({ filter: /^@src\// }, async (a) => {
          const path = resolve(root, 'src', a.path.slice(5));
          const r = await b.resolve('./' + path.split('/').pop(), {
            resolveDir: dirname(path),
            kind: a.kind,
          });
          // a tree without the file (an older one) goes on without it
          return r.errors.length ? { path: a.path, namespace: 'none' } : { path: r.path };
        });
        b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default null' }));
      },
    },
  ],
});
const r = spawnSync(
  'node',
  [...(process.env.NODE_ARGS?.split(' ') ?? []), out, ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: { ...process.env, LAND_ASSETS: process.env.ASSETS ?? resolve(root, 'public/assets') },
  },
);
(await import('node:fs')).rmSync(out, { force: true });
process.exit(r.status ?? 1);
