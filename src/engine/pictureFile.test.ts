import { describe, expect, it } from 'vitest';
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
