# Whole trees out of the painted ones: assets/source/land-forest/cut-shapes.png, a broad oak, a spreading
# beech, and every beech with leaves over the end of its trunk. The painted tree is bent as one piece, so its limbs still run up into its leaves; the
# trees put together from boughs (cut-stand.png) had stubs there. python3 scratchpad/land/crowns.py
import numpy as np
from PIL import Image

SRC = 'assets/source/land-forest/'
C = 256
plants = np.array(Image.open(SRC + 'cut-plants.png').convert('RGBA')).astype(float)


def field(rng, cell, amount):
    n = C // cell + 3
    g = Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((n * cell, n * cell), Image.BICUBIC)
    return (np.asarray(g, float)[:C, :C] / 255 - 0.5) * 2 * amount


def bent(cell, seed, wide, high, lean, tone):
    rng = np.random.default_rng(seed)
    a = cell.copy()
    a[..., :3] *= a[..., 3:] / 255
    ys, xs = np.nonzero(cell[..., 3])
    bottom, top = ys.max(), ys.min()
    mid = xs[ys > bottom - 6].mean()
    y, x = np.mgrid[0:C, 0:C].astype(float)
    up = np.clip((bottom - y) / (bottom - top), 0, 1.2)
    # the foot stays, the crown goes furthest
    free = np.clip((up - 0.2) * 2.2, 0, 1)
    sx = mid + (x - mid - lean * (bottom - y)) / (1 + (wide - 1) * free) + field(rng, 46, 9) * free
    sy = bottom + (y - bottom) / high + field(rng, 40, 7) * free
    x0, y0 = np.clip(np.floor(sx).astype(int), 0, C - 2), np.clip(np.floor(sy).astype(int), 0, C - 2)
    u, v = np.clip(sx - x0, 0, 1)[..., None], np.clip(sy - y0, 0, 1)[..., None]
    out = (a[y0, x0] * (1 - u) + a[y0, x0 + 1] * u) * (1 - v) + (a[y0 + 1, x0] * (1 - u) + a[y0 + 1, x0 + 1] * u) * v
    out[..., :3] /= np.maximum(out[..., 3:], 1) / 255
    leaf = out[..., 1] > out[..., 0]
    out[..., :3] = np.where(leaf[..., None], out[..., :3] * np.array(tone), out[..., :3])
    out[..., 3] = np.where(out[..., 3] > 110, 255, 0)
    return np.clip(out, 0, 250).round().astype('uint8')


def leafed(cell, seed):
    """The beech with a bough of its own leaves over the end of its trunk, which the painting leaves bare."""
    c = cell[..., :3].astype(float)
    grey = (cell[..., 3] > 0) & (c.max(-1) - c.min(-1) < 26) & (c.mean(-1) > 56)
    rows = np.nonzero(grey[:, 100:156].sum(1) >= 5)[0]
    # from the foot up to where the trunk ends
    top = rows[-1]
    # (a leaf may lie across it on the way)
    while grey[top - 5:top, 100:156].sum(1).max() >= 4:
        top -= 1
    while grey[top, 100:156].sum() < 4:
        top += 1
    x = 100 + int(np.nonzero(grey[top + 2, 100:156])[0].mean())
    rng = np.random.default_rng(seed)
    v, u = np.mgrid[0:C, 0:C].astype(float)
    rough = field(rng, 5, 0.55) + field(rng, 3, 0.3)
    out = cell.copy()
    # twice: dark leaves behind, the lit bough from its upper right before them
    for fx, fy, tx, ty, rx, ry in ((34, -1, 9, 7, 21, 9), (21, -9, 4, 8, 21, 10)):
        on = ((u - x - tx) / rx) ** 2 + ((v - top - ty) / ry) ** 2 + rough < 1
        from_ = np.roll(cell, (ty - fy, tx - fx), (0, 1))
        leaf = (from_[..., 3] > 0) & (from_[..., 1].astype(int) > from_[..., 0].astype(int) + 4)
        out[on & leaf] = from_[on & leaf]
    return out


shapes = np.array(Image.open(SRC + 'cut-trees.png').convert('RGBA'))
at = lambda a, i: a[i // 4 * C:(i // 4 + 1) * C, i % 4 * C:(i % 4 + 1) * C]
cells = [
    bent(plants[:C, :C], 5, 1.2, 0.84, 0.05, (0.97, 0.96, 0.94)),
    leafed(bent(plants[:C, 2 * C:3 * C], 9, 1.2, 0.9, 0.06, (0.92, 0.97, 0.95)), 3),
    leafed(plants[:C, 2 * C:3 * C].astype('uint8'), 5),
    leafed(at(shapes, 3), 7),
    leafed(at(shapes, 4), 8),
    leafed(at(shapes, 5), 9),
]
sheet = Image.new('RGBA', (3 * C, 3 * C))
for i, c in enumerate(cells):
    sheet.paste(Image.fromarray(c), (i % 3 * C, i // 3 * C))
sheet.save(SRC + 'cut-shapes.png')
