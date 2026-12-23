"""The harbour (src/sim/harbour.ts), modelled in code and drawn in its four rotations.

    python render.py --out assets/source/harbour-2026-12-22 [--rots 0,2] [--samples 48]

Needs the `bpy` package (Blender 5). Writes, for each rotation r0 to r3:
- harbour-r<k>.png: the house on its quay, one frame of the `structures` atlas;
- jetty-r<k>-<n>.png: the jetty in SEGMENTS pieces from the quay outward, each a frame of its own so
  that a boat beside it sorts before or behind the right one;
- load-r<k>.png: the crate on the crane;
- lit-r<k>-house.png, lit-r<k>-<n>.png: the light of the lanterns and the sky on the house and on
  each piece of the jetty at night, to be added over them;
- water-r<k>.png: the shade and the light rim on the water round the quay and the piles;
and harbour.json with every picture's size and anchor, the middle of the footprint on the ground,
and in `glass` where its window panes show, as shares of the picture: [x, y, width, height].
`--only jetty` draws that alone. What lies on the shore beside the house is in yard.py.

One unit is one tile, x runs along the house and y out to the water. The frame, the camera, the light
and the contours are the boats' (../boats/render.py).
"""
import argparse
import importlib.util
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('boats', os.path.join(HERE, '..', 'boats', 'render.py'))
boats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(boats)
TEXELS, OVER, TILE = boats.TEXELS, boats.OVER, boats.TILE

SEGMENTS = 4
#: the quay's edge over the water, the deck's near and far end and half its width
QUAY, DECK_FROM, DECK_TO, DECK_HALF = 0.78, 0.78, 2.44, 0.17
#: height of the quay and of the deck over the water
TOP = 0.075

BRICK = ['b0583a', 'a54f34', 'b9653f', '9a4a33', 'ad5d42', 'a8553a']
MORTAR, CREAM, CREAM_D = 'c9a986', 'e6d3a8', 'c9b283'
SLATE = ['4d5c74', '56667f', '465369', '5f6f88', '51607a', '6a7487']
STONE = ['cdbb94', 'c2af87', 'd6c6a1', 'b9a67f', 'cbb78c']
BOARD = ['efe6cf', 'e6dcc3', 'eae0c8']
GREEN, GREEN_D, IRON = '2f6048', '244a39', '3a3d45'
WOOD = ['a8794a', '9a6c40', 'b38654', '8f6239', 'a27346']
OAK, OAK_D, ROPE = '7a5433', '5d3f27', 'c4a870'
GLASS, RED, WHITE = '3d5a70', 'b8412f', 'efe9da'


class Kit(boats.Boat):
    """A Boat whose parts can carry a colour for every face."""

    def __init__(self, seed=3):
        super().__init__()
        self.rng = np.random.default_rng(seed)

    def pick(self, tones):
        return tones[int(self.rng.integers(len(tones)))]

    def slab(self, color, x0, x1, y0, y1, z0, z1):
        self.box(color, (x0 + x1) / 2, (y0 + y1) / 2, z0, x1 - x0, y1 - y0, z1 - z0)

    def grid(self, tones, at, u, v, w, h, du, dv, gap=0.004, stagger=0.5, lift=0.003, skip=None):
        """A wall of `du` x `dv` stones on the plane from `at` along `u` and `v`, one part."""
        at, u, v = Vector(at), Vector(u).normalized(), Vector(v).normalized()
        n = u.cross(v) * lift
        verts, faces, colors = [], [], []
        rows = max(1, round(h / dv))
        dv = h / rows
        for r in range(rows):
            x = -du * stagger * (r % 2)
            while x < w - 1e-6:
                a, b = max(0, x), min(w, x + du)
                x += du
                lo, hi = r * dv + gap / 2, (r + 1) * dv - gap / 2
                if b - a < gap * 2 or (skip and skip((a + b) / 2, (lo + hi) / 2)):
                    continue
                i = len(verts)
                verts += [
                    tuple(at + u * p + v * q + n)
                    for p, q in ((a + gap / 2, lo), (b - gap / 2, lo), (b - gap / 2, hi), (a + gap / 2, hi))
                ]
                faces.append((i, i + 1, i + 2, i + 3))
                colors.append(self.pick(tones))
        self.part(colors, verts, faces)

    def wall(self, tones, x0, x1, y0, y1, z0, z1, du=0.082, dv=0.036, back=MORTAR):
        """The four sides of a block, laid in courses over its joints."""
        self.slab(back, x0, x1, y0, y1, z0, z1)
        h = z1 - z0
        since = len(self.parts)
        self.grid(tones, (x0, y0, z0), (1, 0, 0), (0, 0, 1), x1 - x0, h, du, dv)
        self.grid(tones, (x1, y0, z0), (0, 1, 0), (0, 0, 1), y1 - y0, h, du, dv)
        self.grid(tones, (x1, y1, z0), (-1, 0, 0), (0, 0, 1), x1 - x0, h, du, dv)
        self.grid(tones, (x0, y1, z0), (0, -1, 0), (0, 0, 1), y1 - y0, h, du, dv)
        return since

    def quoins(self, x0, x1, y0, y1, z0, z1, s=0.05):
        for cx, sx in ((x0, -1), (x1, 1)):
            for cy, sy in ((y0, -1), (y1, 1)):
                n = max(2, round((z1 - z0) / 0.066))
                step = (z1 - z0) / n
                for k in range(n):
                    a, b = (s * 1.5, s) if k % 2 else (s, s * 1.5)
                    self.box(
                        self.pick([CREAM, CREAM_D, 'dcc898']),
                        cx - sx * (a / 2 - 0.009), cy - sy * (b / 2 - 0.009), z0 + k * step, a, b, step * 0.94,
                    )

    def slates(self, a, b, c, d, rows, du=0.062):
        """A roof slope: eave a -> b, ridge d -> c, laid in `rows` that each lap the one below."""
        a, b, c, d = map(Vector, (a, b, c, d))
        n = (b - a).cross(d - a).normalized()
        verts, faces, colors = [], [], []
        for r in range(rows):
            lo, hi = r / rows, min(1, (r + 1.12) / rows)
            p, q = a.lerp(d, lo), b.lerp(c, lo)
            s, t = a.lerp(d, hi), b.lerp(c, hi)
            count = max(1, round((q - p).length / du))
            for k in range(count):
                f, g = (k + 0.02) / count, (k + 0.98) / count
                i = len(verts)
                low = n * (0.014 + 0.003 * self.rng.random())
                verts += [tuple(v) for v in (p.lerp(q, f) + low, p.lerp(q, g) + low, s.lerp(t, g) + n * 0.003, s.lerp(t, f) + n * 0.003)]
                faces.append((i, i + 1, i + 2, i + 3))
                colors.append(self.pick(SLATE))
        self.part(colors, verts, faces)

    def gable(self, x0, x1, y0, y1, z, rise, over=0.05, end=0.05):
        """A slate roof with its ridge along x, over walls that end at `z`."""
        mid, half = (y0 + y1) / 2, (y1 - y0) / 2
        drop = rise * over / half
        x0, x1, lo, top = x0 - end, x1 + end, z - drop, z + rise
        ya, yb = y0 - over, y1 + over
        t = 0.024
        self.part(CREAM_D, [(x0, ya, lo), (x1, ya, lo), (x1, mid, top), (x0, mid, top), (x1, yb, lo), (x0, yb, lo),
                            (x0, ya, lo - t), (x1, ya, lo - t), (x1, mid, top - t), (x0, mid, top - t), (x1, yb, lo - t), (x0, yb, lo - t)],
                  [(0, 1, 2, 3), (3, 2, 4, 5), (6, 9, 8, 7), (9, 11, 10, 8), (0, 6, 7, 1), (5, 4, 10, 11),
                   (0, 3, 9, 6), (3, 5, 11, 9), (1, 7, 8, 2), (2, 8, 10, 4)])
        rows = max(3, round(math.hypot(half + over, rise + drop) / 0.052))
        self.slates((x0, ya, lo), (x1, ya, lo), (x1, mid, top), (x0, mid, top), rows)
        self.slates((x1, yb, lo), (x0, yb, lo), (x0, mid, top), (x1, mid, top), rows)
        self.rod('6b7892', (x0 - 0.004, mid, top + 0.012), (x1 + 0.004, mid, top + 0.012), 0.017, n=8)

    def window(self, side, along, z, w, h, at):
        """A framed window in the wall of a block: `side` is x-, x+, y- or y+, `at` that wall's place."""
        s = 1 if side[1] == '+' else -1
        f = 0.018

        def put(color, a, b, za, zb, deep):
            lo, hi = sorted((at, at + s * deep))
            if side[0] == 'y':
                self.slab(color, a, b, lo, hi, za, zb)
            else:
                self.slab(color, lo, hi, a, b, za, zb)

        put(CREAM, along - w / 2 - f, along + w / 2 + f, z - f, z + h + f, 0.012)
        put(GLASS, along - w / 2, along + w / 2, z, z + h, 0.015)
        put(GREEN, along - 0.006, along + 0.006, z, z + h, 0.019)
        put(GREEN, along - w / 2, along + w / 2, z + h * 0.55, z + h * 0.55 + 0.011, 0.019)
        put(CREAM_D, along - w / 2 - 0.028, along + w / 2 + 0.028, z - f - 0.018, z - f, 0.026)

    def door(self, side, along, z, w, h, at, leaves=2, lintel=True):
        s = 1 if side[1] == '+' else -1

        def put(color, a, b, za, zb, deep):
            lo, hi = sorted((at, at + s * deep))
            if side[0] == 'y':
                self.slab(color, a, b, lo, hi, za, zb)
            else:
                self.slab(color, lo, hi, a, b, za, zb)

        put(CREAM, along - w / 2 - 0.022, along + w / 2 + 0.022, z, z + h + 0.03, 0.01)
        each = w / leaves
        for k in range(leaves):
            a = along - w / 2 + k * each
            boards = 4
            for i in range(boards):
                put(GREEN if (i + k) % 2 else '34684f', a + each * i / boards + 0.001, a + each * (i + 1) / boards - 0.001, z, z + h, 0.018)
            for q in (0.12, 0.78):
                put(GREEN_D, a + 0.004, a + each - 0.004, z + h * q, z + h * q + 0.018, 0.024)
        if lintel:
            put(CREAM, along - w / 2 - 0.035, along + w / 2 + 0.035, z + h + 0.012, z + h + 0.05, 0.022)

    def crate(self, x, y, z, s, tones=WOOD):
        since = len(self.parts)
        self.box(self.pick(tones), x, y, z, s, s * 0.86, s * 0.8)
        self.join(since)
        for k in (0.12, 0.62):
            self.box(OAK, x, y, z + s * 0.8 * k, s * 1.04, s * 0.9, s * 0.13)

    def barrel(self, x, y, z, r=0.034, h=0.085, tone='8c5e38'):
        n = 12
        self.rod(tone, (x, y, z), (x, y, z + h / 2), r * 0.86, r, n)
        self.rod(tone, (x, y, z + h / 2), (x, y, z + h), r, r * 0.86, n)
        for k in (0.18, 0.76):
            self.rod(IRON, (x, y, z + h * k), (x, y, z + h * k + 0.009), r * 1.0, r * 1.0, n)

    def coil(self, x, y, z, r=0.045, turns=3):
        since = len(self.parts)
        for k in range(turns):
            for i in range(10):
                a = 2 * math.pi * i / 10
                b = 2 * math.pi * (i + 1) / 10
                rr = r - 0.006 * k
                self.rod(ROPE, (x + rr * math.cos(a), y + rr * math.sin(a), z + 0.008 + 0.014 * k),
                         (x + rr * math.cos(b), y + rr * math.sin(b), z + 0.008 + 0.014 * k), 0.0085, n=6)
        self.join(since)

    def bollard(self, x, y, z):
        self.rod(IRON, (x, y, z), (x, y, z + 0.055), 0.021, 0.017, 10)
        self.ball(IRON, x, y, z + 0.06, 0.026, 0.6, 10)

    def buoy(self, side, along, z, at, r=0.036):
        """A lifebuoy hung on a wall, quartered red and white."""
        s = 1 if side[1] == '+' else -1
        for i in range(16):
            a, b = (2 * math.pi * k / 16 for k in (i, i + 1))
            p, q = ((along + r * math.cos(t), z + r * math.sin(t)) for t in (a, b))
            c = RED if (i // 2) % 2 else WHITE
            off = at + s * 0.018
            if side[0] == 'y':
                self.rod(c, (p[0], off, p[1]), (q[0], off, q[1]), 0.011, n=6)
            else:
                self.rod(c, (off, p[0], p[1]), (off, q[0], q[1]), 0.011, n=6)

    def lantern(self, x, y, z, h):
        self.rod(IRON, (x, y, z), (x, y, z + h), 0.012, 0.008, 8)
        self.box(IRON, x, y, z + h, 0.05, 0.05, 0.008)
        self.box('ffe2a0', x, y, z + h + 0.008, 0.038, 0.038, 0.045)
        self.box(IRON, x, y, z + h + 0.053, 0.056, 0.056, 0.026, 0.3)


def house():
    k = Kit()
    # the quay: wet foot, two courses of blocks, flags and a coping of long stones on the edge
    k.slab('5d6256', -0.985, 0.985, -0.46, QUAY - 0.01, -0.035, 0.012)
    k.wall(STONE, -0.985, 0.985, -0.46, QUAY, 0.0, TOP - 0.018, 0.16, 0.034, 'a08d68')
    k.slab('b3a27c', -0.985, 0.985, -0.46, QUAY, TOP - 0.02, TOP - 0.004)
    k.grid(['c4b48f', 'baa983', 'cdbe9a', 'b3a37d', 'c8b78f'], (-0.985, -0.46, TOP - 0.004), (1, 0, 0), (0, 1, 0),
           1.97, QUAY + 0.46, 0.13, 0.105, 0.006)
    for a, b in ((-0.985, 0.985),):
        n = 9
        for i in range(n):
            x0, x1 = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
            k.slab(k.pick(['ddcda6', 'd3c299', 'e2d4b0']), x0 + 0.002, x1 - 0.002, QUAY - 0.07, QUAY + 0.012, TOP - 0.022, TOP + 0.008)
    for x in (-0.985, 0.985):
        for i in range(5):
            y0 = -0.46 + (QUAY + 0.39) * i / 5
            s = 1 if x > 0 else -1
            lo, hi = sorted((x - s * 0.06, x + s * 0.01))
            k.slab(k.pick(['ddcda6', 'd3c299']), lo, hi, y0 + 0.002, y0 + (QUAY + 0.39) / 5 - 0.002, TOP - 0.022, TOP + 0.006)

    # the fish hall
    x0, x1, y0, y1, z0, z1 = -0.8, 0.36, -0.24, 0.32, TOP, 0.47
    k.wall(BRICK, x0, x1, y0, y1, z0, z1)
    k.slab(CREAM_D, x0 - 0.014, x1 + 0.014, y0 - 0.014, y1 + 0.014, z0, z0 + 0.05)
    k.quoins(x0, x1, y0, y1, z0 + 0.05, z1)
    rise = 0.27
    mid = (y0 + y1) / 2
    for x, s in ((x0, -1), (x1, 1)):
        k.part(MORTAR, [(x, y0, z1), (x, y1, z1), (x, mid, z1 + rise)], [(0, 1, 2)])
        w = y1 - y0
        inside = lambda p, q: abs(p - w / 2) > (w / 2) * (1 - q / rise) - 0.02
        if s > 0:
            k.grid(BRICK, (x, y0, z1), (0, 1, 0), (0, 0, 1), w, rise, 0.082, 0.036, skip=inside)
        else:
            k.grid(BRICK, (x, y1, z1), (0, -1, 0), (0, 0, 1), w, rise, 0.082, 0.036, skip=inside)
    k.gable(x0, x1, y0, y1, z1, rise)
    # rails: two sliding doors under a canopy on posts
    for x in (-0.5, 0.06):
        k.door('y-', x, TOP, 0.24, 0.24, y0)
    k.window('y-', -0.22, 0.22, 0.09, 0.12, y0)
    lo, hi = 0.335, 0.405
    k.part(CREAM_D, [(x0 + 0.02, -0.45, lo), (x1 - 0.02, -0.45, lo), (x1 - 0.02, y0, hi), (x0 + 0.02, y0, hi),
                     (x0 + 0.02, -0.45, lo - 0.022), (x1 - 0.02, -0.45, lo - 0.022), (x1 - 0.02, y0, hi - 0.022), (x0 + 0.02, y0, hi - 0.022)],
           [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (3, 7, 4, 0)])
    n = 18
    for i in range(n):
        a, b = (x0 + 0.02 + (x1 - x0 - 0.04) * j / n for j in (i, i + 1))
        k.part(['e4d6b2', 'd2c197'][i % 2], [(a, -0.455, lo + 0.003), (b, -0.455, lo + 0.003), (b, y0, hi + 0.003), (a, y0, hi + 0.003)], [(0, 1, 2, 3)])
    for x in (x0 + 0.06, -0.22, x1 - 0.06):
        k.box(CREAM_D, x, -0.42, TOP, 0.05, 0.05, 0.035)
        k.rod(GREEN, (x, -0.42, TOP + 0.03), (x, -0.42, lo), 0.013, n=8)
    # water: the wide door to the jetty, windows and a lifebuoy
    k.door('y+', 0.0, TOP, 0.28, 0.26, y1)
    for x in (-0.62, -0.36):
        k.window('y+', x, 0.2, 0.1, 0.13, y1)
    k.buoy('y+', 0.235, 0.25, y1)
    # ends: a window below and a round light under the ridge
    k.window('x-', 0.04, 0.2, 0.11, 0.13, x0)
    k.rod(CREAM, (x0, mid, z1 + 0.09), (x0 - 0.014, mid, z1 + 0.09), 0.05, n=16)
    k.rod(GLASS, (x0, mid, z1 + 0.09), (x0 - 0.018, mid, z1 + 0.09), 0.034, n=16)
    # a chimney, and a louvre on the ridge that lets the smoke of the smokery out
    top = z1 + rise
    k.wall(BRICK, -0.7, -0.6, mid + 0.07, mid + 0.17, z1 + 0.1, top + 0.11, 0.05, 0.034)
    k.slab(CREAM, -0.715, -0.585, mid + 0.055, mid + 0.185, top + 0.11, top + 0.135)
    for dx in (-0.022, 0.022):
        k.rod('a8502f', (-0.65 + dx, mid + 0.12, top + 0.135), (-0.65 + dx, mid + 0.12, top + 0.19), 0.017, 0.014, 10)
    k.slab(GREEN, -0.24, -0.08, mid - 0.06, mid + 0.06, top - 0.04, top + 0.07)
    for i in range(3):
        k.slab(GREEN_D, -0.245, -0.075, mid - 0.065, mid + 0.065, top + 0.01 + i * 0.02, top + 0.016 + i * 0.02)
    k.gable(-0.24, -0.08, mid - 0.06, mid + 0.06, top + 0.07, 0.055, 0.02, 0.02)

    # the harbour master's tower: brick foot, white boards, a glazed look-out under a slate cap
    a0, a1, b0, b1 = 0.4, 0.76, -0.14, 0.22
    k.wall(BRICK, a0, a1, b0, b1, TOP, 0.36)
    k.slab(CREAM_D, a0 - 0.014, a1 + 0.014, b0 - 0.014, b1 + 0.014, TOP, TOP + 0.05)
    k.quoins(a0, a1, b0, b1, TOP + 0.05, 0.36)
    k.slab(CREAM, a0 - 0.02, a1 + 0.02, b0 - 0.02, b1 + 0.02, 0.36, 0.385)
    rows = 11
    for i in range(rows):
        z = 0.385 + i * 0.036
        k.box(['f2ead6', 'e2d8bf'][i % 2], (a0 + a1) / 2, (b0 + b1) / 2, z, a1 - a0 - 0.02, b1 - b0 - 0.02, 0.0355)
    zt = 0.385 + rows * 0.036
    for cx in (a0 + 0.018, a1 - 0.018):
        for cy in (b0 + 0.018, b1 - 0.018):
            k.box(GREEN, cx, cy, 0.385, 0.03, 0.03, zt - 0.385)
    k.door('x+', 0.04, TOP, 0.1, 0.2, a1, 1)
    k.window('y-', 0.58, 0.18, 0.1, 0.12, b0)
    k.window('y+', 0.58, 0.18, 0.1, 0.12, b1)
    for side, at, m in (('y-', b0 + 0.01, 0.58), ('y+', b1 - 0.01, 0.58), ('x+', a1 - 0.01, 0.04), ('x-', a0 + 0.01, 0.04)):
        k.window(side, m, 0.56, 0.1, 0.13, at)
    # the gallery and the look-out
    cx, cy = (a0 + a1) / 2, (b0 + b1) / 2
    k.slab(OAK, a0 - 0.05, a1 + 0.05, b0 - 0.05, b1 + 0.05, zt, zt + 0.022)
    r = (a1 - a0) / 2 + 0.035
    for i in range(4):
        for t in np.linspace(-r, r, 6)[:-1]:
            px, py = ((t, -r), (r, t), (-t, r), (-r, -t))[i]
            k.rod(WHITE, (cx + px, cy + py, zt + 0.02), (cx + px, cy + py, zt + 0.085), 0.0055, n=6)
    for p, q in (((-r, -r), (r, -r)), ((r, -r), (r, r)), ((r, r), (-r, r)), ((-r, r), (-r, -r))):
        k.rod(WHITE, (cx + p[0], cy + p[1], zt + 0.087), (cx + q[0], cy + q[1], zt + 0.087), 0.007, n=6)
    w = 0.115
    k.box(WHITE, cx, cy, zt + 0.022, 2 * w, 2 * w, 0.05)
    k.box(GLASS, cx, cy, zt + 0.072, 2 * w - 0.02, 2 * w - 0.02, 0.1)
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box(WHITE, cx + sx * (w - 0.008), cy + sy * (w - 0.008), zt + 0.072, 0.022, 0.022, 0.1)
        k.box(WHITE, cx + sx * (w - 0.006), cy, zt + 0.072, 0.012, 0.014, 0.1)
        k.box(WHITE, cx, cy + sx * (w - 0.006), zt + 0.072, 0.014, 0.012, 0.1)
    zc = zt + 0.172
    k.box(CREAM, cx, cy, zc, 2 * w + 0.06, 2 * w + 0.06, 0.018)
    e, tip = w + 0.045, zc + 0.19
    c = [(cx - e, cy - e, zc + 0.018), (cx + e, cy - e, zc + 0.018), (cx + e, cy + e, zc + 0.018), (cx - e, cy + e, zc + 0.018)]
    k.part(SLATE[2], [*c, (cx, cy, tip)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)])
    for i in range(4):
        p, q = c[i], c[(i + 1) % 4]
        k.slates(p, q, (cx, cy, tip), (cx, cy, tip), 5, 0.055)
    k.rod('c79a3e', (cx, cy, tip - 0.01), (cx, cy, tip + 0.13), 0.006, 0.004, 6)
    k.ball('d9ad4c', cx, cy, tip + 0.012, 0.016)
    k.rod('d9ad4c', (cx - 0.055, cy, tip + 0.105), (cx + 0.05, cy, tip + 0.105), 0.006, n=6)
    k.part('d9ad4c', [(cx - 0.055, cy, tip + 0.075), (cx - 0.055, cy, tip + 0.135), (cx - 0.02, cy, tip + 0.105)], [(0, 1, 2)])

    # the hand crane at the edge, with a net of fish on its hook
    px, py = -0.66, 0.6
    k.rod('8d8470', (px, py, TOP), (px, py, TOP + 0.03), 0.07, n=14)
    k.rod(OAK, (px, py, TOP + 0.03), (px, py, 0.5), 0.022, 0.018, 8)
    jib = Vector((px - 0.02, py + 0.42, 0.56))
    k.rod(OAK, (px, py - 0.03, 0.13), tuple(jib), 0.016, 0.013, 8)
    k.rod(IRON, (px, py, 0.5), tuple(jib), 0.006, n=6)
    k.rod(OAK_D, (px, py - 0.075, 0.2), (px, py + 0.02, 0.2), 0.03, n=12)
    k.rod(IRON, (px - 0.05, py - 0.03, 0.2), (px + 0.05, py - 0.03, 0.2), 0.007, n=6)
    k.rod(ROPE, tuple(jib), (jib.x, jib.y, 0.3), 0.004, n=5)
    since = len(k.parts)
    k.ball('b59a62', jib.x, jib.y, 0.25, 0.05, 1.05)
    k.join(since)
    # nets drying on a rack, corks along the top
    rx0, rx1, ry = 0.34, 0.86, 0.5
    for x in (rx0, (rx0 + rx1) / 2, rx1):
        k.rod(OAK, (x, ry - 0.03, TOP), (x, ry, TOP + 0.2), 0.009, n=6)
        k.rod(OAK, (x, ry + 0.03, TOP), (x, ry, TOP + 0.2), 0.009, n=6)
    k.rod(OAK_D, (rx0 - 0.03, ry, TOP + 0.2), (rx1 + 0.03, ry, TOP + 0.2), 0.009, n=6)
    n = 14
    for i in range(n):
        x = rx0 + (rx1 - rx0) * (i + 0.5) / n
        sag = 0.02 * math.sin(i * 1.7) + 0.05
        for s in (-1, 1):
            k.part(['8f9a6c', '7f8b60', '98a277'][i % 3],
                   [(x - 0.019, ry + s * 0.012, TOP + 0.2), (x + 0.019, ry + s * 0.012, TOP + 0.2),
                    (x + 0.021, ry + s * 0.04, TOP + sag), (x - 0.021, ry + s * 0.04, TOP + sag)], [(0, 1, 2, 3)])
        if i % 2 == 0:
            k.ball('d98a3c', x, ry, TOP + 0.215, 0.014)
    # what lies about: fish boxes, barrels, ropes, bollards
    for x, y, z, s in ((-0.33, 0.47, 0, 0.09), (-0.235, 0.46, 0, 0.085), (-0.29, 0.465, 0.072, 0.082), (-0.88, 0.2, 0, 0.1), (-0.88, 0.09, 0, 0.09)):
        k.crate(x, y, TOP + z, s)
    since = len(k.parts)
    for i in range(9):
        k.ball(['c3ccd2', 'aab6bf', 'd5dbdd'][i % 3], -0.29 + 0.028 * ((i % 3) - 1), 0.465 + 0.022 * (i // 3 - 1), TOP + 0.142, 0.014, 0.6, 6)
    k.join(since)
    for x, y in ((0.9, 0.12), (0.9, 0.2), (0.875, -0.33), (-0.44, 0.5)):
        k.barrel(x, y, TOP)
    k.coil(0.24, 0.63, TOP)
    k.coil(-0.9, 0.5, TOP, 0.04)
    for x in (-0.92, -0.36, 0.3, 0.92):
        k.bollard(x, QUAY - 0.05, TOP + 0.008)
    k.lantern(0.885, 0.62, TOP, 0.3)
    return k


def fish_box(k, x, y, z, s):
    """An open box of pale boards, heaped with fish on ice."""
    k.box('d8b784', x, y, z, s, s * 0.78, s * 0.42)
    k.box('eef3f2', x, y, z + s * 0.36, s * 0.88, s * 0.66, s * 0.1)
    since = len(k.parts)
    for i in range(9):
        a, b = x + s * 0.28 * ((i % 3) - 1), y + s * 0.2 * (i // 3 - 1)
        k.rod(['c9d6de', '9fb2c0', 'dfe7ea'][i % 3], (a - 0.02, b, z + s * 0.48), (a + 0.022, b + 0.006, z + s * 0.5), 0.011, 0.004, 6)
    k.join(since)


def net(k, x, y, z, r):
    """A net in a heap with its floats round it."""
    since = len(k.parts)
    for i in range(20):
        a, q = i * 2.4, r * 0.8 * math.sqrt(i / 20)
        k.ball('9db285', x + q * math.cos(a), y + q * math.sin(a), z + 0.008 + 0.034 * (1 - i / 20), r * 0.34, 0.75, 8)
    k.join(since)
    for i in range(8):
        a = i * math.pi / 4
        k.ball(['ef8a3a', 'f3e6c8'][i % 2], x + r * 0.9 * math.cos(a), y + r * 0.9 * math.sin(a), z + 0.026, 0.0185, 0.9, 8)


def gull(k, x, y, z):
    """A gull that stands and looks out to the water."""
    for s in (-1, 1):
        k.rod('e0a23c', (x + s * 0.012, y, z), (x + s * 0.012, y, z + 0.03), 0.004, n=5)
    since = len(k.parts)
    for i in range(6):
        t = i / 5
        k.ball('f4f3ee', x, y - 0.045 + 0.085 * t, z + 0.042 + 0.016 * t, 0.013 + 0.017 * math.sin(math.pi * min(1, t * 0.8 + 0.12)), 0.95, 8)
    k.join(since)
    for s in (-1, 1):
        since = len(k.parts)
        for i in range(5):
            k.ball('a9b3ba', x + s * 0.021, y - 0.06 + 0.018 * i, z + 0.05 + 0.002 * i, 0.013, 0.9, 6)
        k.join(since)
    k.ball('f4f3ee', x, y + 0.046, z + 0.085, 0.02, 1.0, 8)
    k.rod('f4f3ee', (x, y + 0.036, z + 0.055), (x, y + 0.045, z + 0.082), 0.017, 0.015, 8)
    k.rod('e9a13a', (x, y + 0.06, z + 0.083), (x, y + 0.088, z + 0.078), 0.007, 0.002, 6)


def load():
    """What hangs on the crane: a pale crate in a sling, over the hook the house's picture has."""
    k = Kit(12)
    x, y, z = -0.68, 1.02, 0.17
    k.crate(x, y, z, 0.145, ['e0bd8a', 'd6b07a'])
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.rod(ROPE, (x + sx * 0.066, y + sy * 0.056, z + 0.112), (x, y, z + 0.215), 0.0055, n=5)
    k.rod(IRON, (x, y, z + 0.21), (x, y, z + 0.235), 0.011, n=6)
    return k


def pot(k, x, y, z, r, along=True):
    """A lobster pot: a low vault of hoops on a flat floor, netted in between."""
    a, b = (r * 1.45, r) if along else (r, r * 1.45)
    k.box(OAK, x, y, z, 2 * a, 2 * b, 0.007)
    way = Vector((1, 0, 0)) if along else Vector((0, 1, 0))
    side = Vector((0, 1, 0)) if along else Vector((1, 0, 0))
    at = Vector((x, y, z + 0.005))
    n, length = 8, max(a, b)
    ring = [side * (r * 0.92 * math.cos(math.pi * i / n)) + Vector((0, 0, r * 1.15 * math.sin(math.pi * i / n))) for i in range(n + 1)]
    verts = [tuple(at + way * (s * length * 0.9) + p) for s in (-1, 1) for p in ring]
    m = n + 1
    k.part('6f7450', verts, [(i, i + 1, m + i + 1, m + i) for i in range(n)] + [tuple(range(m)), tuple(range(2 * m - 1, m - 1, -1))])
    for s in (-0.9, -0.3, 0.3, 0.9):
        since = len(k.parts)
        for i in range(n):
            p, q = (at + way * (s * length) + v * 1.04 for v in (ring[i], ring[i + 1]))
            k.rod('b08a55', tuple(p), tuple(q), 0.0052, n=5)
        k.join(since)


PILES = [0.92 + 0.38 * i for i in range(5)]


def jetty():
    """The deck on its piles; every part belongs to the segment its middle lies in."""
    k = Kit(9)
    h, w = DECK_HALF, 0.062
    n = round((DECK_TO - DECK_FROM) / w)
    w = (DECK_TO - DECK_FROM) / n
    edge = [0.5 + 0.5 * i for i in range(SEGMENTS + 1)]
    for a, b in zip(edge, edge[1:]):
        a, b = max(a, DECK_FROM), min(b, DECK_TO)
        for x in (-h * 0.72, h * 0.72):
            k.slab(OAK_D, x - 0.017, x + 0.017, a, b, TOP - 0.05, TOP - 0.014)
    for i, y in enumerate(PILES):
        for s in (-1, 1):
            x = s * (h + 0.012)
            # every other pile stands up over the deck, with a turn of rope round its neck
            tall = i in (0, 2, 4)
            top = TOP + (0.125 if tall else 0.05) + 0.01 * float(k.rng.random())
            k.rod(OAK, (x, y, -0.03), (x, y, top), 0.028, 0.025, 10)
            k.rod('b9946a', (x, y, top), (x, y, top + 0.007), 0.025, 0.02, 10)
            # black from the wash, and a beard of weed at the waterline
            k.rod('41301f', (x, y, -0.03), (x, y, 0.036), 0.0288, 0.0284, 10)
            k.rod('56703a', (x, y, -0.03), (x, y, 0.017), 0.0305, 0.0295, 10)
            if tall:
                since = len(k.parts)
                for turn in range(3):
                    z = top - 0.046 + 0.0105 * turn
                    k.rod(ROPE, (x, y, z), (x, y, z + 0.0095), 0.0315, 0.0315, 10)
                k.join(since)
        k.slab(OAK_D, -h, h, y - 0.015, y + 0.015, TOP - 0.068, TOP - 0.045)
    for i in range(n):
        y = DECK_FROM + (i + 0.5) * w
        out = 0.006 * float(k.rng.random())
        k.box(k.pick(WOOD), 0, y, TOP - 0.014, 2 * h + out, w * 0.93, 0.016)
    for y in (1.3, 1.95):
        for s in (-1, 1):
            k.rod('2e2b29', (s * (h + 0.03), y - 0.02, TOP - 0.03), (s * (h + 0.03), y + 0.02, TOP - 0.03), 0.036, n=12)
    k.lantern(-0.1, 2.36, TOP, 0.3)
    k.buoy('y+', -0.1, TOP + 0.17, 2.36, 0.032)
    # goods for the boats: few things, large and light on the dark planks, each clear of the next
    k.coil(0.075, 2.24, TOP, 0.066, 4)
    fish_box(k, -0.055, 1.93, TOP, 0.13)
    for x, y, z, s in ((0.06, 1.66, 0, 0.105), (0.055, 1.655, 0.084, 0.09)):
        k.crate(x, y, TOP + z, s, ['d9b27c', 'cda56c', 'e0bd8a'])
    net(k, -0.02, 1.36, TOP, 0.105)
    k.barrel(-0.1, 1.12, TOP, 0.04, 0.1, 'b07d4a')
    gull(k, 0.075, 1.06, TOP)
    k.bollard(-0.12, 1.68, TOP)
    k.bollard(0.12, 1.98, TOP)
    # fenders hang between the piles where the hulls lie
    for y in (1.49, 1.87):
        for s in (-1, 1):
            k.ball('e2843a', s * (h + 0.034), y, 0.036, 0.03, 1.15)
            k.rod('efe6d2', (s * (h + 0.034), y, 0.062), (s * (h + 0.02), y, TOP), 0.006, n=5)
    for x in (-0.03, 0.03):
        k.rod(OAK, (x, DECK_TO + 0.012, -0.03), (x, DECK_TO + 0.012, TOP + 0.05), 0.007, n=6)
    for i in range(4):
        k.rod(OAK, (-0.03, DECK_TO + 0.012, 0.008 + 0.024 * i), (0.03, DECK_TO + 0.012, 0.008 + 0.024 * i), 0.005, n=6)
    pieces = [[] for _ in range(SEGMENTS)]
    for p in k.parts:
        y = sum(v[1] for v in p[1]) / len(p[1])
        pieces[min(SEGMENTS - 1, max(0, int((y - 0.5) / 0.5)))].append(p)
    out = []
    for parts in pieces:
        q = Kit()
        q.parts = parts
        out.append(q)
    return out


def tone_of(n):
    """The colour part `n` is told by in the flat picture."""
    return ((n * 37 + 11) % 97) / 97, ((n * 61 + 29) % 89) / 89, ((n * 17 + 5) % 83) / 83


def panes(kit, ids):
    """Where each pane of glass shows in the flat picture, in texels: [x0, y0, x1, y1]."""
    out = []
    for n, (color, _, _) in enumerate(kit.parts):
        if color != GLASS:
            continue
        ys, xs = np.nonzero((np.abs(ids[..., :3] - np.array(tone_of(n))).max(-1) < 0.002) & (ids[..., 3] > 0.5))
        if len(xs) > 24 * OVER * OVER:
            out.append([v / OVER for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)])
    return out


def build(kit, flat):
    root = bpy.data.objects.new('root', None)
    bpy.context.scene.collection.objects.link(root)
    made = {}

    def mat(color):
        if color not in made:
            made[color] = boats.material(color if flat else boats.linear(color), flat)
        return made[color]

    for n, (color, verts, faces) in enumerate(kit.parts):
        mesh = bpy.data.meshes.new('part')
        mesh.from_pydata([tuple(v) for v in verts], [], faces)
        tone = tone_of(n)
        if flat or isinstance(color, str):
            mesh.materials.append(mat(tone if flat else color))
        else:
            slots = {c: i for i, c in enumerate(dict.fromkeys(color))}
            for c in slots:
                mesh.materials.append(mat(c))
            for poly, c in zip(mesh.polygons, color):
                poly.material_index = slots[c]
        ob = bpy.data.objects.new('part', mesh)
        ob.parent = root
        bpy.context.scene.collection.objects.link(ob)
    return root


#: the lanterns, the jetty's and the quay's: place and watts
# just under its floor, which would keep the light from the planks
LAMPS = [((-0.07, 2.33, TOP + 0.27), 5.5), ((0.86, 0.59, TOP + 0.27), 5.5)]


def shoot(kit, rots, samples, tmp, lit=False):
    """The kit from the camera at each rotation: a picture with contours, and its anchor; `lit`: only
    the light on it at night."""
    pts = [Vector(v) for _, verts, _ in kit.parts for v in verts]
    far = max(math.hypot(v.x, v.y) for v in pts) * TILE * TEXELS
    tall = max(v.z for v in pts) * TILE * math.cos(math.radians(30)) * TEXELS
    half = math.ceil(far) + 14
    down, up = math.ceil(far / 2) + 24, math.ceil(tall + far / 2) + 12
    size, anchor = (2 * half * OVER, (down + up) * OVER), (half * OVER, up * OVER)
    layers = []
    for flat in (False, True):
        s, cam = boats.scene(size, 1 if flat else samples)
        if flat:
            s.cycles.pixel_filter_type = 'BOX'
            s.cycles.filter_width = 0.01
            s.view_settings.view_transform = 'Raw'
        boats.aim(s, cam, size, anchor)
        root = build(kit, flat)
        if lit and not flat:
            boats.by_night(s, root, LAMPS)
        shots = []
        for r in rots:
            # a rotation turns the house a quarter clockwise seen from above
            root.rotation_euler = (0, 0, -math.pi / 2 * r)
            shots.append(boats.shoot(s, tmp))
        layers.append(shots)
    drawn = [boats.contours(a, b) for a, b in zip(*layers)]
    return [boats.glowing(d) for d in drawn] if lit else drawn, half, up, [panes(kit, b) for b in layers[1]]


def water(rot):
    """The shade and the light rim on the water: round the quay's wet sides and the piles."""
    half, up, down = round(2.7 * 1.42 * TILE * TEXELS / 2), round(1.95 * TILE * TEXELS), round(1.95 * TILE * TEXELS)
    ys, xs = np.mgrid[0 : up + down, 0 : 2 * half].astype(float)
    sx, sy = (xs + 0.5 - half) / TEXELS / 32, (ys + 0.5 - up) / TEXELS / 16
    x, y = (sx + sy) / 2, (sx - sy) / 2
    for _ in range(rot):  # back to the house's own axes: undo the clockwise turns
        x, y = -y, x
    px = 1 / 32  # a world pixel along an axis, about

    def rect(x0, x1, y0, y1):
        dx, dy = np.maximum(x0 - x, x - x1), np.maximum(y0 - y, y - y1)
        return np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) + np.minimum(np.maximum(dx, dy), 0)

    quay = rect(-0.985, 0.985, -0.46, QUAY)
    deck = rect(-DECK_HALF, DECK_HALF, QUAY, DECK_TO)
    piles = np.full(x.shape, 9.0)
    for p in PILES:
        for s in (-1, 1):
            piles = np.minimum(piles, np.hypot(x - s * (DECK_HALF + 0.012), y - p) - 0.024)
    wet = np.clip((y - 0.52) / 0.12, 0, 1)  # nothing on the land side
    soft = lambda d, r: np.clip(1 - d / r, 0, 1)
    shade = np.maximum(0.42 * soft(quay, 3.4 * px), 0.4 * soft(deck, 2.6 * px)) * wet
    ripple = 0.5 + 0.5 * np.sin(x * 41 + 3 * np.sin(y * 23)) * np.sin(y * 37 + 2 * np.sin(x * 19))
    ring = lambda d, r, t: np.exp(-(((d - r * px) / (t * px)) ** 2))
    foam = np.maximum(ring(quay, 1.6, 0.8), 0.9 * ring(piles, 1.1, 0.6)) * wet * (0.35 + 0.55 * ripple)
    a = shade + foam * (1 - shade)
    rgb = (np.array([24, 52, 66]) / 255 * (shade * (1 - foam))[..., None] + np.array([214, 234, 232]) / 255 * foam[..., None])
    total = foam + shade * (1 - foam)
    out = np.zeros((*x.shape, 4))
    out[..., :3] = np.where(total[..., None] > 0, rgb / np.maximum(total[..., None], 1e-6), 0)
    out[..., 3] = np.where(a > 0.02, total, 0)
    return out, half, up


def trim(a, ax, ay, pad=2):
    ys, xs = np.nonzero(a[..., 3] > 0.004)
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
    out = a[y0 : ys.max() + pad + 1, x0 : xs.max() + pad + 1]
    return out, int(ax - x0), int(ay - y0)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--rots', default='0,1,2,3')
    p.add_argument('--samples', type=int, default=48)
    p.add_argument('--only', default='harbour,jetty,load,lit,water', help='draw these alone and keep the others')
    o = p.parse_args(sys.argv[1:])
    os.makedirs(o.out, exist_ok=True)
    tmp = os.path.join(o.out, '.shot.png')
    rots = [int(r) for r in o.rots.split(',')]
    only, listed = o.only.split(','), os.path.join(o.out, 'harbour.json')
    meta = {}
    if os.path.exists(listed):
        with open(listed) as f:
            meta = json.load(f)

    def put(name, a, ax, ay, glass=()):
        whole = ax, ay
        a, ax, ay = trim(a, ax, ay)
        boats.save(os.path.join(o.out, f'{name}.png'), a)
        meta[name] = {'w': a.shape[1], 'h': a.shape[0], 'ax': ax, 'ay': ay}
        if glass:
            h, w = a.shape[:2]
            dx, dy = whole[0] - ax, whole[1] - ay
            meta[name]['glass'] = [
                [round(v, 3) for v in ((x0 - dx) / w, (y0 - dy) / h, (x1 - x0) / w, (y1 - y0) / h)]
                for x0, y0, x1, y1 in glass
            ]
        print(name, meta[name], flush=True)

    if 'harbour' in only:
        shots, ax, ay, glass = shoot(house(), rots, o.samples, tmp)
        for r, a, g in zip(rots, shots, glass):
            put(f'harbour-r{r}', a, ax, ay, g)
    for n, piece in enumerate(jetty() if 'jetty' in only else []):
        shots, ax, ay, _ = shoot(piece, rots, o.samples, tmp)
        for r, a in zip(rots, shots):
            put(f'jetty-r{r}-{n}', a, ax, ay)
    if 'load' in only:
        shots, ax, ay, _ = shoot(load(), rots, o.samples, tmp)
        for r, a in zip(rots, shots):
            put(f'load-r{r}', a, ax, ay)
    # the light on all of it at night, to be added over the darkened pictures
    if 'lit' in only:
        for name, kit in [('house', house()), *((f'{n}', piece) for n, piece in enumerate(jetty()))]:
            shots, ax, ay, _ = shoot(kit, rots, o.samples, tmp, True)
            for r, a in zip(rots, shots):
                put(f'lit-r{r}-{name}', a, ax, ay)
    for r in rots if 'water' in only else []:
        put(f'water-r{r}', *water(r))
    if len(rots) == 4:
        with open(listed, 'w') as f:
            json.dump({k: meta[k] for k in sorted(meta)}, f, indent=2)
            f.write('\n')
    if os.path.exists(tmp):
        os.remove(tmp)


if __name__ == '__main__':
    main()
