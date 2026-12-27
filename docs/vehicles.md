# 電車パレード・スタンプ・電車図鑑の車両画像（`public/vehicles/`）

準備OKのときに出す電車パレード（`docs/design-advice.md` 5.3）の車両画像。

- 置き場所: `public/vehicles/<id>.png`（`id` は `src/config/vehicles.ts` の車両 ID と同じ）
- 形式: 高さ 112px の PNG（幅は縦横比のまま）、背景透過、余白なし。**真横から見た絵で、先頭が左向き**（右から左へ走らせるため。正面が見える斜めの絵は使わない）
- 色: 実物の車両の色に近づける加工をしている（下の表の「加工」）。会社のロゴ・マークは入っていない（入っている絵は使わない）
- **電車は編成**: 先頭車・中間車・最後尾をつないだ絵にしている（下の「編成のつなぎ方」）。元になる先頭車だけの画像は `assets/vehicles-src/<id>.png` に置き、`public/vehicles/` の電車の画像はそこから作る。画像の幅は `src/config/vehicles.ts` の `imageWidth` と合わせる（`vehicles.test.ts` で確かめる）

## 出典と利用規約

スーパービュー踊り子・ロマンスカー GSE・MSE（自分で描いた絵）のほかは、すべて **いらすとや**（https://www.irasutoya.com/ ）のイラストを加工して使っている。利用規約の要点と注意は `docs/item-icons.md` と同じ（個人・非商用は無料、元のイメージを保つ範囲の加工は可、素材を主体とした再配布は不可）。

## 車両一覧（電車パレードで走る13種類）

| id | 名前 | 出典 | 加工 |
| --- | --- | --- | --- |
| odakyu-line | 小田急線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（青） | 切り抜き・縮小のみ（ステンレスの車体に青い帯） |
| keio-line | 京王線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（赤） | 帯を京王レッド（#DD0077）に変え、帯の下側を京王ブルー（#1D3C8F）にした |
| kagayaki | かがやき | [新幹線のイラスト「E7系・W7系」](https://www.irasutoya.com/2014/07/e7w7.html)（先頭車） | 切り抜き・縮小のみ |
| hayabusa | はやぶさ | [新幹線E5系電車のイラスト（はやぶさ）](https://www.irasutoya.com/2015/01/e5.html)（先頭車） | 切り抜き・縮小のみ |
| komachi | こまち | [新幹線E6系電車のイラスト（こまち）](https://www.irasutoya.com/2015/01/e6.html)（先頭車） | 切り抜き・縮小のみ |
| doctor-yellow | ドクターイエロー | [いろいろな新幹線のイラスト](https://www.irasutoya.com/2014/01/blog-post_15.html)（先頭車） | 切り抜き・縮小のみ（`make_stamp_vehicles.py` で編成にする） |
| sobu-line | 総武線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（黄） | 帯を総武線の黄色（#FFD400）に合わせた |
| yamanote-line | 山手線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（緑） | 帯を山手線のうぐいす色（#9ACD32）に合わせた |
| chuo-rapid | 中央快速線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（オレンジ） | 帯を中央線のオレンジ（#F15A22）に合わせた |
| romancecar-gse | ロマンスカー GSE（70000形） | **自分で描いた絵**（`assets/vehicles-src/romancecar-gse.svg`。いらすとやに絵が無いため） | 赤（ローズバーミリオン）の車体・濃い赤の屋根・オレンジの細い帯・展望席の銀色の柱。`node scripts/render_svg.cjs` で PNG にし、`make_stamp_vehicles.py` で縮小して編成にする |
| romancecar-mse | ロマンスカー MSE（60000形） | **自分で描いた絵**（`assets/vehicles-src/romancecar-mse.svg`。いらすとやに絵が無いため） | 青（フェルメール・ブルー）の車体・窓の下のオレンジの帯。作り方は同上 |
| odakyu-bus | 小田急バス | [ノンステップバスのイラスト](https://www.irasutoya.com/2018/06/blog-post_2.html)（ドアが閉じた方。真横・灰色の車体） | 実車（白い車体に赤い線）に合わせ、車体を白にし、屋根の縁に赤い線、窓の下に太い赤の帯と細い赤の線2本を入れた（窓・ドアのガラス・車輪は元のまま） |
| keio-bus | 京王バス | [ノンステップバスのイラスト](https://www.irasutoya.com/2018/06/blog-post_2.html)（ドアが閉じた方。真横・灰色の車体） | 実車（白い車体、窓の下に紺の帯、下側がベージュ）に合わせ、車体を白にし、窓の下に紺の帯、その下を細い白を挟んでベージュにした（窓・ドアのガラス・車輪は元のまま） |

- 色の値は一般に使われているラインカラー・車体の色に合わせたもの。実物と見比べて違っていれば、元画像から加工し直す。

## スタンプ・電車図鑑だけの車両（20種類）

`docs/design.md` 5.15・5.20。電車パレードでは走らせない。`src/config/stampVehicles.ts` に置く。`python3 scripts/make_stamp_vehicles.py <元画像のフォルダ>` で作る（切り抜き・縮小・減色まで。元画像はコミットしない）。通勤電車のほかは編成にせず、元の絵のまま使う（パレードでも走るドクターイエロー・ロマンスカー GSE・MSE も、このスクリプトで編成まで作る）。

| id | 名前 | 出典 | 加工 |
| --- | --- | --- | --- |
| 0-kei / 100-kei / 300-kei / 500-kei / 700-kei | 0系・100系・300系・500系・700系 | [いろいろな新幹線のイラスト](https://www.irasutoya.com/2014/01/blog-post_15.html) | 切り抜き・縮小のみ |
| rail-star / tsubasa / max / asama | レールスター・つばさ（400系）・Max（E4系）・あさま（E2系） | 同上 | 切り抜き・縮小のみ |
| tsubame | つばめ（800系） | [新幹線のイラスト「800系 つばめ」](https://www.irasutoya.com/2014/07/n800.html) | 車体の小さなツバメのマークを消した |
| mizuho-sakura | みずほ・さくら（N700系） | [新幹線のイラスト「N700系 みずほ・さくら」](https://www.irasutoya.com/2014/07/n700.html) | 切り抜き・縮小のみ |
| romancecar | ロマンスカー VSE | [ロマンスカーのイラスト](https://www.irasutoya.com/2015/02/blog-post_995.html)（先頭車） | 切り抜き・縮小のみ |
| azusa | あずさ（E351系） | [特急あずさ・スーパーあずさのイラスト](https://www.irasutoya.com/2016/01/e351.html)（先頭車） | 切り抜き・縮小のみ |
| super-view-odoriko | スーパービュー踊り子（251系） | **自分で描いた絵**（`assets/vehicles-src/super-view-odoriko.svg`。いらすとやに絵が無いため） | 2002年からの塗装（白とエメラルドグリーンに青い帯）。`node scripts/render_svg.cjs` で PNG にしてから、ほかと同じく縮小・減色 |
| freight | 貨物列車 | [貨物列車のイラスト](https://www.irasutoya.com/2021/01/blog-post_37.html) | 切り抜き・縮小のみ |
| steam | 蒸気機関車 | [蒸気機関車・汽車のイラスト（煙なし）](https://www.irasutoya.com/2017/04/blog-post_696.html) | 切り抜き・縮小のみ |
| yui-rail | ゆいレール | [沖縄都市モノレール線・ゆいレールのイラスト](https://www.irasutoya.com/2014/02/blog-post_858.html) | 切り抜き・縮小のみ |
| tram | 路面電車 | [ライト・レール・トランジットのイラスト](https://www.irasutoya.com/2016/03/blog-post_97.html) | 切り抜き・縮小のみ |
| nanbu-line | 南武線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（黄） | 帯を上から黄・オレンジ・ぶどう色の3色にし、編成にした |
| shinjuku-line | 都営新宿線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（緑） | 帯を黄緑、その下を紺にし、編成にした |

## 加工の手順（Python + Pillow + NumPy）

1. 記事ページのイラスト画像（`blogger.googleusercontent.com` の URL。`/s800/` で 800px 幅）を保存する
2. 色を変える場合は、帯の色に近い画素（色相・彩度・明度の範囲）だけを選び、明るさの比を保ったまま目的の色に置き換える。窓・ライトなど帯以外にかからないよう、必要なら範囲（行・列）も絞る。元の絵が分からなくなるほどの変更はしない
3. 透明な余白を切り抜き、縦横比を保って高さ 112px に縮小し、`optimize=True` で保存する（電車は `assets/vehicles-src/` に置き、下の「編成のつなぎ方」で `public/vehicles/` に作る）
4. この表に 1 行足し、`src/config/vehicles.ts` の `image`・`imageWidth` を合わせる
5. `public/vehicles/` に置く画像は最後に `pngquant --quality=88-100 --speed 1 --strip` で減色して容量を減らす（見た目は変えない。PWA が最初にまとめて保存するため。2026-12-05 に全部の画像に適用し、合計約 770 KB → 約 280 KB）

## 編成のつなぎ方（`scripts/compose_trains.py`）

`python3 scripts/compose_trains.py` で `assets/vehicles-src/` の先頭車から `public/vehicles/` の編成の画像を作る。

- 通勤電車（小田急線・京王線・総武線・山手線・中央快速線・南武線・都営新宿線）: 先頭車（左端から運転席・ドアまで）＋中間車（同じ絵の車体の中ほど）＋最後尾（先頭車を左右反転）の3両。幅 490px
- 新幹線（かがやき・はやぶさ・こまち・ドクターイエロー）・ロマンスカー（GSE・MSE）: 先頭車＋中間車2両（先頭車の鼻より後ろの車体部分。切り出し位置は車両ごとに手で決めた値）＋最後尾（先頭車を左右反転）の4両
- 車両のあいだには、車輪より上に幅 4px の濃い灰色の連結部を描く
- 元の絵の形・色は変えない（切り出して並べ、反転するだけ）。作り直したら `imageWidth` を合わせ、上の手順 5 の減色をかけ直す

いらすとやへのアクセスは必要な分だけ、1 件ずつ間隔をあけて行うこと。
