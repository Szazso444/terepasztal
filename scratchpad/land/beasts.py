# Makes two sheets out of the painted ones: assets/source/land-plains/horses-a1.png, the two painted
# horses in three coats and a mare with her foal, each with the shade it stands in; and birds-a1.png, the
# birds of assets/source/land-birds/air-a1.png without loose texels and lighter, as they are seen from
# above against the ground. python3 scratchpad/land/beasts.py
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = 'assets/source/land-plains/'


def parts(a, least):
    """Texels that hang together, by number, for those of at least `least` of them (8 neighbours)."""
    solid = a[..., 3] > 110
    h, w = solid.shape
    seen = np.zeros((h, w), int)
    keep = np.zeros((h, w), bool)
    n = 0
    for y, x in zip(*np.nonzero(solid)):
        if seen[y, x]:
            continue
        n += 1
        seen[y, x] = n
        stack, part = [(y, x)], []
        while stack:
            b, q = stack.pop()
            part.append((b, q))
            for j in range(max(0, b - 1), min(h, b + 2)):
                for i in range(max(0, q - 1), min(w, q + 2)):
                    if solid[j, i] and not seen[j, i]:
                        seen[j, i] = n
                        stack.append((j, i))
        if len(part) >= least:
            for b, q in part:
                keep[b, q] = True
    a = a.copy()
    a[~keep] = 0
    return a


def cut(a):
    ys, xs = np.nonzero(a[..., 3])
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def coat(a, tone, grey=0.0):
    """The horse in another coat: its own light and dark in `tone`, its white marks kept."""
    c = a.astype(float)
    light = c[..., :3] @ [0.35, 0.5, 0.15]
    sat = c[..., :3].max(-1) - c[..., :3].min(-1)
    brown = np.clip((sat - 25) / 40, 0, 1)[..., None] * np.clip((light - 34) / 30, 0, 1)[..., None]
    new = (light[..., None] / 105) * np.array(tone, float) + grey
    c[..., :3] = np.clip(c[..., :3] * (1 - brown) + new * brown, 0, 255)
    return c.astype('uint8')


def stand(cell, at, a, scale=1.0):
    """`a` on the cell with its feet's middle at `at`, its shade under it to the lower right."""
    im = Image.fromarray(a)
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    x, y = at[0] - im.width // 2, at[1] - im.height
    s = Image.new('RGBA', cell.size)
    d = ImageDraw.Draw(s)
    w = im.width
    d.ellipse([at[0] - w * 0.4, at[1] - w * 0.17, at[0] + w * 0.56, at[1] + w * 0.09], fill=(44, 58, 26, 150))
    cell.alpha_composite(s.filter(ImageFilter.GaussianBlur(w * 0.025)))
    cell.alpha_composite(im, (x, y))


places = np.array(Image.open(SRC + 'places-a1.png').convert('RGBA'))
s = 1024 / 3
yard = parts(places[int(s):int(2 * s), :int(s)], 2000)
# the two stand apart: the one that grazes is the lower left
h, w = yard.shape[:2]
y, x = np.mgrid[0:h, 0:w]
one = yard.copy()
first = (x < 0.557 * w) & (y > 0.418 * h) & ~((x > 0.5 * w) & (y < 0.48 * h))
one[~first] = 0
two = yard.copy()
two[first] = 0
graze, up = cut(parts(one, 2000)), cut(parts(two, 2000))
C = 256
sheet = Image.new('RGBA', (4 * C, 4 * C))
DARK, GREY, FOX = (74, 50, 38), (178, 168, 150), (186, 118, 66)
foal = coat(up, FOX)
cells = [
    [(graze, None, 1)], [(up, None, 1)],
    [(graze, DARK, 1)], [(up, DARK, 1)],
    [(graze, GREY, 1)], [(up, GREY, 1)],
]
for i, ((a, tone, k),) in enumerate(cells):
    c = Image.new('RGBA', (C, C))
    stand(c, (128, 214), coat(a, tone) if tone else a, k * 1.25)
    sheet.paste(c, (i % 4 * C, i // 4 * C))
# the mare and her foal, which looks up at her from the other side
c = Image.new('RGBA', (C, C))
stand(c, (142, 196), graze, 1.2)
stand(c, (62, 224), foal[:, ::-1], 0.72)
sheet.paste(c, (2 * C, C))
c = Image.new('RGBA', (C, C))
stand(c, (128, 214), coat(graze, FOX), 0.8)
sheet.paste(c, (3 * C, C))
sheet.save(SRC + 'horses-a1.png')

birds = np.array(Image.open('assets/source/land-birds/air-a1.png').convert('RGBA'))
out = np.zeros_like(birds)
for i in range(16):
    b, q = i // 4 * C, i % 4 * C
    a = parts(birds[b:b + C, q:q + C], 300)
    c = a[..., :3].astype(float) / 255
    # lighter, most of all what was dark: from so high the air lies between. Crows stay black
    lift = 0.86 if i in (4, 5) else 0.66
    a[..., :3] = np.clip(c ** lift * 255 + (0 if i in (4, 5) else 8), 0, 250)
    out[b:b + C, q:q + C] = a
Image.fromarray(out).save(SRC + 'birds-a1.png')
