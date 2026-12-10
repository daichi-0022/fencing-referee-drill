const { chromium } = require('playwright');
const fake = require('./fake.js');
const ui = require('./ui.js');
const OUT = __dirname + '/t';
const URL = 'file://' + require('path').resolve(__dirname, '../index.html');
const names = { u_alice: 'Alice Sato', u_bob: 'Bob Tanaka', u_evil: '' };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

async function open(b, cfg, w, scheme) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: scheme });
  await ctx.addInitScript(fake, cfg);
  await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); }); // 本物の firebase-config.js を無効化（テストを外部に出さない）
  const p = await ctx.newPage();
  p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.goto(URL); await p.waitForTimeout(400);
  return p;
}
const hscroll = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); const w = p.viewportSize().width; ok(sw <= w, `no h-scroll ${w}px ${n} (${sw})`); };
async function playRanked(p, pickFn) {
  await ui.startRanked(p); await p.waitForTimeout(100);
  for (let i = 0; i < 20; i++) { const multi = await p.isVisible('#d-multi'); await p.keyboard.press(String(pickFn(i))); await p.waitForTimeout(30); await p.keyboard.press('Enter'); /* 選んでから決定、もう一度 Enter で次へ */ await p.keyboard.press('Enter'); await p.waitForTimeout(20); }
  await p.waitForSelector('#v-result:not([hidden])');
  await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent));
}
async function playPractice(p, n) {
  await p.click('[data-nav=home]'); await ui.openCustom(p);
  await p.click('#f-count label:nth-child(1)'); // 5問
  await p.click('#start');
  for (let i = 0; i < n; i++) { await p.keyboard.press('2'); await p.waitForTimeout(20); await p.keyboard.press('Enter'); await p.waitForTimeout(20); await p.keyboard.press('Enter'); await p.waitForTimeout(20); }
  await p.waitForSelector('#v-result:not([hidden])');
  await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent));
}

(async () => {
  const b = await chromium.launch();

  /* 1. Alice: db あり、ローカル旧データを移行 → ランク戦＋練習 */
  const seedLocal = { stats: { q001: { c: 1, w: 2, last: false }, q002: { c: 3, w: 0, last: true } }, filters: null };
  let p = await open(b, { mode: 'ok', uid: 'u_alice', names, seedLocal, state: {} }, 1280, 'light');
  let st = await p.evaluate(() => window.__fake.dump());
  ok(st['data/users/u_alice/stats'] && st['data/users/u_alice/stats'].perQuestion.q001.n === 3, 'migration: perQuestion moved to db');
  ok(st['players/u_alice'] && st['players/u_alice'].totalAnswered === 6, 'migration: player card created');
  const lsAfter = await p.evaluate(() => JSON.parse(localStorage.getItem('refdrill.v1')));
  ok(lsAfter.migrated && lsAfter.migrated.u_alice && !Object.keys(lsAfter.stats || {}).length, 'migration: flag set, local stats cleared');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(150);
  ok(/claude\.ai に保存中/.test(await p.getAttribute('#h-chip', 'title')), 'header save state: db');
  await p.fill('#nick', 'アリス審判'); await p.click('#nick-save'); await p.waitForTimeout(200);
  const writesBefore = await p.evaluate(() => window.__fake.writes.length);
  await ui.startRanked(p);
  for (let i = 0; i < 5; i++) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); }
  ok(await p.evaluate(() => window.__fake.writes.length) === writesBefore, 'no writes during a session');
  ok(await p.isHidden('#d-exp') || /20問を終えたあと/.test(await p.textContent('#d-exp')), 'ranked: no explanation while answering');
  await p.click('#quit'); await p.click('#cf-yes'); // ランク戦の中断は画面内で確認してから
  await playRanked(p, i => (i % 2) + 1);
  ok(/ランキングに登録しました/.test(await p.textContent('#r-status')), 'alice ranked saved to db');
  ok((await p.$$('#r-list li')).length === 20, 'ranked result lists all 20 explanations');
  await p.screenshot({ path: `${OUT}/alice-1280-light-result.png`, fullPage: true });
  await playRanked(p, () => 1);
  await playPractice(p, 5);
  st = await p.evaluate(() => window.__fake.dump());
  const sessA = Object.keys(st).filter(k => k.startsWith('players/u_alice/sessions/'));
  ok(sessA.length === 3, `alice sessions written (${sessA.length})`);
  ok(st['players/u_alice'].nickname === 'アリス審判' && st['players/u_alice'].best && st['players/u_alice'].weekly, 'alice card has nickname/best/weekly');
  ok(st['players/u_alice'].sessions === 3 && st['players/u_alice'].streakDays === 1, 'alice sessions count / streak');
  ok((await p.evaluate(() => window.__fake.violations)).length === 0, 'no concurrent writes to one doc');
  ok(await p.evaluate(() => window.__fake.subs) === 1, 'exactly one onSnapshot subscription');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/alice-1280-light-mypage.png`, fullPage: true }); await hscroll(p, 'mypage');
  ok(p.errs.length === 0, 'alice console clean ' + p.errs.join(' | '));
  await p.context().close();

  /* 2. Bob: Alice の状態＋悪意あるニックネームを含む db、390px ダーク */
  st['players/u_evil'] = { nickname: '<img src=x onerror=alert(1)>', totalAnswered: 'x', totalCorrect: 5, best: { score: '<b>9</b>', correct: 1, timeSec: 99, at: '' }, weekly: null, catStats: { '<i>': { n: 1, c: 1 } } };
  p = await open(b, { mode: 'ok', uid: 'u_bob', names, state: st }, 390, 'dark');
  await playRanked(p, () => 2);
  await p.click('[data-nav=ranking]'); await p.waitForTimeout(300);
  let rows = await p.$$eval('#rk-list .rrow .nm', e => e.map(x => x.textContent));
  ok(rows.some(t => t.includes('アリス審判')) && rows.some(t => t.includes('Bob Tanaka')), 'weekly ranking shows both users: ' + rows.join(', '));
  ok(await p.$('#rk-list .rrow.me') !== null && !(await p.isHidden('#rk-me')), 'own row highlighted + pinned bar');
  ok(await p.$('#rk-list img') === null, 'injected markup not rendered');
  await p.screenshot({ path: `${OUT}/bob-390-dark-ranking.png`, fullPage: true }); await hscroll(p, 'ranking');
  await p.click('[data-tab=best]'); await p.waitForTimeout(150);
  rows = await p.$$eval('#rk-list .rrow .nm', e => e.map(x => x.textContent));
  ok(rows.length === 3 && rows.some(t => t.includes('<img')), 'best tab incl. escaped evil name as text');
  await p.click('[data-tab=total]'); await p.waitForTimeout(150);
  await p.screenshot({ path: `${OUT}/bob-390-dark-total.png`, fullPage: true });
  await p.click('[data-tab=weekly]'); await p.waitForTimeout(150);
  await p.click('#rk-list .rrow:not(.me)'); await p.waitForTimeout(150);
  ok(!(await p.isHidden('#ov')) && /アリス/.test(await p.textContent('#ov-name')), 'player card overlay opens read-only');
  await p.screenshot({ path: `${OUT}/bob-390-dark-card.png` });
  await p.keyboard.press('Escape'); ok(await p.isHidden('#ov'), 'overlay closes with Esc');
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/bob-390-dark-mypage.png`, fullPage: true }); await hscroll(p, 'mypage');
  ok(p.errs.length === 0, 'bob console clean ' + p.errs.join(' | '));
  const st2 = await p.evaluate(() => window.__fake.dump());
  await p.context().close();

  /* 2b. Alice 1280 dark でランキング（Bob の結果が見える） */
  p = await open(b, { mode: 'ok', uid: 'u_alice', names, state: st2 }, 1280, 'dark');
  await p.click('[data-nav=ranking]'); await p.waitForTimeout(300);
  rows = await p.$$eval('#rk-list .rrow .nm', e => e.map(x => x.textContent));
  ok(rows.length >= 2, 'alice sees both in ranking');
  await p.screenshot({ path: `${OUT}/alice-1280-dark-ranking.png`, fullPage: true });
  await p.click('[data-nav=mypage]'); await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/alice-1280-dark-mypage.png`, fullPage: true });
  await p.context().close();

  /* 3. db が null（フォールバック） */
  for (const [w, sc, mode] of [[390, 'light', 'nodb'], [1280, 'dark', 'none']]) {
    p = await open(b, { mode, uid: null, names }, w, sc);
    await playRanked(p, () => 1);
    ok(/この端末に保存しました/.test(await p.textContent('#r-status')), `${mode}: saved locally`);
    await p.click('[data-nav=ranking]'); await p.waitForTimeout(150);
    ok(/共有されたページで開くと参加できます/.test(await p.textContent('#rk-note')), `${mode}: ranking fallback message`);
    await p.screenshot({ path: `${OUT}/${mode}-${w}-${sc}-ranking.png`, fullPage: true });
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
    ok(/この端末にだけ保存中/.test(await p.getAttribute('#h-chip', 'title')), `${mode}: header save state: local`);
    ok(/1\b|20/.test(await p.textContent('#mp-stats')), `${mode}: mypage stats filled`);
    await p.screenshot({ path: `${OUT}/${mode}-${w}-${sc}-mypage.png`, fullPage: true }); await hscroll(p, mode + ' mypage');
    const ls = await p.evaluate(() => JSON.parse(localStorage.getItem('refdrill.v1')));
    ok(ls.history.length === 1 && Object.keys(ls.stats).length === 20, `${mode}: localStorage has history + perQuestion`);
    ok(p.errs.length === 0, `${mode} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* 4. 書き込み拒否（can は null、set が invalid_argument） / can=false */
  for (const canWrite of [undefined, false]) {
    p = await open(b, { mode: 'refuse', uid: 'u_carol', names, state: st2, canWrite }, 390, 'light');
    await playRanked(p, () => 1);
    ok(/閲覧のみ/.test(await p.textContent('#r-status')), `refuse(can=${canWrite}): result says view-only`);
    await p.click('[data-nav=ranking]'); await p.waitForTimeout(200);
    ok(/Contributor 以上/.test(await p.textContent('#rk-note')), `refuse(can=${canWrite}): ranking note`);
    ok((await p.$$('#rk-list .rrow')).length >= 2, `refuse(can=${canWrite}): ranking still readable`);
    if (canWrite === undefined) await p.screenshot({ path: `${OUT}/refuse-390-light-ranking.png`, fullPage: true });
    ok(p.errs.length === 0, 'refuse console clean ' + p.errs.join(' | '));
    await p.context().close();
  }

  /* 5. 既存画面 */
  for (const [w, sc] of [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']]) {
    p = await open(b, { mode: 'ok', uid: 'u_bob', names, state: st2 }, w, sc);
    await p.screenshot({ path: `${OUT}/home-${w}-${sc}.png`, fullPage: true }); await hscroll(p, 'home');
    await ui.openCustom(p); await p.click('#start'); await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    ok(!(await p.isHidden('#d-exp')) && (await p.textContent('#d-exp')).length > 10, `practice shows explanation ${w}`);
    await p.screenshot({ path: `${OUT}/drill-${w}-${sc}.png`, fullPage: true }); await hscroll(p, 'drill');
    await ui.quitRun(p); await ui.goLib(p, 'glossary'); await p.fill('#g-q', 'パラ'); await p.waitForTimeout(100);
    ok((await p.$$('#g-list dt')).length > 0, `glossary search ${w}`);
    await ui.goLib(p, 'cards'); ok((await p.$$('.pc2')).length === 3, `cards ${w}`); await hscroll(p, 'cards');
    if (w === 390 && sc === 'light') await p.screenshot({ path: `${OUT}/cards-${w}.png`, fullPage: true });
    ok(p.errs.length === 0, `existing ${w} ${sc} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
})();
