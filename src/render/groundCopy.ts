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
/** How long a worker with copies to unpack may stay silent before it is taken for stuck (ms). */
export const UNPACK_TIMEOUT_MS = 10_000;

type Waiting = {
  copy: Blob;
  resolve: (pixels: ArrayBuffer) => void;
  reject: (why: Error) => void;
};
/** A worker, the copies it has been sent, and the timer that runs while it has any. */
type Hand = {
  worker: Worker;
  waiting: Map<number, Waiting>;
  timer: ReturnType<typeof setTimeout> | null;
};

/**
 * The browser's unpacker: its workers start with the first copy asked for. Every promise it gives
 * is settled: a worker that fails or falls silent rejects what waits on it.
 */
export function workerUnpacker(): Unpacker {
  let hands: Hand[] = [],
    asked = 0;
  const quit = (hand: Hand) => {
    if (hand.timer !== null) clearTimeout(hand.timer);
    hand.timer = null;
    hand.worker.terminate();
  };
  const stop = (why: string) => {
    const gone = hands;
    hands = [];
    for (const hand of gone) {
      quit(hand);
      for (const { reject } of hand.waiting.values()) reject(new Error(why));
    }
  };
  /** Gives the worker its time anew, or none where nothing waits on it. */
  const watch = (hand: Hand) => {
    if (hand.timer !== null) clearTimeout(hand.timer);
    hand.timer = hand.waiting.size ? setTimeout(() => replace(hand), UNPACK_TIMEOUT_MS) : null;
  };
  const start = (): Hand => {
    const worker = new Worker(new URL('./groundCopy.worker.ts', import.meta.url), {
      type: 'module',
    });
    const hand: Hand = { worker, waiting: new Map(), timer: null };
    worker.onmessage = ({ data }) => {
      const wait = hand.waiting.get(data.key);
      if (!wait) return;
      hand.waiting.delete(data.key);
      watch(hand);
      if (data.pixels) wait.resolve(data.pixels);
      else wait.reject(new Error(data.error));
    };
    worker.onerror = () => stop('a worker unpacking ground pictures failed');
    return hand;
  };
  const send = (hand: Hand, key: number, wait: Waiting) => {
    hand.waiting.set(key, wait);
    hand.worker.postMessage({ key, copy: wait.copy });
    if (hand.timer === null) watch(hand);
  };
  /**
   * A silent worker goes: the copy it had longest is given up, and a fresh one takes the others.
   */
  const replace = (hand: Hand) => {
    const i = hands.indexOf(hand);
    if (i < 0) return;
    quit(hand);
    const [first, ...rest] = hand.waiting;
    try {
      hands[i] = start();
      for (const [key, wait] of rest) send(hands[i], key, wait);
    } catch (error) {
      for (const [, wait] of rest) wait.reject(error as Error);
      stop(String(error));
    }
    first?.[1].reject(new Error('a worker unpacking ground pictures gave no answer'));
  };
  return {
    unpack: (copy) =>
      new Promise((resolve, reject) => {
        while (hands.length < UNPACKERS) hands.push(start());
        const key = asked++;
        send(hands[key % UNPACKERS], key, { copy, resolve, reject });
      }),
    destroy: () => stop('the landscape is gone'),
  };
}
