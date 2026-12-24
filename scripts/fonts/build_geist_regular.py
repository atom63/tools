"""Builds public/fonts/Geist-Regular.woff: Geist at weight 400 from the variable font, subset to Latin,
punctuation and the arrows and circled marks the stepped type poster uses (src/tools/layout/type/).
opentype.js cannot read woff2 or variable outlines, so the engine needs this static instance.
Run: python3 scripts/fonts/build_geist_regular.py (needs fonttools and brotli)."""
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

font = instancer.instantiateVariableFont(TTFont('public/fonts/Geist-Variable.woff2'), {'wght': 400})
options = subset.Options()
options.flavor = 'woff'
options.layout_features = ['kern', 'liga']
options.name_IDs = ['*']
options.notdef_outline = True
text = ''.join(chr(c) for c in range(0x20, 0x7F)) + '↘↗→←↓↑○●①②③④⑤⑥⑦⑧⑨❶❷❸·—–‘’“”…•×'
subsetter = subset.Subsetter(options)
subsetter.populate(text=text)
subsetter.subset(font)
font.flavor = 'woff'
font.save('public/fonts/Geist-Regular.woff')
