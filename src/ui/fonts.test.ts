import { afterEach, describe, expect, it, vi } from 'vitest';
import { fontsOrTimeout, loadFonts } from './fonts';

/** a stand-in `document` whose `fonts.load` answers with `answer(face)` */
function fakeFonts(answer: (face: string) => Promise<unknown>) {
  const load = vi.fn((face: string) => answer(face));
  vi.stubGlobal('document', { fonts: { load } });
  return load;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('loadFonts', () => {
  it('resolves at once with no document', async () => {
    await expect(loadFonts()).resolves.toBeUndefined();
  });

  it('asks for every shipped face with the Hungarian letters and waits for them all', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const load = fakeFonts(() => gate);
    let done = false;
    const p = loadFonts().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    expect(load).toHaveBeenCalledTimes(3);
    for (const [, text] of load.mock.calls as unknown as [string, string][])
      expect(text).toContain('ő');
    release();
    await p;
    expect(done).toBe(true);
  });

  it('resolves when a face fails to load', async () => {
    fakeFonts((face) =>
      face.includes('Pagella') ? Promise.reject(new Error('404')) : Promise.resolve([]),
    );
    await expect(loadFonts()).resolves.toBeUndefined();
  });
});

describe('fontsOrTimeout', () => {
  it('gives up after its time when a face never arrives', async () => {
    vi.useFakeTimers();
    fakeFonts(() => new Promise(() => {}));
    let done = false;
    const p = fontsOrTimeout(2000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
  });

  it('settles as soon as the fonts are in', async () => {
    vi.useFakeTimers();
    fakeFonts(() => Promise.resolve([]));
    let done = false;
    const p = fontsOrTimeout(2000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(done).toBe(true);
  });
});
