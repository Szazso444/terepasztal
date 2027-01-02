import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import checker from 'vite-plugin-checker';
import { trafficDiagnostics } from './tools/traffic-dev';

// The atlas groups that ship a file pair: src/engine/atlas.ts warns when one of them falls back to
// its generator, and stays quiet for a group that has no file. Read when the server or build starts.
const atlasFiles = readdirSync(new URL('./public/assets', import.meta.url))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length));

// The pictures that ship as WebP and have no PNG beside them, so the game asks for the file that is
// there (src/engine/pictureFile.ts).
const assetFiles = new Set(
  readdirSync(new URL('./public/assets', import.meta.url), {
    recursive: true,
    encoding: 'utf8',
  }).map((f) => f.split(sep).join('/')),
);
const webpFiles = [...assetFiles].filter(
  (f) => f.endsWith('.webp') && !assetFiles.has(`${f.slice(0, -'.webp'.length)}.png`),
);

/** A picture written or removed under `public/assets` restarts the dev server: the list is stale. */
function pictureList(): Plugin {
  const root = fileURLToPath(new URL('./public/assets', import.meta.url));
  return {
    name: 'picture-list',
    configureServer(server) {
      const changed = (path: string) => {
        if (path.startsWith(root) && /\.(png|webp)$/.test(path)) void server.restart();
      };
      server.watcher.on('add', changed).on('unlink', changed);
    },
  };
}

/**
 * The source version the atlas cache keys generated groups by (`src/engine/atlasCache.ts`): a hash
 * of every file under `src`, path and bytes, so a change to a generator, the packer, the palette or
 * the shipped content makes every stored group a miss. Only a build has one. The dev server's is
 * null, which turns the cache off there: its source changes under it while it runs.
 */
function atlasSourceVersion(): Plugin {
  const hashSource = () => {
    const root = fileURLToPath(new URL('./src', import.meta.url));
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(root, `${e.parentPath}${sep}${e.name}`).split(sep).join('/'))
      .sort();
    const hash = createHash('sha256');
    for (const f of files)
      hash
        .update(`${f}\n`)
        .update(readFileSync(`${root}/${f}`))
        .update('\n');
    return hash.digest('hex').slice(0, 16);
  };
  return {
    name: 'atlas-source-version',
    config: (_, { command }) => ({
      define: {
        __ATLAS_SOURCE_VERSION__: command === 'build' ? JSON.stringify(hashSource()) : 'null',
      },
    }),
  };
}

export default defineConfig({
  server: { host: true, port: 5173 },
  build: { target: 'es2022', sourcemap: true },
  define: {
    __ATLAS_FILES__: JSON.stringify(atlasFiles),
    __WEBP_FILES__: JSON.stringify(webpFiles),
  },
  plugins: [
    trafficDiagnostics(),
    atlasSourceVersion(),
    pictureList(),
    // Type errors reach the browser as an overlay while the dev server runs, instead of waiting
    // for the next `npm run build`. The build runs tsc itself, so the checker stays out of it.
    checker({ typescript: true, enableBuild: false }),
  ],
});
