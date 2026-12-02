# 電車パレードの車両画像（`public/vehicles/`）

準備OKのときに出す電車パレード（`docs/design-advice.md` 5.3）の車両画像。

- 置き場所: `public/vehicles/<id>.png`（`id` は `src/config/vehicles.ts` の車両 ID と同じ）
- 形式: 高さ 112px の PNG（幅は縦横比のまま）、背景透過、余白なし。**先頭が左向き**（右から左へ走らせるため）
- 色: 実物の車両の色に近づける加工をしている（下の表の「加工」）。会社のロゴ・マークは入っていない（入っている絵は使わない）

## 出典と利用規約

すべて **いらすとや**（https://www.irasutoya.com/ ）のイラストを加工して使っている。利用規約の要点と注意は `docs/item-icons.md` と同じ（個人・非商用は無料、元のイメージを保つ範囲の加工は可、素材を主体とした再配布は不可）。

## 車両一覧

| id | 名前 | 出典 | 加工 |
| --- | --- | --- | --- |
| odakyu-line | 小田急線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（青） | 切り抜き・縮小のみ（ステンレスの車体に青い帯） |
| keio-line | 京王線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（赤） | 帯を京王レッド（#DD0077）に変え、帯の下側を京王ブルー（#1D3C8F）にした |
| kagayaki | かがやき | [新幹線のイラスト「E7系・W7系」](https://www.irasutoya.com/2014/07/e7w7.html)（先頭車） | 切り抜き・縮小のみ |
| hayabusa | はやぶさ | [新幹線E5系電車のイラスト（はやぶさ）](https://www.irasutoya.com/2015/01/e5.html)（先頭車） | 切り抜き・縮小のみ |
| komachi | こまち | [新幹線E6系電車のイラスト（こまち）](https://www.irasutoya.com/2015/01/e6.html)（先頭車） | 切り抜き・縮小のみ |
| sobu-line | 総武線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（黄） | 帯を総武線の黄色（#FFD400）に合わせた |
| yamanote-line | 山手線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（緑） | 帯を山手線のうぐいす色（#9ACD32）に合わせた |
| chuo-rapid | 中央快速線 | [いろいろな色の電車のイラスト](https://www.irasutoya.com/2016/03/blog-post_625.html)（オレンジ） | 帯を中央線のオレンジ（#F15A22）に合わせた |
| odakyu-bus | 小田急バス | [いろいろなバスのイラスト](https://www.irasutoya.com/2017/12/blog-post_542.html)（屋根の縁に赤い線・赤い帯のバス） | 実車（白い車体に赤い線）に合わせ、車体下部の青を白に変え、その中に細い赤い線を1本足した（窓・ドアのガラスは元のまま） |
| keio-bus | 京王バス | [いろいろなバスのイラスト](https://www.irasutoya.com/2017/12/blog-post_542.html)（京王バス） | 切り抜き・縮小のみ |

- 色の値は一般に使われているラインカラー・車体の色に合わせたもの。実物と見比べて違っていれば、元画像から加工し直す。

## 加工の手順（Python + Pillow + NumPy）

1. 記事ページのイラスト画像（`blogger.googleusercontent.com` の URL。`/s800/` で 800px 幅）を保存する
2. 色を変える場合は、帯の色に近い画素（色相・彩度・明度の範囲）だけを選び、明るさの比を保ったまま目的の色に置き換える。窓・ライトなど帯以外にかからないよう、必要なら範囲（行・列）も絞る。元の絵が分からなくなるほどの変更はしない
3. 透明な余白を切り抜き、縦横比を保って高さ 112px に縮小し、`optimize=True` で保存する
4. この表に 1 行足し、`src/config/vehicles.ts` の `image` を合わせる

いらすとやへのアクセスは必要な分だけ、1 件ずつ間隔をあけて行うこと。
