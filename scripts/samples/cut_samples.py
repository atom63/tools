"""Cuts the sample photos out of their backdrop and writes public/samples/cutouts/<name>.jpg, light on dark.

pip install onnxruntime pymatting pillow scipy, and the BiRefNet-general model of github.com/danielgatis/rembg.
python cut_samples.py <model.onnx> <folder of photos> <out folder> <name> [<name>...]
"""

import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image
from pymatting import estimate_alpha_cf
from scipy import ndimage as nd

# Hair, leaves and tassels keep the matte as it is; any other edge is smoothed along its length.
SOFT = {"horse", "long-coat", "lantern", "broccoli", "pineapple"}
# Slots the model leaves filled, as (rows, columns): there, what has the colour of the backdrop goes.
GAPS = {
    "monstera": [(slice(545, 632), slice(738, 785)), (slice(885, 948), slice(612, 648)), (slice(936, 964), slice(525, 574)), (slice(840, 860), slice(508, 526))],
    "broccoli": [(slice(705, 749), slice(712, 760))],
}

# The can's lid is as light as the backdrop, so its upper edge is the ellipse measured on the photo: centre x, y, half width, half height.
LID = (600.4, 330.1, 199.2, 68.7)


def model_mask(session, image):
    small = np.asarray(image.resize((1024, 1024), Image.LANCZOS)) / 255.0
    small = ((small - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype("float32")
    found = 1 / (1 + np.exp(-session.run(None, {session.get_inputs()[0].name: small})[-1][0, 0]))
    return np.asarray(Image.fromarray((found * 255).astype("uint8")).resize(image.size, Image.LANCZOS)) / 255.0


def matte(photo, found):
    trimap = np.full(found.shape, 0.5)
    trimap[nd.binary_erosion(found > 0.9, iterations=5)] = 1
    trimap[nd.binary_erosion(found < 0.1, iterations=5)] = 0
    return ((estimate_alpha_cf(photo, trimap) - 0.1) / 0.86).clip(0, 1)


def between_hairs(photo, alpha):
    """The backdrop seen through the horse's mane and tail: whatever is too light to be the horse."""
    light = photo.mean(2) * 255
    ground = np.median(light[:40]) * 0.85
    hair = np.zeros(alpha.shape, bool)
    hair[:820, :640] = True
    hair[700:1200, :420] = True
    return np.where(hair, np.minimum(alpha, ((ground - light) / (ground - 125)).clip(0, 1)), alpha)


def open_gap(photo, alpha, box):
    ground = np.median(photo[:40].reshape(-1, 3), 0)
    part = photo[box]
    light = part.mean(2)
    # Compared at the same lightness, so a shaded slot still counts as backdrop.
    off = np.abs(part - ground * (light[..., None] / ground.mean())).max(2) * 255
    keep = ((off - 8) / 40).clip(0, 1)
    keep[light < 140 / 255] = 1
    alpha[box] = np.minimum(alpha[box], keep)


def lid(alpha):
    x, y, half_width, half_height = LID
    rows, columns = np.mgrid[: round(y), : alpha.shape[1]]
    reach = np.hypot((columns - x) / half_width, (rows - y) / half_height)
    alpha[: round(y)] = ((1 - reach) * half_height + 0.5).clip(0, 1)


def cut(session, path):
    image = Image.open(path).convert("RGB")
    photo = np.asarray(image) / 255.0
    alpha = matte(photo, model_mask(session, image))
    if path.stem == "horse":
        alpha = between_hairs(photo, alpha)
    for box in GAPS.get(path.stem, []):
        open_gap(photo, alpha, box)
    labels, count = nd.label(alpha > 0.3)
    sizes = nd.sum(alpha > 0.3, labels, range(1, count + 1))
    kept = np.isin(labels, 1 + np.flatnonzero(sizes >= 60))
    alpha = np.where(nd.binary_dilation(kept, iterations=2), alpha, 0)
    if path.stem not in SOFT:
        alpha = ((nd.gaussian_filter(alpha, 1.5) - 0.5) * 2 + 0.4).clip(0, 1)
    if path.stem == "soda-can":
        lid(alpha)
    return Image.fromarray((alpha * 255).round().astype("uint8"))


if __name__ == "__main__":
    model, photos, out, *names = sys.argv[1:]
    options = ort.SessionOptions()
    options.enable_cpu_mem_arena = False
    session = ort.InferenceSession(model, options)
    for name in names:
        # Baseline: the app's decoder reads nothing else.
        cut(session, Path(photos) / f"{name}.jpg").save(Path(out) / f"{name}.jpg", quality=88)
