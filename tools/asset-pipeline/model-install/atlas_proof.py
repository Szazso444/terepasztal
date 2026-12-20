# atlas_proof.py <game> <base ref>: every frame of every OTHER vehicle's pages (resident sheet + all vehicle pages) decodes to the same pixels as at <base ref>
import sys, json, subprocess, io, hashlib
from PIL import Image
import numpy as np
game, ref = sys.argv[1], sys.argv[2]; A = 'public/assets/'
def git(path): return subprocess.run(['git', '-C', game, 'show', f'{ref}:{path}'], capture_output=True, check=True).stdout
def cur(path): return open(f'{game}/{path}', 'rb').read()
bytes_same = hashlib.sha256(git(A + 'rolling.webp')).hexdigest() == hashlib.sha256(cur(A + 'rolling.webp')).hexdigest()
print('rolling.webp byte-identical:', bytes_same)
oldroot = json.loads(git(A + 'rolling.json')); newroot = json.loads(cur(A + 'rolling.json'))
pages = ['rolling'] + [f'rolling-{s}' if False else p for v in oldroot['vehicles'].values() for p in v]
n = 0; bad = 0; pagesame = 0
for pg in pages:
    try: jo, wo = json.loads(git(A + pg + '.json')), git(A + pg + '.webp')
    except Exception: continue
    jn, wn = json.loads(cur(A + pg + '.json')), cur(A + pg + '.webp')
    if wo == wn and jo == jn: pagesame += 1
    io_ = np.asarray(Image.open(io.BytesIO(wo)).convert('RGBA')); in_ = np.asarray(Image.open(io.BytesIO(wn)).convert('RGBA'))
    for k, f in jo['frames'].items():
        g = jn['frames'][k]
        a = io_[f['y']:f['y'] + f['h'], f['x']:f['x'] + f['w']]; b = in_[g['y']:g['y'] + g['h'], g['x']:g['x'] + g['w']]
        n += 1
        if a.shape != b.shape or not (a == b).all() or (f['ax'], f['ay']) != (g['ax'], g['ay']): bad += 1
print(f'pages checked {len(pages)}, byte-identical pages {pagesame}, frames compared {n}, different {bad}')
others = {k: v for k, v in newroot['vehicles'].items() if oldroot['vehicles'].get(k) != v}
print('vehicle index entries that differ from', ref + ':', list(others))
