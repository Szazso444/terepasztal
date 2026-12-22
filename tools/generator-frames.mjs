/** The frames `src/art`'s generators emit, produced under Node: no browser and no saved snapshot.
 * The generators are TypeScript, so they are read through a Vite server, as
 * tools/building-ground.mjs does. Only groups drawn with `PixelBuf` can be listed here: the
 * painted ones (track, tunnel) need a real canvas and would come out 1x1.
 */
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The atlas groups `tools/illustrated-sprites.mjs` paints over. */
export const PAINTED_GROUPS = ['terrain', 'props', 'structures', 'icons'];

/** Node has no ImageData: the pixels are all the packer's ink trim reads. */
class NodeImageData {
  constructor(a, b, c) {
    this.data = typeof a === 'number' ? new Uint8ClampedArray(a * b * 4) : a;
    this.width = typeof a === 'number' ? a : b;
    this.height = typeof a === 'number' ? b : (c ?? a.length / 4 / b);
  }
}

/** The packer's canvas: it is only written to, and nothing here reads it back. */
const nodeDocument = {
  createElement: () => ({ getContext: () => ({ putImageData() {} }) }),
};

/**
 * One row per generator frame of `groups`, sorted by key: `width` and `height` are the trimmed
 * frame in world pixels, `anchorX` and `anchorY` its anchor from the top-left.
 */
export async function generatorFrames(groups = PAINTED_GROUPS) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { ATLAS_GROUPS } = await server.ssrLoadModule('/src/art/index.ts');
    const was = { ImageData: globalThis.ImageData, document: globalThis.document };
    globalThis.ImageData = NodeImageData;
    globalThis.document = nodeDocument;
    try {
      const rows = [];
      for (const group of groups) {
        const entry = ATLAS_GROUPS.find((g) => g.name === group);
        if (!entry) throw new Error(`No atlas group ${group}`);
        const { frames } = await entry.generate();
        for (const [key, f] of Object.entries(frames))
          rows.push({
            key,
            group,
            width: f.w,
            height: f.h,
            anchorX: f.ax,
            anchorY: f.ay,
          });
      }
      return rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    } finally {
      Object.assign(globalThis, was);
    }
  } finally {
    await server.close();
  }
}
