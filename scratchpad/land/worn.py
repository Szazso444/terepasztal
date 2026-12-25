# Draws the trodden ground under the grassland's places: assets/source/land-plains/worn-a1.png, four
# patches of earth with grass standing in over their edge. python3 scratchpad/land/worn.py
import math, random
import numpy as np
from PIL import Image, ImageDraw

N, C = 1024, 512
random.seed(7)
rng = np.random.default_rng(7)


def noise(size, cell):
    """Smooth noise 0..1 over a size x size square, `cell` texels to a swell."""
    n = size // cell + 3
    g = Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((n * cell, n * cell), Image.BICUBIC)
    return np.asarray(g, float)[:size, :size] / 255


EARTH = np.array([[154, 128, 76], [170, 144, 88], [182, 156, 98], [196, 172, 114]], float)
GRASS = [(70, 96, 38), (104, 126, 46), (140, 150, 56), (176, 172, 76)]
sheet = Image.new('RGBA', (N, N))
# per patch: half width, half height, texels to a world px
for i, (rx, ry, k) in enumerate([(200, 108, 9), (222, 120, 8), (190, 104, 14), (222, 112, 8)]):
    y, x = np.mgrid[0:C, 0:C]
    u, v = (x - 256) / rx, (y - 256) / ry
    if i in (1, 3):
        # a yard is trodden along one of the ground's axes
        t = 0.32 if i == 1 else -0.32
        v = v - t * u
    d = np.hypot(u, v) + (noise(C, 9 * k) - 0.5) * 0.36 + (noise(C, 2 * k) - 0.5) * 0.36
    tone = noise(C, 6 * k) * 0.55 + noise(C, 2 * k) * 0.45 - np.clip(d - 0.55, 0, 1) * 0.7
    # broad clusters, not grains
    tone = tone[:: k // 2, :: k // 2].repeat(k // 2, 0).repeat(k // 2, 1)[:C, :C]
    q = np.digitize(tone, [0.32, 0.47, 0.6])
    out = np.zeros((C, C, 4), 'uint8')
    out[..., :3] = EARTH[q]
    out[..., 3] = np.where(d < 0.8, 255, 0)
    im = Image.fromarray(out)
    dr = ImageDraw.Draw(im)
    solid = d < 0.8
    for _ in range(26):
        # pebbles: a lit top on a dark foot
        px, py = random.randrange(40, C - 40), random.randrange(90, C - 90)
        if d[py, px] > 0.62:
            continue
        r = k * random.uniform(0.5, 1.1)
        dr.ellipse([px - r, py - r * 0.3, px + r * 1.2, py + r * 0.7], fill=(104, 86, 58, 255))
        dr.ellipse([px - r, py - r * 0.6, px + r, py + r * 0.4], fill=(196, 182, 150, 255))
    # tufts over the edge, from the back to the front, and a few inside
    feet = [(b, a) for b in range(60, C - 60, 5) for a in range(30, C - 30, 7)
            if (0.7 < d[b, a] < 0.84 and random.random() < 0.2) or (d[b, a] < 0.66 and random.random() < 0.008)]
    for b, a in sorted(feet):
        b += random.randrange(-3, 4)
        for _ in range(4):
            h, lean, w = k * random.uniform(0.9, 2.3), k * random.uniform(-1.3, 1.5), k * 0.3
            ax = a + k * random.uniform(-1.6, 1.6)
            g = random.choice(GRASS)
            dr.polygon([(ax - w, b), (ax + w, b), (ax + lean, b - h)], fill=(*g, 255))
    sheet.paste(im, (i % 2 * C, i // 2 * C))
sheet.save('assets/source/land-plains/worn-a1.png')
