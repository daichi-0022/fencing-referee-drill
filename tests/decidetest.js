// 文章問題の「選んでから決定」方式のテスト（練習・ランク戦・解き直し、390/1280 × ライト/ダーク）
const { chromium } = require('playwright');
const path = require('path');
const fake = require('./fake.js');
const ui = require('./ui.js');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
const OUT = __dirname + '/t';
require('fs').mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

async function open(b, w, sc) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  await ctx.addInitScript(fake, { mode: 'none' });
  await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); });
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(400);
  return p;
}
const pressed = p => p.$$eval('#d-choices .choice', bs => bs.map(x => x.getAttribute('aria-pressed') === 'true' ? 1 : 0).join(''));
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= p.viewportSize().width, `no h-scroll ${p.viewportSize().width} ${n} (${sw})`); };

(async () => {
  const b = await chromium.launch();
  for (const [w, sc] of [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    const p = await open(b, w, sc);
    /* 練習：択一の問題だけに絞る（multi は1問なので、最初の択一問題まで進める） */
    await ui.openCustom(p); await p.check('input[name=count][value="5"]', { force: true }); await p.click('#start'); await p.waitForTimeout(100);
    while (await p.isVisible('#d-multi')) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); }
    ok(await p.isDisabled('#d-submit') && (await p.textContent('#d-submit')).trim() === '決定', `${tag} 決定 disabled before choosing`);
    await p.keyboard.press('Enter'); await p.waitForTimeout(50);
    ok(await p.isHidden('#d-fb'), `${tag} Enter without a choice does nothing`);
    await p.click('#d-choices .choice:nth-child(1)');
    ok(await p.isHidden('#d-fb') && (await pressed(p)).startsWith('1') && !(await p.isDisabled('#d-submit')), `${tag} click selects only (no judging)`);
    await p.click('#d-choices .choice:nth-child(2)');
    ok((await pressed(p)).match(/^01/) && (await pressed(p)).split('1').length === 2, `${tag} re-select (single stays single): ${await pressed(p)}`);
    await p.keyboard.press('3');
    ok((await pressed(p)).match(/^001/), `${tag} digit key re-selects`);
    /* 決定ボタンは選択肢の直下・押しやすい大きさ */
    const geo = await p.evaluate(() => { const c = document.getElementById('d-choices').getBoundingClientRect(), s = document.getElementById('d-submit').getBoundingClientRect(); return { gap: s.top - c.bottom, h: s.height, w: s.width, inView: s.bottom <= innerHeight + 1, stuck: Math.abs(document.getElementById('d-submit-row').getBoundingClientRect().bottom - innerHeight) < 2 }; });
    ok(((geo.gap >= 0 && geo.gap < 40) || (w < 600 && geo.stuck)) && geo.h >= 48 && (w > 600 || geo.w > 300), `${tag} 決定 under the choices (or pinned to the screen bottom), ${Math.round(geo.w)}x${Math.round(geo.h)}`);
    if (w < 600) { await p.evaluate(() => window.scrollTo(0, 0)); const vis = await p.evaluate(() => { const s = document.getElementById('d-submit').getBoundingClientRect(); return s.top >= 0 && s.bottom <= innerHeight + 1; }); ok(vis, `${tag} 決定 reachable at the bottom of the screen (sticky)`); }
    await p.screenshot({ path: `${OUT}/decide-${tag}-selected.png`, fullPage: false }); await hs(p, 'selected');
    await p.keyboard.press('Enter'); await p.waitForTimeout(80);
    ok(!(await p.isHidden('#d-fb')) && await p.$('#d-choices .choice.ok') !== null && await p.isHidden('#d-submit-row'), `${tag} Enter #1 = 決定 (judged)`);
    await p.keyboard.press('1'); await p.waitForTimeout(30);
    ok(!(await p.isHidden('#d-fb')), `${tag} digits ignored after 決定`);
    const c1 = await p.textContent('#d-count');
    await p.keyboard.press('Enter'); await p.waitForTimeout(80);
    ok((await p.textContent('#d-count')) !== c1, `${tag} Enter #2 = 次へ`);
    await p.screenshot({ path: `${OUT}/decide-${tag}-next.png`, fullPage: true });
    /* 残りを解いて、間違えた問題の解き直し */
    while (await p.isVisible('#v-drill')) { await p.keyboard.press('1'); await p.click('#d-submit'); await p.click('#next'); }
    await p.waitForSelector('#v-result:not([hidden])');
    if (!(await p.isHidden('#retry'))) {
      await p.click('#retry'); await p.waitForTimeout(100);
      ok(await p.isDisabled('#d-submit'), `${tag} retry run: 決定 disabled first`);
      await p.keyboard.press('2'); await p.keyboard.press('1');
      ok(await p.isHidden('#d-fb') && (await pressed(p)).startsWith('1'), `${tag} retry run: select & re-select`);
      await p.click('#d-submit'); ok(!(await p.isHidden('#d-fb')), `${tag} retry run: 決定 judges`);
      await ui.quitRun(p);
    }
    /* ランク戦：20問を完走。決定後は正誤を出さず、選んだ番号だけ */
    await ui.startRanked(p); await p.waitForTimeout(100);
    let n = 0, shownOk = false, msgOk = true;
    while (await p.isVisible('#v-drill') && n < 25) {
      n++;
      const nch = await p.$$eval('#d-choices .choice', x => x.length);
      await p.keyboard.press(String(Math.min(2, nch))); await p.keyboard.press('1');
      if (await p.isVisible('#d-multi')) await p.keyboard.press('2');
      ok(await p.isHidden('#d-fb') || false, `${tag} ranked q${n}: not judged before 決定`);
      await p.keyboard.press('Enter'); await p.waitForTimeout(30);
      if (await p.$('#d-choices .choice.ok, #d-choices .choice.ng, #d-choices .ctag')) shownOk = true;
      if (!/選びました/.test(await p.textContent('#d-verdict'))) msgOk = false;
      if (n === 3) await p.screenshot({ path: `${OUT}/decide-${tag}-ranked.png`, fullPage: true });
      await p.keyboard.press('Enter'); await p.waitForTimeout(20);
    }
    await p.waitForSelector('#v-result:not([hidden])');
    ok(n === 20 && !shownOk && msgOk, `${tag} ranked: 20 questions completed, no correctness shown during the run`);
    ok((await p.$$('#r-list li')).length === 20, `${tag} ranked: all 20 explained at the end`);
    ok(p.errs.length === 0, `${tag} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }
  /* いちばん長い問題（問題文＋選択肢の文字数が最大）だけにして、390px で決定・次へが画面下に見えるか */
  {
    const vm = require('vm'), fs = require('fs'), c = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../data.js'), 'utf8'), c);
    const L = c.window.REF_DATA.questions.map(q => [q.id, (q.scenario + q.choices.join('')).length]).sort((x, y) => y[1] - x[1])[0];
    for (const sc of ['light', 'dark']) {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: sc });
      await ctx.addInitScript(fake, { mode: 'none' });
      await ctx.addInitScript(id => {
        if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true });
        let v; Object.defineProperty(window, 'REF_DATA', { configurable: true, get: () => v, set: x => { x.questions = x.questions.filter(q => q.id === id); v = x; } });
      }, L[0]);
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.goto(URL); await p.waitForTimeout(400);
      await ui.openCustom(p); await p.click('#start'); await p.waitForTimeout(150);
      const inView = id => p.evaluate(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }, id);
      const tall = await p.evaluate(() => document.querySelector('.cbody').getBoundingClientRect().bottom > innerHeight);
      await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(50);
      ok(tall && await inView('d-submit'), `longest q (${L[0]}, ${L[1]}字) 390-${sc}: card taller than screen, 決定 visible at top of page`);
      const steps = await p.evaluate(() => { const c = document.getElementById('d-choices').getBoundingClientRect(); return [c.top + scrollY - 200, c.top + scrollY + c.height / 2 - 400]; });
      let allOk = true;
      for (const y of steps) { await p.evaluate(y => window.scrollTo(0, Math.max(0, y)), y); await p.waitForTimeout(50); if (!(await inView('d-submit'))) allOk = false; }
      ok(allOk, `longest q 390-${sc}: 決定 stays at the bottom while scrolling through the choices`);
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.screenshot({ path: `${OUT}/decide-longest-390-${sc}.png` });
      await p.click('#d-choices .choice:nth-child(1)'); await p.click('#d-submit'); await p.waitForTimeout(400);
      ok(await inView('next'), `longest q 390-${sc}: 次へ visible after 決定`);
      await p.evaluate(() => window.scrollTo(0, document.getElementById('d-fb').getBoundingClientRect().top + scrollY - 100)); await p.waitForTimeout(50);
      ok(await inView('next'), `longest q 390-${sc}: 次へ stays reachable while reading the explanation`);
      await p.screenshot({ path: `${OUT}/decide-longest-390-${sc}-next.png` });
      ok(errs.length === 0, `longest q 390-${sc} console clean ` + errs.join(' | '));
      await ctx.close();
    }
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
