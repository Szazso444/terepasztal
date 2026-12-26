"""The general goods on the flat wagons: three piles of crates, barrels, sacks and a sheeted load, at all 48 headings.

  /opt/bpy/bin/python crates3d.py <out folder> [--piles 1,2,3] [--headings 0,6,12] [--samples 32]

Run from the repository's root. The camera, the light and the contours are those of the buildings and the
boats (tools/asset-pipeline/harbour/render.py), so the goods look like the barrels and crates of the scene. The goods have
colours of their own, of which the cargo's colour changes little. One unit is one tile, x along the wagon.
"""
import argparse, importlib.util, math, os, sys
import bpy  # noqa: F401
import numpy as np
from mathutils import Matrix, Vector

spec = importlib.util.spec_from_file_location('yard', 'tools/asset-pipeline/harbour/yard.py')
yard = importlib.util.module_from_spec(spec); spec.loader.exec_module(yard)
harbour, boats, Kit = yard.harbour, yard.boats, yard.Kit
FACINGS, RES = 48, 2
DECK = 7.4 / (32 * math.sqrt(2) * math.sqrt(3) / 2)       # a flat wagon's deck over the rail
# three hues that hold apart: bare timber (light and dark), boxes and a sheet painted a dull teal, oat canvas; the
# renderer lays only a little of the cargo's colour over them (`loadTint` in src/art/frames.ts)
PAINT, MID, DARK = ('5f9490', '3b625f'), ('dba969', '8a6236'), ('9c6a41', '5b3a22')
SACK, STRAP, IRON, SHEET, SHEET_D = ('e3d2a4', 'c9b080'), '2b2826', '4f5357', '587f86', '3b5c63'


class Goods(Kit):
    def crate(self, x, y, z, l, w, h, wood, turn=0.0, straps=0):
        """Boards between a frame of battens; `straps` steel bands round it."""
        since = len(self.parts); face, edge = wood; z += DECK; t = .013
        self.box(face, 0, 0, 0, l, w, h)
        n = max(2, round(h / .055))
        for i in range(1, n):                                   # the gaps between boards
            q = h * i / n
            self.box(edge, 0, 0, q - .003, l + .003, w + .003, .006)
        for i in range(1, max(2, round(w / .06))):
            self.box(edge, 0, -w / 2 + w * i / max(2, round(w / .06)), h - .001, l, .005, .004)
        n0 = len(self.parts)
        if not straps:
            for sx in (-1, 1):
                for sy in (-1, 1): self.box(face, sx * (l / 2 - .012), sy * (w / 2 - .012), 0, .034, .034, h + .004)
            for q in (0, h - .026):
                for s in (-1, 1):
                    self.box(face, 0, s * w / 2, q, l + .012, t, .03); self.box(face, s * l / 2, 0, q, t, w + .012, .03)
        for i in range(straps):
            q = l * ((i + .5) / straps - .5) * .8
            self.box(STRAP, q, 0, -.001, .017, w + .014, h + .009)
        yard.moved(self, since, Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Z'))

    def sack(self, x, y, z, turn, tone=0):
        since = len(self.parts); v, f, n, m = [], [], 14, 8
        p = lambda t, e: math.copysign(abs(t) ** e, t)
        for i in range(m + 1):
            a = math.pi * i / m
            for k in range(n):
                b = 2 * math.pi * k / n; s = math.sin(a)
                v.append((.094 * p(s * math.cos(b), .75), .062 * p(s * math.sin(b), .8), .046 * (1 + p(math.cos(a), .8)) - .006 * math.cos(3 * b) * s))
        for i in range(m):
            for k in range(n): f.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
        self.part(SACK[tone], v, f); self.rod(DARK[1], (-.094, 0, .046), (-.112, 0, .05), .014, .02, 6)
        yard.moved(self, since, Matrix.Translation((x, y, z + DECK)) @ Matrix.Rotation(turn, 4, 'Z'))

    def cask(self, x, y, z, wood, r=.062, h=.15, lying=None):
        since = len(self.parts); rows = [(0, .84), (.2, .95), (.5, 1), (.8, .95), (1, .84)]; first = len(self.parts)
        for (a, p), (b, q) in zip(rows, rows[1:]): self.rod(wood[0], (0, 0, a * h), (0, 0, b * h), r * p, r * q, 16)
        self.join(first)
        for q, k in ((.06, .9), (.27, 1.0), (.68, 1.0), (.88, .9)): self.rod(IRON, (0, 0, q * h), (0, 0, q * h + .012), r * k + .003, None, 16)
        self.rod(wood[1], (0, 0, h - .001), (0, 0, h + .002), r * .7, None, 16)
        turn = Matrix.Identity(4) if lying is None else Matrix.Translation((0, 0, r)) @ Matrix.Rotation(lying, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Translation((0, 0, -h / 2))
        yard.moved(self, since, Matrix.Translation((x, y, z + DECK)) @ turn)


def pile1():
    k = Goods(41)
    k.crate(-.2, 0, 0, .24, .29, .19, PAINT, straps=2); k.crate(-.23, .045, .19, .13, .14, .12, DARK, .16)
    k.crate(.03, .085, 0, .17, .15, .15, MID); k.crate(.03, -.085, 0, .17, .15, .11, DARK); k.crate(.035, .08, .15, .12, .11, .09, PAINT, -.2)
    for i, (x, y, z, t) in enumerate(((.25, .09, 0, .12), (.26, -.03, 0, -.08), (.25, -.14, 0, .2), (.255, .03, .078, .35))): k.sack(x, y, z, t, i % 2)
    return k


def pile2():
    k = Goods(42)
    for i, (x, y) in enumerate(((-.29, -.09), (-.29, .05), (-.16, -.09), (-.16, .05), (-.225, .15))): k.cask(x, y, 0, (MID, DARK, MID, DARK, MID)[i])
    k.cask(-.22, -.02, .15, DARK, .056, .14, lying=.1)
    k.crate(.05, -.02, 0, .2, .28, .13, MID); k.crate(.03, .05, .13, .14, .13, .11, PAINT, .12); k.crate(.06, -.1, .13, .11, .1, .08, DARK, -.15)
    k.crate(.265, .04, 0, .15, .2, .17, DARK); k.sack(.265, -.13, 0, .05); k.sack(.265, .04, .17, 1.3, 1)
    return k


def pile3():
    k = Goods(43)
    # a load under a sheet, roped down
    l, w, h, z = .4, .32, .2, DECK; x0 = -.14
    ring = lambda a, b, q: [(x0 - a, -b, q), (x0 + a, -b, q), (x0 + a, b, q), (x0 - a, b, q)]
    v = ring(l / 2 + .012, w / 2 + .012, z) + ring(l / 2, w / 2, z + h * .62) + ring(l / 2 - .055, w / 2 - .06, z + h) + [(x0 - .07, 0, z + h * 1.16), (x0 + .09, 0, z + h * 1.1)]
    side = lambda a, b: [(a + i, a + (i + 1) % 4, b + (i + 1) % 4, b + i) for i in range(4)]
    k.part(SHEET, v, side(0, 4) + side(4, 8) + [(8, 9, 13, 12), (9, 10, 13), (10, 11, 12, 13), (11, 8, 12)])
    for q in (-.12, 0, .12):
        x = x0 + q; pts = [(x, -w / 2 - .016, z), (x, -w / 2 - .004, z + h * .62), (x, -w / 2 + .057, z + h * 1.01), (x, 0, z + h * 1.14), (x, w / 2 - .057, z + h * 1.01), (x, w / 2 + .004, z + h * .62), (x, w / 2 + .016, z)]
        n = len(k.parts); [k.rod(STRAP, a, b, .0065, None, 6) for a, b in zip(pts, pts[1:])]; k.join(n)
    for sy in (-1, 1): k.box(SHEET_D, x0, sy * (w / 2 + .01), z, l + .03, .012, .026)
    k.crate(.17, .07, 0, .16, .17, .16, PAINT, straps=1); k.crate(.17, -.1, 0, .16, .13, .12, MID); k.crate(.175, .06, .16, .11, .11, .08, DARK, .25)
    k.cask(.3, -.09, 0, DARK); k.cask(.305, .05, 0, MID); k.sack(.17, -.1, .12, .15)
    return k


def main():
    p = argparse.ArgumentParser(); p.add_argument('out'); p.add_argument('--piles', default='1,2,3'); p.add_argument('--headings', default=','.join(map(str, range(FACINGS)))); p.add_argument('--samples', type=int, default=32)
    o = p.parse_args(); os.makedirs(o.out, exist_ok=True); tmp = os.path.join(o.out, '.shot%d.png' % os.getpid()); k = boats.TEXELS // RES
    for n in o.piles.split(','):
        for f in map(int, o.headings.split(',')):
            kit = {'1': pile1, '2': pile2, '3': pile3}[n]()
            yard.moved(kit, 0, Matrix.Rotation(-f * 2 * math.pi / FACINGS, 4, 'Z'))
            (a,), ax, ay, _ = harbour.shoot(kit, [0], o.samples, tmp)
            # onto a canvas whose middle is the anchor, at the atlas' two texels a pixel
            W, H = 360, 260; c = np.zeros((H * k, W * k, 4)); y0, x0 = H * k // 2 - ay, W * k // 2 - ax
            h, w = a.shape[:2]; sy, sx = max(0, -y0), max(0, -x0); ey, ex = min(h, H * k - y0), min(w, W * k - x0)
            c[y0 + sy:y0 + ey, x0 + sx:x0 + ex] = a[sy:ey, sx:ex]
            m = np.concatenate([c[..., :3] * c[..., 3:], c[..., 3:]], -1).reshape(H, k, W, k, 4).mean((1, 3))
            m[..., :3] = np.where(m[..., 3:] > 0, m[..., :3] / np.maximum(m[..., 3:], 1e-6), 0)
            boats.save(os.path.join(o.out, f'load_crates{"" if n == "1" else "_" + n}_f{f}.png'), m)
    os.path.exists(tmp) and os.remove(tmp)


main()
