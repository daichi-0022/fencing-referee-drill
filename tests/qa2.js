// 独立QA（第2版）
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const fake = require('./fake.js');
const ui = require('./ui.js');
const URL = process.env.QA_URL || 'file://' + require('path').resolve(__dirname, '../index.html');
const OUT = __dirname + '/qa2/';
require('fs').mkdirSync(OUT, { recursive: true });
const problems = [];
const P = m => { problems.push(m); console.log('PROBLEM:', m); };
const log = (...a) => console.log(...a);
const ONLY = process.env.ONLY || 'ABC';
/* 問題数は data.js から読む（決め打ちしない） */
const NQ = (() => { const c = { window: {} }; require('vm').runInNewContext(require('fs').readFileSync(require('path').resolve(__dirname, '../data.js'), 'utf8'), c); return c.window.REF_DATA.questions.length; })();

async function overflow(page, tag) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth, out = [];
    if (document.scrollingElement.scrollWidth > vw + 1) out.push('page scrollWidth ' + document.scrollingElement.scrollWidth + ' > ' + vw);
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('[hidden]') || (el.closest('svg') && el.tagName !== 'svg')) continue;
      if (el.closest('.scroll')) continue; // 意図的な横スクロール領域
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const b = el.getBoundingClientRect(); if (!b.width) continue;
      if (b.right > vw + 1 || b.left < -1) out.push(`${el.tagName}.${el.className} id=${el.id} [${Math.round(b.left)},${Math.round(b.right)}] "${(el.textContent || '').trim().slice(0, 30)}"`);
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && cs.overflowX !== 'visible' && !['INPUT', 'TEXTAREA'].includes(el.tagName))
        out.push(`clip ${el.tagName}.${el.className} id=${el.id} sw=${el.scrollWidth} cw=${el.clientWidth} "${(el.textContent || '').trim().slice(0, 30)}"`);
    }
    return out.slice(0, 8);
  });
  r.forEach(x => P(`[${tag}] overflow: ${x}`));
}
async function open(b, cfg, w, scheme, theme) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(fake, cfg);
  await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); }); // 本物の firebase-config.js を無効化（テストを外部に出さない）
  const p = await ctx.newPage();
  p.errs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') p.errs.push(m.type() + ' ' + m.text()); });
  p.on('pageerror', e => p.errs.push('pageerror ' + e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.emulateMedia({ colorScheme: scheme });
  await p.goto(URL);
  if (theme) await p.evaluate(t => document.documentElement.dataset.theme = t, theme);
  await p.waitForTimeout(400);
  p.ctx = ctx;
  return p;
}
const settle = p => p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent), null, { timeout: 15000 });
async function playRanked(p, pick) {
  await ui.startRanked(p);
  let n = 0;
  while (await p.isVisible('#v-drill')) {
    const nch = await p.$$eval('#d-choices .choice', x => x.length), multi = await p.isVisible('#d-multi');
    await p.keyboard.press(String(Math.min(pick(n), nch))); // 3択の問題で 4 を押さない
    await p.keyboard.press('Enter'); // 決定
    await p.keyboard.press('Enter'); if (++n > 25) break;
  }
  await settle(p);
  return n;
}
async function rows(p, tab) {
  await p.click('[data-nav=ranking]'); await p.click(`[data-tab=${tab}]`); await p.waitForTimeout(150);
  return p.$$eval('#rk-list .rrow', rs => rs.map(r => [r.querySelector('.n').textContent, r.querySelector('.nm').textContent, ...[...r.querySelectorAll('.v')].map(v => v.textContent)].join(' ')));
}
const wkOf = d => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); return `${y}-W${String(Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)).padStart(2, '0')}`; };
const dstr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

(async () => {
  const b = await chromium.launch();

  /* ---------- A. 回帰（db なし = file:// 相当） ---------- */
  if (ONLY.includes('A')) for (const w of [1280, 390]) for (const scheme of ['light', 'dark']) {
    const tag = `A-${w}-${scheme}`;
    const p = await open(b, { mode: 'none' }, w, scheme);
    log(tag, await p.evaluate(() => [document.compatMode, document.characterSet, getComputedStyle(document.body).backgroundColor].join(' ')));
    await overflow(p, tag + ' home');
    await p.screenshot({ path: OUT + tag + '-home.png', fullPage: true });
    await ui.openCustom(p);
    for (const n of ['weapon', 'level']) await p.check(`input[name=${n}][value=all]`, { force: true });
    await p.check('input[name=count][value=all]', { force: true });
    const st = await p.textContent('#start'); if (!st.includes(`（${NQ}問）`)) P(tag + ' start ' + st);
    await p.click('#start');
    let n = 0; const seen = new Set();
    while (await p.isVisible('#v-drill')) {
      n++;
      const info = await p.evaluate(() => { const s = document.querySelector('#fig svg'); return { svg: !!s, txt: s ? [...s.querySelectorAll('text')].map(t => t.textContent).join('|') : '', scen: document.getElementById('d-scen').textContent, nch: document.querySelectorAll('#d-choices .choice').length, lab: document.getElementById('fig').getAttribute('aria-label'), multi: !document.getElementById('d-multi').hidden }; });
      seen.add(info.scen);
      if (!info.svg) P(`${tag} q${n} no svg`);
      if (/[A-Za-z]{2,}/.test(info.txt.replace(/Q\d+/g, '')) || /[A-Za-z]{3,}/.test(info.lab || '')) P(`${tag} q${n} english in fig ${info.txt}`);
      if (n === 1 || n === 40) await overflow(p, tag + ' drill' + n);
      const pick = Math.floor(Math.random() * info.nch);
      if (n % 2) await p.keyboard.press(String(pick + 1)); else await p.click(`#d-choices .choice[data-i="${pick}"]`);
      await p.keyboard.press('Enter'); // 決定（択一も複数選択も）
      if (n === 3) { await overflow(p, tag + ' fb'); await p.screenshot({ path: OUT + tag + '-drill.png', fullPage: true }); }
      await p.keyboard.press('1');
      if (n % 3) await p.keyboard.press('Enter'); else await p.click('#next');
      if (n > NQ + 20) break;
    }
    if (n !== NQ || seen.size !== NQ) P(`${tag} answered ${n} unique ${seen.size} / ${NQ}`);
    await settle(p);
    const ok = +(await p.textContent('#r-ok')), ng = +(await p.textContent('#r-ng'));
    if (ok + ng !== NQ) P(`${tag} result ${ok}+${ng} / ${NQ}`);
    await overflow(p, tag + ' result');
    // ランク戦
    const rn = await playRanked(p, i => (i % 4) + 1);
    if (rn !== 20) P(`${tag} ranked answered ${rn}`);
    const li = await p.locator('#r-list li').count(); if (li !== 20) P(`${tag} ranked list ${li}`);
    log(tag, 'ranked', await p.textContent('#r-pct'), await p.textContent('#r-total'), '|', await p.textContent('#r-status'));
    await overflow(p, tag + ' ranked-result');
    await p.screenshot({ path: OUT + tag + '-ranked.png', fullPage: false });
    for (const v of ['ranking', 'mypage', 'glossary', 'cards', 'results']) {
      if (v === 'glossary' || v === 'cards') await ui.goLib(p, v); else if (v === 'results') await ui.goResults(p); else await p.click(`[data-nav=${v}]`);
      await p.waitForTimeout(150);
      if (v === 'glossary') { await p.fill('#g-q', 'パラード'); const c = await p.locator('#g-list > div').count(); if (!c) P(tag + ' gloss search 0'); await p.fill('#g-q', ''); const all = await p.locator('#g-list > div').count(); log(tag, 'gloss all', all, 'パラード', c); }
      if (v === 'cards') { const c = await p.locator('#pen article').count(); log(tag, 'cards', c); }
      if (v === 'ranking') log(tag, 'rk-note', await p.textContent('#rk-note'));
      if (v === 'mypage') log(tag, 'mp-badge', await p.getAttribute('#h-chip', 'title'));
      await overflow(p, tag + ' ' + v);
      await p.screenshot({ path: OUT + tag + '-' + v + '.png', fullPage: true });
    }
    p.errs.forEach(e => P(`${tag} console ${e}`));
    await p.ctx.close();
  }
  /* data-theme 上書き（OS と逆） */
  if (ONLY.includes('A')) for (const [scheme, theme] of [['light', 'dark'], ['dark', 'light']]) {
    const p = await open(b, { mode: 'none' }, 390, scheme, theme);
    const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    log('theme attr', theme, bg);
    if ((theme === 'dark') !== (bg === 'rgb(12, 12, 12)')) P('data-theme not applied ' + theme + ' ' + bg);
    await p.ctx.close();
  }

  /* ---------- B. ランキング ---------- */
  if (ONLY.includes('B')) {
    const now = new Date(), wk = wkOf(now), lastWk = wkOf(new Date(now.getTime() - 7 * 864e5));
    const y = new Date(); y.setDate(y.getDate() - 1); const d2 = new Date(); d2.setDate(d2.getDate() - 2);
    const at = now.toISOString();
    const state = {
      'players/u_a': { nickname: 'A速い', totalAnswered: 100, totalCorrect: 80, best: { score: 400, correct: 18, timeSec: 90, at }, weekly: { week: wk, score: 300, correct: 14, timeSec: 80, at }, sessions: 5, streakDays: 3, lastPlayed: dstr(y) },
      'players/u_b': { nickname: 'B遅い', totalAnswered: 90, totalCorrect: 80, best: { score: 400, correct: 18, timeSec: 120, at }, weekly: { week: wk, score: 300, correct: 14, timeSec: 95.5, at }, sessions: 4, streakDays: 7, lastPlayed: dstr(d2) },
      'players/u_c': { nickname: 'C先週', totalAnswered: 120, totalCorrect: 90, best: { score: 500, correct: 20, timeSec: 200, at }, weekly: { week: lastWk, score: 500, correct: 20, timeSec: 200, at }, sessions: 2, streakDays: 1, lastPlayed: dstr(now) },
      'players/u_me': { nickname: '', totalAnswered: 10, totalCorrect: 5, sessions: 1, streakDays: 3, lastPlayed: dstr(y), goalStreak: 3, lastGoalDate: dstr(y), dailyGoal: 5 }
    };
    const names = { u_a: 'Alice', u_b: 'Bob', u_c: 'Carol', u_me: 'Me Viewer' };
    const p = await open(b, { mode: 'ok', uid: 'u_me', names, state }, 1280, 'light');
    log('B weekly', await rows(p, 'weekly'));
    log('B best', await rows(p, 'best'));
    log('B total', await rows(p, 'total'));
    const wkr = await rows(p, 'weekly');
    if (!(wkr.length === 2 && wkr[0].includes('A速い') && wkr[1].includes('B遅い') && wkr[0].startsWith('1 ') && wkr[1].startsWith('2 '))) P('weekly order/reset wrong ' + JSON.stringify(wkr));
    const bst = await rows(p, 'best');
    if (!(bst[0].includes('C先週') && bst[1].includes('A速い') && bst[2].includes('B遅い'))) P('best order wrong ' + JSON.stringify(bst));
    const tot = await rows(p, 'total');
    if (!(tot[0].includes('C先週'))) P('total order wrong ' + JSON.stringify(tot));
    // 連続日数（ノルマ達成日で数える）：昨日まで3日 → 今日ノルマ（5問）を達成して4
    await ui.startCustom(p, '5');
    while (await p.isVisible('#v-drill')) { await p.keyboard.press('1'); await p.keyboard.press('Enter'); }
    await settle(p);
    let me = (await p.evaluate(() => window.__fake.dump()))['players/u_me'];
    log('B streak after practice', me.streakDays, me.lastPlayed, 'sessions', me.sessions, 'total', me.totalAnswered);
    if (me.streakDays !== 4) P('streak yesterday→today expected 4 got ' + me.streakDays);
    // 同日2回目（ノルマ達成済み）は据え置き
    const rn = await playRanked(p, () => 1);
    me = (await p.evaluate(() => window.__fake.dump()))['players/u_me'];
    log('B after ranked', me.streakDays, JSON.stringify(me.weekly), JSON.stringify(me.best));
    if (me.streakDays !== 4) P('streak same day changed ' + me.streakDays);
    if (!me.weekly || me.weekly.week !== wk) P('weekly week mismatch');
    const wr = await rows(p, 'weekly'); log('B weekly with me', wr);
    if (!wr.some(r => r.includes('あなた'))) P('me not in weekly');
    // マイページ表示
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(150);
    log('B mypage stats', (await p.textContent('#mp-stats')).replace(/\s+/g, ' '));
    const v = p.errs; v.forEach(e => P('B console ' + e));
    const viol = await p.evaluate(() => window.__fake.violations); if (viol.length) P('concurrent writes ' + viol);
    await p.ctx.close();

    // 2日空いた → 1、ISO 週をまたぐ（固定時刻で日曜→月曜）
    const sun = new Date(2026, 10, 29, 23, 50), mon = new Date(2026, 10, 30, 0, 10), fri = new Date(2026, 10, 27, 12);
    const st2 = { 'players/u_me': { nickname: 'me', totalAnswered: 10, totalCorrect: 5, sessions: 1, streakDays: 5, lastPlayed: dstr(fri) } };
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(fake, { mode: 'ok', uid: 'u_me', names, state: st2 });
    const q = await ctx.newPage(); q.errs = []; q.on('pageerror', e => q.errs.push(e.message));
    await q.clock.setFixedTime(sun);
    await q.goto(URL); await q.waitForTimeout(400);
    await playRanked(q, () => 2);
    let m2 = (await q.evaluate(() => window.__fake.dump()))['players/u_me'];
    log('B sunday', m2.streakDays, m2.lastPlayed, JSON.stringify(m2.weekly));
    if (m2.streakDays !== 1) P('streak after gap expected 1 got ' + m2.streakDays);
    if (m2.weekly.week !== '2026-W48') P('sunday week ' + m2.weekly.week);
    const sunRows = await rows(q, 'weekly');
    await q.clock.setFixedTime(mon);
    await q.click('[data-tab=best]'); const monRows = await rows(q, 'weekly');
    log('B weekly sun', sunRows, 'mon', monRows);
    if (sunRows.length !== 1 || monRows.length !== 0) P('weekly reset across ISO week failed');
    await q.click('[data-nav=mypage]'); await q.waitForTimeout(100);
    log('B mypage monday', (await q.textContent('#mp-stats')).replace(/\s+/g, ' '));
    await playRanked(q, () => 3);
    m2 = (await q.evaluate(() => window.__fake.dump()))['players/u_me'];
    log('B monday', m2.streakDays, JSON.stringify(m2.weekly), JSON.stringify(m2.best));
    if (m2.weekly.week !== '2026-W49' || m2.streakDays !== 2) P('monday weekly/streak wrong');
    q.errs.forEach(e => P('B2 ' + e));
    await ctx.close();
  }

  /* ---------- C. 安全性 ---------- */
  if (ONLY.includes('C')) {
    const wk = wkOf(new Date()), XSS = '<img src=x onerror="window.__pwn=1">';
    const state = {
      'players/u_x1': { nickname: XSS, totalAnswered: 1e308, totalCorrect: 1e308, best: { score: 1e308, correct: 1e308, timeSec: 1e308, at: XSS }, weekly: { week: wk, score: 9e15, correct: -3, timeSec: -10, at: XSS }, sessions: 1e300, streakDays: 1e300, lastPlayed: XSS, catStats: { epee: { n: 1e308, c: -1 }, __proto__x: 'x', '<b>': { n: 'a' } } },
      'players/u_x2': { nickname: { toString: 1 }, totalAnswered: -5, totalCorrect: 'abc', best: { score: '<svg onload=window.__pwn=2>', timeSec: '1e3' }, weekly: { week: wk + '<i>', score: 50 }, sessions: '<script>window.__pwn=3</script>' },
      'players/u_x3': {},
      'players/u_x4': { nickname: 'あ'.repeat(200), totalAnswered: 3, totalCorrect: 99999, best: 'str', weekly: [1, 2], lastPlayed: 12345, catStats: 'x' },
      'players/u_x5': { nickname: 'Infinity', totalAnswered: 'Infinity', totalCorrect: 'NaN', best: { score: -1e308, correct: null, timeSec: null, at: null }, weekly: { week: wk, score: -50, timeSec: 'x' } },
      'players/u_x6': { nickname: 'ﾟ‮RTL‬', totalAnswered: 10, totalCorrect: 10, best: { score: 600, correct: 20, timeSec: 0.1, at: '2026' }, weekly: { week: wk, score: 600, correct: 20, timeSec: 0.1 } }
    };
    const names = { u_x3: '<img src=y onerror="window.__pwn=4">', u_me: 'me' };
    for (const w of [390, 1280]) for (const scheme of ['light', 'dark']) {
      const tag = `C-${w}-${scheme}`;
      const p = await open(b, { mode: 'ok', uid: 'u_me', names, state }, w, scheme);
      for (const t of ['weekly', 'best', 'total']) {
        const r = await rows(p, t); if (w === 390 && scheme === 'light') log(tag, t, JSON.stringify(r));
        await overflow(p, `${tag} ${t}`);
        if (scheme === 'light') await p.screenshot({ path: `${OUT}${tag}-${t}.png`, fullPage: true });
        for (const id of ['u_x1', 'u_x2', 'u_x3', 'u_x4', 'u_x5']) {
          const btn = await p.$(`.rrow[data-id="${id}"]`); if (!btn) continue;
          await btn.click(); await p.waitForTimeout(80);
          await overflow(p, `${tag} card ${id}`);
          if (t === 'best' && id === 'u_x1' && scheme === 'light') await p.screenshot({ path: `${OUT}${tag}-card-x1.png` });
          await p.keyboard.press('Escape');
        }
      }
      const pwn = await p.evaluate(() => window.__pwn); if (pwn) P(`${tag} script executed ${pwn}`);
      const inj = await p.evaluate(() => document.querySelectorAll('#rk-list img, #rk-list svg, #rk-list script, #ov img, #ov script').length); if (inj) P(`${tag} injected elements ${inj}`);
      p.errs.forEach(e => P(`${tag} console ${e}`));
      await p.ctx.close();
    }
  }
  await b.close();
  log('DONE problems', problems.length);
})().catch(e => { console.error(e); process.exit(1); });
