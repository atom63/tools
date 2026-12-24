# Builds public/fonts/GeistMono-Regular.woff and GeistMono-Bold.woff, the Micrographics tool's
# label faces, from the variable public/fonts/GeistMono-Variable.woff2 (OFL, see Geist-OFL.txt).
# Usage: pip install fonttools brotli && python scripts/fonts/build_mono_fonts.py
#
# opentype.js reads neither WOFF2 nor variable outlines, so each weight is pinned to a static
# instance and saved as WOFF. Only printable ASCII, Latin-1 and the few symbols the labels use
# are kept; CJK falls back to Noto Sans SC (see src/tools/layout/face.ts).
import os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

SRC = 'public/fonts/GeistMono-Variable.woff2'
KEEP = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | {ord(c) for c in '×→←↑↓▶●○△▲·°—–…‰±'}

for name, weight in [('Regular', 400), ('Bold', 700)]:
    font = instancer.instantiateVariableFont(TTFont(SRC), {'wght': weight})
    opts = subset.Options(); opts.layout_features = ['kern']; opts.name_IDs = ['*']; opts.notdef_outline = True; opts.hinting = False
    s = subset.Subsetter(opts); s.populate(unicodes=sorted(KEEP & set(font.getBestCmap()))); s.subset(font)
    font.flavor = 'woff'
    out = f'public/fonts/GeistMono-{name}.woff'
    font.save(out)
    print(out, len(font.getBestCmap()), 'glyphs', os.path.getsize(out), 'bytes')
