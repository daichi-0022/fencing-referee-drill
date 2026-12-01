// 作問ツール（開発者向け・非公開：/home/user/author-tool/index.html）と取り込みスクリプト（tools/import-video.js）のテスト
// 使い方：node tests/authortest.js  （AUTHOR_URL でツールの場所、CLIP で動画を変えられる。動画はリポジトリには入れない）
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const URL = process.env.AUTHOR_URL || 'file:///home/user/author-tool/index.html';
const CLIP = process.env.CLIP || '/home/user/video-proto/clip001.mp4';
const OUT = path.join(__dirname, 't');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'author-'));
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const OTHER = path.join(TMP, 'other-name.mp4'); fs.copyFileSync(CLIP, OTHER);

async function open(ctx) {
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('dialog', d => { p.errs.push('dialog ' + d.message()); d.dismiss(); });
  await p.goto(URL); await p.waitForTimeout(300);
  return p;
}
const loadClip = async (p, f = CLIP) => { await p.setInputFiles('#file', f); await p.waitForFunction(() => !document.getElementById('seekbar').disabled, null, { timeout: 10000 }); };
const seek = (p, t) => p.evaluate(t => { const s = document.getElementById('seekbar'); s.value = t; s.dispatchEvent(new Event('input', { bubbles: true })); }, t).then(() => p.waitForFunction(t => Math.abs(document.getElementById('v').currentTime - t) < 0.01 && !document.getElementById('v').seeking, t));
const hs = async (p, n) => { const sw = await p.evaluate(() => document.documentElement.scrollWidth); ok(sw <= p.viewportSize().width, `no h-scroll ${p.viewportSize().width} ${n} (${sw})`); };
async function noDownload(p, fn) { const d = p.waitForEvent('download', { timeout: 1200 }).then(() => true, () => false); await fn(); return !(await d); }
async function getDownload(p, fn) { const [d] = await Promise.all([p.waitForEvent('download'), fn()]); const f = path.join(TMP, d.suggestedFilename()); await d.saveAs(f); return { name: d.suggestedFilename(), json: JSON.parse(fs.readFileSync(f, 'utf8')), file: f }; }

(async () => {
  const b = await chromium.launch();
  let exportedFile = null, arrayFile = null;
  for (const [w, sc] of [[1280, 'light'], [390, 'light'], [1280, 'dark'], [390, 'dark']]) {
    const tag = `${w}-${sc}`;
    const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc, acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    let p = await open(ctx);
    await p.screenshot({ path: `${OUT}/author-${tag}-empty.png`, fullPage: true }); await hs(p, 'empty');
    await loadClip(p);
    ok(await p.isHidden('#codec-warn'), `${tag} H.264 clip loads`);

    /* 切り出し範囲 */
    await seek(p, 0.5); await p.click('#b-in');
    await seek(p, 2.9); await p.click('#b-out');
    ok(/0\.500 〜 2\.900/.test(await p.textContent('#range-t')) && await p.isVisible('#band'), `${tag} アレ/アルト set, band shown`);
    await p.click('#b-range'); await p.waitForTimeout(3200);
    const tEnd = await p.evaluate(() => document.getElementById('v').currentTime);
    ok(Math.abs(tEnd - 2.9) < 0.1 && await p.evaluate(() => document.getElementById('v').paused), `${tag} 範囲だけ再生 stops at アルト (${tEnd.toFixed(3)})`);

    /* 印 */
    await seek(p, 0.2); await p.click('#b-mark');
    ok(/外なので/.test(await p.textContent('#mark-msg')) && (await p.$$('#marks li[data-i]')).length === 0, `${tag} mark outside range rejected`);
    await seek(p, 1.5); await p.fill('#free', '右 パラード（テスト）'); await p.click('#b-mark');
    await seek(p, 1.0); await p.selectOption('#preset', '左 攻撃開始'); await p.click('#b-mark');
    await seek(p, 1.2); await p.click('#b-mark');
    let labels = await p.$$eval('#marks li[data-i] input', x => x.map(i => i.value));
    let times = await p.$$eval('#marks li[data-i] .t', x => x.map(i => i.textContent));
    ok(labels.length === 3 && times.join('|') === '1・1.000|2・1.200|3・1.500' && labels[0] === '左 攻撃開始' && labels[2] === '右 パラード（テスト）', `${tag} marks sorted by time: ${times.join(' ')}`);
    await p.fill('#marks li[data-i="1"] input', '左 ルミーズ（編集）');
    await p.click('#marks li[data-i="1"] [data-act=del]');
    labels = await p.$$eval('#marks li[data-i] input', x => x.map(i => i.value));
    ok(labels.join('|') === '左 攻撃開始|右 パラード（テスト）', `${tag} mark deleted`);
    await p.fill('#marks li[data-i="0"] input', '左 攻撃開始（編集）');
    await p.click('#marks li[data-i="1"] [data-act=jump]'); await p.waitForTimeout(150);
    await p.click('#b-next'); await p.waitForTimeout(150);
    ok(await p.textContent('#t-sec') === '1.517', `${tag} jump to mark + 1コマ進む (${await p.textContent('#t-sec')})`);
    await p.keyboard.press(','); await p.waitForTimeout(150);
    ok(await p.textContent('#t-sec') === '1.500', `${tag} key "," steps back`);
    await p.click('#marks li[data-i="1"] [data-act=here]');
    ok((await p.$$('.pin')).length === 2, `${tag} pins on seek bar`);

    /* 種目・表示灯・正解 */
    await p.click('[data-weapon=epee]');
    ok(await p.$('[data-lamp-left=white]') === null && await p.$('[data-point=both]') !== null && await p.$('[data-phrase=double]') !== null && await p.$('[data-phrase=nv]') === null, `${tag} epee: no white lamp, 両者 + クー・ドゥブル`);
    await p.click('[data-weapon=sabre]');
    ok(await p.$('[data-phrase=nv]') === null && await p.$('[data-phrase=simul]') !== null && await p.$('[data-point=both]') === null, `${tag} sabre: no ノンヴァラブル`);
    await p.click('[data-weapon=foil]');
    await p.click('[data-lamp-left=white]'); await p.click('[data-lamp-right=green]');
    await p.click('[data-point=right]'); await p.click('[data-phrase=pr-r]'); await p.click('[data-card=none]');
    await p.fill('#title', 'テスト問題 ' + tag); await p.fill('#explanation', '左のアタックは無効面。右のパラード・リポストが有効。'); await p.fill('#rule', 't.84'); await p.fill('#author', 'テスト作成者');

    /* 同意なし → 書き出せない */
    ok(await noDownload(p, () => p.click('#b-save')) && /同意/.test(await p.textContent('#errs')), `${tag} cannot export without consent`);
    await p.click('#b-copy'); ok(/同意/.test(await p.textContent('#errs')) && await p.isHidden('#json-out'), `${tag} copy also blocked without consent`);
    await p.check('#consent');
    const dl = await getDownload(p, () => p.click('#b-save'));
    const j = dl.json;
    const keys = 'version,id,sourceFile,fps,in,out,weapon,lamps,answer,marks,title,explanation,rule,author,consent,createdAt';
    ok(Object.keys(j).join(',') === keys, `${tag} JSON keys`);
    ok(j.version === 1 && /^v-\d{8}-\d{6}$/.test(j.id) && dl.name === j.id + '.json' && j.sourceFile === 'clip001.mp4' && j.fps === 60 && j.in === 0.5 && j.out === 2.9 && j.weapon === 'foil', `${tag} JSON header values`);
    ok(JSON.stringify(j.lamps) === '{"left":"white","right":"green"}' && JSON.stringify(j.answer) === '{"point":"right","phrase":"pr-r","card":null}', `${tag} JSON lamps/answer`);
    ok(JSON.stringify(j.marks) === '[{"t":1,"label":"左 攻撃開始（編集）"},{"t":1.5,"label":"右 パラード（テスト）"}]', `${tag} JSON marks ` + JSON.stringify(j.marks));
    ok(j.consent === true && j.rule === 't.84' && j.author === 'テスト作成者' && !isNaN(Date.parse(j.createdAt)), `${tag} JSON text fields`);
    ok(/一緒に送ってください/.test(await p.textContent('#done')), `${tag} guidance after export`);
    await p.click('#b-copy'); await p.waitForTimeout(150);
    ok(/コピー/.test(await p.textContent('#done')) && JSON.parse(await p.textContent('#json-out')).id === j.id, `${tag} copy JSON`);
    if (!exportedFile) exportedFile = dl.file;
    await p.screenshot({ path: `${OUT}/author-${tag}-filled.png`, fullPage: true }); await hs(p, 'filled');

    /* 一覧とまとめて保存 */
    await p.click('#b-add');
    ok((await p.$$('#plist li')).length === 1, `${tag} added to list`);
    const all = await getDownload(p, () => p.click('#b-all'));
    ok(Array.isArray(all.json) && all.json.length === 1 && all.json[0].id === j.id, `${tag} まとめて保存 = JSON array`);
    if (!arrayFile) arrayFile = all.file;

    /* プレビュー（学習者として試す） */
    await p.click('#b-preview');
    ok(!(await p.isHidden('#pv')) && await p.$eval('#pv-s1', e => e.classList.contains('locked')), `${tag} preview opens, answers locked`);
    await p.click('#pv-play');
    await p.waitForFunction(() => !document.getElementById('pv-s1').classList.contains('locked'), null, { timeout: 8000 });
    const pt = await p.evaluate(() => document.getElementById('pvv').currentTime);
    ok(Math.abs(pt - 2.9) < 0.1, `${tag} preview plays only the range (stopped at ${pt.toFixed(3)})`);
    ok(await p.$$eval('#pv-board .lamp.on', x => x.length) === 2, `${tag} preview lamps`);
    await p.click('#pv [data-g=point][data-v=right]'); await p.click('#pv [data-g=phrase][data-v=pr-r]'); await p.click('#pv [data-g=card][data-v=none]');
    await p.click('#pv-grade');
    ok((await p.textContent('#pv-score')).startsWith('100') && (await p.$$('#pv-marks li')).length === 2, `${tag} preview grading + marks`);
    await p.click('#pv-marks li:nth-child(2) button'); await p.waitForTimeout(200);
    ok(Math.abs(await p.evaluate(() => document.getElementById('pvv').currentTime) - 1.5) < 0.02, `${tag} preview mark jump`);
    await p.screenshot({ path: `${OUT}/author-${tag}-preview.png`, fullPage: false }); await hs(p, 'preview');
    await p.click('#pv-close');

    /* 下書きの復元 */
    await p.reload(); await p.waitForTimeout(300);
    ok(!(await p.isHidden('#draft-info')) && /clip001\.mp4/.test(await p.textContent('#draft-info')), `${tag} draft restored notice`);
    ok(await p.inputValue('#explanation') === '左のアタックは無効面。右のパラード・リポストが有効。' && (await p.$$('#marks li[data-i]')).length === 2 && await p.isChecked('#consent') && await p.getAttribute('[data-phrase=pr-r]', 'aria-pressed') === 'true' && /0\.500 〜 2\.900/.test(await p.textContent('#range-t')), `${tag} draft fields restored`);
    ok((await p.$$('#plist li')).length === 1, `${tag} problem list restored`);
    await loadClip(p, OTHER);
    ok(!(await p.isHidden('#name-warn')) && /clip001\.mp4/.test(await p.textContent('#name-warn')), `${tag} warns when re-selected video name differs`);
    ok(p.errs.length === 0, `${tag} console clean ` + p.errs.join(' | '));
    await ctx.close();
  }

  /* claude.ai のアーティファクト：downloads capability の save が呼ばれる／拒否されても止まらない */
  for (const mode of ['ok', 'declined']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(mode => {
      window.__saves = [];
      const dl = { save: async r => { window.__saves.push({ filename: r.filename, data: String(r.data) }); if (mode === 'declined') throw { code: 'declined', message: 'no' }; return { status: 'saved' }; } };
      window.claude = { use: async n => (n === 'downloads' ? dl : null) };
      if (!localStorage.getItem('refdrill.author.v1')) localStorage.setItem('refdrill.author.v1', JSON.stringify({ draft: { id: 'v-20261201-120000', createdAt: '2026-12-01T12:00:00.000Z', sourceFile: 'clip001.mp4', fps: 60, in: 0.5, out: 2.9, weapon: 'foil', lamps: { left: 'white', right: 'green' }, point: 'right', phrase: 'pr-r', card: 'none', marks: [{ t: 1, label: '左 攻撃開始' }], title: 't', explanation: '解説', rule: '', author: '', consent: true }, list: [] }));
    }, mode);
    const p = await open(ctx);
    let anchor = false; p.on('download', () => { anchor = true; });
    await p.click('#b-save'); await p.waitForTimeout(300);
    const saves = await p.evaluate(() => window.__saves);
    ok(saves.length === 1 && saves[0].filename === 'v-20261201-120000.json' && JSON.parse(saves[0].data).answer.phrase === 'pr-r' && !anchor, `downloads capability (${mode}): save() called with the JSON, no <a download>`);
    ok(mode === 'ok' ? /保存しました/.test(await p.textContent('#done')) : /取りやめ/.test(await p.textContent('#done')) && !(await p.isHidden('#json-out')), `downloads capability (${mode}): message`);
    ok(p.errs.length === 0, `downloads capability (${mode}) console clean ` + p.errs.join(' | '));
    await ctx.close();
  }

  /* HEVC など再生できない動画：案内を出す */
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    const p = await open(ctx);
    const bad = path.join(TMP, 'IMG_0001.MOV'); fs.writeFileSync(bad, 'not a video');
    await p.setInputFiles('#file', bad); await p.waitForTimeout(800);
    ok(!(await p.isHidden('#codec-warn')) && /Safari/.test(await p.textContent('#codec-warn')) && /互換性優先/.test(await p.textContent('#codec-warn')), 'unplayable video shows Safari / 互換性優先 guidance');
    await ctx.close();
  }
  await b.close();

  /* ---- 取り込みスクリプト ---- */
  const vids = path.join(ROOT, 'videos'), dataJs = path.join(ROOT, 'video-data.js');
  const hadVids = fs.existsSync(vids), hadData = fs.existsSync(dataJs);
  const backup = hadData ? fs.readFileSync(dataJs, 'utf8') : null;
  const node = args => spawnSync(process.execPath, [path.join(ROOT, 'tools/import-video.js'), ...args], { encoding: 'utf8' });
  const q = JSON.parse(fs.readFileSync(exportedFile, 'utf8'));
  let r = node([exportedFile, CLIP]);
  console.log(r.stdout.trim()); if (r.stderr.trim()) console.log(r.stderr.trim());
  ok(r.status === 0, 'import: exit 0');
  const probe = f => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', f], { encoding: 'utf8' }).stdout);
  const pr = probe(path.join(vids, q.id + '.mp4'));
  const d = +pr.format.duration, expect = (2.9 + 0.3) - (0.5 - 0.3);
  ok(Math.abs(d - expect) < 0.06, `import: mp4 length ${d.toFixed(3)}s ≈ ${expect.toFixed(1)}s (in-0.3 〜 out+0.3)`);
  const vs = pr.streams.find(s => s.codec_name === 'h264'), as = pr.streams.find(s => s.codec_name === 'aac');
  ok(vs && vs.width === 1280 && as, `import: H.264 1280px + AAC (${vs && vs.width}x${vs && vs.height})`);
  ok(fs.existsSync(path.join(vids, q.id + '.jpg')), 'import: poster jpg');
  const faststart = (() => { const buf = fs.readFileSync(path.join(vids, q.id + '.mp4')); return buf.indexOf('moov') < buf.indexOf('mdat'); })();
  ok(faststart, 'import: faststart (moov before mdat)');
  const ctx = { window: {} }; require('vm').runInNewContext(fs.readFileSync(dataJs, 'utf8'), ctx);
  const e = ctx.window.VIDEO_DATA.find(x => x.id === q.id);
  ok(e && e.in === 0.3 && e.out === 2.7 && JSON.stringify(e.marks.map(m => m.t)) === '[0.8,1.3]', `import: times shifted by -0.2s (in ${e && e.in}, out ${e && e.out}, marks ${e && JSON.stringify(e.marks.map(m => m.t))})`);
  r = node([exportedFile, CLIP]);
  const ctx2 = { window: {} }; require('vm').runInNewContext(fs.readFileSync(dataJs, 'utf8'), ctx2);
  ok(r.status === 0 && ctx2.window.VIDEO_DATA.filter(x => x.id === q.id).length === 1 && /更新/.test(r.stdout), 'import: re-import updates instead of duplicating');
  const bad = path.join(TMP, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ ...q, id: 'v-20991231-000000', consent: false, explanation: '', answer: { point: 'both', phrase: 'nv', card: null } }));
  r = node([bad, CLIP]);
  ok(r.status !== 0 && /同意/.test(r.stderr) && /explanation/.test(r.stderr) && /answer\.point/.test(r.stderr), 'import: rejects missing consent / explanation / invalid answer');
  const arr = path.join(TMP, 'arr.json');
  fs.writeFileSync(arr, JSON.stringify([{ ...q, id: 'v-20991231-000001' }, { ...q, id: 'v-20991231-000002', consent: false }]));
  r = node([arr]);
  ok(r.status !== 0 && /--dir/.test(r.stderr), 'import: array without --dir is refused');
  r = node([arr, '--dir', path.dirname(CLIP)]);
  ok(r.status === 0 && /取り込み 1件、拒否 1件/.test(r.stdout), 'import: array with --dir (1 ok, 1 rejected)');
  /* 後片付け（テストの出力はリポジトリに残さない） */
  if (!hadVids) fs.rmSync(vids, { recursive: true, force: true });
  else for (const id of [q.id, 'v-20991231-000001']) for (const ext of ['mp4', 'jpg']) fs.rmSync(path.join(vids, `${id}.${ext}`), { force: true });
  if (hadData) fs.writeFileSync(dataJs, backup); else fs.rmSync(dataJs, { force: true });
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
