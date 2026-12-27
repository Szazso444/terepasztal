# Two more whole trees out of the painted ones: assets/source/land-forest/cut-shapes.png, the broad oak and
# the spreading beech. The painted tree is bent as one piece, so its limbs still run up into its leaves; the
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


sheet = Image.new('RGBA', (2 * C, 2 * C))
sheet.paste(Image.fromarray(bent(plants[:C, :C], 5, 1.2, 0.84, 0.05, (0.97, 0.96, 0.94))), (0, 0))
sheet.paste(Image.fromarray(bent(plants[:C, 2 * C:3 * C], 9, 1.2, 0.9, 0.06, (0.92, 0.97, 0.95))), (C, 0))
sheet.save(SRC + 'cut-shapes.png')
