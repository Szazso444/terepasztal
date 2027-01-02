"""Makes the two sheets the atlas is cut from out of the painted ones: `cut-places.png` and `cut-plants.png`.

The painter left a dust of loose texels round the pieces, and a puff of smoke over the kiln (the game's own
smoke rises there). The cut sheets have the pieces alone, and the hawthorn without its blossom, which the
season puts on it (src/render/seasonCoat.ts). `cut-more.png` is the bracken before it rusts. `cut-trees.png` has
every tree in more shapes: `_b` slender, `_c` broad and leaning the other way, `_d` as it stands in the shade of others.
The trees of a stand are on `cut-stand.png`, the lone oak and beeches on `cut-shapes.png`, the two old trees that rise
over a wood on `cut-old.png`, at the size they are drawn.

    python3 assets/source/land-forest/clean.py      (numpy, scipy, Pillow)
"""
from pathlib import Path
import json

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


def grown(cell, seed, lean=0.0, wide=1.0, high=1.0, tone=(1, 1, 1), bend=9, thin=0.0, foot=None, up=1.0):
    """
    Another plant of the kind: its outline and boughs moved about, leaves gone here and there at its rim.
    `up` times as large, its leaves drawn from the painting once and not from a picture of it.
    """
    r = np.random.default_rng(seed)
    n = cell.shape[0]

    def field(size, amount):
        f = ndimage.gaussian_filter(r.standard_normal((n, n)), size)
        return f / np.abs(f).max() * amount

    ys, xs = np.nonzero(cell[..., 3])
    bottom, top = ys.max(), ys.min()
    low = ys > bottom - 6
    mid = xs[low].mean() if foot is None else foot
    y, x = np.mgrid[0:round(n * up), 0:round(n * up)] / up
    at_ = lambda f: f if up == 1 else ndimage.map_coordinates(f, [y, x], order=1, mode='nearest')
    rise = np.clip((bottom - y) / (bottom - top), 0, 1.2)
    # the foot stays where it is, the crown moves most
    free = np.clip((rise - 0.22) * 2.2, 0, 1)
    sx = mid + (x - mid - lean * (bottom - y)) / (1 + (wide - 1) * free) + at_(field(17, bend)) * free
    sy = bottom + (y - bottom) / high + at_(field(15, bend * 0.8)) * free
    a = cell.astype(float)
    a[..., :3] *= a[..., 3:] / 255
    out = np.stack([ndimage.map_coordinates(a[..., c], [sy, sx], order=3) for c in range(4)], -1)
    out = np.clip(out, 0, 255)
    out[..., :3] = np.clip(out[..., :3] / (np.maximum(out[..., 3:], 1) / 255), 0, 255)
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
    'beech_cool': [(18, 36, 28), (38, 66, 38), (74, 110, 50), (130, 156, 68), (192, 202, 102)],
    'oak': [(16, 32, 26), (32, 58, 34), (68, 98, 42), (122, 144, 56), (188, 194, 92)],
    # in a stand two kinds lead, and are told by their green: oaks deep and cool, beeches light and warm
    'oak_stand': [(12, 36, 20), (26, 62, 32), (62, 102, 40), (124, 150, 54), (196, 204, 92)],
    'oak_stand_old': [(16, 37, 19), (34, 62, 30), (76, 106, 40), (138, 156, 56), (206, 208, 96)],
    'beech_stand': [(20, 40, 20), (46, 74, 32), (92, 124, 48), (150, 166, 66), (206, 206, 104)],
    'oak_warm': [(20, 34, 25), (42, 64, 32), (86, 108, 42), (142, 156, 58), (204, 204, 98)],
    'birch': [(32, 50, 30), (68, 94, 42), (116, 138, 56), (168, 178, 76), (208, 208, 112)],
    'maple': [(24, 42, 28), (56, 86, 38), (108, 136, 52), (162, 174, 72), (206, 206, 106)],
}


def relit(cell, ramp, cap=1.0, marks=0.55, deep=1.0):
    """
    The crown painted over in one broad light: a lit cap at the upper left, a dark side at the lower
    right that ends in a dark line, and few of the leaves' own marks between. Beside another crown its
    lit cap stands before the dark side of the one behind, so a stand is trees and not one texture.
    """
    leaf = leaves_of(cell)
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
    ball = -(0.5 * u + 0.72 * v) + bend + 0.34 * mass
    light = 0.45 + 0.4 * np.tanh(ball * 1.6)
    # how far in from the side the shade lies on
    solid = cell[..., 3] > 0
    inner = ndimage.distance_transform_edt(ndimage.shift(solid, (-5, -4), order=0) & solid)
    light -= 0.17 * deep * np.clip(1 - inner / 6, 0, 1) * (ball < 0.35)
    light = np.maximum(light, 0.07)
    # three broad steps, their edges broken by leaves, and a little of the slope between them
    steps = light + 0.08 * fine
    flat = np.select([steps < 0.3, steps < 0.53, steps < 0.74], [0.2, 0.42, 0.64], 0.86)
    # leaves show in the light and are lost in the shade
    leaves = 0.15 * marks * fine * (0.55 + 0.9 * light)
    t = np.clip(0.55 * flat + 0.45 * light + leaves + 0.03 * mass, 0.02, 0.98) * cap
    stops = np.array(RAMPS[ramp], float)
    at_ = t * (len(stops) - 1)
    k = np.clip(at_.astype(int), 0, len(stops) - 2)
    painted = stops[k] + (stops[k + 1] - stops[k]) * (at_ - k)[..., None]
    out[leaf, :3] = painted[leaf]
    # wood stays wood in every season: nothing of it is as green as a leaf (src/render/seasonCoat.ts)
    bark = solid & ~leaf
    if ramp == 'birch':
        grey = out[bark, :3].mean(-1)[:, None]
        out[bark, :3] = grey + (out[bark, :3] - grey) * 0.4
    else:
        out[bark, 1] = np.minimum(out[bark, 1], out[bark, 0] * 0.8)
        out[bark, 2] = np.minimum(out[bark, 2], out[bark, 0] * 0.66)
    return np.clip(out, 0, 250).round().astype(np.uint8)


def clad(cell, ramp, bright=1.0, up=1.0, stand=False, grain=None):
    """
    An oak or a beech in its painted leaves, lit from the upper left. The painting's own light says what is
    a tier of leaves and what is a leaf; the crown says how much light there is. The two together fall into
    a deep shade, three tones and a lit cap, whose edges are those of the leaves. A dark line runs round it
    all, broad on the side away from the light: that is the gap to the crown behind. With `stand` its boughs
    lie in the shade of its leaves and its trunk in that of the wood. A tree drawn larger than it was painted
    has the marks of `grain`, a tree of the painted size, on it: its leaves are no larger than the others'.
    """
    # (the white stems of a birch are no leaves, however small)
    leaf = leaves_of(cell, 1 << 30 if stand and ramp != 'birch' else 70)
    solid = cell[..., 3] > 0
    n = cell.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(float)
    # moss in a hollow of the trunk is none of the crown's leaves
    label, k = ndimage.label(leaf)
    size = ndimage.sum(leaf, label, range(1, k + 1))
    leaf = np.isin(label, 1 + np.flatnonzero(size > 500 * up * up))
    out = cell.astype(float)
    r, g, b = out[..., 0], out[..., 1], out[..., 2]
    lum = out[..., :3] @ [0.299, 0.587, 0.114]
    bough = leaf & ((r > g * 1.06) | (out[..., :3].max(-1) - out[..., :3].min(-1) < 20))
    bough = ndimage.binary_opening(bough, np.ones((2, 2)))
    w = leaf.astype(float)
    blur = lambda v, q: ndimage.gaussian_filter(v * w, q * up) / np.maximum(ndimage.gaussian_filter(w, q * up), 1e-3)
    spread = lambda v: np.tanh(v / max(1e-3, np.percentile(np.abs(v[leaf]), 75)) * 0.9)
    each, tier = spread(lum - blur(lum, 1.8)), spread(blur(lum, 1.6) - blur(lum, 13))
    ys, xs = np.nonzero(leaf)
    u = (x - (xs.min() + xs.max()) / 2) / ((xs.max() - xs.min()) / 2)
    v = (y - (ys.min() + ys.max()) / 2) / ((ys.max() - ys.min()) / 2)
    ball = np.tanh(-(0.62 * u + 0.72 * v) * 1.5)
    # crown to crown it is the crown's own light that tells one from the next
    whole, parts = (0.4, 0.14) if stand else (0.27, 0.2)
    light = (0.42 if stand else 0.45) + whole * ball + parts * tier + 0.13 * each * (1 + 0.5 * ball)
    if grain is not None:
        light += 0.2 * grain[:n, :n] * (0.8 + 0.4 * ball)
        each = np.clip(0.45 * each + 0.9 * grain[:n, :n], -1, 1)
    if stand:
        # its upper left is one broad cap, and a third of it, at the lower right, lies in real shade
        side = -(0.62 * u + 0.72 * v)
        light += 0.1 * np.clip((side - 0.22) / 0.4, 0, 1) - 0.2 * np.clip((-side - 0.12) / 0.4, 0, 1)
    light = np.where(bough, np.minimum(light, 0.3 + 0.12 * ball), light)
    light = ndimage.gaussian_filter(light, 0.55)
    tones = np.array([0.1, 0.28, 0.5, 0.75, 0.98])
    step = np.clip(np.searchsorted([0, 0.23, 0.4, 0.57, 0.72], light) - 1, 0, 4)
    t = 0.7 * tones[step] + 0.3 * np.clip(light * 1.12, 0, 1)
    # nor is the lit cap one flat light
    # nor one: each cluster has its lit leaves and the dark of the ones below
    t = np.where(light > 0.68, (0.84 + 0.17 * each) if stand else 0.9 + 0.09 * np.where(each < 0, 1.6 * each, each), t)
    if stand:
        # and in the shade leaves are still told, dimly
        t = np.where(light < 0.3, t + 0.075 * each + 0.07 * np.clip(tier, 0, 1), t)
    rim = ndimage.distance_transform_edt(np.pad(solid, 1))[1:-1, 1:-1] < 1.5
    away = lambda d: solid & ~ndimage.shift(solid, (-round(d * up),) * 2, order=0)
    dark = np.where(away(3), 0.6, 1) * (np.where(away(9) & (ball < 0.3), 0.68, 1) if stand else 1)
    # its lit side has no dark line: there it stands bright before the crown behind
    line = np.where(rim & ~((ball > 0.35) & (light > 0.5)), 0.62, 1) if stand else np.where(rim, 0.62, 1)
    t = np.clip(t * line * dark * (1 + (bright - 1) * (1 - 0.5 * np.clip(ball, 0, 1))), 0.03, 0.98)
    stops = np.array(RAMPS[ramp], float)
    k = np.clip((t * (len(stops) - 1)).astype(int), 0, len(stops) - 2)
    out[leaf, :3] = (stops[k] + (stops[k + 1] - stops[k]) * (t * (len(stops) - 1) - k)[..., None])[leaf]
    # wood stays wood in every season: nothing of it is as green as a leaf (src/render/seasonCoat.ts)
    bark = solid & ~leaf
    beech = ramp.startswith('beech')
    if beech or ramp == 'birch':
        grey = out[bark, :3].mean(-1)[:, None]
        out[bark, :3] = grey + (out[bark, :3] - grey) * 0.4
    if stand:
        # most of all where its boughs go up into the leaves
        high = np.clip((np.nonzero(solid)[0].max() - y) / (1.6 * (ys.max() - ys.min())), 0, 1)
        if ramp != 'birch':
            out[bark, :3] = (out[..., :3] * ((0.62 if beech else 0.8) * (1 - 0.42 * high))[..., None])[bark]
    if not beech and ramp != 'birch':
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
TREE_RAMP = {0: ('oak', 1.0), 1: ('oak_warm', 0.95), 2: ('oak', 0.8),
             6: ('birch', 1.0), 7: ('birch', 0.92), 8: ('birch', 0.82), 9: ('maple', 0.95)}
for i, (of, how) in enumerate(SHAPES):
    if of == 2:
        continue
    # a crown's colour comes with its light: a tint before it would make leaves of a trunk
    one = grown(rust if of == 8 else at(of), **{**how, **({'tone': (1, 1, 1)} if i in TREE_RAMP else {})})
    if i in TREE_RAMP:
        # an oak is in its painted leaves; the slender beeches of `SHAPES` are clad further down
        one = clad(one, *TREE_RAMP[i], stand=i == 2) if of == 0 else relit(one, *TREE_RAMP[i])
    trees[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s] = one
Image.fromarray(trees).save(HERE / 'cut-trees.png', optimize=True)


# --- the trees of a stand ------------------------------------------------------------------------------
# A tree in several shapes, each bent from the painted one as a whole, so that its limbs run up into its leaves.
# Some are turned about before they are lit: the light of a wood falls from one side on all of them. They are made
# at the size they are drawn at, two texels to a pixel at the sharp scale, and shown at no other.
# `cut-stand.png` holds them, `cut-old.png` the two old ones that rise over the rest.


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


BOLE = {'oak': at(0).copy(), 'beech': leafed(at(2), 5), 'birch': at(1).copy(), 'maple': at(3).copy()}


def foot(cell, seed, wide=1.0):
    """The trunk with a foot of its own: it widens to the ground and ends in roots to both sides."""
    solid = cell[..., 3] > 0
    out = cell.copy()
    c = cell[..., :3].astype(float)
    bark = solid & ~((c[..., 1] > c[..., 0] * 0.98) & (c[..., 1] > c[..., 2] * 1.1))
    low = np.nonzero(solid.any(1))[0].max()
    n = cell.shape[0]
    # the trunk where it is whole: a little above the ground
    at_ = low - round(0.1 * n)
    xs = np.nonzero(bark[at_])[0]
    runs = np.split(xs, np.nonzero(np.diff(xs) > 2)[0] + 1)
    trunk = max(runs, key=len)
    mid, half = trunk.mean(), len(trunk) / 2 * wide
    r = np.random.default_rng(seed)
    wave = ndimage.gaussian_filter(r.standard_normal(2 * n), 2.2 * n / 256)
    wave = wave / np.abs(wave).max()
    for y in range(at_, low + 1):
        t = (y - at_) / max(1, low - at_)
        reach = half * (1 + 1.25 * t ** 2.4)
        # (the painted roots go: these take their place)
        gone = bark[y] & (np.abs(np.arange(n) - mid) > reach)
        out[y, gone] = 0
        for x in range(max(0, int(mid - reach - 4)), min(n, int(mid + reach + 5))):
            d = (x - mid) / reach
            # its lower edge runs out in three or four roots
            edge = 0.84 - 0.2 * abs(d) ** 2 + 0.16 * wave[int(x + n / 2)]
            if abs(d) > 1 or t > edge:
                if t > 0.15 and bark[y, x]:
                    out[y, x] = 0
                continue
            # the bark of the whole trunk drawn out over it, lit from the left, dark between the roots
            sx = int(np.clip(round(mid + d * half), 0, n - 1))
            sy = int(at_ - (y - at_) * 0.8)
            col = cell[sy, sx, :3] if bark[sy, sx] else cell[at_, sx, :3]
            tone = 1 - t * (0.3 * max(0, d) + 0.5 * max(0.0, -wave[int(x + n / 2)]) + 0.18)
            out[y, x, :3] = np.clip(col * tone, 0, 250)
            out[y, x, 3] = 255
    return out


# (its kind, turned about, how it is bent, its colours, how bright it is, how wide it stands, world px). The last
# three stand where a wood ends.
STAND = {
    'oak_h': ('oak', False, dict(seed=108, lean=-0.03, wide=0.72, high=0.8, bend=9), 'oak_stand_old', 1.0, 46),
    'oak_k': ('oak', True, dict(seed=110, lean=0.02, wide=0.94, high=1.04, bend=13), 'oak_stand', 0.8, 60),
    'oak_l': ('oak', True, dict(seed=112, lean=-0.05, wide=1.02, high=0.88, bend=15), 'oak_stand', 0.96, 66),
    'oak_m': ('oak', True, dict(seed=114, lean=0.06, wide=1.06, high=1.0, bend=15), 'oak_stand', 1.0, 68),
    'oak_n': ('oak', False, dict(seed=116, lean=0.07, wide=0.84, high=1.06, bend=14), 'oak_stand_old', 0.94, 56),
    'oak_o': ('oak', False, dict(seed=131, lean=-0.06, wide=0.96, high=0.94, bend=16), 'oak_stand', 1.04, 60),
    'beech_k': ('beech', False, dict(seed=109, lean=0.02, wide=0.86, high=1.06, bend=13), 'beech_cool', 0.8, 54),
    'beech_l': ('beech', True, dict(seed=111, lean=0.05, wide=0.92, high=0.92, bend=14), 'beech_stand', 0.94, 58),
    'beech_m': ('beech', True, dict(seed=113, lean=-0.06, wide=1.12, high=0.86, bend=15), 'beech_stand', 1.0, 62),
    'beech_n': ('beech', True, dict(seed=115, lean=0.0, wide=0.8, high=1.0, bend=13), 'beech_stand', 1.04, 52),
    'beech_o': ('beech', False, dict(seed=117, lean=-0.1, wide=0.74, high=1.1, bend=17), 'beech_stand', 0.9, 50),
    'beech_p': ('beech', True, dict(seed=118, lean=0.09, wide=1.0, high=0.98, bend=18), 'beech_cool', 0.96, 60),
    # the beeches of a wood's rim, in the full light
    'beech_q': ('beech', False, dict(seed=181, lean=0.03, wide=0.78, high=1.08, bend=12), 'beech_stand', 1.08, 46),
    'beech_r': ('beech', True, dict(seed=182, lean=-0.05, wide=0.9, high=0.8, bend=13), 'beech_stand', 1.12, 42),
    'beech_s': ('beech', False, dict(seed=183, lean=0.06, wide=1.16, high=0.94, bend=14), 'beech_stand', 1.06, 62),
    'beech_t': ('beech', True, dict(seed=184, lean=-0.03, wide=0.72, high=1.16, bend=12), 'beech_cool', 1.08, 48),
    'beech_u': ('beech', False, dict(seed=185, lean=0.05, wide=1.0, high=0.9, bend=15), 'beech_stand', 1.1, 54),
    'oak_r': ('oak', False, dict(seed=141, lean=0.05, wide=0.84, high=0.96, bend=12), 'oak_stand_old', 1.02, 52),
    'oak_s': ('oak', True, dict(seed=142, lean=-0.06, wide=1.0, high=0.84, bend=13), 'oak_stand', 1.06, 58),
    'oak_t': ('oak', False, dict(seed=143, lean=0.0, wide=1.12, high=0.82, bend=14), 'oak_stand_old', 1.0, 64),
}
OLD = {
    'oak_king': ('oak', True, dict(seed=114, lean=0.06, wide=1.06, high=1.0, bend=15), 'oak_stand', 0.9, 108),
    'beech_king': ('beech', False, dict(seed=117, lean=-0.1, wide=0.74, high=1.1, bend=17), 'beech_stand', 0.94, 84),
}
# the trees of a glade, the birches and maples of a wood, and the young ones of both (`_y`, places/forest.ts)
GLADE = {
    'birch_tall': ('birch', False, dict(seed=151, lean=0.02, wide=1.0, high=1.06, bend=8), 'birch', 1.0, 50),
    'birch_side': ('birch', True, dict(seed=152, lean=-0.05, wide=0.92, high=0.98, bend=10), 'birch', 0.94, 38),
    'beech_glade': ('beech', True, dict(seed=153, lean=0.03, wide=0.8, high=0.96, bend=12), 'beech_stand', 0.94, 42),
    'birch_w': ('birch', False, dict(seed=161, lean=0.05, wide=0.86, high=1.0, bend=9), 'birch', 0.96, 38),
    'birch_x': ('birch', True, dict(seed=162, lean=-0.06, wide=1.06, high=0.9, bend=12), 'birch', 0.9, 44),
    'maple_w': ('maple', False, dict(seed=163, lean=0.03, wide=0.96, high=0.94, bend=10), 'maple', 0.96, 36),
    'maple_x': ('maple', True, dict(seed=164, lean=-0.05, wide=0.86, high=0.9, bend=10), 'maple', 0.9, 31),
    'maple_y': ('maple', False, dict(seed=165, lean=0.04, wide=0.84, high=1.0, bend=9), 'maple', 1.0, 30),
    'maple_z': ('maple', True, dict(seed=166, lean=-0.04, wide=0.9, high=0.9, bend=9), 'maple', 0.96, 24),
    'birch_y': ('birch', True, dict(seed=167, lean=0.05, wide=0.86, high=0.96, bend=9), 'birch', 1.0, 28),
    'beech_y': ('beech', False, dict(seed=168, lean=0.03, wide=0.7, high=0.78, bend=9), 'beech_cool', 1.0, 42),
    'beech_z': ('beech', True, dict(seed=169, lean=-0.04, wide=0.74, high=0.86, bend=10), 'beech_stand', 1.0, 32),
    'beech_x': ('beech', False, dict(seed=170, lean=-0.05, wide=0.84, high=1.04, bend=12), 'beech_stand', 1.0, 46),
    'maple_t': ('maple', True, dict(seed=171, lean=0.06, wide=0.98, high=0.9, bend=11), 'maple', 0.94, 34),
}
# a sapling the places use at sizes of their own (src/render/land/places/forest.ts)
SAPLING = ('beech', False, dict(seed=101, lean=0.03, wide=0.62, high=0.7, bend=9), 'beech_cool', 1.05)


def clustered(cell, ramp, bright, up, kind, seed):
    """
    The crown set anew in clusters of leaves at the size they are seen: the painted tree says where there are leaves,
    how its boughs lie in tiers and where the light falls. Every cluster is one thing: a lobed shape with a light tip
    at its upper left, its own tone and a darker lower side, over the dark gap to the one below. So leaves are never
    averaged, whatever size the tree has. Oaks have round clusters, beeches flat sprays that droop outward, birches
    and maples small ones.
    """
    leaf = leaves_of(cell, 1 << 30 if kind in ('oak', 'beech') else 14)
    n = cell.shape[0]
    label, k = ndimage.label(leaf)
    size = ndimage.sum(leaf, label, range(1, k + 1))
    # (moss in a hollow of an oak is none of its leaves)
    leaf = np.isin(label, 1 + np.flatnonzero(size > (420 * up * up if kind == 'oak' else 1)))
    solid = cell[..., 3] > 0
    if kind == 'birch':
        # its stems are white, with little colour, down to the ground
        c = cell[..., :3].astype(float)
        rows = np.nonzero(solid.any(1))[0]
        stem = (c.max(-1) - c.min(-1) < 0.34 * c.max(-1)) & (c.mean(-1) > 78)
        leaf &= ~ndimage.binary_dilation(ndimage.binary_opening(stem, np.ones((3, 1))))
        leaf[round(rows.max() - 0.2 * np.ptp(rows)):] = False
    out = cell.astype(float)
    lum = out[..., :3] @ [0.299, 0.587, 0.114]
    w = leaf.astype(float)
    blur = lambda v, q: ndimage.gaussian_filter(v * w, q * up) / np.maximum(ndimage.gaussian_filter(w, q * up), 1e-3)
    tier = blur(lum, 3) - blur(lum, 15)
    tier = np.tanh(tier / max(1e-3, np.percentile(np.abs(tier[leaf]), 75)))
    ys, xs = np.nonzero(leaf)
    cx, cy, hx, hy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, np.ptp(xs) / 2, np.ptp(ys) / 2
    rng = np.random.default_rng(seed)
    # half a cluster across and down, texels (two of them are a pixel at the sharp scale), and how many lobes it has
    rx, ry, lobes, depth = {'oak': (12.5, 10.5, 7, 0.17), 'beech': (14, 7, 9, 0.2), 'birch': (6.5, 9, 6, 0.2),
                            'maple': (8.2, 7.4, 6, 0.24)}[kind]
    # one to a place of a jittered lattice, the farther rows first
    places = []
    for j in range(int(n / (ry * 1.02)) + 1):
        for i in range(int(n / (rx * 1.3)) + 1):
            x = (i + 0.5 * (j % 2) + 0.55 * (rng.random() - 0.5)) * rx * 1.3
            y = (j + 0.6 * (rng.random() - 0.5)) * ry * 1.02
            q, t = int(y), int(x)
            if q < n and t < n and leaf[q, t]:
                places.append((y, x))
    places.sort()
    tone = np.full((n, n), np.nan)
    tone[leaf] = 0.06
    dist = ndimage.distance_transform_edt(leaf)
    # A crown is a few boughs' crowns, each a round of leaves with its own light side, the lower before the higher.
    # Its body comes first: one light from the upper left over the whole of it, a middle, a dark underside. The leaves
    # only break it up, sharply in the light and hardly in the shade.
    boughs = []
    room = 0.62 if hx > 150 else 0.74
    for y, x in sorted(places, key=lambda _: rng.random()):
        if dist[int(y), int(x)] > 0.14 * hx and all(np.hypot(x - q, y - p) > room * hx for p, q in boughs):
            boughs.append((y, x))
    boughs.sort(reverse=True)
    if seed % 3 == 0:
        # some crowns have a loose edge: sprays that stand out from it
        rim = np.nonzero(ndimage.binary_dilation(leaf, iterations=round(3.4 * up) + 3) & ~leaf & (y_of(n) < cy + 0.5 * hy))
        for k in rng.choice(len(rim[0]), 11, replace=False):
            places.append((float(rim[0][k]), float(rim[1][k])))
        places.sort()
    for y, x in places:
        u, v = (x - cx) / hx, (y - cy) / hy
        side = 0.55 * u + 0.84 * v
        for p, q in boughs:
            du, dv = (x - q) / (0.58 * hx), (y - p) / (0.5 * hx)
            if np.hypot(du, dv) < 1:
                side = 0.62 * side + 0.44 * (0.5 * du + 0.87 * dv)
                break
        light = 0.45 - 0.46 * np.tanh(2.0 * (side + 0.0)) + 0.07 * tier[int(y), int(x)] + 0.06 * (rng.random() - 0.5)
        light = min(0.88, max(0.12, light))
        # where the light falls the sprays are large, and small in the shade; three kinds of them
        sort = rng.random()
        wide_, high_, n_ = (1.0, 1.0, lobes) if sort < 0.45 else (1.5, 0.74, lobes + 2) if sort < 0.75 else (0.66, 0.72, 5)
        big = (0.7 + 0.5 * rng.random()) * (0.82 + 0.5 * light)
        inside_ = dist[int(y), int(x)]
        big *= (0.66 + 0.34 * min(1, inside_ / (rx * 1.3))) * min(1, 0.55 + 0.45 * up)
        a, b = rx * big * wide_, ry * big * high_
        turn = rng.random() * 6.283
        droop = (0.34 if kind == 'beech' else 0.5 if sort >= 0.45 else 0.0) * u + 0.3 * (rng.random() - 0.5)
        reach = int(max(a, b) * 1.4) + 3
        y0, y1, x0, x1 = max(0, int(y) - reach), min(n, int(y) + reach + 1), max(0, int(x) - reach), min(n, int(x) + reach + 1)
        gy, gx = np.mgrid[y0:y1, x0:x1].astype(float)
        dx, dy = gx - x, gy - y
        px, py = (dx * np.cos(droop) + dy * np.sin(droop)) / a, (dy * np.cos(droop) - dx * np.sin(droop)) / b
        ang, far = np.arctan2(py, px), np.hypot(px, py)
        wave = np.cos(n_ * ang + turn)
        edge = 1 - depth + depth * wave + 0.08 * np.cos(2 * ang + 2 * turn)
        inside = far < edge
        # how sharply its leaves are told apart
        keen = min(1, max(0.12, (light - 0.1) / 0.5))
        # the gap: what lies right below and to the right of it is in its shade
        shade = ~inside & (np.hypot(px - 0.16, py - 0.34) < edge * 1.04)
        part = tone[y0:y1, x0:x1]
        part[shade & ~np.isnan(part)] *= 0.82 - 0.26 * keen
        lit = -(0.62 * px + 0.78 * py)
        # each lobe is a leaf: its own light is that of where it lies in the cluster, with a vein of shade between two
        lobe = np.round((n_ * ang + turn) / 6.2832) * 6.2832 / n_ - turn / n_
        own = -(0.62 * np.cos(lobe) + 0.78 * np.sin(lobe)) * np.clip(far * 2.2, 0, 1)
        value = light * np.select([own > 0.45, own > -0.35], [1 + 0.16 * keen, 1.0], 0.9 - 0.16 * keen)
        value = np.where((far > 0.34 * edge) & (wave < -0.5), value * (0.94 - 0.14 * keen), value)
        value = np.where((lit > 0.3) & (far > 0.45) & (wave > 0.1), np.minimum(0.97, value + 0.07 * keen), value)
        part[inside] = value[inside]
    grown_ = ~np.isnan(tone)
    # where no cluster lies at the rim the crown has a bay there, and no black spot before the sky
    bare = leaf & (tone < 0.0601)
    bay = ndimage.binary_propagation(np.pad(~solid, 1, constant_values=True), mask=np.pad(~solid | bare, 1, constant_values=True))[1:-1, 1:-1] & bare
    # (but over its trunk the crown holds together)
    low = np.nonzero((solid & ~leaf).any(1))[0]
    trunk = np.nonzero((solid & ~leaf)[low.max() - round(0.1 * np.ptp(low))])[0].mean()
    wander = ndimage.gaussian_filter(rng.standard_normal(n), 2.5) * 0.35 * hx
    bay &= ~((np.abs(np.arange(n)[None, :] - trunk - wander[:, None]) < 0.17 * hx) & (y_of(n) > cy))
    grown_ &= ~bay
    # what is left open inside is deep shade, in the light crowns of birch and maple no more than a dim green
    fill = (0.2 if kind in ('birch', 'maple') else 0.1) + 0.5 * np.clip((cy - y_of(n)) / hy, 0, 1)
    tone[bare & ~bay] = fill[bare & ~bay]
    out[bay, 3] = 0
    t = np.clip(np.nan_to_num(tone) * bright, 0.02, 0.99)
    stops = np.array(RAMPS[ramp], float)
    k = np.clip((t * (len(stops) - 1)).astype(int), 0, len(stops) - 2)
    col = stops[k] + (stops[k + 1] - stops[k]) * (t * (len(stops) - 1) - k)[..., None]
    # wood stays wood in every season: nothing of it is as green as a leaf (src/render/seasonCoat.ts)
    bark = solid & ~leaf
    if kind in ('beech', 'birch'):
        grey = out[bark, :3].mean(-1)[:, None]
        out[bark, :3] = grey + (out[bark, :3] - grey) * 0.4
    if kind in ('oak', 'beech'):
        high = np.clip((np.nonzero(solid)[0].max() - y_of(n)) / (3.2 * hy), 0, 1)
        out[bark, :3] = (out[..., :3] * ((0.64 if kind == 'beech' else 0.84) * (1 - 0.4 * high))[..., None])[bark]
    if kind in ('oak', 'maple'):
        out[bark, 1:3] = np.minimum(out[bark, 1:3], out[bark, :1] * (0.8, 0.66))
    out[grown_, :3] = col[grown_]
    out[grown_, 3] = 255
    # of the painted leaves no dark scrap is left between the new ones
    scrap = solid & ~grown_ & ~leaf & (out[..., 1] > out[..., 0] * 1.03) & (out[..., 1] > out[..., 2] * 1.03)
    out[scrap, 3] = 0
    if kind == 'maple':
        # its stem goes on up into the crown where a bough was taken from before it
        at_ = low.max() - round(0.3 * np.ptp(low))
        line = np.nonzero(solid[at_] & ~leaf[at_])[0]
        line = line[np.abs(line - trunk) < 0.12 * hx]
        for y in range(round(cy), at_):
            gap = line[out[y, line, 3] == 0]
            out[y, gap] = out[at_, gap]
    # a cluster that lost its bough is a speck
    label, k = ndimage.label(out[..., 3] > 0)
    size = ndimage.sum(out[..., 3] > 0, label, range(1, k + 1))
    out[~np.isin(label, 1 + np.flatnonzero(size > 0.06 * size.max())), 3] = 0
    return np.clip(out, 0, 250).round().astype(np.uint8)


y_of = lambda n: np.mgrid[0:n, 0:n][0].astype(float)


def standing(kind, about, how, ramp, bright, wide):
    """A tree of a stand `wide` world px across, at four texels to one of them."""
    cell = BOLE[kind][:, ::-1] if about else BOLE[kind]
    xs = np.nonzero(grown(cell, **how)[..., 3].any(0))[0]
    up = wide * 4 / (xs.max() - xs.min() + 1)
    one = grown(cell, up=up, **how)
    return clustered(foot(one, how['seed']) if kind == 'oak' else one, ramp, bright, up, kind, how['seed'])


def sheet(list_, columns, name):
    """Lays the trees on one sheet, each in the middle of a cell of its own, and says how wide each came out."""
    made = [standing(*t) for t in list_]
    boxes = [(np.nonzero(m[..., 3].any(0))[0], np.nonzero(m[..., 3].any(1))[0]) for m in made]
    side = max(max(np.ptp(a), np.ptp(b)) for a, b in boxes) + 13
    side += -side % 4
    out = np.zeros((columns * side, columns * side, 4), np.uint8)
    for i, (m, (a, b)) in enumerate(zip(made, boxes)):
        one = m[b.min():b.max() + 1, a.min():a.max() + 1]
        y, x = i // columns * side + (side - one.shape[0]) // 2, i % columns * side + (side - one.shape[1]) // 2
        out[y:y + one.shape[0], x:x + one.shape[1]] = one
    Image.fromarray(out).save(HERE / name, optimize=True)


young = np.zeros((s, s, 4), np.uint8)
young[:] = clad(grown(BOLE['beech'], **SAPLING[2]), SAPLING[3], SAPLING[4], stand=True)
Image.fromarray(young).save(HERE / 'cut-sapling.png', optimize=True)
sheet(STAND.values(), 5, 'cut-stand.png')
sheet(OLD.values(), 2, 'cut-old.png')
sheet(GLADE.values(), 4, 'cut-glade.png')

# the trees with room round them: a broad oak, a spreading beech, and the beeches of a wood's rim
plain = lambda i: {k: v for k, v in SHAPES[i][1].items() if k not in ('tone', 'thin')}
ALONE = [
    ('oak', dict(seed=5, lean=0.05, wide=1.2, high=0.84), 'oak_warm', 1.0),
    ('beech', dict(seed=9, lean=0.06, wide=1.2, high=0.9), 'beech', 0.96),
    ('beech', None, 'beech', 1.0),
    ('beech', plain(3), 'beech', 1.0),
    ('beech', plain(4), 'beech_cool', 1.0),
    ('beech', plain(5), 'beech_cool', 0.86),
]
alone = np.zeros((3 * s, 3 * s, 4), np.uint8)
for i, (kind, how, ramp, bright) in enumerate(ALONE):
    one = grown(BOLE[kind], **how) if how else BOLE[kind]
    alone[i // 3 * s:(i // 3 + 1) * s, i % 3 * s:(i % 3 + 1) * s] = clad(one, ramp, bright)
Image.fromarray(alone).save(HERE / 'cut-shapes.png', optimize=True)

# the four painted trees in the same light, once everything has been taken from them
at(0)[:] = clad(at(0), 'oak', 1.05)
for i, ramp, cap in ((1, 'birch', 0.96), (3, 'maple', 1.0)):
    at(i)[:] = relit(at(i), ramp, cap)
Image.fromarray(plants).save(HERE / 'cut-plants.png', optimize=True)

# sawn stumps of four kinds, from the map's own two: tall and grey, low and fresh, sawn aslant, old with moss
PROPS = HERE.parents[2] / 'public/assets'
frames = json.loads((PROPS / 'props.json').read_text())['frames']
sheet_ = np.asarray(Image.open(PROPS / 'props.png').convert('RGBA'))


def stump(of, high, slant, paint, grey, green, flip):
    f = frames[of]
    one = sheet_[f['y']:f['y'] + f['h'], f['x']:f['x'] + f['w']].astype(float)
    if flip:
        one = one[:, ::-1]
    c = one[..., :3]
    lum = c.mean(-1)
    # the cut is the pale top; what is under it is drawn out or pushed together
    rows = np.nonzero((lum > 150).sum(1) > 4)[0]
    top = rows.max() + 1
    body = np.asarray(Image.fromarray(one[top:].astype(np.uint8)).resize((one.shape[1], max(4, round((one.shape[0] - top) * high))), Image.NEAREST)).astype(float)
    one = np.concatenate([one[:top], body])
    h, w = one.shape[:2]
    out = np.zeros((h + 14, w, 4))
    for x in range(w):
        # aslant the cut and the body under it go down to one side, the foot stays
        down = round(slant * (x / w))
        col = one[:, x]
        out[14 + down:14 + h, x] = np.concatenate([col[:top], col[top + down:]])[:h - down]
    rgb = out[..., :3]
    pale = rgb.mean(-1, keepdims=True) > 150
    rgb[:] = np.where(pale, rgb * paint, rgb)
    rgb[:] = rgb * (1 - grey) + rgb.mean(-1, keepdims=True) * grey
    y = np.mgrid[0:h + 14, 0:w][0]
    moss = np.random.default_rng(h * 7 + w).random((h + 14, w)) * 0.7 + 0.5 * y / h
    on = (moss > 1.02 - green) & (green > 0)
    rgb[on] = rgb[on].mean(-1, keepdims=True) * (0.95, 1.16, 0.5)
    return np.clip(out, 0, 250).round().astype(np.uint8)


made = [stump('props/stump_0', 1.75, 0, (0.84, 0.86, 0.9), 0.5, 0, False),
        stump('props/stump_1', 0.55, 0, (1.0, 0.98, 0.92), 0, 0, True),
        stump('props/stump_0', 1.15, 7, (0.95, 0.86, 0.74), 0.1, 0, True),
        stump('props/stump_1', 1.0, 4, (0.66, 0.66, 0.6), 0.25, 0.42, False)]
side = 72
out = np.zeros((2 * side, 2 * side, 4), np.uint8)
for i, m in enumerate(made):
    y, x = i // 2 * side + side - 6 - m.shape[0], i % 2 * side + (side - m.shape[1]) // 2
    out[y:y + m.shape[0], x:x + m.shape[1]] = m
Image.fromarray(out).save(HERE / 'cut-stumps.png', optimize=True)
