# 構成（技術編）

レフェリー・ドリルの技術的な引き継ぎ資料です。ほかの資料は次のとおりです。

- データ・Firestore・ルール：[DATA.md](DATA.md)
- テスト：[TESTING.md](TESTING.md)
- 映像問題（mp4・YouTube・作問ツール）：[VIDEO.md](VIDEO.md)
- 仕様：[../SPEC.md](../SPEC.md)
- オーナー向けの初期設定：[../README.md](../README.md)
- 用語の表記：[../TERMS.md](../TERMS.md)

ビルド工程はありません。静的ファイルを GitHub Pages でそのまま公開します。

## ファイル構成

| ファイル | 役割 | 公開 |
|---|---|---|
| `index.html` | 本体アプリ。HTML・CSS・JS を1ファイルにまとめている | ○ |
| `data.js` | 問題・カテゴリー・用語集・カード表（`window.REF_DATA`）。**手で編集しない**。`build.js` が生成する | ○ |
| `build.js` | `data.js` の生成元。正解を `choices[0]` に書き、シード付きシャッフルで位置を散らす。問題 id は並び順で振るので、新しい問題は末尾に足す | 開発用 |
| `check.js` | `data.js` の検査（id の重複、カテゴリー、選択肢数、answer の範囲、コア7カテゴリーが各8問以上 など）。`node check.js` | 開発用 |
| `video-data.js` | mp4 の映像問題（`window.VIDEO_DATA`）。`tools/import-video.js` が生成する | ○ |
| `videos/` | mp4 とポスター画像 | ○ |
| `admin.html` | 映像問題の作問ツールと、報告の管理。管理者だけが使う。本体からはリンクしていない | ○ |
| `firebase-config.js` | Firebase のウェブ設定（`window.FIREBASE_CONFIG`）。公開前提の識別情報で、秘密の鍵ではない | ○ |
| `firebase-config.example.js` | 上のひな形 | ○ |
| `firestore.rules` | Firestore のセキュリティルール。オーナーがコンソールに貼り付ける（[DATA.md](DATA.md#ルールを変えたあとのオーナーの手順)） | ○ |
| `tools/import-video.js` | 映像の取り込みスクリプト（[VIDEO.md](VIDEO.md#toolsimport-videojs)） | 開発用 |
| `tests/` | Playwright のテストと、偽の Firebase・YouTube・claude（[TESTING.md](TESTING.md)） | 開発用 |
| `SPEC.md`・`TERMS.md`・`README.md` | 仕様、表記の対応表、オーナー向けの手順 | 開発用 |

`data.js`・`build.js`・`check.js` は、問題の内容の担当と一緒に編集することが多いファイルです。UI の作業では触らないのが決まりです。

## index.html の中身

`<script src="data.js">`、`<script src="video-data.js">` のあとに、本体の `<script>` が1つあります。中身はすべてブロック `{ … }` の中にあります。そのため、`const`・`let` で宣言したものは `window` からもページの外からも見えません。テストから呼ぶ関数は、`window.__rs` のように明示して出しています。`data.js` が読めなかったときは `#v-error` だけを表示します。

行番号は変わりやすいので、下の表の「目印」（コメントの見出し）で検索してください。

| 部品 | 目印・主な関数 | 内容 |
|---|---|---|
| 画面の切り替え | `const VIEWS`、`show()`、`go()`、`RENDER` | `<section id="v-◯◯">` を `hidden` で出し分ける |
| 端末の保存 | `/* ---------- local storage` | localStorage `refdrill.v1` の `store`。`PQ`（問題ごとの記録）、`P`（自分のカード）、`HIST`（履歴） |
| 保存先 adapter | `/* ---------- storage adapters`、`claudeAdapter()`、`firebaseAdapter()` | 下の「3つの保存先」を参照 |
| 書き込みキュー | `writeDoc()`、`setOnce()` | ドキュメントごとに書き込みを1本にする。新しい内容が来たら、待っている古い内容と差し替える。失敗したら1回だけ再試行する |
| カードの正規化 | `cleanPlayer()`、`nextPlayer()`、`mergePlayer()` | 他人が書いた値も表示するので、型と範囲を丸めてから使う |
| 起動 | `/* ---------- boot`、`boot()`、`ready` | adapter を選び、自分の記録を読む。初回だけ端末の記録を移行する |
| 毎日学習（計算） | `/* ---------- 毎日学習：日付・ノルマ`、`rollDay()`、`gain()`、`syncDaily()` | ノルマ、連続日数（`goalStreak`）、お休みチケット、経験値・レベル（`xpNeed(n)=50·(n−1)·n`） |
| 間隔反復 | `recordAnswers()`、`SRS_NEXT`、`dueList()` | 間違えたら1日後。正解するたびに3→7→14日後。14日後も正解なら卒業 |
| 保存（1回分） | `persist()` | セッション → カード → privateStats の順に書く |
| ホーム・フィルター | `/* ---------- home`、`/* ---------- filters` | |
| ドリル | `/* ---------- drill`、`startRun()`、`select()`/`decide()`、`answer()`、`next()`、`finish()` | モードは `practice`・`ranked`・`challenge`・`exam`。選んでから「決定」で答える |
| ピスト図 | `/* ---------- piste figure` | `diagram` を SVG で描く |
| 結果 | `/* ---------- result` | |
| ランキング | `/* ---------- ranking`、`startRanking()`、`renderRanking()`、`openCard()` | 購読は1回だけ。各行に Lv と3種目の等級（`licMini()`）を出す |
| マイページ | `/* ---------- my page`、`renderMypage()` | レベル、免許証カード（`#mp-lic`）、苦手、履歴 |
| 用語集・カード表 | `/* ---------- glossary`、`/* ---------- cards` | |
| 映像問題 | `/* ---------- 映像問題`、`fromFirestore()`、`videos()`、`openVideo()`、`saveVideoResult()` | [VIDEO.md](VIDEO.md) |
| プレーヤー | `/* ---------- プレーヤーの共通部品`、`mp4Player()`、YouTube 版 | mp4 と YouTube で同じ API（`play/pause/seek/time/dur/rate/range/destroy`） |
| 報告パネル | `/* ---------- 問題の報告`、`reportSlot()`、`canReport()` | Firebase 版のときだけ送れる（`A.report`） |
| 毎日学習（画面） | `/* ---------- 毎日学習：ホームの帯`、`renderDaily()`、`celebrate()`、`challengeQ()`、`finishChallenge()`、`renderChallengeRanking()` | ホームの4つのタイル、演出（`prefers-reduced-motion` では止める）、今日の1問、今日の復習 |
| ライセンス | `/* ---------- ライセンス制`、`GRADES`、`EXAM_XP`、`weaponXp()`、`examState()`、`renderLicense()`、`startExam()`、`examResult()` | 種目ごとの等級と昇格試験。1級・マスターは映像2問を含む |
| 成績 | `/* ---------- 成績`、`/* ---------- 入力・編集`、`renderResults()`、`openResEdit()`、`parseBout()`、`boutErr()`、`lineChart()` | 本人だけが見る大会記録。グラフは手書きの SVG |
| ナビ | `/* ---------- nav` | |

### 画面（`VIEWS`）

| view | ナビ | 内容 |
|---|---|---|
| `home` | ドリル | 毎日学習の帯（ノルマ・連続日数・今日のチャレンジ・今日の復習）、フィルター、開始ボタン、ランク戦 |
| `drill` / `result` | ドリル | 出題と結果。チャレンジと試験もこの2画面を使う |
| `video` / `vq` | 映像問題 | 一覧と出題 |
| `ranking` | ランキング | 今週・歴代・累計・今日のチャレンジ |
| `mypage` | マイページ | ニックネーム、レベル、ライセンス、苦手、履歴 |
| `results` / `resedit` | 成績 | 一覧・グラフ、入力・編集 |
| `glossary` / `cards` | 用語集 / カード表 | |
| `error` | — | `data.js` が読めないとき |

390px 幅ではナビを4列×2段にします。

## 3つの保存先

画面側は `S.A`（共通 API）だけを使います。`boot()` で次の順に選びます。

1. **claude.ai 版**：`window.claude.use('db')` が使えるとき（claude.ai の Artifact として開いたとき）
2. **Firebase 版**：`window.FIREBASE_CONFIG.projectId` があるとき。設定は `firebase-config.js` を後から読み込み、5秒で諦める。匿名認証でサインインする
3. **localStorage 版**：上のどちらでもないとき。SDK の読み込み、サインイン、自分の記録の読み込みのどれかに失敗したときもここに落ちる（`goLocal(reason)`）。このときは `S.A` を使わず、`S.mode = 'local'` になる

共通 API には次のものがあります。

- 識別：`kind`、`label`、`uid`、`canWrite`
- 読み書き：`paths.{session, player, stats}`、`set`、`loadMine`、`watch`、`names`
- 判定：`refused`、`fatal`
- 成績：`results.{list, save, del}`

Firebase 版にだけ次のものがあります。

- `challengeEntry`・`challengeEntries`（今日のチャレンジ）
- `videoQuestions`（YouTube の映像問題）
- `report`（問題の報告）

画面側はこれらがあるかを見て、ないときは表示を変えます（例：チャレンジのランキングは「オンライン版で表示されます」）。

それぞれの保存場所は [DATA.md](DATA.md#claudeai-版と-localstorage-版の保存場所) にあります。

起動時に、この端末に移行前の記録（`store.stats`・`store.history`）があれば、オンラインの記録に1回だけ合算して書き込みます。済んだ uid は `store.migrated[uid]` に残します。

## 外部の読み込み

| 読み込むもの | 場所 | 備考 |
|---|---|---|
| Google Fonts（Oswald、Noto Sans JP） | `index.html`・`admin.html` の `<link>` | |
| Firebase JS SDK **10.12.2**（ESM） | `https://www.gstatic.com/firebasejs/10.12.2/firebase-{app,auth,firestore}.js` | `index.html` は `FB_VER`、`admin.html` は `FB()` の中に書いてある。上げるときは両方を変えて、テストの偽モジュールで足りない関数がないか確かめる |
| YouTube IFrame API | `https://www.youtube.com/iframe_api` | YouTube の映像問題を開いたときだけ読む。サムネイルは `https://i.ytimg.com/vi/<id>/hqdefault.jpg` |

これ以外のスクリプト、CDN、解析タグは読み込みません。

## 守っている制約

- **エスケープ**：利用者や他人が入れた文字列（ニックネーム、報告、成績、映像問題の文言など）は、必ず `esc()` を通してから `innerHTML` に入れる。他人のカードは `cleanPlayer()` で型・範囲・制御文字（双方向制御を含む）を丸めてから使う
- **ダイアログを使わない**：`alert`・`confirm`・`prompt` は使わない。削除などの確認は画面の中で出す
- **書き込みは区切りでだけ行う**：1問ごとには書かない。途中の進み具合は localStorage に置く。書くのは次の区切りだけで、`writeDoc()` で同じドキュメントへの書き込みは1本にまとめる
  - ドリルを終えたとき、または中断したとき
  - 今日のチャレンジ、昇格試験、映像問題の答え合わせを終えたとき
  - ニックネームや成績の「保存」、報告の「送信」を押したとき
- **localStorage は必ず try/catch で包む**：使えないブラウザでも動くようにする
- **FencingTimeLive（FTL）には一切アクセスしない**：取り込みも実装しない。規約でスクレイピングが禁止されているため。成績画面では、利用者が入れた https の URL を `<a target="_blank" rel="noopener noreferrer">` で出すだけにする
- **成績は本人だけ**：ランキング、公開のプレイヤーカード、`players` には一切入れない
- **ライセンスの注記**：「アプリ内の認定です。公式の審判資格ではありません」を、免許証カード、試験の画面、結果の画面に必ず出す
- **表記**：用語は [TERMS.md](../TERMS.md) の表記にそろえる
- **テーマ**：ライト・ダーク両方に対応する。色は `:root` の CSS 変数に `light-dark()` で定義している（`color-scheme: light dark`。`<html data-theme=light|dark>` で固定もできる）。390px 幅で横にはみ出さないようにする（意図して横にスクロールさせる表は `.scroll` で包む）
