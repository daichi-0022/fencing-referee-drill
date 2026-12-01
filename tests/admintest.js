// 作問ツール（admin.html：YouTube ＋ Firestore）と、本体アプリの YouTube 映像問題のテスト
// 実際の YouTube と Firebase にはつながない：iframe_api と Firebase SDK を page.route で偽物に差し替える
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const fb = require('./fbfake.js');
const yt = require('./ytfake.js');
const ROOT = path.resolve(__dirname, '..');
const ADMIN = 'file://' + path.join(ROOT, 'admin.html');
const INDEX = 'file://' + path.join(ROOT, 'index.html');
const OUT = path.join(__dirname, 't');
fs.mkdirSync(OUT, { recursive: true });
const JPG = fs.readFileSync(fs.readdirSync(path.join(ROOT, 'videos')).filter(f => f.endsWith('.jpg')).map(f => path.join(ROOT, 'videos', f))[0]);
const CONFIG = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo-referee', appId: '1:1:web:1' };
const YTID = 'AbCdEfGhIj0', YTBAD = 'Blocked0001';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;

async function open(b, url, w, sc, fbcfg, ytcfg, extra) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  const req = [];
  if (fbcfg) {
    await ctx.addInitScript(fb.init, fbcfg);
    await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); req.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  } else await ctx.addInitScript(() => { if (!('FIREBASE_CONFIG' in window)) Object.defineProperty(window, 'FIREBASE_CONFIG', { value: undefined, writable: false, configurable: true }); });
  await ctx.addInitScript(yt.init, ytcfg || { speed: 4 });
  await ctx.route('https://www.youtube.com/iframe_api', r => { req.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/javascript', body: yt.source }); });
  await ctx.route('https://i.ytimg.com/**', r => { req.push(r.request().url()); r.fulfill({ status: 200, contentType: 'image/jpeg', body: JPG }); });
  if (extra) await extra(ctx);
  const p = await ctx.newPage(); p.req = req; p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.goto(url); await p.waitForTimeout(400);
  return p;
}
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= p.viewportSize().width, `no h-scroll ${p.viewportSize().width} ${n} (${sw})`); };
const dump = p => p.evaluate(() => globalThis.__fb.dump());
const seek = async (p, t) => { await p.evaluate(t => { const s = document.getElementById('seekbar'); s.value = t; s.dispatchEvent(new Event('input', { bubbles: true })); }, t); await p.waitForTimeout(150); };
const saved = p => p.waitForFunction(() => /保存しました/.test(document.getElementById('save-t').textContent), null, { timeout: 8000 }).then(() => true, () => false);
const vqDocs = st => Object.entries(st).filter(([k]) => k.startsWith('videoQuestions/'));

(async () => {
  const b = await chromium.launch();
  let shared = null;
  for (const [w, sc] of [[1280, 'light'], [390, 'dark'], [390, 'light'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    const state = { 'admins/gAdmin': {} };
    /* ---- 作問の流れ：ログイン → 新規作成 → 下書き保存 ---- */
    let p = await open(b, ADMIN, w, sc, { config: CONFIG, uid: 'x', state, google: { uid: 'gAdmin', name: '管理者' } });
    ok(!(await p.isHidden('#v-login')), `${tag} login screen`);
    await p.click('#b-login'); await p.waitForSelector('#v-list:not([hidden])');
    ok(/まだ問題はありません/.test(await p.textContent('#list-msg')), `${tag} admin: empty list`);
    await p.click('#b-new'); await p.waitForSelector('#v-edit:not([hidden])');
    ok(await saved(p), `${tag} new question saved as draft immediately`);
    let st = await dump(p); const [docPath, d0] = vqDocs(st)[0] || [];
    ok(d0 && d0.status === 'draft' && d0.createdBy === 'gAdmin' && d0.youtubeId === '' && d0.marks === '', `${tag} draft doc created (${docPath})`);
    await p.screenshot({ path: `${OUT}/admin-${tag}-step1.png`, fullPage: true }); await hs(p, 'step1');

    /* ① 動画（URL の形式いろいろ） */
    for (const [u, want] of [[`https://www.youtube.com/watch?v=${YTID}&t=3s`, YTID], [`https://youtube.com/shorts/${YTID}?feature=share`, YTID], ['https://example.com/x', null], [`https://youtu.be/${YTID}?si=abc`, YTID]]) {
      await p.fill('#yt-url', u); await p.waitForTimeout(50);
      const m = await p.textContent('#url-msg');
      ok(want ? m.includes(want) : /読み取れません/.test(m), `${tag} URL parse: ${u.split('/')[2]}${u.includes('shorts') ? ' shorts' : u.includes('watch') ? ' watch' : ''}`);
    }
    await p.waitForSelector('#yt-host iframe[data-yt]');
    ok(p.req.some(u => u.includes('iframe_api')), `${tag} YouTube API loaded`);
    await p.click('[data-weapon=foil]');
    await p.click('#b-fwd');
    /* ② 範囲と印 */
    await seek(p, 1.0); await p.click('#b-in');
    await seek(p, 4.0); await p.click('#b-out');
    ok(/1\.000 〜 4\.000/.test(await p.textContent('#range-t')) && await p.isVisible('#band'), `${tag} アレ/アルト`);
    await seek(p, 0.5); await p.click('#b-mark');
    ok(/外なので/.test(await p.textContent('#mark-msg')), `${tag} mark outside range rejected`);
    await seek(p, 2.0); await p.selectOption('#preset', '左 準備動作'); await p.click('#b-mark');
    await seek(p, 3.0); await p.fill('#free', '右 ポワント・アン・リーニュ'); await p.click('#b-mark');
    await seek(p, 2.5); await p.click('#b-mark');
    ok((await p.$$('#marks li[data-i]')).length === 3, `${tag} 3 marks`);
    await p.click('#marks li[data-i="1"] [data-act=del]');
    await p.fill('#marks li[data-i="0"] input', '左 準備動作（編集）');
    await p.click('#marks li[data-i="1"] [data-act=jump]'); await p.waitForTimeout(150);
    await p.click('#b-next'); await p.waitForTimeout(150);
    ok(Math.abs(+(await p.textContent('#t-sec')) - (3 + 1 / 30)) < 0.002, `${tag} frame step 1/30 (${await p.textContent('#t-sec')})`);
    ok(/目安/.test(await p.textContent('.tdisp')), `${tag} frame-step precision note`);
    await p.click('#b-range'); await p.waitForTimeout(1300);
    const stopT = await p.evaluate(() => window.__yt.players.at(-1).getCurrentTime());
    ok(Math.abs(stopT - 4) < 0.1, `${tag} 範囲だけ再生 stops at アルト (${stopT.toFixed(2)})`);
    await p.screenshot({ path: `${OUT}/admin-${tag}-step2.png`, fullPage: true }); await hs(p, 'step2');
    /* ③ 正解と解説 */
    await p.click('#b-fwd');
    await p.click('[data-lamp-left=white]'); await p.click('[data-lamp-right=green]');
    await p.click('[data-point=right]'); await p.click('[data-phrase=pal-r]'); await p.click('[data-card=none]');
    await p.fill('#title', 'テスト ' + tag); await p.fill('#explanation', '途中まで書いた解説');
    ok(await saved(p), `${tag} autosave within a few seconds`);
    st = await dump(p); let d1 = st[docPath];
    ok(d1.youtubeId === YTID && d1.in === 1 && d1.out === 4 && d1.marks === '2\t左 準備動作（編集）\n3\t右 ポワント・アン・リーニュ\n' && d1.answer.phrase === 'pal-r' && d1.answer.card === 'none' && d1.status === 'draft', `${tag} draft contents in Firestore`);
    await p.screenshot({ path: `${OUT}/admin-${tag}-step3.png`, fullPage: true }); await hs(p, 'step3');
    ok(p.errs.length === 0, `${tag} admin console clean (1) ` + p.errs.join(' | '));
    await p.context().close();

    /* ---- 再読み込みして続きを編集 → 公開 ---- */
    p = await open(b, ADMIN, w, sc, { config: CONFIG, uid: 'x', state: st, google: { uid: 'gAdmin', name: '管理者' }, googleSignedIn: true });
    await p.waitForSelector('#v-list:not([hidden])');
    ok((await p.$$('#qlist li')).length === 1 && /下書き/.test(await p.textContent('#qlist')), `${tag} list shows the draft after reload`);
    await p.click('#qlist [data-open]'); await p.waitForSelector('#v-edit:not([hidden])');
    ok(await p.getAttribute('#steps [data-step="2"]', 'aria-current') === 'step', `${tag} resumes at step 2`);
    ok((await p.$$('#marks li[data-i]')).length === 2 && /1\.000 〜 4\.000/.test(await p.textContent('#range-t')), `${tag} range and marks restored`);
    await p.click('#steps [data-step="3"]');
    ok(await p.inputValue('#explanation') === '途中まで書いた解説' && await p.getAttribute('[data-phrase=pal-r]', 'aria-pressed') === 'true', `${tag} answers restored`);
    await p.fill('#explanation', '左は準備動作の段階。右のポワント・アン・リーニュが成立し、右に1点。');
    await p.click('#b-save'); ok(await saved(p), `${tag} 下書き保存 button`);
    await p.click('#b-fwd');
    ok(await p.isDisabled('#b-publish') && /同意/.test(await p.textContent('#checks')), `${tag} cannot publish without consent`);
    await p.check('#consent');
    ok(!(await p.isDisabled('#b-publish')), `${tag} publish enabled when complete`);
    /* 学習者として試す */
    await p.click('#b-preview'); await p.waitForSelector('#pv:not([hidden])');
    await p.waitForSelector('#pv-yt-host iframe'); await p.waitForTimeout(150);
    await p.click('#pv-play');
    await p.waitForFunction(() => !document.getElementById('pv-s1').classList.contains('locked'), null, { timeout: 8000 });
    ok(await p.$$eval('#pv-board .lamp.on', x => x.length) === 2, `${tag} preview lamps`);
    await p.click('#pv [data-g=point][data-v=right]'); await p.click('#pv [data-g=phrase][data-v=pal-r]'); await p.click('#pv [data-g=card][data-v=none]');
    await p.click('#pv-grade');
    ok((await p.textContent('#pv-score')).startsWith('100') && (await p.$$('#pv-marks li')).length === 2, `${tag} preview graded 100`);
    await p.screenshot({ path: `${OUT}/admin-${tag}-preview.png` }); await hs(p, 'preview');
    await p.click('#pv-close');
    await p.click('#b-publish'); await p.waitForTimeout(400);
    st = await dump(p);
    ok(st[docPath].status === 'published' && /公開しました/.test(await p.textContent('#pub-msg')) && !(await p.isHidden('#b-unpublish')), `${tag} published`);
    await p.screenshot({ path: `${OUT}/admin-${tag}-step4.png`, fullPage: true }); await hs(p, 'step4');
    /* 公開中に必須を消すと保存しない */
    await p.click('#steps [data-step="3"]'); await p.fill('#explanation', ''); await p.click('#b-save'); await p.waitForTimeout(300);
    ok(/公開中のため保存できません/.test(await p.textContent('#save-t')) && (await dump(p))[docPath].explanation.length > 0, `${tag} published question is not saved incomplete`);
    await p.fill('#explanation', st[docPath].explanation); await p.click('#b-save'); await saved(p);
    /* 非公開に戻す → もう一度公開 */
    await p.click('#steps [data-step="4"]'); await p.click('#b-unpublish'); await p.waitForTimeout(300);
    ok((await dump(p))[docPath].status === 'draft', `${tag} unpublish`);
    await p.click('#b-publish'); await p.waitForTimeout(300);
    ok((await dump(p))[docPath].status === 'published', `${tag} publish again`);
    /* 削除（画面内で確認） */
    await p.click('#b-list'); await p.waitForSelector('#v-list:not([hidden])');
    await p.click('#b-new'); await p.waitForSelector('#v-edit:not([hidden])'); await saved(p);
    const before = vqDocs(await dump(p)).length;
    await p.click('#steps [data-step="4"]'); await p.click('#b-delete');
    ok(!(await p.isHidden('#del-confirm')) && vqDocs(await dump(p)).length === before, `${tag} delete asks for confirmation`);
    await p.click('#b-del-yes'); await p.waitForSelector('#v-list:not([hidden])');
    ok(vqDocs(await dump(p)).length === before - 1 && (await p.$$('#qlist li')).length === 1, `${tag} deleted`);
    ok(p.errs.length === 0, `${tag} admin console clean (2) ` + p.errs.join(' | '));
    st = await dump(p);
    await p.context().close();
    if (!shared) shared = st;

    /* ---- 本体アプリ：公開した YouTube 問題が出る（下書きは出ない） ---- */
    st['videoQuestions/vq-draft'] = { ...st[docPath], status: 'draft', title: '下書きの問題' };
    st['videoQuestions/vq-blocked'] = { ...st[docPath], youtubeId: YTBAD, title: '埋め込み不可の問題' };
    p = await open(b, INDEX, w, sc, { config: CONFIG, uid: 'anonU', state: st, signedIn: true }, { speed: 4, errors: { [YTBAD]: 150 } });
    if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
    ok(!p.req.some(u => u.includes('iframe_api')), `${tag} index: iframe_api not loaded on start`);
    await p.click('[data-nav=video]');
    await p.waitForFunction(() => document.querySelectorAll('#vl-list .vx-item').length >= 3, null, { timeout: 5000 }).catch(() => {});
    const titles = await p.$$eval('#vl-list .vx-meta b', x => x.map(e => e.textContent));
    ok(titles.includes('テスト ' + tag) && !titles.includes('下書きの問題') && titles.some(t => /フルーレ：/.test(t)), `${tag} index list: published YouTube + mp4, no draft (${titles.length})`);
    ok(!p.req.some(u => u.includes('iframe_api')), `${tag} index: iframe_api not loaded by the list`);
    await p.screenshot({ path: `${OUT}/yt-${tag}-list.png`, fullPage: true }); await hs(p, 'yt list');
    const idx = titles.indexOf('テスト ' + tag);
    await p.click(`#vl-list li:nth-child(${idx + 1}) .vx-item`);
    await p.waitForSelector('#vq-yt iframe[data-yt]');
    ok(p.req.some(u => u.includes('iframe_api')), `${tag} index: iframe_api loaded when opening a YouTube question`);
    await p.waitForFunction(() => !document.getElementById('vq-play').disabled);
    await p.click('#vq-play');
    await p.waitForFunction(() => !document.getElementById('vq-s1').classList.contains('locked'), null, { timeout: 8000 });
    const tEnd = await p.evaluate(() => window.__yt.players.at(-1).getCurrentTime());
    ok(Math.abs(tEnd - 4) < 0.1 && await p.isHidden('#vq-play'), `${tag} exam: in→out once (${tEnd.toFixed(2)})`);
    ok(await p.$$eval('#vq-board .vx-lamp.on', x => x.length) === 2, `${tag} lamps`);
    await p.click('.vx-opt[data-g=point][data-v=right]'); await p.click('.vx-opt[data-g=phrase][data-v=pal-r]'); await p.click('.vx-opt[data-g=card][data-v=none]');
    await p.click('#vq-grade'); await p.waitForTimeout(400);
    ok((await p.textContent('#vq-score')).startsWith('100') && (await p.$$('#vq-marks li')).length === 2, `${tag} graded 100, marks shown`);
    await p.click('#vq-marks li:nth-child(2) button'); await p.waitForTimeout(200);
    ok(Math.abs(await p.evaluate(() => window.__yt.players.at(-1).getCurrentTime()) - 3) < 0.01 && (await p.evaluate(() => window.__yt.calls.some(c => c[0] === 'rate' && c[1] === 0.25))), `${tag} mark jump + 0.25x`);
    const recId = docPath.split('/')[1];
    const rec = (await dump(p))['privateStats/anonU']?.perQuestion?.['v:' + recId];
    ok(rec && rec.n === 1 && rec.b === 100, `${tag} record in privateStats ` + JSON.stringify(rec));
    await p.screenshot({ path: `${OUT}/yt-${tag}-graded.png`, fullPage: true }); await hs(p, 'yt graded');
    /* 練習モード：速度・コマ送り */
    await p.click('[data-vmode=practice]'); await p.waitForTimeout(150);
    await p.click('[data-vrate="0.5"]');
    ok(await p.evaluate(() => window.__yt.players.at(-1).r) === 0.5, `${tag} practice 0.5x`);
    const t0 = await p.evaluate(() => window.__yt.players.at(-1).getCurrentTime());
    await p.click('#vq-b-next'); await p.waitForTimeout(150);
    ok(Math.abs(await p.evaluate(() => window.__yt.players.at(-1).getCurrentTime()) - t0 - 1 / 30) < 0.002, `${tag} practice frame step (1/30)`);
    /* 埋め込みが拒否された動画 */
    await p.click('#vq-back'); await p.waitForTimeout(150);
    const titles2 = await p.$$eval('#vl-list .vx-meta b', x => x.map(e => e.textContent));
    await p.click(`#vl-list li:nth-child(${titles2.indexOf('埋め込み不可の問題') + 1}) .vx-item`);
    await p.waitForFunction(() => !document.getElementById('vq-msg').hidden, null, { timeout: 5000 }).catch(() => {});
    ok(/この映像は再生できません/.test(await p.textContent('#vq-msg')) && !(await p.$eval('#vq-s1', e => e.classList.contains('locked'))), `${tag} YouTube error 150 → message, answers available`);
    await p.click('#vq-back');
    ok(await p.evaluate(() => document.querySelectorAll('#vq-yt iframe').length) === 0, `${tag} player destroyed when leaving`);
    ok(p.errs.length === 0, `${tag} index console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* ---- 管理者でない人：uid の案内、書き込みは拒否 ---- */
  {
    const p = await open(b, ADMIN, 390, 'light', { config: CONFIG, uid: 'x', state: { 'admins/gAdmin': {}, ...Object.fromEntries(vqDocs(shared)), 'videoQuestions/vq-hidden': { ...vqDocs(shared)[0][1], status: 'draft' } }, google: { uid: 'gStranger', name: '他の人' }, popupFails: true });
    await p.click('#b-login'); await p.waitForSelector('#v-notadmin:not([hidden])');
    ok((await p.textContent('#my-uid')) === 'gStranger' && /admins\/&lt;uid&gt;|admins\/<uid>/.test(await p.innerHTML('#v-notadmin')), 'non-admin: uid and guidance shown');
    ok(await p.evaluate(() => globalThis.__fb.redirects) === 1, 'popup blocked → falls back to signInWithRedirect');
    await p.click('#b-copyuid'); await p.waitForFunction(() => document.getElementById('copy-msg').textContent !== '', null, { timeout: 3000 }).catch(() => {});
    ok(/コピー|選択/.test(await p.textContent('#copy-msg')), 'non-admin: copy uid (' + await p.textContent('#copy-msg') + ')');
    const denied = await p.evaluate(async () => { try { await globalThis.__fb.set('videoQuestions/x1', { youtubeId: '', in: null, out: null, fps: 30, weapon: 'foil', lamps: { left: null, right: null }, answer: { point: null, phrase: null, card: null }, marks: '', title: '', explanation: '', rule: '', consent: false, status: 'draft', createdBy: 'gStranger', createdAt: 'x', updatedAt: 'x' }); return false; } catch (e) { return e.code === 'permission-denied'; } });
    ok(denied, 'non-admin: write denied');
    const vis = await p.evaluate(() => { const d = globalThis.__fb.dump(); return Object.keys(d).filter(k => k.startsWith('videoQuestions/')).map(k => [globalThis.__fb.readable(k), d[k].status]); });
    ok(vis.some(v => v[1] === 'draft') && vis.some(v => v[1] === 'published') && vis.every(([r, s]) => r === (s === 'published')), 'non-admin: can read published only (rules mirror) ' + JSON.stringify(vis));
    await p.screenshot({ path: `${OUT}/admin-notadmin-390.png`, fullPage: true }); await hs(p, 'notadmin');
    ok(p.errs.length === 0, 'non-admin console clean ' + p.errs.join(' | '));
    await p.context().close();
  }

  /* ---- Firebase が無い（localStorage 版）：YouTube の問題は出さず、iframe_api も読まない ---- */
  {
    const p = await open(b, INDEX, 390, 'light', null);
    await p.click('[data-nav=video]'); await p.waitForTimeout(500);
    const n = await p.$$eval('#vl-list .vx-item', x => x.length);
    ok(n === 1 && !p.req.some(u => u.includes('iframe_api') || u.includes('ytimg')), `local: only mp4 (${n}), no YouTube requests`);
    ok(p.errs.length === 0, 'local console clean ' + p.errs.join(' | '));
    await p.context().close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
