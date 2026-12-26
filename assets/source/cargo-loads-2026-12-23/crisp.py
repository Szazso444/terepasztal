"""The pass that src/render/ironTone.ts gives the pages of the rolling stock, for the loads that lie on it: the atlas they
are in does not go through it. Detail is brought out, the dark taken down and the light up, the lower rims darkened."""
import numpy as np
SHARP, MOST, CONTRAST, RIM = 1.25, .16, .3, .3


def crisp(u):
    """u: a picture, uint8 (h, w, 4), with a clear texel round what it shows."""
    p = u.astype(np.float32) / 255; a = p[..., 3]; pm = np.dstack([p[..., :3] * p[..., 3:], a])
    at = lambda y, x: np.roll(np.roll(pm, y, 0), x, 1)
    left, right, up, down = at(0, 1), at(0, -1), at(1, 0), at(-1, 0)
    ring = 2 * (left + right + up + down) + at(1, 1) + at(1, -1) + at(-1, 1) + at(-1, -1)
    luma = np.array([.299, .587, .114], np.float32); c = p[..., :3]; l = c @ luma
    # light alone is sharpened, so that two paints beside each other get no seam of a third colour
    d = np.where(ring[..., 3] > 1, l - ring[..., :3] @ luma / np.maximum(ring[..., 3], 1e-3), 0)
    n = np.clip(l + np.clip(d * SHARP, -MOST, MOST), 0, 1); n = n + CONTRAST * (n * n * (3 - 2 * n) - n)
    rim = np.clip((a - .5) * 2, 0, 1) * np.maximum(1 - down[..., 3], .6 * (1 - np.minimum(left[..., 3], right[..., 3])))
    c = np.clip(c * (n / np.maximum(l, .02))[..., None] * (1 - RIM * rim)[..., None], 0, 1)
    return np.dstack([c * 255 + .5, u[..., 3]]).astype(np.uint8)
