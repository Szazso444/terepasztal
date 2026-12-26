"""rolling_pack.py -- the rolling-stock atlas in pages per vehicle (shared by atlas_regroup.py and install.py).

Layout written into <game>/public/assets:
  rolling.json/.png       resident: frames of no vehicle (procedural replacements, bogies...) plus every vehicle's preview
                          frames (facings PREV, wheel phase 0), so menus and cards draw without loading a vehicle;
                          "vehicles": {"loco_<id>" | "wagon_<id>": [page, ...]} is the index the game loads on demand,
                          "shared": [page, ...] resident pages when the preview frames overflow one page.
  rolling-<stem>-<k>.json/.png   the pages of one vehicle; no page mixes vehicles.
Pixel-identical frames (same pixels and anchor) are stored once; the other names point at the same rectangle.
Frames are trimmed to their opaque bounds (anchors shifted by the trim)."""
import os, re, json, hashlib, shutil, subprocess, tempfile, time
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

PREV = (0, 3, 24)          # facings the menus ask for (frameForItem 0, its reverse 24, build info 3)
MAXW = MAXH = 4096
PAD = 1
TAIL = re.compile(r'^(.*?)(?:_w(\d+))?_f(\d+)$')


def save_page(sheet, path):
    """A page of vehicles, near-lossless (level 40): no channel moves by more than 4. Ordinary WebP keeps colour at half
    size, whose blocks the game's sharpening shows as a grid on plain sides. Pillow cannot write this kind; without
    `cwebp` (the Debian package `webp`) the page is saved the old, blocky way and says so."""
    if not shutil.which('cwebp'):
        print(f'WARNING: cwebp is missing, so {os.path.basename(path)} is saved at quality 88 and will show a block grid. '
              'Install it (apt install webp) and run this again.')
        Image.fromarray(sheet, 'RGBA').save(path, 'WEBP', quality=88, alpha_quality=100, method=4)
        return
    with tempfile.TemporaryDirectory() as d:
        Image.fromarray(sheet, 'RGBA').save(f'{d}/page.png', compress_level=1)
        subprocess.run(['cwebp', '-quiet', '-near_lossless', '40', '-q', '90', '-m', '4', f'{d}/page.png', '-o', path], check=True)


def vehicle_ids(game):
    l = [d['id'] for d in json.load(open(f'{game}/src/data/locomotives.json', encoding='utf-8'))]
    w = [d['id'] for d in json.load(open(f'{game}/src/data/wagons.json', encoding='utf-8'))]
    return sorted(set(l) | set(w), key=len, reverse=True)


def split_key(key, ids):
    """'rolling/loco_m62_body_w3_f17' -> ('loco_m62', 'body', 3, 17); frames of no vehicle -> (None, ...)."""
    m = re.match(r'^rolling/(loco|wagon)_(.+)$', key)
    if m:
        rest = m.group(2)
        for i in ids:
            if rest.startswith(i + '_'):
                t = TAIL.match(rest[len(i) + 1:])
                if t:
                    return f'{m.group(1)}_{i}', t.group(1), None if t.group(2) is None else int(t.group(2)), int(t.group(3))
    return None, None, None, None


def is_preview(key, ids):
    stem, layer, ph, f = split_key(key, ids)
    return stem is not None and f in PREV and (ph is None or ph == 0)


def trim(a, ax, ay):
    """numpy RGBA -> tight crop on alpha, anchor shifted; None for a fully transparent frame (left out of the atlas:
    the renderer reads a missing frame as 'covered at this facing', as tools/pack-atlas.mjs always did)."""
    al = a[..., 3] > 0
    if not al.any(): return None
    ys = np.where(al.any(1))[0]; xs = np.where(al.any(0))[0]
    y0, y1, x0, x1 = ys[0], ys[-1] + 1, xs[0], xs[-1] + 1
    return np.ascontiguousarray(a[y0:y1, x0:x1]), ax - int(x0), ay - int(y0)


def pack(frames, maxw=MAXW, maxh=MAXH):
    """frames: {key: (rgba ndarray, ax, ay)} -> [(W, H, [(key, x, y, img, ax, ay)], {key: canonical key})] pages."""
    canon, uniq = {}, {}
    for k in sorted(frames):
        img, ax, ay = frames[k]
        h = hashlib.blake2b(img.tobytes() + f'{img.shape},{ax},{ay}'.encode(), digest_size=16).digest()
        if h in uniq: canon[k] = uniq[h]
        else: uniq[h] = k; canon[k] = k
    items = sorted((k for k in frames if canon[k] == k), key=lambda k: (-frames[k][0].shape[0], k))
    pages, cur = [], []
    x = y = PAD; shelf = 0; usedw = 0
    for k in items:
        img = frames[k][0]; h, w = img.shape[:2]
        if x + w + PAD > maxw and shelf:
            x = PAD; y += shelf + PAD; shelf = 0
        if y + h + PAD > maxh and cur:
            pages.append((usedw, y + shelf + PAD if shelf else y, cur)); cur = []
            x = y = PAD; shelf = 0; usedw = 0
        cur.append((k, x, y)); x += w + PAD; shelf = max(shelf, h); usedw = max(usedw, x)
    if cur: pages.append((usedw, y + shelf + PAD, cur))
    out = []
    for W, H, pl in pages:
        out.append((W, H, [(k, px, py) + frames[k] for k, px, py in pl], {a: c for a, c in canon.items()}))
    return out


def write_pages(A, base, frames, resolution=2):
    """Pack and write <base>.json/.png (one page) or <base>-1..n; returns the page names."""
    pages = pack(frames)
    names = [base] if len(pages) == 1 and not base.startswith('rolling-') else [f'{base}-{i + 1}' for i in range(len(pages))]
    for nm, (W, H, placed, canon) in zip(names, pages):
        sheet = np.zeros((H, W, 4), np.uint8)
        table = {}
        for k, x, y, img, ax, ay in placed:
            h, w = img.shape[:2]
            sheet[y:y + h, x:x + w] = img
            table[k] = {'x': x, 'y': y, 'w': w, 'h': h, 'ax': ax, 'ay': ay}
        here = set(table)
        for a, c in canon.items():
            if a != c and c in here: table[a] = dict(table[c])
        save_page(sheet, f'{A}/{nm}.webp')
        json.dump({'resolution': resolution, 'partial': True, 'frames': dict(sorted(table.items())), 'format': 'webp'}, open(f'{A}/{nm}.json', 'w'))
    return names


class PageCache:
    """Decoded atlas pages, a few at a time."""
    def __init__(self, A, keep=12):
        self.A, self.keep, self.d = A, keep, {}

    def get(self, nm):
        if nm not in self.d:
            if len(self.d) >= self.keep: self.d.pop(next(iter(self.d)))
            self.d[nm] = np.asarray(Image.open(f'{self.A}/{nm}.webp').convert('RGBA'))
        return self.d[nm]

    def crop(self, nm, f):
        px = self.get(nm)
        return np.ascontiguousarray(px[f['y']:f['y'] + f['h'], f['x']:f['x'] + f['w']]), f['ax'], f['ay']


def root_pages(root):
    return ['rolling'] + list(root.get('shared', []))


def read_root(A):
    """The resident frames of the per-vehicle layout: {key: (img, ax, ay)}."""
    root = json.load(open(f'{A}/rolling.json'))
    pc = PageCache(A)
    out = {}
    for nm in root_pages(root):
        pj = root if nm == 'rolling' else json.load(open(f'{A}/{nm}.json'))
        for k, f in pj['frames'].items(): out[k] = pc.crop(nm, f)
    return root, out


def write_root(A, frames, vehicles, backup=None):
    """Write the resident page(s) and the vehicle index into rolling.json."""
    old = json.load(open(f'{A}/rolling.json')) if os.path.exists(f'{A}/rolling.json') else {}
    for nm in old.get('shared', []):
        for ext in ('json', 'webp'):
            p = f'{A}/{nm}.{ext}'
            if os.path.exists(p):
                if backup: shutil.move(p, f'{backup}/{nm}.{ext}')
                else: os.remove(p)
    pages = pack(frames)
    names = ['rolling'] + [f'rolling-shared-{i + 2}' for i in range(len(pages) - 1)]
    for nm, (W, H, placed, canon) in zip(names, pages):
        sheet = np.zeros((H, W, 4), np.uint8); table = {}
        for k, x, y, img, ax, ay in placed:
            h, w = img.shape[:2]; sheet[y:y + h, x:x + w] = img
            table[k] = {'x': x, 'y': y, 'w': w, 'h': h, 'ax': ax, 'ay': ay}
        here = set(table)
        for a, c in canon.items():
            if a != c and c in here: table[a] = dict(table[c])
        save_page(sheet, f'{A}/{nm}.webp')
        pj = {'resolution': 2, 'partial': True, 'frames': dict(sorted(table.items())), 'format': 'webp'}
        if nm == 'rolling':
            pj['vehicles'] = dict(sorted(vehicles.items()))
            if len(names) > 1: pj['shared'] = names[1:]
        json.dump(pj, open(f'{A}/{nm}.json', 'w'))
    return names


def replace_vehicle(A, ids, stem, frames, backup):
    """Install one vehicle's frames {key: (img, ax, ay)} (untrimmed is fine) into the per-vehicle layout."""
    frames = {k: t for k, t in ((k, trim(*v)) for k, v in frames.items()) if t is not None}
    root, res = read_root(A)
    vehicles = dict(root.get('vehicles', {}))
    # the vehicle's window-light pages (`rolling-<stem>-lit-<k>`, tools/lit_pack.py) are not made here: they stay as they are
    old = vehicles.pop(stem, [])
    lit = [nm for nm in old if '-lit-' in nm]
    for nm in old:
        if nm in lit: continue
        for ext in ('json', 'png', 'webp'):
            p = f'{A}/{nm}.{ext}'
            if os.path.exists(p): shutil.move(p, f'{backup}/{nm}.{ext}')
    for nm in os.listdir(A):         # stray pages of this stem from an earlier run
        if nm.startswith(f'rolling-{stem}-') and '-lit-' not in nm and nm.rsplit('.', 1)[0].rsplit('-', 1)[-1].isdigit():
            shutil.move(f'{A}/{nm}', f'{backup}/{nm}')
    vehicles[stem] = write_pages(A, f'rolling-{stem}', frames) + lit
    for k in [k for k in res if split_key(k, ids)[0] == stem]: del res[k]
    for k, v in frames.items():
        if is_preview(k, ids): res[k] = v
    for ext in ('json', 'webp'):
        if not os.path.exists(f'{backup}/rolling.{ext}.orig'): shutil.copy(f'{A}/rolling.{ext}', f'{backup}/rolling.{ext}.orig')
    write_root(A, res, vehicles, backup)
    return vehicles[stem]
