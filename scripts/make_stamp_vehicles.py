"""
スタンプ・電車図鑑だけで使う車両の画像を作る（docs/vehicles.md「スタンプ・電車図鑑だけの車両」）。

  python3 scripts/make_stamp_vehicles.py <いらすとやの元画像を置いたフォルダ>

- 元画像（800px 幅の PNG。ファイル名はいらすとやのまま）はコミットしない
- 余白を切り抜いて高さ 112px に縮め、public/vehicles/<id>.png に置く（先頭車だけ・1編成の絵はそのまま）
- 通勤電車（南武線・都営新宿線）は帯の色を変えて assets/vehicles-src/ に置き、ほかの通勤電車と同じく編成にする
- 最後に pngquant で減色する
"""
import os
import subprocess
import sys
from PIL import Image
import numpy as np

HEIGHT = 112
SOURCES = {
    '0-kei': '0kei.png',
    '100-kei': '100kei.png',
    '300-kei': '300kei.png',
    '500-kei': '500kei.png',
    '700-kei': '700kei.png',
    'rail-star': '700reilstar.png',
    'tsubasa': '400kei.png',
    'max': 'E4.png',
    'asama': 'E2kei.png',
    'tsubame': 'shinkansen_n800_tsubame.png',
    'mizuho-sakura': 'shinkansen_n700_mizuho_sakura.png',
    'romancecar': 'train_romancecar_vse.png',
    'azusa': 'train_e351_azusa.png',
    'super-view-odoriko': 'super-view-odoriko.png',  # 自分で描いた絵。scripts/render_svg.cjs で PNG にして同じフォルダに置く
    'freight': 'train_kamotsu_ressya.png',
    'steam': 'train_kikansya.png',
    'yui-rail': 'train_yuirail.png',
    'tram': 'train_toyama_light_rail_transit.png',
}
# 帯の色（上から順に、帯の高さに占める割合と色）
COMMUTERS = {
    'nanbu-line': ('train2_yellow.png', [(0.4, '#FFD400'), (0.35, '#F28C28'), (0.25, '#7A3B2E')]),
    'shinjuku-line': ('train8_green.png', [(0.68, '#A5D11F'), (0.32, '#1F3F8F')]),
}

# パレードでも走るので編成にするもの。ロマンスカーは自分で描いた絵（super-view-odoriko と同じく PNG にして置く）
PARADE_TRAINS = {
    'doctor-yellow': 'doctoryellow.png',
    'romancecar-gse': 'romancecar-gse.png',
    'romancecar-mse': 'romancecar-mse.png',
}


def fit(im):
    im = im.crop(im.getbbox())
    return im.resize((round(im.width * HEIGHT / im.height), HEIGHT), Image.LANCZOS)


def erase_mark(im):
    """つばめの車体の小さなマークを、白い車体の色で消す（会社のマークは使わない）"""
    a = np.array(im)
    a[128:160, 220:254, :3] = a[165, 235, :3]
    return Image.fromarray(a)


def repaint_band(im, stripes):
    """帯の色の画素だけを、明るさの比を保ったまま目的の色にする"""
    a = np.array(im).astype(float)
    rgb = a[:, :, :3] / 255
    mx, mn = rgb.max(2), rgb.min(2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    ys = np.where(((sat > 0.6) & (a[:, :, 3] > 200)).sum(1) > im.width * 0.5)[0]
    top, bottom = ys.min(), ys.max() + 1
    warm = rgb[:, :, 2] < rgb[:, :, 1] - 0.08  # 帯は黄・緑。窓（青）・車体（灰色）は含まない
    mask = warm & (sat > 0.25) & (a[:, :, 3] > 0)
    mask[: top - 2] = False
    mask[bottom + 2:] = False
    base = np.median(mx[mask])
    y = top
    for i, (share, color) in enumerate(stripes):
        end = im.height if i == len(stripes) - 1 else round(y + share * (bottom - top))
        start = 0 if i == 0 else y
        c = np.array([int(color[k:k + 2], 16) for k in (1, 3, 5)], dtype=float)
        part = np.zeros_like(mask)
        part[start:end] = mask[start:end]
        light = np.clip(mx / base, 0.6, 1.25)[:, :, None]
        a[:, :, :3] = np.where(part[:, :, None], np.clip(c * light, 0, 255), a[:, :, :3])
        y = end
    return Image.fromarray(a.astype(np.uint8))


def main(raw):
    made = []
    for id_, name in SOURCES.items():
        im = Image.open(os.path.join(raw, name)).convert('RGBA')
        if id_ == 'tsubame':
            im = erase_mark(im)
        path = f'public/vehicles/{id_}.png'
        fit(im).save(path, optimize=True)
        made.append(path)
    for id_, (name, stripes) in COMMUTERS.items():
        im = Image.open(os.path.join(raw, name)).convert('RGBA')
        fit(repaint_band(im, stripes)).save(f'assets/vehicles-src/{id_}.png', optimize=True)
    for id_, name in PARADE_TRAINS.items():
        fit(Image.open(os.path.join(raw, name)).convert('RGBA')).save(f'assets/vehicles-src/{id_}.png', optimize=True)
    trains = [*COMMUTERS, *PARADE_TRAINS]
    subprocess.run([sys.executable, 'scripts/compose_trains.py', *trains], check=True)
    made += [f'public/vehicles/{id_}.png' for id_ in trains]
    subprocess.run(['pngquant', '--quality=88-100', '--speed', '1', '--strip', '--force', '--ext', '.png', *made], check=True)
    for path in made:
        print(path, Image.open(path).size, os.path.getsize(path))


main(sys.argv[1])
