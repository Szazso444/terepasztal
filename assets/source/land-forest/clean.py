"""Makes the two sheets the atlas is cut from out of the painted ones: `cut-places.png` and `cut-plants.png`.

The painter left a dust of loose texels round the pieces, and a puff of smoke over the kiln (the game's own
smoke rises there). The cut sheets have the pieces alone, and the hawthorn without its blossom, which the
season puts on it (src/render/seasonCoat.ts). `cut-more.png` is the bracken before it rusts. `cut-trees.png` has
every tree in more shapes: `_b` slender, `_c` broad and leaning the other way, `_d` as it stands in the shade of others.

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


def grown(cell, seed, lean=0.0, wide=1.0, high=1.0, tone=(1, 1, 1), bend=9, thin=0.0, foot=None):
    """Another plant of the kind: its outline and boughs moved about, leaves gone here and there at its rim."""
    r = np.random.default_rng(seed)
    n = cell.shape[0]

    def field(size, amount):
        f = ndimage.gaussian_filter(r.standard_normal((n, n)), size)
        return f / np.abs(f).max() * amount

    ys, xs = np.nonzero(cell[..., 3])
    bottom, top = ys.max(), ys.min()
    low = ys > bottom - 6
    mid = xs[low].mean() if foot is None else foot
    y, x = np.mgrid[0:n, 0:n].astype(float)
    up = np.clip((bottom - y) / (bottom - top), 0, 1.2)
    # the foot stays where it is, the crown moves most
    free = np.clip((up - 0.22) * 2.2, 0, 1)
    sx = mid + (x - mid - lean * (bottom - y)) / (1 + (wide - 1) * free) + field(17, bend) * free
    sy = bottom + (y - bottom) / high + field(15, bend * 0.8) * free
    a = cell.astype(float)
    a[..., :3] *= a[..., 3:] / 255
    out = np.stack([ndimage.map_coordinates(a[..., c], [sy, sx], order=1) for c in range(4)], -1)
    out[..., :3] /= np.maximum(out[..., 3:], 1) / 255
    if thin:
        deep = ndimage.distance_transform_edt(out[..., 3] > 100)
        leaf = (field(4.5, 1) + 0.35 * field(2, 1) > 1.05 - thin - 0.6 * np.clip(1 - deep / 26, 0, 1)) & (free > 0.5)
        green_ = out[..., 1] > out[..., 0] * 0.9
        out[leaf & green_, 3] = 0
    out[..., :3] = np.clip(out[..., :3] * np.array(tone), 0, 250)
    out[..., 3] = np.where(out[..., 3] > 105, 255, 0)
    solid = ndimage.binary_opening(out[..., 3] > 0, np.ones((2, 2)))
    label, k = ndimage.label(solid, np.ones((3, 3)))
    size = ndimage.sum(solid, label, range(1, k + 1))
    out[~np.isin(label, 1 + np.flatnonzero(size > 60))] = 0
    return out.round().astype(np.uint8)


DEEP = (0.66, 0.76, 0.82)
trees = np.zeros((4 * s, 4 * s, 4), np.uint8)
SHAPES = [
    (0, dict(seed=11, lean=0.05, wide=0.84, high=1.0, tone=(1.06, 1.03, 0.96), thin=0.12)),
    (0, dict(seed=15, lean=-0.06, wide=1.0, high=0.86, tone=(0.93, 0.98, 0.94), thin=0.16)),
    (0, dict(seed=19, lean=0.03, wide=0.92, high=0.95, tone=DEEP, thin=0.08)),
    (2, dict(seed=23, lean=0.04, wide=0.76, high=1.0, tone=(1.0, 1.0, 0.95), thin=0.14)),
    (2, dict(seed=27, lean=-0.05, wide=1.08, high=0.82, tone=(0.86, 0.94, 0.9), thin=0.18)),
    (2, dict(seed=31, lean=-0.02, wide=0.9, high=0.94, tone=DEEP, thin=0.1)),
    (1, dict(seed=35, lean=0.06, wide=0.8, high=1.0, tone=(0.98, 1.0, 0.92), thin=0.12)),
    (1, dict(seed=39, lean=-0.07, wide=1.12, high=0.84, tone=(0.9, 1.0, 0.9), thin=0.14)),
    (1, dict(seed=43, lean=0.02, wide=0.95, high=0.93, tone=(0.74, 0.83, 0.84), thin=0.1)),
    (3, dict(seed=47, lean=0.07, wide=0.8, high=0.9, tone=(0.92, 0.98, 0.9), thin=0.12)),
    (9, dict(seed=51, wide=0.72, high=0.95, bend=12, thin=0.3)),
    (9, dict(seed=55, wide=0.9, high=0.8, bend=14, tone=(0.9, 0.95, 0.9), thin=0.42)),
    (4, dict(seed=59, lean=0.08, wide=0.8, high=1.05, bend=12, thin=0.2)),
    (7, dict(seed=63, wide=1.15, high=0.8, bend=14, thin=0.2)),
    (8, dict(seed=67, wide=0.75, high=1.0, bend=12, tone=(0.92, 0.98, 0.95), thin=0.1)),
    (5, dict(seed=71, lean=-0.08, wide=0.9, high=1.1, bend=12, thin=0.2)),
]
for i, (of, how) in enumerate(SHAPES):
    trees[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s] = grown(rust if of == 8 else at(of), **how)
Image.fromarray(trees).save(HERE / 'cut-trees.png', optimize=True)
