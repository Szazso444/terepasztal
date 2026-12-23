"""The boats that sail (src/render/sailing.ts), modelled in code and drawn at every heading.

    python render.py --out assets/source/boats-2026-12-22 [--only tug] [--headings 0,6] [--samples 24]

Needs the `bpy` package (Blender 5). Writes <boat>.png, a sheet of COLUMNS frames a row in heading
order, and boats.json with the frame size and the anchor. tools/boat-sprites.mjs packs them.

One unit is one tile. Blender's x is the map's x and its y is the map's -y, so the camera of the
2:1 projection stands at (+x, -y, +z). Heading 0 sails along the map's +x (down to the right on
screen) and headings go on toward +y (down to the left).
"""
import argparse
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HEADINGS = 24
COLUMNS = 6
TEXELS = 4  # to a world pixel, as in the banks atlas
OVER = 2  # drawn this much larger, then averaged
TILE = 32 / math.cos(math.pi / 4)  # world pixels to a unit across the screen
SUN = Vector((-0.42, -0.72, 0.95))  # from the upper left of the screen, a little to the front


def linear(hex_):
    c = [int(hex_[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


WOOD, WOOD_D, WOOD_L = '8a5a34', '5f3d24', 'b98a56'
CREAM, ROPE, DARK = 'd9cba6', '9c8358', '2b2622'
SAIL_BROWN, RED, BLUE = '80452f', 'a83a2c', '3f6f9a'
WHITE, BLACK = 'd3cdbd', '33343a'


def shade(hex_, k):
    return ''.join(f'{min(255, round(int(hex_[i : i + 2], 16) * k)):02x}' for i in (0, 2, 4))


class Boat:
    """Collects quads and triangles by part; a part is one colour and one contour."""

    def __init__(self):
        self.parts = []

    def part(self, color, verts, faces):
        self.parts.append((color, verts, faces))

    def join(self, since):
        """Makes everything added since `since` parts one part, with no contours inside it."""
        first, rest = self.parts[since], self.parts[since + 1 :]
        verts, faces = list(first[1]), list(first[2])
        for _, v, f in rest:
            faces += [tuple(i + len(verts) for i in face) for face in f]
            verts += v
        self.parts[since:] = [(first[0], verts, faces)]

    def box(self, color, x, y, z, sx, sy, sz, taper=1.0):
        """Middle of the bottom at (x, y, z); `taper` narrows the top."""
        v = [
            (x + a * sx / 2 * t, y + b * sy / 2 * t, z + h)
            for h, t in ((0, 1.0), (sz, taper))
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
        f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        self.part(color, v, f)

    def rod(self, color, a, b, r, r2=None, n=8):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.orthogonal().normalized()
        w = d.cross(u)
        r2 = r if r2 is None else r2
        v = []
        for p, rr in ((a, r), (b, r2)):
            for k in range(n):
                t = 2 * math.pi * k / n
                v.append(tuple(p + (u * math.cos(t) + w * math.sin(t)) * rr))
        f = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
        f += [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
        self.part(color, v, f)

    def ball(self, color, x, y, z, r, squash=1.0, n=10):
        v, f = [], []
        for i in range(n // 2 + 1):
            p = math.pi * i / (n // 2)
            for k in range(n):
                t = 2 * math.pi * k / n
                v.append(
                    (
                        x + r * math.sin(p) * math.cos(t),
                        y + r * math.sin(p) * math.sin(t),
                        z + r * squash * math.cos(p),
                    )
                )
        for i in range(n // 2):
            for k in range(n):
                a, b = i * n + k, i * n + (k + 1) % n
                f.append((a, b, b + n, a + n))
        self.part(color, v, f)

    def hull(self, length, beam, height, bands, rim, inside, floor, fore=2.0, aft=5.0, rise=0.5, stern=0.72):
        """A hull lofted along x: `fore` and `aft` say how full the plan is at each end, `rise` how
        far the sheer climbs to the bow, `stern` the transom's share of the beam."""
        n = 22
        xs = [-length / 2 + length * i / n for i in range(n + 1)]

        def half(x):
            t = x / (length / 2)
            if t >= 0:
                return beam / 2 * max(0.0, 1 - t**fore)
            return beam / 2 * (1 - (1 - stern) * (-t) ** aft)

        def sheer(x):
            t = x / (length / 2)
            return height * (1 + (rise if t > 0 else rise * 0.45) * t * t)

        self.half, self.sheer = half, sheer
        low = 0.8  # the waterline is narrower than the gunwale
        # a band is laid of planks, each a shade off its neighbour
        planks = []
        for share, color in bands:
            count = max(1, round(share * height / 0.026))
            planks += [(share / count, shade(color, 1 - 0.09 * (k % 2))) for k in range(count)]
        rows = [0.0]
        for share, _ in planks:
            rows.append(rows[-1] + share)

        def ring(share):
            pts = []
            for side in (1, -1):
                line = []
                for x in xs:
                    k = low + (1 - low) * share**0.7
                    # the stem rakes forward, the transom a little back
                    rake = 0.05 * length * (1 - share) * max(0.0, x / (length / 2)) ** 3
                    line.append((x - rake, side * half(x) * k, sheer(x) * share - 0.012 * (1 - share)))
                pts.append(line)
            return pts[0] + pts[1][::-1]

        for (a, b), (_, color) in zip(zip(rows, rows[1:]), planks):
            lo, hi = ring(a), ring(b)
            m = len(lo)
            f = [(k, (k + 1) % m, m + (k + 1) % m, m + k) for k in range(m)]
            self.part(color, lo + hi, f)
        # the gunwale, the inner side and the floor
        w = 0.018
        top = ring(1.0)
        m = len(top)
        inner = []
        for x, y, z in top:
            h = max(abs(y) - w, 0.0)
            inner.append((max(-length / 2 + w, min(length / 2 - 2.2 * w, x)), math.copysign(h, y), z))
        self.part(rim, [(x, y, z + 0.006) for x, y, z in top + inner],
                  [(k, m + k, m + (k + 1) % m, (k + 1) % m) for k in range(m)])
        deep = [(x, y * 0.93, floor) for x, y, _ in inner]
        self.part(inside[0], inner + deep, [(k, m + k, m + (k + 1) % m, (k + 1) % m) for k in range(m)])
        half_m = m // 2
        for k in range(half_m - 1):
            quad = [deep[k], deep[k + 1], deep[m - 2 - k], deep[m - 1 - k]]
            self.part(shade(inside[1], 1 - 0.07 * (k % 2)), quad, [(0, 1, 2, 3)])

    def person(self, x, y, z, coat, hat):
        self.rod(coat, (x, y, z), (x, y, z + 0.09), 0.036, 0.027)
        self.ball('c99a74', x, y, z + 0.112, 0.022)
        n = len(self.parts)
        self.rod(hat, (x, y, z + 0.12), (x, y, z + 0.127), 0.034)
        self.ball(hat, x, y, z + 0.13, 0.021, 0.85)
        self.join(n)


def fishing(hull, band, sail):
    b = Boat()
    b.hull(0.78, 0.27, 0.115, [(0.2, WOOD_D), (0.5, hull), (0.3, band)], WOOD_L, (WOOD_D, WOOD), 0.035)
    for x in (-0.16, 0.2):
        b.box(WOOD_L, x, 0, 0.082, 0.045, 0.225 if x < 0 else 0.2, 0.012)
    b.rod(WOOD, (0.1, 0, 0.03), (0.1, 0, 0.62), 0.013, 0.008)
    # the sail is furled on its yard, slung fore and aft
    b.rod(WOOD, (0.3, 0, 0.29), (-0.27, 0, 0.36), 0.009)
    n = len(b.parts)
    for k in range(15):
        x = 0.255 - k * 0.035
        z = 0.29 + (0.3 - x) * 0.123 - 0.02
        b.ball(sail, x, 0, z, 0.027 + 0.008 * abs(math.sin(k * 1.1)), 0.95)
    b.join(n)
    for end in ((0.37, 0, 0.17), (-0.34, 0.07, 0.13), (-0.34, -0.07, 0.13)):
        b.rod(ROPE, (0.1, 0, 0.6), end, 0.0035, n=5)
    # nets over the side, a basket, the fisherman at the tiller
    n = len(b.parts)
    for k in range(8):
        b.ball(ROPE, -0.05 + 0.022 * k, -0.12 - 0.008 * (k % 2), 0.1 - 0.02 * (k % 3), 0.026, 1.1)
    b.join(n)
    b.rod('a67c48', (0.02, 0.05, 0.035), (0.02, 0.05, 0.085), 0.034, 0.04)
    b.person(-0.25, 0.0, 0.06, '3c4a5c', '6d5a3c')
    b.rod(WOOD_L, (-0.24, 0.02, 0.12), (-0.38, 0, 0.15), 0.007, n=6)
    return b


def dinghy():
    b = Boat()
    b.hull(0.62, 0.23, 0.095, [(0.25, WOOD_D), (0.75, WOOD)], WOOD_L, (WOOD_D, WOOD), 0.035)
    b.box(WOOD_L, -0.02, 0, 0.07, 0.04, 0.19, 0.012)
    b.rod(WOOD_L, (0.09, 0, 0.03), (0.09, 0, 0.74), 0.011, 0.006)
    b.rod(WOOD_L, (0.09, 0, 0.14), (-0.27, 0.035, 0.15), 0.008)

    def sheet(tack, head, clew, belly, n=8):
        """A triangular sail with a belly to one side."""
        tack, head, clew = Vector(tack), Vector(head), Vector(clew)
        v, f = [], []
        for i in range(n + 1):
            for j in range(n + 1):
                t = i / n
                p = tack.lerp(head, t).lerp(clew.lerp(head, t), j / n)
                p.y += belly * math.sin(math.pi * j / n) * (1 - t) ** 0.6 * (0.4 + 0.6 * math.sin(math.pi * min(1, t + 0.25)))
                v.append(tuple(p))
        for i in range(n):
            for j in range(n):
                a = i * (n + 1) + j
                f.append((a, a + 1, a + n + 2, a + n + 1))
        b.part(CREAM, v, f)

    sheet((0.075, 0, 0.17), (0.085, 0, 0.72), (-0.27, 0.035, 0.17), 0.05)
    sheet((0.3, 0, 0.14), (0.095, 0, 0.6), (0.1, 0.03, 0.16), 0.03)
    b.person(-0.2, -0.03, 0.05, 'b6543c', 'c9b27c')
    return b


def tug():
    b = Boat()
    b.hull(1.0, 0.36, 0.13, [(0.24, RED), (0.62, BLACK), (0.14, WHITE)], WOOD_L, (BLACK, WOOD_L), 0.1,
           fore=2.4, aft=3.0, rise=0.62, stern=0.62)
    b.box(WHITE, 0.09, 0, 0.1, 0.32, 0.2, 0.13)
    b.box(CREAM, 0.09, 0, 0.23, 0.35, 0.23, 0.012)
    b.box(WHITE, 0.17, 0, 0.242, 0.13, 0.16, 0.115)
    b.box('b9ad8c', 0.17, 0, 0.357, 0.165, 0.19, 0.014)
    glass = '49616b'
    for s in (1, -1):
        for x in (0.135, 0.2):
            b.box(glass, x, s * 0.0805, 0.285, 0.042, 0.004, 0.045)
        for x in (-0.02, 0.06, 0.14, 0.21):
            b.ball(glass, x, s * 0.1, 0.175, 0.014)
    for y in (-0.048, 0.0, 0.048):
        b.box(glass, 0.2355, y, 0.285, 0.004, 0.036, 0.045)
        b.box(glass, 0.1045, y, 0.29, 0.004, 0.03, 0.04)
    b.rod(RED, (0.0, 0, 0.24), (-0.012, 0, 0.47), 0.043, 0.041, n=14)
    b.rod(WHITE, (-0.009, 0, 0.41), (-0.0105, 0, 0.437), 0.0445, 0.0445, n=14)
    b.rod(BLACK, (-0.0105, 0, 0.437), (-0.013, 0, 0.485), 0.045, 0.045, n=14)
    b.rod(WOOD_L, (0.3, 0, 0.13), (0.3, 0, 0.42), 0.008, 0.005)
    # towing bitts, a coil of rope and the tyres of the rubbing strake
    b.box(DARK, -0.24, 0, 0.1, 0.03, 0.12, 0.06)
    for k in range(3):
        b.rod(ROPE, (-0.34, 0, 0.1 + 0.014 * k), (-0.34, 0, 0.112 + 0.014 * k), 0.05 - 0.006 * k, n=12)
    for s in (1, -1):
        for x in (-0.3, -0.1, 0.1, 0.27):
            y = b.half(x) * 0.99
            b.rod(DARK, (x, s * y, 0.085), (x, s * (y + 0.018), 0.085), 0.034, n=10)
    b.person(-0.16, 0.075, 0.1, '44566b', '2e3440')
    return b


def barge():
    b = Boat()
    b.hull(1.32, 0.34, 0.105, [(0.3, '3d2c20'), (0.7, '5b4029')], WOOD, (WOOD_D, WOOD), 0.075,
           fore=4.5, aft=6.0, rise=0.32, stern=0.6)
    b.box(WOOD_D, 0.04, 0, 0.075, 0.82, 0.25, 0.05)
    rng = np.random.default_rng(5)
    n = len(b.parts)
    for i in range(150):
        x = rng.uniform(-0.33, 0.41)
        y = rng.uniform(-0.1, 0.1)
        top = 0.045 * (1 - (y / 0.13) ** 2) * (0.75 + 0.25 * math.sin(x * 17))
        b.ball('34353b', x, y, 0.105 + top, rng.uniform(0.022, 0.036), 0.8, n=6)
    b.join(n)
    # the hut at the stern with its stove pipe, and the steersman behind it
    b.box('7d3b2c', -0.45, 0, 0.075, 0.13, 0.2, 0.11)
    b.box(CREAM, -0.45, 0, 0.185, 0.16, 0.23, 0.014)
    for s in (1, -1):
        b.box('49616b', -0.45, s * 0.1005, 0.115, 0.05, 0.004, 0.04)
    b.rod(BLACK, (-0.42, 0.06, 0.19), (-0.42, 0.06, 0.27), 0.012)
    b.person(-0.57, 0, 0.08, '5a4a3a', '3c3a36')
    b.rod(WOOD_L, (-0.56, 0, 0.17), (-0.68, 0, 0.16), 0.008, n=6)
    b.rod(ROPE, (0.55, 0, 0.115), (0.55, 0, 0.13), 0.035, n=10)
    return b


#: where a boat's lantern hangs, and its watts
LANTERNS = {
    'fishing_brown': ((0.02, 0, 0.5), 2.4), 'fishing_blue': ((0.02, 0, 0.5), 2.4), 'tug': ((0.05, 0, 0.52), 2.6), 'barge': ((0, 0, 0.32), 1.6),
}
BOATS = {
    'fishing_brown': lambda: fishing(WOOD, WOOD_L, SAIL_BROWN),
    'fishing_blue': lambda: fishing(WHITE, BLUE, SAIL_BROWN),
    'tug': tug,
    'dinghy': dinghy,
    'barge': barge,
}


def material(color, flat):
    m = bpy.data.materials.new('m')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    sh = nodes.new('ShaderNodeEmission' if flat else 'ShaderNodeBsdfDiffuse')
    sh.inputs['Color'].default_value = (*color, 1)
    links.new(sh.outputs[0], out.inputs['Surface'])
    return m


def build(boat, flat):
    """The boat's mesh; `flat` gives each part a colour of its own to find the contours by."""
    objects = []
    root = bpy.data.objects.new('root', None)
    bpy.context.scene.collection.objects.link(root)
    for n, (color, verts, faces) in enumerate(boat.parts):
        mesh = bpy.data.meshes.new('part')
        mesh.from_pydata([tuple(v) for v in verts], [], faces)
        mesh.validate()
        tone = [((n * 37 + 11) % 97) / 97, ((n * 61 + 29) % 89) / 89, ((n * 17 + 5) % 83) / 83] if flat else linear(color)
        mesh.materials.append(material(tone, flat))
        ob = bpy.data.objects.new('part', mesh)
        ob.parent = root
        bpy.context.scene.collection.objects.link(ob)
        objects.append(ob)
    return root, objects


#: at night: a lantern's light, and the cool light of the sky along the edges that turn from it
WARM, COOL = (1.0, 0.56, 0.2), (0.42, 0.6, 1.0)


def by_night(s, root, lamps):
    """Puts the sun out: `lamps` (place, watts) turn with `root`, and a faint moon stands behind."""
    next(n for n in s.world.node_tree.nodes if n.type == 'BACKGROUND').inputs['Strength'].default_value = 0.0
    sun = next(ob for ob in s.collection.objects if ob.type == 'LIGHT')
    sun.data.energy, sun.data.color, sun.data.angle = 0.8, COOL, 0.3
    sun.rotation_euler = Vector((0.15, 1.0, 0.42)).to_track_quat('Z', 'Y').to_euler()
    for place, watts in lamps:
        light = bpy.data.lights.new('lamp', 'POINT')
        light.energy, light.color, light.shadow_soft_size = watts, WARM, 0.03
        ob = bpy.data.objects.new('lamp', light)
        ob.location, ob.parent = place, root
        s.collection.objects.link(ob)


def glowing(a):
    """A picture of light to be added: as much of it as there is light, none where it is dark."""
    rgb = np.clip(a[..., :3] * a[..., 3:4], 0, 1)
    most = rgb.max(-1, keepdims=True)
    most = np.where(most > 0.03, most, 0)
    return np.concatenate([np.where(most > 0, rgb / np.maximum(most, 1e-6), 0), most], -1)


def scene(size, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 3
    s.render.film_transparent = True
    s.render.resolution_x, s.render.resolution_y = size
    s.render.resolution_percentage = 100
    s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.dither_intensity = 0
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.62, 0.72, 0.86, 1)
    bg.inputs['Strength'].default_value = 0.62
    s.world = world
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.1
    sun.angle = 0.12
    sun.color = (1, 0.94, 0.83)
    lamp = bpy.data.objects.new('sun', sun)
    lamp.rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler()
    s.collection.objects.link(lamp)
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    ob = bpy.data.objects.new('cam', cam)
    s.collection.objects.link(ob)
    s.camera = ob
    return s, ob


def aim(s, cam, size, anchor):
    """The 2:1 camera with the map point (0, 0, 0) at `anchor`, in drawn pixels from the top left."""
    px = TILE * TEXELS * OVER
    w, h = size
    cam.data.ortho_scale = max(w, h) / px
    back = Vector((1, -1, math.sqrt(2) * math.tan(math.radians(30)))).normalized()
    right = Vector((1, 1, 0)).normalized()
    up = back.cross(right).normalized()
    m = Matrix((right, up, back)).transposed().to_4x4()
    mid = right * ((w / 2 - anchor[0]) / px) + up * (-(h / 2 - anchor[1]) / px)
    m.translation = mid + back * 6
    cam.matrix_world = m


def shoot(s, path):
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[::-1].copy()


def contours(beauty, ids):
    """Dark lines where one part meets another and round the whole boat, then the picture at its size."""
    inside = ids[..., 3] > 0.5
    key = np.where(inside[..., None], ids[..., :3], -1)
    edge = np.zeros(inside.shape, bool)
    for axis in (0, 1):
        d = np.abs(np.diff(key, axis=axis)).max(-1) > 0.004
        if axis == 0:
            edge[1:] |= d
        else:
            edge[:, 1:] |= d
    grown = inside.copy()
    for _ in range(OVER):
        g = grown.copy()
        g[1:] |= grown[:-1]
        g[:-1] |= grown[1:]
        g[:, 1:] |= grown[:, :-1]
        g[:, :-1] |= grown[:, 1:]
        grown = g
    rim = grown & ~inside
    a = beauty[..., 3:4]
    rgb = np.where(a > 0, beauty[..., :3], 0)
    line = edge & inside
    rgb[line] *= np.array([0.42, 0.38, 0.37])
    rgb[rim] = np.array([44, 33, 27]) / 255
    alpha = np.where(rim, 0.92, inside.astype(np.float32))
    pre = np.concatenate([rgb * alpha[..., None], alpha[..., None]], -1)
    h, w = alpha.shape
    pre = pre.reshape(h // OVER, OVER, w // OVER, OVER, 4).mean((1, 3))
    out = pre.copy()
    out[..., :3] = np.where(pre[..., 3:4] > 0, pre[..., :3] / np.maximum(pre[..., 3:4], 1e-6), 0)
    return out


def save(path, a):
    h, w, _ = a.shape
    img = bpy.data.images.new('out', w, h, alpha=True)
    img.alpha_mode = 'STRAIGHT'
    img.pixels.foreach_set(np.clip(a[::-1], 0, 1).astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--only', default='')
    p.add_argument('--headings', default='')
    p.add_argument('--samples', type=int, default=24)
    p.add_argument('--lit', action='store_true', help='draw <boat>_lit.png alone: the light on it at night')
    o = p.parse_args(sys.argv[1:])
    os.makedirs(o.out, exist_ok=True)
    tmp = os.path.join(o.out, '.shot.png')
    names = [n for n in o.only.split(',') if n] or list(BOATS)
    heads = [int(h) for h in o.headings.split(',') if h] or list(range(HEADINGS))
    meta_path = os.path.join(o.out, 'boats.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    for name in names:
        boat = BOATS[name]()
        pts = [Vector(v) for _, verts, _ in boat.parts for v in verts]
        # room for every heading: the farthest point from the mast's foot, and the tallest
        far = max(math.hypot(v.x, v.y) for v in pts) * TILE * TEXELS
        tall = max(v.z for v in pts) * TILE * math.cos(math.radians(30)) * TEXELS
        half_w = math.ceil(far) + 14
        down, up = math.ceil(far / 2) + 16, math.ceil(max(tall + far / 5, far / 2 + 0.2 * TILE * TEXELS)) + 12
        size = (2 * half_w * OVER, (down + up) * OVER)
        anchor = (half_w * OVER, up * OVER)
        layers = []
        for flat in (False, True):
            s, cam = scene(size, 1 if flat else o.samples)
            if flat:
                s.cycles.pixel_filter_type = 'BOX'
                s.cycles.filter_width = 0.01
                s.view_settings.view_transform = 'Raw'
            aim(s, cam, size, anchor)
            root, _ = build(boat, flat)
            if o.lit and not flat:
                by_night(s, root, [LANTERNS[name]] if name in LANTERNS else [])
            shots = []
            for k in heads:
                # the map's angle runs from +x to +y, which is -y in Blender
                root.rotation_euler = (0, 0, -2 * math.pi * k / HEADINGS)
                shots.append(shoot(s, tmp))
            layers.append(shots)
        frames = [contours(a, b) for a, b in zip(*layers)]
        if o.lit:
            frames = [glowing(f) for f in frames]
        h, w, _ = frames[0].shape
        cols = min(COLUMNS, len(frames))
        rows = math.ceil(len(frames) / cols)
        sheet = np.zeros((rows * h, cols * w, 4))
        for i, f in enumerate(frames):
            r, c = divmod(i, cols)
            sheet[r * h : (r + 1) * h, c * w : (c + 1) * w] = f
        save(os.path.join(o.out, f'{name}_lit.png' if o.lit else f'{name}.png'), sheet)
        if o.lit:
            continue
        meta[name] = {'w': w, 'h': h, 'ax': half_w, 'ay': up}
        print(name, w, h, flush=True)
    if len(heads) == HEADINGS and not o.lit:
        json.dump({k: meta[k] for k in sorted(meta)}, open(meta_path, 'w'), indent=2)
        open(meta_path, 'a').write('\n')
    if os.path.exists(tmp):
        os.remove(tmp)


if __name__ == '__main__':
    main()
