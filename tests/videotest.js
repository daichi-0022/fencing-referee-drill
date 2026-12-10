// 映像問題（index.html の「映像問題」）のテスト：一覧 → 1問を解き終えるまで
const { chromium } = require('playwright');
const path = require('path');
const fake = require('./fake.js');
const fb = require('./fbfake.js');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
const OUT = __dirname + '/t';
require('fs').mkdirSync(OUT, { recursive: true });
const vm = require('vm'), fs = require('fs');
const VD = (() => { const c = { window: {} }; vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../video-data.js'), 'utf8'), c); return c.window.VIDEO_DATA; })();
const Q = VD[0];
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;
const lock = () => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); };

async function open(b, w, sc, setup) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  if (setup) await setup(ctx);
  await ctx.addInitScript(lock);
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog'); d.dismiss(); });
  await p.goto(URL); await p.waitForTimeout(400);
  return p;
}
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= p.viewportSize().width, `no h-scroll ${p.viewportSize().width} ${n} (${sw})`); };
const ct = p => p.evaluate(() => document.getElementById('vq-v').currentTime);
const pick = (p, g, v) => p.click(`.vx-opt[data-g="${g}"][data-v="${v}"]`);
const viewed = p => p.waitForFunction(() => !document.getElementById('vq-s1').classList.contains('locked'), null, { timeout: 10000 });

(async () => {
  const b = await chromium.launch();
  for (const [w, sc] of [[390, 'light'], [1280, 'light'], [390, 'dark'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    const p = await open(b, w, sc);
    /* ナビ5項目（スマホは画面下のタブバー1段、PC はヘッダーの横並び1段） */
    const nav = await p.$$eval('nav button', bs => bs.map(x => { const r = x.getBoundingClientRect(); return [x.textContent, Math.round(r.top), r.right <= document.documentElement.clientWidth, x.scrollWidth <= x.clientWidth + 1]; }));
    ok(nav.length === 5 && nav.every(n => n[2] && n[3]) && new Set(nav.map(n => n[1])).size === 1, `${tag} nav: 5 items, ${new Set(nav.map(n => n[1])).size} row(s), no clipping`);
    await p.click('[data-nav=video]'); await p.waitForTimeout(200);
    ok((await p.$$('#vl-list .vx-item')).length === VD.length && /未挑戦/.test(await p.textContent('#vl-list')), `${tag} list: ${VD.length} item(s), 未挑戦`);
    ok(await p.$eval('#vl-list img', i => i.getAttribute('src')) === Q.poster && await p.evaluate(() => !document.getElementById('vq-v').getAttribute('src') && document.querySelectorAll('video[src]').length === 0), `${tag} list shows poster, no video loaded`);
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/video-${tag}-list.png`, fullPage: true }); await hs(p, 'list');

    /* 本番モード：1回だけ再生 → 表示灯 → 3段階 → 100点 */
    await p.click('#vl-list .vx-item');
    ok(await p.$eval('#vq-v', v => v.getAttribute('preload')) === 'metadata', `${tag} video preload=metadata`);
    ok(await p.$eval('#vq-s1', e => e.classList.contains('locked')) && await p.isHidden('#vq-ctrl'), `${tag} exam: locked, no controls`);
    await p.click('#vq-play');
    await viewed(p);
    const tStop = await ct(p);
    ok(Math.abs(tStop - Q.out) < 0.08 && await p.isHidden('#vq-play'), `${tag} exam: played in→out once (stopped ${tStop.toFixed(3)} / out ${Q.out})`);
    ok(await p.$$eval('#vq-board .vx-lamp.on', x => x.length) === 2, `${tag} lamps after video`);
    await pick(p, 'point', Q.answer.point); await pick(p, 'phrase', Q.answer.phrase); await pick(p, 'card', Q.answer.card ? `${Q.answer.card.color}-${Q.answer.card.to}` : 'none');
    await p.click('#vq-grade'); await p.waitForTimeout(300);
    ok((await p.textContent('#vq-score')).startsWith('100'), `${tag} exam: 100 points`);
    ok(await p.isHidden('#vq-marks') && (await p.$$('.vx-pin')).length === (Q.marks.length), `${tag} marks section hidden when marks empty`);
    ok(/最高点 100点/.test(await p.textContent('#vq-sub')), `${tag} record saved message`);
    await p.click('#vq-b-next'); await p.waitForTimeout(200);
    ok(Math.abs(await ct(p) - tStop - 1 / 60) < 0.003, `${tag} frame step after grading`);
    await p.screenshot({ path: `${OUT}/video-${tag}-exam.png`, fullPage: true }); await hs(p, 'exam');

    /* 練習モード：コマ送り、範囲再生、部分点 */
    await p.click('[data-vmode=practice]'); await p.waitForTimeout(200);
    ok(!(await p.isHidden('#vq-ctrl')) && await p.isHidden('#vq-result'), `${tag} practice: controls, reset`);
    await p.click('[data-vrate="0.5"]'); ok(await p.evaluate(() => document.getElementById('vq-v').playbackRate) === 0.5, `${tag} 0.5x`);
    const t0 = await ct(p); await p.click('#vq-b-next'); await p.click('#vq-b-next'); await p.waitForTimeout(200);
    ok(Math.abs(await ct(p) - t0 - 2 / 60) < 0.003, `${tag} practice: 2 frames forward`);
    await p.click('[data-vrate="1"]'); await p.click('#vq-b-again'); await viewed(p);
    await pick(p, 'point', Q.answer.point); await pick(p, 'phrase', 'atk-l'); await pick(p, 'card', 'yellow-left');
    await p.click('#vq-grade'); await p.waitForTimeout(300);
    ok((await p.textContent('#vq-score')).startsWith('50') && await p.$$eval('.vx-opt.ng', x => x.length) === 2, `${tag} practice: partial 50`);
    ok(/最高点 100点（2回目）/.test(await p.textContent('#vq-sub')), `${tag} best kept at 100 after lower score`);
    await p.screenshot({ path: `${OUT}/video-${tag}-practice.png`, fullPage: true }); await hs(p, 'practice');
    await p.click('#vq-back'); await p.waitForTimeout(150);
    ok(/最高点\s*100\s*点/.test(await p.textContent('#vl-list')), `${tag} list shows best 100`);
    await p.reload(); await p.waitForTimeout(400); await p.click('[data-nav=video]');
    ok(/最高点\s*100\s*点/.test(await p.textContent('#vl-list')), `${tag} record persists after reload (localStorage)`);
    const rec = await p.evaluate(id => JSON.parse(localStorage.getItem('refdrill.v1')).stats['v:' + id], Q.id);
    ok(JSON.stringify(rec) === '{"n":2,"c":1,"last":50,"b":100}', `${tag} stored as perQuestion v:<id> ${JSON.stringify(rec)}`);
    await p.click('[data-nav=home]'); await p.waitForTimeout(100);
    ok(/まず10問/.test(await p.textContent('#home-go')), `${tag} drill home: video records not counted as drill questions (still the first-time card)`);
    ok(p.errs.length === 0, `${tag} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* video-data.js が無い・空：準備中 */
  {
    const p = await open(b, 390, 'light', ctx => ctx.addInitScript(() => Object.defineProperty(window, 'VIDEO_DATA', { get: () => undefined, set() {}, configurable: true })));
    await p.click('[data-nav=video]');
    ok(!(await p.isHidden('#vl-empty')) && /準備中/.test(await p.textContent('#vl-empty')) && (await p.$$('#vl-list li')).length === 0, 'no video-data.js: 準備中');
    ok(p.errs.length === 0, 'empty console clean ' + p.errs.join(' | '));
    await p.context().close();
  }

  /* claude.ai 版：data/users/<uid>/stats の perQuestion に保存（ランキングには入らない） */
  {
    const p = await open(b, 1280, 'light', ctx => ctx.addInitScript(fake, { mode: 'ok', uid: 'u_v', names: { u_v: 'V' }, state: {} }));
    await p.click('[data-nav=video]'); await p.click('#vl-list .vx-item'); await p.click('#vq-play'); await viewed(p);
    await pick(p, 'point', 'left'); await pick(p, 'phrase', 'atk-l'); await pick(p, 'card', 'none'); await p.click('#vq-grade'); await p.waitForTimeout(500);
    const st = await p.evaluate(() => window.__fake.dump());
    const r = st['data/users/u_v/stats'] && st['data/users/u_v/stats'].perQuestion['v:' + Q.id];
    ok(r && r.n === 1 && r.c === 0 && r.last === 20 && r.b === 20, 'claude: record in data/users/<uid>/stats ' + JSON.stringify(r));
    ok(!st['players/u_v'] || (!st['players/u_v'].best && !st['players/u_v'].weekly), 'claude: no ranking record (card only has daily progress / XP)');
    ok(p.errs.length === 0, 'claude console clean ' + p.errs.join(' | '));
    await p.context().close();
  }

  /* Firebase 版：privateStats/<uid> の perQuestion に保存（ルールの写しを通る） */
  {
    const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
    const p = await open(b, 390, 'dark', async ctx => {
      await ctx.addInitScript(fb.init, { config: CONFIG, uid: 'fbV', state: {}, signedIn: true });
      await ctx.route('https://www.gstatic.com/firebasejs/**', route => { const n = route.request().url().split('/').pop(); route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
    });
    if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
    await p.click('[data-nav=video]'); await p.click('#vl-list .vx-item'); await p.click('#vq-play'); await viewed(p);
    await pick(p, 'point', Q.answer.point); await pick(p, 'phrase', Q.answer.phrase); await pick(p, 'card', 'none'); await p.click('#vq-grade'); await p.waitForTimeout(500);
    const st = await p.evaluate(() => globalThis.__fb.dump());
    const r = st['privateStats/fbV'] && st['privateStats/fbV'].perQuestion['v:' + Q.id];
    ok(r && r.n === 1 && r.c === 1 && r.last === 100 && (await p.evaluate(() => globalThis.__fb.denied)).length === 0, 'firebase: record in privateStats (rules mirror ok) ' + JSON.stringify(r));
    ok(!st['players/fbV'] || (!st['players/fbV'].best && !st['players/fbV'].weekly && st['players/fbV'].todayCount === 1), 'firebase: no ranking record (only daily progress / XP on the card)');
    ok(p.errs.length === 0, 'firebase console clean ' + p.errs.join(' | '));
    await p.context().close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
