"""Makes a pretend camera film: two photographed hands moving over a drawn keyboard.

Usage: python make-video.py photo.jpg out-folder
The hand outlines below only fit the MediaPipe sample photo woman_hands.jpg.
Keep the photo and the film out of the repo.
"""
import math, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

photo, out = Image.open(sys.argv[1]).convert('RGB'), Path(sys.argv[2])
SIZE, FPS, SECONDS = (1280, 720), 30, 8
# Back low, back high, front high, front low, in pixels. C3 (48) to B5 (83), 21 white keys.
CORNERS = [(120, 90), (1160, 90), (1210, 430), (70, 430)]
LEFT = [(192, 378), (230, 362), (290, 343), (375, 323), (425, 316), (436, 330), (430, 341), (455, 338), (462, 352),
        (456, 362), (478, 360), (481, 378), (468, 390), (476, 400), (470, 417), (438, 428), (425, 445), (400, 455),
        (370, 455), (335, 436), (290, 423), (245, 432), (196, 458)]
RIGHT = [(308, 620), (240, 620), (130, 604), (80, 606), (40, 625), (46, 640), (8, 665), (6, 682), (0, 695), (0, 722),
         (40, 717), (28, 745), (45, 759), (92, 746), (84, 762), (130, 771), (168, 757), (212, 742), (250, 714), (308, 707)]


def hand(outline, turn, scale):
    mask = Image.new('L', photo.size, 0)
    ImageDraw.Draw(mask).polygon(outline, fill=255)
    cut = photo.copy()
    cut.putalpha(mask.filter(ImageFilter.GaussianBlur(1.2)))
    xs, ys = zip(*outline)
    cut = cut.crop((min(xs), min(ys), max(xs) + 1, max(ys) + 1)).rotate(turn, expand=True)
    return cut.resize((round(cut.width * scale), round(cut.height * scale)), Image.LANCZOS)


def keyboard():
    def at(u, v):
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = CORNERS
        # The far edge is only a little shorter, so straight blending is close enough for drawing.
        x0, x1 = ax + (dx - ax) * v, bx + (cx - bx) * v
        return x0 + (x1 - x0) * u / 21, ay + (dy - ay) * v
    img = Image.new('RGB', SIZE, (92, 70, 52))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, 1280, 82), fill=(28, 26, 26))
    for i in range(21):
        d.polygon([at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1)], fill=(236, 233, 224), outline=(90, 90, 90))
    for octave in range(3):
        for gap, shift in ((1, -.1), (2, .1), (4, -.14), (5, 0), (6, .14)):
            c = octave * 7 + gap + shift
            d.polygon([at(c - .29, 0), at(c + .29, 0), at(c + .29, .63), at(c - .29, .63)], fill=(24, 24, 26))
    return img


left, right, keys = hand(LEFT, 90, 1.45), hand(RIGHT, -90, 1.45), keyboard()
film = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1280x720',
                         '-r', str(FPS), '-i', '-', '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', str(out / 'hands.mjpeg')],
                        stdin=subprocess.PIPE)
for i in range(FPS * SECONDS):
    t = i / FPS
    swing = 2 * math.pi * t / SECONDS  # ends where it starts, so the loop has no jump
    img = keys.copy()
    img.paste(left, (round(210 + 60 * math.sin(swing)), round(270 + 6 * math.sin(swing * 16))), left)
    img.paste(right, (round(780 + 70 * math.sin(swing * 2)), round(265 + 6 * math.cos(swing * 16))), right)
    if i == 0:
        img.save(out / 'hands-first.png')
    film.stdin.write(img.tobytes())
film.stdin.close()
sys.exit(film.wait())
