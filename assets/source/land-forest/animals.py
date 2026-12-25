"""The wood's deer and boar in every pose the game moves them in, out of their one painted picture each.

    python3 assets/source/land-forest/animals.py      (numpy, scipy, Pillow; after clean.py)

Writes the partial atlas `public/assets/wildlife.{png,json}`: it lies over the frames src/art/wildlife.ts
draws and replaces those of the stag, the hind, the fawn, the boar and the piglet, with the same names
(`wildlife/<animal>_<pose>_<l|r>`). A pose is the picture taken apart: the legs swing from the hip, the
head goes down on a neck drawn from its own colours, and an animal that lies has its legs under it.
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = Path(__file__).parent
OUT = HERE.parents[2] / 'public' / 'assets'
CELL = 341
RES = 4  # texels to a world pixel
sheet = Image.open(HERE / 'cut-places.png').convert('RGBA')


def cell(i):
    c = Image.new('RGBA', (420, 420))
    c.paste(sheet.crop((i % 3 * CELL, i // 3 * CELL, (i % 3 + 1) * CELL, (i // 3 + 1) * CELL)), (40, 40))
    return c


def mask(points, soft=0.0):
    """A filled outline in the cell's own pixels, 0 to 1."""
    m = Image.new('L', (420, 420))
    ImageDraw.Draw(m).polygon([(x + 40, y + 40) for x, y in points], fill=255)
    m = np.asarray(m) / 255.0
    return ndimage.gaussian_filter(m, soft) if soft else m


def cut(img, m):
    a = np.asarray(img).astype(float).copy()
    a[..., 3] *= m
    return Image.fromarray(a.round().astype(np.uint8), 'RGBA')


def parts(img):
    a = np.asarray(img)[..., 3] > 0
    label, n = ndimage.label(a)
    sizes = ndimage.sum(a, label, range(1, n + 1))
    return [cut(img, (label == i + 1).astype(float)) for i in np.argsort(-sizes)]


stag = cell(6)
herd = cell(7)
boars = parts(cell(8))
FAWN = [(172, 166), (180, 167), (190, 181), (203, 178), (214, 171), (219, 172), (218, 183), (209, 197), (224, 189), (250, 184), (282, 196),
        (288, 296), (190, 296), (203, 238), (190, 213), (174, 212)]
ANTLERS = [(60, 20), (215, 20), (215, 100), (150, 111), (134, 111), (129, 118), (101, 118), (98, 109), (86, 107), (60, 105)]
hind = parts(cut(stag, 1 - mask(ANTLERS)))[0]
# a hind is paler than her stag
h = np.asarray(hind).astype(float).copy()
h[..., :3] = np.clip(h[..., :3] * [1.05, 1.09, 1.12] + 4, 0, 255)
hind = Image.fromarray(h.astype(np.uint8), 'RGBA')

# per animal: its picture, world px to a cell px, the middle and the height of its feet, its legs (left, right, where
# they begin, where the foot is, near or far), its head's outline, the joint of head and neck, and the neck's two ends
DEER = dict(
    foot=(178, 282),
    legs=[(132, 157, 212, 'far'), (152, 178, 214, 'near'), (196, 226, 200, 'far'), (226, 268, 190, 'near')],
    head=[(60, 20), (215, 20), (215, 100), (156, 118), (146, 136), (128, 152), (112, 170), (76, 170), (76, 110)],
    joint=(126, 148),
    neck=[(138, 137), (165, 146), (150, 200), (112, 196), (104, 168)],
    base=((166, 152), (134, 208)),
    flank=(176, 152, 46, 34),
    down=(86, 232, 52),
    half=(98, 186, 20),
)
ANIMALS = {
    'stag': dict(img=stag, scale=0.125, **DEER),
    'hind': dict(img=hind, scale=0.112, **DEER),
    'fawn': dict(
        img=parts(cut(herd, mask(FAWN)))[0],
        scale=0.105,
        foot=(236, 280),
        legs=[(196, 214, 232, 'far'), (213, 229, 236, 'near'), (232, 256, 226, 'far'), (252, 282, 218, 'near')],
        head=[(160, 155), (222, 155), (222, 182), (211, 196), (198, 212), (170, 215)],
        joint=(200, 200),
        neck=[(208, 194), (222, 196), (216, 226), (196, 222), (190, 208)],
        base=((225, 200), (207, 230)),
        flank=(226, 196, 34, 16),
        down=(178, 250, 48),
        half=(184, 224, 20),
    ),
    'boar': dict(
        img=boars[0],
        scale=0.128,
        foot=(150, 228),
        legs=[(92, 112, 202, 'far'), (116, 142, 206, 'near'), (156, 184, 184, 'far'), (186, 208, 186, 'near')],
        head=None,
        dip=(118, 175, 9),
    ),
    'piglet': dict(
        img=boars[1],
        scale=0.128,
        foot=(192, 272),
        legs=[(168, 181, 254, 'far'), (180, 193, 256, 'near'), (198, 213, 250, 'far'), (213, 230, 250, 'near')],
        head=None,
        dip=(176, 250, 10),
    ),
}


def warp(img, inverse):
    """The picture where `inverse(x, y)` says each pixel comes from; colours keep clear of the empty ones."""
    a = np.asarray(img).astype(float)
    a[..., :3] *= a[..., 3:] / 255
    y, x = np.mgrid[0:420, 0:420].astype(float)
    sx, sy = inverse(x - 40, y - 40)
    out = np.stack([ndimage.map_coordinates(a[..., c], [sy + 40, sx + 40], order=1) for c in range(4)], -1)
    out[..., :3] /= np.maximum(out[..., 3:], 1) / 255
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')


def turned(img, about, to, degrees, grow=1.0):
    t = np.radians(degrees)
    c, s = np.cos(t), np.sin(t)

    def inverse(x, y):
        u, v = (x - to[0]) / grow, (y - to[1]) / grow
        return about[0] + u * c + v * s, about[1] - u * s + v * c

    return warp(img, inverse)


def over(*layers):
    out = Image.new('RGBA', (420, 420))
    for l in layers:
        out.alpha_composite(l)
    return out


def swung(img, a, swings, lift=0):
    """The legs swung by `swings` px at the foot (one a leg), the body `lift` px higher."""
    legs = []
    body = np.ones((420, 420))
    for (x0, x1, top, side), by in zip(a['legs'], swings):
        own = mask([(x0, top), (x1, top), (x1 + 7, 330), (x0 - 7, 330)])
        body *= 1 - own
        ground = a['foot'][1] + 16

        def inverse(x, y, top=top, by=by):
            f = np.clip((y - top) / (ground - top), 0, 1.2)
            # a leg out to one side is shorter down the picture
            return x - by * f**1.2, np.where(y > top, top + (y - top) * (1 + 0.0035 * abs(by) * f), y)

        # a little of the hip goes with it, so nothing opens there
        hip = mask([(x0, top - 6), (x1, top - 6), (x1 + 7, 330), (x0 - 7, 330)])
        legs.append((side, warp(cut(img, hip), inverse)))
    whole = over(*[l for s, l in legs if s == 'far'], cut(img, body), *[l for s, l in legs if s == 'near'])
    return warp(whole, lambda x, y: (x, y + lift)) if lift else whole


def bent(img, a, to):
    """The head at (x, y), turned down by `degrees`, on a neck drawn from the chest to it."""
    x, y, degrees = to
    own = mask(a['head'])
    (ux, uy), (lx, ly) = a['base']
    big = Image.new('L', (1680, 1680))
    wide = 0.27 * np.hypot(ux - lx, uy - ly)
    # the back and the throat, each a line of its own from the shoulder to the head
    dx, dy = x - (ux + lx) / 2, y - (uy + ly) / 2
    m = np.hypot(dx, dy)
    ox, oy = dy / m * wide, -dx / m * wide
    if oy > 0:
        ox, oy = -ox, -oy
    line = lambda p, q, bow: [
        (p[0] + (q[0] - p[0]) * f - dy / m * bow * np.sin(f * np.pi), p[1] + (q[1] - p[1]) * f - abs(dx) / m * bow * np.sin(f * np.pi))
        for f in np.linspace(0, 1, 12)
    ]
    back, throat = line((ux, uy), (x + ox, y + oy), 5), line((lx, ly), (x - ox, y - oy), 6)
    ring = [(ux + 9, uy + 6), *back, *reversed(throat), (lx + 12, ly - 6)]
    ImageDraw.Draw(big).polygon([((px + 40) * 4, (py + 40) * 4) for px, py in ring], fill=255)
    solid = np.asarray(big.resize((420, 420), Image.LANCZOS)) / 255.0
    # the coat of its flank goes on over the neck, dark along the throat and at the outline
    coat = np.asarray(img)[..., :3].astype(float)
    fx, fy, fw, fh = a['flank']
    yy, xx = np.mgrid[0:420, 0:420]
    fold = lambda v, n: np.abs((v % (2 * n)) - n)
    skin = coat[fy + 40 + fold(yy, fh - 1), fx + 40 + fold(xx, fw - 1)]
    trunk = cut(img, 1 - np.maximum(own, mask(a['neck'])))
    deep = ndimage.distance_transform_edt((solid > 0.5) | (np.asarray(trunk)[..., 3] > 128))
    lower = ndimage.shift(solid, (-0.75 * wide, -0.25 * wide), order=1)
    skin = skin * (0.42 + 0.58 * np.clip(deep / 4, 0, 1))[..., None] * (0.72 + 0.32 * lower)[..., None]
    neck = Image.fromarray(np.concatenate([np.clip(skin, 0, 255), solid[..., None] * 255], -1).astype(np.uint8), 'RGBA')
    head = turned(cut(img, own), a['joint'], (x, y), -degrees)
    return over(trunk, neck, head)


def dipped(img, a, k):
    """A short neck: the head goes down by a turn that fades out toward the shoulder."""
    px, py, deg = a['dip']

    def inverse(x, y):
        t = np.radians(deg * k) * np.clip((px - x) / 34, 0, 1)
        u, v = x - px, y - py
        return px + u * np.cos(t) + v * np.sin(t), py - u * np.sin(t) + v * np.cos(t)

    return warp(img, inverse)


def lying(img, a):
    """Its legs folded under it: they are pressed flat, and the body comes down on them."""
    top = min(l[2] for l in a['legs'][:2]) - 6
    ground = a['foot'][1] - 4
    flat = 0.2
    down = (ground - top) * (1 - flat)

    def inverse(x, y):
        v = y - down
        return x, np.where(v > top, top + (v - top) / flat, v)

    return warp(img, inverse)


def poses(a):
    img = a['img']
    head = a['head'] is not None
    leg = (a['foot'][1] - a['legs'][0][2]) / 90
    out = {
        'up': img,
        'lower': bent(img, a, a['half']) if head else dipped(img, a, 0.35),
        'graze': bent(img, a, a['down']) if head else dipped(img, a, 1),
        'lie': lying(img, a),
    }
    # the two of a pair go against each other, and so do the fore and the hind pair
    for n in range(4):
        t = n / 4 * 2 * np.pi + 0.6
        by = [18 * leg * np.sin(t + p) for p in (0, np.pi, np.pi, 0)]
        out[f'walk{n}'] = swung(img, a, by, lift=[0, 2, 0, 2][n])
    out['run0'] = swung(img, a, [-50 * leg, -38 * leg, 34 * leg, 48 * leg], lift=8 * leg)
    out['run1'] = swung(img, a, [30 * leg, 20 * leg, -34 * leg, -22 * leg], lift=3 * leg)
    return out


def finish(img, a):
    """At the game's size, with the soft shade it stands on: the picture and where its feet are."""
    k = a['scale'] * RES
    n = round(420 * k)
    p = np.asarray(img).astype(float)
    p[..., :3] *= p[..., 3:] / 255
    # areas, so that no hoof falls between two texels
    small = np.stack([np.asarray(Image.fromarray(p[..., c].astype(np.float32)).resize((n, n), Image.LANCZOS)) for c in range(4)], -1)
    alpha = np.clip(small[..., 3:], 0, 255)
    rgb = np.clip(small[..., :3] / np.maximum(alpha, 1) * 255, 0, 255)
    soft = ndimage.gaussian_filter(rgb, (0.8, 0.8, 0))
    rgb = np.clip(rgb + 0.45 * (rgb - soft), 0, 236)
    alpha = np.where(alpha < 40, 0, np.where(alpha > 205, 255, alpha))
    ax, ay = ((v + 40) * k for v in a['foot'])
    y, x = np.mgrid[0:n, 0:n]
    across = (a['legs'][3][1] - a['legs'][0][0]) * k * 0.62
    d = ((x - ax - 2) / across) ** 2 + ((y - ay) / (across * 0.36)) ** 2
    shade = np.clip(1.15 - d, 0, 1)[..., None] * 0.36 * (1 - alpha / 255)
    whole = alpha / 255 + shade
    out = np.concatenate([(rgb * alpha / 255 + np.array([26, 30, 33]) * shade) / np.maximum(whole, 1e-6), whole * 255], -1)
    # the atlas's cap (tools/atlas-cap.mjs): no haze, nothing as pale as the cursor
    out[..., :3] = np.minimum(out[..., :3], [235, 227, 207])
    out[out[..., 3] < 16] = 0
    out[out[..., 3] >= 250, 3] = 255
    return Image.fromarray(np.clip(out, 0, 255).round().astype(np.uint8), 'RGBA'), ax, ay


def main():
    items = []
    for name, a in ANIMALS.items():
        for pose, img in poses(a).items():
            # a swung leg may leave a texel of its hoof behind
            f, ax, ay = finish(parts(img)[0], a)
            x0, y0, x1, y1 = f.getbbox()
            f = f.crop((x0, y0, x1, y1))
            items.append((f'wildlife/{name}_{pose}_l', f, ax - x0, ay - y0))
            items.append((f'wildlife/{name}_{pose}_r', f.transpose(Image.FLIP_LEFT_RIGHT), f.width - (ax - x0), ay - y0))
    items.sort(key=lambda i: (-i[1].height, i[0]))
    wide, x, y, row = 1024, 1, 1, 0
    frames, at = {}, []
    for key, f, ax, ay in items:
        if x + f.width + 1 > wide:
            x, y, row = 1, y + row + 2, 0
        at.append((f, x, y))
        frames[key] = dict(x=x, y=y, w=f.width, h=f.height, ax=round(ax, 2), ay=round(ay, 2))
        x += f.width + 2
        row = max(row, f.height)
    page = Image.new('RGBA', (wide, y + row + 1))
    for f, px, py in at:
        page.paste(f, (px, py))
    page.save(OUT / 'wildlife.png', optimize=True)
    (OUT / 'wildlife.json').write_text(json.dumps(dict(partial=True, resolution=RES, frames=dict(sorted(frames.items()))), indent=2) + '\n')
    print(len(frames), page.size)


main()
