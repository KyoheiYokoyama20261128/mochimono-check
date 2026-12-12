# 季節の飾りの画像（`public/seasonal/`）

準備OKのシートの空模様に重ねる季節の飾り（`docs/design-advice.md` 5.3b・Q-A48）の画像。

- 形式: PNG・背景透過・余白なし。画面に出す大きさの **2倍の高さ**で保存する（地面の飾り 112px＝表示 56px、空を横切るもの・凧 96px＝48px、舞うもの 40px（表示は 18px）、こいのぼりのポール 168px＝84px）
- 作り方: `python3 scripts/make_seasonal.py [元画像のフォルダ]`（Pillow・NumPy・SciPy、あれば pngquant）。元画像が無ければ 1 件ずつ間隔をあけて取りに行く。**元画像（800px）はリポジトリに入れない**（素材そのものの再配布にしないため）
- 加工は切り抜き・縮小・左右反転だけ。絵の形・色は変えない

## 出典と利用規約

すべて **いらすとや**（https://www.irasutoya.com/ ）のイラストを加工して使っている。利用規約の要点と注意は `docs/item-icons.md` と同じ（個人・非商用は無料、元のイメージを保つ範囲の加工は可、素材を主体とした再配布は不可）。画面には電車パレードと同じ「イラスト：いらすとや」の表記が出る。

## 画像一覧

| ファイル | 使う所 | 出典 | 加工 |
| --- | --- | --- | --- |
| kadomatsu.png | お正月の地面 | [門松のイラスト](https://www.irasutoya.com/2012/03/blog-post_30.html) | 切り抜き・縮小 |
| kite.png | お正月の空（凧） | [和凧・奴凧のイラスト](https://www.irasutoya.com/2014/12/blog-post_89.html) | 糸巻きと垂れた糸を外し、凧の本体だけを切り抜き・縮小 |
| hina.png | ひなまつりの地面 | [ひな祭りのイラスト「お内裏様とお雛様」](https://www.irasutoya.com/2012/02/blog-post_537.html) | 切り抜き・縮小 |
| peach-flower.png | ひなまつりの舞う花 | [桃の花のイラスト](https://www.irasutoya.com/2013/08/blog-post_2628.html) | いちばん大きい花1輪を切り抜き・縮小 |
| sakura-tree.png | 桜の地面 | [桜の木のイラスト](https://www.irasutoya.com/2012/02/blog-post_13.html) | 切り抜き・縮小 |
| sakura-petal-1〜3.png | 桜の舞う花びら | [桜のイラスト「桜吹雪」](https://www.irasutoya.com/2012/02/blog-post_6416.html) | 花びらを3枚切り出して縮小 |
| koi-pole.png・koi-streamer.png・koi-blue.png・koi-red.png | こいのぼり | [こどもの日のイラスト「鯉のぼり」](https://www.irasutoya.com/2012/03/blog-post_04.html) | ポール（玉つき）・吹き流し・青い鯉・赤い鯉を別々に切り出し、左右反転（頭をポール側の右に）して同じ倍率で縮小。ポールに掛かった黒い綱は外した |
| sasa.png | 七夕の地面 | [七夕のイラスト「笹の葉と短冊・背景無し」](https://www.irasutoya.com/2012/05/blog-post_6377.html) | 切り抜き・縮小 |
| pumpkin.png | ハロウィンの地面 | [ハロウィンのイラスト「かぼちゃのランタン１」](https://www.irasutoya.com/2012/08/blog-post_21.html) | 切り抜き・縮小 |
| witch.png | ハロウィンの空 | [ハロウィンのイラスト「ホウキに乗った魔女と黒猫」](https://www.irasutoya.com/2012/08/blog-post_26.html) | まわりの星を外して切り抜き・縮小 |
| autumn-tree.png | 落ち葉の地面 | [秋の木のイラスト](https://www.irasutoya.com/2015/03/blog-post_845.html) | 切り抜き・縮小 |
| momiji.png・ichou.png | 落ち葉の舞う葉 | [紅葉のイラスト「赤いもみじと黄色いイチョウ」](https://www.irasutoya.com/2012/09/blog-post_4.html) | もみじとイチョウを別々に切り出して縮小 |
| xmas-tree.png | クリスマスの地面 | [飾り付けられたクリスマスツリーのイラスト](https://www.irasutoya.com/2015/11/blog-post_497.html) | 切り抜き・縮小 |
| sleigh.png | クリスマスの空 | [トナカイのソリに乗って走るサンタのイラスト](https://www.irasutoya.com/2015/12/blog-post_63.html) | まわりの星・粒を外して切り抜き・縮小 |

いらすとやへのアクセスは必要な分だけ、1 件ずつ間隔をあけて行うこと。
