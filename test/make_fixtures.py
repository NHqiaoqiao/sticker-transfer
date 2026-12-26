import os
import random
import math
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), "fixtures")
os.makedirs(OUT, exist_ok=True)
random.seed(42)


def font(size):
    for name in ("C:/Windows/Fonts/msyhbd.ttc", "C:/Windows/Fonts/simhei.ttf", "C:/Windows/Fonts/arialbd.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except Exception:
            continue
    return ImageFont.load_default()


def make_static_png():
    w, h = 640, 480
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([40, 60, 380, 420], fill=(255, 214, 90, 255), outline=(23, 37, 29, 255), width=14)
    d.ellipse([170, 200, 210, 250], fill=(23, 37, 29, 255))
    d.ellipse([290, 200, 330, 250], fill=(23, 37, 29, 255))
    d.arc([170, 240, 330, 370], start=15, end=165, fill=(23, 37, 29, 255), width=16)
    d.rounded_rectangle([390, 120, 620, 390], radius=48, fill=(7, 193, 96, 255), outline=(23, 37, 29, 255), width=12)
    d.text((445, 205), "HI", font=font(72), fill=(255, 255, 255, 255))
    img.save(os.path.join(OUT, "cat_happy.png"))


def make_small_png():
    img = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([8, 8, 88, 88], fill=(255, 139, 94, 255))
    d.ellipse([28, 34, 40, 48], fill=(23, 37, 29, 255))
    d.ellipse([56, 34, 68, 48], fill=(23, 37, 29, 255))
    d.arc([28, 44, 68, 74], start=20, end=160, fill=(23, 37, 29, 255), width=6)
    img.save(os.path.join(OUT, "dog_small.png"))


def make_jpg():
    w = h = 900
    img = Image.new("RGB", (w, h), (236, 232, 220))
    d = ImageDraw.Draw(img)
    d.ellipse([130, 110, 490, 470], fill=(255, 255, 255), outline=(23, 37, 29), width=18)
    d.ellipse([510, 150, 810, 450], fill=(23, 37, 29))
    d.ellipse([250, 240, 320, 320], fill=(23, 37, 29))
    d.ellipse([390, 250, 450, 320], fill=(23, 37, 29))
    d.ellipse([320, 330, 390, 390], fill=(23, 37, 29))
    d.rounded_rectangle([520, 500, 820, 760], radius=60, fill=(7, 193, 96), outline=(23, 37, 29), width=14)
    d.text((590, 565), "OK", font=font(96), fill=(255, 255, 255))
    img.save(os.path.join(OUT, "panda.jpg"), quality=92)


def make_bmp():
    img = Image.new("RGB", (320, 200), (255, 241, 194))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([50, 30, 270, 170], radius=32, fill=(59, 111, 224), outline=(23, 37, 29), width=6)
    d.text((102, 64), "BMP", font=font(56), fill=(255, 255, 255))
    img.save(os.path.join(OUT, "bitmap_sample.bmp"))


def make_dance_gif():
    w = h = 300
    frames = []
    for i in range(20):
        img = Image.new("RGB", (w, h), (255, 246, 224))
        d = ImageDraw.Draw(img)
        t = i / 20 * math.tau
        x = w // 2 + int(math.sin(t) * 58)
        y = h // 2 + int(abs(math.cos(t)) * -28) + 12
        d.ellipse([x - 76, y - 76, x + 76, y + 76], fill=(7, 193, 96), outline=(23, 37, 29), width=8)
        d.ellipse([x - 34, y - 28, x - 16, y - 6], fill=(23, 37, 29))
        d.ellipse([x + 18, y - 28, x + 36, y - 6], fill=(23, 37, 29))
        d.arc([x - 38, y - 10, x + 38, y + 46], start=15, end=165, fill=(23, 37, 29), width=8)
        d.rounded_rectangle([20, 20, 142, 58], radius=18, fill=(255, 214, 90), outline=(23, 37, 29), width=4)
        d.text((36, 22), "DANCE", font=font(24), fill=(23, 37, 29))
        frames.append(img.convert("P", palette=Image.ADAPTIVE, colors=64))
    frames[0].save(os.path.join(OUT, "dance.gif"), save_all=True, append_images=frames[1:], duration=80, loop=0, optimize=True)


def make_transparent_gif():
    w = h = 240
    frames = []
    for i in range(12):
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        t = i / 12 * math.tau
        x = 120 + int(math.sin(t) * 38)
        y = 124 + int(math.cos(t) * 10)
        d.ellipse([x - 62, y - 62, x + 62, y + 62], fill=(255, 139, 94, 255))
        d.ellipse([x - 30, y - 26, x - 12, y - 6], fill=(23, 37, 29, 255))
        d.ellipse([x + 6, y - 26, x + 24, y - 6], fill=(23, 37, 29, 255))
        d.arc([x - 30, y - 10, x + 30, y + 42], start=20, end=160, fill=(23, 37, 29, 255), width=8)
        # keep transparency with adaptive palette and transparency index
        p = img.convert("P", palette=Image.ADAPTIVE, colors=64)
        frames.append(p)
    frames[0].save(os.path.join(OUT, "wiggle.gif"), save_all=True, append_images=frames[1:], duration=100, loop=0, transparency=0, disposal=2, optimize=False)


def make_big_party_gif():
    w, h = 640, 480
    frames = []
    base = Image.new("RGB", (w, h), (20, 30, 42))
    for i in range(72):
        img = Image.new("RGB", (w, h), (20 + (i * 3) % 40, 32, 54))
        d = ImageDraw.Draw(img)
        # large random noise blocks to defeat compression
        for _ in range(46):
            x0 = random.randint(0, w - 130)
            y0 = random.randint(0, h - 130)
            col = (random.randint(60, 255), random.randint(60, 255), random.randint(60, 255))
            d.rectangle([x0, y0, x0 + random.randint(70, 130), y0 + random.randint(50, 110)], fill=col)
        t = i / 72 * math.tau
        cx = w // 2 + int(math.sin(t) * 150)
        cy = h // 2 + int(math.cos(t * 2) * 80)
        d.polygon([(cx, cy - 95), (cx + 85, cy + 70), (cx - 85, cy + 70)], fill=(255, 214, 90), outline=(23, 37, 29))
        d.text((22, 18), f"PARTY {i + 1:02d}", font=font(38), fill=(255, 255, 255))
        frames.append(img.convert("P", palette=Image.ADAPTIVE, colors=128))
    frames[0].save(os.path.join(OUT, "big_party.gif"), save_all=True, append_images=frames[1:], duration=60, loop=0, optimize=False, disposal=2)


def make_single_gif():
    img = Image.new("RGB", (240, 240), (232, 239, 255))
    d = ImageDraw.Draw(img)
    d.ellipse([44, 44, 196, 196], fill=(59, 111, 224), outline=(23, 37, 29), width=8)
    d.text((82, 86), "GIF", font=font(52), fill=(255, 255, 255))
    img.convert("P", palette=Image.ADAPTIVE, colors=32).save(os.path.join(OUT, "single.gif"))


def make_wide_gif():
    w, h = 720, 240
    frames = []
    for i in range(15):
        img = Image.new("RGB", (w, h), (255, 244, 230))
        d = ImageDraw.Draw(img)
        bx = 60 + i * 38
        d.rounded_rectangle([bx, 40, bx + 150, 200], radius=30, fill=(255, 139, 94), outline=(23, 37, 29), width=6)
        d.text((bx + 28, 86), "WIDE", font=font(38), fill=(255, 255, 255))
        frames.append(img.convert("P", palette=Image.ADAPTIVE, colors=32))
    frames[0].save(os.path.join(OUT, "wide_banner.gif"), save_all=True, append_images=frames[1:], duration=120, loop=0, optimize=True)


def make_animated_webp():
    w = h = 360
    frames = []
    for i in range(18):
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        t = i / 18 * math.tau
        x = 180 + int(math.sin(t) * 70)
        d.ellipse([x - 90, 80, x + 90, 260], fill=(59, 111, 224, 255), outline=(23, 37, 29, 255), width=12)
        d.ellipse([x - 38, 140, x - 20, 160], fill=(255, 255, 255, 255))
        d.ellipse([x + 20, 140, x + 38, 160], fill=(255, 255, 255, 255))
        d.arc([x - 42, 160, x + 42, 220], start=15, end=165, fill=(255, 255, 255, 255), width=12)
        frames.append(img)
    frames[0].save(os.path.join(OUT, "bouncy.webp"), save_all=True, append_images=frames[1:], duration=90, loop=0, lossless=False, quality=70, method=4)


def make_bad_files():
    with open(os.path.join(OUT, "broken.png"), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + b"this is not a real png" + bytes(range(64)))
    with open(os.path.join(OUT, "notes.txt"), "w", encoding="utf-8") as f:
        f.write("这只是一个文本文件，不是表情。\n")
    img = Image.new("RGBA", (12, 12), (255, 0, 0, 255))
    img.save(os.path.join(OUT, "tiny.png"))
    # mislabeled extension
    img = Image.new("RGB", (300, 300), (255, 214, 90))
    ImageDraw.Draw(img).ellipse([60, 60, 240, 240], fill=(7, 193, 96))
    img.save(os.path.join(OUT, "actually_gif.png"), format="GIF")
    img.save(os.path.join(OUT, "golden_block.png"))


if __name__ == "__main__":
    make_static_png(); make_small_png(); make_jpg(); make_bmp(); make_dance_gif(); make_transparent_gif()
    make_big_party_gif(); make_single_gif(); make_wide_gif(); make_animated_webp(); make_bad_files()
    for fn in sorted(os.listdir(OUT)):
        p = os.path.join(OUT, fn)
        print(f"{fn:24s} {os.path.getsize(p):>10,d} bytes")
