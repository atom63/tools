# Rebuilds public/fonts/NotoSansSC-Black-subset.woff (weight 900, the default) or
# public/fonts/NotoSansSC-Regular-subset.woff (pass 400; the Type Layout layer's text face).
# Usage: npm pack @fontsource/noto-sans-sc@5.3.1 && tar xzf fontsource-noto-sans-sc-5.3.1.tgz
#        pip install fonttools brotli && python scripts/fonts/build_glyph_font.py [900|400]
# Run from the directory that holds the extracted 'package/' folder; output lands in the current directory.
import sys, glob, os
from fontTools.ttLib import TTFont
from fontTools.merge import Merger
from fontTools import subset
weight=sys.argv[1] if len(sys.argv)>1 else '900'
name={'900':'Black','400':'Regular'}[weight]
d='package/files'
files=sorted(glob.glob(d+f'/noto-sans-sc-*-{weight}-normal.woff'))
# which chars wanted: ASCII + CJK punctuation + GB2312 (levels 1+2) + common symbols
want=set(range(0x20,0x7f))
for hi in range(0xA1,0xF8):
    for lo in range(0xA1,0xFF):
        try: want.add(ord(bytes([hi,lo]).decode('gb2312')))
        except Exception: pass
want|=set(range(0x3000,0x3040))|set(range(0xFF00,0xFF60))|{0x2014,0x2026,0x2018,0x2019,0x201C,0x201D,0xB7,0x25CF,0x25A0,0x25B2,0x2605,0x2606,0x2665,0x2192}
cov={}
for f in files:
    t=TTFont(f); cm=t.getBestCmap()
    hit=want & set(cm)
    if hit: cov[f]=hit
print(len(want),'wanted;', len(cov),'slices needed; covered', len(set().union(*cov.values())))
# decompress needed slices to ttf/otf then merge
tmp=[]
for i,f in enumerate(cov):
    t=TTFont(f); t.flavor=None; p=f'm{i}.otf'; t.save(p); tmp.append(p)
m=Merger().merge(tmp)
m.save('merged.otf')
opts=subset.Options(); opts.layout_features=['kern','liga']; opts.name_IDs=['*']; opts.notdef_outline=True; opts.hinting=False
f=TTFont('merged.otf'); s=subset.Subsetter(opts); s.populate(unicodes=sorted(want)); s.subset(f)
f.save(f'NotoSansSC-{name}-subset.otf')
f.flavor='woff'; f.save(f'NotoSansSC-{name}-subset.woff')
for p in tmp: os.remove(p)
print(len(f.getBestCmap()),'glyphs mapped', os.path.getsize(f'NotoSansSC-{name}-subset.otf'), os.path.getsize(f'NotoSansSC-{name}-subset.woff'))
