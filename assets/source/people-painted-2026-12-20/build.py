"""Cuts the painted walk strips into the `people` atlas frames (see README.md here).

    python -I assets/source/people-painted-2026-12-20/build.py [strips-folder]
    node tools/pack-atlas.mjs people --src assets/source/people-painted-2026-12-20/frames

Without a folder the strips are read from the git ref they were painted on (STRIPS_REF).
Writes `frames/<name>.png` (4 texels per world pixel) and `atlas.json` with each frame's anchor.
"""

import io
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
STRIPS_REF = "origin/art/331-people"
STRIPS_DIR = "assets/source/people-2026-10-11"

# The strips' nominal numbers (their README): a figure 360 px tall that stands on row 480.
FIGURE_SRC = 360
SOLE_SRC = 480
RESOLUTION = 4  # texels per world pixel, as the dressing kit
FIGURE_TEXELS = 9 * RESOLUTION  # PERSON_PX
SHRINK = FIGURE_SRC // FIGURE_TEXELS  # 10
# The ground point is a little above the lowest sole: the nearer boot stands lower on the page.
GROUND_SRC = SOLE_SRC - 30
# At 9 px a figure in its painted proportions is a thread that the grass swallows at 1x, so it is
# cut a third wider than painted, and its contour and colour are a little heavier.
WIDEN = 1.35
RIM_TEXELS = 3  # contour on the light side's left edge
TOP_TEXELS = 2  # and a thin one over the head, so the figure never melts into light grass
# At 1x a figure is nine pixels tall and its painted clothes are brown and grey, the colours of the
# plinths and paths it walks on. `lift` brings the darks up and the colour out, `rim_light` puts the
# upper-left light on its edge, and `rim` draws the contour a pixel deep on the side away from the
# light (right and below), so it parts from grass and from stone alike.
LIFT_GAMMA = 0.8  # < 1 lifts the darks most
LIFT_SAT = 1.6
LIFT_ADD = 0.02
LIGHT_TEXELS = 2  # rim light depth, from the upper-left edge, inside the contour
LIGHT_MIX = 0.38
LIGHT = (1.0, 0.93, 0.76)
SHADE_TEXELS = 4  # contour on the shadow side: one world pixel

OUTLINE = (46, 40, 38)
SHADOW = (20, 24, 28)

PROFESSIONS = {
    "passenger": "passenger",
    "lumberjack": "lumberjack",
    "stone_mason": "stone-mason",
    "farmer": "farmer",
    "pump_hand": "pump-hand",
    "railway_worker": "railway-worker",
}
CARRIERS = ("lumberjack", "stone_mason", "farmer", "pump_hand")


def strip(folder, name):
    """A strip as RGBA, from `folder` or else from the git ref it was painted on."""
    if folder:
        return Image.open(Path(folder) / f"{name}.png").convert("RGBA")
    blob = subprocess.run(
        ["git", "show", f"{STRIPS_REF}:{STRIPS_DIR}/{name}.png"],
        cwd=HERE,
        check=True,
        capture_output=True,
    ).stdout
    return Image.open(io.BytesIO(blob)).convert("RGBA")


def cells(img):
    """The four frames of a strip as alpha-premultiplied float arrays of one size."""
    a = np.asarray(img).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    w = a.shape[1] // 4
    return [a[:, k * w : (k + 1) * w] for k in range(4)]


def shifted(a, dx):
    """`a` moved `dx` pixels right, empty where it came from outside."""
    out = np.zeros_like(a)
    if dx >= 0:
        out[:, dx:] = a[:, : a.shape[1] - dx]
    else:
        out[:, :dx] = a[:, -dx:]
    return out


def register(frames):
    """
    The x of the ground point in each frame. The paintings do not all stand on one column (a load
    was centred with its silhouette), so frames 1-3 are laid over frame 0 by the upper body, and
    the ground point is the mean of the legs over the whole cycle.
    """
    top, bottom = SOLE_SRC - FIGURE_SRC, SOLE_SRC - int(FIGURE_SRC * 0.45)
    base = frames[0][top:bottom, :, 3] > 0.5
    offsets = [0]
    for f in frames[1:]:
        mask = f[top:bottom, :, 3] > 0.5
        score = lambda dx: (shifted(mask, dx) & base).sum() / max((shifted(mask, dx) | base).sum(), 1)
        offsets.append(-max(range(-40, 41), key=score))
    legs = []
    for f, dx in zip(frames, offsets):
        _, xs = np.nonzero(f[SOLE_SRC - 70 : SOLE_SRC, :, 3] > 0.5)
        legs.append(xs.mean() - dx)
    ground = float(np.mean(legs))
    return [ground + dx for dx in offsets]


def shrink(frame, ax):
    """The frame at atlas size, its ground point on a whole texel: (image, ax, ay)."""
    left, right = 32, 32  # texels either side of the ground point
    above, below = 46, 5
    x0 = ax - left * SHRINK / WIDEN
    y0 = GROUND_SRC - above * SHRINK
    w, h = (left + right) * SHRINK / WIDEN, (above + below) * SHRINK
    pad = 320
    padded = np.pad(frame, ((pad, pad), (pad, pad), (0, 0)))
    box = (x0 + pad, y0 + pad, x0 + pad + w, y0 + pad + h)
    size = (left + right, above + below)
    small = np.dstack(
        [np.asarray(Image.fromarray(padded[..., i]).resize(size, Image.BOX, box=box)) for i in range(4)]
    )
    assert small[:, [0, -1], 3].max() < 0.5, "a figure is wider than the cut"
    return small, left, above


def crisp(p):
    """Keeps the paint's edges and colour at atlas size, where the area average greys them."""
    alpha = p[..., 3]
    rgb = np.where(alpha[..., None] > 0, p[..., :3] / np.maximum(alpha[..., None], 1e-6), 0)
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255).round().astype(np.uint8), "RGB")
    img = img.filter(ImageFilter.UnsharpMask(radius=0.8, percent=60, threshold=0))
    rgb = np.asarray(img).astype(np.float32) / 255
    mean = rgb.mean(axis=2, keepdims=True)
    rgb = np.clip((mean + (rgb - mean) * 1.16) * 1.1, 0, 1)
    alpha = np.clip((alpha - 0.5) * 1.6 + 0.5, 0, 1)
    return np.dstack([rgb, alpha])


def lift(p):
    """Clothes and skin lighter and clearer than painted: darks come up most, then more colour."""
    rgb, alpha = np.clip(p[..., :3], 0, 1) ** LIFT_GAMMA, p[..., 3]
    mean = rgb.mean(axis=2, keepdims=True)
    rgb = np.clip(mean + (rgb - mean) * LIFT_SAT + LIFT_ADD, 0, 1)
    return np.dstack([rgb, alpha])


def rim_light(p):
    """The light from the upper left, caught on the figure's upper-left edge."""
    rgb, alpha = p[..., :3], p[..., 3]
    solid = alpha > 0.5
    lit = np.zeros_like(solid)
    for k in range(1, LIGHT_TEXELS + 1):
        up_left = np.zeros_like(solid)
        up_left[k:, k:] = solid[:-k, :-k]
        lit |= solid & ~up_left
    glow = np.array(LIGHT, np.float32)
    mix = np.where(lit, LIGHT_MIX, 0)[..., None]
    return np.dstack([rgb * (1 - mix) + glow * mix, alpha])


def rim(p):
    """
    A selective contour (art direction): the side rims, deeper on the shadow side (right and
    below, `SHADE_TEXELS`) than on the light side (left, `RIM_TEXELS`), and only a thin one over the
    top (`TOP_TEXELS`): at nine pixels a figure with no ink on its lit edge melts into light grass.
    """
    for step in range(SHADE_TEXELS):
        rgb, alpha = p[..., :3], p[..., 3]
        solid = alpha > 0.5
        near = np.zeros_like(solid)
        near[:, 1:] |= solid[:, :-1]  # pixel right of the figure
        if step < RIM_TEXELS:
            near[:, :-1] |= solid[:, 1:]  # pixel left of it
        near[1:, :] |= solid[:-1, :]  # pixel under it
        if step < TOP_TEXELS:
            near[:-1, :] |= solid[1:, :]  # pixel over it
        edge = near & ~solid
        ink = np.array(OUTLINE, np.float32) / 255
        add = np.where(edge, np.maximum(0.75 - alpha, 0), 0)
        total = alpha + add
        mixed = (rgb * alpha[..., None] + ink * add[..., None]) / np.maximum(total[..., None], 1e-6)
        p = np.dstack([np.where(edge[..., None], mixed, rgb), total])
    return p


def shadow(p, ax, ay):
    """A soft ground shadow under the feet, centred so a mirrored figure keeps it."""
    h, w = p.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    r = np.hypot((x + 0.5 - ax) / 12.5, (y + 0.5 - ay) / 4.6)
    under = np.clip((1.0 - r) / 0.45, 0, 1) * 0.34
    alpha = p[..., 3]
    total = alpha + under * (1 - alpha)
    dark = np.array(SHADOW, np.float32) / 255
    rgb = (p[..., :3] * alpha[..., None] + dark * (under * (1 - alpha))[..., None]) / np.maximum(
        total[..., None], 1e-6
    )
    return np.dstack([rgb, total])


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else None
    out = HERE / "frames"
    out.mkdir(exist_ok=True)
    for old in out.glob("*.png"):
        old.unlink()
    anchors = {}

    def save(name, p, ax, ay):
        Image.fromarray((np.clip(p, 0, 1) * 255).round().astype(np.uint8), "RGBA").save(
            out / f"{name}.png"
        )
        anchors[f"people/{name}"] = {"ax": ax, "ay": ay}

    for profession, stem in PROFESSIONS.items():
        for view in ("front", "back"):
            for pose in ("walk", "carry"):
                if pose == "carry" and profession not in CARRIERS:
                    continue
                frames = cells(strip(folder, f"{stem}-{view}-{pose}"))
                for k, (frame, ax) in enumerate(zip(frames, register(frames))):
                    small, sax, say = shrink(frame, ax)
                    save(
                        f"{profession}_{view}_{pose}_f{k}",
                        shadow(rim(rim_light(lift(crisp(small)))), sax, say),
                        sax,
                        say,
                    )

    # The four outfits of the plain walker (villagers standing by the houses, and the renderer's
    # stand-in): the other four passengers. Frame 0 is the passing pose, so a villager who only
    # stands has the legs together. No shadow: ambientLife.ts draws its own.
    for outfit in range(4):
        frames = cells(strip(folder, f"passenger-variant-0{outfit + 1}-front-walk"))
        axs = register(frames)
        for f, k in enumerate((1, 0)):
            small, sax, say = shrink(frames[k], axs[k])
            save(f"walker_{outfit}_f{f}", rim(rim_light(lift(crisp(small)))), sax, say)

    (out / "atlas.json").write_text(
        json.dumps({"resolution": RESOLUTION, "partial": True, "frames": anchors}, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"{len(anchors)} frames in {out}")


if __name__ == "__main__":
    main()
