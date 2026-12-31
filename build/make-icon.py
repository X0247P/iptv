# Zeichnet das App-Symbol: drei Testbild-Balken auf Marineblau.
from pathlib import Path
from PIL import Image, ImageDraw

S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle((32, 32, S - 32, S - 32), 150, fill='#06213f')
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((32, 32, S - 32, S - 32), 150, fill=255)
bars = Image.new('RGBA', (S, S), (0, 0, 0, 0))
b = ImageDraw.Draw(bars)
for x0, x1, color in ((32, 400, '#f3c433'), (400, 696, '#35b9be'), (696, S - 32, '#e66a9f')):
    b.rectangle((x0, 32, x1, 690), fill=color)
b.rectangle((400, 740, 696, S - 32), fill='#eef3f2')
b.rectangle((696, 740, S - 32, S - 32), fill='#3b1173')
img.paste(bars, (0, 0), Image.composite(mask, Image.new('L', (S, S), 0), bars.split()[3]))
img.save(Path(__file__).with_name('icon.ico'), sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
