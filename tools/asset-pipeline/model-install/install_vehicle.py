"""install_vehicle.py <game worktree> <id> [<id> ...]   (GAME_FACINGS=192, MODELS3D=<the models3d folder>)
Installs a normalised model (models3d/<id>: parts.json + game_raw/) into the game's .webp rolling atlas WITHOUT touching
public/assets/rolling.webp (the big resident sheet): every frame is packed once, from the lossless game_raw PNGs, into
  - the vehicle's own pages  rolling-<kind>_<id>-<k>.webp/.json
  - the small resident page  rolling-shared-2.webp/.json  holding the preview frames (facings 0, 3, 24, wheel phase 0) of
    every vehicle installed with this tool; it is rebuilt from lossless frame stores (models3d/_resident/<stem>.pkl,
    written here), never from the lossy page.
rolling.json gets the vehicle's index entry (and "shared": ["rolling-shared-2"]); locoFit.json / gear.json get the
vehicle's row spliced in as text (existing rows and the file's line endings are left exactly as they are)."""
import sys, os, json, shutil, time, pickle, re
H = os.environ.get('MODELS3D', '').replace('\\', '/').rstrip('/')
if not H: raise SystemExit('set MODELS3D to the models3d folder: the one that holds <id>/parts.json, <id>/game_raw and tools/install.py')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(1, H + '/tools')
import numpy as np
from PIL import Image
import rm_rig
import rolling_pack_webp as rp

game, ids = sys.argv[1], sys.argv[2:]
NF = int(os.environ.get('GAME_FACINGS', '192'))
A = f'{game}/public/assets'
STORE = f'{H}/_resident'; os.makedirs(STORE, exist_ok=True)
SHARED = 'rolling-shared-2'
bk = f'{HERE}/backup-{time.strftime("%Y%m%d-%H%M%S")}'; os.makedirs(bk)
TOL = 2
src = open(H + '/tools/install.py').read()
exec('def small(path):' + src.split('def small(path):')[1].split('for lid in ids:')[0], globals())   # small() and wheel_layer(), unchanged

_wagons = {w['id'] for w in json.load(open(f'{game}/src/data/wagons.json', encoding='utf-8'))}
_locos = {d['id'] for d in json.load(open(f'{game}/src/data/locomotives.json', encoding='utf-8'))}
ids_all = rp.vehicle_ids(game)
rootp = f'{A}/rolling.json'
root = json.load(open(rootp)); rawroot = open(rootp, 'rb').read()
vehicles = root['vehicles']
newfit, newgear = {}, {}
for lid in ids:
    P_ = json.load(open(f'{H}/{lid}/parts.json')); kind = P_.get('kind', 'loco')
    if kind == 'wagon' and lid not in _wagons: raise SystemExit(f'{lid}: not a wagon id')
    if kind == 'loco' and lid not in _locos: raise SystemExit(f'{lid}: not a loco id')
    raw = f'{H}/{lid}/game_raw'
    split = all(os.path.exists(f'{raw}/{kind}_{lid}_{L_["name"]}_w0_f0.png') for L_ in rm_rig.rig(P_, NF)['layers'])
    gr = rm_rig.rig(P_, NF, split=split)
    frames, body = {}, {}
    for L_ in gr['layers']:
        for f in range(NF):
            for k in range(L_['phases']):
                a = small(f'{raw}/{kind}_{lid}_{L_["name"]}_w{k}_f{f}.png')
                if 'over' in L_:
                    a = wheel_layer(a, body[(L_['over'], f)])
                    frames[f'rolling/{kind}_{lid}_{L_["name"]}_w{k}_f{f}'] = (a, 225, 165); continue
                if L_['phases'] == 1: body[(L_['name'], f)] = a
                nm = ([f'{kind}_{lid}_{L_["name"]}_w{k}_f{f}'] if L_['phases'] > 1 else []) + ([f'{kind}_{lid}_{L_["name"]}_f{f}'] if k == 0 else [])
                for n_ in nm: frames[f'rolling/{n_}'] = (a, 225, 165)
    stem = f'{kind}_{lid}'
    frames = {k: t for k, t in ((k, rp.trim(*v)) for k, v in frames.items()) if t is not None}
    old = vehicles.pop(stem, [])
    lit = [n for n in old if '-lit-' in n]
    for n in old:
        if n in lit: continue
        for ext in ('json', 'png', 'webp'):
            if os.path.exists(f'{A}/{n}.{ext}'): shutil.move(f'{A}/{n}.{ext}', f'{bk}/{n}.{ext}')
    vehicles[stem] = rp.write_pages(A, f'rolling-{stem}', frames) + lit
    prev = {k: v for k, v in frames.items() if rp.is_preview(k, ids_all)}
    pickle.dump(prev, open(f'{STORE}/{stem}.pkl', 'wb'))
    newfit[lid] = rm_rig.with_lights(lid, dict(gr['fit'], spriteFacings=NF), gr['gear']); newgear[lid] = gr['gear']
    print(lid, 'split' if split else 'integrated', len(frames), 'frames,', len(prev), 'preview, pages', vehicles[stem])

# the shared resident page: all stored previews
shared = {}
for fn in sorted(os.listdir(STORE)):
    if fn.endswith('.pkl'): shared.update(pickle.load(open(f'{STORE}/{fn}', 'rb')))
pages = rp.pack(shared)
assert len(pages) == 1, 'shared preview page overflows one page'
W, Hh, placed, canon = pages[0]
sheet = np.zeros((Hh, W, 4), np.uint8); table = {}
for k, x, y, img, ax, ay in placed:
    h, w = img.shape[:2]; sheet[y:y + h, x:x + w] = img; table[k] = {'x': x, 'y': y, 'w': w, 'h': h, 'ax': ax, 'ay': ay}
for a, c in canon.items():
    if a != c and c in table: table[a] = dict(table[c])
for ext in ('json', 'webp'):
    if os.path.exists(f'{A}/{SHARED}.{ext}'): shutil.copy(f'{A}/{SHARED}.{ext}', f'{bk}/{SHARED}.{ext}')
Image.fromarray(sheet, 'RGBA').save(f'{A}/{SHARED}.webp', 'WEBP', quality=88, alpha_quality=100, method=4)
json.dump({'resolution': 2, 'partial': True, 'frames': dict(sorted(table.items())), 'format': 'webp'}, open(f'{A}/{SHARED}.json', 'w'), separators=(',', ':'))
root['vehicles'] = dict(sorted(vehicles.items()))
if SHARED not in root.get('shared', []): root['shared'] = list(root.get('shared', [])) + [SHARED]
shutil.copy(rootp, f'{bk}/rolling.json.orig')
json.dump(root, open(rootp, 'w'), separators=(',', ':'))


def dump(v, ind=0):
    pad = ' ' * ind
    if isinstance(v, dict):
        if not v: return '{}'
        return '{\n' + ',\n'.join(f'{pad}  {json.dumps(k)}: {dump(x, ind + 2)}' for k, x in v.items()) + f'\n{pad}}}'
    if isinstance(v, list):
        if not v: return '[]'
        if all(isinstance(x, (int, float)) for x in v) or all(isinstance(x, list) and all(isinstance(y, (int, float)) for y in x) for x in v):
            s = '[' + ', '.join(dump(x) for x in v) + ']'
            if len(s) + ind < 70: return s
        return '[\n' + ',\n'.join(f'{pad}  {dump(x, ind + 2)}' for x in v) + f'\n{pad}]'
    return str(int(v)) if isinstance(v, float) and v == int(v) else json.dumps(v)


for f, rows in (('locoFit', newfit), ('gear', newgear)):
    p = f'{game}/src/data/{f}.json'
    raw = open(p, 'rb').read().decode('utf-8'); crlf = '\r\n' in raw; t = raw.replace('\r\n', '\n')
    cur = json.loads(t)
    for lid, row in rows.items():
        txt = f'  {json.dumps(lid)}: {dump(row, 2)}'
        if lid in cur:
            m = re.search(rf'\n  {re.escape(json.dumps(lid))}: ', t)
            i = m.start() + 1
            j = t.find('\n  }', i); j = j + 4          # end of this row's closing brace
            t = t[:i] + txt + t[j:]
        else:
            i = t.rstrip().rfind('}')
            t = t[:i].rstrip() + ',\n' + txt + '\n}' + t[i + 1:]
    json.loads(t)
    open(p, 'wb').write((t.replace('\n', '\r\n') if crlf else t).encode('utf-8'))
print('installed', ids, 'backup', bk)
