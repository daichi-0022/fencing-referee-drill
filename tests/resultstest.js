// 成績（大会の手入力記録）のテスト：入力の解釈・整合チェック・編集・削除・グラフ・本人以外が読めないこと
// 偽の Firebase（fbfake）と偽の claude（fake.js）、localStorage（ローカル）の3通りで確かめる
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const fb = require('./fbfake.js');
const fake = require('./fake.js');
const ui = require('./ui.js');
const ROOT = path.resolve(__dirname, '..');
const URL = 'file://' + path.join(ROOT, 'index.html');
const OUT = path.join(__dirname, 't'); fs.mkdirSync(OUT, { recursive: true });
const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

async function openFb(b, { uid = 'rU', state = {}, w = 390, sc = 'light' } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  await ctx.addInitScript(fb.init, { config: CONFIG, uid, state, signedIn: true });
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  await ctx.route('https://www.youtube.com/**', r => r.fulfill({ status: 404, body: '' }));
  return page(ctx);
}
async function openClaude(b, { uid = 'cU', state = {}, w = 1280, sc = 'light', mode = 'ok' } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, colorScheme: sc });
  await ctx.addInitScript(fake, { mode, uid, names: { [uid]: '本人' }, state });
  await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); });
  return page(ctx);
}
async function page(ctx) {
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-10T10:00:00'));
  await p.goto(URL); await p.waitForTimeout(600);
  if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
  return p;
}
const overflow = p => p.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('#v-results *, #v-resedit *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > W + 1 || r.left < -1) && !e.closest('.scroll'); }).map(e => e.tagName + '.' + e.className).slice(0, 5); });

/* 大会を1つ入力して保存する */
async function addEvent(p, ev) {
  await ui.goResults(p); await p.waitForTimeout(100);
  if (ev.edit == null) await p.click('#rs-add');
  await p.fill('#re-name', ev.name);
  await p.fill('#re-date', ev.date);
  await p.selectOption('#re-weapon', ev.weapon || 'foil');
  if (ev.cat) await p.selectOption('#re-cat', ev.cat);
  await p.fill('#re-rank', String(ev.rank ?? ''));
  await p.fill('#re-entrants', String(ev.entrants ?? ''));
  if (ev.ftl != null) await p.fill('#re-ftl', ev.ftl);
  if (ev.memo != null) await p.fill('#re-memo', ev.memo);
  if (ev.pool) { await p.fill('#re-pq', ev.pool); await p.press('#re-pq', 'Enter'); }
  for (const [round, txt] of ev.de || []) { await p.selectOption('#re-dround', round); await p.fill('#re-dq', txt); await p.click('#re-dadd'); }
  await p.click('#re-save'); await p.waitForTimeout(150);
}

(async () => {
  const b = await chromium.launch();

  /* ---------- 入力の解釈（関数単体） ---------- */
  {
    const p = await openFb(b, { w: 1280 });
    const r = await p.evaluate(() => { const { parseBout, boutErr, encBouts, decBouts, seasonOf } = window.__rs; return {
      a: parseBout('V5-3 山田'), b: parseBout('D2-5'), c: parseBout('ｖ５－３　佐藤 太郎'), d: parseBout('5-3'), e: parseBout('3:5 鈴木'),
      f: parseBout('5-5'), g: parseBout('abc'), h: parseBout('V 15 - 14'),
      e1: boutErr({ vd: 'V', me: 3, op: 5 }), e2: boutErr({ vd: 'D', me: 5, op: 2 }), e3: boutErr({ vd: 'V', me: 5, op: 5 }), e4: boutErr({ vd: 'V', me: 5, op: 3 }),
      enc: encBouts([{ vd: 'V', me: 5, op: 3, name: 'A\tB' }], false), dec: decBouts('SF\tD\t12\t15\t鈴木\n', true),
      season: [seasonOf('2026-08-01'), seasonOf('2026-07-31'), seasonOf('2027-01-15')]
    }; });
    ok(r.a && r.a.vd === 'V' && r.a.me === 5 && r.a.op === 3 && r.a.name === '山田', 'parse "V5-3 山田"');
    ok(r.b && r.b.vd === 'D' && r.b.me === 2 && r.b.op === 5 && r.b.name === '', 'parse "D2-5"');
    ok(r.c && r.c.vd === 'V' && r.c.me === 5 && r.c.name === '佐藤 太郎', 'parse full-width "ｖ５－３　佐藤 太郎"');
    ok(r.d && r.d.vd === 'V' && r.e && r.e.vd === 'D' && r.e.name === '鈴木', 'parse without V/D (result from score)');
    ok(r.f === null && r.g === null, 'tie without V/D and garbage are rejected');
    ok(r.h && r.h.me === 15 && r.h.op === 14, 'parse "V 15 - 14"');
    ok(r.e1 && r.e2 && r.e3 && r.e4 === '', 'consistency: V with fewer points / D with more / tie are errors');
    ok(r.enc === 'V\t5\t3\tA B\n', 'encode bouts (tab in name replaced)');
    ok(r.dec.length === 1 && r.dec[0].round === 'SF' && r.dec[0].vd === 'D' && r.dec[0].op === 15, 'decode DE bouts');
    ok(r.season.join() === '2026-27,2025-26,2026-27', 'season runs August to July');
    await p.context().close();
  }

  /* ---------- Firebase：入力・保存・グラフ・編集・削除（390 ライト / 1280 ダーク） ---------- */
  for (const [w, sc] of [[390, 'light'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    let p = await openFb(b, { w, sc });
    await ui.goResults(p); await p.waitForTimeout(150);
    ok(/まだ大会の記録がありません/.test(await p.textContent('#rs-body')), `${tag} empty state prompt`);
    await p.screenshot({ path: `${OUT}/results-${tag}-empty.png` });
    const w0 = await p.evaluate(() => globalThis.__fb.writes.filter(x => x.startsWith('results/')).length);
    ok(w0 === 0, `${tag} no results writes before saving`);

    /* 入力途中の確認：素早い入力・＋/− ・矛盾の表示・保存できないこと */
    await p.click('[data-rs-add]');
    await p.fill('#re-pq', 'V5-3 山田 D2-5 佐藤, V5-4 鈴木');
    await p.press('#re-pq', 'Enter');
    ok((await p.$$('#re-pool .bout')).length === 3, `${tag} quick entry adds 3 pool bouts`);
    ok(/3件を追加/.test(await p.textContent('#re-pmsg')), `${tag} quick entry message`);
    await p.fill('#re-pq', 'xyz V5-0'); await p.press('#re-pq', 'Enter');
    ok((await p.$$('#re-pool .bout')).length === 4 && /xyz/.test(await p.textContent('#re-pmsg')) && (await p.inputValue('#re-pq')) === 'xyz', `${tag} unreadable part kept in the box with a message`);
    /* 4件目 V5-0 を相手の得点 +1 を6回で V5-6 にする → 矛盾 */
    for (let i = 0; i < 6; i++) await p.click('#re-pool .bout[data-i="3"] [data-b="op+"]');
    ok(await p.isVisible('#re-pool .bout.err .msg'), `${tag} inconsistent bout is flagged`);
    await p.fill('#re-name', '冬季オープン'); await p.fill('#re-date', '2026-12-06');
    await p.click('#re-save'); await p.waitForTimeout(150);
    ok(await p.isVisible('#re-errs') && /勝ち（V）なのに/.test(await p.textContent('#re-errs')), `${tag} save blocked with the reason`);
    ok((await p.evaluate(() => globalThis.__fb.writes.filter(x => x.startsWith('results/')).length)) === 0, `${tag} nothing written while invalid`);
    await p.click('#re-pool .bout[data-i="3"] [data-b="vd"]');
    ok(!(await p.isVisible('#re-pool .bout.err')), `${tag} toggling V/D fixes it`);
    await p.fill('#re-rank', '50'); await p.fill('#re-entrants', '40');
    await p.click('#re-save'); await p.waitForTimeout(150);
    ok(/順位が参加人数より大きく/.test(await p.textContent('#re-errs')), `${tag} rank > entrants rejected`);
    await p.fill('#re-rank', '12'); await p.fill('#re-ftl', 'http://example.com/x');
    await p.click('#re-save'); await p.waitForTimeout(150);
    ok(/https:\/\/ で始まる/.test(await p.textContent('#re-errs')), `${tag} non-https URL rejected`);
    await p.fill('#re-ftl', 'https://www.fencingtimelive.com/events/results/ABC');
    await p.fill('#re-memo', '優先権の判定で迷った。カードも1枚。');
    await p.selectOption('#re-dround', '32'); await p.fill('#re-dq', 'V15-12 高橋'); await p.click('#re-dadd');
    await p.selectOption('#re-dround', '16'); await p.fill('#re-dq', 'D14-15 伊藤'); await p.click('#re-dadd');
    if (w < 600) await p.screenshot({ path: `${OUT}/results-${tag}-form.png`, fullPage: true });
    ok((await overflow(p)).length === 0, `${tag} form has no horizontal overflow ${JSON.stringify(await overflow(p))}`);
    await p.click('#re-save'); await p.waitForTimeout(200);
    ok(await p.isVisible('#v-results'), `${tag} saved and back to results`);
    let st = await p.evaluate(() => globalThis.__fb.dump());
    const keys = Object.keys(st).filter(k => k.startsWith('results/rU/events/'));
    ok(keys.length === 1, `${tag} one event doc at results/rU/events/<id>`);
    const d0 = st[keys[0]];
    ok(d0 && d0.pool === 'V\t5\t3\t山田\nD\t2\t5\t佐藤\nV\t5\t4\t鈴木\nD\t5\t6\t\n' && d0.de === '32\tV\t15\t12\t高橋\n16\tD\t14\t15\t伊藤\n' && d0.rank === 12 && d0.entrants === 40, `${tag} stored pool/DE strings and numbers`);
    ok(!Object.keys(st).some(k => k.startsWith('players/') && JSON.stringify(st[k]).includes('冬季オープン')), `${tag} result never goes into the public player card`);

    /* 2大会目・3大会目（グラフ用） */
    await addEvent(p, { name: '秋季リーグ', date: '2026-10-12', rank: 20, entrants: 40, pool: 'V5-4 山田 D4-5 渡辺 D1-5 中村' });
    await addEvent(p, { name: 'サーブル記録会', date: '2026-08-20', weapon: 'sabre', cat: 'univ', rank: 3, entrants: 8, pool: 'V5-1 山田', memo: '' });
    const txt = await p.textContent('#rs-body');
    ok(/3位/.test(txt) && /自己ベスト/.test(txt), `${tag} personal best shows 3位`);
    ok(/上位30%/.test(txt), `${tag} top % of the latest event (12/40)`);
    ok((await p.$$('#rs-c-top svg circle')).length === 3, `${tag} top% chart has 3 points`);
    ok((await p.$$('#rs-c-rate svg circle')).length === 3 && (await p.$$('#rs-c-idx svg path')).length === 1, `${tag} pool trend charts drawn`);
    /* プール 8試合 4勝 / 1点差：V5-4(鈴木), D5-6, V5-4(山田), D4-5, D14-15 → 2勝3敗 */
    ok(/プール勝率（4勝4敗）/.test(txt) || /4勝4敗/.test(txt), `${tag} pool win/loss totals`);
    ok(/1点差の勝率（5試合）/.test(txt) && /40%/.test(txt), `${tag} one-point bout win rate`);
    const yam = await p.$$eval('.rs-tbl tbody tr', rs => rs.map(r => r.textContent));
    ok(yam.some(t => /山田\s*3\s*3-0\s*\+7/.test(t.replace(/\s+/g, ' '))), `${tag} opponent totals merged by name (山田 3戦3勝 +7)`);
    ok(/2026-27/.test(txt) && /サーブル/.test(txt), `${tag} per season / weapon table`);
    const a = await p.$eval('#rs-ev a', e => ({ rel: e.rel, href: e.href, t: e.target }));
    ok(/noopener/.test(a.rel) && a.href.startsWith('https://') && a.t === '_blank', `${tag} FTL link only (rel=noopener)`);
    ok(await p.isVisible('[data-rs-drill]') && /優先権/.test(await p.textContent('#rs-ev')), `${tag} memo keyword offers a related drill`);
    ok((await overflow(p)).length === 0, `${tag} results screen has no horizontal overflow ${JSON.stringify(await overflow(p))}`);
    await p.screenshot({ path: `${OUT}/results-${tag}.png`, fullPage: true });

    /* 関連ドリル */
    await p.click('[data-rs-drill]'); await p.waitForTimeout(150);
    ok(await p.isVisible('#v-drill'), `${tag} related drill starts`);
    await ui.quitRun(p); await ui.goResults(p); await p.waitForTimeout(150);

    /* 編集 */
    await p.click('#rs-ev li:first-child [data-rs-edit]');
    ok((await p.inputValue('#re-name')) === '冬季オープン' && (await p.$$('#re-pool .bout')).length === 4, `${tag} edit loads the event`);
    await p.fill('#re-rank', '8'); await p.click('#re-pool .bout[data-i="3"] [data-b="del"]');
    await p.click('#re-save'); await p.waitForTimeout(200);
    st = await p.evaluate(() => globalThis.__fb.dump());
    ok(st[keys[0]].rank === 8 && st[keys[0]].pool.split('\n').filter(Boolean).length === 3 && Object.keys(st).filter(k => k.startsWith('results/')).length === 3, `${tag} edit updates the same doc`);

    /* 削除（画面内の確認） */
    await p.click('#rs-ev li:last-child [data-rs-del]');
    ok(/削除しますか/.test(await p.textContent('#rs-ev li:last-child')), `${tag} in-screen delete confirmation`);
    await p.click('#rs-ev li:last-child [data-rs-delno]');
    ok((await p.$$('#rs-ev li')).length === 3, `${tag} cancel keeps it`);
    await p.click('#rs-ev li:last-child [data-rs-del]'); await p.click('#rs-ev li:last-child [data-rs-delyes]'); await p.waitForTimeout(150);
    st = await p.evaluate(() => globalThis.__fb.dump());
    ok((await p.$$('#rs-ev li')).length === 2 && Object.keys(st).filter(k => k.startsWith('results/')).length === 2, `${tag} delete removes the doc`);
    ok(p.errs.length === 0, `${tag} no console errors ${p.errs.join(' | ')}`);

    /* 再読み込み後も残る */
    await p.context().close();
    p = await openFb(b, { w, sc, state: st });
    await ui.goResults(p); await p.waitForTimeout(200);
    ok((await p.$$('#rs-ev li')).length === 2, `${tag} events load from Firestore`);
    await p.context().close();
  }

  /* ---------- 他人は読めない・書けない（偽 Firebase のルール） ---------- */
  {
    const evBody = { name: 'X', date: '2026-12-01', weapon: 'foil', category: 'general', kind: 'ind', rank: 1, entrants: 2, ftl: '', memo: '', pool: '', de: '' };
    const p = await openFb(b, { uid: 'other', w: 1280, state: { 'results/rU/events/e1': evBody } });
    const r = await p.evaluate(async b2 => {
      const fs = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
      const db = fs.getFirestore();
      const out = {};
      out.list = (await fs.getDocs(fs.collection(db, 'results/rU/events'))).docs.length;
      try { await fs.setDoc(fs.doc(db, 'results/rU/events/e2'), b2); out.write = 'ok'; } catch (e) { out.write = e.code; }
      try { await fs.deleteDoc(fs.doc(db, 'results/rU/events/e1')); out.del = 'ok'; } catch (e) { out.del = e.code; }
      try { await fs.setDoc(fs.doc(db, 'results/other/events/e3'), { ...b2, pool: 'V\t5\t3\n' }); out.bad = 'ok'; } catch (e) { out.bad = e.code; }
      return out;
    }, evBody);
    ok(r.list === 0, 'other user cannot read someone else\'s results');
    ok(r.write === 'permission-denied' && r.del === 'permission-denied', 'other user cannot write/delete someone else\'s results');
    ok(r.bad === 'permission-denied', 'malformed pool string is rejected');
    await p.context().close();
  }

  /* ---------- claude.ai 版：data/users/<uid>/ev-<id> に保存し、他の人には見えない ---------- */
  {
    let p = await openClaude(b, { uid: 'cU', sc: 'dark' });
    await addEvent(p, { name: 'クラブ内戦', date: '2026-11-03', rank: 2, entrants: 6, pool: 'V5-2 A D3-5 B' });
    const st = await p.evaluate(() => window.__fake.dump());
    const k = Object.keys(st).filter(x => /^data\/users\/cU\/ev-/.test(x));
    ok(k.length === 1 && st[k[0]].pool === 'V\t5\t2\tA\nD\t3\t5\tB\n', 'claude: saved under data/users/<uid>/ev-<id>');
    ok(!Object.keys(st).some(x => x.startsWith('players/') && JSON.stringify(st[x]).includes('クラブ内戦')), 'claude: not in the public player card');
    ok(/2位/.test(await p.textContent('#rs-body')), 'claude: shown on the results screen');
    ok(p.errs.length === 0, `claude: no console errors ${p.errs.join(' | ')}`);
    await p.context().close();
    p = await openClaude(b, { uid: 'cV', state: st });
    await ui.goResults(p); await p.waitForTimeout(200);
    ok(/まだ大会の記録がありません/.test(await p.textContent('#rs-body')), 'claude: another user does not see it');
    await p.context().close();
  }

  /* ---------- ローカル（window.claude も Firebase もない）：localStorage ---------- */
  {
    const p = await openClaude(b, { uid: 'lU', mode: 'none', w: 390 });
    await addEvent(p, { name: '地区予選', date: '2026-11-20', rank: 5, entrants: 30 });
    const ls = await p.evaluate(() => JSON.parse(localStorage.getItem('refdrill.results.v1') || '[]'));
    ok(ls.length === 1 && ls[0].name === '地区予選', 'local: saved in localStorage');
    ok(/この端末にだけ保存/.test(await p.textContent('#rs-note')), 'local: says it is saved on this device');
    await p.reload(); await p.waitForTimeout(500);
    if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
    await ui.goResults(p); await p.waitForTimeout(150);
    ok(/地区予選/.test(await p.textContent('#rs-body')), 'local: survives reload');
    const nav = await p.$$eval('nav button', bs => ({ n: bs.length, rows: new Set(bs.map(x => Math.round(x.getBoundingClientRect().top))).size, bottom: Math.round(bs[0].getBoundingClientRect().bottom) === innerHeight, cur: (bs.find(x => x.getAttribute('aria-current') === 'page') || {}).dataset.nav }));
    ok(nav.n === 5 && nav.rows === 1 && nav.bottom && nav.cur === 'mypage', 'nav: 5 tabs in one row at the bottom (390), 大会記録 is under マイページ ' + JSON.stringify(nav));
    await p.context().close();
  }

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
