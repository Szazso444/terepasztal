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


def leaves_of(cell, small=70):
    """The texels of a crown: green, and not the trunk, a bough or a root."""
    c = cell[..., :3].astype(float)
    leaf = (cell[..., 3] > 0) & (c[..., 1] > c[..., 0] * 0.98) & (c[..., 1] > c[..., 2] * 1.1)
    leaf = ndimage.median_filter(leaf.astype(np.uint8), 5) > 0
    label, k = ndimage.label(leaf)
    size = ndimage.sum(leaf, label, range(1, k + 1))
    leaf = np.isin(label, 1 + np.flatnonzero(size > 90)) & (cell[..., 3] > 0)
    # what is left between and round the leaves in small bits is no wood: it is the palest leaves
    rest = (cell[..., 3] > 0) & ~leaf
    label, k = ndimage.label(rest, np.ones((3, 3)))
    size = ndimage.sum(rest, label, range(1, k + 1))
    foot = np.unique(label[np.nonzero(cell[..., 3])[0].max() - 6:])
    return leaf | np.isin(label, np.setdiff1d(1 + np.flatnonzero(size < small), foot)) & rest


# a crown's colours from its deep shade to its lit cap
RAMPS = {
    'beech': [(22, 38, 28), (48, 74, 36), (100, 128, 50), (158, 170, 72), (204, 204, 106)],
    'beech_cool': [(18, 36, 28), (38, 66, 38), (78, 112, 50), (130, 154, 68), (182, 190, 98)],
    'oak': [(16, 32, 26), (32, 58, 34), (68, 98, 42), (118, 138, 56), (168, 176, 84)],
    'oak_warm': [(20, 34, 25), (42, 64, 32), (86, 108, 42), (138, 152, 58), (188, 190, 92)],
    'birch': [(32, 50, 30), (68, 94, 42), (116, 138, 56), (168, 178, 76), (208, 208, 112)],
    'maple': [(24, 42, 28), (56, 86, 38), (108, 136, 52), (162, 174, 72), (206, 206, 106)],
}


def relit(cell, ramp, cap=1.0, marks=0.55, deep=1.0, stand=False):
    """
    The crown painted over in one broad light: a lit cap at the upper left, a dark side at the lower
    right that ends in a dark line, and few of the leaves' own marks between. Beside another crown its
    lit cap stands before the dark side of the one behind, so a stand is trees and not one texture.
    With `stand` the light belongs to the crown alone: its boughs and leaves hardly break it, and its
    lower right lies in deep shade. Those are the trees that stand crown to crown.
    """
    leaf = leaves_of(cell, 1 << 30 if stand else 70)
    out = cell.astype(float)
    n = cell.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(float)
    lum = out[..., :3] @ [0.299, 0.587, 0.114]
    w = leaf.astype(float)
    blur = lambda v, q: ndimage.gaussian_filter(v * w, q) / np.maximum(ndimage.gaussian_filter(w, q), 1e-3)
    # the form of the crown's larger boughs, and of its leaf masses
    fine, mass, whole = lum - blur(lum, 3.2), blur(lum, 3.2) - blur(lum, 11), 0
    spread = lambda v: v / max(1e-3, np.percentile(np.abs(v[leaf]), 92))
    fine, mass = spread(fine), spread(mass)
    # dark chips between leaves are drawn in, light leaves stay
    fine = np.where(fine < 0, fine * 0.45, fine)
    ys, xs = np.nonzero(leaf)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    rx, ry = (xs.max() - xs.min()) / 2, (ys.max() - ys.min()) / 2
    u, v = (x - cx) / rx, (y - cy) / ry
    # a ball lit from the upper left, bent by the crown's own swell so that no edge of light is a ruler's
    r = np.random.default_rng(int(lum[leaf].sum()) % 9973)
    bend = ndimage.gaussian_filter(r.standard_normal((n, n)), 9)
    bend = bend / np.abs(bend).max() * 0.3
    if stand:
        ball = -(0.5 * u + 0.86 * v) - 0.12 + 0.8 * bend
        light = 0.45 + 0.42 * np.tanh(ball * 2.3)
        # each clump of leaves has an edge of light on the lit side, and a dark line under it
        clump = blur(lum, 1.3) - blur(lum, 9)
        clump = np.tanh(clump / max(1e-3, np.percentile(np.abs(clump[leaf]), 80)) * 1.5)
        light += clump * np.where(clump > 0, 0.17, 0.2) * np.clip(light * 1.5, 0.55, 1)
    else:
        ball = -(0.5 * u + 0.72 * v) + bend + 0.34 * mass
        light = 0.45 + 0.4 * np.tanh(ball * 1.6)
    # how far in from the side the shade lies on
    solid = cell[..., 3] > 0
    inner = ndimage.distance_transform_edt(ndimage.shift(solid, (-5, -4), order=0) & solid)
    light -= 0.17 * deep * np.clip(1 - inner / 6, 0, 1) * (ball < 0.35)
    light = np.maximum(light, 0.12 if stand else 0.07)
    # three broad steps, their edges broken by leaves, and a little of the slope between them
    steps = light + 0.08 * fine
    flat = np.select([steps < 0.3, steps < 0.53, steps < 0.74], [0.2, 0.42, 0.64], 0.86)
    # leaves show in the light and are lost in the shade
    leaves = fine * (0.07 + 0.1 * light) if stand else 0.15 * marks * fine * (0.55 + 0.9 * light)
    t = np.clip(0.55 * flat + 0.45 * light + leaves + 0.03 * mass, 0.02, 0.98) * cap
    stops = np.array(RAMPS[ramp], float)
    at_ = t * (len(stops) - 1)
    k = np.clip(at_.astype(int), 0, len(stops) - 2)
    painted = stops[k] + (stops[k + 1] - stops[k]) * (at_ - k)[..., None]
    out[leaf, :3] = painted[leaf]
    # wood stays wood in every season: nothing of it is as green as a leaf (src/render/seasonCoat.ts)
    bark = solid & ~leaf
    if ramp.startswith('beech') or ramp == 'birch':
        grey = out[bark, :3].mean(-1)[:, None]
        out[bark, :3] = grey + (out[bark, :3] - grey) * 0.4
    else:
        out[bark, 1] = np.minimum(out[bark, 1], out[bark, 0] * 0.8)
        out[bark, 2] = np.minimum(out[bark, 2], out[bark, 0] * 0.66)
    if stand:
        # deep in a wood a trunk is in shade, most of all where its boughs go up into the leaves
        high = np.clip((np.nonzero(solid)[0].max() - y) / (3.2 * ry), 0, 1)
        dim = (0.6 if ramp.startswith('beech') else 0.8) * (1 - 0.42 * high)
        out[bark, :3] = (out[..., :3] * dim[..., None] * (0.97, 1, 1.02))[bark]
        if not ramp.startswith('beech'):
            out[bark, 1:3] = np.minimum(out[bark, 1:3], out[bark, :1] * (0.8, 0.66))
    return np.clip(out, 0, 250).round().astype(np.uint8)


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
# the trees among them, by their place: how each crown is painted, and how bright it is
TREE_RAMP = {0: ('oak', 1.0), 1: ('oak_warm', 0.95), 2: ('oak', 0.8), 3: ('beech', 1.0), 4: ('beech_cool', 0.95),
             5: ('beech_cool', 0.78), 6: ('birch', 1.0), 7: ('birch', 0.92), 8: ('birch', 0.82), 9: ('maple', 0.95)}
for i, (of, how) in enumerate(SHAPES):
    # a crown's colour comes with its light: a tint before it would make leaves of a trunk
    one = grown(rust if of == 8 else at(of), **{**how, **({'tone': (1, 1, 1)} if i in TREE_RAMP else {})})
    if i in TREE_RAMP:
        one = relit(one, *TREE_RAMP[i], stand=i in (2, 5))
    trees[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s] = one
Image.fromarray(trees).save(HERE / 'cut-trees.png', optimize=True)


# --- the trees of a stand ------------------------------------------------------------------------------
# Twelve more, each a painted tree bent as one piece, so that its limbs run up into its leaves. Some are turned
# about before they are lit: the light of a wood falls from one side on all of them. `cut-stand.png` holds them.


def leafed(cell, seed):
    """The beech with a bough of its own leaves over the end of its trunk, which the painting leaves bare."""
    n = cell.shape[0]
    c = cell[..., :3].astype(float)
    grey = (cell[..., 3] > 0) & (c.max(-1) - c.min(-1) < 26) & (c.mean(-1) > 56)
    grey[:, :100] = grey[:, 156:] = False
    wide = grey.sum(1)
    top = np.nonzero(wide >= 5)[0][-1]
    # from the foot up to where the trunk ends (a leaf may lie across it on the way)
    while wide[top - 5:top].max() >= 4:
        top -= 1
    while wide[top] < 4:
        top += 1
    x = int(np.nonzero(grey[top + 2])[0].mean())
    r = np.random.default_rng(seed)
    v, u = np.mgrid[0:n, 0:n].astype(float)
    rough = ndimage.gaussian_filter(r.standard_normal((n, n)), 1.8)
    rough = rough / np.abs(rough).max() * 0.6
    out = cell.copy()
    # twice: dark leaves behind, the lit bough from its upper right before them
    for fx, fy, tx, ty, rx, ry in ((34, -1, 9, 7, 21, 9), (21, -9, 4, 8, 21, 10)):
        on = ((u - x - tx) / rx) ** 2 + ((v - top - ty) / ry) ** 2 + rough < 1
        bough = np.roll(cell, (ty - fy, tx - fx), (0, 1))
        leaf = (bough[..., 3] > 0) & (bough[..., 1].astype(int) > bough[..., 0].astype(int) + 4)
        out[on & leaf] = bough[on & leaf]
    return out


BOLE = {'oak': at(0).copy(), 'beech': leafed(at(2), 5)}
# (kind, turned about, how it is bent, its colours and how bright it is)
STAND = [
    ('beech', False, dict(seed=101, lean=0.03, wide=0.62, high=0.7, bend=9, thin=0.14), 'beech_cool', 1.05),
    ('oak', False, dict(seed=108, lean=-0.03, wide=0.66, high=0.74, bend=9, thin=0.16), 'oak_warm', 1.0),
    ('beech', False, dict(seed=109, lean=0.02, wide=0.86, high=1.06, bend=13, thin=0.1), 'beech_cool', 0.8),
    ('oak', True, dict(seed=110, lean=0.02, wide=0.94, high=1.04, bend=13, thin=0.1), 'oak', 0.82),
    ('beech', True, dict(seed=111, lean=0.05, wide=0.92, high=0.92, bend=14, thin=0.16), 'beech', 0.92),
    ('oak', True, dict(seed=112, lean=-0.05, wide=1.02, high=0.88, bend=15, thin=0.16), 'oak_warm', 0.92),
    ('beech', True, dict(seed=113, lean=-0.06, wide=1.12, high=0.86, bend=15, thin=0.14), 'beech_cool', 1.0),
    ('oak', True, dict(seed=114, lean=0.06, wide=1.06, high=1.0, bend=15, thin=0.14), 'oak', 1.0),
    ('beech', True, dict(seed=115, lean=0.0, wide=0.8, high=1.0, bend=13, thin=0.14), 'beech_cool', 1.06),
    ('oak', False, dict(seed=116, lean=0.07, wide=0.84, high=1.06, bend=14, thin=0.16), 'oak_warm', 0.9),
    ('beech', False, dict(seed=117, lean=-0.1, wide=0.74, high=1.1, bend=17, thin=0.22), 'beech', 0.88),
    ('beech', True, dict(seed=118, lean=0.09, wide=1.0, high=0.98, bend=18, thin=0.24), 'beech_cool', 0.94),
]
stand = np.zeros((4 * s, 4 * s, 4), np.uint8)
for i, (kind, about, how, ramp, bright) in enumerate(STAND):
    cell = BOLE[kind][:, ::-1] if about else BOLE[kind]
    stand[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s] = relit(grown(cell, **how), ramp, bright, stand=True)
Image.fromarray(stand).save(HERE / 'cut-stand.png', optimize=True)

# the four painted trees in the same light, once everything has been taken from them
for i, ramp, cap in ((0, 'oak', 1.05), (1, 'birch', 0.96), (2, 'beech', 1.0), (3, 'maple', 1.0)):
    at(i)[:] = relit(at(i), ramp, cap)
Image.fromarray(plants).save(HERE / 'cut-plants.png', optimize=True)
