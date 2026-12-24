"""Render the first Subject Mask samples (our own still lifes, since replaced; see PROMPTS.md).

Each subject is a surface of revolution (or a union of them) shaded under an
orthographic camera with a soft key light, specular glaze, ambient occlusion
near the floor and a contact shadow on a light paper backdrop, plus a little
sensor grain so the mask extractor sees photo-like noise rather than flat fills.

    python3 scripts/samples/render_subjects.py public/samples

Requires numpy and Pillow. Output is deterministic (fixed RNG seeds).
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 1200, 1500


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def value_noise(shape, scale, seed):
    rng = np.random.default_rng(seed)
    gh, gw = int(shape[0] / scale) + 3, int(shape[1] / scale) + 3
    grid = rng.random((gh, gw))
    ys = np.arange(shape[0]) / scale
    xs = np.arange(shape[1]) / scale
    y0, x0 = ys.astype(int), xs.astype(int)
    fy, fx = ys - y0, xs - x0
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = grid[y0][:, x0]
    b = grid[y0][:, x0 + 1]
    c = grid[y0 + 1][:, x0]
    d = grid[y0 + 1][:, x0 + 1]
    top = a + (b - a) * fx[None, :]
    bot = c + (d - c) * fx[None, :]
    return top + (bot - top) * fy[:, None]


def fbm(shape, scale, seed, octaves=4):
    total = np.zeros(shape)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        total += amp * value_noise(shape, scale / (2**o), seed + o)
        norm += amp
        amp *= 0.5
    return total / norm


class Lathe:
    """Surface of revolution: radius r(y) for y in [y0, y1] (pixels, y down), axis at cx."""

    def __init__(self, cx, ys, rs, albedo, spec=0.35, gloss=40.0, name=""):
        order = np.argsort(ys)
        self.ys = np.asarray(ys, float)[order]
        self.rs = np.asarray(rs, float)[order]
        self.cx = cx
        self.albedo = albedo  # callable (x, y, z, n) -> rgb array, or tuple
        self.spec = spec
        self.gloss = gloss
        self.name = name

    def radius(self, y):
        return np.interp(y, self.ys, self.rs, left=0, right=0)

    def hit(self, X, Y):
        r = self.radius(Y)
        dx = X - self.cx
        inside = np.abs(dx) < r
        z = np.sqrt(np.clip(r * r - dx * dx, 0, None))
        dr = np.gradient(self.radius(Y[:, :1].repeat(1, 1)), axis=0)  # dr/dy per row
        dr = np.broadcast_to(dr, X.shape)
        rr = np.maximum(r, 1e-6)
        n = np.stack([dx / rr, -dr, z / rr], axis=-1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
        return inside, z, n


def camera(yaw_deg, pitch_deg):
    """World -> camera rotation for box objects (image axes: x right, y down, z toward the viewer)."""
    a, b = math.radians(yaw_deg), math.radians(pitch_deg)
    ry = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    rx = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    return rx @ ry


class Box:
    """Axis-aligned box in world space, seen through a shared camera rotation, ray-cast orthographically."""

    def __init__(self, lo, hi, rot, offset, albedo, spec=0.15, gloss=20.0):
        self.lo = np.asarray(lo, float)
        self.hi = np.asarray(hi, float)
        self.rot = rot
        self.offset = np.asarray(offset, float)
        self.albedo = albedo
        self.spec = spec
        self.gloss = gloss

    def hit(self, X, Y):
        far = 4000.0
        o_c = np.stack([X - self.offset[0], Y - self.offset[1], np.full(X.shape, far)], -1)
        o_w = o_c @ self.rot  # R^T applied to row vectors
        d_w = np.array([0.0, 0.0, -1.0]) @ self.rot
        with np.errstate(divide="ignore", invalid="ignore"):
            t1 = (self.lo - o_w) / d_w
            t2 = (self.hi - o_w) / d_w
        tn = np.minimum(t1, t2)
        tf = np.maximum(t1, t2)
        tmin = tn.max(-1)
        tmax = tf.min(-1)
        inside = tmin < tmax
        z = far - tmin
        axis = tn.argmax(-1)
        n_w = np.zeros(X.shape + (3,))
        for i in range(3):
            n_w[..., i] = np.where(axis == i, -np.sign(d_w[i]) if d_w[i] != 0 else 0, 0)
        n = n_w @ self.rot.T
        return inside, np.where(inside, z, -1e9), n


def profile(points, samples=400):
    """Catmull-Rom through (y, r) control points -> dense arrays."""
    pts = np.asarray(points, float)
    out_y, out_r = [], []
    p = np.vstack([pts[0], pts, pts[-1]])
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, samples // len(pts), endpoint=False):
            t2, t3 = t * t, t * t * t
            v = 0.5 * ((2 * p[i]) + (-p[i - 1] + p[i + 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t2 + (-p[i - 1] + 3 * p[i] - 3 * p[i + 1] + p[i + 2]) * t3)
            out_y.append(v[0])
            out_r.append(max(v[1], 0))
    out_y.append(pts[-1][0])
    out_r.append(pts[-1][1])
    return out_y, out_r


def render(objects, floor_y, backdrop, seed, shadow_rx, shadow_cx):
    Y, X = np.mgrid[0:H, 0:W].astype(float)
    rng = np.random.default_rng(seed)

    # Paper backdrop: soft vertical falloff + vignette.
    bg = np.asarray(backdrop, float)[None, None, :] * (0.97 + 0.05 * (1 - Y / H))[..., None]
    vign = 1 - 0.06 * (((X - W / 2) / W) ** 2 + ((Y - H * 0.45) / H) ** 2)
    img = bg * vign[..., None]

    # Contact shadow.
    sh = np.exp(-(((X - shadow_cx) / shadow_rx) ** 2 + ((Y - floor_y) / (shadow_rx * 0.16)) ** 2) * 2.2)
    sh_soft = np.exp(-(((X - shadow_cx - 60) / (shadow_rx * 1.6)) ** 2 + ((Y - floor_y + 4) / (shadow_rx * 0.35)) ** 2) * 2)
    img *= (1 - 0.55 * sh - 0.18 * sh_soft)[..., None]

    zbuf = np.full((H, W), -1e9)
    light = np.array([-0.55, -0.6, 0.6])
    light /= np.linalg.norm(light)
    view = np.array([0.0, 0.0, 1.0])
    half = light + view
    half /= np.linalg.norm(half)

    for obj in objects:
        inside, z, n = obj.hit(X, Y)
        mask = inside & (z > zbuf)
        if not mask.any():
            continue
        alb = obj.albedo(X, Y, z, n) if callable(obj.albedo) else np.broadcast_to(np.asarray(obj.albedo, float), (H, W, 3))
        ndl = np.clip((n * light).sum(-1), 0, 1)
        wrap = np.clip(((n * light).sum(-1) + 0.35) / 1.35, 0, 1)
        ndh = np.clip((n * half).sum(-1), 0, 1)
        fres = (1 - np.clip(n[..., 2], 0, 1)) ** 3
        ao = 0.55 + 0.45 * smoothstep(0, 140, floor_y - Y)
        diffuse = 0.18 + 0.62 * wrap + 0.2 * ndl
        col = alb * (diffuse * ao)[..., None]
        col += (obj.spec * ndh**obj.gloss)[..., None] * 255
        col += (fres * 0.18)[..., None] * np.asarray(backdrop, float)
        img = np.where(mask[..., None], col, img)
        zbuf = np.where(mask, z, zbuf)

    img += rng.normal(0, 2.2, img.shape)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def table_lamp():
    """台灯: weighted round base, slim brass stem, drum linen shade lit from inside."""
    cx, floor = 600, 1320
    weave = fbm((H, W), 3, 71)
    base = Lathe(cx, *profile([(1250, 150), (1262, 172), (1300, 176), (1320, 168)]), (40, 42, 44), spec=0.5, gloss=70)
    stem = Lathe(cx, *profile([(640, 14), (900, 14), (1250, 16)]), (196, 160, 92), spec=0.7, gloss=90)
    ys, rs = profile([(300, 210), (320, 214), (640, 330), (660, 332)])

    def linen(X, Y, z, n):
        glow = smoothstep(300, 660, Y)[..., None] * 18
        return np.array([236, 222, 196.0]) * (0.95 + 0.07 * weave[..., None]) + glow

    shade = Lathe(cx, ys, rs, linen, spec=0.05, gloss=8)
    return render([base, stem, shade], floor, (230, 230, 226), 7, 260, cx)


def pendant():
    """吊灯: ceiling canopy and cord, enamel dome shade with a brass collar and a bare bulb."""
    cx, floor = 600, 1180
    canopy = Lathe(cx, *profile([(150, 70), (175, 74), (190, 40)]), (200, 162, 88), spec=0.6, gloss=80)
    cord = Lathe(cx, *profile([(190, 6), (600, 6), (640, 7)]), (34, 34, 36), spec=0.2, gloss=20)
    collar = Lathe(cx, *profile([(630, 40), (650, 46), (700, 50), (720, 60)]), (200, 162, 88), spec=0.7, gloss=90)
    enamel = fbm((H, W), 50, 72)

    def dome(X, Y, z, n):
        return np.array([38, 92, 78.0]) * (0.94 + 0.08 * enamel[..., None])

    shade = Lathe(cx, *profile([(700, 62), (760, 170), (880, 300), (1000, 390), (1080, 430), (1100, 432)]), dome, spec=0.6, gloss=80)
    bulb = Lathe(cx, *profile([(1060, 0), (1080, 80), (1130, 96), (1170, 70), (1185, 0)]), (252, 244, 214), spec=0.2, gloss=20)
    return render([canopy, cord, collar, bulb, shade], floor, (234, 232, 228), 8, 120, cx)


def side_table():
    """边几: round oak top, tulip pedestal, flat disc foot."""
    cx, floor = 600, 1300
    grain = fbm((H, W), 9, 73)

    def oak(X, Y, z, n):
        rings = 0.5 + 0.5 * np.sin((X - cx) / 9 + grain * 6)
        return np.array([190, 146, 98.0]) * (0.9 + 0.1 * rings[..., None])

    def lacquer(X, Y, z, n):
        return np.array([58, 60, 64.0]) * (0.94 + 0.08 * grain[..., None])

    top = Lathe(cx, *profile([(520, 380), (540, 392), (580, 392), (600, 370)]), oak, spec=0.35, gloss=40)
    stem = Lathe(cx, *profile([(600, 120), (680, 70), (900, 48), (1180, 64), (1250, 120)]), lacquer, spec=0.45, gloss=60)
    foot = Lathe(cx, *profile([(1240, 200), (1260, 250), (1290, 256), (1300, 240)]), lacquer, spec=0.45, gloss=60)
    return render([foot, stem, top], floor, (232, 228, 220), 9, 300, cx)


def chair():
    """椅子: an oak-framed chair with a woven-cord seat and a solid back, three-quarter view."""
    rot = camera(-32, -18)
    offset = (600, 760)
    cord = fbm((H, W), 4, 74)
    grain = fbm((H, W), 12, 75)

    def oak(X, Y, z, n):
        return np.array([176, 128, 80.0]) * (0.88 + 0.16 * grain[..., None])

    def woven(X, Y, z, n):
        weave = (np.sin(X / 5) * np.sin(Y / 5) > 0).astype(float)
        return np.array([214, 172, 64.0]) * (0.86 + 0.1 * weave[..., None] + 0.06 * cord[..., None])

    def back(X, Y, z, n):
        return np.array([44, 70, 92.0]) * (0.92 + 0.08 * cord[..., None])

    s, h = 210, 420  # half seat width, seat height (world y up is negative)
    leg = 22
    parts = []
    for x in (-s + leg, s - leg):
        for zz in (-s + leg, s - leg):
            parts.append(Box((x - leg, 0, zz - leg), (x + leg, h, zz + leg), rot, offset, oak))
    # Back legs continue up to the top rail.
    for x in (-s + leg, s - leg):
        parts.append(Box((x - leg, -380, -s), (x + leg, 0, -s + 2 * leg), rot, offset, oak))
    parts.append(Box((-s, -24, -s), (s, 26, s), rot, offset, woven))
    parts.append(Box((-s + leg, -360, -s + 6), (s - leg, -120, -s + 30), rot, offset, back))
    parts.append(Box((-s, 300, -s), (s, 330, -s + 2 * leg), rot, offset, oak))
    parts.append(Box((-s, 300, s - 2 * leg), (s, 330, s), rot, offset, oak))
    # Feet sit on the floor at world y = h; find their image height for the contact shadow.
    foot = rot @ np.array([0.0, h, 0.0])
    floor = int(offset[1] + foot[1] + 60)
    return render(parts, floor, (233, 230, 224), 10, 330, 600)


def lantern():
    """灯笼: ribbed red paper body, gilt top and bottom rings, and a tassel."""
    cx, floor = 600, 1330
    body_ys, body_rs = profile([(330, 190), (360, 250), (460, 330), (600, 360), (740, 330), (840, 250), (870, 190)])
    top_ys, top_rs = profile([(290, 150), (300, 196), (335, 200), (345, 150)])
    bottom_ys, bottom_rs = profile([(855, 150), (865, 196), (900, 200), (910, 140)])
    knob_ys, knob_rs = profile([(910, 40), (930, 46), (960, 30)])
    tassel_ys, tassel_rs = profile([(960, 14), (1000, 22), (1150, 44), (1300, 58), (1330, 0)])
    paper = fbm((H, W), 30, 61)
    threads = fbm((H, W), 4, 62)

    def red(X, Y, z, n):
        theta = np.arctan2(X - cx, np.maximum(z, 1e-3))
        rib = np.abs(np.sin(theta * 9)) ** 6
        base = np.array([196, 36, 30.0])
        col = base * (0.88 + 0.12 * paper[..., None]) * (1 - 0.28 * rib[..., None])
        return col

    def gold(X, Y, z, n):
        return np.array([214, 168, 70.0]) * (0.9 + 0.12 * paper[..., None])

    def tassel(X, Y, z, n):
        return np.array([188, 30, 34.0]) * (0.8 + 0.25 * threads[..., None])

    objects = [
        Lathe(cx, tassel_ys, tassel_rs, tassel, spec=0.05, gloss=8),
        Lathe(cx, knob_ys, knob_rs, gold, spec=0.5, gloss=60),
        Lathe(cx, body_ys, body_rs, red, spec=0.18, gloss=20),
        Lathe(cx, top_ys, top_rs, gold, spec=0.55, gloss=60),
        Lathe(cx, bottom_ys, bottom_rs, gold, spec=0.55, gloss=60),
    ]
    return render(objects, floor, (236, 233, 226), 6, 150, cx)


SUBJECTS = {"table-lamp": table_lamp, "chair": chair, "pendant": pendant, "side-table": side_table, "lantern": lantern}


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "public/samples")
    out.mkdir(parents=True, exist_ok=True)
    for name, fn in SUBJECTS.items():
        img = fn()
        img.save(out / f"{name}.jpg", quality=88, optimize=True, progressive=False)
        print(name, (out / f"{name}.jpg").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
