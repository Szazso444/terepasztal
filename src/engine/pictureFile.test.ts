import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pictureFile } from './pictureFile';

describe('the file of a picture', () => {
  it('is the WebP where the build lists it, else the PNG', () => {
    const webp = new Set(['structures.webp', 'folder/bed.webp']);
    expect(pictureFile('structures', webp)).toBe('structures.webp');
    expect(pictureFile('folder/bed', webp)).toBe('folder/bed.webp');
    expect(pictureFile('structures-snow', webp)).toBe('structures-snow.png');
  });
  it('is the PNG where nothing lists any', () => {
    expect(pictureFile('structures')).toBe('structures.png');
  });
});

describe('the loaders ask for the file that is there', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** The modules as a build that lists these WebPs has them. */
  async function built(webp: string[]) {
    vi.resetModules();
    vi.stubGlobal('__WEBP_FILES__', webp);
  }

  it('a listed atlas is loaded from its WebP, though its frames file names no format', async () => {
    await built(['props.webp']);
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response('{"frames":{}}', { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal(
      'Image',
      class {
        onerror = () => {};
        set src(url: string) {
          asked.push(url);
          queueMicrotask(() => this.onerror());
        }
      },
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { AtlasRegistry } = await import('./atlas');
    const atlas = new AtlasRegistry(new Set(['props']), '/');
    await atlas.load([
      { name: 'props', generate: () => ({ image: {} as HTMLCanvasElement, frames: {} }) },
    ]);
    expect(asked).toEqual(['/assets/props.webp']);
    vi.restoreAllMocks();
  });

  it('so is a loading picture', async () => {
    await built(['loading-1.webp']);
    const { pictureUrl } = await import('../ui/loadingMath');
    expect(pictureUrl('/', 1)).toBe('/assets/loading-1.webp');
  });

  it('no source builds the address of a .png itself, bar the pictures that stay PNG', () => {
    const src = new URL('../', import.meta.url);
    const found: string[] = [];
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' }) as string[]) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const lines = (readFileSync(new URL(file, src), 'utf8') as string).split('\n');
      for (const line of lines)
        if (
          /(`[^`]*(assets\/|\$\{)[^`]*\.png`|['"][^'"]*assets\/[^'"]*\.png['"])/.test(line) &&
          !/portraits\/|track-materials\/|-snow\.png/.test(line) &&
          !/^\s*(\*|\/\/|\/\*)/.test(line)
        )
          found.push(`${file}: ${line.trim()}`);
    }
    // ask pictureFile (./pictureFile.ts) for the name instead
    expect(found).toEqual([]);
  });
});
