"""The roofs of a sheet of buildings: where snow lies in winter, as a grey picture a quarter its size.

  python3 -I roof_snow.py public/assets/structures

A roof here is a large patch of slate or sheet iron: grey to dark blue. The joints and the odd
slates in it are filled, and what is small or narrow (a window, a pipe, a wheel) is left out.
"""
import hashlib, json, re, sys
import numpy as np
from PIL import Image, ImageDraw, PngImagePlugin
from scipy import ndimage as nd
SCALE = 4
FLAT = [(.06, .16), (.47, .035), (.93, .235), (.53, .35)]
GREEN = [(.05, .115), (.42, .02), (.95, .185), (.62, .285)]
# What the rule below does not see, by frame: 'none' has no roof; 'tile' and 'sheet' are roofs of
# red tiles and of blue-green iron; 'dark' takes slate nearly black; a list of points (shares of the
# picture's width and height) is a flat roof, on whose light ground alone the snow lies, or, after
# 'all', on everything in it.
OWN = [
    (r'townhouse_12$', ('tile', None)), (r'townhouse_52?$', ('flat', FLAT)), (r'townhouse_62?$', ('all', GREEN)),
    (r'fuel_pump_r1$|water_tower|stay_anchor', ('none', None)),
    # a post: all of its arms and its head may carry snow, never its legs
    (r'pylon', ('all', [(0, 0), (1, 0), (1, .43), (0, .43)])), (r'power_line', ('all', [(0, 0), (1, 0), (1, .24), (0, .24)])),
    (r'mast', ('all', [(0, 0), (1, 0), (1, .34), (0, .34)])), (r'takeoff', ('all', [(0, 0), (1, 0), (1, .55), (0, .55)])), (r'ironworks', ('sheet', None)), (r'quarry|grinder|colliery', ('dark', None)),
]
def roof(px, name=''):
    """The roof mask (0..1) of one building's picture (h, w, 4, 0..1)."""
    a = px[..., 3] > .5
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    l = px[..., :3] @ np.array([.299, .587, .114]); hi, lo = px[..., :3].max(-1), px[..., :3].min(-1)
    kind, points = next((o for k, o in OWN if re.search(k, name)), ('slate', None))
    if kind == 'none':
        return np.zeros(l.shape, np.float32)
    if points:
        h, w = l.shape
        im = Image.new('L', (w, h)); ImageDraw.Draw(im).polygon([(x * w, y * h) for x, y in points], fill=255)
        m = a & (np.asarray(im) > 0)
        if kind == 'flat':
            m &= nd.median_filter(((hi - lo < .12) & (l > .3)).astype(np.uint8), 7) > 0
        return nd.gaussian_filter(m.astype(np.float32), 2.2) * a
    # slate: blue at least as strong as red, green in between, neither light nor black
    m = a & (b - r > -.012) & (b - r < .24) & (g - r > -.03) & (g - r < .15) & (b - g > -.012) & (l > (.05 if kind == 'dark' else .11)) & (l < .66)
    if kind == 'tile':
        m = a & (r - g > .13) & (l < .62)
    if kind == 'sheet':
        m = a & (b - r > .02) & (b - g > -.04) & (l > .1) & (l < .62)
    disc = lambda n: np.hypot(*np.mgrid[-n:n + 1, -n:n + 1]) <= n + .3
    m = nd.median_filter(m.astype(np.uint8), 5) > 0
    m = nd.binary_closing(np.pad(m, 12), disc(5))[12:-12, 12:-12] & a
    m = nd.binary_opening(m, disc(7))
    lab, n = nd.label(m)
    keep = np.zeros_like(m)
    for i, s in enumerate(nd.find_objects(lab), 1):
        c = lab[s] == i; area = c.sum()
        if area < 2600: continue
        keep[s] |= c
    # odd slates inside a roof
    holes = nd.binary_fill_holes(keep) & ~keep; hl, k = nd.label(holes)
    for i, s in enumerate(nd.find_objects(hl), 1):
        c = hl[s] == i
        if c.sum() < 1100: keep[s] |= c
    keep = nd.binary_closing(np.pad(keep, 12), disc(8))[12:-12, 12:-12] & a
    return nd.gaussian_filter(keep.astype(np.float32), 1.6) * a
if __name__ == '__main__':
    p = sys.argv[1]; j = json.load(open(p + '.json')); im = np.asarray(Image.open(p + '.png').convert('RGBA')).astype(np.float32) / 255
    h, w = im.shape[:2]; H, W = -(-h // SCALE), -(-w // SCALE); out = np.zeros((H * SCALE, W * SCALE), np.float32)
    for k, f in j['frames'].items():
        x, y, fw, fh = f['x'], f['y'], f['w'], f['h']; out[y:y + fh, x:x + fw] = roof(im[y:y + fh, x:x + fw], k)
    s = out.reshape(H, SCALE, W, SCALE).mean((1, 3))
    # the sheet it belongs to, which a test compares (src/render/seasonCoat.test.ts)
    note = PngImagePlugin.PngInfo(); note.add_text('Sheet', hashlib.sha256(open(p + '.png', 'rb').read()).hexdigest())
    Image.fromarray((s * 255 + .5).astype(np.uint8)).save(p + '-snow.png', optimize=True, pnginfo=note)
    print(W, H)
