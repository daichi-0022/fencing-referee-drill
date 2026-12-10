// UX 点検（docs/UX-AUDIT.md）の「すぐやるべき5つ」のうち 1・2・4・5 の確認
//  1. 報告フォームと固定「次へ」の重なり（H1）
//  2. 記録を失う操作の画面内の確認（H2）
//  4. 見た目の崩れ3つ（M1 正誤の印・M2 ライセンスの写真欄・M4 演出の折れ）
//  5. 押しやすさと見やすさ（M6 44px・M7 入力欄の枠 3:1・M8 金と青のトークン）
// 偽の Firebase（fbfake）・偽の YouTube（ytfake）と偽の時計を使う。本物にはつながない
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), vm = require('vm');
const fb = require('./fbfake.js');
const yt = require('./ytfake.js');
const ui = require('./ui.js');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const OUT = path.join(__dirname, 't'); fs.mkdirSync(OUT, { recursive: true });
const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
const DATA = (() => { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'), c); return c.window.REF_DATA; })();
const BY_SCEN = new Map(DATA.questions.map(q => [q.scenario, q]));
const D1 = '2026-12-10';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;
const baseCard = extra => ({ nickname: 'UX', totalAnswered: 0, totalCorrect: 0, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 0, lastPlayed: '', updatedAt: '', xp: 0, ...extra });

async function open(b, { uid = 'uxU', state = {}, w = 390, sc = 'light' } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  await ctx.addInitScript(fb.init, { config: CONFIG, uid, state, signedIn: true });
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  await ctx.addInitScript(yt.init, { speed: 6 });
  await ctx.route('https://www.youtube.com/iframe_api', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: yt.source }));
  await ctx.route('https://i.ytimg.com/**', r => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); p.errs = []; p.dialogs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.dialogs.push(d.type() + ': ' + d.message()); d.dismiss(); }); // alert / confirm を使っていないこと
  await p.clock.setFixedTime(new Date(`${D1}T10:00:00`));
  await p.goto(URL); await p.waitForTimeout(600);
  if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
  return p;
}
const dump = p => p.evaluate(() => globalThis.__fb.dump());
async function answerCur(p, right = true) {
  const q = BY_SCEN.get(await p.textContent('#d-scen'));
  const ans = Array.isArray(q.answer) ? q.answer : [q.answer];
  const picks = right ? ans : [ans.includes(0) ? 1 : 0];
  for (const i of picks) await p.keyboard.press(String(i + 1));
  await p.keyboard.press('Enter'); await p.waitForTimeout(40);
  return q;
}
async function startPractice(p, n = 5) {
  await p.click('[data-nav=home]'); await ui.openCustom(p);
  await p.check(`input[name=count][value="${n}"]`, { force: true });
  await p.click('#start'); await p.waitForTimeout(80);
}
const cfOpen = p => p.isVisible('#cf');
const cfTitle = p => p.textContent('#cf-h');
/* WCAG のコントラスト比（ページの中で計算する） */
const CONTRAST = `(() => {
  const rgb = s => (s.match(/[\\d.]+/g) || []).slice(0, 3).map(Number);
  const lum = c => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  return (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
})()`;
/* 見えている押せる部品のうち、高さか幅が 44px 未満のもの */
const small = (p, root) => p.evaluate(root => {
  const out = [];
  document.querySelectorAll(`${root} button, ${root} select, ${root} input:not([type=checkbox]):not([type=radio]):not([type=range]), ${root} textarea, ${root} .seg span`).forEach(el => {
    if (el.closest('[hidden]') || el.classList.contains('vx-pin')) return;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
    if (r.width < 43.5 || r.height < 43.5) out.push(`${el.id || el.className || el.tagName}:${el.textContent.trim().slice(0, 12)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  });
  return out;
}, root);

(async () => {
  const b = await chromium.launch();

  /* ---------- 1. 報告フォームと固定「次へ」（H1） ---------- */
  for (const [w, sc] of [[390, 'light'], [390, 'dark'], [1280, 'light']]) {
    const tag = `H1 ${w}-${sc}`;
    const p = await open(b, { w, sc });
    await startPractice(p);
    /* 回答前（右上の旗）：フォームを開くと「決定」の帯の固定が外れる */
    await p.click('#d-flag');
    await p.locator('#d-report-pre textarea').focus();
    const pre = await p.evaluate(() => {
      const s = document.querySelector('#d-report-pre [data-rp=send]'); s.scrollIntoView({ block: 'end' });
      const r = s.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { pos: getComputedStyle(document.getElementById('d-submit-row')).position, hit: !!hit && !!hit.closest('[data-rp=send]') };
    });
    ok(pre.pos === 'static' && pre.hit, `${tag} pre-answer form: 決定 bar not pinned, 送信 is on top ${JSON.stringify(pre)}`);
    await p.click('#d-report-pre [data-rp=cancel]');
    if (w < 600) ok(await p.evaluate(() => getComputedStyle(document.getElementById('d-submit-row')).position) === 'sticky', `${tag} closing the form pins 決定 again`);
    /* 回答後：フォームを開いてコメント欄を触っても、送信・やめるが「次へ」の下に隠れない */
    await answerCur(p, false); await p.waitForTimeout(300);
    await p.click('#d-report [data-rp=open]');
    await p.locator('#d-report textarea').focus();
    const geo = await p.evaluate(() => {
      const res = {};
      for (const k of ['send', 'cancel']) {
        const el = document.querySelector(`#d-report [data-rp=${k}]`); el.scrollIntoView({ block: 'end' });
        const r = el.getBoundingClientRect(), f = document.querySelector('#d-fb .fbrow').getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        res[k] = { hit: !!hit && !!hit.closest(`[data-rp=${k}]`), overlap: !(r.bottom <= f.top || r.top >= f.bottom || r.right <= f.left || r.left >= f.right), inView: r.top >= 0 && r.bottom <= innerHeight + 1 };
      }
      res.pos = getComputedStyle(document.querySelector('#d-fb .fbrow')).position;
      return res;
    });
    ok(geo.pos === 'static' && geo.send.hit && !geo.send.overlap && geo.send.inView && geo.cancel.hit && !geo.cancel.overlap, `${tag} answer-side form: 送信・やめる visible, not under 次へ ${JSON.stringify(geo)}`);
    if (w === 390 && sc === 'light') await p.screenshot({ path: `${OUT}/ux-h1-390-form.png`, fullPage: false });
    /* 入力したまま「次へ」→ 画面内で確認。「報告に戻る」で入力が残る */
    const c1 = await p.textContent('#d-count');
    await p.click('#d-report [data-rpk=typo]'); await p.fill('#d-report textarea', '確認のテスト');
    await p.click('#next');
    ok(await cfOpen(p) && /報告を送らずに次へ進みますか/.test(await cfTitle(p)) && (await p.textContent('#d-count')) === c1, `${tag} unsent report → in-page confirm before 次へ`);
    await p.click('#cf-no');
    ok(!(await cfOpen(p)) && await p.inputValue('#d-report textarea') === '確認のテスト' && (await p.textContent('#d-count')) === c1, `${tag} 報告に戻る keeps the input`);
    await p.click('#next'); await p.click('#cf-yes'); await p.waitForTimeout(80);
    ok((await p.textContent('#d-count')) !== c1 && await p.isHidden('#d-fb'), `${tag} 送らずに進む → next question`);
    if (w < 600) ok(await p.evaluate(() => getComputedStyle(document.getElementById('d-submit-row')).position) === 'sticky', `${tag} next question: 決定 pinned again`);
    /* 何も入力していなければ、確認なしで進む */
    await answerCur(p, true); await p.waitForTimeout(100);
    await p.click('#d-report [data-rp=open]'); const c2 = await p.textContent('#d-count');
    await p.click('#next'); await p.waitForTimeout(80);
    ok(!(await cfOpen(p)) && (await p.textContent('#d-count')) !== c2, `${tag} empty form → 次へ without asking`);
    ok(p.dialogs.length === 0 && p.errs.length === 0, `${tag} no alert/confirm, console clean ${p.dialogs.concat(p.errs).join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 2. 記録を失う操作の確認（H2）。練習中はナビを隠すので、移動はロゴと「中断する」から ---------- */
  for (const [w, sc] of [[390, 'light'], [1280, 'dark']]) {
    const tag = `H2 ${w}-${sc}`;
    const p = await open(b, { w, sc, state: { 'players/uxU': baseCard({ totalAnswered: 30, totalCorrect: 20 }) } });
    /* ランク戦の「中断する」 */
    await p.click('#start-ranked'); await p.waitForTimeout(80);
    ok(await p.isHidden('nav') && await p.isVisible('#go-home'), `${tag} ranked: nav hidden while answering (logo stays)`);
    await answerCur(p); await p.keyboard.press('Enter'); await answerCur(p); await p.keyboard.press('Enter');
    const c1 = await p.textContent('#d-count');
    await p.click('#quit');
    const dlg = await p.evaluate(() => ({ role: document.querySelector('#cf .ovp').getAttribute('role'), modal: document.querySelector('#cf .ovp').getAttribute('aria-modal'), focus: document.activeElement && document.activeElement.id, yes: document.getElementById('cf-yes').textContent, wb: getComputedStyle(document.getElementById('cf-yes')).wordBreak,
      inert: ['header', '#v-drill'].every(s => document.querySelector(s).inert), cfInert: document.getElementById('cf').inert }));
    ok(await cfOpen(p) && /ランク戦を中断しますか/.test(await cfTitle(p)) && /記録されず/.test(await p.textContent('#cf-msg')) && dlg.role === 'alertdialog' && dlg.modal === 'true' && dlg.focus === 'cf-no' && dlg.yes === '中断する' && dlg.wb === 'keep-all', `${tag} ranked 中断 → in-page dialog (focus on 続ける, short label, keep-all) ${JSON.stringify(dlg)}`);
    ok(dlg.inert && !dlg.cfInert, `${tag} background is inert while the dialog is open`);
    const btnLines = await p.evaluate(() => [...document.querySelectorAll('#cf .btn')].every(b => b.getBoundingClientRect().height < 60));
    ok(btnLines, `${tag} dialog buttons are one line`);
    if (w === 390) await p.screenshot({ path: `${OUT}/ux-h2-390-ranked.png`, fullPage: false });
    await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.waitForTimeout(50); // Enter は「続ける」を押す。数字キーはドリルに届かない
    ok(!(await cfOpen(p)) && await p.isVisible('#v-drill') && (await p.textContent('#d-count')) === c1 && await p.$$eval('#d-choices .choice[aria-pressed=true]', x => x.length) === 0, `${tag} keys while the dialog is open do not move the drill; Enter = 続ける`);
    ok(await p.evaluate(() => !document.querySelector('header').inert && !document.getElementById('v-drill').inert), `${tag} inert removed after closing`);
    await p.click('#quit'); await p.keyboard.press('Escape');
    ok(!(await cfOpen(p)) && await p.isVisible('#v-drill'), `${tag} Escape = 続ける`);
    await p.click('#go-home');
    ok(await cfOpen(p) && /ランク戦を中断して移動しますか/.test(await cfTitle(p)), `${tag} logo during ranked → dialog`);
    await p.click('#cf-no');
    ok(await p.isVisible('#v-drill') && (await p.textContent('#d-count')) === c1, `${tag} 続ける → still answering`);
    await p.click('#go-home'); await p.click('#cf-yes'); await p.waitForTimeout(150);
    let st = await dump(p);
    ok(await p.isVisible('#v-home') && await p.isVisible('nav') && !Object.keys(st).some(k => k.startsWith('players/uxU/sessions/')), `${tag} 中断して移動する → home (nav back), nothing recorded`);

    /* 今日のチャレンジ：中断したら、その日の挑戦は使ったことにする（不正解扱い。entry は作らない） */
    await p.click('#b-chal'); await p.waitForTimeout(80);
    ok(/今日はもう挑戦できません/.test(await p.textContent('#quit')), `${tag} challenge: link says 今日はもう挑戦できません`);
    await p.click('#quit');
    ok(await cfOpen(p) && /今日のチャレンジを中断しますか/.test(await cfTitle(p)) && /中断すると、今日はもう挑戦できません/.test(await p.textContent('#cf-msg')), `${tag} challenge 中断 → dialog with the same wording`);
    await p.click('#cf-yes'); await p.waitForTimeout(250);
    st = await dump(p);
    const ch = st['players/uxU'].challenge;
    ok(await p.isVisible('#v-home') && await p.$('#b-chal') === null && /中断/.test(await p.textContent('#hm-chal')) && ch && ch.date === D1 && ch.correct === false && !st[`challenges/${D1}/entries/uxU`], `${tag} challenge aborted: used for today, not correct, no entry ${JSON.stringify(ch)}`);

    /* 練習：「中断する」は確認（答えた分は記録される）。ロゴでの移動は確認せず、答えた分を記録する */
    await startPractice(p);
    const qa = await answerCur(p); await p.keyboard.press('Enter'); const qb = await answerCur(p, false);
    const nBefore = async id => ((((await dump(p))['privateStats/uxU'] || {}).perQuestion || {})[id] || { n: 0 }).n;
    const na = await nBefore(qa.id), nb = await nBefore(qb.id);
    await p.click('#go-home');
    ok(await cfOpen(p) && /^中断しますか/.test(await cfTitle(p)) && (await p.textContent('#cf-yes')) === '中断して移動する', `${tag} practice: logo = same as 中断 (asks, answers are kept)`);
    await p.click('#cf-yes'); await p.waitForTimeout(100);
    ok(await p.isVisible('#v-home'), `${tag} 中断して移動する → home`);
    await p.waitForFunction(id => { const d = globalThis.__fb.dump(); return Object.keys(d).some(k => k.startsWith('players/uxU/sessions/')) && d['privateStats/uxU'] && d['privateStats/uxU'].perQuestion[id]; }, qb.id, { timeout: 5000 }).catch(() => {});
    st = await dump(p);
    const sess = Object.keys(st).filter(k => k.startsWith('players/uxU/sessions/')).map(k => st[k]);
    ok(sess.length === 1 && sess[0].total === 2 && st['privateStats/uxU'].perQuestion[qa.id].n === na + 1 && st['privateStats/uxU'].perQuestion[qb.id].n === nb + 1, `${tag} practice: leaving keeps the records`);
    await startPractice(p);
    await p.click('#quit'); await p.waitForTimeout(80);
    ok(!(await cfOpen(p)) && await p.isVisible('#v-home'), `${tag} practice with 0 answers: 中断 without asking`);
    await startPractice(p); await answerCur(p);
    await p.click('#quit');
    ok(await cfOpen(p) && /^中断しますか/.test(await cfTitle(p)) && /記録されます/.test(await p.textContent('#cf-msg')) && (await p.textContent('#cf-yes')) === '中断してホームへ', `${tag} practice 中断 → 「ここまでの回答は記録されます」`);
    await p.click('#cf-yes'); await p.waitForTimeout(100);
    ok(await p.isVisible('#v-home'), `${tag} 中断してホームへ → home`);
    /* 報告に入力したまま「中断する」・ロゴ → 確認（QA 指摘） */
    await startPractice(p);
    await p.click('#d-flag'); await p.click('#d-report-pre [data-rpk=typo]'); await p.fill('#d-report-pre textarea', '入力中');
    await p.click('#quit');
    ok(await cfOpen(p) && /報告を送らずに中断しますか/.test(await cfTitle(p)) && (await p.textContent('#cf-yes')) === '送らずに中断する', `${tag} unsent report + 中断 → dialog`);
    await p.click('#cf-no');
    ok(await p.inputValue('#d-report-pre textarea') === '入力中' && await p.isVisible('#v-drill'), `${tag} 報告に戻る keeps the input`);
    await p.click('#go-home');
    ok(await cfOpen(p) && /報告を送らずに移動しますか/.test(await cfTitle(p)) && (await p.textContent('#cf-yes')) === '送らずに移動する', `${tag} unsent report + logo → dialog`);
    await p.click('#cf-yes'); await p.waitForTimeout(100);
    ok(await p.isVisible('#v-home'), `${tag} 送らずに移動する → home`);
    ok(p.dialogs.length === 0 && p.errs.length === 0, `${tag} no alert/confirm, console clean ${p.dialogs.concat(p.errs).join(' | ')}`);
    await p.context().close();
  }

  /* 昇格試験（文章）：開始前の説明 →「中断する」とロゴでの移動 */
  const foilQs = DATA.questions.filter(q => q.weapon === 'foil' || q.weapon === 'all');
  const pq = (list, c) => Object.fromEntries(list.slice(0, c).map(q => [q.id, { n: 1, c: 1, last: true }]));
  {
    const tag = 'H2 exam 390-light';
    const p = await open(b, { uid: 'exU', state: { 'players/exU': baseCard({ xp: 3000 }), 'privateStats/exU': { perQuestion: pq(foilQs.filter(q => q.weapon === 'foil'), 20) } } });
    await p.click('[data-nav=mypage]'); await p.waitForSelector('[data-exam=foil]', { timeout: 6000 });
    await p.click('[data-exam=foil]');
    await p.click('#ex-go'); await p.waitForTimeout(80);
    await answerCur(p); await p.keyboard.press('Enter');
    await p.click('#go-home');
    ok(await cfOpen(p) && /昇格試験を中断して移動しますか/.test(await cfTitle(p)) && /合否も出ません/.test(await p.textContent('#cf-msg')), `${tag} logo during the exam → dialog`);
    await p.click('#cf-no');
    ok(await p.isVisible('#v-drill') && /昇格試験/.test(await p.textContent('#d-mode')), `${tag} 続ける → exam continues`);
    await p.click('#quit');
    ok(await cfOpen(p) && /昇格試験を中断しますか/.test(await cfTitle(p)), `${tag} 中断 → dialog`);
    await p.click('#cf-yes'); await p.waitForTimeout(150);
    const c = (await dump(p))['players/exU'];
    ok(await p.isVisible('#v-home') && await p.isHidden('#d-licnote') && !(c.examLock && c.examLock.foil) && !(c.license && c.license.foil && c.license.foil.g), `${tag} 中断する → home, no result / lock written`);
    ok(p.dialogs.length === 0 && p.errs.length === 0, `${tag} console clean ${p.dialogs.concat(p.errs).join(' | ')}`);
    await p.context().close();
  }
  /* 昇格試験（1級の実技＝映像問題）：「中断する」リンクとロゴ */
  {
    const tag = 'H2 exam-video 390-dark';
    const vq = i => ({ youtubeId: ('Vid' + String(i).padStart(8, '0')).slice(0, 11), in: 1, out: 3, fps: 30, weapon: 'foil', lamps: { left: 'white', right: 'green' }, answer: { point: 'right', phrase: 'pal-r', card: 'none' }, marks: '', title: '実技' + i, explanation: '解説', rule: '', consent: true, status: 'published', createdBy: 'gAdmin', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
    const state = { 'players/exV': baseCard({ xp: 3000, license: { foil: { g: 2, at: D1, xpBase: 0 }, epee: { g: 0, at: '', xpBase: 0 }, sabre: { g: 0, at: '', xpBase: 0 } } }), 'privateStats/exV': { perQuestion: pq(foilQs, 120) } };
    for (let i = 0; i < 9; i++) state['videoQuestions/vqx' + i] = vq(i);
    const p = await open(b, { uid: 'exV', state, sc: 'dark' });
    await p.click('[data-nav=mypage]'); await p.waitForSelector('[data-exam=foil]', { timeout: 6000 });
    await p.click('[data-exam=foil]');
    ok(await p.isVisible('#ex') && /映像問題（実技）2問/.test(await p.textContent('#ex-list')) && /公式の審判資格ではありません/.test(await p.textContent('#ex')), `${tag} exam intro (問題数・合格ライン・注記)`);
    await p.click('#ex-go');
    while (await p.isVisible('#v-drill')) { await answerCur(p); await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
    await p.waitForSelector('#v-vq:not([hidden])');
    ok(await p.isHidden('nav') && await p.isVisible('#vq-quit') && /中断する/.test(await p.textContent('#vq-quit')), `${tag} video part: nav hidden, 中断 link shown`);
    await p.click('#vq-quit');
    ok(await cfOpen(p) && /昇格試験を中断しますか/.test(await cfTitle(p)) && await p.isVisible('#v-vq'), `${tag} 中断 during the video part → dialog`);
    await p.click('#cf-no');
    ok(await p.isVisible('#v-vq') && await p.isHidden('#vq-back'), `${tag} 続ける → still in the exam video`);
    await p.click('#go-home');
    ok(await cfOpen(p) && /昇格試験を中断して移動しますか/.test(await cfTitle(p)), `${tag} logo during the video part → dialog`);
    await p.click('#cf-yes'); await p.waitForTimeout(150);
    const c = (await dump(p))['players/exV'];
    ok(await p.isVisible('#v-home') && c.license.foil.g === 2 && !(c.examLock && c.examLock.foil), `${tag} 中断して移動する → home, no result written`);
    await p.click('[data-nav=video]'); await p.waitForTimeout(200); await p.click('#vl-list .vx-item');
    ok(!(await p.isHidden('#vq-back')) && await p.isHidden('#vq-licnote') && await p.isHidden('#vq-quit'), `${tag} later video questions are normal (exam mode cleared)`);
    await p.click('#vq-back'); await p.waitForTimeout(80);
    ok(!(await cfOpen(p)) && await p.isVisible('#v-video'), `${tag} normal video question → back without asking`);
    ok(p.dialogs.length === 0 && p.errs.length === 0, `${tag} console clean ${p.dialogs.concat(p.errs).join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 4. 見た目の崩れ（M1・M2・M4） ---------- */
  for (const [w, sc] of [[390, 'light'], [390, 'dark'], [1280, 'light']]) {
    const tag = `M ${w}-${sc}`;
    const p = await open(b, { w, sc, state: { 'players/uxU': baseCard({ xp: 95 }) } });
    await p.click('[data-nav=mypage]'); await p.click('#mp-goal [data-goal="5"]');
    /* M4：Lv2 に上がる（95 → 105 XP）演出。見出しが途中で折れない */
    await startPractice(p);
    await answerCur(p, true);
    const lv = await p.evaluate(() => { const c = document.querySelector('#cele-area .cele'), t = c && c.querySelector('b'), r = c.getBoundingClientRect(); return c && { text: t.textContent, lines: t.getClientRects().length, w: Math.round(r.width), right: r.right <= innerWidth, left: r.left >= 0, top: Math.round(r.top), bottom: Math.round(r.bottom), z: +getComputedStyle(c).zIndex, zDialog: +getComputedStyle(document.getElementById('cf')).zIndex }; });
    ok(lv && lv.zDialog > lv.z, `${tag} dialogs are above the celebration (z ${lv.zDialog} > ${lv.z})`);
    if (w > 860) ok(lv.top >= await p.evaluate(() => document.querySelector('header').getBoundingClientRect().bottom), `${tag} PC: toast below the header nav ${JSON.stringify(lv)}`);
    if (w <= 560) ok(lv.top > 844 / 2 && lv.bottom <= 844 - 80, `${tag} phone: toast in the lower half, above the 次へ bar / tab bar ${JSON.stringify(lv)}`);
    ok(lv && /レベルアップ/.test(lv.text) && lv.lines === 1 && lv.left && lv.right && lv.w === Math.min(360, w - 32), `${tag} level-up toast: title on one line, ${Math.min(360, w - 32)}px wide ${JSON.stringify(lv)}`);
    if (w === 390 && sc === 'light') await p.screenshot({ path: `${OUT}/ux-m4-390-levelup.png`, fullPage: false });
    /* M1：正誤の印は文が何行になっても 14px の丸 */
    await p.keyboard.press('Enter'); await answerCur(p, false);
    const dot = await p.evaluate(() => {
      const v = document.getElementById('d-verdict'); v.lastElementChild.textContent += '（長い文で2行以上に折り返したときの確認。'.repeat(4);
      const d = v.querySelector('.dot').getBoundingClientRect(), t = v.lastElementChild.getBoundingClientRect();
      return { w: d.width, h: d.height, lines: Math.round(t.height / parseFloat(getComputedStyle(v).lineHeight)), top: Math.round(d.top - t.top) };
    });
    ok(dot.w === 14 && dot.h === 14 && dot.lines >= 2 && dot.top >= 0 && dot.top <= 16, `${tag} verdict dot stays a 14px circle beside the first line ${JSON.stringify(dot)}`);
    /* M4：ノルマ達成の演出。最初の10問では、結果画面（目標の入力欄）を離れてから出す */
    for (let i = 0; i < 3; i++) { await p.keyboard.press('Enter'); await answerCur(p, true); }
    await p.keyboard.press('Enter'); await p.waitForSelector('#v-result:not([hidden])'); await p.waitForTimeout(200);
    ok(await p.isVisible('#r-onb') && !(await p.$('#cele-area .cele')), `${tag} result with inputs: no toast over them`);
    await p.click('#r-home'); await p.waitForTimeout(200);
    const gl = await p.evaluate(() => { const t = document.querySelector('#cele-area .cele b'); return t && { text: t.textContent, lines: t.getClientRects().length }; });
    ok(gl && /ノルマ達成/.test(gl.text) && gl.lines === 1, `${tag} goal toast after leaving the result: title on one line ${JSON.stringify(gl)}`);
    /* M2：ライセンスカードの写真欄 */
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
    const ph = await p.evaluate(() => {
      const el = document.querySelector('#mp-lic .lic-photo'); if (!el) return null;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el), sm = el.querySelector('small').getBoundingClientRect();
      return { old: !!document.querySelector('#mp-lic .ph'), w: r.width, h: r.height, jc: cs.justifyContent, ai: cs.alignItems, mb: cs.marginBottom, center: Math.abs((sm.left + sm.right) / 2 - (r.left + r.right) / 2) < 2, inside: sm.bottom <= r.bottom && sm.top >= r.top, text: el.textContent.replace(/\s+/g, '') };
    });
    ok(ph && !ph.old && ph.w === 72 && ph.h === 90 && ph.jc !== 'space-between' && ph.ai === 'center' && ph.mb === '0px' && ph.center && ph.inside && /^Lv\d+総合$/.test(ph.text), `${tag} license photo box: own class, centered, 72x90 ${JSON.stringify(ph)}`);
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#v-mypage .ph')).justifyContent) === 'space-between', `${tag} page header .ph unchanged`);
    if (w === 390 && sc === 'light') await p.screenshot({ path: `${OUT}/ux-m2-390-license.png`, fullPage: false });
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 5. 押しやすさと見やすさ（M6・M7・M8） ---------- */
  for (const [w, sc] of [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    const tag = `A ${w}-${sc}`;
    const p = await open(b, { w, sc, state: { 'players/uxU': baseCard({ xp: 400, freezes: 1, totalAnswered: 30, totalCorrect: 20, license: { foil: { g: 2, at: D1, xpBase: 0 }, epee: { g: 1, at: D1, xpBase: 0 }, sabre: { g: 0, at: '', xpBase: 0 } } }) } });
    /* M6：44px 以上 */
    await p.click('[data-nav=mypage]');
    const g = await p.$$eval('#mp-goal [data-goal]', bs => bs.map(x => Math.round(x.getBoundingClientRect().height)));
    ok(await p.$$eval('#mp-goal [data-goal]', bs => new Set(bs.map(x => Math.round(x.getBoundingClientRect().top))).size === 1), `${tag} goal toggles on one row`);
    await p.click('[data-nav=home]');
    ok(g.length === 3 && g.every(h => h >= 44), `${tag} goal toggles ≥44px (${g})`);
    let s = await small(p, 'header'); ok(!s.length, `${tag} header/nav: all ≥44px ${s.join(', ')}`);
    s = await small(p, '#v-home'); ok(!s.length, `${tag} home: all ≥44px ${s.join(', ')}`);
    await startPractice(p);
    const fl = await p.evaluate(() => { const r = document.getElementById('d-flag').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    ok(fl[0] >= 44 && fl[1] >= 44, `${tag} report flag ≥44px (${fl})`);
    await p.click('#d-flag');
    s = await small(p, '#v-drill'); ok(!s.length, `${tag} drill + report form: all ≥44px ${s.join(', ')}`);
    /* M7：入力欄の枠（報告のコメント欄） */
    const ta = await p.evaluate(`(() => { const C = ${CONTRAST}; const t = document.querySelector('#d-report-pre textarea'), cs = getComputedStyle(t), f = getComputedStyle(t.closest('.rpform')); return { bg: C(cs.borderTopColor, cs.backgroundColor), panel: C(cs.borderTopColor, f.backgroundColor) }; })()`);
    ok(ta.bg >= 3 && ta.panel >= 3, `${tag} report textarea border ≥3:1 (vs field ${ta.bg.toFixed(2)}, vs form ${ta.panel.toFixed(2)})`);
    await p.click('#d-flag');
    await ui.quitRun(p);
    /* 成績の入力：−／＋ は 44×44、スマホでもはみ出さない */
    await ui.goResults(p); await p.waitForTimeout(150); await p.click('#rs-add');
    await p.fill('#re-name', 'UX杯'); await p.fill('#re-pq', 'V5-3 山田　D2-5 佐藤'); await p.press('#re-pq', 'Enter');
    await p.selectOption('#re-dround', '16'); await p.fill('#re-dq', 'D12-15 鈴木'); await p.click('#re-dadd');
    const sc2 = await p.$$eval('#re-pool .sc button', bs => bs.map(x => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    ok(sc2.length === 8 && sc2.every(([a, c]) => a >= 44 && c >= 44), `${tag} score −/+ 44x44 (${sc2[0]})`);
    s = await small(p, '#v-resedit'); ok(!s.length, `${tag} results form: all ≥44px ${s.join(', ')}`);
    const ov = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth <= innerWidth, rows: [...document.querySelectorAll('.bout')].every(x => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= innerWidth) }));
    ok(ov.doc && ov.rows, `${tag} bout rows fit without horizontal overflow ${JSON.stringify(ov)}`);
    if (w === 390) await p.screenshot({ path: `${OUT}/ux-a-${sc}-390-bouts.png`, fullPage: false });
    const inp = await p.evaluate(`(() => { const C = ${CONTRAST}; const bg = getComputedStyle(document.body).backgroundColor; return ['#re-name', '#re-weapon', '#re-memo', '#re-pool input.nm2'].map(s => { const cs = getComputedStyle(document.querySelector(s)); return [s, C(cs.borderTopColor, bg), C(cs.borderTopColor, cs.backgroundColor)]; }); })()`);
    ok(inp.every(([, a, c]) => a >= 3 && c >= 3), `${tag} results input borders ≥3:1 ${inp.map(([s2, a]) => s2 + ' ' + a.toFixed(2)).join(', ')}`);
    const dv = await p.evaluate(`(() => { const C = ${CONTRAST}; const d = document.querySelector('#re-pool .vd.D'), cs = getComputedStyle(d); return C(cs.color, cs.backgroundColor); })()`);
    ok(dv >= 4.5, `${tag} 「D」 button text ≥4.5:1 (${dv.toFixed(2)})`);
    await p.click('#re-save'); await p.waitForTimeout(250);
    s = await small(p, '#v-results'); ok(!s.length, `${tag} results list (編集・削除): all ≥44px ${s.join(', ')}`);
    await p.click('[data-rs-del]'); s = await small(p, '#v-results'); ok(!s.length, `${tag} results delete confirm: all ≥44px ${s.join(', ')}`);
    /* M8：金と青のトークン */
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
    const col = await p.evaluate(`(() => {
      const C = ${CONTRAST}, root = getComputedStyle(document.documentElement);
      const st = document.querySelector('#mp-lic .w .stars'), stc = getComputedStyle(st).color, wbg = getComputedStyle(st.closest('.w')).backgroundColor;
      const tile = document.getElementById('home-today'); const fz = document.createElement('p'); fz.className = 'fz'; fz.textContent = 'x'; tile.appendChild(fz);
      const fzc = getComputedStyle(fz).color, tbg = getComputedStyle(tile).backgroundColor; fz.remove();
      const ti = tile.querySelector('.tk i.on'), tic = ti ? getComputedStyle(ti).backgroundColor : 'rgb(0,0,0)';
      const lm = document.createElement('span'); lm.className = 'licm'; lm.innerHTML = '<b>★</b>'; document.body.appendChild(lm); const lmc = getComputedStyle(lm.querySelector('b')).color; lm.remove();
      return { gold: root.getPropertyValue('--gold').trim(), ticket: root.getPropertyValue('--ticket').trim(), strong: root.getPropertyValue('--line-strong').trim(),
        stars: C(stc, wbg), starsIsGold: stc === lmc, fz: C(fzc, tbg), ticketLamp: C(tic, tbg), fzIsTicket: fzc === tic, hasTicket: !!ti };
    })()`);
    ok(/light-dark/.test(col.gold) && /light-dark/.test(col.ticket) && /light-dark/.test(col.strong), `${tag} tokens --gold / --ticket / --line-strong defined with light-dark()`);
    ok(col.stars >= 4.5 && col.starsIsGold, `${tag} license ★ (gold) ≥4.5:1 (${col.stars.toFixed(2)}), ranking ★ uses the same token`);
    ok(col.hasTicket && col.fz >= 4.5 && col.ticketLamp >= 3 && col.fzIsTicket, `${tag} ticket blue on today's card: text ${col.fz.toFixed(2)}:1, lamp ${col.ticketLamp.toFixed(2)}:1`);
    s = await small(p, '#v-mypage'); ok(!s.length, `${tag} mypage: all ≥44px ${s.join(', ')}`);
    await p.click('[data-nav=ranking]'); await p.waitForTimeout(250);
    s = await small(p, '#v-ranking'); ok(!s.length, `${tag} ranking: all ≥44px ${s.join(', ')}`);
    const hs = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    ok(hs, `${tag} no horizontal scroll`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }
  /* 映像問題の印（ピン）は見た目 22px のまま、押せる範囲を 44px に。印の一覧のボタンは 44px */
  {
    const tag = 'A video marks 390-light';
    const vqm = { youtubeId: 'VidMarks0001'.slice(0, 11), in: 1, out: 9, fps: 30, weapon: 'foil', lamps: { left: 'white', right: 'green' }, answer: { point: 'right', phrase: 'pal-r', card: 'none' }, marks: '2\tアタック開始\n5\tパラード', title: '印つき', explanation: '解説', rule: '', consent: true, status: 'published', createdBy: 'gAdmin', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-09T00:00:00Z' };
    const p = await open(b, { state: { 'videoQuestions/vqm': vqm } });
    await p.click('[data-nav=video]'); await p.waitForTimeout(400);
    const items = await p.$$eval('#vl-list .vx-item', x => x.map(e => e.textContent));
    const idx = items.findIndex(t => /印つき/.test(t));
    if (idx >= 0) {
      await p.click(`#vl-list li:nth-child(${idx + 1}) .vx-item`);
      await p.waitForSelector('#vq-play:not([hidden]):not([disabled])', { timeout: 8000 });
      await p.click('#vq-play');
      await p.waitForFunction(() => !document.getElementById('vq-s1').classList.contains('locked'), null, { timeout: 10000 }).catch(() => {});
      await p.click('.vx-opt[data-g=point][data-v=right]'); await p.click('.vx-opt[data-g=phrase][data-v=pal-r]'); await p.click('.vx-opt[data-g=card][data-v=none]');
      await p.click('#vq-grade'); // 印は答え合わせのあとに出る
      await p.waitForSelector('.vx-pin', { timeout: 8000 }).catch(() => {});
      const pin = await p.evaluate(() => {
        const el = document.querySelector('.vx-pin'); if (!el) return null; el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        const at = (dx, dy) => { const h = document.elementFromPoint(cx + dx, cy + dy); return !!h && h.closest('.vx-pin') === el; };
        const dirs = [at(0, 21), at(0, -21), at(-21, 0), at(21, 0)]; return { w: r.width, dirs, hit: dirs.every(Boolean) };
      });
      ok(pin && pin.w === 22 && pin.hit, `${tag} pin: 22px mark, 44px hit area ${JSON.stringify(pin)}`);
      const s = await small(p, '#v-vq'); ok(!s.length, `${tag} video screen: all ≥44px ${s.join(', ')}`);
    } else ok(false, `${tag} video with marks not listed`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
