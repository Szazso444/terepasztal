/**
 * The painter's pixels of a chunk, kept losslessly compressed in a Blob (which the browser may
 * spill to disk) so that a level let go of on the card comes back without painting again. The paint
 * worker packs; `groundCopy.worker.ts` unpacks, off the main thread.
 */

export const canCopy = () =>
  typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

export function packPixels(pixels: Uint8ClampedArray<ArrayBuffer>): Promise<Blob> {
  return new Response(
    new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate-raw')),
  ).blob();
}

export function unpackPixels(copy: Blob): Promise<ArrayBuffer> {
  return new Response(
    copy.stream().pipeThrough(new DecompressionStream('deflate-raw')),
  ).arrayBuffer();
}

/** Turns a copy back into pixels. */
export type Unpacker = { unpack(copy: Blob): Promise<ArrayBuffer>; destroy(): void };

/** Workers that unpack side by side. */
const UNPACKERS = 2;

type Waiting = { resolve: (pixels: ArrayBuffer) => void; reject: (why: Error) => void };

/** The browser's unpacker: its workers start with the first copy asked for. */
export function workerUnpacker(): Unpacker {
  const waiting = new Map<number, Waiting>();
  let workers: Worker[] = [],
    asked = 0;
  const stop = (why: string) => {
    for (const worker of workers) worker.terminate();
    workers = [];
    for (const { reject } of waiting.values()) reject(new Error(why));
    waiting.clear();
  };
  const start = () => {
    const worker = new Worker(new URL('./groundCopy.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = ({ data }) => {
      const wait = waiting.get(data.key);
      waiting.delete(data.key);
      if (data.pixels) wait?.resolve(data.pixels);
      else wait?.reject(new Error(data.error));
    };
    worker.onerror = () => stop('a worker unpacking ground pictures failed');
    return worker;
  };
  return {
    unpack: (copy) =>
      new Promise((resolve, reject) => {
        if (!workers.length) workers = Array.from({ length: UNPACKERS }, start);
        const key = asked++;
        waiting.set(key, { resolve, reject });
        workers[key % workers.length].postMessage({ key, copy });
      }),
    destroy: () => stop('the landscape is gone'),
  };
}
