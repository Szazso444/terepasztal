"""What lies on the shore beside a harbour (render.py), modelled in code and drawn in four rotations.

    python yard.py --out assets/source/harbour-2026-12-22/yard [--only slip,pots] [--samples 48]

Needs the `bpy` package (Blender 5). Writes <piece>-r<k>.png and yard.json with every picture's size
and its anchor, the piece's middle on the ground. A picture holds the piece and its shadow on the
ground. One unit is one tile, x runs along the shore and y out to the water, as render.py has it.

slip      a timber slipway with a rowing boat on its cradle and a winch; it runs into the water at +y
upturned  a boat keel up on trestles, its planks half painted
pots      lobster pots, fish boxes, a net and its floats, an anchor
beached   a rowing boat pulled up on the sand, on its bilge, on a rope to a stake; it lies across
          the screen at every turn
"""
import argparse
import importlib.util
import json
import math
import os
import sys

import bpy  # noqa: F401  (brings mathutils)
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('harbour', os.path.join(HERE, 'render.py'))
harbour = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harbour)
boats, Kit, TEXELS = harbour.boats, harbour.Kit, harbour.TEXELS
OAK, OAK_D, ROPE, IRON, WOOD = harbour.OAK, harbour.OAK_D, harbour.ROPE, harbour.IRON, harbour.WOOD
SHADE = np.array([38, 40, 34]) / 255, 0.40


def moved(k, since, m):
    """Puts everything added since `since` where the matrix `m` says."""
    k.parts[since:] = [(c, [tuple(m @ Vector(v)) for v in verts], faces) for c, verts, faces in k.parts[since:]]


def rowboat(k, hull='e4dcc8', band='b23a2b', oars=True, length=0.56):
    """A rowing boat with its bow toward +x and its keel's middle at the origin."""
    b = boats.Boat()
    b.hull(length, 0.23, 0.1, [(0.22, band), (0.56, hull), (0.22, band)], 'c79a62', ('6b4a2e', '9a6d42'), 0.034, fore=2.2, aft=6, rise=0.42, stern=0.6)
    for x in (-0.15, 0.0, 0.14):
        half = b.half(x) * 0.96
        b.box('c08f58', x, 0, 0.068, 0.045, 2 * half - 0.02, 0.011)
    if oars:
        for s in (-1, 1):
            b.rod('d2a46a', (-0.2, s * 0.03, 0.09), (0.17, s * 0.062, 0.094), 0.0065, n=6)
            b.box('d2a46a', 0.19, s * 0.064, 0.089, 0.075, 0.028, 0.008)
    b.rod(ROPE, (0.2, 0, 0.08), (0.255, 0, 0.13), 0.02, 0.008, 8)
    k.parts += b.parts


def slip():
    k = Kit(21)
    lo, hi, za, zb = -0.6, 0.62, 0.085, -0.055
    z = lambda y: za + (zb - za) * (y - lo) / (hi - lo)
    # a bed of stones, two long timbers on sleepers, their feet green
    for i in range(26):
        y = lo + (hi - lo) * (i + 0.5) / 26
        for s in (-1, 1):
            r = 0.028 + 0.022 * float(k.rng.random())
            if z(y) > -0.04:
                k.ball(k.pick(['9b9482', '867f70', 'aba48f']), s * (0.2 + 0.04 * float(k.rng.random())), y, max(0.0, z(y) - 0.03), r, 0.6, 8)
    n = 13
    for i in range(n):
        y = lo + (hi - lo) * (i + 0.5) / n
        c = k.pick(['8c6540', '7d5937', '987049']) if z(y) > 0.012 else k.pick(['54603a', '4a5534'])
        since = len(k.parts)
        k.box(c, 0, 0, -0.018, 0.36, 0.05, 0.026)
        moved(k, since, Matrix.Translation((0, y, z(y))) @ Matrix.Rotation(math.atan2(zb - za, hi - lo), 4, 'X'))
    tilt = math.atan2(zb - za, hi - lo)
    for s in (-1, 1):
        for a, b, c in ((lo, 0.12, 'b98f5e'), (0.12, 0.3, '7c6a42'), (0.3, hi, '58663c')):
            k.rod(c, (s * 0.1, a, z(a) + 0.016), (s * 0.1, b, z(b) + 0.016), 0.0155, n=6)
    # the boat on its cradle, bow up the slip
    at = Matrix.Translation((0, -0.12, z(-0.12) + 0.03)) @ Matrix.Rotation(tilt, 4, 'X')
    since = len(k.parts)
    for y in (-0.17, 0.13):
        k.box(OAK_D, 0, y, 0, 0.25, 0.035, 0.026)
        for s in (-1, 1):
            k.box(OAK, s * 0.108, y, 0.02, 0.03, 0.035, 0.06)
    moved(k, since, at)
    since = len(k.parts)
    rowboat(k, 'e4dcc8', '2f6f86')
    moved(k, since, at @ Matrix.Translation((0, -0.01, 0.024)) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'))
    # the winch at the top and its rope
    for s in (-1, 1):
        k.box(OAK, s * 0.09, lo - 0.05, 0.0, 0.03, 0.05, 0.19)
    k.rod(OAK_D, (-0.13, lo - 0.05, 0.14), (0.13, lo - 0.05, 0.14), 0.013, n=8)
    k.rod(ROPE, (-0.05, lo - 0.05, 0.14), (0.05, lo - 0.05, 0.14), 0.027, n=10)
    k.rod(IRON, (0.14, lo - 0.05, 0.14), (0.14, lo - 0.02, 0.2), 0.006, n=6)
    k.rod(ROPE, (0, lo - 0.03, 0.16), (0, -0.41, 0.17), 0.0045, n=5)
    return k


def upturned():
    k = Kit(22)
    for x in (-0.17, 0.17):
        for s in (-1, 1):
            k.rod(OAK, (x - 0.02, s * 0.1, 0), (x, s * 0.08, 0.13), 0.011, n=6)
            k.rod(OAK, (x + 0.02, s * 0.1, 0), (x, s * 0.08, 0.13), 0.011, n=6)
        k.rod(OAK_D, (x, -0.13, 0.13), (x, 0.13, 0.13), 0.013, n=6)
    since = len(k.parts)
    b = boats.Boat()
    b.hull(0.6, 0.25, 0.105, [(0.45, 'b9824e'), (0.3, '3d7d92'), (0.25, 'e4dcc8')], 'c79a62', ('6b4a2e', '9a6d42'), 0.034, fore=2.2, aft=6, rise=0.35, stern=0.6)
    # the bottom, closed, with a keel along it
    ring = [(x, b.half(x) * 0.8) for x in np.linspace(-0.3, 0.27, 12)]
    b.part('a8743f', [(x, y, -0.013) for x, y in ring] + [(x, -y, -0.013) for x, y in ring[::-1]], [tuple(range(2 * len(ring)))])
    b.box('7a5230', -0.01, 0, -0.034, 0.52, 0.018, 0.024)
    k.parts += b.parts
    moved(k, since, Matrix.Translation((0, 0, 0.255)) @ Matrix.Rotation(math.pi, 4, 'X'))
    # paint pots, a brush, a plank
    for x, y, c in ((0.33, 0.14, '3d7d92'), (0.27, 0.2, 'e4dcc8')):
        k.rod('8e9599', (x, y, 0), (x, y, 0.045), 0.024, n=10)
        k.rod(c, (x, y, 0.045), (x, y, 0.048), 0.02, n=10)
    k.box('b98f5e', -0.02, 0.24, 0, 0.42, 0.045, 0.012)
    k.box('a57a4a', -0.06, 0.285, 0, 0.36, 0.04, 0.012)
    return k


def pots():
    k = Kit(23)
    for x, y, z in ((-0.2, -0.06, 0), (-0.2, 0.06, 0), (-0.2, 0.0, 0.062), (-0.05, -0.12, 0)):
        harbour.pot(k, x, y, z, 0.05)
    k.crate(0.12, -0.12, 0, 0.11)
    k.crate(0.235, -0.1, 0, 0.1)
    k.crate(0.17, -0.12, 0.088, 0.1)
    k.barrel(0.3, 0.03, 0, 0.044, 0.11)
    # a net in a heap with its floats
    since = len(k.parts)
    for i in range(22):
        a, r = i * 2.4, 0.11 * math.sqrt(i / 22)
        k.ball('7f8b60', 0.05 + r * math.cos(a) * 1.2, 0.1 + r * math.sin(a) * 0.8, 0.012 + 0.03 * (1 - i / 22), 0.036, 0.75, 8)
    k.join(since)
    for i in range(8):
        a = i * 0.8
        k.ball(['d9772f', 'e6d3a8', 'c4402f'][i % 3], 0.05 + 0.115 * math.cos(a), 0.1 + 0.075 * math.sin(a), 0.04 + 0.008 * (i % 2), 0.017, 0.9, 8)
    # an anchor laid against the pots
    k.rod(IRON, (-0.28, 0.17, 0.016), (-0.09, 0.2, 0.024), 0.0105, n=6)
    k.rod(IRON, (-0.255, 0.115, 0.02), (-0.27, 0.225, 0.02), 0.008, n=6)
    arc = [(-0.09 - 0.055 * (1 - math.cos(t)), 0.2 + 0.075 * math.sin(t), 0.022) for t in np.linspace(-1.35, 1.35, 9)]
    since = len(k.parts)
    for p, q in zip(arc, arc[1:]):
        k.rod(IRON, p, q, 0.0105, n=6)
    k.join(since)
    k.coil(0.27, 0.17, 0, 0.05, 4)
    return k


def beached(rot=0):
    """Pulled up the sand sideways to the camera at every turn: it leans on its bilge."""
    k = Kit(24)
    since = len(k.parts)
    rowboat(k, 'e9e1cd', 'b23a2b', length=0.62)
    # the hull's long axis lies across the screen, whichever way the shore runs
    way = ACROSS + math.pi / 2 * rot
    turn = Matrix.Rotation(way, 4, 'Z')
    moved(k, since, turn @ Matrix.Translation((0, 0, 0.002)) @ Matrix.Rotation(-0.2, 4, 'X'))
    c, s = math.cos(way), math.sin(way)
    at = lambda x, y, z: (x * c - y * s, x * s + y * c, z)
    # a stake at the bow, its rope, and a roller left behind the stern
    k.rod(OAK, at(0.44, 0.07, 0), at(0.45, 0.07, 0.11), 0.016, 0.013, 8)
    line = [Vector(at(0.27, 0.0, 0.12)).lerp(Vector(at(0.44, 0.07, 0.08)), t) - Vector((0, 0, 0.04 * math.sin(math.pi * t))) for t in np.linspace(0, 1, 6)]
    since = len(k.parts)
    for p, q in zip(line, line[1:]):
        k.rod(ROPE, tuple(p), tuple(q), 0.0055, n=5)
    k.join(since)
    k.rod('b98f5e', at(-0.42, -0.1, 0.018), at(-0.40, 0.12, 0.018), 0.018, n=8)
    return k


#: the beached boat's long axis on the screen: a little up to the right
ACROSS = math.pi / 4 + 0.22
YARD = {'slip': slip, 'upturned': upturned, 'pots': pots, 'beached': beached}


def shadow(kit, rot, h, w, ax, ay):
    """How dark the ground is in a picture of the kit turned to `rot`: its parts laid along the sun."""
    sun = boats.SUN
    # the sun stands still and the piece turns under it
    turn = Matrix.Rotation(-math.pi / 2 * rot, 3, 'Z')
    over = 2
    a = np.zeros((h * over, w * over), bool)
    ys, xs = np.mgrid[0 : h * over, 0 : w * over]
    for _, verts, faces in kit.parts:
        flat = []
        for v in verts:
            p = turn @ Vector(v)
            t = max(p.z, 0) / sun.z
            x, y = p.x - sun.x * t, p.y - sun.y * t
            flat.append((((x + y) * 32 * TEXELS + ax) * over, ((x - y) * 16 * TEXELS + ay) * over))
        for f in faces:
            q = np.array([flat[i] for i in f])
            x0, y0 = np.floor(q.min(0)).astype(int)
            x1, y1 = np.ceil(q.max(0)).astype(int) + 1
            x0, y0 = max(x0, 0), max(y0, 0)
            if x1 <= x0 or y1 <= y0:
                continue
            gx, gy = xs[y0:y1, x0:x1] + 0.5, ys[y0:y1, x0:x1] + 0.5
            s = [(q[(i + 1) % len(q)] - q[i]) for i in range(len(q))]
            c = np.stack([d[0] * (gy - q[i][1]) - d[1] * (gx - q[i][0]) for i, d in enumerate(s)])
            a[y0:y1, x0:x1] |= (c >= -1).all(0) | (c <= 1).all(0)
    a[:4] = a[-4:] = a[:, :4] = a[:, -4:] = False
    d = a.reshape(h, over, w, over).mean((1, 3))
    for _ in range(2):  # a soft edge
        d = (d + np.roll(d, 1, 0) + np.roll(d, -1, 0) + np.roll(d, 1, 1) + np.roll(d, -1, 1)) / 5
    return d


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--only', default=','.join(YARD))
    p.add_argument('--samples', type=int, default=48)
    o = p.parse_args(sys.argv[1:])
    os.makedirs(o.out, exist_ok=True)
    tmp, listed = os.path.join(o.out, '.shot.png'), os.path.join(o.out, 'yard.json')
    meta = {}
    if os.path.exists(listed):
        with open(listed) as f:
            meta = json.load(f)
    for name in o.only.split(','):
        for r in range(4):
            kit = beached(r) if name == 'beached' else YARD[name]()
            (a,), ax, ay, _ = harbour.shoot(kit, [r], o.samples, tmp)
            h, w = a.shape[:2]
            tone, most = SHADE
            dark = shadow(kit, r, h, w, ax, ay) * most
            if name == 'beached':  # the furrow its keel has drawn up from the water, and the hull's own dark foot
                ys, xs = np.mgrid[0:h, 0:w].astype(float)
                sx, sy = (xs - ax) / TEXELS / 32, (ys - ay) / TEXELS / 16
                u, v = (sx + sy) / 2, (sx - sy) / 2
                along = u * math.cos(ACROSS) + v * math.sin(ACROSS)
                off = np.abs(v * math.cos(ACROSS) - u * math.sin(ACROSS) + 0.012 * np.sin(along * 21))
                dark = np.maximum(dark, 0.30 * np.clip(1 - off / 0.045, 0, 1) * np.clip((along + 0.62) / 0.25, 0, 1) * (along < 0))
                dark = np.maximum(dark, 0.5 * np.clip(1.25 - np.hypot(along / 0.30, off / 0.10), 0, 1))
            if name == 'slip':  # none on the water its foot lies in
                ys, xs = np.mgrid[0:h, 0:w].astype(float)
                sx, sy = (xs - ax) / TEXELS / 32, (ys - ay) / TEXELS / 16
                x, y = (sx + sy) / 2, (sx - sy) / 2
                for _ in range(r):
                    x, y = -y, x
                dark = dark * np.clip((0.2 - y) / 0.12, 0, 1)
                # what lies below the water's line sinks into its colour
                sunk = np.clip((y - 0.15) / 0.42, 0, 1)[..., None]
                a[..., :3] += (np.array([52, 128, 128]) / 255 - a[..., :3]) * (0.25 + 0.5 * sunk) * (sunk > 0)
                a[..., 3:4] *= 1 - 0.85 * sunk
            top, under = a[..., 3:4], dark[..., None]
            all_ = top + under * (1 - top)
            rgb = a[..., :3] * top + tone * under * (1 - top)
            out = np.concatenate([np.where(all_ > 0, rgb / np.maximum(all_, 1e-6), 0), all_], -1)
            out[..., 3] = np.where(out[..., 3] > 0.03, out[..., 3], 0)
            out, x, y = harbour.trim(out, ax, ay)
            boats.save(os.path.join(o.out, f'{name}-r{r}.png'), out)
            meta[f'{name}-r{r}'] = {'w': out.shape[1], 'h': out.shape[0], 'ax': x, 'ay': y}
            print(name, r, meta[f'{name}-r{r}'], flush=True)
    with open(listed, 'w') as f:
        json.dump({k: meta[k] for k in sorted(meta)}, f, indent=2)
        f.write('\n')
    if os.path.exists(tmp):
        os.remove(tmp)


if __name__ == '__main__':
    main()
