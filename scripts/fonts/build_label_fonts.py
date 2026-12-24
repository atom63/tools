# Builds the Micrographics tool's label faces from OFL sources (see the *-OFL.txt next to them):
#
# - public/fonts/MPLUS1Code-Light.woff, -Regular.woff and -Bold.woff: M PLUS 1 Code at 300, 400 and 700, a
#   monospaced face whose Latin is exactly half the width of its kana (500 / 1000 units), kept to
#   Latin, kana, ー and CJK punctuation. Its own kanji cover under half of GB2312, so Han comes
#   from Noto Sans SC at the same weight instead: one word never mixes two kanji designs.
# - public/fonts/NotoSansSC-Light-subset.woff and -Bold-subset.woff: Noto Sans SC at 300 and 700,
#   GB2312 Han and punctuation, the Han partners of the light and bold label faces (the regular
#   partner is NotoSansSC-Regular-subset.woff). Text groups pair a bold lead with light notes.
#
# Sources (not committed): M PLUS 1 Code and Noto Sans SC variable TTFs from github.com/google/fonts
# (ofl/mplus1code/MPLUS1Code[wght].ttf, ofl/notosanssc/NotoSansSC[wght].ttf).
# Usage: pip install fonttools skia-pathops && python scripts/fonts/build_label_fonts.py <MPLUS1Code[wght].ttf> <NotoSansSC[wght].ttf>
#
# opentype.js reads neither WOFF2 nor variable outlines, so each weight is a static WOFF instance.
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer
from fontTools import subset

mplus_src, noto_src = sys.argv[1], sys.argv[2]

LATIN = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {ord(c) for c in '×→←↑↓▶●○△▲·°—–…‰±'}
KANA = set(range(0x3040, 0x3100)) | set(range(0x31F0, 0x3200))  # hiragana, katakana (with ー), small kana
CJK_PUNCT = set(range(0x3000, 0x3040)) | set(range(0xFF01, 0xFF5F))


def gb2312():
    chars = set()
    for b1 in range(0xB0, 0xF8):
        for b2 in range(0xA1, 0xFF):
            try:
                chars.add(ord(bytes([b1, b2]).decode('gb2312')))
            except UnicodeDecodeError:
                pass
    return chars


def build(src, weight, keep, out, merge=False):
    font = instancer.instantiateVariableFont(TTFont(src), {'wght': weight})
    opts = subset.Options()
    opts.layout_features = ['kern', 'palt']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    opts.hinting = False
    s = subset.Subsetter(opts)
    s.populate(unicodes=sorted(keep & set(font.getBestCmap())))
    s.subset(font)
    # The variable source draws a character as overlapping strokes. The layout engine sets these two weights as
    # titles and reads ink mass from the outline's area, which counts an overlap twice: merge the outlines.
    if merge:
        removeOverlaps(font, ignoreErrors=True)
    font.flavor = 'woff'
    font.save(out)
    print(out, len(font.getBestCmap()), 'glyphs', os.path.getsize(out), 'bytes')


for name, weight in [('Light', 300), ('Regular', 400), ('Bold', 700)]:
    build(mplus_src, weight, LATIN | KANA | CJK_PUNCT, f'public/fonts/MPLUS1Code-{name}.woff')
for name, weight in [('Light', 300), ('Bold', 700)]:
    build(noto_src, weight, gb2312() | CJK_PUNCT, f'public/fonts/NotoSansSC-{name}-subset.woff', merge=True)
