# Makes the Android launcher icons from the desktop icon (build/icon.ico). Needs Pillow.
import os
from PIL import Image, ImageDraw

MOBILE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(MOBILE, 'android', 'app', 'src', 'main', 'res')
BG = (12, 11, 9, 255)  # same as orpheus_icon_bg

ico = Image.open(os.path.join(MOBILE, '..', 'build', 'icon.ico'))
frame = ico.ico.getimage(sorted(ico.ico.sizes())[-1]).convert('RGBA')
glyph = frame.crop(frame.getchannel('A').getbbox())


def place(canvas, longest):
    k = longest / max(glyph.size)
    img = glyph.resize((max(1, round(glyph.width * k)), max(1, round(glyph.height * k))), Image.LANCZOS)
    canvas.alpha_composite(img, ((canvas.width - img.width) // 2, (canvas.height - img.height) // 2))


def save(img, folder, name):
    os.makedirs(os.path.join(RES, folder), exist_ok=True)
    img.save(os.path.join(RES, folder, name), optimize=True)


# Adaptive icon foreground (Android 8+), kept inside the safe middle area
fg = Image.new('RGBA', (432, 432), (0, 0, 0, 0))
place(fg, 250)
save(fg, 'drawable-nodpi', 'orpheus_icon_fg.png')

# Older square and round icons
for folder, px in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    for name, round_shape, size in [('ic_launcher.png', False, 0.68), ('ic_launcher_round.png', True, 0.6)]:
        img = Image.new('RGBA', (px, px), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        if round_shape:
            draw.ellipse((0, 0, px - 1, px - 1), fill=BG)
        else:
            draw.rounded_rectangle((0, 0, px - 1, px - 1), radius=round(px * 0.22), fill=BG)
        place(img, px * size)
        save(img, 'mipmap-' + folder, name)

print('Android icons made from build/icon.ico')
