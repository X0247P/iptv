# Startsymbol für Android 7 und Kachelbild für Android TV. Neuere Geräte nutzen ic_bars.xml.
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

res = Path(__file__).parent / 'app/src/main/res'
NAVY, BARS = '#06213f', ('#f3c433', '#35b9be', '#e66a9f')

S = 768
icon = Image.new('RGBA', (S, S), (0, 0, 0, 0))
art = Image.new('RGBA', (S, S), NAVY)
d = ImageDraw.Draw(art)
for (x0, x1), c in zip(((0, 290), (290, 480), (480, S)), BARS):
    d.rectangle((x0, 0, x1 - 1, 500), fill=c)
d.rectangle((290, 540, 479, S), fill='#eef3f2')
d.rectangle((480, 540, S, S), fill='#3b1173')
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((24, 24, S - 24, S - 24), 130, fill=255)
icon.paste(art, (0, 0), mask)
icon.resize((192, 192), Image.LANCZOS).save(res / 'mipmap-xxxhdpi/ic_launcher.png')

W, H = 640, 360
banner = Image.new('RGB', (W, H), NAVY)
d = ImageDraw.Draw(banner)
for (x0, x1), c in zip(((0, 270), (270, 455), (455, W)), BARS):
    d.rectangle((x0, 0, x1 - 1, 300), fill=c)
font = ImageFont.truetype('C:/Windows/Fonts/ariblk.ttf', 150)
d.text((28, 300), 'IPTV', font=font, fill=NAVY, anchor='ls')
banner.save(res / 'drawable-xhdpi/banner.png')
