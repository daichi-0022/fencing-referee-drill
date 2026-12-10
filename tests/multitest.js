// 模擬試験対応（multi・8択・3択・source・diagram なし）の UI テスト
// data.js の読み込み時に window.REF_DATA へテスト用の問題を注入する（data.js 自体は変更しない）
const { chromium } = require('playwright');
const fake = require('./fake.js');
const ui = require('./ui.js');
const OUT = __dirname + '/t';
const URL = 'file://' + require('path').resolve(__dirname, '../index.html');
require('fs').mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

function inject(opt) {
  if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true });
  if (opt.real) return; // 実データのまま
  const add = D => {
    const has = id => D.categories.some(c => c.id === id);
    if (!has('equipment')) D.categories.push({ id: 'equipment', name: '用具と検査', weapon: 'all', desc: 'テスト用' });
    if (!has('video')) D.categories.push({ id: 'video', name: 'ビデオ判定', weapon: 'all', desc: 'テスト用' });
    /* 注入した問題は専用カテゴリに入れ、実データと混ざらないよう1問ずつ絞り込めるようにする */
    [['zt-m5', 'テスト複数5'], ['zt-m8', 'テスト複数8'], ['zt-c8', 'テスト8択'], ['zt-c3', 'テスト3択'], ['zt-c2', 'テスト2択']].forEach(([id, name]) => D.categories.push({ id, name, weapon: 'all', desc: 'テスト用' }));
    const Q = [
      { id: 'tm1', category: 'zt-m5', weapon: 'all', level: 2, type: 'multi', source: '模擬試験', scenario: '【テスト】試合前の用具検査で主審が確認すべきものを全て選べ。', choices: ['ボディーワイヤー', '剣の検査マーク', '観客席の配置', 'メタルジャケットの通電', 'マスクのビブ'], answer: [0, 1, 3, 4], explanation: 'テスト用の解説です。', rule: 't.テスト', diagram: null },
      { id: 'tm2', category: 'zt-m8', weapon: 'sabre', level: 3, type: 'multi', source: '模擬試験', scenario: '【テスト】次のうちサーブルで違反となるものを全て選べ（8択）。', choices: ['選択肢A（長めの文章で折り返しを確かめるための説明つき）', '選択肢B', '選択肢C', '選択肢D', '選択肢E', '選択肢F', '選択肢G（これも長めの文章で折り返しを確かめます）', '選択肢H'], answer: [1, 6], explanation: 'テスト用の解説です。', rule: '', diagram: null },
      { id: 'tc8', category: 'zt-c8', weapon: 'all', level: 3, type: 'choice', source: '模擬試験', scenario: '【テスト】ビデオ判定の申請回数として正しいものはどれか（8択）。', choices: ['0回', '1回', '2回', '3回', '4回', '5回', '6回', '無制限'], answer: 7, explanation: 'テスト用の解説です。', rule: 't.テスト', diagram: null },
      { id: 'tc3', category: 'zt-c3', weapon: 'foil', level: 1, type: 'call', source: '模擬試験', scenario: '【テスト】左のアタックに右がコントル・アタック。両者点灯。', choices: ['左に1点', '右に1点', '得点なし（パドトゥシュ）'], answer: 0, explanation: 'テスト用の解説です。', rule: 't.テスト', diagram: { left: 'attack', right: 'counter', hitLeft: true, hitRight: true } },
      { id: 'tj1', category: 'zt-c2', weapon: 'sabre', level: 1, type: 'choice', source: '模擬試験', scenario: '【テスト】2択の問題。', choices: ['はい', 'いいえ'], answer: 1, explanation: 'テスト用の解説です。', rule: '', diagram: null }
    ];
    if (opt.manyMulti) for (let i = 0; i < 60; i++) Q.push({ ...Q[i % 2], id: 'gen' + i });
    D.questions.push(...Q);
  };
  let v;
  Object.defineProperty(window, 'REF_DATA', { configurable: true, get: () => v, set: x => { if (x && Array.isArray(x.questions)) add(x); v = x; } });
}

async function open(b, w, scheme, opt = {}, cfg = { mode: 'none' }) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: scheme });
  await ctx.addInitScript(fake, cfg);
  await ctx.addInitScript(inject, opt);
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(400);
  return p;
}
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); const w = p.viewportSize().width; ok(sw <= w, `no h-scroll ${w}px ${n} (${sw})`); };
const scen = p => p.textContent('#d-scen');

(async () => {
  const b = await chromium.launch();
  for (const [w, sc] of [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    const p = await open(b, w, sc);
    /* フィルタ：「模擬試験のみ」のチェックだけ（出典セレクトは無い） */
    await ui.openCustom(p);
    ok(!(await p.isHidden('#f-mock-field')) && (await p.$('#v-home select')) === null, `${tag} mock checkbox only`);
    await ui.openCustom(p); await p.check('#f-mock', { force: true }); await p.check('input[name=count][value=all]', { force: true }); await p.waitForTimeout(50);
    const mockN = await p.evaluate(() => window.REF_DATA.questions.filter(q => q.source).length);
    ok((await p.textContent('#start')).includes(`（${mockN}問）`), `${tag} 模擬試験のみ → ${mockN}問: ` + await p.textContent('#start'));
    if (w === 390 && sc === 'light') await p.screenshot({ path: `${OUT}/mq-${tag}-home.png`, fullPage: true });
    /* カテゴリで1問に絞って開始する */
    const startCat = async cat => {
      if (await p.isVisible('#v-drill')) await ui.quitRun(p);
      await p.click('[data-nav=home]'); await ui.openCustom(p);
      await p.evaluate(c => { document.querySelectorAll('[name=cat]').forEach(i => { i.checked = i.value === c; }); document.getElementById('f-mock').checked = true; document.getElementById('filters').dispatchEvent(new Event('change')); }, cat);
      await p.click('#start'); await p.waitForTimeout(150);
    };
    await startCat('zt-m5');

    /* multi 5択（tm1） */
    ok(/用具検査/.test(await scen(p)), `${tag} reached multi question`);
    ok((await p.textContent('#d-tags .src')) === '模擬試験', `${tag} badge shows 模擬試験`);
    const fh = await p.$eval('#fig', e => e.getBoundingClientRect().height);
    ok(fh <= 110, `${tag} compact figure for diagram:null (${fh}px)`);
    await p.keyboard.press('1'); await p.keyboard.press('2'); await p.keyboard.press('3'); await p.keyboard.press('3'); // 3 はトグルで解除
    ok(await p.isHidden('#d-fb'), `${tag} multi: digits do not submit`);
    const pressed = await p.$$eval('#d-choices .choice', bs => bs.map(x => x.getAttribute('aria-pressed')).join(','));
    ok(pressed === 'true,true,false,false,false', `${tag} multi toggles: ${pressed}`);
    await p.click('#d-choices .choice:nth-child(4)'); // マウスでも選択
    if (w === 390) await p.screenshot({ path: `${OUT}/mq-${tag}-multi-select.png`, fullPage: true });
    await p.keyboard.press('Enter'); await p.waitForTimeout(80);
    ok(!(await p.isHidden('#d-fb')) && /不正解：正解は 1・2・4・5/.test(await p.textContent('#d-verdict')), `${tag} multi partial = wrong: ` + await p.textContent('#d-verdict'));
    const tags = await p.$$eval('#d-choices .choice', bs => bs.map(x => (x.querySelector('.ctag') || {}).textContent || '-').join(','));
    ok(tags === '正解・選択,正解・選択,-,正解・選択,正解（選び漏れ）', `${tag} multi per-choice marks: ${tags}`);
    await p.screenshot({ path: `${OUT}/mq-${tag}-multi-answer.png`, fullPage: true }); await hs(p, 'multi');
    await p.keyboard.press('Enter'); await p.waitForTimeout(50);

    /* multi 8択（tm2）：完全一致で正解 */
    await startCat('zt-m8');
    ok(await p.$$eval('#d-choices .choice', x => x.length) === 8, `${tag} multi 8 choices rendered`);
    await p.keyboard.press('2'); await p.keyboard.press('7'); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
    ok(/^正解/.test((await p.textContent('#d-verdict')).trim()), `${tag} multi 8: exact match correct`);
    await p.screenshot({ path: `${OUT}/mq-${tag}-multi8.png`, fullPage: true }); await hs(p, 'multi8');
    /* 単一 8択（tc8）：キー 8 */
    await startCat('zt-c8');
    ok(await p.$$eval('#d-choices .choice', x => x.length) === 8, `${tag} single 8 choices rendered`);
    await p.keyboard.press('8'); await p.keyboard.press('Enter'); await p.waitForTimeout(60);
    ok(/^正解/.test((await p.textContent('#d-verdict')).trim()), `${tag} key 8 answers choice 8`);
    await p.screenshot({ path: `${OUT}/mq-${tag}-8choice.png`, fullPage: true }); await hs(p, '8choice');
    ok(p.errs.length === 0, `${tag} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* 3択・2択の配置（奇数は1列） */
  {
    const p = await open(b, 1280, 'light');
    await p.evaluate(() => { document.querySelectorAll('[name=cat]').forEach(i => { i.checked = i.value === 'zt-c3'; }); document.getElementById('f-mock').checked = true; document.getElementById('filters').dispatchEvent(new Event('change')); }); await ui.openCustom(p); await p.click('#start'); await p.waitForTimeout(150);
    ok(await p.$eval('#d-choices', e => e.classList.contains('one')), '3 choices: single column');
    ok(await p.$eval('#fig', e => !e.classList.contains('compact') && e.getBoundingClientRect().height > 200), 'diagram question keeps the large figure');
    await p.screenshot({ path: `${OUT}/mq-1280-3choice.png` });
    await p.context().close();
  }

  /* ランク戦：multi を含む20問、得点は level 重み、上限600 */
  for (const cfg of [{ mode: 'none' }, { mode: 'ok', uid: 'u_alice', names: { u_alice: 'Alice' }, state: {} }]) {
    const p = await open(b, 390, 'light', { manyMulti: true }, cfg);
    await ui.startRanked(p); let n = 0, multiSeen = 0;
    while (await p.isVisible('#v-drill') && n < 30) {
      n++;
      if (await p.isVisible('#d-multi')) { multiSeen++; ok(await p.isHidden('#d-fb'), 'ranked multi waits for submit'); await p.keyboard.press('2'); await p.keyboard.press('Enter'); await p.waitForTimeout(30); ok(/選びました/.test(await p.textContent('#d-verdict')) && !(await p.$('#d-choices .ctag')), 'ranked multi: no correctness shown'); }
      else { await p.keyboard.press('1'); await p.keyboard.press('Enter'); }
      await p.keyboard.press('Enter'); await p.waitForTimeout(20);
    }
    await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent));
    ok(n === 20 && multiSeen > 0, `ranked (${cfg.mode}): 20 questions, multi included (${multiSeen})`);
    const sess = cfg.mode === 'ok'
      ? Object.entries(await p.evaluate(() => window.__fake.dump())).find(([k]) => k.includes('/sessions/'))[1]
      : (await p.evaluate(() => JSON.parse(localStorage.getItem('refdrill.v1')))).history[0];
    const expect = await p.evaluate(() => { let s = 0; document.querySelectorAll('#r-list li').forEach(li => { if (li.classList.contains('okq')) s++; }); return s; });
    ok(sess.total === 20 && sess.correct === expect && sess.score <= 600 && Number.isInteger(sess.score), `ranked (${cfg.mode}) session: total ${sess.total}, correct ${sess.correct}, score ${sess.score}`);
    ok(/、|（未選択）|「/.test(await p.textContent('#r-list')), `ranked (${cfg.mode}) result list shows picks`);
    if (cfg.mode === 'none') await p.screenshot({ path: `${OUT}/mq-390-ranked-result.png`, fullPage: true });
    ok(p.errs.length === 0, `ranked (${cfg.mode}) console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* 実データ（注入なし）：全問を1周して崩れ・エラーがないか */
  {
    const p = await open(b, 390, 'dark', { real: true });
    await ui.openCustom(p); await p.check('input[name=count][value=all]', { force: true }); await p.click('#start');
    let n = 0, multi = 0, maxCh = 0, srcN = 0;
    while (await p.isVisible('#v-drill') && n < 400) {
      n++;
      const info = await p.evaluate(() => ({ m: !document.getElementById('d-multi').hidden, c: document.querySelectorAll('#d-choices .choice').length, s: !!document.querySelector('#d-tags .src'), sw: document.documentElement.scrollWidth }));
      if (info.m) multi++; if (info.s) srcN++; maxCh = Math.max(maxCh, info.c);
      if (info.sw > 390) ok(false, 'real data h-scroll at q' + n);
      await p.keyboard.press('1'); await p.keyboard.press('Enter'); // 選んで決定
      await p.keyboard.press('Enter');
    }
    ok(n > 0, `real data: ${n} questions played (multi ${multi}, source ${srcN}, max choices ${maxCh})`);
    ok(p.errs.length === 0, 'real data console clean ' + p.errs.join(' | '));
    await p.context().close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
})();
