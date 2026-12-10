# 映像問題（技術編）

実際の試合映像を見て、主審として「得点・フレーズ・違反」を判定する問題です。本体アプリの構成は [ARCHITECTURE.md](ARCHITECTURE.md)、`videoQuestions` のフィールドは [DATA.md](DATA.md#videoquestionsidyoutube-の映像問題)、テストは [TESTING.md](TESTING.md) にあります。

## 2つの方式

| | mp4 方式 | YouTube 方式 |
|---|---|---|
| 動画の置き場所 | リポジトリの `videos/<id>.mp4`（と `.jpg` のポスター） | YouTube（限定公開・埋め込み可） |
| 問題のデータ | `video-data.js`（`window.VIDEO_DATA`）。生成は `tools/import-video.js` | Firestore の `videoQuestions/{id}`。作成は `admin.html` |
| 追加の手順 | 運営がローカルで取り込み、commit して公開 | 管理者がブラウザで作って「公開する」を押すとすぐ出る |
| id | `v-YYYYMMDD-HHMMSS` | `vq-<時刻36進><乱数>` |
| `answer.card` | `null` または `{color: yellow|red|black, to: left|right}` | `'none'` または `'yellow-left'` などの文字列（読み込み時に `{color, to}` に直す） |
| 印（marks） | `[{t, label}]` の配列 | `秒<TAB>ラベル<LF>` の文字列（[DATA.md](DATA.md#評価回数の上限1000を避ける工夫)） |
| 時刻の精度 | `requestVideoFrameCallback` で1コマ単位 | 1/30 秒ずつの目安（YouTube の API の制約） |
| 使える保存先 | すべて（claude.ai・Firebase・ローカル） | Firebase 版だけ |

本体アプリでは、両方を1つの一覧に並べます（`videos()` ＝ YouTube の公開分 ＋ `VIDEO_DATA`）。再生には共通のプレーヤー API を使います（`mp4Player()` と YouTube 版。どちらも `play/pause/seek/time/dur/rate/range/destroy` を持ち、`onTime/onStop/onError` を呼びます）。

### 出題の流れと採点

- 「本番モード」と「練習モード」があります。
  - 本番モード：アレ〜アルトを等速で1回だけ再生します。
  - 練習モード：スロー再生、コマ送り、印へのジャンプが使えます。
- 最後まで見ると回答できます。採点は、得点50点＋フレーズ30点＋違反20点の100点満点です。
- 記録は `perQuestion['v:<id>']` に `{n, c, last, b}` で入れます（[DATA.md](DATA.md#privatestatsuid問題ごとの記録本人だけ)）。
- ライセンスの1級・マスターの試験では、その種目の映像問題を2問出します。3項目がすべて合ったときだけ正解です。公開済みの映像問題が種目ごとに10問（mp4 と YouTube の合計）そろうまでは「準備中」と表示します（`VIDEO_MIN`）。

### 答えの値

`answer` の値は、`admin.html`・`index.html`・`tools/import-video.js`・`firestore.rules` の4か所で同じ一覧を持っています。変えるときは4か所すべてを変えてください。

- **point**：`left` / `right` / `none`。エペだけ `both`（クー・ドゥブル）も使える
- **phrase**
  - フルーレ・サーブル：`atk`（アタック）、`pr`（パラード・リポスト）、`ca`（コントル・アタック）、`rem`（ルミーズ）、`pal`（ポワント・アン・リーニュ）。それぞれ `-l` / `-r` で左右を付ける。ほかに `simul`（シミュルタネ）
  - フルーレだけ `nv`（ノンヴァラブル）も使える
  - エペ：`first-l` / `first-r` / `double` / `none`
- **lamps**：フルーレは左 `red|white|null`、右 `green|white|null`。ほかの種目は左 `red|null`、右 `green|null`

## 作問ツール admin.html

`https://<GitHub Pages のドメイン>/<リポジトリ名>/admin.html` で開きます。本体アプリからはリンクしていません。ページ自体は誰でも開けますが、データの読み書きは Firestore のルールで管理者に限っています。

- **ログイン**：Google ログインを使います（ポップアップが使えないときはリダイレクトに切り替えます）。本体アプリの匿名ログインとは別の Firebase アプリ名（`'admin'`）で初期化するので、ログイン状態は混ざりません。
- **タブ**
  - 「映像問題」：自分が作った問題の一覧と編集
  - 「報告」：本体アプリから届いた報告の一覧。未対応の件数を表示し、状態とメモを変えられる
- **編集の4手順**（上の帯から、どの手順にも直接移れます）
  1. 動画と種目：YouTube の URL を貼る（`youtu.be/…`、`watch?v=…`、`shorts/…`）。種目と fps を選ぶ
  2. 範囲と印：アレ（in）とアルト（out）、フレーズの印（最大20）を付ける
  3. 正解と解説：表示灯、得点、フレーズ、違反、解説、条文、映像の利用の了解
  4. 確認と公開：「学習者として試す」で本体と同じ流れを試し、「公開する」を押す。「非公開に戻す」で戻せる。削除は画面内で確認してから行う
- **保存**：変更があれば3秒ごとに自動で保存します（`saveNow()`）。下書きは未入力のままでも保存できます。公開中の問題は、必須の項目がそろっていないと保存しません（帯に理由を出します）。

### 管理者の登録

管理者は Firestore の `admins/{uid}` があるかで決まります。アプリからは作れません（ルールで書き込みを禁止しています）。

1. 管理者にしたい人が `admin.html` を開き、Google でログインする
2. 「まだ管理者ではありません」の画面に出る uid を「コピー」し、オーナーに伝える
3. オーナーが Firebase コンソールの「Firestore Database」→「データ」で、コレクション `admins` に、その uid をドキュメント ID にしたドキュメントを作る（フィールドは空でよい）
4. 管理者が `admin.html` を再読み込みする

外すときは、そのドキュメントを消します。最初に、オーナーが Authentication で Google ログインを有効にしておく必要があります（[../README.md](../README.md#映像問題の作問ツールadminhtml管理者だけ)）。

### YouTube 側の注意

- 公開設定は「限定公開」にし、YouTube Studio で「埋め込みを許可」をオンにします。オフだと本体で「この映像は再生できません」と出ます。
- 映像を使う前に、選手・保護者・主催者の了解を確かめます。了解のチェック（`consent`）がないと公開できません。

## tools/import-video.js

mp4 方式の取り込みスクリプトです。元になる JSON は、リポジトリの外にある旧作問ツール（非公開）が書き出します。

```
node tools/import-video.js <問題.json> <元動画>
node tools/import-video.js <問題の配列.json> --dir <元動画のフォルダ>
```

- 必要なもの：Node.js と ffmpeg・ffprobe
- 入力の JSON（1件、または配列）
  - 必須：`version: 1`、`id`（`v-YYYYMMDD-HHMMSS`）、`consent: true`、`sourceFile`（`--dir` のときに探すファイル名）、`fps`（30/60）、`in` < `out`（元動画での秒）、`weapon`、`lamps`、`answer`、`explanation`、`marks`（配列。各印は in〜out の中）
  - 任意：`title`、`rule`、`author`、`createdAt`
- 処理
  1. 検証して、通らない問題は理由を出して取り込まない
  2. アレの0.3秒前からアルトの0.3秒後までを切り出す
  3. `videos/<id>.mp4`（幅1280、H.264 crf 24、yuv420p、faststart、AAC 96k。音声がなければ無音）と、アレの瞬間の `videos/<id>.jpg` を作る
  4. iPhone の HDR（HLG・PQ）は SDR（BT.709）にトーンマップする
  5. `in`・`out`・印の時刻を、切り出し後の時刻に直す
  6. 元の時刻を `source` に残して、`video-data.js` に追記する。同じ id のものは置き換える
- 結果を確かめたら、`videos/` と `video-data.js` を commit します。commit した時点で全員に公開されます。
- テスト：`tests/authortest.js` がこのスクリプトも確かめます（[TESTING.md](TESTING.md)）。
