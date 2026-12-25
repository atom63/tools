"""Builds the 25 picked typefaces (Inter Tight to 凌东齐伋体) into public/fonts, with their licences.

Latin faces keep Latin only; a Chinese face keeps GB2312, its punctuation and its own Latin, and gets a second tiny file
with just its name and the alphabet, so the editor's list can show it without loading all of it. As in build_poster_fonts.py, each file is
a static WOFF with its overlaps merged. Every font is renamed: some licences reserve the original name for the original
files. The Arphic licence also asks for a notice of the change in the file, so every file has one.

Usage: pip install fonttools skia-pathops brotli && python scripts/fonts/build_picked_fonts.py <latin> <han> [name ...]
  <latin>  a folder with the @fontsource packages of LATIN_FACES (its node_modules)
  <han>    a folder with the files of HAN_FACES
"""

import os
import shutil
import sys
from collections import Counter

from fontTools.pens.recordingPen import RecordingPen
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer

OUT = "public/fonts"
LATIN = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {ord(c) for c in "×→←↑↓↗↘↙↖▶●○◯△▲■□◆◇★☆♪·°—–…‰±①②③④⑤⑥⑦⑧⑨“”‘’"}
# What the Chinese files lack, the accents beside those of pinyin, and what every file lacks: the letters of Polish, Czech,
# Turkish and the like, and a few signs.
MORE = set(range(0xA1, 0x180)) - {0xAD} | set(range(0x218, 0x21C)) | {ord(c) for c in "€™•‚„‹›†‡′″–—‘’“”…"}
CJK_PUNCT = set(range(0x3000, 0x3040)) | set(range(0xFF01, 0xFF5F))


def gb2312(first, last):
    chars = set()
    for lead in range(first, last):
        for trail in range(0xA1, 0xFF):
            try:
                chars.add(ord(bytes([lead, trail]).decode("gb2312")))
            except UnicodeDecodeError:
                pass
    return chars


# The common characters of GB2312 and the rare ones.
LEVEL_1 = gb2312(0xB0, 0xD8)
LEVEL_2 = gb2312(0xD8, 0xF8)
# The common characters of Big5 that GB2312 has not: Traditional text.
TRADITIONAL = {ord(c) for lead in range(0xA4, 0xC7) for trail in [*range(0x40, 0x7F), *range(0xA1, 0xFF)] for c in bytes([lead, trail]).decode("big5", "ignore") if "\u4e00" <= c <= "\u9fff"} - LEVEL_1 - LEVEL_2


# File, package, weights of the static files (or the axes of a variable one).
LATIN_FACES = {
    "InterTight-Regular": ("inter-tight", 400),
    "InterTight-Bold": ("inter-tight", 700),
    "InstrumentSans-Regular": ("instrument-sans", 400),
    "InstrumentSans-Bold": ("instrument-sans", 700),
    "FunnelDisplay-Regular": ("funnel-display", 400),
    "FunnelDisplay-Bold": ("funnel-display", 700),
    "Mattone-Regular": ("mattone", 400),
    "Mattone-Black": ("mattone", 900),
    "BebasNeue-Regular": ("bebas-neue", 400),
    "Gupter-Regular": ("gupter", 400),
    "Gupter-Bold": ("gupter", 700),
    "InstrumentSerif-Regular": ("instrument-serif", 400),
    "Newsreader-Medium": ("newsreader", {"wght": 500, "opsz": 72}),
    "YoungSerif-Regular": ("young-serif", 400),
    "SpecialGothicExpanded-Regular": ("special-gothic-expanded-one", 400),
    "BBHBartle-Regular": ("bbh-bartle", 400),
    "ZalandoSansExpanded-Regular": ("zalando-sans-expanded", 400),
    "ZalandoSansExpanded-Bold": ("zalando-sans-expanded", 800),
    "SpecialElite-Regular": ("special-elite", 400),
    "LibertinusMono-Regular": ("libertinus-mono", 400),
    "IBMPlexMono-Regular": ("ibm-plex-mono", 400),
    "IBMPlexMono-Medium": ("ibm-plex-mono", 500),
    "SpaceMono-Regular": ("space-mono", 400),
    "SpaceMono-Bold": ("space-mono", 700),
}

# File, source, its Chinese name in the editor's list.
HAN_FACES = {
    "HanNarrow-Bold": ("ChillDuanSans_CondensedBold.otf", "寒蝉端黑窄"),
    "HanWide-Bold": ("ChillDuanSans_ExpandedBold.otf", "寒蝉端黑宽"),
    "HanDin-Bold": ("ChillDINGothic_ConBold.otf", "寒蝉德黑窄"),
    "HanGlow-Black": ("GlowSansSC-Normal-Heavy.otf", "未来荧黑"),
    "HanFlex-Bold": ("FlexSansGB-Bold.ttf", "械黑"),
    "KaiChill-Regular": ("ChillKai.ttf", "寒蝉正楷"),
    "KaiTW-Regular": ("台湾全字库正楷体.ttf", "全字库正楷"),
    "KaiUming-Regular": ("UKaiCN.ttf", "文鼎中楷"),
    "Qiji-Regular": ("凌东齐伋复刻combo.ttf", "凌东齐伋体"),
}


# A written face has many times the points of a drawn one: its rare characters go to the file for Traditional text
# (`-extra`), loaded when a text has one of them.
SPLIT = {"KaiChill-Regular", "KaiTW-Regular", "KaiUming-Regular", "Qiji-Regular"}


def drawn(font):
    """The characters a font draws: some map what they lack to a blank, or to a box they give to many characters."""
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    outlines = {}
    for code, glyph in cmap.items():
        pen = RecordingPen()
        glyphs[glyph].draw(pen)
        outlines[code] = str(pen.value)
    shared = Counter(outlines.values())
    return {code for code, outline in outlines.items() if chr(code).isspace() or (outline != "[]" and shared[outline] < 8)}


def write(font, keep, path, name):
    options = subset.Options()
    options.layout_features = ["kern", "palt"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    options.hinting = False
    options.drop_tables += ["DSIG", "vhea", "vmtx", "VORG", "meta"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=sorted(keep & drawn(font)))
    subsetter.subset(font)
    removeOverlaps(font, ignoreErrors=True)
    family, style = name.split("-")
    names = font["name"]
    names.names = [record for record in names.names if record.nameID in (0, 13, 14)]
    for name_id, text in {1: f"A63 {family} {style}", 2: "Regular", 4: f"A63 {family} {style}", 6: f"A63{family}-{style}", 10: "Changed for ATOM63 Tools on 2026-12-24: fewer characters, merged outlines, renamed, saved as WOFF."}.items():
        names.setName(text, name_id, 3, 1, 0x409)
    font.flavor = "woff"
    font.save(path)
    print(path, len(font.getBestCmap()), "characters", os.path.getsize(path) // 1024, "KB", flush=True)


def latin(name, folder):
    package, weight = LATIN_FACES[name]
    variable = isinstance(weight, dict)
    base = f"{folder}/{'@fontsource-variable' if variable else '@fontsource'}/{package}"
    file = f"{base}/files/{package}-latin-{'standard' if variable else weight}-normal.woff2"
    font = TTFont(file)
    if variable:
        font = instancer.instantiateVariableFont(font, weight)
    write(font, LATIN, f"{OUT}/{name}.woff", name)
    family = name.split("-")[0]
    if not os.path.exists(f"{OUT}/{family}-OFL.txt"):
        shutil.copy(f"{base}/LICENSE", f"{OUT}/{family}-LICENSE.txt")


def more(folder):
    """What stands behind every face for a letter such as É or ł and for a euro sign, cut from two of the Latin ones."""
    for name, package, weight in [("MoreSans-Regular", "inter-tight", 400), ("MoreSans-Bold", "inter-tight", 700), ("MoreSans-Black", "inter-tight", 900), ("MoreSerif-Regular", "newsreader", 400), ("MoreSerif-Bold", "newsreader", 800)]:
        # A package keeps the letters in one file and most of the signs in another.
        merged = Merger().merge([f"{folder}/@fontsource/{package}/files/{package}-{part}-{weight}-normal.woff2" for part in ("latin", "latin-ext")])
        write(merged, MORE, f"{OUT}/{name}.woff", name)


def han(name, folder):
    file, label = HAN_FACES[name]
    path = f"{folder}/{file}"
    write(TTFont(path), LEVEL_1 | CJK_PUNCT | LATIN | (set() if name in SPLIT else LEVEL_2), f"{OUT}/{name}.woff", name)
    write(TTFont(path), TRADITIONAL | (LEVEL_2 if name in SPLIT else set()), f"{OUT}/{name}-extra.woff", name)
    write(TTFont(path), {ord(c) for c in label} | set(range(0x20, 0x7F)), f"{OUT}/names/{name}.woff", name)


def punctuation():
    """What stands behind every Chinese face: a few of them lack marks, and a whole Noto face is too large for a comma."""
    for name, source in {"PunctSans-Bold": "NotoSansSC-Bold-subset", "PunctSerif-Light": "NotoSerifSC-Light-subset"}.items():
        write(TTFont(f"{OUT}/{source}.woff"), CJK_PUNCT | LATIN - set(range(0x20, 0x7F)), f"{OUT}/{name}.woff", name)


if __name__ == "__main__":
    latin_folder, han_folder, *only = sys.argv[1:]
    os.makedirs(f"{OUT}/names", exist_ok=True)
    if not only:
        punctuation()
        more(latin_folder)
    for name in only or [*LATIN_FACES, *HAN_FACES]:
        latin(name, latin_folder) if name in LATIN_FACES else han(name, han_folder)
