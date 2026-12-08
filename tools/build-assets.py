# Rebuilds static/backgrounds/* and static/logos/* from docs/resources (+ docs/namecards for the
# pieces that only exist on the printed models). Run from the project root:
#
#   pip install pillow numpy fonttools brotli
#   npm pack @fontsource/montserrat @fontsource/barlow-condensed   # into some folder, then untar each
#   python tools/build-assets.py <that folder>
#
# What it does:
# - backgrounds: copies the six supplied ones (opaque rim, JPEG except the line-art tennis court);
#   the black card has no supplied background, so its gold-foil frame is lifted from model 2.
# - logos: copies the supplied ones; the horse-racing logo and the Mongolian MNCCI logo exist only
#   on models 5 and 4, so they're un-composited from them (the models sit on the very same
#   background bitmaps, pixel-aligned); the English horse-racing and heroes logos reuse the
#   emblem with the wording set in Barlow Condensed / Montserrat.
import io
import os
import sys

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

FONT_PACKS = sys.argv[1]
RES = 'docs/resources'
MODELS = 'docs/namecards'
BG_OUT = 'static/backgrounds'
LOGO_OUT = 'static/logos'
os.makedirs(BG_OUT, exist_ok=True)
os.makedirs(LOGO_OUT, exist_ok=True)


def res(name):
    return Image.open(os.path.join(RES, name + ' (1).png')).convert('RGBA')


def font(path, size):
    """woff2 -> in-memory ttf for Pillow."""
    f = TTFont(path)
    f.flavor = None
    buf = io.BytesIO()
    f.save(buf)
    buf.seek(0)
    return ImageFont.truetype(buf, size)


# ---------- backgrounds: copy, make the 1px semi-transparent rim opaque ----------

BACKGROUNDS = {
    'хөх': 'max-blue',
    'цагаан': 'max-white',
    'теннис': 'tennis',
    'танхим': 'mncci',
    'ягаан': 'horse',
    'баатрууд': 'heroes',
}
for src, dst in BACKGROUNDS.items():
    im = res(src)
    a = np.asarray(im).copy()
    # Replace the rim with the pixels just inside it, then drop alpha.
    a[0, :], a[-1, :] = a[1, :], a[-2, :]
    a[:, 0], a[:, -1] = a[:, 1], a[:, -2]
    out = Image.fromarray(a[..., :3], 'RGB')
    if dst == 'tennis':  # flat colour + line art: PNG is smaller and crisper
        out.save(os.path.join(BG_OUT, dst + '.png'), optimize=True)
    else:  # paper textures: high-quality JPEG, no chroma subsampling
        out.save(os.path.join(BG_OUT, dst + '.jpg'), quality=90, subsampling=0, optimize=True, progressive=True)
    print('bg', dst, out.size)

# Black card: no background was supplied, so lift the gold-foil frame from model 2
# (its interior is pure black) and clear everything inside the frame.
blk = np.asarray(Image.open(os.path.join(MODELS, '2.jpg')).convert('RGB')).copy()
blk[20:blk.shape[0] - 20, 20:blk.shape[1] - 20] = 0
Image.fromarray(blk, 'RGB').save(os.path.join(BG_OUT, 'max-black.jpg'), quality=92, subsampling=0, optimize=True, progressive=True)
print('bg max-black', blk.shape[1::-1])

# ---------- logos supplied as-is ----------

LOGOS = {
    'мон лого': 'max-mn-blue',          # blue mark + "Илүү сайхан Монголын төлөө!"
    'анг лого': 'max-en-blue',          # blue mark + "For a better Mongolia!"
    'мон лого алт': 'max-mn-gold',      # gold mark + tagline
    'анг лого алт': 'max-en-gold',
    'мон лого дан': 'max-mn-gold-mark',  # gold mark only (card backs)
    'анг лого дан': 'max-en-gold-mark',
    'тен мон лого': 'tennis-mn',
    'тен анг лого': 'tennis-en',
    'тан анг лого': 'mncci-en',
    'баатрууд лого': 'heroes-mn',
}
for src, dst in LOGOS.items():
    im = res(src)
    im.save(os.path.join(LOGO_OUT, dst + '.png'), optimize=True)
    print('logo', dst, im.size)


# ---------- logos only present inside the model cards: un-composite white ink ----------

def extract_white(model, bg_name, box, trim=True):
    """The models were laid out on the very same background bitmaps (pixel aligned), so
    model = bg*(1-a) + white*a  =>  a = (model-bg)/(255-bg)."""
    m = np.asarray(Image.open(os.path.join(MODELS, model + '.jpg')).convert('RGB')).astype(float)
    b = np.asarray(res(bg_name))[..., :3].astype(float)
    h, w = min(m.shape[0], b.shape[0]), min(m.shape[1], b.shape[1])
    m, b = m[:h, :w], b[:h, :w]
    a = ((m - b) / np.maximum(255 - b, 1)).mean(2)
    a = np.clip((a - 0.07) / 0.86, 0, 1)  # swallow JPEG noise, restore full-strength ink
    x0, y0, x1, y1 = box
    a = a[y0:y1, x0:x1]
    out = np.zeros(a.shape + (4,), np.uint8)
    out[..., :3] = 255
    out[..., 3] = np.round(a * 255).astype(np.uint8)
    im = Image.fromarray(out, 'RGBA')
    return (im.crop(im.getbbox()) if trim else im), (x0, y0)


def extract_white_full(model, bg_name):
    im, _ = extract_white(model, bg_name, (0, 0, 10000, 10000), trim=False)
    return im


horse_mn, _ = extract_white('5', 'ягаан', (160, 80, 495, 245))
horse_mn.save(os.path.join(LOGO_OUT, 'horse-mn.png'), optimize=True)
print('logo horse-mn', horse_mn.size)

mncci_mn, _ = extract_white('4', 'танхим', (225, 78, 425, 312))
mncci_mn.save(os.path.join(LOGO_OUT, 'mncci-mn.png'), optimize=True)
print('logo mncci-mn', mncci_mn.size)

# ---------- English versions composed from the emblem + set wording ----------

def find_font(name):
    for root, _, files in os.walk(FONT_PACKS):
        if name in files:
            return os.path.join(root, name)
    sys.exit('font not found under %s: %s' % (FONT_PACKS, name))


BARLOW = find_font('barlow-condensed-latin-500-normal.woff2')
MONTSERRAT = find_font('montserrat-latin-700-normal.woff2')


def alpha_cols(im):
    return np.asarray(im)[..., 3].max(0)


def alpha_rows(im):
    return np.asarray(im)[..., 3].max(1)


def text_block(lines, fnt, line_gap, tracking=0.0, align='left'):
    """Renders white lines; returns RGBA cropped to ink, with cap-height-based line spacing."""
    size = fnt.size
    widths = []
    for ln in lines:
        w = 0
        for ch in ln:
            w += fnt.getlength(ch) + tracking * size
        widths.append(w - tracking * size)
    W = int(max(widths)) + 8
    H = int(line_gap * (len(lines) - 1) + size * 1.4)
    im = Image.new('RGBA', (W, H), (255, 255, 255, 0))
    d = ImageDraw.Draw(im)
    for i, ln in enumerate(lines):
        x = 2 if align == 'left' else (W - widths[i]) / 2
        y = i * line_gap
        for ch in ln:
            d.text((x, y), ch, font=fnt, fill=(255, 255, 255, 255))
            x += fnt.getlength(ch) + tracking * size
    return im.crop(im.getbbox())


# Horse: keep the horse, swap "МОРИН / УРАЛДААНЫ / ХОЛБОО" (card x>=345, y 146..214) for English.
full = np.asarray(extract_white_full('5', 'ягаан'))
TX, TY0, TY1 = 345, 146, 214
horse = full.copy()
horse[TY0:TY1, TX:, 3] = 0
horse[:, :160, 3] = 0; horse[245:, :, 3] = 0; horse[:80, :, 3] = 0; horse[:, 495:, 3] = 0
horse_img = Image.fromarray(horse, 'RGBA')
hb = horse_img.getbbox()
words = Image.fromarray(full[TY0:TY1, TX:495].copy(), 'RGBA')
wb = words.getbbox()
w_left, w_top, w_right, w_bot = TX + wb[0], TY0 + wb[1], TX + wb[2], TY0 + wb[3]
w_cx = (w_left + w_right) / 2
pitch = (w_bot - w_top) / 3.0
print('horse words box', w_left, w_top, w_right, w_bot)
f = font(BARLOW, int(round(pitch * 0.70 / 0.70)))
en = text_block(['HORSE', 'RACING', 'ASSOCIATION'], f, line_gap=pitch, tracking=0.0, align='center')
# Place English words with the same vertical centre, left edge where the Mongolian words begin.
ex, ey = w_left, int(round((w_top + w_bot) / 2 - en.height / 2))
canvas = Image.new('RGBA', (900, 400), (255, 255, 255, 0))
canvas.alpha_composite(horse_img, (0, 0))
canvas.alpha_composite(en, (ex, ey))
horse_en = canvas.crop(canvas.getbbox())
horse_en.save(os.path.join(LOGO_OUT, 'horse-en.png'), optimize=True)
print('logo horse-en', horse_en.size, 'mn', horse_mn.size)

# Heroes: keep the medal, swap "ХӨДӨЛМӨРИЙН / БААТРУУДЫН / ХОЛБОО".
heroes = res('баатрууд лого')
ha = np.asarray(heroes)
whiteish = (ha[..., 0] > 200) & (ha[..., 1] > 200) & (ha[..., 2] > 200) & (ha[..., 3] > 60)
wrows = np.where(whiteish.sum(1) > 3)[0]
# Wording = the last block of white rows (the medal has a little white highlight above it).
g = np.where(np.diff(wrows) > 4)[0]
words_top = wrows[g[-1] + 1] if len(g) else wrows[0]
# A few block splits may happen between lines; walk back while gaps are line-sized.
blocks = np.split(wrows, g + 1)
blocks = [b for b in blocks if len(b) > 6]
words_top = blocks[-3][0] if len(blocks) >= 3 else blocks[0][0]
words_bottom = blocks[-1][-1]
print('heroes words rows', words_top, words_bottom, [(b[0], b[-1]) for b in blocks])
medal = heroes.crop((0, 0, heroes.width, words_top - 2))
medal = medal.crop(medal.getbbox())
pitch = (words_bottom - words_top + 1) / 3.0
f = font(MONTSERRAT, int(round(pitch * 0.80 / 0.70)))
en = text_block(['ASSOCIATION', 'OF HEROES', 'OF LABOR'], f, line_gap=pitch, tracking=-0.01, align='center')
gap = words_top - medal.height  # keep the original medal-to-words spacing
W = max(medal.width, en.width) + 2
Hh = medal.height + gap + en.height
heroes_en = Image.new('RGBA', (W, Hh), (255, 255, 255, 0))
heroes_en.alpha_composite(medal, ((W - medal.width) // 2, 0))
heroes_en.alpha_composite(en, ((W - en.width) // 2, medal.height + gap))
heroes_en.save(os.path.join(LOGO_OUT, 'heroes-en.png'), optimize=True)
print('logo heroes-en', heroes_en.size, 'mn', heroes.size)
