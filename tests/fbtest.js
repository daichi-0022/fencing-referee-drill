const { chromium } = require('playwright');
const { init, modules } = require('./fbfake.js');
const ui = require('./ui.js');
const OUT = __dirname + '/t';
const URL = 'file://' + require('path').resolve(__dirname, '../index.html');
const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

async function open(b, cfg, w, scheme, sdk = 'ok') {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: scheme });
  await ctx.addInitScript(init, cfg);
  await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); }); // 本物の firebase-config.js を無効化（テストを外部に出さない）
  const requested = [];
  await ctx.route('https://www.gstatic.com/firebasejs/**', route => {
    const u = route.request().url(); requested.push(u);
    const name = u.split('/').pop();
    if (sdk === 'fail' || !modules[name]) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: modules[name] });
  });
  const p = await ctx.newPage();
  p.requested = requested; p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.goto(URL); await p.waitForTimeout(500);
  return p;
}
async function playRanked(p, pick) {
  await ui.startRanked(p); await p.waitForTimeout(100);
  for (let i = 0; i < 20; i++) { const multi = await p.isVisible('#d-multi'); await p.keyboard.press(String(pick(i))); await p.waitForTimeout(25); await p.keyboard.press('Enter'); /* 選んでから決定、もう一度 Enter で次へ */ await p.keyboard.press('Enter'); await p.waitForTimeout(15); }
  await p.waitForSelector('#v-result:not([hidden])');
  await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent));
}
const hscroll = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); const w = p.viewportSize().width; ok(sw <= w, `no h-scroll ${w}px ${n} (${sw})`); };

(async () => {
  const b = await chromium.launch();

  /* 1. ユーザー1：匿名サインイン → ニックネーム入力の促し → ランク戦 */
  let p = await open(b, { config: CONFIG, uid: 'fbUserA1', state: {} }, 1280, 'light');
  ok(p.requested.length === 3 && p.requested.every(u => u.includes('/firebasejs/10.12.2/')), 'SDK modules loaded from gstatic 10.12.2 (' + p.requested.length + ')');
  ok(await p.evaluate(() => globalThis.__fb.signIns) === 1, 'anonymous sign-in called once');
  /* ニックネームは起動時には聞かず、最初の10問の結果画面で聞く（DESIGN.md 11.6） */
  ok(await p.isHidden('#r-onb') && await p.isVisible('#home-go') && /まず10問/.test(await p.textContent('#home-go')), 'first visit: no nickname dialog, home shows まず10問やってみる');
  await p.click('#home-go'); await p.waitForTimeout(80);
  for (let i = 0; i < 10; i++) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.waitForTimeout(20); }
  await p.waitForSelector('#v-result:not([hidden])');
  ok(await p.isVisible('#r-onb') && await p.isVisible('#r-goal [data-goal="10"][aria-pressed=true]') && await p.isVisible('#r-nick-in'), 'first result: asks the daily goal and the ranking name');
  await p.screenshot({ path: `${OUT}/fb-1280-light-nickprompt.png` });
  await p.fill('#r-nick-in', 'ミナミ'); await p.click('#r-nick-form button[type=submit]'); await p.waitForTimeout(300);
  ok(/保存しました/.test(await p.textContent('#r-nick-msg')) && await p.isHidden('#r-nick-form'), 'nickname saved from the result screen');
  let st = await p.evaluate(() => globalThis.__fb.dump());
  ok(st['players/fbUserA1'] && st['players/fbUserA1'].nickname === 'ミナミ', 'nickname written to players/{uid}');
  await playRanked(p, i => (i % 3) + 1);
  ok(/ランキングに登録しました/.test(await p.textContent('#r-status')), 'ranked result saved online');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
  ok(/オンラインに保存中/.test(await p.getAttribute('#h-chip', 'title')), 'header save state: online');
  ok(/別人として扱われ/.test(await p.textContent('#mp-tip')), 'mypage shows data-clearing notice');
  await p.screenshot({ path: `${OUT}/fb-1280-light-mypage.png`, fullPage: true });
  st = await p.evaluate(() => globalThis.__fb.dump());
  ok(Object.keys(st).some(k => k.startsWith('players/fbUserA1/sessions/')) && st['privateStats/fbUserA1'], 'session + privateStats written');
  ok((await p.evaluate(() => globalThis.__fb.denied)).length === 0, 'no writes rejected by rules mirror');
  ok((await p.evaluate(() => globalThis.__fb.violations)).length === 0, 'no concurrent writes to one doc');
  ok(await p.evaluate(() => globalThis.__fb.subs) === 3, 'ranking subscribed once per query (3)');
  ok(p.errs.length === 0, 'user1 console clean ' + p.errs.join(' | '));
  await p.context().close();

  /* 2. ユーザー2（390 ダーク）：ニックネームは「あとで」→ 名無しの主審で参加 */
  st['players/fbIntruder'] = { nickname: '<script>x</script>', totalAnswered: 3, totalCorrect: 2, catStats: {}, best: { score: 600, correct: 20, timeSec: 1, at: '' }, weekly: null, sessions: 1, streakDays: 1, lastPlayed: '', updatedAt: '' };
  p = await open(b, { config: CONFIG, uid: 'fbUserB2', state: st }, 390, 'dark');
  await playRanked(p, () => 1);
  await p.click('[data-nav=ranking]'); await p.waitForTimeout(300);
  let rows = await p.$$eval('#rk-list .rrow .nm', e => e.map(x => x.textContent));
  ok(rows.some(t => t.includes('ミナミ')) && rows.some(t => t.includes('名無しの主審')), 'weekly ranking shows both users: ' + rows.join(', '));
  ok(await p.$('#rk-list .rrow.me') !== null && !(await p.isHidden('#rk-me')), 'own row highlighted + pinned');
  await p.screenshot({ path: `${OUT}/fb-390-dark-ranking.png`, fullPage: true }); await hscroll(p, 'ranking');
  await p.click('[data-tab=best]'); await p.waitForTimeout(150);
  rows = await p.$$eval('#rk-list .rrow .nm', e => e.map(x => x.textContent));
  ok(rows.length === 3 && rows[0].includes('<script>') && await p.$('#rk-list script') === null, 'best tab: intruder name shown as text');
  /* 他人のドキュメントへの書き込みはルールで拒否される */
  const denied = await p.evaluate(() => globalThis.__fb.set('players/fbUserA1', { nickname: 'x' }).then(() => false, e => e.code === 'permission-denied'));
  ok(denied, 'rules mirror: writing another uid is denied');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
  await p.screenshot({ path: `${OUT}/fb-390-dark-mypage.png`, fullPage: true }); await hscroll(p, 'mypage');
  ok(p.errs.length === 0, 'user2 console clean ' + p.errs.join(' | '));
  await p.context().close();

  /* 3. 再訪（サインイン済み）では促しを出さない */
  st = (await (async () => { const q = await open(b, { config: CONFIG, uid: 'fbUserA1', state: st, signedIn: true }, 1280, 'dark'); const r = { signIns: await q.evaluate(() => globalThis.__fb.signIns), prompt: !(await q.isHidden('#nk')) }; await q.click('[data-nav=ranking]'); await q.waitForTimeout(200); await q.screenshot({ path: `${OUT}/fb-1280-dark-ranking.png`, fullPage: true }); await q.context().close(); return r; })());
  ok(st.signIns === 0 && !st.prompt, 'returning user: no new sign-in, no nickname prompt');

  /* 4. フォールバック：設定値なし / SDK 読み込み失敗 / 書き込み拒否 */
  p = await open(b, { uid: 'x' }, 390, 'light');
  ok(p.requested.length === 0, 'no config: SDK not requested');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(150);
  ok(/この端末にだけ保存中/.test(await p.getAttribute('#h-chip', 'title')), 'no config: header save state local');
  ok(p.errs.length === 0, 'no config console clean ' + p.errs.join(' | '));
  await p.context().close();

  p = await open(b, { config: CONFIG, uid: 'x' }, 1280, 'light', 'fail');
  await playRanked(p, () => 1);
  ok(/この端末に保存しました/.test(await p.textContent('#r-status')), 'SDK load failure: saved locally');
  await p.click('[data-nav=ranking]'); await p.waitForTimeout(150);
  ok(/オンラインの保存先に接続できませんでした/.test(await p.textContent('#rk-note')), 'SDK load failure: ranking note');
  await p.screenshot({ path: `${OUT}/fb-sdkfail-ranking.png` });
  ok(p.errs.length === 0, 'sdk fail console clean ' + p.errs.join(' | '));
  await p.context().close();

  p = await open(b, { config: CONFIG, uid: 'fbUserC3', state: {}, denyAll: true }, 390, 'light');
  await playRanked(p, () => 1);
  ok(/書き込みが拒否|ランキングには登録されません|閲覧のみ/.test(await p.textContent('#r-status')), 'write denied: result status');
  await p.click('[data-nav=ranking]'); await p.waitForTimeout(150);
  ok(/拒否されました/.test(await p.textContent('#rk-note')), 'write denied: ranking note');
  ok(p.errs.length === 0, 'deny console clean ' + p.errs.join(' | '));
  await p.context().close();

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
})();
