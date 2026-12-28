# Draws what ties a tree or a bush to the ground: assets/source/land-under/under-a1.png. In greys, for
# the biome's own tone (src/render/land/under.ts): pools of shade made of grass, collars of longer
# blades; and, in its own colours, the ring a scythe leaves round a tree. python3 scratchpad/land/under.py
import random
import numpy as np
from PIL import Image, ImageDraw

C, K = 512, 7
random.seed(11)
rng = np.random.default_rng(11)


def noise(cell):
    n = C // cell + 3
    g = Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((n * cell, n * cell), Image.BICUBIC)
    return np.asarray(g, float)[:C, :C] / 255


def tuft(dr, a, b, high, tones, n=5, spread=1.7, k=K):
    for _ in range(n):
        x = a + k * random.uniform(-spread, spread)
        h, lean, w = high * random.uniform(0.6, 1.15), high * random.uniform(-0.3, 0.42), k * random.uniform(0.32, 0.5)
        g = random.choice(tones)
        g = g if isinstance(g, tuple) else (g, g, g)
        dr.polygon([(x - w, b), (x + w, b), (x + lean, b - h)], fill=(*g, 255))


def pool():
    y, x = np.mgrid[0:C, 0:C]
    d = np.hypot((x - 256) / 236, (y - 256) / 112) + (noise(9 * K) - 0.5) * 0.34 + (noise(3 * K) - 0.5) * 0.24
    tone = noise(5 * K) * 0.6 + noise(2 * K) * 0.4
    out = np.zeros((C, C, 4), 'uint8')
    v = np.where(tone > 0.55, 196, np.where(tone > 0.42, 178, 160))
    out[..., :3] = v[..., None]
    out[..., 3] = np.where(d < 0.66, 255, 0)
    im = Image.fromarray(out)
    dr = ImageDraw.Draw(im)
    feet = []
    for b in range(110, 402, 6):
        for a in range(24, C - 24, 10):
            e = d[b, a]
            # thick over the core's edge, thinner and thinner outward
            p = 0.1 if e < 0.55 else 0.75 if e < 0.72 else 0.42 if e < 0.86 else 0.16 if e < 1 else 0
            if random.random() < p:
                feet.append((b + random.randrange(-3, 4), a))
    for b, a in sorted(feet):
        tuft(dr, a, b, K * random.uniform(1.6, 3.2), [150, 172, 196, 214], 4)
    return im


def collar(half, high, clumps):
    """Clumps of longer blades along the front of a foot, no two alike, with gaps between."""
    im = Image.new('RGBA', (C, C))
    dr = ImageDraw.Draw(im)
    feet = []
    for c in range(clumps):
        u = min(1, max(-1, (c + random.uniform(0.1, 0.9)) / clumps * 2 - 1))
        v = (1 - u * u) ** 0.5
        big = random.choice([0.55, 0.8, 1, 1.35])
        for _ in range(int(3 + 5 * big)):
            a = 256 + u * half + random.gauss(0, 1.7 * K * big)
            feet.append((300 + v * half * 0.3 + random.gauss(0, 0.7 * K), a, big))
    # short grass runs in between
    for _ in range(int(half / 9)):
        u = random.uniform(-1.05, 1.05)
        feet.append((300 + max(0, 1 - u * u) ** 0.5 * half * 0.3 + random.gauss(0, K), 256 + u * half, 0.45))
    for b, a, h in sorted(feet):
        tuft(dr, a, b, high * K * h * random.uniform(0.7, 1.15), [116, 146, 180, 214, 248], 4, 1.1)
    for _ in range(clumps):
        u = random.uniform(-0.9, 0.9)
        a, b = 256 + u * half, 300 + (1 - u * u) ** 0.5 * half * 0.3 + random.uniform(-6, 6)
        r = K * random.uniform(0.6, 1)
        dr.ellipse([a - r, b - r * 0.55, a + r, b + r * 0.55], fill=(110, 110, 110, 255))
        dr.ellipse([a - r, b - r * 0.8, a + r * 0.8, b + r * 0.3], fill=(200, 200, 200, 255))
    return im


def uncut():
    im = Image.new('RGBA', (C, C))
    dr = ImageDraw.Draw(im)
    green = [(54, 84, 38), (84, 112, 46), (118, 138, 54), (156, 162, 74)]
    # tufts of uneven size round a trunk, thick behind it and to one side, open to the other
    feet = []
    for a, r, big in [(2.7, 0.62, 1.1), (3.5, 0.95, 0.7), (4.3, 0.55, 1.0), (1.75, 0.45, 0.6)]:
        for _ in range(int(58 * big)):
            feet.append((262 + np.cos(a) * r * 82 + random.gauss(0, 7 * big), 256 + np.sin(a) * r * 168 + random.gauss(0, 17 * big)))
    # single ones stray out over the ground, none on the open side
    for _ in range(26):
        a, r = random.uniform(1.6, 5.2), random.uniform(0.5, 1.35)
        feet.append((262 + np.cos(a) * r * 84, 256 + np.sin(a) * r * 170))
    for b, a in sorted(feet):
        h = K * random.uniform(2.8, 5.4)
        tuft(dr, a, b, h, green, 3, 1.3)
        if random.random() < 0.09:
            x, r = a + K * random.uniform(-1, 1.6), K * 0.42
            dr.ellipse([x - r, b - h - r * 1.6, x + r, b - h + r * 1.6], fill=(222, 202, 134, 255))
    return im


cells = [pool(), pool(), pool(), collar(140, 6, 6), collar(140, 6.4, 5), collar(190, 5.2, 7), collar(190, 5.6, 6), uncut(), Image.new('RGBA', (C, C))]
sheet = Image.new('RGBA', (3 * C, 3 * C))
for i, im in enumerate(cells):
    sheet.paste(im, (i % 3 * C, i // 3 * C))
sheet.save('assets/source/land-under/under-a1.png')
