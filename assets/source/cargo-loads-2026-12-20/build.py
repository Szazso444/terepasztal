"""Renders the wagons' cargo loads from the painted parts in `sheet.png` (see README.md here).

    python -I assets/source/cargo-loads-2026-12-20/build.py <frames-folder>
    node tools/pack-atlas.mjs wagons --prefix rolling/ --max 1024 --src <frames-folder>

Writes `load_<kind>[_n]_f<facing>.png` for every one of the 48 headings, and their `atlas.json`.
Each load keeps the footprint and heights of the generated one in `src/art/rolling.ts` (`load`), in
the same projection, so it sits where that one sat. The renderer tints a load with its cargo's
colour, so the paint is kept light and nearly grey.
"""

import json
import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent

RESOLUTION = 2  # texels per world pixel, as the rendered wagons
SUPER = 4  # drawn this much finer, then averaged down
K = RESOLUTION * SUPER  # canvas pixels per world pixel

# rolling.ts `canvasFor(1)`: the frame and the ground point under the body's centre, world px
W, H, OX, OY = 86, 81, 43, 67
DRAWN_WIDTH, NARROW_BODY = 1.3, 0.75
FACINGS = 48
OUTLINE = np.array((32, 28, 28), np.float32) / 255


# ------------------------------------------------------------------ the painted parts


def neutral(img, mean, contrast, chroma):
    """Light, nearly grey paint: the renderer multiplies it by the cargo's colour."""
    a = np.asarray(img.convert("RGBA")).astype(np.float32) / 255
    rgb, alpha = a[..., :3], a[..., 3]
    lum = rgb @ np.array((0.299, 0.587, 0.114), np.float32)
    solid = alpha > 0.5
    value = (lum - lum[solid].mean()) * contrast + mean
    out = np.clip(value[..., None] + (rgb - lum[..., None]) * chroma, 0, 1)
    return np.dstack([out, alpha]).astype(np.float32)


def parts():
    sheet = Image.open(HERE / "sheet.png").convert("RGBA")
    cw, ch = sheet.width / 4, sheet.height / 3

    def cell(n, inset=0):
        col, row = n % 4, n // 4
        box = (round(col * cw), round(row * ch), round((col + 1) * cw), round((row + 1) * ch))
        c = sheet.crop(box)
        c = c.crop(c.getchannel("A").point(lambda v: 255 if v > 128 else 0).getbbox())
        if inset:
            c = c.crop((inset, inset, c.width - inset, c.height - inset))
        return c

    return {
        "rocks": [neutral(cell(n), 0.78, 1.45, 0.0) for n in (0, 1, 2, 3, 8, 9)],
        "crate": neutral(cell(4, 3), 0.77, 1.35, 0.3),
        "lid": neutral(cell(5, 3), 0.86, 1.35, 0.3),
        "bark": neutral(cell(6, 10), 0.68, 1.5, 0.3),
        "end": neutral(cell(7), 0.95, 0.9, 0.4),
        "bale": neutral(cell(10, 12), 0.87, 1.4, 0.3),
        "bale_end": neutral(cell(11, 12), 0.87, 1.4, 0.3),
    }


# ------------------------------------------------------------------ drawing


class Frame:
    """One heading: a premultiplied canvas and the projection of rolling.ts."""

    def __init__(self, facing, narrow):
        self.a = facing * math.tau / FACINGS
        self.wscale = DRAWN_WIDTH * (NARROW_BODY if narrow else 1)
        self.c = np.zeros((H * K, W * K, 4), np.float32)

    def tile(self, l, w):
        """Tile offset of a body point: l along the heading (front +), w across."""
        w *= self.wscale
        ca, sa = math.cos(self.a), math.sin(self.a)
        return ca * l - sa * w, sa * l + ca * w

    def px(self, l, w, z):
        x, y = self.tile(l, w)
        return np.array(((OX + (x - y) * 32) * K, (OY + (x + y) * 16 - z) * K))

    def depth(self, l, w):
        x, y = self.tile(l, w)
        return x + y

    def over(self, x0, y0, src):
        """Puts premultiplied `src` over the canvas at (x0, y0)."""
        h, w = src.shape[:2]
        sx, sy = max(-x0, 0), max(-y0, 0)
        ex, ey = min(w, W * K - x0), min(h, H * K - y0)
        if ex <= sx or ey <= sy:
            return
        s = src[sy:ey, sx:ex]
        d = self.c[y0 + sy : y0 + ey, x0 + sx : x0 + ex]
        d[:] = s + d * (1 - s[..., 3:])

    def quad(self, p0, pu, pv, tex, light):
        """The parallelogram p0, pu (the u edge), pv (the v edge), painted with `tex`."""
        u, v = pu - p0, pv - p0
        det = u[0] * v[1] - u[1] * v[0]
        if abs(det) < 1:
            return
        corners = np.array((p0, pu, pv, pu + pv - p0))
        x0, y0 = np.floor(corners.min(axis=0)).astype(int)
        x1, y1 = np.ceil(corners.max(axis=0)).astype(int)
        y, x = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        dx, dy = x + 0.5 - p0[0], y + 0.5 - p0[1]
        s = (dx * v[1] - dy * v[0]) / det
        t = (dy * u[0] - dx * u[1]) / det
        inside = (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
        th, tw = tex.shape[:2]
        texel = tex[
            np.clip((t * th).astype(int), 0, th - 1), np.clip((s * tw).astype(int), 0, tw - 1)
        ]
        a = texel[..., 3] * inside
        out = np.dstack([np.clip(texel[..., :3] * light, 0, 1) * a[..., None], a])
        self.over(x0, y0, out.astype(np.float32))

    def sprite(self, part, centre, width, light=1.0):
        """A painted part `width` canvas px wide, its lower middle at `centre`."""
        h = max(1, round(part.shape[0] * width / part.shape[1]))
        w = max(1, round(width))
        img = Image.fromarray((part * 255).astype(np.uint8), "RGBA").convert("RGBa")
        small = np.asarray(img.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
        out = small.copy()
        out[..., :3] = np.clip(out[..., :3] * light, 0, out[..., 3:])
        self.over(int(round(centre[0] - w / 2)), int(round(centre[1] - h * 0.72)), out)

    def shade_patch(self, pts, alpha):
        """A soft dark polygon: what a load darkens of the floor it stands on."""
        pts = np.array(pts)
        x0, y0 = np.floor(pts.min(axis=0)).astype(int) - 8
        x1, y1 = np.ceil(pts.max(axis=0)).astype(int) + 8
        y, x = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        inside = np.zeros(x.shape, bool)
        for i in range(len(pts)):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % len(pts)]
            if ay != by:
                cross = ((ay > y) != (by > y)) & (x < (bx - ax) * (y - ay) / (by - ay) + ax)
                inside ^= cross
        a = inside * alpha
        out = np.zeros(x.shape + (4,), np.float32)
        out[..., :3] = OUTLINE * a[..., None]
        out[..., 3] = a
        self.over(x0, y0, out)


def face_light(nx, ny):
    """Upper-left light on a wall whose outward tile normal is (nx, ny): the left-hand one is lit."""
    across = (nx - ny) / math.sqrt(2)  # screen x of the normal
    return 0.82 - 0.17 * across


def box(f, l, w, length, width, h, z0, top, ends, sides):
    """A textured box: `ends` face along the heading, `sides` across it."""
    hl, hw = length / 2, width / 2
    corner = [(l + hl, w + hw), (l + hl, w - hw), (l - hl, w - hw), (l - hl, w + hw)]
    centre = f.tile(l, w)
    faces = []
    for i in range(4):
        p, q = corner[i], corner[(i + 1) % 4]
        a, b = f.tile(*p), f.tile(*q)
        mx, my = (a[0] + b[0]) / 2 - centre[0], (a[1] + b[1]) / 2 - centre[1]
        n = math.hypot(mx, my)
        nx, ny = mx / n, my / n
        if nx + ny <= 0.02:
            continue
        faces.append((a[0] + b[0] + a[1] + b[1], p, q, nx, ny, ends if i % 2 == 0 else sides))
    for _, p, q, nx, ny, tex in sorted(faces, key=lambda face: face[0]):
        # the u edge runs left to right on the screen, so the paint is never mirrored
        if f.px(*p, z0)[0] > f.px(*q, z0)[0]:
            p, q = q, p
        f.quad(f.px(*p, z0 + h), f.px(*q, z0 + h), f.px(*p, z0), tex, face_light(nx, ny))
    f.quad(
        f.px(*corner[0], z0 + h), f.px(*corner[1], z0 + h), f.px(*corner[3], z0 + h), top, 1.04
    )


def log(f, l, w, length, radius, rz, zc, bark, end):
    """A round log lying along the heading: `radius` across (body units), `rz` px up."""
    steps = 14
    wr = radius
    front = f.depth(l + length / 2, w) > f.depth(l - length / 2, w)
    strips = []
    for i in range(steps):
        t0, t1 = -math.pi + i * math.tau / steps, -math.pi + (i + 1) * math.tau / steps
        tm = (t0 + t1) / 2
        # the outward normal of this stave: across (cos) and up (sin)
        nx, ny = f.tile(0, math.cos(tm))
        n = math.hypot(nx, ny) or 1
        nx, ny, nz = nx / n * math.cos(tm), ny / n * math.cos(tm), math.sin(tm)
        seen = (nx + ny) * 0.55 + nz
        if seen <= 0:
            continue
        across = (nx - ny) / math.sqrt(2)
        light = 0.74 + 0.36 * max(nz, 0) - 0.18 * across
        strips.append((seen, i, t0, t1, light))
    for _, i, t0, t1, light in sorted(strips):

        def at(t, ll):
            return f.px(ll, w + wr * math.cos(t), zc + rz * math.sin(t))

        a, b = l - length / 2, l + length / 2
        if at(t0, a)[0] > at(t0, b)[0]:
            a, b = b, a
        band = bark[int(i / steps * bark.shape[0]) : int((i + 1) / steps * bark.shape[0]) + 1]
        f.quad(at(t0, a), at(t0, b), at(t1, a), band, light)
    # the sawn end that faces the viewer
    le = l + length / 2 if front else l - length / 2
    centre = f.px(le, w, zc)
    u = f.px(le, w + wr, zc) - centre
    v = f.px(le, w, zc - rz) - centre
    if u[0] < 0:
        u = -u
    nx, ny = f.tile(1 if front else -1, 0)
    n = math.hypot(nx, ny)
    f.quad(centre - u - v, centre + u - v, centre - u + v, end, face_light(nx / n, ny / n) + 0.12)


def footprint(f, l0, l1, w0, w1, z):
    return [f.px(l0, w0, z), f.px(l1, w0, z), f.px(l1, w1, z), f.px(l0, w1, z)]


def heap(f, paint, narrow, seed):
    # rolling.ts `heapFootprint`: a narrow heap is sized from the mine tub's body
    length, width = (0.45 * 0.55, 0.14) if narrow else (0.76, 0.2)
    z0, rise = (3, 3.6) if narrow else (15, 4.2)
    hl, hw = length / 2, width / 2
    f.shade_patch(footprint(f, -hl, hl, -hw, hw, z0 + 0.6), 0.9)
    rng = random.Random(seed)
    lumps = []
    cols, rows = (4, 3) if narrow else (10, 4)
    for layer, (nc, nr, shrink) in enumerate(((cols, rows, 1.0), (cols - 3, rows - 2, 0.6))):
        for i in range(max(nc, 1)):
            for j in range(max(nr, 1)):
                l = ((i + 0.5) / max(nc, 1) - 0.5) * length * shrink * 0.94
                w = ((j + 0.5) / max(nr, 1) - 0.5) * width * shrink
                l += rng.uniform(-0.018, 0.018)
                w += rng.uniform(-0.016, 0.016)
                crest = max(0.0, 1 - (l / hl) ** 2) ** 0.6 * max(0.0, 1 - (0.8 * w / hw) ** 2)
                z = z0 + 0.4 + rise * crest * (0.45 if layer == 0 else 1.0)
                lumps.append(
                    (layer, f.depth(l, w), l, w, z, rng.randrange(6), rng.uniform(3.9, 5.2))
                )
    for layer, _, l, w, z, kind, size in sorted(lumps):
        if narrow:
            size *= 0.78
        f.sprite(paint["rocks"][kind], f.px(l, w, z), size * K, 1.0 if layer else 0.9)


def crates(f, paint, narrow, s):
    spots = [-0.28 * s, 0, 0.28 * s]
    for l in sorted(spots, key=lambda l: f.depth(l, 0)):
        f.shade_patch(footprint(f, l - 0.11 * s, l + 0.11 * s, -0.11, 0.11, 8), 0.4)
        box(f, l, 0, 0.19 * s, 0.18, 6.5, 8, paint["lid"], paint["crate"], paint["crate"])


def bales(f, paint, narrow, s):
    spots = [v * s for v in (-0.3, -0.1, 0.1, 0.3)]
    for l in sorted(spots, key=lambda l: f.depth(l, 0)):
        f.shade_patch(footprint(f, l - 0.09 * s, l + 0.09 * s, -0.12, 0.12, 8), 0.45)
        box(f, l, 0, 0.158 * s, 0.2, 5.5, 8, paint["bale"], paint["bale"], paint["bale_end"])


def logs(f, paint, narrow, s):
    length = 0.8 * s
    f.shade_patch(footprint(f, -length / 2, length / 2, -0.125, 0.14, 8), 0.45)
    lower = [(-0.078, 10.1, 0.0), (0.008, 10.1, 0.014), (0.094, 10.1, -0.01)]
    upper = [(-0.035, 13.5, -0.012), (0.053, 13.5, 0.006)]
    for tier in (lower, upper):
        for w, zc, shift in sorted(tier, key=lambda t: f.depth(0, t[0])):
            log(f, shift * s, w, length, 0.047, 2.2, zc, paint["bark"], paint["end"])


def finish(f):
    """Down to atlas size, with the lower and side rims darkened (art direction)."""
    c = f.c.reshape(H * RESOLUTION, SUPER, W * RESOLUTION, SUPER, 4).mean(axis=(1, 3))
    alpha = c[..., 3]
    solid = alpha > 0.5
    near = np.zeros_like(solid)
    near[:, 1:] |= solid[:, :-1]
    near[:, :-1] |= solid[:, 1:]
    near[1:, :] |= solid[:-1, :]
    add = np.where(near & ~solid, np.maximum(0.55 - alpha, 0), 0)
    total = alpha + add
    rgb = (c[..., :3] + OUTLINE * add[..., None]) / np.maximum(total[..., None], 1e-6)
    return Image.fromarray(
        (np.clip(np.dstack([rgb, total]), 0, 1) * 255).round().astype(np.uint8), "RGBA"
    )


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    paint = parts()
    anchors = {}
    for narrow in (False, True):
        s = 0.6 if narrow else 1.0
        tail = "_n" if narrow else ""
        for facing in range(FACINGS):
            for kind in ("heap", "crates", "bales", "logs"):
                f = Frame(facing, narrow)
                if kind == "heap":
                    heap(f, paint, narrow, 17)
                else:
                    {"crates": crates, "bales": bales, "logs": logs}[kind](f, paint, narrow, s)
                name = f"load_{kind}{tail}_f{facing}"
                finish(f).save(out / f"{name}.png")
                anchors[f"rolling/{name}"] = {"ax": OX * RESOLUTION, "ay": OY * RESOLUTION}
    (out / "atlas.json").write_text(
        json.dumps({"resolution": RESOLUTION, "partial": True, "frames": anchors}, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{len(anchors)} frames in {out}")


if __name__ == "__main__":
    main()
