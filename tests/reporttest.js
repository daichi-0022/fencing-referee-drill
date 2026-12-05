// 「この問題を報告」のテスト：本体で送信 → 作問ツールの報告タブで表示 → 状態の更新（偽の Firebase）
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const fb = require('./fbfake.js');
const yt = require('./ytfake.js');
const fake = require('./fake.js');
const ROOT = path.resolve(__dirname, '..');
const INDEX = 'file://' + path.join(ROOT, 'index.html'), ADMIN = 'file://' + path.join(ROOT, 'admin.html');
const OUT = path.join(__dirname, 't'); fs.mkdirSync(OUT, { recursive: true });
const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
const EVIL = '<img src=x onerror="window.__xss=1">正しくは t.84 です';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

async function open(b, url, w, sc, fbcfg, extraInit) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  if (fbcfg) {
    await ctx.addInitScript(fb.init, fbcfg);
    await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  } else await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); });
  if (extraInit) await extraInit(ctx);
  await ctx.addInitScript(yt.init, { speed: 4 });
  await ctx.route('https://www.youtube.com/iframe_api', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: yt.source }));
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.goto(url); await p.waitForTimeout(500);
  return p;
}
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= p.viewportSize().width, `no h-scroll ${p.viewportSize().width} ${n} (${sw})`); };
const reports = async p => Object.entries(await p.evaluate(() => globalThis.__fb.dump())).filter(([k]) => k.startsWith('reports/')).map(([k, v]) => ({ id: k.split('/')[1], ...v }));
async function sendReport(p, slot, kind, comment) {
  await p.click(`${slot} [data-rp=open]`);
  ok(await p.isDisabled(`${slot} [data-rp=send]`), 'send disabled until a kind is chosen');
  await p.click(`${slot} [data-rpk=${kind}]`);
  if (comment != null) await p.fill(`${slot} textarea`, comment);
  await p.click(`${slot} [data-rp=send]`);
  await p.waitForFunction(s => /送信しました|送信できませんでした/.test(document.querySelector(s).textContent), slot, { timeout: 5000 });
}

(async () => {
  const b = await chromium.launch();
  let state = { 'admins/gAdmin': {}, 'players/anonA': { nickname: '見習い主審', totalAnswered: 0, totalCorrect: 0, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 0, lastPlayed: '', updatedAt: '' } };
  for (const [w, sc] of [[390, 'light'], [1280, 'dark'], [1280, 'light'], [390, 'dark']]) {
    const tag = `${w}-${sc}`;
    /* ---- 本体：練習で答え合わせのあとに報告 ---- */
    let p = await open(b, INDEX, w, sc, { config: CONFIG, uid: 'anonA', state, signedIn: true });
    if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
    await p.check('input[name=count][value="5"]', { force: true }); await p.click('#start'); await p.waitForTimeout(100);
    ok(await p.isHidden('#d-fb'), `${tag} no report button before answering`);
    await p.keyboard.press('2'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    ok(!(await p.isHidden('#d-report [data-rp=open]')), `${tag} practice: report button under the explanation`);
    const qid = await p.evaluate(() => null);
    await p.click('#d-report [data-rp=open]');
    const kinds = await p.$$eval('#d-report [data-rpk]', x => x.map(e => e.dataset.rpk));
    ok(kinds.join(',') === 'answer,explanation,wording,typo,other', `${tag} text question kinds (no 映像の不具合)`);
    ok(await p.getAttribute('#d-report textarea', 'placeholder') === '正しい答えや根拠の条文が分かれば書いてください' && await p.getAttribute('#d-report textarea', 'maxlength') === '500', `${tag} comment placeholder / 500 chars`);
    await p.keyboard.press('3'); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
    ok(!(await p.isHidden('#d-report .rpform')), `${tag} keys inside the form do not move the drill`);
    await p.click('#d-report [data-rp=cancel]');
    /* 送信失敗 → 入力が残って再送できる */
    await p.evaluate(() => { globalThis.__fb.failReports = true; });
    await sendReport(p, '#d-report', 'answer', EVIL);
    ok(/送信できませんでした/.test(await p.textContent('#d-report')) && await p.inputValue('#d-report textarea') === EVIL && await p.getAttribute('#d-report [data-rpk=answer]', 'aria-pressed') === 'true', `${tag} failed send keeps input`);
    await p.evaluate(() => { globalThis.__fb.failReports = false; });
    await p.click('#d-report [data-rp=send]');
    await p.waitForFunction(() => /送信しました/.test(document.getElementById('d-report').textContent), null, { timeout: 5000 });
    ok(/ありがとうございます/.test(await p.textContent('#d-report')) && /報告済み/.test(await p.textContent('#d-report')), `${tag} resend succeeds → thanks + 報告済み`);
    let rs = await reports(p);
    const r1 = rs.find(r => r.comment === EVIL);
    ok(r1 && r1.qtype === 'text' && r1.kind === 'answer' && r1.mode === 'practice' && r1.uid === 'anonA' && r1.status === 'open' && r1.nickname === '見習い主審' && /^2：/.test(r1.picked) && !isNaN(Date.parse(r1.createdAt)), `${tag} report doc fields ` + JSON.stringify(r1 && { ...r1, comment: '…' }));
    await p.screenshot({ path: `${OUT}/report-${tag}-practice.png`, fullPage: true }); await hs(p, 'practice');
    /* 残りを解いて、間違えた問題の解き直しでも報告できる */
    while (await p.isVisible('#v-drill')) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); }
    if (!(await p.isHidden('#retry'))) {
      await p.click('#retry'); await p.keyboard.press('1'); await p.keyboard.press('Enter');
      await sendReport(p, '#d-report', 'typo', '');
      ok((await reports(p)).some(r => r.mode === 'retry' && r.kind === 'typo' && r.comment === ''), `${tag} retry: mode "retry", empty comment ok`);
      await p.click('#quit');
    }
    /* ランク戦：結果の20問の解説一覧に、各問のボタン */
    await p.click('[data-nav=home]'); await p.click('#start-ranked');
    while (await p.isVisible('#v-drill')) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); ok(await p.isHidden('#d-report [data-rp=open]'), `${tag} ranked: no report button during the run`); await p.keyboard.press('Enter'); }
    await p.waitForSelector('#v-result:not([hidden])');
    ok(await p.$$eval('#r-list > li .rp [data-rp=open]', x => x.length) === 20, `${tag} ranked: report button on each of 20`);
    await sendReport(p, '#r-list > li:nth-child(5) .rp', 'wording', 'ランク戦から');
    ok((await reports(p)).some(r => r.mode === 'ranked' && r.comment === 'ランク戦から') && /報告済み/.test(await p.textContent('#r-list > li:nth-child(5) .rp')) && await p.$$eval('#r-list > li .rp [data-rp=open]', x => x.length) === 19, `${tag} ranked: sent from the list`);
    await p.screenshot({ path: `${OUT}/report-${tag}-ranked.png`, fullPage: false });
    /* 映像問題（mp4）：答え合わせのあと。映像の不具合を選べる */
    await p.click('[data-nav=video]'); await p.waitForTimeout(300);
    await p.click('#vl-list .vx-item'); await p.click('#vq-play');
    await p.waitForFunction(() => !document.getElementById('vq-s1').classList.contains('locked'), null, { timeout: 10000 });
    ok(await p.isHidden('#vq-report [data-rp=open]'), `${tag} video: no report button before grading`);
    await p.click('.vx-opt[data-g=point][data-v=left]'); await p.click('.vx-opt[data-g=phrase][data-v=atk-l]'); await p.click('.vx-opt[data-g=card][data-v=none]'); await p.click('#vq-grade');
    await p.click('#vq-report [data-rp=open]');
    ok((await p.$$eval('#vq-report [data-rpk]', x => x.map(e => e.dataset.rpk))).includes('video'), `${tag} video: 映像の不具合 available`);
    await p.click('#vq-report [data-rp=cancel]');
    await sendReport(p, '#vq-report', 'video', '音が出ない');
    const rv = (await reports(p)).find(r => r.qtype === 'video');
    ok(rv && rv.mode === 'video' && rv.kind === 'video' && rv.picked === '得点:left／フレーズ:atk-l／違反:none', `${tag} video report ` + JSON.stringify(rv && rv.picked));
    await p.screenshot({ path: `${OUT}/report-${tag}-video.png`, fullPage: true }); await hs(p, 'video');
    /* ルールの写し：一般の利用者は reports を読めない */
    ok(await p.evaluate(() => Object.keys(globalThis.__fb.dump()).filter(k => k.startsWith('reports/')).every(k => !globalThis.__fb.readable(k))), `${tag} users cannot read reports`);
    ok(p.errs.length === 0, `${tag} index console clean ` + p.errs.join(' | '));
    state = await p.evaluate(() => globalThis.__fb.dump());
    await p.context().close();

    /* ---- 作問ツール：報告タブ ---- */
    p = await open(b, ADMIN, w, sc, { config: CONFIG, uid: 'x', state, google: { uid: 'gAdmin', name: '管理者' }, googleSignedIn: true });
    await p.waitForSelector('#v-list:not([hidden])');
    const open0 = Object.entries(state).filter(([k, v]) => k.startsWith('reports/') && v.status === 'open').length;
    await p.waitForFunction(n => document.getElementById('rep-cnt').textContent === String(n), open0, { timeout: 5000 }).catch(() => {});
    ok(!(await p.isHidden('#rep-cnt')) && (await p.textContent('#rep-cnt')) === String(open0), `${tag} admin: badge shows open count (${open0})`);
    await p.click('[data-tab=reports]'); await p.waitForSelector('#v-reports:not([hidden])');
    await p.waitForFunction(() => !/読み込んでいます/.test(document.getElementById('rep-msg').textContent), null, { timeout: 5000 });
    const items = await p.$$('#rlist > li');
    ok(items.length === open0, `${tag} admin: lists open reports (${items.length}/${open0})`);
    const dates = await p.$$eval('#rlist > li', lis => lis.map(li => li.dataset.rid));
    ok(await p.evaluate(() => !window.__xss) && await p.$('#rlist img') === null && (await p.textContent('#rlist')).includes('<img src=x'), `${tag} admin: comment escaped`);
    const txt = await p.textContent('#rlist');
    ok(/答えが違う/.test(txt) && /見習い主審/.test(txt) && /映像の不具合/.test(txt) && !/見つかりません/.test(txt), `${tag} admin: kind, nickname, question snippet`);
    const first = await p.$eval('#rlist > li:first-child .rq', e => e.textContent);
    ok(/…$|.{1,30}$/.test(first) && first.length <= 30 + 45, `${tag} admin: 30-char snippet (${first.slice(0, 50)})`);
    await p.screenshot({ path: `${OUT}/report-admin-${tag}.png`, fullPage: true }); await hs(p, 'admin reports');
    /* 対応済み → 一覧から消え、バッジが減る */
    const rid = await p.$eval('#rlist > li:first-child', li => li.dataset.rid);
    await p.click('#rlist > li:first-child [data-ract=done]'); await p.waitForTimeout(200);
    let st = await p.evaluate(() => globalThis.__fb.dump());
    ok(st['reports/' + rid].status === 'done' && (await p.textContent('#rep-cnt')) === String(open0 - 1) && (await p.$$('#rlist > li')).length === open0 - 1, `${tag} admin: 対応済み`);
    /* 対応しない */
    const rid2 = await p.$eval('#rlist > li:first-child', li => li.dataset.rid);
    await p.click('#rlist > li:first-child [data-ract=wontfix]'); await p.waitForTimeout(200);
    ok((await p.evaluate(() => globalThis.__fb.dump()))['reports/' + rid2].status === 'wontfix', `${tag} admin: 対応しない`);
    /* すべて表示 → メモ */
    await p.selectOption('#rep-filter', 'all');
    const total = Object.keys(state).filter(k => k.startsWith('reports/')).length;
    ok((await p.$$('#rlist > li')).length === total, `${tag} admin: filter "すべて" (${(await p.$$('#rlist > li')).length}/${total})`);
    await p.click(`#rlist > li[data-rid="${rid}"] [data-ract=memo]`);
    await p.fill(`#rlist > li[data-rid="${rid}"] textarea`, '条文を確認して修正済み <b>x</b>');
    await p.click(`#rlist > li[data-rid="${rid}"] [data-ract=memo-save]`); await p.waitForTimeout(200);
    st = await p.evaluate(() => globalThis.__fb.dump());
    ok(st['reports/' + rid].note === '条文を確認して修正済み <b>x</b>' && st['reports/' + rid].status === 'done' && await p.$('#rlist .rn b') === null && /条文を確認/.test(await p.textContent('#rlist')), `${tag} admin: memo saved (escaped)`);
    await p.click(`#rlist > li[data-rid="${rid2}"] [data-ract=open]`); await p.waitForTimeout(200);
    ok((await p.evaluate(() => globalThis.__fb.dump()))['reports/' + rid2].status === 'open', `${tag} admin: 未対応に戻す`);
    ok(p.errs.length === 0, `${tag} admin console clean ` + p.errs.join(' | '));
    state = await p.evaluate(() => globalThis.__fb.dump());
    await p.context().close();
  }

  /* ---- 未ログイン・他人の uid では送れない（ルールの写し） ---- */
  {
    const p = await open(b, INDEX, 390, 'light', { config: CONFIG, uid: 'anonB', state: {}, signedIn: true });
    const r = await p.evaluate(async () => {
      const base = { qid: 'q001', qtype: 'text', kind: 'answer', comment: '', mode: 'practice', picked: '1', nickname: '', createdAt: new Date().toISOString(), status: 'open' };
      const tryW = async (path, d) => { try { await globalThis.__fb.set(path, d); return 'ok'; } catch (e) { return e.code; } };
      const other = await tryW('reports/x1', { ...base, uid: 'someoneElse' });
      const done = await tryW('reports/x2', { ...base, uid: 'anonB', status: 'done' });
      globalThis.__fb.auth.currentUser = null;
      const guest = await tryW('reports/x3', { ...base, uid: 'anonB' });
      return { other, done, guest };
    });
    ok(r.other === 'permission-denied' && r.guest === 'permission-denied' && r.done === 'permission-denied', 'rules mirror: other uid / signed out / status≠open denied ' + JSON.stringify(r));
    await p.context().close();
  }
  /* ---- Firebase が使えない環境（localStorage 版・claude.ai 版） ---- */
  for (const [name, setup] of [['local', null], ['claude', ctx => ctx.addInitScript(fake, { mode: 'ok', uid: 'u_c', names: {}, state: {} })]]) {
    const p = await open(b, INDEX, 390, 'dark', null, setup);
    await p.check('input[name=count][value="5"]', { force: true }); await p.click('#start');
    await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    ok(/オンライン版でのみ送れます/.test(await p.textContent('#d-report')) && await p.$('#d-report [data-rp=open]') === null, `${name}: shows "オンライン版でのみ送れます", no button`);
    ok(p.errs.length === 0, `${name} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
