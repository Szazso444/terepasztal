#!/usr/bin/env python3
"""Draws uranium.png and fuel_rod.png of this folder: python3 make.py (Pillow, numpy, and Chrome for the SVG)."""
import os
import subprocess
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ORE = os.path.join(HERE, '../resource-icons-2026-10-31/iron_ore.png')
INK = '#140e0a'
# shadow, body and light of the ore, by the brightness of the rust they stand in for
RAMP = [(0.0, (16, 10, 6)), (0.15, (20, 14, 8)), (0.27, (38, 60, 14)), (0.5, (112, 164, 24)), (0.74, (178, 226, 48)), (1.0, (244, 255, 170))]


def uranium():
    a = np.asarray(Image.open(ORE).convert('RGBA')).astype(float)
    # its light side to the upper left stays; only the rust turns, the grey rock is left as painted
    rgb = a[..., :3] / 255
    hi, lo = rgb.max(-1), rgb.min(-1)
    sat = np.where(hi > 0, (hi - lo) / np.maximum(hi, 1e-6), 0)
    rust = np.clip((sat - 0.25) / 0.2, 0, 1)[..., None]
    bright = np.clip(rgb @ [0.45, 0.45, 0.1] * 1.75, 0, 1)
    ore = np.stack([np.interp(bright, [k for k, _ in RAMP], [c[i] for _, c in RAMP]) for i in range(3)], -1)
    a[..., :3] = a[..., :3] * (1 - rust) + ore * rust
    Image.fromarray(a.round().astype('uint8'), 'RGBA').save(os.path.join(HERE, 'uranium.png'))


def rod(n, x, top, bottom, r):
    """One fat rod standing up: a lit steel tube with a glowing end."""
    ry = r * 0.4
    glow = top + 84
    body = f'M{x - r},{top} V{bottom} A{r},{ry} 0 0 0 {x + r},{bottom} V{top} Z'
    return f'''
<clipPath id="rod{n}"><path d="{body}"/></clipPath>
<g clip-path="url(#rod{n})">
<path d="{body}" fill="url(#steel)"/>
<path d="M{x - r},{glow} A{r},{ry} 0 0 0 {x + r},{glow} V{top} H{x - r} Z" transform="translate(0 20)" fill="#20303a" opacity=".45"/>
<path d="M{x - r},{glow} A{r},{ry} 0 0 0 {x + r},{glow} V{top} H{x - r} Z" fill="url(#glow)" stroke="{INK}" stroke-width="8"/>
<rect x="{x - r}" y="{top}" width="{r * 2}" height="{bottom - top + 60}" filter="url(#brush)" opacity=".3"/>
</g>
<path d="{body}" fill="none" stroke="{INK}" stroke-width="11" stroke-linejoin="round"/>
<ellipse cx="{x}" cy="{top}" rx="{r}" ry="{ry}" fill="#cdf148" stroke="{INK}" stroke-width="10"/>
<ellipse cx="{x - r * .1}" cy="{top - 1}" rx="{r * .68}" ry="{ry * .6}" fill="#f4ffb4"/>'''


def clamp(y, h):
    """The dark clamp that holds the bundle, bent like the rods' feet."""
    left, right, sag = 84, 428, 70
    d = f'M{left},{y} Q256,{y + sag} {right},{y} V{y + h} Q256,{y + h + sag} {left},{y + h} Z'
    return f'''
<clipPath id="clamped"><path d="{d}"/></clipPath>
<g clip-path="url(#clamped)">
<path d="{d}" fill="url(#clamp)"/>
<path d="M{left},{y + 9} Q256,{y + sag + 9} {right},{y + 9}" fill="none" stroke="#7d8a96" stroke-width="12"/>
<rect x="{left}" y="{y}" width="{right - left}" height="{h + sag}" filter="url(#brush)" opacity=".3"/>
</g>
<path d="{d}" fill="none" stroke="{INK}" stroke-width="11" stroke-linejoin="round"/>'''


def fuel_rod():
    def stops(cs):
        return ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in cs)

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs>
<linearGradient id="steel">{stops([(0, '#a9b8c3'), (.1, '#b4c2cc'), (.14, '#edf3f5'), (.32, '#e2eaee'), (.37, '#b2c0ca'), (.62, '#9aa9b5'), (.67, '#71808d'), (1, '#525f6c')])}</linearGradient>
<linearGradient id="glow">{stops([(0, '#c3e93f'), (.12, '#cdf04a'), (.16, '#eeff9c'), (.32, '#e6fb84'), (.37, '#b9e234'), (.62, '#a2d227'), (.67, '#78a51a'), (1, '#587d12')])}</linearGradient>
<linearGradient id="clamp">{stops([(0, '#4b5561'), (.35, '#434d58'), (.7, '#343c46'), (1, '#262d35')])}</linearGradient>
<filter id="brush" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".035 .012" numOctaves="3" seed="4"/>
<feColorMatrix values="0 0 0 0 .08  0 0 0 0 .1  0 0 0 0 .12  2.6 0 0 0 -1.1"/></filter>
</defs>
{rod(1, 152, 72, 414, 56)}{rod(2, 360, 72, 414, 56)}{rod(3, 256, 100, 442, 60)}
{clamp(258, 62)}
</svg>'''
    path = os.path.join(HERE, 'fuel_rod.svg')
    with open(path, 'w') as f:
        f.write(svg)
    subprocess.run([os.environ.get('CHROME', 'google-chrome'), '--headless', '--no-sandbox', '--hide-scrollbars', '--window-size=512,512',
                    '--default-background-color=00000000', f'--screenshot={HERE}/fuel_rod.png', f'file://{path}'], check=True, stderr=subprocess.DEVNULL)
    os.remove(path)


if __name__ == '__main__':
    for draw in (uranium, fuel_rod):
        if not sys.argv[1:] or draw.__name__ in sys.argv[1:]:
            draw()
