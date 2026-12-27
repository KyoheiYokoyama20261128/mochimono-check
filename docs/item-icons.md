# 持ち物アイコン（`public/item-icons/`・`src/ui/item-icons/catalog.json`）

持ち物の行に表示するためのイラストアイコン集。字が読めない 2〜5 歳の子どもでも「何を持っていくか」が分かるように、保育園の持ち物を中心に用意し、2026-12-27 に小学校の持ち物と教科を足した。

- 置き場所: `public/item-icons/<id>.png`
- 一覧: `src/ui/item-icons/catalog.json`（表示順に並んだ配列）。アプリが import してアイコン選択に使う（`src/ui/item-icons/itemIcons.ts`、design.md 5.7）。画像は `public/` に置いたまま、URL は `import.meta.env.BASE_URL + 'item-icons/' + file`
- 形式: 256×256 の PNG、背景透過、物が中央・周囲に約 8% の余白、縦横比は元のまま。1 枚あたりおおむね 40 KB 以下

## 出典と利用規約

すべて **いらすとや**（https://www.irasutoya.com/ ）のイラストを使っている。各アイコンの元記事は下の表と `catalog.json` の `source` に記録してある。

いらすとやの利用規約（要点）:

- 個人・非商用での利用は無料（この家庭用アプリは非商用）
- 加工してよい（このリポジトリでは切り抜き・縮小・余白の調整・減色をしている）
- 素材そのものを主体とした再配布（素材集として配る等）は不可
- 著作権はいらすとや（みふねたかし）に帰属し、放棄されていない

規約は変わることがあるので、使い方を広げるとき（商用利用、素材の配布など）は https://www.irasutoya.com/p/terms.html を確認すること。

## `catalog.json` の形式

```json
{ "id": "tshirt", "label": "Tシャツ", "aliases": ["シャツ"], "group": "basic", "file": "tshirt.png", "source": "<いらすとやの記事URL>", "title": "<記事タイトル>" }
```

- `id`: kebab-case。アイコンの識別子（ファイル名と同じ）。持ち物の `icon` として保存されるので、**一度使い始めた ID は変えない・消さない**（一覧から消すと、その持ち物はアイコンなしと同じ表示になる）。形式は英小文字・数字・`-` の1〜40文字
- `label`: 日本語の表示名（アイコン選択画面で使う。持ち物の名前がこれを含むと、追加のときに自動で選ばれる）
- `aliases`: 名前からの候補に使う別名・読みがなの配列（例 靴下に「くつした」「ソックス」）。ラベルと同じく部分一致で、ひらがな・カタカナ、全角・半角の違いは吸収するので、カタカナのラベルにひらがなの別名は要らない。ラベル・別名は表記ゆれを吸収してもほかと重複させない（テストで確かめる）。複数の語を含む名前は長い語、同じ長さなら後ろの語を選ぶ（design.md 5.7）
- `group`: アイコンを選ぶ画面の見出し。`basic`（服・身のまわり）／`school`（学校）／`subject`（教科）。一覧の中で同じ `group` を続けて並べる
- `generic`: 名前にほかのアイコンの語もあれば、そちらを選ぶ（教科書・ノート・プリントだけ `true`。「算数ノート」→ 算数）
- `file`: `public/item-icons/` からの相対パス
- `source` / `title`: 出典のいらすとや記事

## アイコン一覧

| id | ラベル | 出典 |
| --- | --- | --- |
| tshirt | Tシャツ | [男の子のシャツのイラスト（車）](https://www.irasutoya.com/2017/06/blog-post_76.html) |
| pants | ズボン | [カラーパンツ・ズボン・ボトムスのイラスト](https://www.irasutoya.com/2013/05/blog-post_7868.html) |
| long-sleeve | 長袖 | [子供服のイラスト（動物）](https://www.irasutoya.com/2014/01/blog-post_8543.html) |
| socks | 靴下 | [男の子の靴下のイラスト（車）](https://www.irasutoya.com/2017/06/blog-post_55.html) |
| underpants | パンツ | [男性用下着のイラスト](https://www.irasutoya.com/2016/06/blog-post_84.html)（2 点のうち白いブリーフだけを切り抜き。以前はトランクスを使っていた。線が淡いので、アプリでは明るいタイルの上に表示する） |
| dirty-clothes-bag | 汚れ物袋 | [レジ袋のイラスト](https://www.irasutoya.com/2014/05/blog-post_394.html) |
| loop-towel | ループタオル | [タオル掛けのイラスト](https://www.irasutoya.com/2016/05/blog-post_880.html)（ループタオルのイラストが無いため、掛けたタオルで代用） |
| cup-bag | コップ袋 | [巾着のイラスト](https://www.irasutoya.com/2017/05/blog-post_35.html) |
| cup | コップ | [コップのイラスト](https://www.irasutoya.com/2013/12/blog-post_3814.html) |
| hat | 帽子 | [黄色い通学帽のイラスト（ハット）](https://www.irasutoya.com/2018/06/blog-post_275.html) |
| indoor-shoes | 上履き | [青い上履きのイラスト](https://www.irasutoya.com/2014/04/blog-post_2054.html) |
| vest | ベスト | [ダウンベストのイラスト](https://www.irasutoya.com/2016/06/blog-post_232.html) |
| outdoor-shoes | 外靴 | [スニーカーのイラスト（靴）](https://www.irasutoya.com/2013/02/blog-post_17.html) |
| shorts | 半ズボン | [ハーフパンツのイラスト](https://www.irasutoya.com/2020/08/blog-post_54.html) |
| jacket | 上着 | [ダウンジャケットのイラスト](https://www.irasutoya.com/2014/06/blog-post_5664.html) |
| raincoat | レインコート | [レインコート・カッパのイラスト](https://www.irasutoya.com/2015/09/blog-post_117.html) |
| rain-boots | 長靴 | [黄色い長靴のイラスト](https://www.irasutoya.com/2015/03/blog-post_72.html) |
| swimsuit | 水着 | [スクール水着のイラスト](https://www.irasutoya.com/2016/06/blog-post_471.html) |
| diaper | おむつ | [おむつのイラスト](https://www.irasutoya.com/2013/05/blog-post_2887.html) |
| bib | スタイ | [よだれかけ・スタイのイラスト](https://www.irasutoya.com/2016/05/blog-post_634.html) |
| apron | エプロン | [エプロンのイラスト](https://www.irasutoya.com/2015/01/blog-post_47.html) |
| lunch-box | お弁当箱 | [お弁当のイラスト「お弁当箱」](https://www.irasutoya.com/2012/11/blog-post_2949.html) |
| water-bottle | 水筒 | [水筒のイラスト](https://www.irasutoya.com/2014/09/blog-post_367.html) |
| handkerchief | ハンカチ | [ハンカチのイラスト](https://www.irasutoya.com/2013/11/blog-post_8.html) |
| bath-towel | バスタオル | [お風呂のイラスト「バスタオル」](https://www.irasutoya.com/2012/12/blog-post_9985.html) |
| nap-futon | お昼寝布団 | [布団のイラスト](https://www.irasutoya.com/2013/01/blog-post_7105.html) |
| toothbrush | 歯ブラシ | [歯ブラシのイラスト](https://www.irasutoya.com/2013/04/blog-post_4808.html) |
| mask | マスク | [布マスクのイラスト（正面）](https://www.irasutoya.com/2020/04/blog-post_257.html) |
| tissues | ティッシュ | [ポケットティッシュのイラスト](https://www.irasutoya.com/2015/08/blog-post_451.html) |
| backpack | リュック | [リュックサックのイラスト](https://www.irasutoya.com/2014/01/blog-post_1406.html) |
| contact-book | 連絡帳 | [れんらく帳のイラスト](https://www.irasutoya.com/2017/07/blog-post_957.html) |
| picture-book | 絵本 | [児童書のイラスト](https://www.irasutoya.com/2016/08/blog-post_596.html)（表紙に女の子とクマが描かれた絵本） |
| umbrella | 傘 | [いろいろな傘のイラスト](https://www.irasutoya.com/2020/09/blog-post_737.html)（黄色の傘。子ども用の傘に近い色を選んだ） |
| randoseru | ランドセル | [ランドセルのイラスト「水色」](https://www.irasutoya.com/2012/02/blog-post_5923.html) |
| pencil-case | 筆箱 | [筆箱のイラスト（四角）](https://www.irasutoya.com/2016/11/blog-post_641.html) |
| pencil | 鉛筆 | [鉛筆のイラスト（文房具）](https://www.irasutoya.com/2013/01/blog-post_9787.html) |
| eraser | 消しゴム | [消しゴムのイラスト（文房具）](https://www.irasutoya.com/2013/02/blog-post_4908.html) |
| ruler | 定規 | [定規のイラスト（文房具）](https://www.irasutoya.com/2013/02/blog-post_2646.html) |
| pencil-board | 下敷き | [下敷きのイラスト](https://www.irasutoya.com/2017/03/blog-post_5.html) |
| textbook | 教科書 | [教科書のイラスト（セット）](https://www.irasutoya.com/2019/01/blog-post_31.html)（中学の「数学」でなく「算数」が入った方の5冊だけを切り抜き、白い背景を透過に） |
| notebook | ノート | [ノートのイラスト（文房具）](https://www.irasutoya.com/2013/03/blog-post_7225.html) |
| handout | プリント | [テストの問題用紙のイラスト](https://www.irasutoya.com/2015/01/blog-post_49.html) |
| clear-folder | クリアファイル | [クリアファイルのイラスト](https://www.irasutoya.com/2013/11/blog-post_8545.html) |
| name-tag | 名札 | [名札バッジのイラスト（四角）](https://www.irasutoya.com/2016/08/blog-post_77.html) |
| security-buzzer | 防犯ブザー | [防犯ブザーのイラスト](https://www.irasutoya.com/2018/08/blog-post_25.html) |
| key | 鍵 | [鍵のイラスト](https://www.irasutoya.com/2014/01/blog-post_1995.html) |
| tablet | タブレット | [タブレットのイラスト（ホームボタン無し）](https://www.irasutoya.com/2021/06/blog-post_03.html) |
| tote-bag | 手提げ袋 | [トートバッグのイラスト](https://www.irasutoya.com/2014/12/blog-post_82.html) |
| library-books | 図書の本 | [図書館の本のイラスト](https://www.irasutoya.com/2016/05/blog-post_462.html) |
| envelope | 封筒 | [空の封筒のイラスト](https://www.irasutoya.com/2014/07/blog-post_6629.html) |
| lunch-smock-bag | 給食袋 | [給食袋のイラスト](https://www.irasutoya.com/2015/04/blog-post_91.html)（給食着のイラストは人物が着たものしか無いため、「給食着」もこの袋にする） |
| chopsticks | お箸 | [お弁当のイラスト「箸・男女ペア」](https://www.irasutoya.com/2012/11/blog-post_2443.html) |
| gym-clothes | 体操服 | [体操服・体操着のイラスト](https://www.irasutoya.com/2014/02/blog-post_6087.html) |
| red-white-cap | 赤白帽 | [紅白帽・赤白帽のイラスト](https://www.irasutoya.com/2015/04/blog-post_40.html) |
| jump-rope | 縄跳び | [縄跳びのイラスト](https://www.irasutoya.com/2013/10/blog-post_9260.html) |
| pool-bag | プールバッグ | [プールバッグのイラスト](https://www.irasutoya.com/2015/08/blog-post_508.html) |
| goggles | ゴーグル | [いろいろなゴーグルのイラスト](https://www.irasutoya.com/2017/06/blog-post_27.html)（6種類のうち水泳用だけを切り抜き、白い背景を透過に） |
| crayons | クレヨン | [クレヨンのイラスト](https://www.irasutoya.com/2012/12/blog-post_4752.html) |
| colored-pencils | 色鉛筆 | [色鉛筆のイラスト](https://www.irasutoya.com/2012/11/blog-post_3952.html) |
| scissors | はさみ | [ハサミのイラスト（文房具）](https://www.irasutoya.com/2013/03/blog-post_1401.html) |
| glue | のり | [のりのイラスト（文房具）](https://www.irasutoya.com/2013/03/blog-post_2261.html) |
| paint-set | 絵の具 | [絵の具セットのイラスト（文房具）](https://www.irasutoya.com/2013/03/blog-post_8569.html) |
| calligraphy-set | 習字道具 | [習字のイラスト「半紙・硯・筆」](https://www.irasutoya.com/2013/03/blog-post_2379.html) |
| sewing-kit | 裁縫セット | [裁縫箱のイラスト](https://www.irasutoya.com/2013/11/blog-post_4825.html) |
| compass | コンパス | [コンパスのイラスト（文房具）](https://www.irasutoya.com/2013/03/blog-post_5315.html) |
| keyboard-harmonica | 鍵盤ハーモニカ | [鍵盤ハーモニカのイラスト](https://www.irasutoya.com/2013/11/blog-post_4870.html) |
| recorder | リコーダー | [縦笛・リコーダーのイラスト](https://www.irasutoya.com/2014/01/blog-post_8318.html) |
| dustcloth | 雑巾 | [掃除用具のイラスト「ぞうきん」](https://www.irasutoya.com/2012/11/blog-post_7968.html) |
| disaster-hood | 防災頭巾 | [防災頭巾のイラスト](https://www.irasutoya.com/2014/01/blog-post_6288.html) |
| japanese | 国語 | 教科書の表紙（下の「教科のアイコン」） |
| arithmetic | 算数 | 教科書の表紙（下の「教科のアイコン」） |
| science | 理科 | 教科書の表紙（下の「教科のアイコン」） |
| social-studies | 社会 | 教科書の表紙（下の「教科のアイコン」） |
| english | 英語 | 教科書の表紙（下の「教科のアイコン」） |
| life-studies | 生活 | 教科書の表紙（下の「教科のアイコン」） |
| music | 音楽 | 教科書の表紙（下の「教科のアイコン」） |
| art-and-craft | 図工 | 教科書の表紙（下の「教科のアイコン」） |
| physical-education | 体育 | 教科書の表紙（下の「教科のアイコン」） |
| home-economics | 家庭科 | 教科書の表紙（下の「教科のアイコン」） |
| moral-education | 道徳 | 教科書の表紙（下の「教科のアイコン」） |
| integrated-studies | 総合 | 教科書の表紙（下の「教科のアイコン」） |
| class-activities | 学活 | 教科書の表紙（下の「教科のアイコン」） |

### 教科のアイコン

いらすとやの絵を組み合わせて `scripts/make_subject_icons.py` で作っている。無地の教科書の表紙を教科ごとの色に変え、教科のマークとひらがなの文字を白で重ねたもの。教科を足す・色を変えるときはこのスクリプトを直す（元画像はコミットしない。使い方はスクリプトの先頭）。

- 表紙: [教科書のイラスト（バラバラ）](https://www.irasutoya.com/2019/01/blog-post_878.html)
- マーク: [学校の９教科のマーク](https://www.irasutoya.com/2014/01/blog-post_838.html)（生活・道徳・総合・学活はマークが無いので、双葉・ハート・虫めがね・吹き出しをスクリプトで描いた）
- 文字: [学校の教科のイラスト文字（ひらがな）](https://www.irasutoya.com/2016/11/blog-post_858.html)

## 新しいアイコンの追加手順

1. いらすとやで探す（`https://www.irasutoya.com/search?q=<キーワード>`）。小さく表示しても子どもが分かるものを選ぶ
   - 白（透明）背景に物が 1 つだけ、人物が入っていないもの
   - 子ども用の版（「男の子の〜」「子供服の〜」など）があればそちらを優先
2. 記事ページのイラスト画像（`blogger.googleusercontent.com` や `*.bp.blogspot.com` の URL）を保存する。URL 中の `/s400/` や `/s800/` で大きさを指定できる
3. 加工する（Python + Pillow の例）
   - 透明部分（透過でない画像は白に近い部分）を除いて余白を詰める
   - 縦横比を保って 256×256 の約 84%（215px 四方）に収まるよう縮小し、透明な 256×256 の中央に置く。背景が白い画像は無理に透過にせず白のままにする
   - `optimize=True` で保存し、最後に `pngquant --quality=88-100 --speed 1 --strip` で減色して見た目を確認する（pngquant が無いときは 40 KB を超えるものだけ `quantize(256, method=FASTOCTREE)` で 256 色に減色。2026-12-05 に全部のアイコンへ pngquant を適用し、合計約 550 KB → 約 350 KB）
4. `public/item-icons/<id>.png` に置く。`id` は英小文字の kebab-case
5. `src/ui/item-icons/catalog.json` に `{ id, label, aliases, group, file, source, title }` を追加する（表示したい位置に入れる）
6. この文書の一覧表に 1 行追加する
7. 全アイコンを並べた一覧画像を作るなどして、ほかのアイコンと並べて違和感がないか確認する

いらすとやへのアクセスは必要な分だけ、1 件ずつ間隔をあけて行うこと。
