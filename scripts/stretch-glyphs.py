# Builds the letter shapes that Stretch draws with: Google Sans Flex capitals at
# several widths, each width given the weight that keeps its stems as heavy as
# weight 600 at normal width. Also builds the slanted cut used for quotes.
# Canvas can't set a font's width or slant, hence both.
#   pip install fonttools brotli uharfbuzz && python3 scripts/stretch-glyphs.py
import io, json, shutil
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.varLib.instancer import instantiateVariableFont

SRC = 'node_modules/@fontsource-variable/google-sans-flex/files/google-sans-flex-%s-%s-normal.woff2'
WIDTHS = [25, 50, 75, 100, 125, 151]
WEIGHT = 600

# Capitals, figures and punctuation only: stretched text is all capitals.
chars = [chr(c) for c in [*range(0x20, 0x7f), *range(0xa0, 0x180), 0x218, 0x219, 0x21a, 0x21b, 0x1e9e]]
TEXT = sorted({c for c in chars if not c.islower()} | set('\u2018\u2019\u201a\u201c\u201d\u201e\u2013\u2014\u2026\u2022\u2039\u203a'))

fonts = [TTFont(SRC % (s, 'standard')) for s in ('latin', 'latin-ext')]

def loc(f, width, weight):
    d = {'wdth': width, 'wght': weight, 'opsz': 72}
    return {a.axisTag: min(a.maxValue, max(a.minValue, d.get(a.axisTag, a.defaultValue))) for a in f['fvar'].axes}

def stem(width, weight):
    f = fonts[0]
    gs = f.getGlyphSet(location=loc(f, width, weight))
    pen = BoundsPen(gs)
    gs[f.getBestCmap()[ord('I')]].draw(pen)
    return pen.bounds[2] - pen.bounds[0]

def solve(width, target):
    lo, hi = 1, 1000
    for _ in range(30):
        mid = (lo + hi) / 2
        if stem(width, mid) > target: hi = mid
        else: lo = mid
    return lo

OPS = {'moveTo': 'M', 'lineTo': 'L', 'qCurveTo': 'Q', 'curveTo': 'C', 'closePath': 'Z', 'endPath': 'Z'}
target = stem(100, WEIGHT)
weights = [solve(w, target) for w in WIDTHS]
glyphs, pairs = {}, {}
kernable = [c for c in TEXT if ord(c) < 0x80 or c in '\u2018\u2019\u201c\u201d']
for i, (width, weight) in enumerate(zip(WIDTHS, weights)):
    for c in TEXT:
        f = next((f for f in fonts if ord(c) in f.getBestCmap()), None)
        if not f: continue
        gs = f.getGlyphSet(location=loc(f, width, weight))
        name = f.getBestCmap()[ord(c)]
        pen = DecomposingRecordingPen(gs)
        gs[name].draw(pen)
        points = [[round(v) for p in args for v in p] for _, args in pen.value]
        e = glyphs.setdefault(c, {'a': [], 'ops': [OPS[op] + str(len(x) // 2) for (op, _), x in zip(pen.value, points)], 'p': []})
        e['a'].append(round(gs[name].width))
        e['p'].append([v for x in points for v in x])
    inst = instantiateVariableFont(TTFont(SRC % ('latin', 'standard')), loc(fonts[0], width, weight))
    inst.flavor = None
    buf = io.BytesIO()
    inst.save(buf)
    font = hb.Font(hb.Face(buf.getvalue()))
    def advances(s):
        b = hb.Buffer(); b.add_str(s); b.guess_segment_properties()
        hb.shape(font, b, {'liga': False})
        return [g.x_advance for g in b.glyph_positions]
    cmap = inst.getBestCmap()
    known = [c for c in kernable if ord(c) in cmap]
    one = {c: advances(c)[0] for c in known}
    for a in known:
        for b in known:
            k = advances(a + b)[0] - one[a]
            if k: pairs.setdefault(a + b, [0] * len(WIDTHS))[i] = k

assert all(len({len(p) for p in e['p']}) == 1 for e in glyphs.values()), 'outlines differ between widths'
upm, cap = fonts[0]['head'].unitsPerEm, fonts[0]['OS/2'].sCapHeight
with open('src/share/stretch/glyphs.json', 'w') as out:
    json.dump({'w': WIDTHS, 'upm': upm, 'cap': cap, 'g': glyphs, 'k': pairs}, out, separators=(',', ':'), ensure_ascii=False)
print('weights by width', [round(w) for w in weights], 'glyphs', len(glyphs), 'kern pairs', len(pairs))

# The quote slant: weight 400 at slnt -10, at the optical size (the default, 18)
# that the upright files are cut at.
for s in ('latin', 'latin-ext', 'vietnamese'):
    f = TTFont(SRC % (s, 'full'))
    pins = {a.axisTag: a.defaultValue for a in f['fvar'].axes}
    pins.update(slnt=-10, wght=400)
    g = instantiateVariableFont(f, pins)
    g.flavor = 'woff2'
    g.save(f'src/share/fontfiles/google-sans-flex-slant-{s}.woff2')
