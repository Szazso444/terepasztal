# Takes the blossom off the painted hedges: assets/source/land-plains/hedges-a1.png, the same two
# lengths with green leaves alone, for the stretches between two that flower.
# python3 scratchpad/land/hedges.py
import numpy as np
from PIL import Image, ImageFilter

sheet = Image.open('assets/source/land-plains/plants-a1.png').convert('RGBA')
c = sheet.width // 4
out = Image.new('RGBA', (c * 2, c * 2))
for i in range(2):
    im = sheet.crop((i * c, 0, (i + 1) * c, c))
    a = np.asarray(im, float)[..., :3]
    alpha = np.asarray(im)[..., 3]
    drawn = alpha > 127
    light = a.max(2)
    # petals are pale or pink, leaves never: their blue is far under their green
    petal = drawn & (light > 105) & (a[..., 2] > a[..., 1] * 0.62)
    petal = np.asarray(Image.fromarray((petal * 255).astype('uint8')).filter(ImageFilter.MaxFilter(5)), float) > 127
    petal &= drawn
    # leaves from a little way off, so that what fills a petal has edges of its own
    done = a.copy()
    left = petal.copy()
    for dx, dy in [(9, 5), (-9, 5), (13, -7), (-14, -6), (4, 15), (-5, -16), (21, 9), (-22, 11), (3, 27), (30, 2), (-31, 3), (8, 40)]:
        from_ = np.roll(a, (dy, dx), (0, 1))
        good = left & ~np.roll(petal, (dy, dx), (0, 1)) & np.roll(drawn, (dy, dx), (0, 1))
        done[good] = from_[good]
        left &= ~good
    done[left] = (58, 84, 40)
    out.paste(Image.fromarray(np.dstack([done, alpha]).astype('uint8')), (i * c, 0))
out.save('assets/source/land-plains/hedges-a1.png')
