import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canCopy, UNPACK_TIMEOUT_MS, workerUnpacker } from './groundCopy';

/** A worker that keeps what it is sent and answers when told to. */
class StubWorker {
  static made: StubWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: { key: number; copy: Blob }[] = [];
  terminated = false;
  constructor() {
    StubWorker.made.push(this);
  }
  postMessage(message: { key: number; copy: Blob }) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  answer(n: number, error?: string) {
    const { key } = this.sent[n];
    this.onmessage?.({ data: error ? { key, error } : { key, pixels: new ArrayBuffer(key) } });
  }
}

beforeEach(() => {
  StubWorker.made = [];
  vi.stubGlobal('Worker', StubWorker);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What became of a promise: its value, its error's message, or nothing yet. */
function fate(promise: Promise<ArrayBuffer>) {
  const seen: { of?: number | string } = {};
  promise.then(
    (pixels) => (seen.of = pixels.byteLength),
    (error: Error) => (seen.of = error.message),
  );
  return seen;
}
const copy = new Blob(['x']);
const ask = (n: number) => {
  const unpacker = workerUnpacker();
  return { unpacker, asked: Array.from({ length: n }, () => fate(unpacker.unpack(copy))) };
};

describe('workerUnpacker', () => {
  it('starts two workers with the first copy and gives each answer to its own asker', async () => {
    expect(StubWorker.made).toHaveLength(0);
    const { asked } = ask(4);
    const [a, b] = StubWorker.made;
    expect([a.sent.map((m) => m.key), b.sent.map((m) => m.key)]).toEqual([
      [0, 2],
      [1, 3],
    ]);
    b.answer(1);
    a.answer(1, 'bad copy');
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map((f) => f.of)).toEqual([undefined, undefined, 'bad copy', 3]);
  });

  it('rejects all that waits when a worker fails or the unpacker goes, and starts anew', async () => {
    const { unpacker, asked } = ask(3);
    StubWorker.made[0].onerror!();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.every((f) => typeof f.of === 'string')).toBe(true);
    expect(StubWorker.made.every((w) => w.terminated)).toBe(true);
    const next = fate(unpacker.unpack(copy));
    expect(StubWorker.made).toHaveLength(4);
    unpacker.destroy();
    await vi.advanceTimersByTimeAsync(0);
    expect(next.of).toBe('the landscape is gone');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a silent worker: its first copy fails and a fresh one takes the rest', async () => {
    const { asked } = ask(6);
    const [silent, sound] = StubWorker.made;
    for (let i = 0; i < 3; i++) sound.answer(i);
    await vi.advanceTimersByTimeAsync(UNPACK_TIMEOUT_MS);
    expect(silent.terminated).toBe(true);
    expect(sound.terminated).toBe(false);
    const fresh = StubWorker.made[2];
    expect(fresh.sent.map((m) => m.key)).toEqual([2, 4]);
    expect(asked[0].of).toContain('no answer');
    fresh.answer(0);
    fresh.answer(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map((f) => f.of !== undefined)).toEqual(Array(6).fill(true));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not count a worker that keeps answering as silent', async () => {
    const { asked } = ask(8);
    const [a] = StubWorker.made;
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(UNPACK_TIMEOUT_MS - 1);
      a.answer(i);
      StubWorker.made[1].answer(i);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(StubWorker.made).toHaveLength(2);
    expect(asked.map((f) => typeof f.of)).toEqual(Array(8).fill('number'));
  });
});

describe('canCopy', () => {
  it('is false where the browser cannot pack or unpack', () => {
    expect(canCopy()).toBe(true);
    vi.stubGlobal('CompressionStream', undefined);
    expect(canCopy()).toBe(false);
  });
});
