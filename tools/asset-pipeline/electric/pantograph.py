"""The moving pantographs of the electric engines, modelled in code: a single arm and a diamond.

    python pantograph.py --out assets/source/pantograph-2026-12-24 [--headings 0,8] [--steps 0,7] [--samples 32] [--part 0/3]

Needs the `bpy` package (Blender 5). Writes a picture for each frame, <kind>/<heading>-<step>.png, and
<kind>.json (one to a part) with their sizes and anchors, the middle of the feet; tools/pantograph-sprites.mjs
packs them. Heading 0 looks along the map's +x, going on towards +y, HEADINGS to a turn. What is the same
from both ends (the diamond, the base) is drawn for half a turn.

Sizes are metres and mirror PANTOGRAPH in src/art/electric.ts. A step is the height of the bow's top
over the feet. The arms start on a frame UP metres over the feet: the one painted on the engine's roof,
or the picture `base`. The bow lies above the arms' top on a short post, so that it reads as a bar of
its own where it falls on the screen in line with the upper arm.
"""
import argparse
import importlib.util
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('electric', os.path.join(HERE, 'render.py'))
electric = importlib.util.module_from_spec(spec)
spec.loader.exec_module(electric)
harbour, boats, Steel = electric.harbour, electric.boats, electric.Steel

HEADINGS = 48
STEPS = [round(0.4 + 0.3 * i, 1) for i in range(8)]
UP = 0.17
POST = 0.26
ARM_D, ARM, BOW, JOINT, CLAY, FRAME = '98a4ad', 'b4bfc4', 'dfe5e5', '6b767d', '8a4a34', '565f66'


def joined(k, *bars):
    since = len(k.parts)
    for b in bars:
        k.bar(*b)
    k.join(since)


def bow(k, x, top):
    """The bar that rides under the wire, across the engine, its horns bent down, on two short posts."""
    z = top - 0.04
    neck = z - POST
    joined(k, *[(ARM, (x, s * 0.05, neck), (x, s * 0.42, z), 0.034, 0.028, 6) for s in (-1, 1)])
    since = len(k.parts)
    bend = [(0.0, 0.0), (0.62, 0.0), (0.76, -0.05), (0.88, -0.17), (0.94, -0.32)]
    for s in (-1, 1):
        for (a, u), (b, v) in zip(bend, bend[1:]):
            k.bar(BOW, (x, s * a, z + u), (x, s * b, z + v), 0.05, 0.05 if b < 0.7 else 0.042, 8)
    k.join(since)
    return neck


def knee_of(p, a, one, two):
    """Where links of these lengths from p and to a meet, on the side away from the engine's front."""
    dx, dz = a[0] - p[0], a[1] - p[1]
    d = max(math.hypot(dx, dz), 1e-3)
    turn = math.acos(max(-1, min(1, (one * one + d * d - two * two) / (2 * one * d))))
    at = math.atan2(dz, dx) + turn
    return p[0] + one * math.cos(at), p[1] + one * math.sin(at)


def arm(top):
    k = Steel(41)
    foot, z0 = 0.45, UP + 0.08
    neck = top - 0.04 - POST
    # up, the top is right over the feet's middle; low, as far forward as lets the knee lie on the roof
    neck = max(neck, z0)
    for x in np.arange(0, 0.531, 0.01):
        kx, kz = knee_of((foot, z0), (x, neck), 1.2, 1.28)
        if z0 - 0.02 <= kz <= max(neck, z0 + 0.1) and kx < x:
            break
    k.bar(JOINT, (foot, -0.3, z0), (foot, 0.3, z0), 0.055, n=8)
    joined(k, (ARM_D, (foot, 0, z0), (kx, 0, kz), 0.078, 0.058, 8))
    joined(k, *[(ARM, (kx, s * 0.1, kz), (x, s * 0.03, neck), 0.046, 0.034, 6) for s in (-1, 1)])
    k.bar(JOINT, (kx, -0.17, kz), (kx, 0.17, kz), 0.065, n=8)
    bow(k, x, top)
    return k


def diamond(top):
    k = Steel(42)
    z0 = UP + 0.06
    neck = top - 0.04 - POST
    tall = max(neck - z0, 0.02)
    out = math.sqrt(max(1.15 ** 2 - (0.62 * tall) ** 2, 0.86 ** 2))
    kz = z0 + 0.38 * tall
    for s in (-1, 1):
        k.bar(JOINT, (s * 0.3, -0.36, z0), (s * 0.3, 0.36, z0), 0.045, n=8)
    for s in (1, -1):
        joined(k, (ARM_D, (s * 0.3, 0, z0), (s * out, 0, kz), 0.066, 0.05, 8))
        joined(k, (ARM, (s * out, 0, kz), (s * 0.05, 0, neck), 0.046, 0.036, 8))
        k.bar(JOINT, (s * out, -0.2, kz), (s * out, 0.2, kz), 0.05, n=8)
    bow(k, 0, top)
    return k


def base(_):
    k = Steel(43)
    for x in (-0.5, 0.5):
        for y in (-0.36, 0.36):
            k.bar(CLAY, (x, y, 0), (x, y, UP - 0.02), 0.085, 0.06, 8)
    since = len(k.parts)
    for y in (-0.36, 0.36):
        k.bar(FRAME, (-0.62, y, UP), (0.62, y, UP), 0.05, n=6)
    for x in (-0.5, 0.5):
        k.bar(FRAME, (x, -0.36, UP), (x, 0.36, UP), 0.05, n=6)
    k.join(since)
    return k


KINDS = {'arm': (arm, STEPS, HEADINGS), 'diamond': (diamond, STEPS, HEADINGS // 2), 'base': (base, [0], HEADINGS // 2)}


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--only', default=','.join(KINDS))
    p.add_argument('--headings', default='')
    p.add_argument('--steps', default='')
    p.add_argument('--samples', type=int, default=32)
    p.add_argument('--part', default='0/1', help='i/n: every n-th step of each kind, from the i-th')
    o = p.parse_args(sys.argv[1:])
    mine, parts = map(int, o.part.split('/'))
    tmp = os.path.join(o.out, f'.shot{mine}.png')
    for kind in o.only.split(','):
        make, steps, turns = KINDS[kind]
        os.makedirs(os.path.join(o.out, kind), exist_ok=True)
        heads = [int(h) for h in o.headings.split(',') if h] or list(range(turns))
        for i, top in enumerate(steps):
            if i % parts != mine or (o.steps and str(i) not in o.steps.split(',')):
                continue
            # a quarter turn is 1 for shoot, and goes from the map's +x towards +y
            pictures, ax, ay, _ = harbour.shoot(make(top), [h * 4 / HEADINGS for h in heads], o.samples, tmp)
            for h, a in zip(heads, pictures):
                cut, x, y = harbour.trim(a, ax, ay)
                stem = f'{h}-{i}' if len(steps) > 1 else f'{h}'
                boats.save(os.path.join(o.out, kind, f'{stem}.png'), cut)
                with open(os.path.join(o.out, kind, f'{stem}.json'), 'w') as f:
                    json.dump({'ax': x, 'ay': y}, f)
            print(kind, i, top, flush=True)
    if os.path.exists(tmp):
        os.remove(tmp)


if __name__ == '__main__':
    main()
