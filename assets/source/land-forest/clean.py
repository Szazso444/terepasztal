"""Makes the two sheets the atlas is cut from out of the painted ones: `cut-places.png` and `cut-plants.png`.

The painter left a dust of loose texels round the pieces, and a puff of smoke over the kiln (the game's own
smoke rises there). The cut sheets have the pieces alone, and the hawthorn without its blossom, which the
season puts on it (src/render/seasonCoat.ts). `cut-more.png` is the bracken before it rusts.

    python3 assets/source/land-forest/clean.py      (numpy, scipy, Pillow)
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).parent


def clean(name, cells):
    a = np.array(Image.open(HERE / name).convert('RGBA'))
    a[a[..., 3] < 110] = 0
    solid = a[..., 3] > 0
    size = a.shape[0] / cells
    # what hangs together over a gap of a texel is one piece; a speck of dust is not
    label, n = ndimage.label(ndimage.binary_dilation(solid, iterations=1), np.ones((3, 3)))
    area = ndimage.sum(solid, label, range(1, n + 1))
    keep = np.isin(label, 1 + np.flatnonzero(area > 260))
    # loose texels along the outline: with fewer than three neighbours they are dust too
    near = ndimage.convolve(solid.astype(int), np.ones((3, 3), int), mode='constant') - solid
    a[~(keep & (near >= 3))] = 0
    return a, int(size)


def green(cell, pick):
    """The texels `pick` finds take the colour of the leaves round them, their own light and dark kept."""
    rgb = cell[..., :3].astype(float)
    hit = pick(rgb) & (cell[..., 3] > 0)
    hit = ndimage.binary_dilation(hit, iterations=1) & (cell[..., 3] > 0)
    rest = (cell[..., 3] > 0) & ~hit
    w = ndimage.gaussian_filter(rest.astype(float), 9) + 1e-6
    leaf = np.stack([ndimage.gaussian_filter(rgb[..., c] * rest, 9) / w for c in range(3)], -1)
    light = rgb @ [0.299, 0.587, 0.114]
    own = light / (ndimage.gaussian_filter(light * hit, 6) / (ndimage.gaussian_filter(hit.astype(float), 6) + 1e-6) + 1)
    out = cell.copy()
    out[hit, :3] = np.clip(leaf * np.clip(0.55 + 0.6 * own, 0.6, 1.5)[..., None], 0, 255)[hit]
    return out


places, s = clean('places-a1.png', 3)
# the smoke: grey and pale, over the kiln's hole
r, g, b, al = [places[:110, :s, c].astype(int) for c in range(4)]
places[:110, :s][(al > 0) & (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b) < 34) & (r > 88)] = 0
places[:100, :s] = 0
Image.fromarray(places).save(HERE / 'cut-places.png', optimize=True)

plants, s = clean('plants-a1.png', 4)
at = lambda i: plants[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s]
at(5)[:] = green(at(5), lambda c: (c.min(-1) > 118) | (c[..., 2] > c[..., 1] * 0.86) & (c.sum(-1) > 260))
# the drift of leaves is last year's: brown, not fresh from the tree
leaves = at(11)[..., :3].astype(float)
grey = (leaves @ [0.299, 0.587, 0.114])[..., None]
at(11)[..., :3] = np.clip((grey + (leaves - grey) * 0.58) * 0.94, 0, 255)
Image.fromarray(plants).save(HERE / 'cut-plants.png', optimize=True)

rust = at(8).copy()
c = rust[..., :3].astype(float)
hit = (c[..., 0] > c[..., 1] * 1.08) & (rust[..., 3] > 0)
light = c @ [0.299, 0.587, 0.114]
rust[hit, :3] = np.clip(light[hit][:, None] * np.array([0.86, 1.14, 0.42]), 0, 255)
Image.fromarray(rust).save(HERE / 'cut-more.png', optimize=True)
