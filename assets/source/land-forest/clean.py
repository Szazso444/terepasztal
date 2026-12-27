"""Makes the two sheets the atlas is cut from out of the painted ones: `cut-places.png` and `cut-plants.png`.

The painter left a dust of loose texels round the pieces, and a puff of smoke over the kiln (the game's own
smoke rises there). The cut sheets have the pieces alone, and the hawthorn without its blossom, which the
season puts on it (src/render/seasonCoat.ts). `cut-more.png` is the bracken before it rusts. `cut-trees.png` has
every tree in more shapes: `_b` slender, `_c` broad and leaning the other way, `_d` as it stands in the shade of others.

    python3 assets/source/land-forest/clean.py      (numpy, scipy, Pillow)
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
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
    leaf = leaves_of(cell, 260 if stand else 70)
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
        light += clump * np.where(clump > 0, 0.17, 0.2) * np.clip(light * 1.5, 0.3, 1)
    else:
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
    leaves = fine * (0.03 + 0.12 * light) if stand else 0.15 * marks * fine * (0.55 + 0.9 * light)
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


# --- trees put together anew -------------------------------------------------------------------------
# A crown is taken apart into its boughs and hung on another trunk and other branches, so its outline
# is another tree's and not the same one bent. `cut-stand.png` holds them.


def bough(cell, cx, cy, rx, ry, seed):
    """A bough out of a crown: leaves round (cx, cy), their rim broken as leaves break it."""
    r = np.random.default_rng(seed)
    n = cell.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(float)
    rough = ndimage.gaussian_filter(r.standard_normal((n, n)), 1.7)
    rough = rough / np.abs(rough).max() * 0.5
    d = np.hypot((x - cx) / rx, (y - cy) / ry * np.where(y > cy, 1.25, 1))
    c = cell[..., :3].astype(int)
    leaf = (c[..., 1] > c[..., 0] * 0.96) & (c[..., 1] > c[..., 2] * 1.12)
    keep = (d + rough < 1) & (cell[..., 3] > 0) & ndimage.binary_dilation(leaf, iterations=1)
    keep = ndimage.binary_opening(keep, np.ones((2, 2)))
    out = cell.copy()
    out[~keep] = 0
    x0, x1, y0, y1 = (int(max(0, v)) for v in (cx - rx * 2, cx + rx * 2, cy - ry * 2, cy + ry * 2))
    return out[y0:y1, x0:x1], cx - x0, cy - y0


def stood(cell, spec, seed):
    """
    A tree: the foot of the painted `trunk`, limbs and crown lobes [(x, y, rx, ry)]. A bough hangs up to
    two of its lobe's widths out of the middle: past the cell's side it would be cut off straight.
    """
    r = np.random.default_rng(seed)
    n = 256
    big = Image.new('RGBA', (n, n))
    foot_x, foot_y, top_y, half = spec['trunk']
    fx, fy = spec.get('foot', (128, 236))
    k = spec.get('stem', 1.0)
    # the foot of the painted trunk with its roots, below its first bough
    a = cell[top_y:foot_y + 1, foot_x - half:foot_x + half].copy()
    c = a[..., :3].astype(int)
    a[(c[..., 1] > c[..., 0] * 1.06) & (c[..., 1] > c[..., 2] * 1.1) & (np.arange(a.shape[0])[:, None] < 12)] = 0
    stem = Image.fromarray(a).resize((round(2 * half * k), round((foot_y + 1 - top_y) * k)), Image.LANCZOS)
    girth = spec['girth'] * k
    lobes = spec['crown']
    tone = np.array(spec.get('tone', (0.99, 1.04, 1.02)), float)
    # the bole and its limbs, in the bark of the painting: [(x0, y0), ..., width at its end] from the stem up
    limbs = Image.new('L', (n * 4, n * 4))
    d = ImageDraw.Draw(limbs)
    neck = (fx, fy - stem.height + 15)
    for *way, end in spec['limbs']:
        way = [neck if q is None else q for q in way]
        start = girth if way[0] == neck else girth * 0.55
        way = np.array(way, float)
        t = np.linspace(0, 1, 40)
        at_ = np.stack([np.interp(t, np.linspace(0, 1, len(way)), way[:, i]) for i in (0, 1)], 1)
        at_ = ndimage.gaussian_filter1d(at_, 4, axis=0, mode='nearest')
        at_[0], wide = way[0], start + (end - start) * t ** 0.8
        at_[1:, 0] += np.sin(t[1:] * 9 + seed) * 1.1
        for (x, y), w in zip(at_, wide):
            d.ellipse([(x - w / 2) * 4, (y - w / 2) * 4, (x + w / 2) * 4, (y + w / 2) * 4], fill=255)
    limbs = np.asarray(limbs.resize((n, n), Image.LANCZOS)) > 120
    bx, by, bw, bh = spec['bark']
    yy, xx = np.mgrid[0:n, 0:n]
    fold = lambda v, m: np.abs(v % (2 * m - 2) - (m - 1))
    skin = cell[by + fold(yy, bh), bx + fold(xx, bw), :3].astype(float)
    left, right = (ndimage.uniform_filter1d(ndimage.shift(limbs.astype(float), (0, o), order=0), 3, axis=1) for o in (4, -4))
    skin *= (0.92 + 0.3 * (1 - left) - 0.42 * (1 - right))[..., None]
    # in the shade of its own crown
    skin *= np.clip(0.78 + (yy - neck[1] + 70) / 180, 0.72, 1.12)[..., None]
    # it grows out of the painted foot without a seam
    grown_in = np.clip((neck[1] - yy) / 11.0, 0, 1)
    limbs = Image.fromarray(np.dstack([np.clip(skin, 0, 250), limbs * 255.0 * grown_in]).astype(np.uint8))
    x_lo, x_hi = min(l[0] - l[2] for l in lobes), max(l[0] + l[2] for l in lobes)
    y_lo, y_hi = min(l[1] - l[3] for l in lobes), max(l[1] + l[3] for l in lobes)
    boughs = [bough(cell, *b, seed=seed * 31 + i) for i, b in enumerate(spec['boughs'])]

    def hang(px, py, shade, size):
        img, ax, ay = boughs[r.integers(len(boughs))]
        k = size * (0.85 + 0.3 * r.random())
        im = Image.fromarray(img).resize((max(2, round(img.shape[1] * k)), max(2, round(img.shape[0] * k))), Image.LANCZOS)
        q = np.array(im).astype(float)
        # each bough has a lit back and a dark belly
        rise = np.arange(q.shape[0])[:, None] / q.shape[0] + 0.35 * np.arange(q.shape[1])[None] / q.shape[1]
        q[..., :3] = q[..., :3] * shade * tone * np.clip(1.62 - 0.95 * rise, 0.55, 1.4)[..., None]
        # the palest leaves of the painting, laid side by side, are too much: they are drawn in
        lum = (q[..., :3] @ [0.299, 0.587, 0.114])[..., None]
        q[..., :3] = np.clip(q[..., :3] * np.where(lum > 118, (118 + (lum - 118) * 0.55) / np.maximum(lum, 1), 1), 0, 250)
        q[..., 3] = np.where(q[..., 3] > 120, 255, 0)
        big.alpha_composite(Image.fromarray(q.astype(np.uint8)), (max(0, round(px - ax * k)), max(0, round(py - ay * k))))

    def light(px, py, base):
        # lit from the upper left, cool below and to the right
        u = (px - x_lo) / (x_hi - x_lo) * 0.45 + (py - y_lo) / (y_hi - y_lo) * 0.55
        v = base * (1.13 - 0.42 * u)
        return np.array([v * (1.03 - 0.08 * u), v, v * (0.94 + 0.16 * u)])

    # the far side of the crown, dark, with gaps where the sky and the limbs show
    for x, y, rx, ry in lobes:
        for _ in range(spec.get('deep', 5)):
            a, m = r.random() * 6.28, np.sqrt(r.random()) * 0.7
            hang(x + np.cos(a) * m * rx, y + np.sin(a) * m * ry, light(x, y, 0.62), spec.get('size', 1) * 0.9)
    big.alpha_composite(stem, (round(fx - stem.width / 2), round(fy - stem.height)))
    big.alpha_composite(limbs)
    marks = []
    for x, y, rx, ry in lobes:
        count = max(3, round(rx * ry / spec.get('thin', 300)))
        for k in range(count):
            a, m = (k + r.random()) / count * 6.28, 0.45 + 0.5 * r.random()
            if k % 3 == 0:
                m *= 0.35
            marks.append((x + np.cos(a) * m * rx, y + np.sin(a) * m * ry))
    # and some hang from its underside, so that no crown ends in a straight line
    for x, y, rx, ry in lobes:
        if y + ry > y_hi - 24:
            for _ in range(2):
                marks.append((x + (r.random() - 0.5) * 1.7 * rx, y + ry * (0.7 + 0.6 * r.random())))
    # from the top down and the back to the front: a bough lies over the one above it
    for x, y in sorted(marks, key=lambda p: p[1] + r.random() * 6):
        hang(x, y, light(x, y, 0.97 + 0.12 * r.random()), spec.get('size', 1))
    out = np.array(big)
    out[..., 3] = np.where(out[..., 3] > 110, 255, 0)
    solid = out[..., 3] > 0
    label, k = ndimage.label(solid, np.ones((3, 3)))
    size = ndimage.sum(solid, label, range(1, k + 1))
    out[~np.isin(label, 1 + np.flatnonzero(size > 200))] = 0
    # no window in the crown: through it one would see a trunk that stands behind
    solid = out[..., 3] > 0
    whole = ndimage.binary_fill_holes(ndimage.binary_closing(np.pad(solid, 12), iterations=7))[12:-12, 12:-12]
    window = whole & ~solid & (yy < neck[1] - 16)
    label, k = ndimage.label(window)
    size = ndimage.sum(window, label, range(1, k + 1))
    window = np.isin(label, 1 + np.flatnonzero(size > 40))
    c = out[..., :3].astype(int)
    green = solid & (c[..., 1] > c[..., 0]) & (c[..., 1] > c[..., 2] * 1.12)
    near = ndimage.distance_transform_edt(~green, return_distances=False, return_indices=True)
    out[window, :3] = out[near[0][window], near[1][window], :3] * 0.6
    out[window, 3] = 255
    # the dark line at the lower right rim that the painted ones have
    solid = out[..., 3] > 0
    rim = solid & ~ndimage.shift(solid, (-2, -2), order=0)
    out[rim, :3] = (out[rim, :3] * 0.62).astype(np.uint8)
    return out


BEECH_BOUGHS = [(75, 60, 26, 15), (165, 75, 26, 15), (52, 110, 26, 14), (112, 40, 24, 16), (118, 96, 28, 15),
                (180, 130, 26, 15), (70, 150, 26, 14), (150, 110, 26, 14), (92, 78, 26, 14)]
OAK_BOUGHS = [(60, 75, 28, 20), (110, 50, 28, 19), (155, 62, 28, 20), (52, 125, 26, 18), (195, 120, 26, 19),
              (190, 88, 26, 19), (90, 100, 28, 18), (150, 95, 28, 18)]
KIND = {
    'beech': dict(trunk=(128, 235, 198, 30), girth=17, bark=(121, 186, 13, 34), boughs=BEECH_BOUGHS),
    'oak': dict(trunk=(126, 235, 190, 44), girth=27, bark=(114, 186, 22, 30), boughs=OAK_BOUGHS),
}
_ = None  # where the painted stem ends
STAND = [
    # beech: tall and narrow, its first boughs high up
    ('beech', dict(stem=0.95, limbs=[(_, (126, 150), (125, 60), 5), ((126, 140), (152, 112), 3), ((126, 128), (98, 104), 3)],
                   crown=[(126, 34, 26, 18), (112, 62, 32, 18), (144, 66, 32, 18), (100, 94, 38, 17), (154, 100, 38, 17), (112, 126, 42, 15), (150, 134, 36, 14), (126, 158, 34, 11)])),
    # beech: low and wide, one-sided to the right
    ('beech', dict(foot=(108, 236), stem=1.15, limbs=[(_, (114, 178), (132, 110), 7), ((112, 182), (72, 142), 4), ((116, 176), (190, 134), 4)],
                   crown=[(130, 92, 42, 20), (76, 116, 40, 19), (176, 110, 42, 20), (46, 146, 28, 13), (196, 138, 24, 14), (100, 142, 34, 13), (160, 142, 40, 13)])),
    # beech: two stems from one foot, a gap between their crowns
    ('beech', dict(stem=1.1, limbs=[(_, (120, 176), (88, 84), 6), (_, (138, 176), (172, 100), 6), ((104, 138), (70, 124), 3), ((156, 136), (190, 126), 3)],
                   crown=[(84, 52, 34, 18), (68, 82, 38, 18), (98, 98, 34, 17), (72, 126, 38, 15), (130, 70, 28, 15), (134, 98, 26, 14), (176, 80, 34, 17), (188, 110, 36, 17), (164, 134, 34, 14)])),
    # beech: young, a pointed cone low to the ground
    ('beech', dict(stem=0.55, size=0.82, limbs=[(_, (128, 150), (128, 76), 2)],
                   crown=[(128, 74, 13, 13), (125, 96, 22, 14), (131, 120, 31, 15), (123, 146, 40, 16), (133, 172, 46, 15), (128, 192, 36, 9)])),
    # oak: tall, its crown in three storeys
    ('oak', dict(stem=0.85, limbs=[(_, (126, 160), (122, 80), 7), ((125, 158), (84, 118), 5), ((126, 150), (170, 110), 5)],
                 crown=[(124, 38, 36, 20), (92, 70, 38, 21), (160, 66, 36, 20), (74, 112, 36, 18), (178, 108, 36, 19), (126, 100, 36, 18), (112, 136, 36, 14), (156, 138, 30, 13)])),
    # oak: leaning, open, its weight on the right
    ('oak', dict(foot=(104, 236), stem=0.95, limbs=[(_, (116, 176), (150, 96), 8), ((114, 174), (70, 140), 5), ((124, 160), (192, 132), 5)],
                 crown=[(144, 60, 38, 21), (106, 86, 34, 19), (184, 88, 36, 21), (196, 124, 24, 16), (150, 114, 42, 18), (64, 134, 28, 16), (178, 142, 34, 13)])),
    # oak: old and broad, a flat top broken by a gap
    ('oak', dict(stem=1.2, limbs=[(_, (118, 180), (66, 116), 7), (_, (136, 180), (182, 110), 7), ((126, 184), (120, 120), 6)],
                 crown=[(62, 92, 40, 21), (108, 82, 30, 18), (178, 82, 40, 22), (44, 130, 28, 17), (196, 122, 24, 18), (90, 128, 36, 17), (166, 124, 38, 17), (128, 140, 30, 12)])),
    # oak: young and round-shouldered
    ('oak', dict(stem=0.55, size=0.8, limbs=[(_, (127, 170), (126, 104), 3), ((127, 166), (102, 136), 2), ((127, 160), (156, 132), 2)],
                 crown=[(128, 88, 28, 17), (100, 112, 28, 17), (158, 110, 26, 16), (108, 142, 34, 15), (150, 142, 32, 14), (128, 166, 30, 11)])),
]
# the two tall ones once more, as they stand behind others
STAND += [STAND[0], STAND[4]]
STAND_RAMP = [('beech_cool', 1.0), ('beech', 0.94), ('beech', 1.04), ('beech_cool', 1.05), ('oak_warm', 0.9),
              ('oak', 1.0), ('oak', 0.96), ('oak_warm', 0.95), ('beech_cool', 0.8), ('oak', 0.82)]
# and six in the other direction, a little wider or taller: turned first and lit after, so the light
# of a wood falls from one side on all of them. (a cell of STAND, or a painted tree), width, height
TURNED = [('beech', 2, 0.94, 0.9), ('oak', 0, 1.0, 0.9), (2, None, 1.0, 1.08), (4, None, 1.06, 0.92),
          (1, None, 0.92, 1.08), (5, None, 0.96, 1.06)]
TURNED_RAMP = [('beech', 0.9), ('oak_warm', 0.86), ('beech_cool', 1.0), ('oak', 1.0), ('beech_cool', 1.06), ('oak_warm', 0.84)]


def turned(cell, wide, high):
    """`cell` seen the other way about, its foot where it was."""
    n = cell.shape[0]
    im = Image.fromarray(cell[:, ::-1])
    im = im.resize((round(n * wide), round(n * high)), Image.LANCZOS)
    box = Image.new('RGBA', (n, n))
    box.paste(im, ((n - im.width) // 2, min(0, n - im.height) if high > 1 else n - im.height))
    out = np.array(box)
    out[..., 3] = np.where(out[..., 3] > 120, 255, 0)
    return out


stand = np.zeros((4 * s, 4 * s, 4), np.uint8)
raw = []
for i, (of, spec) in enumerate(STAND):
    spec = {**KIND[of], **spec}
    raw.append(stood(at(2) if of == 'beech' else at(0), spec, 101 + i))
for of, cell, wide, high in TURNED:
    raw.append(turned(at(cell) if cell is not None else raw[of], wide, high))
for i, (cell, light) in enumerate(zip(raw, STAND_RAMP + TURNED_RAMP)):
    stand[i // 4 * s:(i // 4 + 1) * s, i % 4 * s:(i % 4 + 1) * s] = relit(cell, *light, stand=True)
Image.fromarray(stand).save(HERE / 'cut-stand.png', optimize=True)

# the four painted trees in the same light, once everything has been taken from them
for i, ramp, cap in ((0, 'oak', 1.05), (1, 'birch', 0.96), (2, 'beech', 1.0), (3, 'maple', 1.0)):
    at(i)[:] = relit(at(i), ramp, cap)
Image.fromarray(plants).save(HERE / 'cut-plants.png', optimize=True)
