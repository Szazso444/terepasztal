"""The posts of the electric line, modelled in code: the pylon, the wooden pole, the catenary mast, the
take-off of a power plant and the anchor of a stay.

    python render.py --out assets/source/electric-2026-12-23 [--only pylon,mast] [--samples 48]

Needs the `bpy` package (Blender 5). Writes a picture for each frame and electric.json with their
sizes and anchors, the middle of the foot on the ground, and the lines snow lies along:
- pylon-x, pylon-y       for a line that runs along the map's x or y; the crossarms stand across it
- pylon_far-x, -y        the same for a far zoom, where the lattice would turn to specks: stout legs, few and soft braces
- pylon_tap-0 to -7       a low arm of the pylon for the wires to a Battery, reaching k x 45 degrees from the map's
                         +x towards its +y; anchored on the pylon's own foot, the tower not in it
- power_line-x, -y, -xy, -yx  the wooden pole; a line may also run on a diagonal: xy towards +x and +y, down
                         the screen, yx towards +x and -y, across it
- power_line_corner-<..> the same with an arm on both sides, where the line turns: named by the way across
                         the bisector the arm lies on
- power_line_tall-<..>   the pole on two legs, 11 m high, where the wires cross a wired railway
- mast-0 to mast-15      the bracket reaches k x 22.5 degrees from the map's +x towards its +y
- mast_end-0 to -15      the last mast of a line: no bracket, both wires end on an insulator of their own, which
                         reaches k x 22.5 degrees from the map's +x towards its +y, the way the wires leave
- mast_post              the mast alone, for a bracket drawn in code
- takeoff-x, -y, -xy, -yx  the gantry a plant's wires start from, on its roof or at its wall; its line as a pole's
- shed_anchor-x, -y      the plate and two insulators a wire ends on, on a shed's gable; the line leaves along
                         the map's +x or +y; anchored where the contact wire meets the wall
- service_bracket        the bracket on a house for the wire from a pole, leaving along +x; anchored where the
                         wire is tied
- lv_insulators          the two insulators the low-voltage line leaves a Battery's post from, on a bracket along the
                         map's y; anchored on the bracket's middle, at the post
- plant_bracket-x, -y    the steel on a plant's wall its three wires start from; the line leaves along the map's +x
  plant_bracket_small-<> or +y; anchored on the wall, at the beam
- stay_anchor            the block in the ground that a mast's stay is tied to

Sizes are metres and mirror src/art/electric.ts, where wires hang; no wire is in a picture. The
frame, the camera, the light and the contours are the boats' and the harbour's.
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
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('yard', os.path.join(HERE, '..', 'harbour', 'yard.py'))
yard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(yard)
harbour, boats, Kit, TEXELS = yard.harbour, yard.boats, yard.Kit, yard.TEXELS

TILE_M = 6.24
STEEL, STEEL_D, STEEL_L = '8e999c', '6b767a', 'a9b3b3'
STONE, STONE_D = 'b3a78c', '968b73'
TIMBER, TIMBER_D = '9a7048', '76532f'
GRASS = ('8fb03a', 'a9c848', 'c4d95c', '76962f')
GLASS, CAP, BROWN = 'd6d0bc', '5d4a3c', '8f4f33'

ARMS = ((11.0, 2.6), (13.4, 3.2), (15.8, 2.2))  # where a wire hangs, and how far out
PEAK = 17.0
STRING = 0.75  # an insulator string, from the arm's steel down to the wire
TAP, TAP_OUT, TAP_HALF = 7.2, 2.2, 0.95  # a pylon's tap arm: where its wires are tied, how far out, the outer two apart from the middle
TAP_TURNS = 8
POLE, POLE_ARM, POLE_HALF = 6.0, 5.7, 0.9
ARM_OFF = 0.16  # a pole's crossarm is bolted to its side: this far off the middle
TALL, TALL_ARM = 11.0, 10.6
LEGS = 0.95  # the tall pole's feet, to either side of its middle
TAKEOFF, TAKEOFF_AT = 4.0, (-1.8, 0.0, 1.8)  # the wires leave from the insulators' tips
STAY = 0.5  # the eye a stay is tied to
WALL_OUT, WALL_CARRIER = 0.62, 0.45  # a shed's insulators: how far they reach from the wall, the upper wire over the lower
PLANT_OUT, PLANT_UP = 0.5, 0.72  # a plant's wall bracket: its insulators' tops, out from the wall and over the beam
PLANT_HALF = {'plant_bracket': 0.95, 'plant_bracket_small': 0.52}  # and how far the outer two stand from the middle
LV_OUT = 0.6  # a Battery's low-voltage insulators: how far each stands from the post
MAST, REACH, CONTACT, CARRIER = 8.0, 3.0, 6.1, 7.3
MAST_TURNS = 16
END_REACH = 1.0  # how far from the last mast its insulators hold the wires' ends
END_ON = (2, 10)  # the bracket points at the viewer or straight away
# The shadow on the ground is the buildings' (src/render/groundFit.ts): their light, tiles along it for a
# tile of height, colour; how dark a post's own is, and where it has faded out (tiles)
CAST = Vector((-1, 0.3, 0)) * (45.255 * math.cos(math.radians(30)) / 34) + Vector((0, 0, 1))
SHADE_RGB = np.array([20, 24, 28]) / 255
SHADE = {'pylon': (0.72, 2.2), 'pylon_far': (0.72, 2.2), 'power_line': (0.8, 1.35), 'power_line_corner': (0.8, 1.35), 'power_line_tall': (0.8, 2.3), 'mast': (0.74, 1.7), 'mast_end': (0.74, 1.7), 'takeoff': (0.6, 0.9), 'stay_anchor': (0.4, 0.3)}
# ballast is darker and rougher than grass, so a mast's shadow is fainter there: from and to where it
# lies, metres along the bracket, and what is left of the shadow
BALLAST = (0.7, 5.3, 0.55)
# under each foot: how far the dark reaches (tiles), how dark it is
CONTACT_SHADE = {'pylon': (0.09, 0.78), 'pylon_far': (0.09, 0.78), 'power_line': (0.075, 0.5), 'power_line_corner': (0.075, 0.5), 'power_line_tall': (0.085, 0.5), 'mast': (0.125, 0.85), 'mast_end': (0.125, 0.85), 'takeoff': (0.09, 0.75), 'stay_anchor': (0.1, 0.8)}


class Steel(Kit):
    """A kit in metres: `across` the line, `along` it, up. `snow` holds the lines snow lies along."""

    def __init__(self, seed):
        super().__init__(seed)
        self.snow = []
        self.track = None  # the map's angle to the track it stands beside, where the picture knows it
        self.feet = []  # where it stands, metres: (0, 0) when nothing is said

    def lies(self, *lines):
        self.snow += [(Vector(a) / TILE_M, Vector(b) / TILE_M) for a, b in lines]

    def bar(self, color, a, b, r, r2=None, n=4):
        self.rod(color, Vector(a) / TILE_M, Vector(b) / TILE_M, r / TILE_M, None if r2 is None else r2 / TILE_M, n)

    def block(self, color, x, y, z, sx, sy, sz, taper=1.0):
        self.box(color, *(v / TILE_M for v in (x, y, z, sx, sy, sz)), taper)

    def discs(self, a, b, r, count):
        """An insulator: plates on a rod."""
        a, b = Vector(a), Vector(b)
        since = len(self.parts)
        self.bar(GLASS, a, b, r * 0.45, n=6)
        d = (b - a) / count
        for i in range(count):
            m = a + d * (i + 0.5)
            self.bar(GLASS, m - d * 0.28, m + d * 0.28, r, n=8)
        self.join(since)


def pylon():
    k = Steel(31)
    half = lambda z: 1.35 - z * 0.088 if z < 10 else 0.47 - (z - 10) * 0.047
    levels = [0.25, 3.0, 5.5, 7.7, 9.5, 11.0, 11.75, 13.0, 14.15, 15.4, 16.5]
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    at = lambda c, z: (c[0] * half(z), c[1] * half(z), z)
    for c in corners:
        k.block(STONE, c[0] * half(0), c[1] * half(0), 0, 0.62, 0.62, 0.34, 0.8)
        k.feet.append((c[0] * half(0), c[1] * half(0)))
    # the bracing of each side, then the four legs over it
    for side in range(4):
        a, b = corners[side], corners[(side + 1) % 4]
        since = len(k.parts)
        for i, (lo, hi) in enumerate(zip(levels, levels[1:])):
            thick = 0.062 if lo < 9 else 0.05
            k.bar(STEEL_D, at(a, lo), at(b, hi), thick)
            k.bar(STEEL_D, at(b, lo), at(a, hi), thick)
            if i:
                k.bar(STEEL, at(a, lo), at(b, lo), thick)
        k.join(since)
    since = len(k.parts)
    for c in corners:
        for lo, hi in ((0.25, 10.0), (10.0, 16.5)):
            k.bar(STEEL_L, at(c, lo), at(c, hi), 0.115 if lo < 1 else 0.085)
        k.bar(STEEL_L, at(c, 16.5), (0, 0, PEAK), 0.06)
    k.join(since)
    for z, out in ARMS:
        steel = z + STRING
        for s in (-1, 1):
            since = len(k.parts)
            tip = Vector((s * out, 0, steel))
            # the topmost arm hangs from the peak itself, the others from the body as far over them
            up = min(steel + 0.75, PEAK - 0.02)
            for l in (-1, 1):
                foot = Vector((s * half(steel), l * half(steel), steel))
                k.bar(STEEL_L, foot, tip, 0.065)
                near = half(up) if up < 16.5 else half(16.5) * (PEAK - up) / (PEAK - 16.5)
                head = Vector((s * near, l * near, up))
                k.bar(STEEL_L, head, tip, 0.06)
                for t in (0.33, 0.66):
                    k.bar(STEEL_D, foot.lerp(tip, t), head.lerp(tip, t - 0.2), 0.04)
            k.join(since)
            k.discs((s * out, 0, steel), (s * out, 0, z), 0.15, 5)
    # snow lies on the top of the arms, on the peak and the feet; in the lattice, where the coat's shader
    # lays it a little below its line too, it would show as flecks
    for z, out in ARMS:
        for s in (-1, 1):
            k.lies(((0, 0, min(z + STRING + 0.75, PEAK)), (s * out, 0, z + STRING)))
    k.lies(((0, 0, PEAK - 0.5), (0, 0, PEAK)))
    for c in corners:
        k.lies(((c[0] * half(0) - 0.2, c[1] * half(0), 0.34), (c[0] * half(0) + 0.2, c[1] * half(0), 0.34)))
    # the plate that says keep off
    k.block('d8cfae', 0.0, -half(2.6) - 0.02, 2.35, 0.5, 0.05, 0.4)
    return k


def pylon_far(near):
    """The pylon as it is drawn from far off, eight texels to a pixel: the same feet, arms and insulators, legs that stay
    a whole pixel, and one brace a panel on the two sides that face the viewer (`near`), thin enough to fade into the ground."""
    k = Steel(31)
    half = lambda z: 1.35 - z * 0.088 if z < 10 else 0.47 - (z - 10) * 0.047
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    at = lambda c, z: (c[0] * half(z), c[1] * half(z), z)
    for c in corners:
        k.block(STONE, c[0] * half(0), c[1] * half(0), 0, 0.62, 0.62, 0.34, 0.8)
        k.feet.append((c[0] * half(0), c[1] * half(0)))
    # all steel is one part: contours between its bars would be the specks again
    since = len(k.parts)
    levels = [0.25, 3.9, 6.8, 9.2, 11.3]
    for i, side in enumerate(near):
        a, b = corners[side], corners[(side + 1) % 4]
        for j, (lo, hi) in enumerate(zip(levels, levels[1:])):
            # the braces of both sides meet on the leg between them
            p, q = (a, b) if (i + j) % 2 else (b, a)
            k.bar(STEEL, at(p, lo), at(q, hi), 0.075)
            k.bar(STEEL, at(a, hi), at(b, hi), 0.065)
    for c in corners:
        k.bar(STEEL_L, at(c, 0.25), at(c, 10.0), 0.155, 0.13)
        k.bar(STEEL_L, at(c, 10.0), at(c, 16.5), 0.11, 0.09)
        k.bar(STEEL_L, at(c, 16.5), (0, 0, PEAK), 0.08)
    k.block(STEEL_D, 0, 0, 11.3, 2 * half(11.3), 2 * half(11.3), 5.2, half(16.5) / half(11.3))
    for z, out in ARMS:
        steel = z + STRING
        up = min(steel + 0.75, PEAK - 0.02)
        for s in (-1, 1):
            k.bar(STEEL_L, (s * half(steel), 0, steel), (s * out, 0, steel), 0.09)
            k.bar(STEEL_L, (s * half(up) * 0.5, 0, up), (s * out, 0, steel), 0.085)
    k.join(since)
    for z, out in ARMS:
        for s in (-1, 1):
            k.bar(GLASS, (s * out, 0, z + STRING), (s * out, 0, z), 0.13, n=8)
            k.lies(((0, 0, min(z + STRING + 0.75, PEAK)), (s * out, 0, z + STRING)))
    k.lies(((0, 0, PEAK - 0.5), (0, 0, PEAK)))
    for c in corners:
        k.lies(((c[0] * half(0) - 0.2, c[1] * half(0), 0.34), (c[0] * half(0) + 0.2, c[1] * half(0), 0.34)))
    return k


def softened(a):
    """The contours as dark steel, not ink: eight texels to a pixel, ink would be half of what is seen."""
    light = a[..., :3] @ np.array([0.299, 0.587, 0.114])
    ink = np.clip((0.42 - light) / 0.2, 0, 1)[..., None] * 0.6
    out = a.copy()
    out[..., :3] = a[..., :3] * (1 - ink) + np.array([84, 94, 99]) / 255 * ink
    return out


def pylon_tap(k_):
    """A low arm of the pylon for the wires to a Battery, reaching k x 45 degrees from the map's +x: a beam across the
    way they leave on struts from the two legs it passes, three insulators hanging from it. The tower is not in it."""
    k = Steel(40)
    turn = k_ * math.pi / 4
    steel = TAP + STRING
    half = lambda z: 1.35 - z * 0.088
    # the legs, seen from the arm: out along it, across it
    seen = lambda z: [(half(z) * (c * math.cos(turn) - l * math.sin(turn)), half(z) * (c * math.sin(turn) + l * math.cos(turn))) for c in (-1, 1) for l in (-1, 1)]
    ends = lambda z: [max(((o, a) for o, a in seen(z) if o > -0.05), key=lambda q: s * q[1] + 0.01 * q[0]) for s in (-1, 1)]
    since = len(k.parts)
    for (o, a), (o2, a2), s in zip(ends(steel), ends(steel + 0.95), (-1, 1)):
        k.bar(STEEL_L, (o, a, steel), (TAP_OUT, s * TAP_HALF, steel), 0.065)
        k.bar(STEEL, (o2, a2, steel + 0.95), (TAP_OUT, s * TAP_HALF, steel), 0.055)
        k.bar(STEEL_D, (o, a, steel), (TAP_OUT, 0, steel), 0.045)
    k.join(since)
    k.block(STEEL_L, TAP_OUT, 0, steel - 0.05, 0.13, 2 * TAP_HALF + 0.3, 0.13)
    k.lies(((TAP_OUT, -TAP_HALF - 0.15, steel + 0.08), (TAP_OUT, TAP_HALF + 0.15, steel + 0.08)))
    for a in (-TAP_HALF, 0, TAP_HALF):
        k.discs((TAP_OUT, a, steel - 0.05), (TAP_OUT, a, TAP), 0.14, 5)
    return turned(k, turn)


def power_line(tall=POLE, wire=POLE_ARM, side=1, double=False, legs='across'):
    """The arm stands ARM_OFF off the pole's middle, on the `side` of it that faces the viewer; `double`: one on
    each, a block across their ends under each insulator. The tall pole stands on two legs, spread `across`
    the line or `along` it."""
    k = Steel(32)
    if tall > POLE:
        join = tall - 1.5
        at = (lambda u, v, z: (u, -side * v, z)) if legs == 'across' else (lambda u, v, z: (v, u, z))
        for s in (-1, 1):
            k.bar(TIMBER, at(s * LEGS, 0, 0), at(s * 0.09, 0, join), 0.17, 0.125, 10)
            k.feet.append(at(s * LEGS, 0, 0)[:2])
        k.bar(TIMBER, (0, 0, join - 0.7), (0, 0, tall), 0.15, 0.125, 10)
        for z in (0.3, 0.62):
            half = LEGS + (0.09 - LEGS) * z + 0.1
            k.block(TIMBER_D, *at(0, 0.14, join * z), *((2 * half, 0.13) if legs == 'across' else (0.13, 2 * half)), 0.2)
    else:
        k.bar(TIMBER, (0, 0, 0), (0, 0, tall), 0.16, 0.115, 10)
    k.bar(CAP, (0, 0, tall - 0.05), (0, 0, tall + 0.06), 0.14, 0.05, 10)
    arm, tie = wire - 0.36, 0 if double else -side * ARM_OFF
    k.lies(((0, 0, tall), (0, 0, tall + 0.06)))
    for y in (-ARM_OFF, ARM_OFF) if double else (tie,):
        k.block(TIMBER_D, 0, y, arm, 2 * POLE_HALF + 0.3, 0.14, 0.17)
        k.lies(((-POLE_HALF - 0.15, y, arm + 0.17), (POLE_HALF + 0.15, y, arm + 0.17)))
    for s in (-1, 1):
        k.bar(STEEL_D, (0, -side * 0.2, arm - 0.85), (s * POLE_HALF * 0.72, -side * 0.2, arm), 0.035)
        if double:
            k.block(STEEL_D, s * POLE_HALF, 0, arm + 0.13, 0.2, 2 * ARM_OFF + 0.14, 0.06)
        k.discs((s * POLE_HALF, tie, arm + 0.17), (s * POLE_HALF, tie, wire + 0.03), 0.115, 2)
    return k


# Round a pole's foot, texels: loose grass in the ground's own greens, low, thinning out on one side where a
# little bare earth shows. Each picture has its own: a seed, the way it is open (degrees, 0 to the right,
# 90 towards the viewer), how many blades and how tall. Drawn flat, since the contour the renders get
# makes a dark pot of a tuft this small.
MEADOW = ((128, 138, 48), (150, 156, 58), (106, 124, 42), (88, 108, 40))
EARTH = (116, 98, 62)
COLLARS = {
    'power_line-x': [(3, 20, 24, 15)], 'power_line-y': [(8, 155, 20, 17)], 'power_line-xy': [(5, 75, 22, 14)], 'power_line-yx': [(11, 190, 25, 16)],
    'power_line_corner-x': [(17, 130, 21, 15)], 'power_line_corner-y': [(23, 35, 26, 14)], 'power_line_corner-xy': [(29, 170, 20, 16)], 'power_line_corner-yx': [(31, 5, 23, 15)],
    'power_line_tall-x': [(14, 100, 20, 13), (15, 30, 16, 15)], 'power_line_tall-y': [(21, 50, 18, 16), (22, 160, 17, 13)],
    'power_line_tall-xy': [(25, 170, 18, 15), (26, 60, 20, 13)], 'power_line_tall-yx': [(33, 20, 15, 13), (34, 150, 20, 15)],
}


def collar(a, ax, ay, seed, way, count, tall):
    """`a`, a picture in 0..1, with the grass and earth about a foot at (ax, ay)."""
    rng, n = np.random.default_rng(seed), 6
    h, w = a.shape[:2]
    way = math.radians(way)

    def over(top, under):
        ta, ua = top[..., 3:4], under[..., 3:4]
        all_ = ta + ua * (1 - ta)
        rgb = top[..., :3] * ta + under[..., :3] * ua * (1 - ta)
        return np.concatenate([np.where(all_ > 0, rgb / np.maximum(all_, 1e-6), 0), all_], -1)

    def patch(colour, x, y, rx, ry, much):
        """A soft, uneven spot on the ground."""
        ys, xs = np.mgrid[0:h, 0:w].astype(float)
        turn = np.arctan2((ys - y) / ry, (xs - x) / rx)
        edge = 1 + 0.16 * np.sin(3 * turn + seed) + 0.1 * np.sin(5 * turn + 2 * seed)
        far = np.hypot((xs - x) / rx, (ys - y) / ry) / edge
        alpha = much * np.clip((1.15 - far) / 0.55, 0, 1)
        return np.concatenate([np.broadcast_to(np.array(colour) / 255, (h, w, 3)), alpha[..., None]], -1)

    def blades(front):
        size = (w * n, h * n)
        sheet = Image.new('RGBA', size, (*MEADOW[2], 0))
        pen = ImageDraw.Draw(sheet)
        for at, reach, high, lean, tone in drawn:
            x, y = ax + 17 * reach * math.cos(at), ay + 8 * reach * math.sin(at)
            if (y >= ay) != front:
                continue
            path = [(x + lean * t * t, y - high * t) for t in np.linspace(0, 1, 7)]
            for p, t in zip(zip(path, path[1:]), np.linspace(1, 0.35, 6)):
                shade = 0.8 + 0.2 * (1 - t) / 0.65
                pen.line([(q * n, r * n) for q, r in p], fill=(*(int(c * shade) for c in tone), 255), width=round(3.2 * t * n))
        return np.asarray(sheet.resize((w, h), Image.LANCZOS)).astype(float) / 255

    drawn = []
    while len(drawn) < count:
        at = rng.uniform(0, 2 * math.pi)
        if math.cos(at - way) > 0.35:
            continue
        reach = rng.uniform(0.45, 1.15)
        drawn.append((at, reach, tall * rng.uniform(0.45, 1), 7 * math.cos(at) * rng.uniform(0.3, 1), MEADOW[rng.integers(len(MEADOW))]))
    drawn.sort(key=lambda b: math.sin(b[0]) * b[1])
    ground = over(patch(EARTH, ax + 9 * math.cos(way), ay + 5 * math.sin(way) + 1, 15, 7, 0.75), patch(MEADOW[3], ax, ay, 25, 11, 0.4))
    pole = np.clip((a[..., 3:4] - 0.9) / 0.1, 0, 1) * a[..., 3:4]
    post = np.concatenate([a[..., :3], pole], -1)
    out = over(a, ground)  # the shadow lies over the earth
    return over(blades(True), over(post, over(blades(False), out)))


def weathered(a, ax, ay, seed):
    """`a`, a mast's picture before its shadow: the ground's warm light on the foot of the steel, and one or two broad
    patches where the paint has worn, another on each picture."""
    rng = np.random.default_rng(seed)
    h, w = a.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w].astype(float)
    metre = boats.TILE * math.cos(math.radians(30)) * TEXELS / TILE_M
    up = (ay - ys) / metre
    post = (np.abs(xs - ax) < 9) & (up > 0.32)
    rgb = a[..., :3].copy()
    luma = rgb @ np.array([0.299, 0.587, 0.114])

    def mix(colour, much):
        # by the paint's own light, so that lines and edges stay
        paint = np.array(colour) / 255 * (0.35 + 1.0 * luma[..., None])
        much = (much * post)[..., None]
        rgb[:] = rgb * (1 - much) + paint * much

    mix((196, 164, 112), 0.42 * np.exp(-((np.clip(up - 0.3, 0, None) / 1.0) ** 2)))
    for at in rng.permutation([rng.uniform(1.7, 3.2), rng.uniform(4.2, 5.8)])[: rng.integers(1, 3)]:
        side, tall = rng.uniform(-3, 3), rng.uniform(0.35, 0.65)
        far = np.hypot((xs - ax - side) / 7, (up - at - 0.12 * np.sin(xs * 0.9 + seed)) / tall)
        mix((176, 138, 104), 0.34 * np.clip((1.1 - far) / 0.5, 0, 1))
    return np.concatenate([np.clip(rgb, 0, 1), a[..., 3:]], -1)


def tuft(k, count, reach, tall):
    """Blades of grass about the foot, thickest in front."""
    for i in range(count):
        a = 2 * math.pi * (i + 0.6 * float(k.rng.random())) / count
        r = reach * (0.45 + 0.55 * float(k.rng.random()))
        h = tall * (0.55 + 0.45 * float(k.rng.random()))
        x, y = r * math.cos(a), r * math.sin(a)
        since = len(k.parts)
        mid = (x * 1.25, y * 1.25, h * 0.6)
        k.bar(GRASS[i % len(GRASS)], (x, y, 0), mid, 0.04, 0.032, 5)
        k.bar(GRASS[i % len(GRASS)], mid, (x * 1.75, y * 1.75, h), 0.032, 0.008, 5)
        k.join(since)


def takeoff():
    """The beam stands across the line, along x here: two lattice legs on concrete, a girder, three insulators."""
    k = Steel(34)
    beam = TAKEOFF - 1.12
    for s in (-1, 1):
        x = s * 2.25
        k.feet.append((x, 0))
        k.block(STONE, x, 0, 0, 0.95, 0.95, 0.34, 0.86)
        since = len(k.parts)
        wide = lambda z: 0.34 - 0.2 * z / beam
        steps = np.linspace(0.3, beam, 5)
        for lo, hi in zip(steps, steps[1:]):
            for q in (-1, 1):
                k.bar(STEEL_D, (x - 0.16, q * wide(lo), lo), (x - 0.16, -q * wide(hi), hi), 0.05)
                k.bar(STEEL_D, (x - q * 0.16, -wide(lo), lo), (x + q * 0.16, -wide(hi), hi), 0.05)
        k.join(since)
        since = len(k.parts)
        for dx in (-0.16, 0.16):
            for q in (-1, 1):
                k.bar(STEEL_L if q < 0 else STEEL, (x + dx, q * wide(0.3), 0.3), (x + dx, q * wide(beam), beam), 0.085)
        k.join(since)
    since = len(k.parts)
    ends = np.linspace(-2.5, 2.5, 9)
    for i, (lo, hi) in enumerate(zip(ends, ends[1:])):
        z0, z1 = (beam, beam + 0.36) if i % 2 else (beam + 0.36, beam)
        for y in (-0.15, 0.15):
            k.bar(STEEL_D, (lo, y, z0), (hi, y, z1), 0.045)
    k.join(since)
    for z in (beam, beam + 0.36):
        for y in (-0.15, 0.15):
            k.block(STEEL_L if y < 0 else STEEL, 0, y, z - 0.055, 5.1, 0.11, 0.11)
    k.block(STEEL_L, 0, 0, beam + 0.4, 5.1, 0.42, 0.06)
    k.lies(((-2.5, 0, beam + 0.46), (2.5, 0, beam + 0.46)), ((-2.25, 0, 0.34), (-1.95, 0, 0.34)), ((1.95, 0, 0.34), (2.25, 0, 0.34)))
    for x in TAKEOFF_AT:
        k.discs((x, 0, beam + 0.46), (x, 0, TAKEOFF - 0.08), 0.22, 4)
        k.bar(CAP, (x, 0, TAKEOFF - 0.08), (x, 0, TAKEOFF + 0.03), 0.12, n=8)
    return k


def stay_anchor():
    k = Steel(35)
    k.block(STONE, 0, 0, 0, 0.95, 0.95, 0.1, 0.94)
    k.block(STONE, 0, 0, 0.1, 0.72, 0.72, 0.24, 0.82)
    k.bar(STEEL_D, (0, 0, 0.3), (0, 0, STAY), 0.06, n=8)
    k.lies(((-0.25, 0, 0.34), (0.25, 0, 0.34)))
    k.bar(STEEL_L, (-0.09, 0, STAY), (0.09, 0, STAY), 0.075, n=10)
    tuft(k, 9, 0.62, 0.3)
    return k


def mast(bracket=True, near=False, end_on=False):
    """The bracket reaches along +x; `near`: it reaches away from the viewer, who would see the steady arm of
    the others in line with the strut, so its own is short and steep; `end_on`: it points along the view, so the post turns its laced side
    to the viewer and the bracket is a pair of stays, spread at the post and meeting over the wire."""
    k = Steel(33)
    k.block(STONE, 0, 0, 0, 0.72, 0.72, 0.3, 0.86)
    # two channels laced together
    since = len(k.parts)
    n = 9
    for i in range(n):
        lo, hi = 0.3 + (MAST - 0.4) * i / n, 0.3 + (MAST - 0.4) * (i + 1) / n
        for y in (-0.1, 0.1):
            a, b = (-0.15, 0.15) if i % 2 else (0.15, -0.15)
            k.bar(STEEL_D, *(((y, a, lo), (y, b, hi)) if end_on else ((a, y, lo), (b, y, hi))), 0.04)
    k.join(since)
    for x in (-0.17, 0.17):
        if end_on:
            k.block(STEEL_L if x < 0 else STEEL, 0, x, 0.3, 0.3, 0.1, MAST - 0.3)
        else:
            k.block(STEEL_L if x < 0 else STEEL, x, 0, 0.3, 0.1, 0.3, MAST - 0.3)
    k.block(STEEL_D, 0, 0, MAST, *((0.36, 0.5) if end_on else (0.5, 0.36)), 0.07)
    k.lies(((-0.2, 0, MAST + 0.07), (0.2, 0, MAST + 0.07)), ((-0.3, 0, 0.3), (0.3, 0, 0.3)))
    if not bracket:
        return k
    # upper tube to the carrier wire, the strut under it, the arm that steadies the contact wire
    top, low = CARRIER + 0.25, CONTACT + 0.1
    if end_on:
        tip = Vector((REACH, 0, CARRIER + 0.02))
        for z in (top, low):
            k.block(STEEL_D, 0.2, 0, z - 0.05, 0.1, 1.7, 0.1)
            for s in (-1, 1):
                foot = Vector((0.25, s * 0.8, z))
                a, b = foot.lerp(tip, 0.04), foot.lerp(tip, 0.24)
                k.discs(tuple(a), tuple(b), 0.13, 4)
                if z == top:
                    k.bar(STEEL_L, tuple(b), tuple(tip), 0.06, n=6)
                    k.lies((tuple(a), tuple(tip)))
                else:
                    k.bar(STEEL_L, tuple(b), (REACH, s * 0.07, CONTACT + 0.12), 0.055, n=6)
        k.bar(STEEL, (REACH, 0, CONTACT + 0.12), tuple(tip), 0.045, n=6)
        k.block(STEEL_D, REACH, 0, CONTACT - 0.06, 0.18, 0.24, 0.2)
        k.discs((REACH, 0, CARRIER - 0.1), (REACH, 0, CARRIER + 0.16), 0.11, 2)
        return k
    for z in (top, low):
        k.discs((0.22, 0, z), (0.72, 0, z + (0.05 if z == low else -0.05)), 0.13, 4)
    k.bar(STEEL_L, (0.72, 0, top - 0.05), (REACH, 0, CARRIER + 0.04), 0.055, n=6)
    k.bar(STEEL_L, (0.72, 0, low + 0.05), (REACH - 0.25, 0, CARRIER - 0.02), 0.06, n=6)
    k.lies(((0.22, 0, top + 0.05), (REACH, 0, CARRIER + 0.09)), ((0.22, 0, low + 0.08), (REACH - 0.25, 0, CARRIER + 0.02)))
    if near:
        # seen from behind it slants down from the strut's outer half and ends in a small clip on top of the wire
        a, b = Vector((2.15, 0, low + 0.79)), Vector((REACH - 0.04, 0, CONTACT + 0.2))
        k.lies((tuple(a), tuple(b)))
        k.bar(STEEL, tuple(a), tuple(b), 0.046, n=6)
        k.block(STEEL_D, a.x, 0, a.z - 0.07, 0.14, 0.14, 0.14)
        k.block(STEEL_D, REACH, 0, CONTACT + 0.06, 0.1, 0.14, 0.16)
        k.discs((REACH, 0, CARRIER - 0.1), (REACH, 0, CARRIER + 0.16), 0.11, 2)
        return k
    k.lies(((1.35, 0, low + 0.4), (REACH - 0.15, 0, low + 0.46)))
    k.bar(STEEL, (1.35, 0, low + 0.36), (REACH - 0.15, 0, low + 0.42), 0.042, n=6)
    k.bar(STEEL_D, (REACH - 0.75, 0, low + 0.41), (REACH, 0, CONTACT + 0.03), 0.04, n=6)
    k.bar(GLASS, (REACH, 0, CARRIER - 0.06), (REACH, 0, CARRIER + 0.1), 0.075, n=8)
    return k


LIFT = 2.0  # what hangs on a wall is modelled this far up, for the camera


def shed_anchor():
    """The wall stands across the line, which leaves along +x."""
    k = Steel(36)
    z = LIFT
    k.block(STEEL_D, 0.03, 0, z - 0.3, 0.06, 0.5, 1.05)
    k.block(STEEL, 0.07, 0, z - 0.24, 0.05, 0.26, 0.93)
    for h in (0, WALL_CARRIER):
        k.bar(STEEL_L, (0.08, 0, z + h), (0.2, 0, z + h), 0.05, n=8)
        k.discs((0.17, 0, z + h), (WALL_OUT - 0.06, 0, z + h), 0.115, 3)
        k.bar(CAP, (WALL_OUT - 0.08, 0, z + h), (WALL_OUT, 0, z + h), 0.05, n=8)
    for y in (-0.19, 0.19):
        for h in (-0.22, 0.67):
            k.bar(STEEL_L, (0.06, y, z + h), (0.1, y, z + h), 0.035, n=6)
    return k


def service_bracket():
    k = Steel(37)
    z, out = LIFT, 0.5
    k.block(STEEL_D, 0.03 - out, 0, z - 0.42, 0.06, 0.26, 0.42)
    since = len(k.parts)
    k.bar(STEEL, (0.05 - out, 0, z - 0.2), (0.04, 0, z - 0.2), 0.045, n=6)
    k.bar(STEEL, (0.05 - out, 0, z - 0.4), (-0.12, 0, z - 0.2), 0.03, n=6)
    k.join(since)
    k.bar(GLASS, (0, 0, z - 0.2), (0, 0, z), 0.1, 0.075, n=8)
    return k


def plant_bracket(half):
    """The steel on a plant's wall its wires start from, on three insulators like the gantry's: the wall stands across
    the line, which leaves along +x. Anchored on the wall at the beam's height."""
    k = Steel(39)
    z, out = LIFT, PLANT_OUT
    arms = (-half * 0.72, half * 0.72)
    for y in arms:
        k.block(STEEL_D, 0.03, y, z - 0.62, 0.06, 0.24, 0.8)
        since = len(k.parts)
        k.bar(STEEL, (0.05, y, z - 0.5), (out - 0.02, y, z - 0.06), 0.05, n=6)
        k.block(STEEL, out / 2, y, z - 0.09, out, 0.12, 0.12)
        k.join(since)
    long = 2 * half + 0.5
    k.block(STEEL, out, 0, z - 0.1, 0.13, long, 0.2)
    k.block(STEEL_L, out, 0, z + 0.1, 0.34, long, 0.06)
    for y in (-half, 0, half):
        k.discs((out, y, z + 0.16), (out, y, z + PLANT_UP - 0.08), 0.2, 4)
        k.bar(CAP, (out, y, z + PLANT_UP - 0.08), (out, y, z + PLANT_UP + 0.03), 0.11, n=8)
    return k


def lv_insulators():
    k = Steel(38)
    z = LIFT
    k.block(STEEL_D, 0, 0, z - 0.09, 0.16, 2 * LV_OUT + 0.36, 0.13)
    k.block(STEEL, 0.12, 0, z - 0.3, 0.1, 0.3, 0.5)
    for s in (-1, 1):
        y = s * LV_OUT
        k.bar(STEEL_D, (0, y, z), (0, y, z + 0.12), 0.05, n=8)
        for h, r, c in ((0.08, 0.19, BROWN), (0.24, 0.165, BROWN), (0.4, 0.14, BROWN), (0.52, 0.1, GLASS)):
            k.bar(c, (0, y, z + h), (0, y, z + h + 0.12), r, r * 0.8, n=12)
    return k


def mast_end(sideways):
    """The wires leave along +x. `sideways`: seen along them, so the post turns its laced side to the viewer."""
    k = mast(False, end_on=sideways)
    for z in (CARRIER, CONTACT):
        k.block(STEEL_D, 0, 0, z - 0.11, 0.5, 0.42, 0.22)
        k.bar(STEEL, (0.2, 0, z), (0.36, 0, z), 0.05, n=8)
        k.discs((0.32, 0, z), (END_REACH - 0.1, 0, z), 0.15, 4)
        k.bar(CAP, (END_REACH - 0.12, 0, z), (END_REACH, 0, z), 0.06, n=8)
        k.lies(((0.2, 0, z + 0.14), (END_REACH - 0.1, 0, z + 0.14)))
    return k


def turned(kit, angle):
    """The map's angle from +x towards +y: Blender's y is the map's -y."""
    turn = Matrix.Rotation(-angle, 4, 'Z')
    yard.moved(kit, 0, turn)
    kit.snow = [(turn @ a, turn @ b) for a, b in kit.snow]
    kit.feet = [(turn @ Vector((x, y, 0))).to_2d() for x, y in kit.feet]
    return kit


def marks(kit, ax, ay):
    """Where snow lies in a picture, as lines in its texels: assets/source/season-2026-12-23/roof_snow.py draws them."""
    up = boats.TILE * math.cos(math.radians(30)) * TEXELS
    at = lambda p: [round((p.x + p.y) * 32 * TEXELS + ax, 1), round((p.x - p.y) * 16 * TEXELS - p.z * up + ay, 1)]
    return [at(a) + at(b) for a, b in kit.snow]


def pictures():
    q = math.pi / 2
    for name, make in (
        ('pylon', pylon),
    ):
        # built with the arms along x, across a line that runs along y
        yield f'{name}-x', name, turned(make(), q)
        yield f'{name}-y', name, make()
    yield 'pylon_far-x', 'pylon_far', turned(pylon_far((1, 2)), q)
    yield 'pylon_far-y', 'pylon_far', pylon_far((0, 1))
    for name, make in (
        ('takeoff', lambda side, line: takeoff()),
        ('power_line', lambda side, line: power_line(side=side)),
        ('power_line_corner', lambda side, line: power_line(side=side, double=True)),
        ('power_line_tall', lambda side, line: power_line(TALL, TALL_ARM, side, legs='along' if line == 'yx' else 'across')),
    ):
        # (where the line runs across the screen, legs spread across it would stand in line with the view)
        # which way the line runs: along x, along y, towards +x and +y (down the screen), towards +x and -y (across it)
        for line, turn, side in (('x', q, -1), ('y', 0, 1), ('xy', -q / 2, 1), ('yx', q / 2, 1)):
            yield f'{name}-{line}', name, turned(make(side, line), turn)
    for i in range(TAP_TURNS):
        yield f'pylon_tap-{i}', 'pylon_tap', pylon_tap(i)
    for i in range(MAST_TURNS):
        angle = i * 2 * math.pi / MAST_TURNS
        kit = turned(mast(near=7 <= i <= 13, end_on=i in END_ON), angle)
        kit.track = angle
        yield f'mast-{i}', 'mast', kit
    yield 'mast_post', 'mast', mast(False)
    for i in range(MAST_TURNS):
        yield f'mast_end-{i}', 'mast_end', turned(mast_end(i in END_ON), i * 2 * math.pi / MAST_TURNS)
    yield 'stay_anchor', 'stay_anchor', stay_anchor()
    yield 'shed_anchor-x', 'shed_anchor', shed_anchor()
    yield 'shed_anchor-y', 'shed_anchor', turned(shed_anchor(), q)
    yield 'service_bracket', 'service_bracket', service_bracket()
    yield 'lv_insulators', 'lv_insulators', lv_insulators()
    for name, half in PLANT_HALF.items():
        yield f'{name}-x', 'plant_bracket', plant_bracket(half)
        yield f'{name}-y', 'plant_bracket', turned(plant_bracket(half), q)


ON_WALL = ('shed_anchor', 'service_bracket', 'lv_insulators', 'plant_bracket')


def on_wall(a, near=1.0):
    """With the shadow it casts close by on its wall, to the lower right, the light being upper left."""
    dark = np.zeros(a.shape[:2])
    dx, dy = round(1.0 * near * TEXELS), round(1.3 * near * TEXELS)
    dark[dy:, dx:] = a[:-dy, :-dx, 3]
    dark = np.maximum(dark, a[..., 3])
    for _ in range(3):
        dark = (dark + np.roll(dark, 1, 0) + np.roll(dark, -1, 0) + np.roll(dark, 1, 1) + np.roll(dark, -1, 1)) / 5
    dark = np.where(dark > 0.1, dark * 0.5, 0)[..., None]
    top = a[..., 3:4]
    all_ = top + dark * (1 - top)
    rgb = a[..., :3] * top + SHADE_RGB * dark * (1 - top)
    return np.concatenate([np.where(all_ > 0, rgb / np.maximum(all_, 1e-6), 0), all_], -1)


def whole(alpha):
    """Where the picture is, without the flecks at a shadow's faded end that hang on nothing."""
    there, seen = alpha > 0, np.pad(alpha > 0.3, 1)
    while True:
        grown = seen.copy()
        for axis in (0, 1):
            grown |= np.roll(seen, 1, axis) | np.roll(seen, -1, axis)
        grown[1:-1, 1:-1] &= there
        grown[[0, -1]] = grown[:, [0, -1]] = False
        if (grown == seen).all():
            return seen[1:-1, 1:-1]
        seen = grown


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--only', default='pylon,pylon_far,pylon_tap,power_line,power_line_corner,power_line_tall,mast,mast_end,takeoff,stay_anchor,shed_anchor,service_bracket,lv_insulators,plant_bracket')
    p.add_argument('--samples', type=int, default=48)
    p.add_argument('--marks', action='store_true', help='draw nothing: only say again where snow lies')
    o = p.parse_args(sys.argv[1:])
    os.makedirs(o.out, exist_ok=True)
    tmp, listed = os.path.join(o.out, '.shot.png'), os.path.join(o.out, 'electric.json')
    meta = {}
    if os.path.exists(listed):
        with open(listed) as f:
            meta = json.load(f)
    for name, kind, kit in pictures():
        if kind not in o.only.split(','):
            continue
        if o.marks:
            if kind in ON_WALL:
                continue
            meta[name]['snow'] = marks(kit, meta[name]['ax'], meta[name]['ay'])
            continue
        (a,), ax, ay, _ = harbour.shoot(kit, [0], o.samples, tmp)
        if kind in ON_WALL:
            out, x, y = harbour.trim(a if kind == 'lv_insulators' else on_wall(a, 0.5 if 'small' in name else 1.0), ax, ay - LIFT * boats.TILE * math.cos(math.radians(30)) / TILE_M * TEXELS)
            boats.save(os.path.join(o.out, f'{name}.png'), out)
            meta[name] = {'w': out.shape[1], 'h': out.shape[0], 'ax': round(x), 'ay': round(y)}
            print(name, meta[name], flush=True)
            continue
        if kind == 'pylon_far':
            a = softened(a)
        if kind in ('mast', 'mast_end'):
            a = weathered(a, ax, ay, sum(map(ord, name)))
        if kind == 'pylon_tap':
            out, x, y = harbour.trim(a, ax, ay)
            boats.save(os.path.join(o.out, f'{name}.png'), out)
            meta[name] = {'w': out.shape[1], 'h': out.shape[0], 'ax': round(x), 'ay': round(y), 'snow': marks(kit, x, y)}
            print(name, meta[name], flush=True)
            continue
        # room for the shadow, which falls to the lower right
        deep, reach = SHADE[kind]
        out_x, out_y = math.ceil(0.7 * 32 * TEXELS * reach) + 16, math.ceil(1.3 * 16 * TEXELS * reach) + 16
        side = math.ceil(CONTACT_SHADE[kind][0] * 32 * TEXELS * 2.4)  # and, to the left, for the dark at the foot
        a = np.pad(a, ((0, out_y), (side, out_x), (0, 0)))
        ax += side
        h, w = a.shape[:2]
        ys, xs = np.mgrid[0:h, 0:w].astype(float)
        sx, sy = (xs - ax) / TEXELS / 32, (ys - ay) / TEXELS / 16
        gx, gy = (sx + sy) / 2, (sx - sy) / 2  # the ground there, in Blender's x and y
        sun, boats.SUN = boats.SUN, CAST
        dark = yard.shadow(kit, 0, h, w, ax, ay)
        boats.SUN = sun
        dark[:14] = dark[-14:] = dark[:, :14] = dark[:, -14:] = 0  # the blur below runs round the edges
        for _ in range(4):
            dark = (dark + np.roll(dark, 3, 0) + np.roll(dark, -3, 0) + np.roll(dark, 3, 1) + np.roll(dark, -3, 1)) / 5
        along = (gx - 0.3 * gy) / 1.09
        dark = dark * deep * np.clip(1 - np.clip(along, 0, None) / reach, 0, 1) ** 0.8
        if kit.track is not None:
            out_m = (gx * math.cos(kit.track) - gy * math.sin(kit.track)) * TILE_M
            lo, hi, left = BALLAST
            on = np.clip((out_m - lo) / 0.5 + 0.5, 0, 1) * np.clip((hi - out_m) / 0.5 + 0.5, 0, 1)
            dark = dark * (1 - (1 - left) * on)
        spread, patch = CONTACT_SHADE[kind]
        for fx, fy in kit.feet or [(0, 0)]:
            far = np.hypot(gx - fx / TILE_M - 0.012, gy - fy / TILE_M + 0.004)
            dark = np.maximum(dark, patch * np.exp(-((far / spread) ** 2)))
        tone = SHADE_RGB
        top, under = a[..., 3:4], dark[..., None]
        all_ = top + under * (1 - top)
        rgb = a[..., :3] * top + tone * under * (1 - top)
        out = np.concatenate([np.where(all_ > 0, rgb / np.maximum(all_, 1e-6), 0), all_], -1)
        out[..., 3] = np.where(out[..., 3] > 0.065, out[..., 3], 0)
        out[..., 3] *= whole(out[..., 3])
        if name in COLLARS:
            # the farther foot first
            for (fx, fy), grass in zip(sorted(kit.feet or [(0, 0)], key=lambda f: f[0] - f[1]), COLLARS[name]):
                out = collar(out, ax + (fx + fy) * 32 * TEXELS / TILE_M, ay + (fx - fy) * 16 * TEXELS / TILE_M, *grass)
        out, x, y = harbour.trim(out, ax, ay)
        boats.save(os.path.join(o.out, f'{name}.png'), out)
        meta[name] = {'w': out.shape[1], 'h': out.shape[0], 'ax': x, 'ay': y, 'snow': marks(kit, x, y)}
        print(name, meta[name], flush=True)
    with open(listed, 'w') as f:
        json.dump({k: meta[k] for k in sorted(meta)}, f, indent=2)
        f.write('\n')
    if os.path.exists(tmp):
        os.remove(tmp)


if __name__ == '__main__':
    main()
