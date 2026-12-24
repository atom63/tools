# Rebuilds public/fonts/NotoSerifSC-Black-subset.woff and InstrumentSerif-Italic.woff.
# Usage: npm pack @fontsource/noto-serif-sc@5.3.1 && mkdir serif && tar xzf fontsource-noto-serif-sc-5.3.1.tgz -C serif
#        npm pack @fontsource/instrument-serif@5.3.0 && mkdir italic && tar xzf fontsource-instrument-serif-5.3.0.tgz -C italic
#        pip install fonttools brotli && python scripts/fonts/build_serif_fonts.py
# Run from the directory that holds 'serif/package' and 'italic/package'; output lands in the current directory.
#
# The 宋体 keeps GB2312 level 1 (the 3,755 common characters) + ASCII + CJK punctuation: 1.1 MB as
# WOFF, against 2.0 MB for all of GB2312. Rarer characters fall back to Noto Sans SC Black, which
# keeps the full GB2312 set (see src/tools/glyph-fill/font.ts). The italic is Instrument Serif's
# Latin subset as fontsource ships it, copied unchanged.
import glob, os, shutil
from fontTools.ttLib import TTFont
from fontTools.merge import Merger
from fontTools import subset

want = set(range(0x20, 0x7f))
for hi in range(0xB0, 0xD8):  # GB2312 level 1 rows
    for lo in range(0xA1, 0xFF):
        try: want.add(ord(bytes([hi, lo]).decode('gb2312')))
        except Exception: pass
for hi in range(0xA1, 0xAA):  # GB2312 symbol rows
    for lo in range(0xA1, 0xFF):
        try: want.add(ord(bytes([hi, lo]).decode('gb2312')))
        except Exception: pass
want |= set(range(0x3000, 0x3040)) | set(range(0xFF00, 0xFF60))

files = sorted(glob.glob('serif/package/files/noto-serif-sc-*-900-normal.woff'))
cov = {f: want & set(TTFont(f).getBestCmap()) for f in files}
cov = {f: hit for f, hit in cov.items() if hit}
tmp = []
for i, f in enumerate(cov):
    t = TTFont(f); t.flavor = None; p = f'm{i}.otf'; t.save(p); tmp.append(p)
Merger().merge(tmp).save('merged.otf')
for p in tmp: os.remove(p)
opts = subset.Options(); opts.layout_features = ['kern']; opts.name_IDs = ['*']; opts.notdef_outline = True; opts.hinting = False
font = TTFont('merged.otf'); s = subset.Subsetter(opts); s.populate(unicodes=sorted(want)); s.subset(font)
font.flavor = 'woff'; font.save('NotoSerifSC-Black-subset.woff')
os.remove('merged.otf')
print(len(font.getBestCmap()), 'glyphs mapped', os.path.getsize('NotoSerifSC-Black-subset.woff'), 'bytes')
shutil.copy('italic/package/files/instrument-serif-latin-400-italic.woff', 'InstrumentSerif-Italic.woff')
