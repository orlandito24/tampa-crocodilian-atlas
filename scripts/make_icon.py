#!/usr/bin/env python3
"""Generate the iOS app icon (1024x1024, opaque)."""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "ios", "Atlas", "Assets.xcassets", "AppIcon.appiconset")
S = 1024

bg = Image.new("RGB", (S, S))
px = bg.load()
top, bot = (7, 16, 25), (13, 28, 38)
for y in range(S):
    t = y / (S - 1)
    px_row = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3))
    for x in range(S):
        px[x, y] = px_row

# heat glow
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
g = ImageDraw.Draw(glow)
for r, col in [(360, (70, 224, 189, 55)), (250, (255, 182, 72, 60)), (150, (255, 77, 77, 55))]:
    g.ellipse([S // 2 - r, S // 2 - r + 40, S // 2 + r, S // 2 + r + 40], fill=col)
glow = glow.filter(ImageFilter.GaussianBlur(90))
bg = Image.alpha_composite(bg.convert("RGBA"), glow)

# emoji
emoji = Image.open("/tmp/emoji.png").convert("RGBA")
target = 560
emoji = emoji.resize((target, int(emoji.height * target / emoji.width)), Image.LANCZOS)
ex = (S - emoji.width) // 2
ey = (S - emoji.height) // 2 + 20
bg.alpha_composite(emoji, (ex, ey))

os.makedirs(OUT, exist_ok=True)
bg.convert("RGB").save(os.path.join(OUT, "AppIcon-1024.png"), optimize=True)

with open(os.path.join(OUT, "Contents.json"), "w") as f:
    f.write('''{
  "images" : [
    {
      "filename" : "AppIcon-1024.png",
      "idiom" : "universal",
      "platform" : "ios",
      "size" : "1024x1024"
    }
  ],
  "info" : { "author" : "xcode", "version" : 1 }
}
''')

with open(os.path.join(OUT, "..", "Contents.json"), "w") as f:
    f.write('{ "info" : { "author" : "xcode", "version" : 1 } }\n')

print("wrote", OUT)
