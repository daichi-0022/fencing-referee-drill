# テスト（技術編）

`tests/` のテストの資料です。全体の構成は [ARCHITECTURE.md](ARCHITECTURE.md)、ルールの考え方は [DATA.md](DATA.md) にあります。

**テストは本物の Firebase・YouTube・claude.ai には一切つなぎません。** SDK と API は `page.route` で偽物に差し替え、偽の状態は `addInitScript` でページに入れます。

## スクリプトの一覧

| スクリプト | 確かめていること | 目安の時間 |
|---|---|---|
| `test.js` | claude.ai 版（偽の `window.claude`）：端末の記録の移行、ランク戦の保存、セッション中は書かないこと、ランキング、マイページ、ニックネーム | __T_test__ |
| `fbtest.js` | Firebase 版：SDK 10.12.2 の読み込み、匿名サインインが1回だけであること、ニックネームの初回入力、ランク戦の保存、ランキング（3つの並べ替えの購読）、失敗したときの端末保存への切り替え | __T_fbtest__ |
| `decidetest.js` | 「選んでから決定」方式（練習・ランク戦・解き直し、390/1280 × ライト/ダーク） | __T_decidetest__ |
| `multitest.js` | 複数選択、8択・3択、`source` 付きの問題、図のない問題、模擬試験のフィルター。テスト用の問題を `REF_DATA` に注入する（`data.js` は変えない） | __T_multitest__ |
| `videotest.js` | 映像問題（mp4）：一覧 → 再生 → 回答 → 採点 → 記録。3つの保存先 | __T_videotest__ |
| `admintest.js` | 作問ツール `admin.html`（ログイン、管理者でない人、4手順、自動保存、公開）と、本体の YouTube 映像問題（偽の YouTube） | __T_admintest__ |
| `reporttest.js` | 「この問題を報告」：本体で送る → 作問ツールの報告タブに出る → 状態とメモを変える。送信の失敗、未ログインや他人の uid では送れないこと | __T_reporttest__ |
| `dailytest.js` | 毎日学習（ノルマ、連続日数、お休みチケット、レベルアップ、日付の切り替え、今日のチャレンジ、間隔反復）と、ライセンス（3級の合否、受験停止と翌日の再受験、1級の「準備中」、映像を含む1級の判定、飛び級の拒否）。偽の時計を使う | __T_dailytest__ |
| `resultstest.js` | 成績：素早い入力の解釈、矛盾チェック、保存、編集、削除、グラフ、相手別とシーズン別の集計、FTL のリンク、関連ドリル、他人が読めないこと、claude.ai 版とローカル版、390/1280 | __T_resultstest__ |
| `qa2.js` | 独立 QA：全画面のはみ出しと切れ（390/1280 × ライト/ダーク）、日付と週の境目、XSS や異常値の入ったカード。`ONLY=A|B|C` で一部だけ実行できる。画面写真は `tests/qa2/` に出す | __T_qa2__ |
| `rulestest.js` | `firestore.rules` をエミュレータで確かめる（下の「ルールのテスト」） | __T_rules__ |
| `authortest.js` | リポジトリの外にある旧作問ツールと `tools/import-video.js`。ツールと試験用の動画が手元にあるときだけ動く（`AUTHOR_URL`、`CLIP`）。ffmpeg が必要 | 通常は回さない |

偽物を作るファイルは次の3つです。

| ファイル | 内容 |
|---|---|
| `fake.js` | 偽の `window.claude.use('db'/'user')` |
| `fbfake.js` | 偽の Firebase SDK（ESM）と、ルールを写したもの |
| `ytfake.js` | 偽の YouTube IFrame API |

画面写真は `tests/t/` に出ます（`tests/t/` と `tests/qa2/` は `.gitignore` 済みです）。

## 実行方法

Node.js（22 で確認）と Playwright（Chromium）が必要です。リポジトリには `package.json` がないので、グローバルに入れた Playwright を使います。

```
npm i -g playwright && npx playwright install chromium
cd tests
NODE_PATH=$(npm root -g) node dailytest.js     # 1本だけ
```

結果は1行ずつ `PASS …`／`FAIL …` で出て、最後に `ALL PASSED` か `N FAILED` が出ます。失敗があると終了コードは1です。

`qa2.js` だけは Playwright を `/opt/node-tools/node_modules/playwright` から読みます。別の環境では、その行を `require('playwright')` に直すか、同じ場所に入れてください。

全部を順に回すと、ルールのテストを除いて __T_total__ ほどかかります。UI を変えたら、最低限、変えた画面のテストと `qa2.js` を回してください。

## 偽の Firebase（fbfake.js）

```js
const fb = require('./fbfake.js');
await ctx.addInitScript(fb.init, { config: CONFIG, uid: 'u1', state: { 'players/u1': {...} }, signedIn: true });
await ctx.route('https://www.gstatic.com/firebasejs/**', r => {
  const n = r.request().url().split('/').pop();
  r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] });
});
```

- ページの中では `globalThis.__fb` に状態が入ります。
  - `dump()`：全ドキュメント
  - `writes`：書けたパス
  - `denied`：拒否されたパス
  - `violations`：同じドキュメントへの同時書き込み
- 書き込みは `check()` で、`firestore.rules` と同じ条件を検査します。たとえば `validPlayer`・`licStep`・`validResult`・`nearNow` は、ルールの関数を JS に写したものです。**ルールを変えたら、ここも合わせて変えてください。** 本物との差は `rulestest.js` で確かめます。
- 設定でできること
  - `signedIn` / `googleSignedIn` + `google: {uid, name}`：ログイン状態
  - `popupFails`：ポップアップの失敗
  - `denyAll`：すべて拒否
  - `failReports`：報告の送信を通信エラーにする（これだけは実行中に `globalThis.__fb.failReports = true` で切り替える）
- 状態はページごとのメモリにあります。再読み込みすると初期の `state` に戻ります。保存したものを読み直すテストでは、`dump()` の結果を `state` に渡して新しいコンテキストを開いてください（`resultstest.js` の例）。

## 偽の YouTube（ytfake.js）

```js
const yt = require('./ytfake.js');
await ctx.addInitScript(yt.init, { speed: 6, durations: { VIDEOID00001: 12 }, errors: { VIDEOID00002: 101 } });
await ctx.route('https://www.youtube.com/iframe_api', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: yt.source }));
await ctx.route('https://i.ytimg.com/**', r => r.fulfill({ status: 404, body: '' }));
```

`window.__yt` には次のものが入ります。

- `calls`：呼ばれた操作
- `speed`：時間の進み方の倍率
- `errors`：動画 id ごとのエラー番号（100・101・150 は「再生できません」の表示になる）
- `durations`：動画 id ごとの長さ
- `players`、`loads`

## 偽の claude（fake.js）

```js
await ctx.addInitScript(fake, { mode: 'ok', uid: 'u_alice', names: { u_alice: 'アリス' }, state: {} });
```

- `mode` の値
  - `ok`：通常
  - `nodb`：db が使えない
  - `none`：`window.claude` がない（localStorage 版になる）
- ほかの設定：`canWrite`、`seedLocal`（`refdrill.v1` の初期値）
- `data/users/<uid>/…` は本人にしか見えません。状態は `window.__fake.dump()` で見られます。
- 本物の `firebase-config.js` を読まないように、`window.FIREBASE_CONFIG` を `undefined` に固定する initScript も一緒に入れます（`test.js` の `open()` を参照）。

## 偽の時計

日付が関わるテスト（毎日学習・ライセンス・成績）では、Playwright の時計を止めます。

```js
await p.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
await p.goto(URL);
// 翌日に進めるとき
await p.clock.setFixedTime(new Date('2026-12-11T10:00:00')); await p.reload();
```

`fbfake.js` の `nearNow()` も、ページの時計を基準に±数日を判定します。`dailytest.js` の `open(b, { day })` が使い方の例です。

## ルールのテスト（エミュレータ）

`rulestest.js` は、Firestore エミュレータに `firestore.rules` を読ませて、許可と拒否を確かめます。全部で161件あり、映像問題、報告、プレイヤーカード（一番重いカードを含む）、チャレンジ、ライセンス、成績を含みます。

準備（一度だけ）：

1. **Java 11 以上**を入れる（エミュレータは Java で動く。21 で確認）。例：`apt-get install -y openjdk-21-jre-headless`
2. リポジトリの外に作業用のフォルダを作って、ツールを入れる

   ```
   mkdir emu && cd emu && npm init -y
   npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10.12.2
   ```

3. 同じフォルダに `firebase.json` を置く。`rules` には、リポジトリの `firestore.rules` の絶対パスを入れる

   ```json
   {"firestore":{"rules":"/path/to/fencing-referee-drill/firestore.rules"},"emulators":{"firestore":{"port":8080},"ui":{"enabled":false}}}
   ```

実行：

```
cd emu
NODE_PATH=$PWD/node_modules npx firebase emulators:exec --only firestore --project demo-referee "node /path/to/fencing-referee-drill/tests/rulestest.js"
```

- 初回はエミュレータの jar を取りにいきます。
- プロジェクト名を `demo-` で始めると、本物のプロジェクトには一切つながりません。
- 時間はエミュレータの起動を含めて __T_rules__ ほどです。
- 「CLI MOTD を取得できない」という警告は無視して構いません。

## qa2 の既知の指摘（6件）

`qa2.js` の最後に `DONE problems 6` と出ますが、これは**意図した表示**です。

```
[C-390-light total]    overflow: clip SPAN.nmt … "ああああ…"
[C-390-light card u_x1] …   [C-390-light card u_x4] …
[C-390-dark total] …   [C-390-dark card u_x1] …   [C-390-dark card u_x4] …
```

C（安全性）では、200字のニックネームという異常値（`players/u_x4`）をわざと入れます。表示は20字に丸めますが、390px 幅では20字でもランキングの名前の欄に入りきりません。そこで、名前（`.nmt`）を `text-overflow: ellipsis` で「…」にしています。qa2 は「中身が要素より広い」ものをすべて報告するため、この意図した省略が、ライト・ダーク × 画面（累計のランキング、u_x1 と u_x4 のカードを開いたとき）で6件出ます。Lv と等級（`.nmx`）は省略せずに表示されます。

これ以外の指摘が出たら、本当のはみ出しとして直してください。
