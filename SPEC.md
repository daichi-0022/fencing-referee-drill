# フェンシング審判学習アプリ「Referee Drill」仕様書（ディレクター作成）

## 目的
フェンシング（フルーレ／エペ／サーブル）の審判を目指す人が、FIE規則に基づく
判定・ジェスチャー・反則と罰則を、クイズ形式で繰り返し学べる単一ページWebアプリ。
言語：日本語（用語は日本語＋仏語/英語併記。例：「アタック（attaque）」）。

## ファイル構成（リポジトリ直下）
- index.html … UI一式（HTML/CSS/JS インライン）。<script src="data.js"></script> を本体スクリプトより前で読み込む
- data.js     … 学習コンテンツ。window.REF_DATA = {...} を定義するだけ
- SPEC.md     … 本書

## data.js スキーマ（両担当はこれを厳守）
window.REF_DATA = {
  categories: [ { id: "row", name: "優先権（ラインとアタック）", weapon: "foil|sabre|epee|all", desc: "..." } ],
  // 現在の id：row-foil, row-sabre, epee, target, penalties, bout, commands, equipment（用具と検査）, video（ビデオ判定）
  questions: [
    {
      id: "q001",                 // 一意
      category: "row",           // categories[].id
      weapon: "foil",            // foil | epee | sabre | all
      level: 1,                  // 1=初級 2=中級 3=上級
      type: "choice",            // choice（択一）| call（判定：誰にポイントか）| multi（全て選べ）
      scenario: "状況説明文（審判が見る場面を具体的に）",
      choices: ["左に1点", "右に1点", "両者無効（ノンヴァラブル）", "やり直し（ポイントなし）"],
      answer: 0,                 // 正解choicesのindex（multi は index の配列。例 [0,3,4]）。choices は2〜8個
      explanation: "なぜその判定か。規則の考え方を2〜4文で",
      rule: "t.xx 等の規則番号（分かる場合のみ。不確かなら空文字）",
      diagram: null | { left: "attack|parry|riposte|counter|line|remise|none", right: "同左", hitLeft: true, hitRight: true },
      source: "模擬試験"          // 任意。模擬試験の問題だけに付く（値はこの1種類のみ）。既存問題には無い
    }
  ],
  glossary: [ { term: "アタック", fr: "attaque", desc: "..." } ],
  penalties: [ { card: "yellow|red|black", examples: ["..."], effect: "..." } ]
}

## コンテンツ要件
- 問題 60問以上：優先権(フルーレ/サーブル)、エペの同時突き、有効面、反則と罰則(カード)、
  試合運営(時間・ライン外・ハルト)、審判の号令とジェスチャー、の各カテゴリに最低8問
- 用語集 30語以上、カード表（黄/赤/黒）を FIE 規則準拠で
- 正確性最優先。自信のない規則番号は空文字にする

## UI要件
- 画面：ホーム（カテゴリ・武器・レベル選択、進捗）／ドリル（1問ずつ、即時フィードバック＋解説）／
  結果（正答率、間違えた問題の復習）／用語集（検索）／カード表
- 「ピスト（試合場）」を上から見た SVG 図を問題カードに描き、diagram があれば左右の選手の動作と
  ヒットランプ（左=赤、右=緑：実機の表示色）を表示する
- 苦手問題の記録・進捗は localStorage（try/catch で囲み、無くても動作）
- 幅 400px でも横スクロールなし。ライト/ダークテーマ両対応。外部画像なし

## マイページ／ランキング（claude.ai の db・user 機能）
公開時の宣言：
`capabilities: { db: { rules: [ {path:"players",read:"view",write:"owner"}, {path:"players/{self}",read:"view",write:"interact"} ] }, user: { scopes:["profile"] } }`

### db のパス
- `players/<uid>`（全員が読める／本人だけ書ける公開プレイヤーカード）
  `{nickname, totalAnswered, totalCorrect, catStats:{<cat>:{n,c}}, best:{score,correct,timeSec,at}, weekly:{week:"YYYY-Www",score,correct,timeSec,at}, sessions, streakDays, lastPlayed:"YYYY-MM-DD", updatedAt}`
- `players/<uid>/sessions/<sid>`：`{at, mode:"practice"|"ranked", weapon, cats, level, total, correct, score, timeSec}`
- `data/users/<uid>/stats`（本人のみ）：`{perQuestion:{<qid>:{n,c,last}}}`。苦手 = last が false

### ランク戦
- 全武器・全カテゴリからランダムに20問。得点は 初級10／中級20／上級30。同点は timeSec の短い方が上位
- 回答中は正誤・解説を出さず、終了後に全問の解説を表示。中断したランク戦は記録しない
- ランキングに載るのはランク戦だけ（練習も累計・カテゴリ統計・履歴には反映）

### 書き込み・読み込みの決まり
- ゲームのデータを書くのはセッション終了時だけ（セッション → プレイヤーカード → stats の順）。例外は、ニックネームの「保存」を押したときと、初回の移行
- 同じドキュメントへの書き込みは同時に1つまで（ドキュメント単位の書き込みキュー）。unavailable のときは1回だけ再試行
- 起動時の読み込み（stats・カード・直近100件のセッション）は10秒でタイムアウトし、その場合はこの端末に保存する
- ランキングは `players` コレクションを起動時に1回だけ onSnapshot で購読し、タブの切替や並べ替えは画面側で行う
- 他人のデータは数値を検証し、文字列はエスケープまたは textContent で表示する

### フォールバック
- db が null（file://、未ログインなど）のときは localStorage（`refdrill.v1`）に保存する。マイページには「この端末にだけ保存中」、ランキングには「共有されたページで開くと参加できます」と表示
- db を初めて使えたときは、localStorage の記録を一度だけ db に移行する（uid ごとのフラグで管理）
- `can("data.write")` が false のとき、または書き込みが invalid_argument で拒否されたときは、ランキングを閲覧のみにして「参加するには共有権限（Contributor 以上）が必要です」と表示する。記録はこの端末に保存する

## 保存先 adapter（GitHub Pages ＋ Firebase 版）
- 起動時に保存先を次の順で選ぶ：claude.use("db") → window.FIREBASE_CONFIG（無ければ firebase-config.js を読み込む）→ localStorage
- 画面側は adapter の共通APIだけを使う：paths.session/player/stats、set、loadMine、watch、names、refused、fatal
- Firebase 版の構成
  - SDK は gstatic の ESM 10.12.2 を動的 import する
  - 認証は signInAnonymously
  - パスは players/{uid}、players/{uid}/sessions/{sid}、privateStats/{uid}
  - ランキングは weekly.score・best.score・totalCorrect の3項目それぞれに orderBy と limit(100) をかけ、各クエリを1回だけ購読する
  - 表示名はニックネームのみ。未設定は「名無しの主審」とし、初回に入力を促す
- セキュリティルールは firestore.rules、初期設定の手順は README.md

## 模擬試験（source 付きの問題）と複数選択
- `source`（値は "模擬試験"）がある問題は、問題カードに「模擬試験」のバッジを出す。ホームのフィルタに「模擬試験のみ」のチェックを置く（該当する問題が無いときは出さない）
- `type:"multi"`（answer は index の配列）
  - 選択肢をトグルで選び、「回答する」で確定する。正解は完全一致のときだけ
  - 回答後は、各選択肢に「正解・選択」「正解（選び漏れ）」「誤り（選択）」を色分けして表示する
  - キーボードは数字でトグル、Enter で確定、もう一度 Enter で次へ
- 選択肢は2〜8個に対応し、数字キーは 1〜8 を使う。選択肢が奇数なら1列、5個以上なら行の高さを詰めて表示する
- diagram が null の問題は、ピスト図を表示器と細いピストだけの簡易表示（高さ104px）にして、問題文を上に寄せる
- ランク戦は全問から20問を出題し、multi も含む。得点は level の重み（10/20/30）のままで、上限は20問・600点

## 映像問題（video-data.js）
- `video-data.js`（`window.VIDEO_DATA`）は `tools/import-video.js` で作る。動画は `videos/<id>.mp4`、ポスターは `videos/<id>.jpg`。無いときや空のときは「準備中」と表示する
- 一覧には、ポスター・タイトル・種目・自分の最高点を出す。一覧では動画を読み込まない。問題の画面の動画は `preload="metadata"`
- 1問の流れは video-proto と同じ
  - 本番モードは in〜out を等速で1回だけ再生する。練習モードは速度・コマ送り・もう一度見る
  - 見終わると表示灯が出て、得点（50点）・フレーズ（30点）・違反（20点）を3段階で回答する
  - 答え合わせのあとは、印（marks が空なら出さない）へのジャンプとスロー再生が使える
- 自分の記録は perQuestion のキー `v:<id>` に `{n: 回数, c: 満点の回数, last: 最後の点数, b: 最高点}` で入れる（保存先は claude.ai の data/users/<uid>/stats、Firebase の privateStats/<uid>、または localStorage）。ランキングには入れず、ドリルの進捗にも数えない

## YouTube の映像問題と作問ツール（admin.html）
- 作問ツール `admin.html` は Firebase の Google ログインで使う。名前付きのアプリ（'admin'）を使い、本体アプリの匿名ログインとは分ける
  - ログインは signInWithPopup で、失敗したら signInWithRedirect に切り替える
  - 管理者かどうかは `admins/<uid>` があるかで決める。管理者でない人には uid を表示して案内する
- 問題は Firestore の `videoQuestions/{id}` に入れる。フィールド：youtubeId, in, out, fps, weapon, lamps, answer{point, phrase, card}, marks, title, explanation, rule, consent, status('draft'|'published'), createdBy, createdAt, updatedAt
  - answer.card は文字列（'none' / 'yellow-left' など。未選択は null）
  - marks は「秒<TAB>ラベル<改行>」を並べた1つの文字列。ルールは要素ごとの検査が評価回数の上限（1000）に届くため、正規表現1回で検証する
- 下書きでは未入力（null・空）を許す。公開には YouTube の ID、in < out、得点・フレーズ・違反、解説、同意がそろっていることが必要（クライアントとルールの両方で確かめる）
- 作問ツールは ①動画と種目 → ②範囲と印 → ③正解と解説 → ④確認と公開 の4段。入力は約3秒ごとに自動保存する
- 本体アプリは、Firebase で動いているときだけ `videoQuestions` の公開分（where status == 'published'）を読み、video-data.js の mp4 と一緒に並べる
  - プレーヤーは mp4 と YouTube で共通の部品にしている
  - YouTube の IFrame API は、YouTube の問題を開いたときだけ読み込む
  - YouTube のエラー（100 / 101 / 150 など）のときは「この映像は再生できません」と表示し、表示灯と回答は使えるようにする
- ルールのテストは `tests/rulestest.js`（Firestore エミュレータで `npx firebase emulators:exec --only firestore "node tests/rulestest.js"`）

## 文章問題の回答方法（選んでから決定）
- 択一も複数選択も、選択肢を押すと「選んだ状態」になるだけで、「決定」ボタンで判定する。択一は決定前なら選び直せ、複数選択はトグルで選ぶ。未選択では決定できない
- 練習・ランク戦・間違えた問題の解き直しで共通。ランク戦では決定後も正誤を出さず、選んだ番号だけを表示する
- キーボード：数字キーで選択（択一は選び直し、複数はトグル）、Enter の1回目で決定、2回目で次へ
- 決定ボタンは選択肢の直下に置く。スマホ（560px 以下）では幅いっぱい・高さ52px にし、画面の下端に sticky にして、選択肢が長くても親指で押せるようにする

## 問題の報告（reports）
- 本体アプリの「この問題を報告」：文章問題は答え合わせのあとの解説の下、ランク戦は結果画面の各問、映像問題は答え合わせのあと
- 種類は answer（答えが違う）／explanation（解説が違う・わかりにくい）／wording（問題文・選択肢がおかしい）／typo（誤字・表記）／video（映像の不具合。映像問題だけ）／other（その他）。コメントは任意で500字まで
- Firestore の `reports/{自動ID}` に {qid, qtype, kind, comment, mode, picked, nickname, uid, createdAt, status:'open'} を addDoc で送る
  - 送信後はその画面にいる間「報告済み」と表示する
  - 失敗したときは入力を残し、もう一度送れる
  - Firebase で動いていないとき（claude.ai 版・localStorage 版）は「オンライン版でのみ送れます」と表示する
- ルール：作成はログイン済み（匿名を含む）の本人だけで、hasOnly・型・長さを検証する。読み取り・更新・削除は管理者だけで、更新で変えてよいのは status（open／done／wontfix）と note（500字以下）だけ
- 作問ツール admin.html の「報告」タブ
  - 未対応件数をバッジで出し、一覧は新しい順。初期表示は未対応だけで、「すべて」に切り替えられる
  - 問題文の冒頭30字は data.js・video-data.js・videoQuestions から引く。報告の文字列は必ずエスケープして表示する

## 毎日学習（第1段階）
- 今日のノルマ：1日の目標は5／10／20問（初期値10問）。日付の切り替えは端末の現地時刻の0時。文章問題・映像問題・チャレンジ・試験の回答を1問ずつ数え、途中経過は localStorage にも持つ。カードへの書き込みはセッションの終わり（映像問題は答え合わせ、チャレンジは決定のとき）にまとめる
- 連続日数：ノルマを達成した日で数える（goalStreak。streakDays も同じ値）。7日連続ごとにお休みチケットを1枚（最大2枚）。ノルマを達成できなかった日はチケットで埋め、足りなければ連続が途切れる
- 今日の1問チャレンジ：日付から決まる1問（複数選択を除く全問から、全員同じ）。1日1回。`challenges/{日付}/entries/{uid}` に {correct, timeSec, nickname, at}。結果に「正解率◯%（今日の挑戦者◯人中）」、ランキングに「今日のチャレンジ」タブ（正解者を速い順）
- 間隔反復：間違えた問題は perQuestion に due（日付）と iv（1／3／7／14日）を持つ。間違えたら1日後、正解するたびに 3日後 → 7日後 → 14日後、14日後も正解なら卒業。ホームに「今日の復習 ◯問」
- 経験値：正解 +10、不正解 +2、ノルマ達成 +20、チャレンジ正解 +30、ランク戦は得点の1/10。Lv n に必要な累計経験値は 50·(n−1)·n（Lv2=100、Lv3=300）。表示は「Lv n」だけ（称号は使わない）
- ホームの最上部に「今日のノルマ（リング）」「連続日数」「今日のチャレンジ」「今日の復習」の帯（390px で2×2、PC で横1列）。ノルマ達成・レベルアップ・昇格は画面内で控えめに演出し、prefers-reduced-motion では動かさない

## ライセンス制
- 種目（フルーレ／エペ／サーブル）ごとに等級 g：0=仮免許、1=3級、2=2級、3=1級、4=マスター。公開プレイヤーカードの `license: {foil:{g, at, xpBase}, …}` と `examLock: {foil: 日付, …}`
- 受験の条件：その種目の経験値（weapon がその種目か all の文章問題で、正解10・不正解2。privateStats の問題ごとの記録から計算）が、前回の昇格時（xpBase）から 3級200・2級500・1級1000・マスター2000 増えていること
- 試験：その種目の問題から10問。途中では正誤を出さない。8問以上正解で合格。1級・マスターは文章8問＋その種目の映像問題2問（得点・フレーズ・違反がすべて合って正解）で、文章7問以上かつ映像1問以上で合格。公開済み映像問題が10問に満たない間は「準備中（映像問題がそろうと解禁）」とし、足りない数を表示する
- 不合格のときは examLock にその日の日付を入れ、翌日まで受けられない
- マイページに免許証のようなカード（氏名、ライセンス番号 RD-<年>-<uid から作る6桁>、3種目の等級（星）、総合 Lv、交付日、更新日）。ランキングの各行にも3種目の等級を小さく表示する
- 「アプリ内の認定です。公式の審判資格ではありません」を、カード・試験の画面・結果に必ず表示する
- ルール：g は0〜4、前の値 +1 まで（飛び級を拒否）。日付は形式を確かめる

## 成績記録
- ナビに「成績」。選手が手入力するだけ。FencingTimeLive へのアクセスや取り込みは実装しない（規約で禁止）。FTL の URL は https:// のものだけをリンクとして保存し、`<a target="_blank" rel="noopener noreferrer">` で開く
- 成績は本人だけが見る。ランキング・公開プレイヤーカードには出さない
- 入力：大会名（60字）、日付、種目、カテゴリー（一般／大学／高校／中学／小学／ベテラン／その他）、個人／団体、最終順位、参加人数、FTL の URL（任意）、メモ（1000字）。プール戦（勝敗・自分の得点・相手の得点・相手の名前30字）とトーナメント（256〜決勝のラウンド付き）はそれぞれ30試合まで
- 素早い入力：「V5-3 山田」「D2-5」「5-3」（勝敗は得点から）。全角も可。複数はスペースか読点で区切る。読み取れない部分は入力欄に残して知らせる。各試合は V/D の切り替えと得点の ＋／− で直せる
- 整合チェック：V なのに相手の得点が多い、D なのに自分の得点が多い、同点、0〜45 の範囲外、順位＞参加人数、https 以外の URL は保存できない（理由を一覧で表示）
- 保存は「保存」ボタンを押したときだけ。削除は画面内の確認（ダイアログは使わない）
- 表示：自己ベスト、大会数、プール勝率、インデックス（得点−失点）、プールの平均得点、1点差の勝率、「上位◯%」の推移（SVG、上ほど良い）、プール勝率・インデックス・平均得点の推移、最近の大会、相手別の通算（名前の空白・全角半角を無視してまとめる）、種目別・シーズン別（8月〜翌年7月）。記録がないときは入力を促す
- メモに「判定・優先権」「カード・違反」「有効面」「号令」「ビデオ」「時間・ライン」などがあると、関連するカテゴリーのドリル（10問）を始めるボタンを出す
- 保存先：Firebase は `results/{uid}/events/{eventId}`（プール戦・トーナメントは `V\t5\t3\t名前\n` 形式の文字列。ルールの正規表現で30行まで検証）。claude.ai は `data/users/<uid>/ev-<id>`、ローカルは localStorage `refdrill.results.v1`
