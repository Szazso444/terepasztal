"""Open wagons' loads as small 3D scenes, drawn at all 48 headings in the game's camera and light.

  /opt/bpy/bin/python -I loads3d.py <out folder> <piece>[,<piece>...] [--headings 0,6,12]

Blender's Python module (bpy) draws every heading by itself, so none is mirrored and the light always comes
from the upper left. Paint is light and nearly grey: the renderer tints a load with its cargo's colour. The
walls of a hopper stand in the scene as a hole (holdout): they hide the edge of the heap and shade it.
"""
import sys, os, math, json, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise

TILE = 32 * math.sqrt(2)              # world px along one tile side, across the camera
UP = TILE * math.sqrt(3) / 2          # world px of one tile straight up
RES = 2                               # texels per world px
W, H = 360, 260                       # canvas, texels
FACINGS = 48
# inner length and width of a hopper's opening (tiles), its rim and the heap's edge and top over the rail (world px)
HEAPS = {
    'heap': dict(L=.96, W=.385, rim=20, edge=17.5, top=23.5, lump=.036),
    'heap_steel_hopper': dict(L=1.58, W=.405, rim=24, edge=21.5, top=28, lump=.038),
    'heap_bathtub': dict(L=2.38, W=.41, rim=17.5, edge=14.5, top=21, lump=.038),
    'heap_n': dict(L=.25, W=.19, rim=7.4, edge=6.4, top=9.4, lump=.03),
    'heap_n_narrow_hopper': dict(L=.79, W=.28, rim=13, edge=11.3, top=15.8, lump=.032),
}


def material(name, build):
    m = bpy.data.materials.new(name); m.use_nodes = True
    t = m.node_tree; n = t.nodes
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = .75
    build(t, b); return m


def ramp(t, fac, stops):
    r = t.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for x, (p, c) in zip(e, stops): x.position = p; x.color = (c, c * .985, c * .96, 1)
    t.links.new(fac, r.inputs[0]); return r.outputs[0]


def noisy(t, scale, stretch=(1, 1, 1), detail=3, gen='Object'):
    c = t.nodes.new('ShaderNodeTexCoord'); m = t.nodes.new('ShaderNodeMapping'); m.inputs['Scale'].default_value = stretch
    x = t.nodes.new('ShaderNodeTexNoise'); x.inputs['Scale'].default_value = scale; x.inputs['Detail'].default_value = detail
    t.links.new(c.outputs[gen], m.inputs[0]); t.links.new(m.outputs[0], x.inputs[0]); return x.outputs[0]


def bump(t, b, fac, strength, dist):
    x = t.nodes.new('ShaderNodeBump'); x.inputs['Strength'].default_value = strength; x.inputs['Distance'].default_value = dist
    t.links.new(fac, x.inputs['Height']); t.links.new(x.outputs[0], b.inputs['Normal'])


def rock(t, b):
    i = t.nodes.new('ShaderNodeObjectInfo')
    t.links.new(ramp(t, i.outputs['Random'], [(0, .5), (.5, .72), (1, .92)]), b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .42


def bark(t, b):
    f = noisy(t, 26, (.16, 1, 1), 4)
    t.links.new(ramp(t, f, [(.32, .16), (.5, .38), (.7, .58)]), b.inputs['Base Color']); bump(t, b, f, .9, .012)


def cut(t, b):
    c = t.nodes.new('ShaderNodeTexCoord'); w = t.nodes.new('ShaderNodeTexWave'); w.wave_type = 'RINGS'; w.rings_direction = 'X'
    w.inputs['Scale'].default_value = 26; w.inputs['Distortion'].default_value = 1.5
    t.links.new(c.outputs['Object'], w.inputs[0])
    t.links.new(ramp(t, w.outputs[0], [(0, .82), (1, 1)]), b.inputs['Base Color'])


def straw(t, b):
    f = noisy(t, 60, (.25, 1, 1), 3)
    t.links.new(ramp(t, f, [(.3, .5), (.52, .85), (.7, 1)]), b.inputs['Base Color']); bump(t, b, f, .7, .008)


def plank(k=1):
    """boards of one crate: `k` is how light its wood is, so that crates part from each other"""
    def build(t, b):
        f = noisy(t, 30, (.15, 1, 1), 3); i = t.nodes.new('ShaderNodeObjectInfo')
        a = ramp(t, f, [(.3, .62 * k), (.7, .86 * k)]); m = t.nodes.new('ShaderNodeMixRGB'); m.blend_type = 'MULTIPLY'; m.inputs[0].default_value = 1
        t.links.new(a, m.inputs[1]); t.links.new(ramp(t, i.outputs['Random'], [(0, .88), (1, 1)]), m.inputs[2])
        t.links.new(m.outputs[0], b.inputs['Base Color'])
    return build


def cloth(t, b):
    f = noisy(t, 18); t.links.new(ramp(t, f, [(.3, .82), (.7, 1)]), b.inputs['Base Color']); bump(t, b, f, .5, .01)


def flat(v):
    return lambda t, b: setattr(b.inputs['Base Color'], 'default_value', (v, v, v, 1))


def add(mesh, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None, smooth=False):
    o = bpy.data.objects.new(mesh.name, mesh); bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler, o.scale, o.parent = loc, rot, scale, parent
    if mat and not mesh.materials: mesh.materials.append(mat)
    if smooth: mesh.polygons.foreach_set('use_smooth', [True] * len(mesh.polygons))
    return o


def box(name, l, w, h, bevel=.004):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(l, w, h), verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=bm.edges, offset=bevel, segments=2, affect='EDGES')
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); return m


def rod(name, l, r, sides=20, wob=0, seed=0):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, segments=sides, radius1=r, radius2=r * .94, depth=l, cap_ends=True)
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=__import__('mathutils').Matrix.Rotation(math.pi / 2, 3, 'Y'))
    for v in bm.verts:
        k = 1 + wob * noise.noise(Vector((v.co.x * 3 + seed, v.co.y * 14, v.co.z * 14))); v.co.y *= k; v.co.z *= k
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); return m


def lumps(n, seed):
    out = []
    for i in range(n):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
        for v in bm.verts:
            d = v.co.normalized(); q = Vector((round(d.x * 1.7) / 1.7, round(d.y * 1.7) / 1.7, round(d.z * 1.7) / 1.7))
            v.co = d.lerp(q, .45) * (1 + .3 * noise.noise(d * 1.7 + Vector((i * 7.1 + seed, 0, 0))))
        m = bpy.data.meshes.new(f'lump{i}'); bm.to_mesh(m); bm.free(); out.append(m)
    return out


def heap(root, L, W, rim, edge, top, lump):
    rnd = random.Random(7); mat = material('rock', rock); dark = material('dark', flat(.1)); wall = material('wall', flat(.3))
    z = lambda px: px / UP
    height = lambda l, w: edge + (top - edge) * (1 - abs(2 * l / L) ** 3.2) * (1 - abs(2 * w / W) ** 2.2) * (.86 + .22 * noise.noise(Vector((l * 5, w * 5, 3))))
    # the mound under the lumps, so that nothing shows between them
    nx, ny = 40, 14; vs, fs = [], []
    for i in range(nx + 1):
        for j in range(ny + 1):
            l, w = (i / nx - .5) * L, (j / ny - .5) * W; vs.append((l, w, z(height(l, w)) - lump * .5))
    for i in range(nx):
        for j in range(ny): a = i * (ny + 1) + j; fs.append((a, a + ny + 1, a + ny + 2, a + 1))
    m = bpy.data.meshes.new('mound'); m.from_pydata(vs, [], fs); add(m, dark, parent=root)
    kinds = lumps(9, 1); step = lump * 1.12
    for m in kinds: m.materials.append(mat)
    n1, n2 = max(2, round(L / step)), max(2, round(W / step))
    for i in range(n1):
        for j in range(n2):
            l = ((i + .5 + rnd.uniform(-.4, .4)) / n1 - .5) * L; w = ((j + .5 + rnd.uniform(-.4, .4)) / n2 - .5) * W
            r = lump * rnd.choice((.55, .7, .7, .85, 1.05)); k = rnd.uniform
            add(rnd.choice(kinds), None, (l, w, z(height(l, w)) - r * .1), (k(0, 6), k(0, 6), k(0, 6)), (r * k(.85, 1.2), r * k(.85, 1.2), r * k(.7, 1)), root)
    t = .05
    for (l, w, x, y) in ((L + 2 * t, t, 0, W / 2 + t / 2), (L + 2 * t, t, 0, -W / 2 - t / 2), (t, W, L / 2 + t / 2, 0), (t, W, -L / 2 - t / 2, 0)):
        o = add(box('wall', l, w, z(rim), 0), wall, (x, y, z(rim) / 2), parent=root); o.is_holdout = True


def logs(root):
    rnd = random.Random(3); b, c = material('bark', bark), material('cut', cut); r0 = .062; base = 7.4 / UP
    for k, (w, h) in enumerate([(-.13, 0), (0, 0), (.13, 0), (-.066, 1), (.066, 1), (0, 2)]):
        r = r0 * rnd.uniform(.9, 1.06); l = .72 * rnd.uniform(.94, 1)
        m = rod(f'log{k}', l, r, 22, .16, k * 5); m.materials.append(b); m.materials.append(c)
        for p in m.polygons:
            if abs(p.normal.x) > .9: p.material_index = 1
        add(m, None, (rnd.uniform(-.012, .012), w, base + r0 + h * r0 * 1.72), (rnd.uniform(0, 6), 0, rnd.uniform(-.012, .012)), parent=root)
        for q in m.polygons: q.use_smooth = abs(q.normal.x) < .9
    rope = material('rope', flat(.1))
    for x in (-.2, .2):
        pts = [(-.2, 0), (-.2, .07), (-.13, .19), (-.03, .285), (.03, .285), (.13, .19), (.2, .07), (.2, 0)]
        cu = bpy.data.curves.new('rope', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .0085
        s = cu.splines.new('POLY'); s.points.add(len(pts) - 1)
        for p, (y, zz) in zip(s.points, pts): p.co = (x, y, base + zz, 1)
        o = bpy.data.objects.new('rope', cu); bpy.context.collection.objects.link(o); cu.materials.append(rope); o.parent = root


def bales(root):
    s, cord = material('straw', straw), material('cord', flat(.25)); base = 7.4 / UP; rnd = random.Random(5)
    def bale(x, y, zz, turn=0):
        o = add(box('bale', .225, .175, .125, .014), s, (x, y, base + zz), (0, 0, turn + rnd.uniform(-.04, .04)), parent=root)
        for d in (-.06, .06): add(box('cord', .007, .179, .129, .006), cord, (d, 0, 0), parent=o)
    for x in (-.245, 0, .245):
        for y in (-.095, .095): bale(x, y, .064)
    for x in (-.12, .125): bale(x, rnd.uniform(-.01, .01), .19)


def crates(root):
    woods = [material(f'plank{i}', plank(k)) for i, k in enumerate((.42, .74, 1.12))]
    c, dark, strap = material('cloth', cloth), material('gap', flat(.05)), material('strap', flat(.06)); base = 7.4 / UP
    def crate(x, y, zz, l, w, h, wood, turn=0, straps=False):
        p = woods[wood]
        o = add(box('core', l * .95, w * .95, h * .95, 0), dark, (x, y, base + zz + h / 2), (0, 0, turn), parent=root); n = 3
        for i in range(n):
            q = (i + .5) / n - .5
            for sy in (-1, 1): add(box('b', l, .008, h / n * .84, .002), p, (0, sy * w / 2, q * h), parent=o)
            for sx in (-1, 1): add(box('b', .008, w, h / n * .84, .002), p, (sx * l / 2, 0, q * h), parent=o)
            add(box('b', l, w / n * .86, .008, .002), p, (0, q * w, h / 2), parent=o)
        for sx in (-1, 1):
            for sy in (-1, 1): add(box('post', .022, .022, h * 1.03, .002), woods[max(0, wood - 1)], (sx * l / 2, sy * w / 2, 0), parent=o)
        if straps:
            for q in (-.24, .24): add(box('strap', .014, w + .026, h + .026, .002), strap, (q * l, 0, 0), parent=o)
    def sack(x, y, zz, turn):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1)
        for v in bm.verts:
            f = lambda t, e: math.copysign(abs(t) ** e, t)
            v.co = Vector((f(v.co.x, .7), f(v.co.y, .75), f(v.co.z, .85))) * (1 + .12 * noise.noise(v.co * 1.6 + Vector((x * 9, y * 9, 0))))
        m = bpy.data.meshes.new('sack'); bm.to_mesh(m); bm.free()
        add(m, c, (x, y, base + zz), (0, 0, turn), (.1, .066, .05), root, True)
    # a big strapped case, two lots of smaller ones beside it, sacks at the end: gaps between them all
    crate(-.21, 0, 0, .24, .3, .2, 1, straps=True); crate(-.25, .05, .214, .13, .14, .09, 2, .15)
    crate(.035, .1, 0, .16, .15, .14, 0); crate(.035, -.09, 0, .16, .16, .17, 2); crate(.03, .1, .147, .12, .11, .13, 2, .2)
    for x, y, zz, t in ((.26, .1, .05, .1), (.265, -.03, .05, -.1), (.255, -.15, .05, .15), (.26, .035, .135, .3)): sack(x, y, zz, t)


def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; r = s.render; r.engine = 'CYCLES'; c = s.cycles
    c.device = 'CPU'; c.samples = 40; c.use_denoising = False; c.use_adaptive_sampling = False; c.max_bounces = 2; c.seed = 1; c.filter_width = 1.2
    r.threads_mode = 'FIXED'; r.threads = 1; r.use_persistent_data = True
    r.film_transparent = True; r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100
    r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = W / RES / TILE; cam.data.clip_end = 100
    cam.rotation_euler = (math.radians(60), 0, math.radians(45))
    back = cam.rotation_euler.to_matrix() @ Vector((0, 0, 1)); cam.location = back * 20
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); s.collection.objects.link(sun)
    sun.data.energy = 3.3; sun.data.angle = math.radians(7)
    sun.rotation_euler = Vector((1, -.3, -1.15)).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.86, .93, 1, 1); bg.inputs[1].default_value = .62
    root = bpy.data.objects.new('root', None); s.collection.objects.link(root); return s, root


def main():
    out, pieces = sys.argv[1], sys.argv[2].split(',')
    heads = [int(x) for x in sys.argv[4].split(',')] if len(sys.argv) > 4 else range(FACINGS)
    for p in pieces:
        s, root = scene(); root.name = 'root'
        heap(root, **HEAPS[p]) if p in HEAPS else {'logs': logs, 'bales': bales, 'crates': crates}[p](root)
        for f in heads:
            root.rotation_euler = (0, 0, -f * 2 * math.pi / FACINGS)
            s.render.filepath = os.path.join(out, f'load_{p}_f{f}.png'); bpy.ops.render.render(write_still=True)


main()
