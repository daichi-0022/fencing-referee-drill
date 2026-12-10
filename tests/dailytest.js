// 毎日学習（ノルマ・連続日数・お休みチケット・今日のチャレンジ・間隔反復・レベル）とライセンス制のテスト
// 偽の Firebase（fbfake）と偽の時計（page.clock.setFixedTime）を使う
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
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const NOISE = /ERR_FILE_NOT_FOUND|Failed to load resource/;
const at = (ds, hh = 10) => new Date(`${ds}T${String(hh).padStart(2, '0')}:00:00`);

async function open(b, { day, uid = 'dU', state = {}, w = 390, sc = 'light', ytcfg } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: 1, colorScheme: sc });
  await ctx.addInitScript(fb.init, { config: CONFIG, uid, state, signedIn: true });
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const n = r.request().url().split('/').pop(); r.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' }, body: fb.modules[n] }); });
  await ctx.addInitScript(yt.init, ytcfg || { speed: 6 });
  await ctx.route('https://www.youtube.com/iframe_api', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: yt.source }));
  await ctx.route('https://i.ytimg.com/**', r => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) p.errs.push(m.text()); });
  p.on('pageerror', e => p.errs.push(e.message));
  await p.clock.setFixedTime(at(day));
  await p.goto(URL); await p.waitForTimeout(600);
  if (!(await p.isHidden('#nk'))) await p.click('#nk-later');
  return p;
}
const dump = p => p.evaluate(() => globalThis.__fb.dump());
const card = async (p, uid = 'dU') => (await dump(p))['players/' + uid];
/* 今の問題に答える（right=true なら正解、false なら不正解の選択肢） */
async function answerCur(p, right) {
  const q = BY_SCEN.get(await p.textContent('#d-scen'));
  const ans = Array.isArray(q.answer) ? q.answer : [q.answer];
  const picks = right ? ans : [ans.includes(0) ? 1 : 0];
  for (const i of picks) await p.keyboard.press(String(i + 1));
  await p.keyboard.press('Enter'); await p.waitForTimeout(40);
  return q;
}
async function practice(p, n, right = true) {
  await ui.startCustom(p, String(n)); await p.waitForTimeout(80);
  const qsAns = [];
  while (await p.isVisible('#v-drill')) { qsAns.push(await answerCur(p, typeof right === 'function' ? right(qsAns.length) : right)); await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
  await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
  return qsAns;
}
const tileText = (p, id) => p.textContent('#' + id);
const todayText = p => p.textContent('#home-today');
const finishRun = async (p, right = () => true) => { let i = 0; while (await p.isVisible('#v-drill')) { await answerCur(p, right(i++)); await p.keyboard.press('Enter'); await p.waitForTimeout(30); } await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 }); };

(async () => {
  const b = await chromium.launch();
  const D1 = '2026-12-10', D2 = '2026-12-11', D3 = '2026-12-12', D5 = '2026-12-14';

  /* ---------- ノルマ・連続日数・レベル・日付の切り替え ---------- */
  for (const [w, sc] of [[390, 'light'], [1280, 'dark']]) {
    const tag = `${w}-${sc}`;
    let p = await open(b, { day: D1, w, sc, state: { 'players/dU': { nickname: 'デイリー', totalAnswered: 0, totalCorrect: 0, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 0, lastPlayed: '', updatedAt: '', xp: 95 } } });
    /* 初回：今日のカードは「まず10問やってみる」。ランク戦は出さない */
    ok(/まず10問やってみる/.test(await p.textContent('#home-go')) && await p.isHidden('#hm-ranked') && !(await p.$('.dgrid')), `${tag} home: first-time card, no ranked, no 4-tile band`);
    /* 1日の目標はマイページの設定（初期値 10問）で変える */
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(150);
    ok(await p.getAttribute('#mp-goal [data-goal="10"]', 'aria-pressed') === 'true', `${tag} goal default 10 (mypage settings)`);
    await p.click('#mp-goal [data-goal="5"]');
    ok(await p.getAttribute('#mp-goal [data-goal="5"]', 'aria-pressed') === 'true' && /今は 5問/.test(await p.textContent('#mpi-set')), `${tag} goal changed to 5`);
    await p.click('[data-nav=home]');
    await p.screenshot({ path: `${OUT}/daily-${tag}-home.png`, fullPage: false });
    /* 1問目の正解で xp 95 → 105：Lv2 */
    await p.click('#home-go'); await p.waitForTimeout(80);
    await answerCur(p, true);
    ok(/レベルアップ/.test(await p.textContent('#cele-area')), `${tag} level up celebration (95 → 105 XP)`);
    await p.keyboard.press('Enter');
    while (await p.isVisible('#v-drill')) {
      const n = await p.evaluate(() => document.getElementById('d-count').textContent);
      await answerCur(p, true);
      if (/^05/.test(n.trim())) ok(!/ノルマ達成/.test(await p.textContent('#cele-area')), `${tag} first 10 questions: the goal is judged after the result screen, not on the 5th answer`);
      await p.keyboard.press('Enter'); await p.waitForTimeout(30);
    }
    await p.waitForFunction(() => !/保存しています/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
    ok(await p.isVisible('#r-onb') && await p.getAttribute('#r-goal [data-goal="5"]', 'aria-pressed') === 'true', `${tag} first result: asks the daily goal (5 selected)`);
    ok(!/ノルマ達成/.test(await p.textContent('#cele-area')), `${tag} no goal celebration on the result screen (input fields shown)`);
    await p.click('[data-nav=home]'); await p.waitForTimeout(300);
    ok(/ノルマ達成/.test(await p.textContent('#cele-area')), `${tag} goal celebration after leaving the result screen`);
    let c = await card(p);
    ok(c.todayDate === D1 && c.todayCount === 10 && c.dailyGoal === 5 && c.goalStreak === 1 && c.lastGoalDate === D1 && c.streakDays === 1, `${tag} card: today ${c.todayCount}, goal ${c.dailyGoal}, streak ${c.goalStreak}`);
    ok(c.xp === 95 + 10 * 10 + 20 && c.level === levelOf(c.xp), `${tag} xp: 10 correct + goal bonus (${c.xp}, Lv ${c.level})`);
    ok(/連続\s*1\s*日/.test(await todayText(p)) && /今日のチャレンジに挑戦/.test(await p.textContent('#home-go')) && await p.isHidden('#hm-chal'), `${tag} streak 1 shown; goal done → main button is today's challenge`);
    const st1 = await dump(p); await p.context().close();

    /* 翌日：今日の数は 0 から。続けて達成すると 2日 */
    p = await open(b, { day: D2, w, sc, state: st1 });
    ok(/0\s*\/\s*5問/.test(await todayText(p)) && /連続\s*1\s*日/.test(await todayText(p)) && /今日の練習を始める（5問）/.test(await p.textContent('#home-go')), `${tag} next day: count reset, streak kept (yesterday), 今日の練習（5問）`);
    await practice(p, 5, true);
    c = await card(p);
    ok(c.goalStreak === 2 && c.lastGoalDate === D2 && c.todayCount === 5, `${tag} day 2 streak 2`);
    const st2 = await dump(p); await p.context().close();

    /* 1日空けて、チケットなし → 連続が途切れる */
    p = await open(b, { day: '2026-12-13', w, sc, state: st2 });
    ok(/連続\s*0\s*日/.test(await todayText(p)), `${tag} missed a day without tickets → streak 0`);
    await practice(p, 5, true);
    ok((await card(p)).goalStreak === 1, `${tag} restarts at 1`);
    ok(p.errs.length === 0, `${tag} console clean ` + p.errs.join(' | '));
    await p.context().close();
  }

  /* ---------- お休みチケット：7日連続で1枚（最大2枚）、休んだ日に使う ---------- */
  {
    const base = { nickname: 'チケット', totalAnswered: 30, totalCorrect: 30, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 6, lastPlayed: '', updatedAt: '', xp: 500, dailyGoal: 5, goalStreak: 6, lastGoalDate: '2026-12-09', freezes: 0, todayDate: '2026-12-09', todayCount: 5 };
    let p = await open(b, { day: D1, state: { 'players/dU': base } });
    await practice(p, 5, true);
    let c = await card(p);
    ok(c.goalStreak === 7 && c.freezes === 1, `7-day streak earns a ticket (streak ${c.goalStreak}, tickets ${c.freezes})`);
    const st = await dump(p); await p.context().close();
    /* D2 を休んで D3 に開く → チケットを1枚使って連続がつながる */
    p = await open(b, { day: D3, state: st });
    const t = await todayText(p);
    ok(/連続\s*7\s*日/.test(t) && /お休みチケットを1枚使って/.test(t) && await p.getAttribute('#home-today .tk', 'aria-label') === 'お休みチケット 0枚', `missed day covered by a ticket: ${t.replace(/\s+/g, ' ')}`);
    await practice(p, 5, true);
    c = await card(p);
    ok(c.goalStreak === 8 && c.freezes === 0 && c.lastGoalDate === D3, `streak continues to 8, ticket used (${c.freezes})`);
    /* ルールの写し：日付がずれすぎたカードは拒否される */
    const r = await p.evaluate(async () => { const d = JSON.parse(JSON.stringify(globalThis.__fb.dump()['players/dU'])); d.todayDate = '2027-01-30'; try { await globalThis.__fb.set('players/dU', d); return 'ok'; } catch (e) { return e.code; } });
    ok(r === 'permission-denied', 'rules mirror: todayDate far from the clock is denied');
    await p.screenshot({ path: `${OUT}/daily-ticket-390.png` });
    await p.context().close();
  }

  /* ---------- 今日のチャレンジ：全員同じ問題、1日1回、正解率、ランキング ---------- */
  {
    let state = {};
    const scen = [];
    for (const [uid, right, w, sc] of [['cA', true, 390, 'light'], ['cB', false, 1280, 'dark'], ['cC', true, 390, 'dark']]) {
      const p = await open(b, { day: D1, uid, state, w, sc });
      await p.click('#b-chal'); await p.waitForTimeout(80);
      scen.push(await p.textContent('#d-scen'));
      ok(/今日のチャレンジ/.test(await p.textContent('#d-mode')) && await p.isVisible('#d-time'), `${uid}: challenge with timer`);
      await answerCur(p, right);
      await p.waitForFunction(() => /人中|オンライン版/.test(document.getElementById('d-chal').textContent), null, { timeout: 6000 });
      const res = await p.textContent('#d-chal');
      ok(/正解率 \d+%（今日の挑戦者 \d+人中）/.test(res), `${uid}: result with rate: ${res}`);
      await p.keyboard.press('Enter'); await p.waitForTimeout(100);
      ok(await p.isVisible('#v-home') && await p.$('#b-chal') === null && new RegExp(right ? '正解' : '不正解').test(await tileText(p, 'hm-chal')), `${uid}: only once a day (card shows the result)`);
      state = await dump(p);
      const e = state[`challenges/${D1}/entries/${uid}`];
      ok(e && e.correct === right && e.timeSec >= 0 && e.timeSec <= 600, `${uid}: entry written ${JSON.stringify(e)}`);
      if (uid === 'cC') {
        ok(/今日の挑戦者 3人中/.test(res) && /正解率 67%/.test(res), 'third challenger sees 67% of 3');
        await p.click('[data-nav=ranking]'); await p.click('[data-tab=challenge]');
        await p.waitForFunction(() => document.querySelectorAll('#rk-list .rrow').length >= 2, null, { timeout: 5000 }).catch(() => {});
        const rows = await p.$$eval('#rk-list .rrow', x => x.map(r => r.dataset.id));
        ok(rows.length === 2 && !rows.includes('cB'), `challenge ranking: correct only (${rows.join(',')})`);
        await p.screenshot({ path: `${OUT}/daily-chal-ranking-390.png`, fullPage: true });
      }
      const again = await p.evaluate(async () => { try { await globalThis.__fb.set(`challenges/${'2026-12-10'}/entries/${globalThis.__fb.auth.currentUser.uid}`, { correct: true, timeSec: 1, nickname: '', at: 'x' }); return 'ok'; } catch (e) { return e.code; } });
      ok(again === 'permission-denied', `${uid}: second entry denied (rules mirror)`);
      ok(p.errs.length === 0, `${uid} console clean ` + p.errs.join(' | '));
      await p.context().close();
    }
    ok(scen[0] === scen[1] && scen[1] === scen[2], 'same question for everyone on the same day');
    const p = await open(b, { day: D2, uid: 'cA', state });
    await p.click('#b-chal'); const s2 = await p.textContent('#d-scen');
    ok(s2 !== scen[0] && BY_SCEN.has(s2) && !Array.isArray(BY_SCEN.get(s2).answer), 'next day: a different (non-multi) question, button available again');
    await p.context().close();
  }

  /* ---------- 間隔反復：1日後 → 3日後 → 7日後 ---------- */
  {
    let p = await open(b, { day: D1, uid: 'sU' });
    const qsAns = await practice(p, 5, i => i !== 0); // 1問目だけ間違える
    const wrongId = qsAns[0].id;
    let st = await dump(p);
    let r = st['privateStats/sU'].perQuestion[wrongId];
    ok(r.iv === 1 && r.due === D2, `wrong answer → due tomorrow (${JSON.stringify(r)})`);
    await p.click('[data-nav=home]');
    ok(!/復習/.test(await todayText(p)), 'not due today (no review in today\'s practice)');
    await p.context().close();
    p = await open(b, { day: D2, uid: 'sU', state: st });
    ok(/復習 1問 ＋ 新しい問題 9問/.test(await todayText(p)) && /今日の練習を始める（10問）/.test(await p.textContent('#home-go')), 'next day: 今日の練習 = 復習 1問 ＋ 新しい問題 9問');
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok((await p.textContent('#d-scen')) === qsAns[0].scenario, 'today\'s practice starts with the due question');
    await finishRun(p);
    st = await dump(p); r = st['privateStats/sU'].perQuestion[wrongId];
    ok(r.iv === 3 && r.due === '2026-12-14', `correct in review → 3 days later (${JSON.stringify(r)})`);
    await p.context().close();
    p = await open(b, { day: D5, uid: 'sU', state: st });
    await p.click('#home-go'); await p.waitForTimeout(80);
    ok((await p.textContent('#d-scen')) === qsAns[0].scenario, 'D5: the due question comes first');
    await finishRun(p, i => i !== 0);
    st = await dump(p); r = st['privateStats/sU'].perQuestion[wrongId];
    ok(r.iv === 1 && r.due === '2026-12-15', `wrong again → back to 1 day (${JSON.stringify(r)})`);
    await p.context().close();
  }

  /* ---------- ライセンス：受験条件・合格・不合格と再受験・準備中・1級（実技）・飛び級 ---------- */
  {
    const foilQs = DATA.questions.filter(q => q.weapon === 'foil' || q.weapon === 'all');
    const epeeQs = DATA.questions.filter(q => q.weapon === 'epee' || q.weapon === 'all');
    const pq = (list, c) => Object.fromEntries(list.slice(0, c).map(q => [q.id, { n: 1, c: 1, last: true }]));
    const baseCard = { nickname: 'ライセンス', totalAnswered: 0, totalCorrect: 0, catStats: {}, best: null, weekly: null, sessions: 0, streakDays: 0, lastPlayed: '', updatedAt: '', xp: 3000 };
    /* foil の経験値 20問×10 = 200 → 3級の試験を受けられる。epee は all の問題ぶんも同時に入るので、条件をそろえる */
    let state = { 'players/lU': baseCard, 'privateStats/lU': { perQuestion: pq(foilQs.filter(q => q.weapon === 'foil'), 20) } };
    let p = await open(b, { day: D1, uid: 'lU', state, w: 1280, sc: 'light' });
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(300);
    let lic = await p.textContent('#mp-lic');
    ok(/アプリ内の認定です。公式の審判資格ではありません/.test(lic) && /RD-2026-\d{6}/.test(lic) && /仮免許/.test(lic), 'license card: disclaimer, number, 仮免許');
    ok(await p.$('[data-exam=foil]') !== null && await p.$('[data-exam=epee]') === null && /あと \d+XP/.test(await p.textContent('[data-w=epee]')), 'foil can take the 3級 exam, epee needs more XP');
    await p.screenshot({ path: `${OUT}/license-1280-light.png`, fullPage: false });
    await p.click('[data-exam=foil]'); await p.click('#ex-go'); await p.waitForTimeout(80);
    ok(/フルーレ 3級 昇格試験/.test(await p.textContent('#d-mode')) && /公式の審判資格ではありません/.test(await p.textContent('#v-drill')), 'exam screen with disclaimer');
    let n = 0;
    while (await p.isVisible('#v-drill')) { const q = await answerCur(p, n !== 0 && n !== 1); ok(!(await p.$('#d-choices .choice.ok')), `exam q${n + 1}: correctness hidden`); n++; await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
    ok(n === 10, `exam: 10 questions (${n})`);
    await p.waitForFunction(() => /保存しました|保存しました/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
    ok(/合格/.test(await p.textContent('#r-pct')) && !/不合格/.test(await p.textContent('#r-pct')) && /公式の審判資格ではありません/.test(await p.textContent('#v-result')), '8/10 → 合格');
    ok(/昇格/.test(await p.textContent('#cele-area')), 'promotion celebration');
    let c = await card(p, 'lU');
    ok(c.license.foil.g === 1 && c.license.foil.at === D1 && c.license.epee.g === 0, `card: foil 3級 (${JSON.stringify(c.license.foil)})`);
    await p.click('[data-nav=ranking]'); await p.click('[data-tab=total]').catch(() => {});
    state = await dump(p); await p.context().close();

    /* 不合格 → 当日は再受験できず、翌日から */
    state['privateStats/lU'].perQuestion = { ...state['privateStats/lU'].perQuestion, ...pq(DATA.questions.filter(q => q.weapon === 'epee'), 20) };
    p = await open(b, { day: D1, uid: 'lU', state });
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
    await p.click('[data-exam=epee]'); await p.click('#ex-go'); n = 0;
    while (await p.isVisible('#v-drill')) { await answerCur(p, n < 7); n++; await p.keyboard.press('Enter'); await p.waitForTimeout(30); }
    await p.waitForFunction(() => /保存しました/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
    ok(/不合格/.test(await p.textContent('#r-pct')), '7/10 → 不合格');
    c = await card(p, 'lU');
    ok(c.examLock.epee === D1 && c.license.epee.g === 0, 'examLock set for today');
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(150);
    ok(await p.$('[data-exam=epee]') === null && /明日から再受験/.test(await p.textContent('[data-w=epee]')), 'cannot retake today');
    state = await dump(p); await p.context().close();
    p = await open(b, { day: D2, uid: 'lU', state });
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(200);
    ok(await p.$('[data-exam=epee]') !== null, 'next day: epee exam available again');
    await p.context().close();

    /* 1級：映像問題が足りないと準備中 */
    const foilWx = foilQs.slice(0, 120);
    state['players/lU'] = { ...state['players/lU'], license: { foil: { g: 2, at: D1, xpBase: 0 }, epee: { g: 0, at: '', xpBase: 0 }, sabre: { g: 0, at: '', xpBase: 0 } } };
    state['privateStats/lU'] = { perQuestion: pq(foilWx, 120) };
    p = await open(b, { day: D2, uid: 'lU', state });
    await p.click('[data-nav=mypage]'); await p.waitForTimeout(400);
    const tf = await p.textContent('[data-w=foil]');
    ok(/準備中（映像問題がそろうと解禁）/.test(tf) && /あと 9問/.test(tf) && await p.$('[data-exam=foil]') === null, `1級: 準備中 with the shortfall: ${tf.replace(/\s+/g, ' ')}`);
    await p.screenshot({ path: `${OUT}/license-390-prep.png`, fullPage: false });
    await p.context().close();

    /* 映像問題（YouTube）を9問足すと mp4 1問と合わせて10問 → 受験できる。文章 7/8・映像 1/2 で合格 */
    const vq = i => ({ youtubeId: ('Vid' + String(i).padStart(8, '0')).slice(0, 11), in: 1, out: 3, fps: 30, weapon: 'foil', lamps: { left: 'white', right: 'green' }, answer: { point: 'right', phrase: 'pal-r', card: 'none' }, marks: '', title: '実技' + i, explanation: '解説', rule: '', consent: true, status: 'published', createdBy: 'gAdmin', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-0' + (i % 9 + 1) + 'T00:00:00Z' });
    for (let i = 0; i < 9; i++) state['videoQuestions/vqx' + i] = vq(i);
    for (const [label, textRight, videoRight, expectPass] of [['pass', i => i !== 0, [true, false], true], ['fail-video', () => true, [false, false], false]]) {
      const st = JSON.parse(JSON.stringify(state));
      const p2 = await open(b, { day: D2, uid: 'lU', state: st, w: 390, sc: 'dark' });
      await p2.click('[data-nav=mypage]'); await p2.waitForSelector('[data-exam=foil]', { timeout: 6000 });
      await p2.click('[data-exam=foil]'); await p2.click('#ex-go'); n = 0;
      while (await p2.isVisible('#v-drill')) { await answerCur(p2, textRight(n)); n++; await p2.keyboard.press('Enter'); await p2.waitForTimeout(30); }
      ok(n === 8, `1級 ${label}: 8 text questions`);
      for (let k = 0; k < 2; k++) {
        await p2.waitForSelector('#v-vq:not([hidden])');
        ok(/公式の審判資格ではありません/.test(await p2.textContent('#vq-licnote')) && await p2.isHidden('#vq-back'), `1級 ${label}: video ${k + 1} (exam mode, disclaimer)`);
        await p2.waitForFunction(() => !document.getElementById('vq-play').disabled, null, { timeout: 8000 });
        await p2.click('#vq-play'); await p2.waitForFunction(() => !document.getElementById('vq-s1').classList.contains('locked'), null, { timeout: 10000 });
        const vid = await p2.evaluate(() => document.getElementById('vq-title').textContent);
        const isMp4 = !/^実技/.test(vid);
        const A = isMp4 ? (() => { const c2 = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'video-data.js'), 'utf8'), c2); const v = c2.window.VIDEO_DATA[0]; return { point: v.answer.point, phrase: v.answer.phrase, card: v.answer.card ? `${v.answer.card.color}-${v.answer.card.to}` : 'none' }; })() : { point: 'right', phrase: 'pal-r', card: 'none' };
        const right = videoRight[k];
        await p2.click(`.vx-opt[data-g=point][data-v=${right ? A.point : (A.point === 'left' ? 'right' : 'left')}]`);
        await p2.click(`.vx-opt[data-g=phrase][data-v=${A.phrase}]`); await p2.click(`.vx-opt[data-g=card][data-v=${A.card}]`);
        await p2.click('#vq-grade');
        ok(await p2.isHidden('#vq-result') && /記録しました/.test(await p2.textContent('#vq-hint')), `1級 ${label}: video correctness hidden`);
        await p2.click('#vq-exam-next');
      }
      await p2.waitForSelector('#v-result:not([hidden])');
      await p2.waitForFunction(() => /保存しました/.test(document.getElementById('r-status').textContent), null, { timeout: 8000 });
      const pct = await p2.textContent('#r-pct'), tot = await p2.textContent('#r-total');
      ok(expectPass ? (pct === '合格' && /文章 7\/8・映像 1\/2/.test(tot)) : (pct === '不合格' && /映像 0\/2/.test(tot)), `1級 ${label}: ${pct} (${tot})`);
      c = await card(p2, 'lU');
      ok(expectPass ? c.license.foil.g === 3 : (c.license.foil.g === 2 && c.examLock.foil === D2), `1級 ${label}: card updated (${c.license.foil.g})`);
      if (expectPass) await p2.screenshot({ path: `${OUT}/license-390-dark-result.png`, fullPage: false });
      /* 飛び級はルールで止まる */
      const skip = await p2.evaluate(async () => { const d = JSON.parse(JSON.stringify(globalThis.__fb.dump()['players/lU'])); d.license.sabre.g = 2; try { await globalThis.__fb.set('players/lU', d); return 'ok'; } catch (e) { return e.code; } });
      ok(skip === 'permission-denied', `1級 ${label}: skipping grades denied by the rules mirror`);
      ok(p2.errs.length === 0, `1級 ${label} console clean ` + p2.errs.join(' | '));
      await p2.context().close();
    }
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
function levelOf(xp) { let n = 1; while (n < 999 && 50 * n * (n + 1) <= xp) n++; return n; }
