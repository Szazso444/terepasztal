import { unpackPixels } from './groundCopy';

self.onmessage = async ({ data: { key, copy } }: MessageEvent<{ key: number; copy: Blob }>) => {
  try {
    const pixels = await unpackPixels(copy);
    self.postMessage({ key, pixels }, { transfer: [pixels] });
  } catch (error) {
    self.postMessage({ key, error: String(error) });
  }
};
