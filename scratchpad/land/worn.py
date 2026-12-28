# Draws the trodden ground under the grassland's places: assets/source/land-plains/worn-a1.png, four
# patches of earth that thin out into the grass. python3 scratchpad/land/worn.py
import numpy as np
from PIL import Image, ImageFilter

N, C = 1024, 512
rng = np.random.default_rng(7)


def noise(size, cell):
    """Smooth noise 0..1 over a size x size square, `cell` texels to a swell."""
    n = size // cell + 3
    g = Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((n * cell, n * cell), Image.BICUBIC)
    return np.asarray(g, float)[:size, :size] / 255


def ramp(t, colours):
    """The colour at `t` (0..1) along `colours`."""
    t = np.clip(t, 0, 1) * (len(colours) - 1)
    k = np.minimum(t.astype(int), len(colours) - 2)
    c = np.array(colours, float)
    return c[k] + (c[k + 1] - c[k]) * (t - k)[..., None]


# the bare ground of land/plains.ts under its light, from the damp to the dusty
EARTH = [(138, 116, 66), (160, 136, 80), (178, 152, 94), (190, 166, 108)]
DRY = (166, 156, 76)
sheet = Image.new('RGBA', (N, N))
# per patch: half width, half height, texels to a world px
for i, (rx, ry, k) in enumerate([(200, 108, 9), (222, 120, 8), (190, 104, 14), (222, 112, 8)]):
    y, x = np.mgrid[0:C, 0:C]
    u, v = (x - 256) / rx, (y - 256) / ry
    if i in (1, 3):
        # a yard is trodden along one of the ground's axes
        v = v - (0.32 if i == 1 else -0.32) * u
    d = np.hypot(u, v) + (noise(C, 12 * k) - 0.5) * 0.5 + (noise(C, 4 * k) - 0.5) * 0.26
    # grass stands in over the edge in blades: noise drawn out upward
    blades = np.asarray(Image.fromarray((rng.random((C // (2 * k) + 2, C // max(3, k // 2) + 2)) * 255).astype('uint8'))
                        .resize((C + 40, C + 40), Image.BICUBIC), float)[:C, :C] / 255
    grit = noise(C, max(2, k // 3))
    tone = noise(C, 5 * k) * 0.5 + grit * 0.32 + 0.12 - np.clip(d - 0.35, 0, 1) * 0.35
    rgb = ramp(tone, EARTH)
    dry = np.clip((d - 0.4) / 0.4, 0, 1)[..., None] * 0.75
    rgb = rgb * (1 - dry) + np.array(DRY, float) * (0.86 + 0.28 * grit[..., None]) * dry
    a = np.clip((0.86 - d) / 0.34 + (blades - 0.5) * 0.9 * np.clip(d * 1.6, 0, 1), 0, 1)
    a = a * a * (3 - 2 * a) * 0.94
    # pebbles: a lit top on a dark foot, few
    out = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), a * 255]).astype('uint8'))
    out = out.copy()
    px = out.load()
    for _ in range(16):
        ax, ay = int(rng.integers(90, C - 90)), int(rng.integers(150, C - 150))
        if d[ay, ax] > 0.5:
            continue
        r = k * rng.uniform(0.3, 0.6)
        for b in range(int(ay - r), int(ay + r * 1.6) + 1):
            for q in range(int(ax - r), int(ax + r * 1.5) + 1):
                if ((q - ax - 0.2 * r) / r) ** 2 + ((b - ay - 0.35 * r) / (r * 0.7)) ** 2 < 1:
                    px[q, b] = (118, 98, 62, px[q, b][3])
                if ((q - ax) / r) ** 2 + ((b - ay) / (r * 0.62)) ** 2 < 1:
                    px[q, b] = (194, 178, 138, px[q, b][3])
    sheet.paste(out, (i % 2 * C, i // 2 * C))
sheet.save('assets/source/land-plains/worn-a1.png')
