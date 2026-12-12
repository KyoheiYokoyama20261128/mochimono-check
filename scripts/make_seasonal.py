#!/usr/bin/env python3
"""季節の飾りの画像（public/seasonal/）を、いらすとやのイラストから作る（docs/seasonal.md）。

    python3 scripts/make_seasonal.py [元画像を置くフォルダ]

- 元画像（いらすとやの記事のイラスト、800px）はフォルダ（既定 /tmp/seasonal-src）に無ければ 1 件ずつ間隔をあけて取りに行く。
  元画像はリポジトリに入れない（素材そのものの再配布にしないため）
- 加工は切り抜き・縮小・左右反転だけ（絵は変えない）。画面に出す大きさの 2 倍の高さで保存する
- 最後に pngquant で減色する（入っていなければそのまま）
- 必要なもの: Pillow・NumPy・SciPy
"""

import os
import shutil
import subprocess
import sys
import time
import urllib.request

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'seasonal')

BASE = 'https://blogger.googleusercontent.com/img/b/R29vZ2xl/'
# 元画像（名前 → いらすとやの記事のイラストの URL）。記事は docs/seasonal.md の表
SOURCES = {
    'kite': BASE + 'AVvXsEg4AM_HXHg4jxp2b_oIJlNTnGWI47N88d2yceYOlfvwlgbGE3xigeOklPutpd32H0Bp6FmO07st2aVCflUg8Oayw52Hg0WNhuEkork6Y64xrDj90SthUzy8DXQ0-aGL8tKUEMD2aKSxFYmX/s800/tako_wadako.png',
    'kadomatsu': BASE + 'AVvXsEgzbyzeZ1L8PkgrWPqGRM7jBlxvYrHsk_ZpJFVOjI0xA2TxNqIaj6MIGdegMV0Tg56LyVrC2Qywi0e4dkLobwW4zK-K8Fhd5QhoUSuqN9Pvx3LIOt7NUQ5ygqApvKUib8R0d_orfNVnBxc/s800/syougatsu_kadomatsu.png',
    'hina': BASE + 'AVvXsEjb4Q7XYC4waBnMn32ldtpzuRwCUJaLqSWWsiV4YjEGiquIqR3LK_yFgqwqiGQ6dpTqNIsxbVxwQuJ9IoS56u3AtvJ-N3RmctucWYQr5rff5QM88rgtlnW169FA9zgDTRVEbH3P5Tjg3u1c/s800/hinamatsuri_odairi_ohina.png',
    'peach': BASE + 'AVvXsEhDeJq5qdx9Sd-DwTJJ3TklrGcHSlBfrsW8UpWzKSSVPZr-YLa4ueQjikXxzDNH39cruEQLoXphwqE-KIgFT8tYqirn4x7Kujx_ekREXoggg6vgiM7-JEeMUyXtOaP5TkNHJYwh8m3WwJ0/s800/flower_momo.png',
    'sakura-tree': BASE + 'AVvXsEjI_ngvPbVd5zvsoEB931lSMHyPiYJaeqwdORsFfTBBW4qMz71Dfce_HPYgb4L5HSEfCY4OhbpMq6m9kYKuJJPHQvVKN3OoJm1h_d6IasuFTLey2u6CQ0N6vnyyiiJ72EoiA6XAjO02XEA/s800/sakura_tree.png',
    'sakura-petals': BASE + 'AVvXsEj1nV8sgLHA9KYWt9ooBS2EQlVMreisejrB7yeuL8-I15m3nT86vcT6HgZOSEwjkX3m2YfhydxUKNlyaqRf1Wy8N_Mp8Y329F2kx8GuULD_x8mj5ItRZm5U_woMY_On6GL5N1sgNLZORb0/s800/sakura_fubuki.png',
    'koinobori': BASE + 'AVvXsEg9ioAdiNnH9Ipl6ycyyziU0MLNOqoowWq2CQHXQ5xZmeo5ibKPq1Ur1XM-G_VoJRUKdqUrRy6ni5W3YsUA9LQFNNslCo8moSr49Hp02V7wynjAx0zDfhpMcc_VglNhzveOThnmMmceZN7s/s800/koinobori.png',
    'sasa': BASE + 'AVvXsEiTT0s13ARETAoqKNxIsnok2c8ilJUijJ_cJBTpKeDBmO2x0ExC3-C6uilrwq9AMOONq5blRLqMSknext5VflmeU_p8gi011u8ylJ2-6umPoHkUNzJEVh7IEAX1E5cqRwlPVMnW5PBW5wNP/s800/sasanoha.png',
    'pumpkin': BASE + 'AVvXsEjKHJAV1lEusjT9YVA-fJy6W8p5poWBP0FnMTobeztZ0dnfwygV9Mvl_76RPKjPKq1QbYPlkAWAbULU7MkuEkOi9JcCkY8WeiayzAfzjrHt7_-yLuDlMehIJ-3HZ6TSCGZdvFat1gqMM93y/s800/halloween_pumpkin1.png',
    'witch': BASE + 'AVvXsEjJql08uH9dURz4lg_vLmz_Tn4TWHHbGtqqcfxU-ytq_1k7LaLvClQm7N-6eU1_de4VOgDZpxzYde4yHUUuU8C0dCZVDCD4CgfjXoGdMMjmcQStBdA5jFO2766ypJ6TMyLWQDC5IeRuMU5y/s800/majo_cat_houki.png',
    'leaves': BASE + 'AVvXsEhtK_RZXYA0yAPGSoajpLt2-Kto1iT2fjdDuyMS2Rmu7DYh4rGb5D54x3WY9x7kQkwsIYmqlJoyFCoIpTrP7MPLnNXaGx727w85T9L2psqgHN6Ny6TYabfvSIkC9Ulo2KVeCRZ-KAC-TzM/s800/kouyou_momiji_ichou.png',
    'autumn-tree': BASE + 'AVvXsEgnXHKdXsYjWMPH3pLLGNk_HEt5WAYq_aLTJDxqa_bvSEtoD7LvJ6ZiEmLRrlH3oelRszJ2mQSQKwHYO2w2Ev8SRe8dqp_UthBgqfpHpkg0oDPZhweOVZfHjZCjhCrsKdQ-MCoF3l0uByg/s800/tree3_aki.png',
    'sleigh': BASE + 'AVvXsEhasFqsrJOCngyIX122yMSzNNK4ZI_Gbdi8UbnvVdq7AZDP3Y0vYexcccWClwgkeOtueMdseelbtZmJQxG-0Xvu11GA0ilprAs3QtZWWMEqT2gE-p8KoHzs2ooaSR6v4ObCHPgCh6gaskE/s800/santa_tonakai_sori.png',
    'xmas-tree': BASE + 'AVvXsEhz1ViP7KuCOxeAcs4_ohy_3a_6lXVtWwJ-YF208SmtAEhc45nkEEzkpMStMO5xiN3DxeJZZIT3eoHNbPYKCBNjqWP_QCEjt7nbAOP2jIrKk8MAuPw3D-daj5dTsY0ChMt69Jo06snHMIQ/s800/christmastree_decoration.png',
}

# 画面に出す高さ（px）の 2 倍で保存する（CSS の高さと合わせる）
GROUND = 112  # 地面の飾り 56px
FLYER = 96  # 空を横切る・凧 48px
FALLING = 40  # 舞う花びら・葉（表示は 18px。少し大きめに作って縮める）
POLE = 168  # こいのぼりのポール 84px（吹き流しのポールと同じ）


def fetch(src_dir, name):
    path = os.path.join(src_dir, name + '.png')
    if not os.path.exists(path):
        os.makedirs(src_dir, exist_ok=True)
        with urllib.request.urlopen(SOURCES[name]) as res, open(path, 'wb') as f:
            f.write(res.read())
        time.sleep(1.5)
    return Image.open(path).convert('RGBA')


def trim(im):
    box = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    return im.crop(box)


def to_height(im, height):
    w = max(1, round(im.width * height / im.height))
    return im.resize((w, height), Image.LANCZOS)


def scale(im, factor):
    return im.resize((max(1, round(im.width * factor)), max(1, round(im.height * factor))), Image.LANCZOS)


def parts(im, min_area=300):
    """透明な所で分かれた部品を、大きい順に返す（小さな飾りの点は除く）"""
    a = np.array(im)
    mask = a[..., 3] > 20
    labels, n = ndimage.label(ndimage.binary_dilation(mask, iterations=2))
    found = []
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        area = int((mask[sl] & (labels[sl] == i)).sum())
        if area < min_area:
            continue
        piece = a[sl].copy()
        piece[labels[sl] != i] = 0
        found.append((area, sl, Image.fromarray(piece)))
    found.sort(key=lambda t: -t[0])
    return found


def largest(im):
    return parts(im)[0][2]


def save(im, name):
    path = os.path.join(OUT, name + '.png')
    im.save(path, optimize=True)
    return path


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else '/tmp/seasonal-src'
    os.makedirs(OUT, exist_ok=True)
    made = []

    # 地面に置く飾り（そのまま切り抜いて縮小）
    for name in ['kadomatsu', 'hina', 'sakura-tree', 'sasa', 'pumpkin', 'autumn-tree', 'xmas-tree']:
        made.append(save(to_height(trim(fetch(src_dir, name)), GROUND), name))

    # 空を横切る（サンタのそり・魔女。どちらも左向きで、右から左へ飛ぶ）。まわりの星・プレゼントの粒は外す
    for name in ['sleigh', 'witch']:
        made.append(save(to_height(trim(largest(fetch(src_dir, name))), FLYER), name))

    # 凧：糸巻きと垂れた糸を外し、凧の本体（足まで）だけにする
    kite = fetch(src_dir, 'kite')
    made.append(save(to_height(trim(kite.crop((0, 0, kite.width, 615))), FLYER), 'kite'))

    # 舞うもの：桜の花びら3枚・桃の花1輪・もみじ・イチョウ
    petals = parts(fetch(src_dir, 'sakura-petals'))
    for i, (_, _, piece) in enumerate(petals[:3], start=1):
        made.append(save(to_height(trim(piece), FALLING), f'sakura-petal-{i}'))
    made.append(save(to_height(trim(largest(fetch(src_dir, 'peach'))), FALLING), 'peach-flower'))
    leaves = parts(fetch(src_dir, 'leaves'))
    # 左がもみじ・右がイチョウ
    left, right = sorted(leaves[:2], key=lambda t: t[1][1].start)
    made.append(save(to_height(trim(left[2]), FALLING), 'momiji'))
    made.append(save(to_height(trim(right[2]), FALLING), 'ichou'))

    # こいのぼり：ポール（玉つき）と、吹き流し・青い鯉・赤い鯉を別々に切り出し、左右反転して頭をポール側（右）にする。
    # 吹き流し・鯉は風の強さの角度で別々に動かすため。大きさはポールに合わせて同じ倍率で縮める
    koi = fetch(src_dir, 'koinobori')
    # ポール（左端の細い棒）と上の玉だけを残す。棒に掛かった黒い綱は外す
    a = np.array(koi)
    keep = np.zeros(a.shape[:2], bool)
    keep[:, :78] = True
    keep[:108, :118] = True
    dark = a[..., :3].astype(int).sum(axis=2) < 200
    a[~keep | dark] = 0
    pole = trim(Image.fromarray(a))
    factor = POLE / pole.height
    made.append(save(ImageOps.mirror(scale(pole, factor)), 'koi-pole'))
    for name, box in [('koi-streamer', (80, 40, koi.width, 200)), ('koi-blue', (80, 205, koi.width, 420)), ('koi-red', (80, 440, koi.width, 630))]:
        made.append(save(ImageOps.mirror(scale(trim(largest(koi.crop(box))), factor)), name))

    quant = shutil.which('pngquant')
    for path in made:
        if quant:
            subprocess.run([quant, '--quality=88-100', '--speed', '1', '--strip', '--force', '--ext', '.png', path], check=False)
        with Image.open(path) as im:
            print(f'{os.path.relpath(path, ROOT)}  {im.width}x{im.height}  {os.path.getsize(path)} bytes')


if __name__ == '__main__':
    main()
