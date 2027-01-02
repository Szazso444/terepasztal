"""The roofs of a sheet of buildings: where snow lies in winter, as a grey picture a quarter its size.

  python3 -I roof_snow.py public/assets/structures

A roof here is a large patch of slate or sheet iron: grey to dark blue. The joints and the odd
slates in it are filled, and what is small or narrow (a window, a pipe, a wheel) is left out.
"""
import hashlib, json, os, re, sys
import numpy as np
from PIL import Image, ImageDraw, PngImagePlugin
from scipy import ndimage as nd
SCALE = 4
FLAT = [(.06, .16), (.47, .035), (.93, .235), (.53, .35)]
GREEN = [(.05, .115), (.42, .02), (.95, .185), (.62, .285)]
# What the rule below does not see, by frame: 'none' has no roof; 'tile' and 'sheet' are roofs of
# red tiles and of blue-green iron; 'dark' takes slate nearly black; 'glass' leaves out the greener
# panes of windows that touch the roof; a list of points (shares of the
# picture's width and height) is a flat roof, on whose light ground alone the snow lies, or, after
# 'all', on everything in it.
OWN = [
    (r'townhouse_12$', ('tile', None)), (r'townhouse_52?$', ('flat', FLAT)), (r'townhouse_62?$', ('all', GREEN)),
    (r'fuel_pump_r1$|water_tower', ('none', None)),
    (r'ironworks', ('sheet', None)), (r'quarry|grinder|colliery', ('dark', None)),
    (r'laboratory', ('glass', None)),
]
# What stands before a roof and would be closed over with it, as a shape in texels of the picture: the
# Laboratory's dome with its telescope, where the main roof is behind it.
BARE = {
    'structures/laboratory_r3': [(182, 146), (184, 130), (192, 114), (206, 100), (220, 93), (238, 85), (248, 86),
                                 (264, 93), (278, 104), (287, 116), (299, 110), (306, 110), (311, 118), (308, 126),
                                 (298, 130), (300, 146)],
}
# The posts of the electric line: snow lies along the lines their own list gives, texels of the picture.
POSTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'electric-2026-12-23', 'electric.json')
# The Battery has no roof: caps of snow on its tank, its cabinets, the feet of its gantry and the front edge of
# its slab, as shapes in texels of its picture (172 x 202). Its bushings and pipes stay bare.
BATTERY = [
    [(43, 87), (52, 78), (72, 74), (138, 105), (134, 112), (108, 120), (76, 104)],
    [(17, 113), (28, 105), (52, 115), (50, 120), (38, 124)], [(121, 117), (130, 112), (145, 117), (136, 124)],
    [(26, 95), (34, 89), (47, 95), (38, 104)], [(138, 145), (148, 137), (170, 142), (152, 152)],
    [(0, 145), (9, 139), (22, 149), (60, 168), (99, 183), (112, 184), (130, 172), (146, 163), (172, 154), (172, 158), (98, 193), (0, 149)],
]
def battery(px):
    im = Image.new('L', (px.shape[1], px.shape[0])); d = ImageDraw.Draw(im)
    for shape in BATTERY: d.polygon(shape, fill=255)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]; l = px[..., :3] @ np.array([.299, .587, .114])
    lids = np.arange(px.shape[0])[:, None] < 125
    red = (r - g > .12) & lids; bushing = nd.binary_dilation(red, iterations=1) | ((l > .55) & lids & (np.arange(px.shape[1])[None] > 55))
    dark = (l < .2) | ((np.abs(r - b) < .06) & (np.arange(px.shape[1])[None] > 100))
    lies = nd.binary_closing((np.asarray(im) > 0) & (px[..., 3] > .5) & ~bushing & ~nd.binary_opening(dark, iterations=1), iterations=2) & ~bushing
    return np.clip(nd.gaussian_filter(lies.astype(np.float32), 1.6) * 1.7, 0, 1)
def post(px, name):
    """The mask of a post, or None: whole where snow lies, for the post's own shape is cut out as it is drawn."""
    key = re.sub(r'^structures/', '', name)
    key = re.sub(r'^(pylon|power_line|takeoff)$', r'\1-x', re.sub(r'^mast$', 'mast-0', re.sub(r'^(pylon|pylon_far|pylon_tap|power_line|power_line_tall|power_line_corner|takeoff|mast|mast_end)_([xy]|xy|yx|\d+)$', r'\1-\2', key)))
    lines = json.load(open(POSTS)).get(key, {}).get('snow')
    if not lines:
        return None
    im = Image.new('L', (px.shape[1], px.shape[0])); d = ImageDraw.Draw(im)
    for l in lines:
        d.line(l, fill=255, width=9); [d.ellipse((x - 4.5, y - 4.5, x + 4.5, y + 4.5), fill=255) for x, y in (l[:2], l[2:])]
    return np.asarray(im).astype(np.float32) / 255
# A building whose roofs no colour tells (white decks, concrete domes): its mask was drawn from its 3D model, what
# faces the sky, beside its picture (assets/source/models/<id>-snow.png).
MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models')
def model_masks():
    out = {}
    for m, d in json.load(open(os.path.join(MODELS, 'models.json'))).items():
        f = os.path.join(MODELS, m + '-snow.png')
        if os.path.exists(f): out.update(dict.fromkeys(d['frames'], f))
    return out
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
    if kind == 'glass':
        m &= g - r < .062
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
    if name in BARE:
        im = Image.new('L', (l.shape[1], l.shape[0])); ImageDraw.Draw(im).polygon(BARE[name], fill=255)
        keep &= np.asarray(im) == 0
    return nd.gaussian_filter(keep.astype(np.float32), 1.6) * a
if __name__ == '__main__':
    p = sys.argv[1]; j = json.load(open(p + '.json')); sheet = p + ('.png' if os.path.exists(p + '.png') else '.webp')
    im = np.asarray(Image.open(sheet).convert('RGBA')).astype(np.float32) / 255
    masks = model_masks(); h, w = im.shape[:2]; H, W = -(-h // SCALE), -(-w // SCALE); out = np.zeros((H * SCALE, W * SCALE), np.float32)
    for k, f in j['frames'].items():
        x, y, fw, fh = f['x'], f['y'], f['w'], f['h']; c = im[y:y + fh, x:x + fw]; m = np.asarray(Image.open(masks[k])).astype(np.float32) / 255 if k in masks else battery(c) if re.match(r'structures/substation', k) else post(c, k); out[y:y + fh, x:x + fw] = roof(c, k) if m is None else m
    s = out.reshape(H, SCALE, W, SCALE).mean((1, 3))
    # the sheet it belongs to, which a test compares (src/render/seasonCoat.test.ts)
    note = PngImagePlugin.PngInfo(); note.add_text('Sheet', hashlib.sha256(open(sheet, 'rb').read()).hexdigest())
    Image.fromarray((s * 255 + .5).astype(np.uint8)).save(p + '-snow.png', optimize=True, pnginfo=note)
    print(W, H)
