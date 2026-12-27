"""教科のアイコン（public/item-icons/<教科>.png）を作る（docs/item-icons.md）。

使い方: python3 scripts/make_subject_icons.py <元画像の置き場所>
元画像（いらすとや。コミットしない。URL の大きさは /s1600/）:
  cover.png   教科書のイラスト（バラバラ） https://www.irasutoya.com/2019/01/blog-post_878.html
  mark.png    学校の９教科のマーク https://www.irasutoya.com/2014/01/blog-post_838.html
  letters.png 学校の教科のイラスト文字（ひらがな） https://www.irasutoya.com/2016/11/blog-post_858.html
無地の表紙を教科の色に変え、マークとひらがなを白で重ねる。生活・道徳・総合・学活のマークは絵が無いのでここで描く。
Pillow・numpy と、減色に pngquant を使う。
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'public' / 'item-icons'
SCALE = 4  # 大きく描いてから縮める
HEIGHT = 215  # 256×256 の中の表紙の高さ（ほかのアイコンと同じ余白）

# (id, 表紙の色, letters.png の中の文字の位置, mark.png の中のマークの位置か自分で描くマークの名前)
SUBJECTS = [
    ('japanese', (222, 72, 58), (19, 32, 307, 151), (45, 3, 149, 92)),
    ('arithmetic', (66, 150, 214), (338, 32, 724, 151), (192, 3, 274, 92)),
    ('science', (240, 150, 20), (751, 32, 949, 151), (334, 3, 403, 92)),
    ('social-studies', (62, 142, 52), (78, 198, 453, 297), (49, 114, 145, 212)),
    ('english', (146, 90, 166), (538, 642, 861, 759), (186, 114, 282, 212)),
    ('life-studies', (120, 176, 40), (474, 198, 899, 297), 'sprout'),
    ('music', (226, 104, 160), (484, 491, 894, 606), (327, 225, 402, 327)),
    ('art-and-craft', (160, 106, 66), (145, 790, 428, 917), (186, 225, 281, 327)),
    ('physical-education', (66, 84, 176), (510, 347, 898, 451), (49, 225, 145, 327)),
    ('home-economics', (232, 112, 60), (64, 347, 490, 451), (180, 341, 277, 442)),
    ('moral-education', (196, 58, 92), (460, 790, 822, 917), 'heart'),
    ('integrated-studies', (30, 146, 146), (70, 491, 458, 606), 'lens'),
    ('class-activities', (128, 110, 92), (104, 642, 506, 759), 'talk'),
]


def cut_white(image):
    """外側につながる白だけを透明にする"""
    big = Image.new('RGB', (image.width + 2, image.height + 2), 'white')
    big.paste(image, (1, 1))
    filled = big.copy()
    ImageDraw.floodfill(filled, (0, 0), (255, 0, 255), thresh=24)
    diff = ImageChops.difference(filled, Image.new('RGB', filled.size, (255, 0, 255)))
    big.putalpha(diff.convert('L').point(lambda v: 255 if v else 0))
    return big.crop(big.getchannel('A').getbbox())


def ink(image, box):
    """色の付いた所の形（チェック柄の濃淡は消す）"""
    dark = 255 - np.array(image.crop(box)).min(2).astype(float)
    return Image.fromarray(np.clip((dark - 25) * 255 / 50, 0, 255).astype('uint8'))


def draw_mark(kind):
    mark = Image.new('L', (400, 400), 0)
    d = ImageDraw.Draw(mark)
    if kind == 'heart':
        d.ellipse((30, 50, 215, 235), fill=255)
        d.ellipse((185, 50, 370, 235), fill=255)
        d.polygon([(48, 195), (352, 195), (200, 370)], fill=255)
        d.polygon([(200, 100), (300, 215), (200, 300), (100, 215)], fill=255)
    elif kind == 'sprout':
        d.line([(200, 375), (200, 190)], fill=255, width=30)
        a, b = Image.new('L', mark.size, 0), Image.new('L', mark.size, 0)
        ImageDraw.Draw(a).ellipse((190, 30, 420, 260), fill=255)
        ImageDraw.Draw(b).ellipse((130, -10, 360, 220), fill=255)
        leaf = ImageChops.darker(a, b)
        mark = ImageChops.lighter(mark, ImageChops.lighter(leaf, leaf.transpose(Image.FLIP_LEFT_RIGHT)))
    elif kind == 'lens':
        d.ellipse((40, 40, 280, 280), outline=255, width=36)
        d.line([(250, 250), (355, 355)], fill=255, width=54)
        d.ellipse((328, 328, 382, 382), fill=255)
    elif kind == 'talk':
        d.rounded_rectangle((20, 40, 265, 215), 50, fill=255)
        d.polygon([(70, 200), (135, 200), (70, 275)], fill=255)
        d.rounded_rectangle((135, 165, 392, 345), 62, fill=0)
        d.rounded_rectangle((155, 185, 380, 325), 45, fill=255)
        d.polygon([(270, 310), (335, 310), (335, 385)], fill=255)
    return mark


def paste_white(cover, shape, center, max_size):
    """白い形を、中心と大きさの上限を決めて重ねる"""
    shape = shape.crop(shape.getbbox())
    s = min(max_size[0] * SCALE / shape.width, max_size[1] * SCALE / shape.height)
    shape = shape.resize((round(shape.width * s), round(shape.height * s)), Image.LANCZOS)
    at = (round(center[0] * SCALE) - shape.width // 2, round(center[1] * SCALE) - shape.height // 2)
    cover.paste((255, 255, 255, 255), at, shape)


def main(src):
    marks = Image.open(src / 'mark.png').convert('RGB')
    letters = Image.open(src / 'letters.png').convert('RGB')
    blank = cut_white(Image.open(src / 'cover.png').convert('RGB').crop((630, 500, 880, 820)))
    width = round(blank.width * HEIGHT / blank.height)
    pixels = np.array(blank.resize((width * SCALE, HEIGHT * SCALE), Image.LANCZOS)).astype(float)
    rgb, alpha = pixels[..., :3], pixels[..., 3:]
    # 紙の質感（明るさのむら）を残して色だけ変える。白いふちは色が薄いのでそのまま
    light = rgb.mean(2, keepdims=True) / 138
    tint = np.clip((rgb.max(2, keepdims=True) - rgb.min(2, keepdims=True)) / 60, 0, 1)
    for icon_id, color, letters_box, mark in SUBJECTS:
        painted = np.array(color) * light * tint + rgb * (1 - tint)
        cover = Image.fromarray(np.clip(np.concatenate([painted, alpha], 2), 0, 255).astype('uint8'), 'RGBA')
        shape = draw_mark(mark) if isinstance(mark, str) else ink(marks, mark)
        paste_white(cover, shape, ((width - 3) / 2, 72), (112, 104))
        paste_white(cover, ink(letters, letters_box), ((width - 3) / 2, 164), (width - 26, 44))
        icon = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
        icon.paste(cover.resize((width, HEIGHT), Image.LANCZOS), ((256 - width) // 2, (256 - HEIGHT) // 2))
        path = OUT / f'{icon_id}.png'
        icon.save(path, optimize=True)
        subprocess.run(['pngquant', '48', '--speed', '1', '--strip', '--force', '--ext', '.png', str(path)], check=True)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
