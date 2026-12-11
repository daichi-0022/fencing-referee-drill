// ホームとナビの再設計（docs/DESIGN.md 11）のテスト
//  - ナビ5項目（スマホは画面下のタブバー、PC はヘッダー）、練習中は隠す、金の点
//  - ホームの今日のカード（初回・ノルマの途中・達成＋チャレンジ・達成済み）、ほかの練習、折りたたみ、苦手なカテゴリ
//  - 資料（用語集｜カード表）、マイページ（目次・設定・大会記録）、初回の結果画面（目標とニックネーム）
// 偽の Firebase（fbfake）と偽の時計を使う。本物にはつながない
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), vm = require('vm');
const fb = require('./fbfake.js');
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
const card = extra => ({ nickname: 'ホーム', totalAnswered: 0, totalCorrect: 0, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 0, lastPlayed: '', updatedAt: '', xp: 0, ...extra });

async function open(b, { uid = 'hU', state = {}, w = 390, sc = 'light', local = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  if (local) await ctx.addInitScript(() => { Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); });
  else {
    await ctx.addInitScript(fb.init, { config: CONFIG, uid, state, signedIn: true });
    await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  }
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.clock.setFixedTime(new Date(`${D1}T10:00:00`));
  await p.goto(URL); await p.waitForTimeout(600);
  return p;
}
async function answerCur(p, right = true) {
  const q = BY_SCEN.get(await p.textContent('#d-scen'));
  const ans = Array.isArray(q.answer) ? q.answer : [q.answer];
  for (const i of right ? ans : [ans.includes(0) ? 1 : 0]) await p.keyboard.press(String(i + 1));
  await p.keyboard.press('Enter'); await p.waitForTimeout(30);
}
async function finishRun(p, right = () => true) {
  let i = 0;
  while (await p.isVisible('#v-drill')) { await answerCur(p, right(i++)); await p.keyboard.press('Enter'); await p.waitForTimeout(25); }
  await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
}
const goText = p => p.textContent('#home-go');
const hscroll = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

(async () => {
  const b = await chromium.launch();

  /* ---------- ナビ：5項目、スマホは下のタブバー、PC はヘッダー ---------- */
  for (const [w, sc] of [[390, 'light'], [390, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    const tag = `nav ${w}-${sc}`;
    const p = await open(b, { w, sc });
    const nav = await p.evaluate(() => {
      const bs = [...document.querySelectorAll('nav button')];
      return { labels: bs.map(x => x.textContent.trim()), tops: [...new Set(bs.map(x => Math.round(x.getBoundingClientRect().top)))], h: Math.round(bs[0].getBoundingClientRect().height), bottom: Math.round(bs[0].getBoundingClientRect().bottom), header: Math.round(document.querySelector('header').getBoundingClientRect().height), icons: bs.every(x => getComputedStyle(x.querySelector('svg')).display !== 'none'), cur: document.querySelector('nav [aria-current=page]').dataset.nav };
    });
    ok(nav.labels.join(',') === 'ホーム,映像,ランキング,資料,マイページ' && nav.tops.length === 1 && nav.cur === 'home', `${tag} 5 tabs in one row ${JSON.stringify(nav.labels)}`);
    if (w < 600) ok(nav.bottom === 844 && nav.h >= 60 && nav.icons && nav.header <= 57, `${tag} phone: bottom tab bar (60px, icon + label), header ${nav.header}px`);
    else ok(nav.tops[0] < nav.header && !nav.icons, `${tag} PC: nav in the header, text only`);
    /* 初回ホーム：ボタンの位置と3ステップの改行 */
    const geo = await p.locator('#home-go').boundingBox();
    ok(geo && (w !== 390 || (geo.y >= 245 && geo.y <= 301)) && geo.y + geo.height <= (w === 390 ? nav.bottom - nav.h : 900) && geo.height >= 56 && geo.width >= (w === 390 ? 300 : 280), `${tag} first home button in range ${JSON.stringify(geo)}`);
    const steps = await p.$$eval('.steps li', items => items.map(li => {
      const range = document.createRange();
      range.selectNodeContents(li.lastChild);
      const rects = [...range.getClientRects()];
      return rects.length === 1 && rects[0].width > 0 && rects[0].right <= li.getBoundingClientRect().right;
    }));
    ok(steps.length === 3 && steps.every(Boolean), `${tag} first home: each step label fits on one line`);
    await p.screenshot({ path: `${OUT}/home-new-${w}-${sc}.png`, fullPage: false });
    /* 練習中はナビを隠す */
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok(await p.isHidden('nav') && await p.isVisible('#go-home'), `${tag} drilling: nav hidden`);
    if (w < 600) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); const fb2 = await p.evaluate(() => Math.round(document.querySelector('#d-fb .fbrow').getBoundingClientRect().bottom)); ok(fb2 === 844, `${tag} drilling: 次へ is the only bar at the bottom (${fb2})`); }
    await ui.quitRun(p);
    ok(await p.isVisible('nav'), `${tag} nav back after leaving the drill`);
    /* 資料：用語集｜カード表。今いるタブは「資料」 */
    await p.click('[data-nav=library]');
    ok(await p.isVisible('#v-glossary') && await p.getAttribute('[data-nav=library]', 'aria-current') === 'page' && await p.getAttribute('#v-glossary [data-lib=glossary]', 'aria-selected') === 'true', `${tag} 資料 opens 用語集`);
    ok(await p.evaluate(() => document.activeElement && document.activeElement.tagName === 'H1' && document.activeElement.textContent === '資料'), `${tag} focus moves to the new screen's h1`);
    await p.click('#v-glossary [data-lib=cards]');
    ok(await p.isVisible('#v-cards') && await p.getAttribute('#v-cards [data-lib=cards]', 'aria-selected') === 'true' && (await p.$$('#pen .pc2')).length === 3, `${tag} 資料 → カード表`);
    await p.click('[data-nav=home]'); await p.click('[data-nav=library]');
    ok(await p.isVisible('#v-cards'), `${tag} 資料 remembers the last tab`);
    /* マイページ：目次、大会記録はマイページの中 */
    await p.click('[data-nav=mypage]');
    const idx = await p.$$eval('.mpidx button b', x => x.map(e => e.textContent));
    ok(idx.join(',') === '主審ライセンス,学習の記録,大会記録,設定', `${tag} mypage index ${idx.join(',')}`);
    await p.click('#mp-results');
    const al = await p.evaluate(() => { const h = document.querySelector('#v-results .ph h1').getBoundingClientRect(), b = document.getElementById('rs-add').getBoundingClientRect(); return Math.abs(h.bottom - b.bottom); });
    ok(al <= 2, `${tag} 大会記録: heading and 大会を追加 bottoms aligned (${al.toFixed(1)}px)`);
    ok(await p.isVisible('#v-results') && (await p.textContent('#v-results h1')) === '大会記録' && await p.getAttribute('[data-nav=mypage]', 'aria-current') === 'page', `${tag} 大会記録 is inside マイページ`);
    await p.click('#rs-back');
    ok(await p.isVisible('#v-mypage'), `${tag} 大会記録 → マイページに戻る`);
    ok(await hscroll(p), `${tag} no horizontal scroll`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 今日のカード：初回 → 結果画面で目標とニックネーム → ノルマの途中 → 達成（チャレンジ）→ 達成済み ---------- */
  for (const [w, sc] of [[390, 'light'], [1280, 'dark']]) {
    const tag = `home ${w}-${sc}`;
    const p = await open(b, { w, sc, uid: 'nU' });
    /* 初回 */
    ok(/まず10問やってみる/.test(await goText(p)) && /約3分・全種目から出ます/.test(await p.textContent('#home-today')) && await p.isHidden('#hm-ranked') && await p.isVisible('#b-chal') && await p.isHidden('#home-weak'), `${tag} first: まず10問, challenge only, no ranked, no weak list`);
    ok(/接続中|オンライン|この端末/.test(await p.textContent('#h-chip')), `${tag} first: header shows the save state instead of Lv`);
    ok(await p.evaluate(() => !document.getElementById('h-custom').open), `${tag} 設定を選んで練習 is closed at first`);
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok(/^01 \/ 10/.test((await p.textContent('#d-count')).trim()), `${tag} まず10問 → 10 questions`);
    await finishRun(p, i => i % 3 !== 0); // 3問に1問まちがえる（苦手なカテゴリが出るように）
    ok(await p.isVisible('#r-onb') && await p.isVisible('#r-nick-in'), `${tag} first result: goal + nickname prompt`);
    await p.click('#r-goal [data-goal="5"]');
    ok(await p.getAttribute('#r-goal [data-goal="5"]', 'aria-pressed') === 'true', `${tag} goal 5 chosen on the result screen`);
    await p.click('#r-nick-later');
    ok(await p.isHidden('#r-nick'), `${tag} nickname: あとで`);
    /* 10問で目標5 → 達成済み、チャレンジが主ボタン。ランク戦が出る */
    await p.click('#r-home');
    ok(/今日のチャレンジに挑戦/.test(await goText(p)) && await p.isHidden('#hm-chal') && await p.isVisible('#hm-ranked') && /ノルマ達成/.test(await p.textContent('#home-today')), `${tag} goal done → main button is today's challenge, ranked shown`);
    ok(/Lv/.test(await p.textContent('#h-chip')), `${tag} header shows Lv after the first practice`);
    const wk = await p.$$eval('#hw-list .pc', x => x.map(e => parseInt(e.textContent)));
    ok(await p.isVisible('#home-weak') && wk.length >= 1 && wk.length <= 3 && wk.every(v => v < 80) && wk.every((v, i) => !i || wk[i - 1] <= v), `${tag} weak categories: up to 3, lowest first, under 80% (${wk})`);
    const homeW = await p.$$eval('#hw-list .bar', bs => bs.map(b => [b.querySelector('.nm').textContent, parseInt(b.querySelector('.pc').textContent)]));
    if (w === 390) await p.screenshot({ path: `${OUT}/home-done-${w}-${sc}.png`, fullPage: false });
    await p.click('[data-nav=mypage]');
    const mpW = await p.$$eval('#mp-bars .bar', bs => Object.fromEntries(bs.map(b => [b.querySelector('.nm').textContent, parseInt(b.querySelector('.pc').textContent)])));
    ok(homeW.length && homeW.every(([n, v]) => mpW[n] === v), `${tag} home weak list and mypage category bars use the same numbers ${JSON.stringify(homeW)}`);
    ok(!(await p.$('#mp-badge')) && !/連続日数/.test(await p.textContent('#mp-stats')), `${tag} mypage: no duplicate save badge / streak meter`);
    await p.click('[data-mp=mp-set]'); await p.waitForTimeout(700);
    ok(await p.evaluate(() => { const r = document.getElementById('mp-set').getBoundingClientRect(), nav = document.querySelector('nav').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight - 160 && (innerWidth > 860 || r.top < nav.top); }), `${tag} index → 設定 scrolls to the settings`);
    await p.click('[data-nav=home]');
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok(/今日のチャレンジ/.test(await p.textContent('#d-mode')), `${tag} main button starts the challenge`);
    await answerCur(p); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    ok(/もう10問練習する/.test(await goText(p)) && await p.isVisible('#hm-chal') && /順位を見る/.test(await p.textContent('#hm-chal')), `${tag} both done → もう10問練習する, challenge card shows the result`);
    /* 目標を20に上げると、ノルマの途中（今日は11問解いた → 今日の練習を始める（9問）） */
    await p.click('[data-nav=mypage]'); await p.click('#mp-goal [data-goal="20"]'); await p.click('[data-nav=home]');
    ok(/今日の練習を始める（9問）/.test(await goText(p)) && /今日のノルマまで あと 9問/.test(await p.textContent('#home-today')) && /約3分/.test(await p.textContent('#home-today')), `${tag} goal 20 → ${await goText(p)}`);
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok(/^01 \/ 09/.test((await p.textContent('#d-count')).trim()) && (await p.textContent('#quit')) === '中断する', `${tag} today's practice = remaining count, link 中断する`);
    /* 2回目の練習では、目標とニックネームを聞かない */
    await finishRun(p);
    ok(await p.isHidden('#r-onb'), `${tag} onboarding only once`);
    await p.click('#r-home');
    /* 折りたたみの開閉は端末に覚える */
    await ui.openCustom(p); await p.waitForTimeout(150); await p.reload(); await p.waitForTimeout(500);
    const cu = { open: await p.evaluate(() => document.getElementById('h-custom').open), start: await p.textContent('#start'), note: /今日のノルマに数えます/.test(await p.textContent('#filters')) };
    ok(cu.open && /この設定で始める（\d+問）/.test(cu.start) && cu.note, `${tag} custom practice stays open after reload ${JSON.stringify(cu)}`);
    ok(await hscroll(p), `${tag} no horizontal scroll`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 昇格試験のお知らせ：ホームのカード・マイページの金の点。ホームから直接は始めない ---------- */
  {
    const tag = 'exam notice 390-light';
    const foil = DATA.questions.filter(q => q.weapon === 'foil').slice(0, 20);
    const p = await open(b, { uid: 'eU', state: { 'players/eU': card({ totalAnswered: 20, totalCorrect: 20, xp: 300 }), 'privateStats/eU': { perQuestion: Object.fromEntries(foil.map(q => [q.id, { n: 1, c: 1, last: true }])) } } });
    ok(await p.isVisible('#hm-exam') && /昇格試験を受けられます/.test(await p.textContent('#hm-exam')) && /フルーレ 3級・10問で8問以上正解で合格/.test(await p.textContent('#hm-exam')), `${tag} home notice ${(await p.textContent('#hm-exam')).replace(/\s+/g, ' ')}`);
    const dot = await p.evaluate(() => { const b = document.querySelector('[data-nav=mypage]'); return { shown: !b.querySelector('.ndot').hidden, label: b.getAttribute('aria-label') }; });
    ok(dot.shown && dot.label === 'マイページ（昇格試験を受けられます）', `${tag} gold dot on the マイページ tab ${JSON.stringify(dot)}`);
    await p.click('[data-go-exam]'); await p.waitForTimeout(400);
    ok(await p.isVisible('#v-mypage') && await p.isHidden('#v-drill') && await p.evaluate(() => { const r = document.getElementById('mp-lic').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), `${tag} 内容を見る → license on mypage (not started)`);
    await p.click('[data-exam=foil]');
    ok(await p.isVisible('#ex') && /10問/.test(await p.textContent('#ex-list')) && /翌日まで/.test(await p.textContent('#ex-list')), `${tag} exam intro before starting`);
    const exm = await p.evaluate(() => ({ inert: document.querySelector('header').inert && document.getElementById('v-mypage').inert, focus: document.activeElement.id }));
    await p.keyboard.press('Tab'); const f1 = await p.evaluate(() => document.activeElement.id);
    await p.keyboard.press('Tab'); const f2 = await p.evaluate(() => document.activeElement.id);
    ok(exm.inert && exm.focus === 'ex-go' && f1 === 'ex-later' && f2 === 'ex-go', `${tag} intro: background inert, focus trapped (${exm.focus} → ${f1} → ${f2})`);
    await p.keyboard.press('Escape');
    ok(await p.isHidden('#ex') && await p.evaluate(() => !document.querySelector('header').inert && document.activeElement && document.activeElement.dataset.exam === 'foil'), `${tag} Escape closes the intro, focus back to the button`);
    await p.click('[data-exam=foil]'); await p.click('#ex-later');
    ok(await p.isHidden('#ex') && await p.isVisible('#v-mypage'), `${tag} あとで closes the intro`);
    await p.click('[data-nav=home]');
    const starLine = await p.evaluate(() => { const st = document.querySelector('#hm-exam .stars'), r = document.createRange(), t = st.nextSibling; r.setStart(t, 1); r.setEnd(t, 2); return [Math.round(st.getBoundingClientRect().top), Math.round(r.getBoundingClientRect().top)]; });
    ok(Math.abs(starLine[0] - starLine[1]) <= 4, `${tag} ★ on the same line as the heading text ${starLine}`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- チャレンジ：問題を出した時点で挑戦済み。再読み込み・別の端末でも「中断」 ---------- */
  {
    const tag = 'challenge reload 390-light';
    let p = await open(b, { uid: 'rU', state: { 'players/rU': card({ totalAnswered: 12, totalCorrect: 9, nickname: 'R' }) } });
    await p.click('#b-chal'); await p.waitForTimeout(300);
    let st = await p.evaluate(() => globalThis.__fb.dump());
    ok(st['players/rU'].challenge && st['players/rU'].challenge.date === D1 && st['players/rU'].challenge.correct === false && st['players/rU'].challenge.timeSec === 0.05, `${tag} shown → card marked 挑戦中 ${JSON.stringify(st['players/rU'].challenge)}`);
    await p.reload(); await p.waitForTimeout(600); // 偽の Firebase は再読み込みで初期状態に戻るので、ここは端末の記録（chal）で判定される
    ok(await p.$('#b-chal') === null && /中断/.test(await p.textContent('#hm-chal')), `${tag} reload without answering → no retry, shows 中断`);
    ok(!st[`challenges/${D1}/entries/rU`] && st['players/rU'].challenge, `${tag} no entry, rules mirror accepted the card`);
    await p.context().close();
    p = await open(b, { uid: 'rU', state: st, w: 1280, sc: 'dark' }); // 別の端末（localStorage なし）
    ok(await p.$('#b-chal') === null && /中断/.test(await p.textContent('#hm-chal')), `${tag} another device also shows 中断`);
    await p.context().close();
    /* 決定したら結果で上書きする */
    p = await open(b, { uid: 'rV', state: { 'players/rV': card({ totalAnswered: 12, totalCorrect: 9, nickname: 'V' }) } });
    await p.click('#b-chal'); await p.waitForTimeout(100); await answerCur(p, true);
    await p.waitForFunction(() => /人中|オンライン版/.test(document.getElementById('d-chal').textContent), null, { timeout: 6000 });
    st = await p.evaluate(() => globalThis.__fb.dump());
    ok(st['players/rV'].challenge.correct === true && st['players/rV'].challenge.timeSec !== 0.05 && st[`challenges/${D1}/entries/rV`], `${tag} decided → result overwrites 挑戦中 ${JSON.stringify(st['players/rV'].challenge)}`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- ニックネームが空の既存の利用者：次の練習の結果画面で1回だけ聞く ---------- */
  {
    const tag = 'nickname existing 390-light';
    const p = await open(b, { uid: 'kU', state: { 'players/kU': card({ totalAnswered: 5, totalCorrect: 3, nickname: '' }) } });
    await ui.startCustom(p, '5'); await finishRun(p);
    ok(await p.isVisible('#r-onb') && await p.isHidden('#r-goalbox') && await p.isVisible('#r-nick-in'), `${tag} result: nickname prompt only (no goal)`);
    await p.click('#r-nick [data-go-set]'); await p.waitForTimeout(700);
    ok(await p.isVisible('#v-mypage') && await p.evaluate(() => { const r = document.getElementById('mp-set').getBoundingClientRect(); return r.top < innerHeight / 2 && r.bottom > 0; }), `${tag} link jumps to マイページの設定`);
    await ui.startCustom(p, '5'); await finishRun(p);
    ok(await p.isHidden('#r-onb'), `${tag} asked only once`);
    ok(p.errs.length === 0, `${tag} console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 今日の練習が復習だけのとき・演出の位置（860px 以下は下） ---------- */
  {
    const due = DATA.questions.filter(q => !Array.isArray(q.answer)).slice(0, 3);
    const p = await open(b, { uid: 'dV', w: 800, state: { 'players/dV': card({ totalAnswered: 20, totalCorrect: 15, xp: 95, dailyGoal: 10, todayDate: D1, todayCount: 8 }), 'privateStats/dV': { perQuestion: Object.fromEntries(due.map(q => [q.id, { n: 1, c: 0, last: false, iv: 1, due: D1 }])) } } });
    const sub = await p.textContent('#home-today .tsub');
    ok(/今日の練習を始める（2問）/.test(await goText(p)) && /今日の復習 2問/.test(sub) && !/新しい問題 0問/.test(sub), `review only: ${sub}`);
    await p.click('#home-go');
    ok(await p.textContent('#h-chip') === 'Lv 1', 'practice: header shows Lv 1 before answering');
    await answerCur(p, true);
    ok(await p.isVisible('#v-drill') && await p.isVisible('#next') &&
      await p.textContent('#h-chip') === 'Lv 2' &&
      (await p.getAttribute('#h-chip', 'aria-label')).startsWith('レベル 2・'),
    'practice: header shows Lv 2 on the same question after answering');
    await p.waitForTimeout(100);
    const cl = await p.evaluate(() => { const c = document.querySelector('#cele-area .cele'); if (!c) return null; const r = c.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
    ok(cl && cl.top > 900 / 2, `800px: toast at the bottom (same breakpoint as the tab bar) ${JSON.stringify(cl)}`);
    ok(p.errs.length === 0, `review console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- ブラウザ保存だけのとき：ランク戦の説明 ---------- */
  {
    const p = await open(b, { local: true, w: 1280 });
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('refdrill.v1') || '{}'); return s; });
    await p.click('#home-go'); await finishRun(p); await p.click('#r-home');
    ok(/この端末にだけ保存されます。ランキングには載りません/.test(await p.textContent('#ranked-st')) && await p.isVisible('#start-ranked'), 'local: ranked card says it stays on this device, button kept');
    ok(await p.isHidden('#r-nick'), 'local: no nickname prompt');
    ok(p.errs.length === 0, `local console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  /* ---------- 映像問題の本番モード：答え合わせまではナビを隠す ---------- */
  {
    const p = await open(b, { w: 390 });
    await p.click('[data-nav=video]'); await p.waitForTimeout(200); await p.click('#vl-list .vx-item');
    ok(await p.isHidden('nav') && await p.isVisible('#vq-back'), 'video exam mode: nav hidden, 一覧へ stays');
    await p.click('[data-vmode=practice]');
    ok(await p.isVisible('nav'), 'video practice mode: nav shown');
    await p.click('#vq-back');
    ok(await p.isVisible('#v-video') && await p.isVisible('nav'), 'back to the list');
    ok(p.errs.length === 0, `video console clean ${p.errs.join(' | ')}`);
    await p.context().close();
  }

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
