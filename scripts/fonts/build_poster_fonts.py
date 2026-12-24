# Builds the poster type library (docs/LAYOUT_OPTICAL.md, "Faces"),
# all from SIL OFL 1.1 sources on github.com/google/fonts (ofl/<family>/):
#
# - NotoSerifSC-Light-subset.woff: Noto Serif SC at 300, GB2312 Han and punctuation: a thin Song set large.
# - NotoSansTC-{Light,Regular,Bold,Black}-extra.woff and NotoSerifTC-{Light,Black}-extra.woff: the Big5 level 1
#   characters GB2312 lacks, and kana. They stand behind the Simplified faces and load only when a text
#   needs them (Traditional Chinese, Japanese kana).
# - Poppins, Montserrat, Outfit, Red Hat Display and Host Grotesk in three weights each, Latin only.
#
# Sources (not committed) by file name in one folder:
#   NotoSerifSC[wght].ttf NotoSansTC[wght].ttf NotoSerifTC[wght].ttf Poppins-{Light,Medium,Bold}.ttf
#   Montserrat[wght].ttf Outfit[wght].ttf RedHatDisplay[wght].ttf HostGrotesk[wght].ttf
# Usage: pip install fonttools skia-pathops && python scripts/fonts/build_poster_fonts.py <folder>
#
# opentype.js reads neither WOFF2 nor variable outlines, so each weight is a static WOFF instance.
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer
from fontTools import subset

src = sys.argv[1]
LATIN = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {ord(c) for c in '×→←↑↓↗↘↙↖▶●○◯△▲■□◆◇★☆♪·°—–…‰±①②③④⑤⑥⑦⑧⑨“”‘’'}
KANA = set(range(0x3040, 0x3100)) | set(range(0x31F0, 0x3200))
CJK_PUNCT = set(range(0x3000, 0x3040)) | set(range(0xFF01, 0xFF5F))


def table(codec, lead, trail):
    chars = set()
    for b1 in lead:
        for b2 in trail:
            try:
                chars.add(ord(bytes([b1, b2]).decode(codec)))
            except (UnicodeDecodeError, TypeError):
                pass
    return chars


GB2312 = table('gb2312', range(0xB0, 0xF8), range(0xA1, 0xFF))
BIG5_1 = table('big5', range(0xA4, 0xC7), list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)))


def build(name, weight, keep, out):
    font = TTFont(os.path.join(src, name))
    if weight is not None:
        font = instancer.instantiateVariableFont(font, {'wght': weight})
    opts = subset.Options()
    opts.layout_features = ['kern', 'palt']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    opts.hinting = False
    s = subset.Subsetter(opts)
    s.populate(unicodes=sorted(keep & set(font.getBestCmap())))
    s.subset(font)
    # Variable sources draw a glyph as overlapping strokes. The engine reads ink mass from the outline's area
    # (src/tools/layout/type/setter.ts), which counts an overlap twice, so the outlines are merged (skia-pathops).
    removeOverlaps(font, ignoreErrors=True)
    font.flavor = 'woff'
    path = f'public/fonts/{out}.woff'
    font.save(path)
    print(path, len(font.getBestCmap()), 'glyphs', os.path.getsize(path), 'bytes')


build('NotoSerifSC[wght].ttf', 300, GB2312 | CJK_PUNCT | LATIN, 'NotoSerifSC-Light-subset')
EXTRA = (BIG5_1 - GB2312) | KANA
for label, weight in [('Light', 300), ('Regular', 400), ('Bold', 700), ('Black', 900)]:
    build('NotoSansTC[wght].ttf', weight, EXTRA, f'NotoSansTC-{label}-extra')
for label, weight in [('Light', 300), ('Black', 900)]:
    build('NotoSerifTC[wght].ttf', weight, EXTRA, f'NotoSerifTC-{label}-extra')
for label in ['Light', 'Medium', 'Bold']:
    build(f'Poppins-{label}.ttf', None, LATIN, f'Poppins-{label}')
for family, weights in [('Montserrat', [300, 500, 800]), ('Outfit', [300, 500, 800]), ('RedHatDisplay', [300, 500, 900]), ('HostGrotesk', [300, 500, 800])]:
    for label, weight in zip(['Light', 'Medium', 'Bold'], weights):
        build(f'{family}[wght].ttf', weight, LATIN, f'{family}-{label}')
