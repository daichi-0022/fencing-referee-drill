# データとルール（技術編）

Firestore のデータと `firestore.rules`、claude.ai 版・localStorage 版の保存場所についての資料です。全体の構成は [ARCHITECTURE.md](ARCHITECTURE.md)、ルールのテストは [TESTING.md](TESTING.md#ルールのテストエミュレータ) にあります。問題データ（`data.js`）の形は [../SPEC.md](../SPEC.md) にあります。

日付は、どこでも端末のローカル日付の `"YYYY-MM-DD"` 文字列です。週は ISO 週で `"2026-W50"` の形です。日時は ISO 8601 の文字列（`toISOString()`）で入れます。

## コレクションの一覧

| パス | 読める人 | 書ける人 |
|---|---|---|
| `players/{uid}` | 全員 | 本人（作成・更新。削除はできない） |
| `players/{uid}/sessions/{sid}` | 全員 | 本人（作成だけ） |
| `privateStats/{uid}` | 本人 | 本人 |
| `challenges/{date}/entries/{uid}` | 全員 | 本人（作成を1回だけ） |
| `results/{uid}/events/{eventId}` | 本人 | 本人（作成・更新・削除） |
| `videoQuestions/{id}` | 公開分は全員。下書きは管理者 | 管理者 |
| `admins/{uid}` | 本人 | だれも書けない（コンソールで作る） |
| `reports/{id}` | 管理者 | 作成はログイン済みの人（匿名を含む）。`status`・`note` の更新と削除は管理者 |

これ以外のパスは、すべて拒否します（`match /{document=**}`）。

### players/{uid}：公開のプレイヤーカード

ランキングに使います。他人も読むので、アプリは表示の前に `cleanPlayer()` で丸めます。

| フィールド | 型・範囲 | 意味 |
|---|---|---|
| `nickname` | string ≤20 | ニックネーム。空のときは「名無しの主審」と表示する |
| `totalAnswered` / `totalCorrect` | int 0〜1,000,000 / ≤ totalAnswered | 文章問題の累計 |
| `catStats` | map（キー ≤20） | `{カテゴリーid: {n, c}}`。カテゴリー別の回答数と正解数 |
| `best` | null または map | 歴代ベスト `{score 0〜600 int, correct 0〜20 int, timeSec 0〜5999, at}` |
| `weekly` | null または map | 今週のベスト。`best` の項目に `week`（≤10字）を足したもの |
| `sessions` | int ≥0 | 回数 |
| `streakDays` | int 0〜10000 | 互換用。いまは `goalStreak` と同じ値を入れる |
| `lastPlayed` | string ≤10 | 最後に解いた日 |
| `updatedAt` | string ≤40 | |
| `xp` | int 0〜10,000,000 | 経験値。正解+10、不正解+2、ノルマ達成+20、チャレンジ正解+30、ランク戦はスコア÷10 |
| `level` | int 1〜999 | `xp` から計算する（Lv n に必要な累計は 50·(n−1)·n） |
| `dailyGoal` | 5 / 10 / 20 | 1日のノルマ |
| `todayDate` | `''` または日付（サーバー時刻の±2日以内） | `todayCount` がどの日の数か |
| `todayCount` | int 0〜1000 | 今日解いた数 |
| `freezes` | int 0〜2 | お休みチケット。ノルマの連続7日ごとに1枚もらえる |
| `goalStreak` | int 0〜10000 | ノルマを達成した連続日数 |
| `lastGoalDate` | `''` または日付 | 最後にノルマを達成した日 |
| `challenge` | null または map | 今日のチャレンジの自分の結果 `{date, correct bool, timeSec 0〜600}`。問題を出した時点で「挑戦中」として `{date, correct: false, timeSec: 0.05}` を書き、決定したら結果で上書きする。決定しないまま中断・再読み込みしたときは、この「挑戦中」のまま残り、不正解（中断）として扱う。`timeSec` の `0.05`（`CH_OPEN`）は「挑戦中・中断」の印で、実際の秒数（0.1秒刻み）とは重ならない。ルール（`validChallenge` の3項目）を変えずに、別の端末でも中断が分かるようにするため |
| `license` | map（任意） | `{foil, epee, sabre}`。それぞれ `{g, at, xpBase}` |
| `license.*.g` | 0〜4 | 0=仮免許、1=3級、2=2級、3=1級、4=マスター。前の値から +1 までしか上げられない |
| `license.*.at` | `''` または日付 | 交付日（昇格した日） |
| `license.*.xpBase` | int ≥0 | 昇格した時点のその種目の経験値。次の受験条件の起点 |
| `examLock` | map（任意） | `{foil?, epee?, sabre?: 日付}`。不合格になった日。その日のうちは受け直せない |

毎日学習とライセンスの項目は、どれもなくても通ります。古いドキュメントもそのまま更新できます。

### players/{uid}/sessions/{sid}：1回分の結果

すべての項目が必須です。作成のみで、変更も削除もできません。

| フィールド | 型・範囲 |
|---|---|
| `at` | string ≤40 |
| `mode` | `practice` / `ranked` |
| `weapon` | string ≤10 |
| `cats` | list ≤20 |
| `level` | string ≤5 |
| `total` | int 1〜500 |
| `correct` | int ≤ total |
| `score` | int ≤ total×30 |
| `timeSec` | 0〜5999 |

`ranked` のときは `total == 20` かつ `score ≤ 600` でなければなりません。チャレンジ・試験・映像問題では、セッションは書きません。

### privateStats/{uid}：問題ごとの記録（本人だけ）

`{ perQuestion: { … } }` の1項目だけを持ちます（キーは1000個まで）。

- 文章問題：キーは `q001` などの問題 id で、値は `{n, c, last: true|false|null, due?, iv?}` です。
  - `n`・`c` は回答数と正解数、`last` は前回の正誤です。
  - `due`・`iv` は間隔反復の次回の日と間隔で、`iv` は 1・3・7・14 のどれかです。
- 映像問題：キーは `v:<id>` で、値は `{n, c, last, b}` です。`c` は満点の回数、`last` と `b` は前回の点数と最高点（0〜100）です。

ライセンスの受験条件で使う「種目の経験値」（`weaponXp()`）は、ここから計算します。その種目か `all` の文章問題について、正解×10＋不正解×2 を足したものです。

### challenges/{date}/entries/{uid}：今日の1問チャレンジ

`{correct bool, timeSec 0〜600, nickname ≤20, at ≤40}` の4項目がすべて必須です。

- `date` は、サーバー時刻の±2日以内の日付でなければなりません。
- 作成は1回だけで、更新も削除もできません。
- 出題は日付から決まり、全員が同じ問題を解きます。複数選択の問題は除きます（`challengeQ()`）。
- 問題を出した時点で、その日の挑戦は使ったことになります（再読み込みでやり直せない）。プレイヤーカードへの書き込みが1回増えます（`startChallenge()`）。
- 決定の前に中断・再読み込みしたときは、entry を作りません（ランキングと正解率には入りません）。カードの `challenge` と端末の `chal` に、不正解（中断）として残ります（`abortChallenge()`）。

### results/{uid}/events/{eventId}：成績（本人だけ）

| フィールド | 型・範囲 |
|---|---|
| `name` | string 1〜60（必須） |
| `date` | 日付（必須） |
| `weapon` | `foil` / `epee` / `sabre`（必須） |
| `category` | `general` / `univ` / `high` / `junior` / `elem` / `veteran` / `other`（必須） |
| `kind` | `ind` / `team`（必須） |
| `rank` / `entrants` | null または int 1〜9999 |
| `ftl` | `''` または `https://` で始まる空白なしの文字列 ≤300 |
| `memo` | string ≤1000 |
| `pool` | string ≤1400（必須）。下の「試合の文字列」を参照 |
| `de` | string ≤1600（必須） |
| `createdAt` / `updatedAt` | string ≤40 |
| `eventId` | ≤40字。アプリは `e<時刻36進><乱数>` で作る |

試合の文字列は、1行1試合で、どちらも最大30行です。

- `pool`：`V|D <TAB> 自分の得点 <TAB> 相手の得点 <TAB> 相手の名前(≤30) <LF>`
- `de`：先頭にラウンド（`256|128|64|32|16|8|SF|F`）と `<TAB>` を付けたもの

得点は2桁までです。勝敗と得点の矛盾は、アプリの側（`boutErr()`）で保存前に止めます。

### videoQuestions/{id}：YouTube の映像問題

作問ツール（`admin.html`）が書きます。id は `vq-<時刻36進><乱数>` です。

| フィールド | 型・範囲 |
|---|---|
| `youtubeId` | `''` または11文字の YouTube の動画 id |
| `in` / `out` | null または 0〜3600 秒。`in < out`（アレとアルト） |
| `fps` | 30 / 60 |
| `weapon` | `foil` / `epee` / `sabre` |
| `lamps` | `{left, right}`。フルーレは `red|white|null` と `green|white|null`、ほかは `red|null` と `green|null` |
| `answer` | `{point, phrase, card}`。値の一覧は [VIDEO.md](VIDEO.md#答えの値) |
| `marks` | 印の文字列 `秒 <TAB> ラベル(1〜40) <LF>` を最大20行（≤1200字） |
| `title` ≤60、`explanation` ≤1000、`rule` ≤60 | |
| `consent` | bool。映像の利用の了解 |
| `status` | `draft` / `published` |
| `createdBy` | 作成した管理者の uid。後から変えられない |
| `createdAt` / `updatedAt` | string ≤40 |

`draft` は未入力（null や空）でも保存できます。`published` にするには、次がすべてそろっている必要があります。

- `youtubeId`
- `in` と `out`
- `answer` の3つ
- `explanation`
- `consent == true`

本体アプリから読めるのは、`where('status','==','published')` の絞り込みだけです。

### admins/{uid}

中身は空で構いません。ドキュメントがあれば、その uid が管理者になります（`isAdmin()` は `exists()` で確かめます）。登録の手順は [VIDEO.md](VIDEO.md#管理者の登録) にあります。

### reports/{id}：問題の報告

本体アプリが `addDoc` で作ります。

| フィールド | 型・範囲 |
|---|---|
| `qid` | string 1〜40。文章問題の id、または映像問題の id |
| `qtype` | `text` / `video` |
| `kind` | `answer` / `explanation` / `wording` / `typo` / `video` / `other`。`video` は `qtype == 'video'` のときだけ使える |
| `comment` | string ≤500 |
| `mode` | `practice` / `ranked` / `retry` / `video` |
| `picked` | string ≤200。送った人の答え |
| `nickname` | string ≤20 |
| `uid` | 送った人の uid（`request.auth.uid` と一致すること） |
| `createdAt` | string ≤40 |
| `status` | 作成時は `open`。管理者が `open` / `done` / `wontfix` に変える |
| `note` | 管理者のメモ ≤500（任意。管理者だけが付けられる） |

## firestore.rules の考え方

- **既定はすべて拒否**します。必要なパスだけを開けます。
- **書き込みは本人だけ**です（`isOwner(uid)`）。管理者は `admins/{uid}` があるかで決まります。
- **型・範囲・キーを必ず検査**します。`keys().hasOnly([...])` で想定外の項目を拒否します。数値は `is int`／`is number` と範囲で検査します。
- **新しい項目は任意にする**：`!('x' in d) || …` の形で書きます。こうすると、古いドキュメントを更新するときに一斉の移行が要りません。
- **時刻**：端末の日付は、`todayDate` とチャレンジの日付だけ、サーバー時刻の±2日以内かを確かめます（`nearNow()`）。ほかの日付は形式だけを見ます（`isDay()`）。
- **ライセンス**：1回の書き込みで、等級を前の値から +1 より多く上げられないようにします（`licenseStep()`）。試験の合否そのものは、ルールでは検証できません。アプリ内の認定という位置づけです。

### 評価回数の上限（1000）を避ける工夫

Firestore のルールには、1回の評価で数えられる式の上限があります（1000）。プレイヤーカードは項目が多いため、何も考えずに書くとこの上限に届いて拒否されます。そこで次のようにしています。

- **リストを文字列にまとめる**：ルールには繰り返しがなく、要素ごとの検査はすぐ上限に届きます。そこで、配列を「1行1件の文字列」にして、正規表現1回で検査します。
  - `videoQuestions.marks`（印）
  - `results.pool` と `results.de`（試合）
  - 変換は、`admin.html` の `encodeMarks()`、`index.html` の `fromFirestore()`・`encBouts()`・`decBouts()` で行います。
- **`let` で一度だけ読む**：`playerWrite()`、`nearNow()`、`licenseStep()` では、`request.resource.data` や前の値を一度だけ取り出してから使います。
- **重い比較を減らす**：
  - 時刻との比較は2か所に絞っています。
  - ライセンスの `at` と `lastGoalDate` は、日付の形式だけを見ます。
  - 等級は `in [0,1,2,3,4]` の1回で見ます。
  - `hasAll` は、必須の項目があるコレクション（sessions、challenges、results）にだけ使います。
- **一番重いカードで確かめる**：全項目と3種目分のライセンスが入ったカードが通ることを、`tests/rulestest.js` で確かめています（"heaviest card"）。項目を足したら、このテストを必ず回してください。

### ルールを変えたあとのオーナーの手順

ルールはデプロイの仕組みを使わず、オーナーが手で反映します。

1. リポジトリの `firestore.rules` を開き、中身をすべてコピーする（GitHub ならファイルの画面の「Copy raw file」か「Raw」の画面から）
2. Firebase コンソールで「Firestore Database」→「ルール」タブを開く
3. エディタの中身をすべて消してから貼り付け、「公開」を押す

公開してから1分ほどで効きます。手順は [../README.md](../README.md) にもあります。新しい項目を書くアプリを先に公開すると、ルールを貼り替えるまで書き込みが拒否されます。その間は、アプリは端末保存（`goLocal('refused')`）に落ちます。そのため、**ルールの貼り替えをアプリの公開より先に**してもらってください。

## claude.ai 版と localStorage 版の保存場所

### claude.ai 版（`window.claude.use('db')`）

| 内容 | パス |
|---|---|
| プレイヤーカード | `players/{uid}`（Firebase 版と同じ形） |
| 履歴 | `players/{uid}/sessions/{sid}` |
| 問題ごとの記録 | `data/users/{uid}/stats`（`{perQuestion}`） |
| 成績 | `data/users/{uid}/ev-{eventId}`（本人だけの領域） |

claude.ai 版には、今日のチャレンジの共有ランキング、YouTube の映像問題、報告はありません。自分のチャレンジの結果は、カードの `challenge` に入ります。

### localStorage 版

- `refdrill.v1`：`store`
  - `stats`（perQuestion）、`player`、`history`（100件まで）
  - `filters`
  - `migrated`（オンラインに移した uid）
  - 毎日学習の端末側の値：`goal`、`daily`、`chal`、`freezeNote`
    - `chal`：今日のチャレンジの結果 `{date, correct, timeSec}`。問題を出した時点で `open: true`（挑戦中）、決定の前に中断したときは `aborted: true` を付ける。どちらも、決定したら結果で上書きする
  - 画面の覚え：
    - `homeOpen`（bool）：ホームの「種目やカテゴリを選んで練習」の折りたたみを開いているか
    - `lib`（`glossary` / `cards`）：資料で最後に開いたタブ
    - `onboarded`（bool）：最初の練習の結果画面で、1日の目標を聞いたか（聞くのは1回だけ）
    - `nickAsked`（bool）：結果画面でニックネームを聞いたか。最初の練習のとき、またはニックネームが空のまま記録がある人の次の練習のときに、1回だけ聞く
- `refdrill.results.v1`：成績の配列（Firebase 版と同じ形。`id` を含む）

オンライン版でも `refdrill.v1` は使います。今日の進み具合、フィルター、画面の覚え、移行済みの印を置くためです。
