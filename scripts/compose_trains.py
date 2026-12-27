"""
電車パレードの電車の画像を、先頭車の画像から「先頭＋中間＋最後尾」につなげて作る（docs/vehicles.md）。

  python3 scripts/compose_trains.py [id ...]   # assets/vehicles-src/<id>.png → public/vehicles/<id>.png（id を省くと全部）

- 通勤電車（3両の絵）: 先頭車＋2両目＋3両目＋最後尾（先頭車を左右反転）
- 新幹線・ロマンスカー（先頭車だけの絵）: 先頭車＋中間車2両（先頭車のドアと窓の部分をくり返す）＋最後尾（先頭車を左右反転）
"""
import sys
from PIL import Image
import numpy as np
src, out = "assets/vehicles-src", "public/vehicles"
JOINT = (88, 92, 96, 255)

def body_extent(a, x):
    al = a[:, x, 3] > 128
    ys = np.where(al)[0]
    return int(ys.min()), int(ys.max())

def joint(a, x, width=4, inset=6):
    top, bot = body_extent(a, x)
    j = np.zeros((a.shape[0], width, 4), dtype=np.uint8)
    j[top + inset: bot - inset - 12] = JOINT  # 車輪の高さにはかけない
    return j

def commuter(a):
    head, car2, car3 = a[:, 0:151], a[:, 151:247], a[:, 247:340]
    return np.concatenate([head, car2, car3, a[:, 243:247], a[:, 0:146][:, ::-1]], axis=1)

# 中間車に使う範囲の始まり（先頭車の、ドアと窓だけの部分。鼻・帯の曲がりを含めない）
MIDDLE_FROM = {'komachi': 234, 'hayabusa': 234, 'kagayaki': 290, 'doctor-yellow': 226, 'romancecar-gse': 118, 'romancecar-mse': 125}

def shinkansen(a, name):
    w = a.shape[1]
    x0 = MIDDLE_FROM[name]
    seg = a[:, x0:w - 2]
    j = joint(a, w - 3)
    middle = np.concatenate([seg, j, seg], axis=1)
    return np.concatenate([a[:, :w - 2], j, middle, j, a[:, :w - 2][:, ::-1]], axis=1)

ALL = ['odakyu-line', 'keio-line', 'sobu-line', 'yamanote-line', 'chuo-rapid', 'kagayaki', 'hayabusa', 'komachi', 'nanbu-line', 'shinjuku-line', 'romancecar-gse', 'romancecar-mse', 'doctor-yellow']

for name in sys.argv[1:] or ALL:
    a = np.array(Image.open(f'{src}/{name}.png').convert('RGBA'))
    b = commuter(a) if name.endswith(('-line', '-rapid')) else shinkansen(a, name)
    Image.fromarray(b).save(f'{out}/{name}.png', optimize=True)
    print(name, b.shape[1], 'x', b.shape[0])
