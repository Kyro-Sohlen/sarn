from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np

SIZE = 1024
CX = CY = SIZE / 2
RADIUS = 448

# Radial dark-brown lens matching the in-app S.
y, x = np.ogrid[:SIZE, :SIZE]
dist = np.sqrt((x - CX) ** 2 + (y - CY) ** 2) / RADIUS
dist = np.clip(dist, 0, 1)

center = np.array([58, 47, 30], dtype=float)
edge = np.array([14, 12, 9], dtype=float)
rgb = center[None, None, :] * (1 - dist[:, :, None]) + edge[None, None, :] * dist[:, :, None]
alpha = np.where(dist <= 1.0, 255, 0).astype(np.uint8)
plate = Image.fromarray(np.dstack([rgb.astype(np.uint8), alpha]), "RGBA")

# Soft top highlight, same feel as the CSS radial gradient.
highlight = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
ImageDraw.Draw(highlight).ellipse(
    (CX - RADIUS * 0.62, CY - RADIUS * 0.85, CX + RADIUS * 0.35, CY),
    fill=(255, 255, 255, 26),
)
plate = Image.alpha_composite(plate, highlight.filter(ImageFilter.GaussianBlur(70)))

draw = ImageDraw.Draw(plate, "RGBA")
draw.ellipse(
    (CX - RADIUS, CY - RADIUS, CX + RADIUS, CY + RADIUS),
    outline=(224, 196, 141, 220),
    width=14,
)
draw.ellipse(
    (CX - RADIUS + 9, CY - RADIUS + 9, CX + RADIUS - 9, CY + RADIUS - 9),
    outline=(255, 255, 255, 18),
    width=4,
)

font = ImageFont.truetype("C:/Windows/Fonts/seguisb.ttf", 520)
bbox = draw.textbbox((0, 0), "S", font=font)
tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
pos = (CX - tw / 2 - bbox[0], CY - th / 2 - bbox[1] - 8)

mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).text(pos, "S", font=font, fill=255)

glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
glow.paste((201, 169, 106, 200), (0, 6), mask)
glow = glow.filter(ImageFilter.GaussianBlur(22))
plate = Image.alpha_composite(plate, glow)

mark = Image.new("RGBA", (SIZE, SIZE), (242, 220, 174, 255))
plate = Image.composite(mark, plate, mask)

plate.save("build/icon.png")
plate.save(
    "build/icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
plate.resize((256, 256), Image.LANCZOS).save("build/icon-256.png")
print("icon written")
