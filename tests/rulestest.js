// firestore.rules のテスト（Firestore エミュレータを使う。実際の Firebase にはつながない）
// 使い方：npx firebase emulators:exec --only firestore --project demo-referee "node tests/rulestest.js"
//   （firebase-tools、@firebase/rules-unit-testing、firebase が必要）
const fs = require('fs'), path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs, addDoc } = require('firebase/firestore');

let fails = 0, n = 0;
const ok = async (p, m) => { n++; try { await p; console.log('PASS ' + m); } catch (e) { fails++; console.log('FAIL ' + m + ' :: ' + (e && e.message || e).toString().split('\n')[0]); } };

const base = uid => ({
  youtubeId: '', in: null, out: null, fps: 30, weapon: 'foil', lamps: { left: null, right: null },
  answer: { point: null, phrase: null, card: null }, marks: '', title: '', explanation: '', rule: '',
  consent: false, status: 'draft', createdBy: uid, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
});
const full = uid => ({ ...base(uid), youtubeId: 'dQw4w9WgXcQ', in: 1.2, out: 4.5, lamps: { left: 'white', right: 'green' },
  answer: { point: 'right', phrase: 'pal-r', card: 'none' }, marks: '2\t右 ポワント・アン・リーニュ\n',
  title: 'テスト', explanation: '解説', rule: 't.84', consent: true, status: 'published' });

(async () => {
  const env = await initializeTestEnvironment({ projectId: 'demo-referee', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8') } });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/adminA'), {});
    await setDoc(doc(db, 'admins/adminB'), {});
    await setDoc(doc(db, 'videoQuestions/pub1'), full('adminA'));
    await setDoc(doc(db, 'videoQuestions/draft1'), base('adminA'));
  });
  const admin = env.authenticatedContext('adminA').firestore();
  const admin2 = env.authenticatedContext('adminB').firestore();
  const user = env.authenticatedContext('anonUser').firestore();
  const guest = env.unauthenticatedContext().firestore();

  /* admins */
  await ok(assertSucceeds(getDoc(doc(admin, 'admins/adminA'))), 'admins: owner can read own doc');
  await ok(assertFails(getDoc(doc(user, 'admins/adminA'))), 'admins: others cannot read');
  await ok(assertFails(setDoc(doc(user, 'admins/anonUser'), {})), 'admins: cannot self-register');
  await ok(assertFails(setDoc(doc(admin, 'admins/adminA'), { x: 1 })), 'admins: even admins cannot write');

  /* 読み取り */
  await ok(assertSucceeds(getDoc(doc(guest, 'videoQuestions/pub1'))), 'read: published by anyone (signed out)');
  await ok(assertSucceeds(getDoc(doc(user, 'videoQuestions/pub1'))), 'read: published by anonymous user');
  await ok(assertFails(getDoc(doc(user, 'videoQuestions/draft1'))), 'read: draft hidden from non-admin');
  await ok(assertSucceeds(getDoc(doc(admin2, 'videoQuestions/draft1'))), 'read: draft visible to admins');
  await ok(assertSucceeds(getDocs(query(collection(user, 'videoQuestions'), where('status', '==', 'published')))), 'list: published query by anyone');
  await ok(assertFails(getDocs(collection(user, 'videoQuestions'))), 'list: unfiltered list denied to non-admin');
  await ok(assertSucceeds(getDocs(query(collection(admin, 'videoQuestions'), where('createdBy', '==', 'adminA')))), 'list: admin lists own (drafts included)');

  /* 作成・更新 */
  await ok(assertSucceeds(setDoc(doc(admin, 'videoQuestions/q1'), base('adminA'))), 'create: admin creates empty draft');
  await ok(assertFails(setDoc(doc(user, 'videoQuestions/q2'), base('anonUser'))), 'create: non-admin denied');
  await ok(assertFails(setDoc(doc(admin, 'videoQuestions/q3'), base('adminB'))), 'create: createdBy must be self');
  await ok(assertSucceeds(setDoc(doc(admin, 'videoQuestions/q1'), full('adminA'))), 'update: admin publishes complete question');
  await ok(assertSucceeds(setDoc(doc(admin2, 'videoQuestions/q1'), { ...full('adminA'), title: '別の管理者が編集' })), 'update: another admin may edit');
  await ok(assertFails(setDoc(doc(admin, 'videoQuestions/q1'), { ...full('adminA'), createdBy: 'adminB' })), 'update: createdBy is immutable');
  await ok(assertFails(updateDoc(doc(user, 'videoQuestions/pub1'), { title: 'x' })), 'update: non-admin denied');
  const bad = (m, patch) => ok(assertFails(setDoc(doc(admin, 'videoQuestions/bad'), { ...full('adminA'), ...patch })), 'validate: ' + m);
  await bad('published needs explanation', { explanation: '' });
  await bad('published needs consent', { consent: false });
  await bad('published needs youtubeId', { youtubeId: '' });
  await bad('published needs answer', { answer: { point: 'right', phrase: null, card: 'none' } });
  await bad('published needs in/out', { in: null });
  await bad('youtubeId 11 chars', { youtubeId: 'abc' });
  await bad('youtubeId charset', { youtubeId: 'dQw4w9WgXc!' });
  await bad('in < out', { in: 5, out: 5 });
  await bad('time <= 3600', { out: 3601 });
  await bad('time >= 0', { in: -1 });
  await bad('unknown field (hasOnly)', { extra: 1 });
  await bad('status value', { status: 'secret' });
  await bad('weapon value', { weapon: 'kendo' });
  await bad('epee has no white lamp', { weapon: 'epee', lamps: { left: 'white', right: 'green' }, answer: { point: 'right', phrase: 'first-r', card: 'none' } });
  await bad('epee phrase set', { weapon: 'epee', lamps: { left: null, right: 'green' }, answer: { point: 'right', phrase: 'pal-r', card: 'none' } });
  await bad('sabre has no ノンヴァラブル', { weapon: 'sabre', lamps: { left: null, right: 'green' }, answer: { point: 'right', phrase: 'nv', card: 'none' } });
  await bad('both only for epee', { answer: { point: 'both', phrase: 'pal-r', card: 'none' } });
  await bad('card value', { answer: { point: 'right', phrase: 'pal-r', card: 'blue-left' } });
  const lines = arr => arr.map(([t, l]) => `${t}\t${l}\n`).join('');
  await bad('marks max 20', { marks: lines(Array.from({ length: 21 }, (_, i) => [1 + i / 10, 'x'])) });
  await bad('mark label <= 40', { marks: lines([[2, 'あ'.repeat(41)]]) });
  await bad('mark label not empty', { marks: lines([[2, '']]) });
  await bad('mark t <= 3600', { marks: lines([[3600.5, 'x']]) });
  await bad('mark t not negative', { marks: lines([[-1, 'x']]) });
  await bad('mark t format', { marks: lines([['1e3', 'x']]) });
  await bad('marks must end with newline', { marks: '2\tx' });
  await bad('marks must be a string', { marks: [{ t: 2, label: 'x' }] });
  await bad('20th mark is checked too', { marks: lines([...Array.from({ length: 19 }, () => [2, 'x']), [2, 'あ'.repeat(41)]]) });
  await bad('title <= 60', { title: 'あ'.repeat(61) });
  await bad('explanation <= 1000', { explanation: 'あ'.repeat(1001) });
  await bad('rule <= 60', { rule: 'あ'.repeat(61) });
  await bad('fps 30/60', { fps: 24 });
  await ok(assertSucceeds(setDoc(doc(admin, 'videoQuestions/ok20'), { ...full('adminA'), marks: lines(Array.from({ length: 20 }, (_, i) => [+(3599.999 - i).toFixed(3), 'あ'.repeat(40)])) })), 'validate: 20 marks with 40-char labels ok');
  await ok(assertSucceeds(setDoc(doc(admin, 'videoQuestions/t3600'), { ...full('adminA'), marks: lines([[0, '開始'], [0.033, 'a'], [3600, '終了']]) })), 'validate: mark times 0 / 0.033 / 3600 ok');
  await ok(assertSucceeds(setDoc(doc(admin, 'videoQuestions/epee1'), { ...full('adminA'), weapon: 'epee', lamps: { left: 'red', right: 'green' }, answer: { point: 'both', phrase: 'double', card: 'none' } })), 'validate: epee both + クー・ドゥブル ok');

  /* 削除 */
  await ok(assertFails(deleteDoc(doc(user, 'videoQuestions/q1'))), 'delete: non-admin denied');
  await ok(assertSucceeds(deleteDoc(doc(admin2, 'videoQuestions/q1'))), 'delete: admin ok');

  /* 問題の報告（reports） */
  const rep = uid => ({ qid: 'q001', qtype: 'text', kind: 'answer', comment: '正しくは t.84', mode: 'practice', picked: '2', nickname: '主審A', uid, createdAt: '2026-12-05T00:00:00.000Z', status: 'open' });
  await ok(assertSucceeds(addDoc(collection(user, 'reports'), rep('anonUser'))), 'reports: anonymous user can create own report');
  await ok(assertSucceeds(setDoc(doc(user, 'reports/r-video'), { ...rep('anonUser'), qid: 'vq-abc', qtype: 'video', kind: 'video', mode: 'video', picked: '得点:right/フレーズ:pal-r/違反:none' })), 'reports: video report');
  await ok(assertFails(addDoc(collection(guest, 'reports'), rep('anonUser'))), 'reports: signed-out cannot create');
  await ok(assertFails(addDoc(collection(user, 'reports'), rep('someoneElse'))), 'reports: uid must be self');
  const rbad = (m, patch) => ok(assertFails(addDoc(collection(user, 'reports'), { ...rep('anonUser'), ...patch })), 'reports validate: ' + m);
  await rbad('kind value', { kind: 'spam' });
  await rbad('video kind only for video', { kind: 'video' });
  await rbad('comment <= 500', { comment: 'あ'.repeat(501) });
  await rbad('qid <= 40', { qid: 'q'.repeat(41) });
  await rbad('qid not empty', { qid: '' });
  await rbad('picked <= 200', { picked: 'x'.repeat(201) });
  await rbad('nickname <= 20', { nickname: 'あ'.repeat(21) });
  await rbad('status must be open', { status: 'done' });
  await rbad('mode value', { mode: 'cheat' });
  await rbad('qtype value', { qtype: 'audio' });
  await rbad('unknown field', { extra: 1 });
  await rbad('note not allowed on create', { note: 'x' });
  await ok(assertSucceeds(addDoc(collection(user, 'reports'), { ...rep('anonUser'), comment: 'あ'.repeat(500), nickname: 'あ'.repeat(20), picked: 'x'.repeat(200) })), 'reports validate: limits ok');
  await ok(assertFails(getDoc(doc(user, 'reports/r-video'))), 'reports: reporter cannot read');
  await ok(assertFails(getDocs(collection(user, 'reports'))), 'reports: users cannot list');
  await ok(assertSucceeds(getDocs(collection(admin, 'reports'))), 'reports: admin can list');
  await ok(assertSucceeds(updateDoc(doc(admin, 'reports/r-video'), { status: 'done', note: '修正済み' })), 'reports: admin updates status + note');
  await ok(assertSucceeds(updateDoc(doc(admin2, 'reports/r-video'), { status: 'wontfix' })), 'reports: admin sets wontfix');
  await ok(assertFails(updateDoc(doc(admin, 'reports/r-video'), { status: 'closed' })), 'reports: status value on update');
  await ok(assertFails(updateDoc(doc(admin, 'reports/r-video'), { comment: '書き換え' })), 'reports: admin cannot change other fields');
  await ok(assertFails(updateDoc(doc(admin, 'reports/r-video'), { note: 'あ'.repeat(501) })), 'reports: note <= 500');
  await ok(assertFails(updateDoc(doc(user, 'reports/r-video'), { status: 'done' })), 'reports: user cannot update');
  await ok(assertFails(deleteDoc(doc(user, 'reports/r-video'))), 'reports: user cannot delete');
  await ok(assertSucceeds(deleteDoc(doc(admin, 'reports/r-video'))), 'reports: admin can delete');

  /* 毎日学習：players の追加項目と challenges */
  const day = off => { const d = new Date(Date.now() + off * 864e5); return d.toISOString().slice(0, 10); };
  const card = extra => ({ nickname: 'a', totalAnswered: 10, totalCorrect: 5, catStats: {}, best: null, weekly: null, sessions: 1, streakDays: 3, lastPlayed: day(0), updatedAt: new Date().toISOString(), ...extra });
  const daily = { xp: 1234, level: 5, dailyGoal: 10, todayDate: day(0), todayCount: 7, freezes: 1, goalStreak: 3, lastGoalDate: day(-1), challenge: { date: day(0), correct: true, timeSec: 12.3 } };
  await ok(assertSucceeds(setDoc(doc(user, 'players/anonUser'), card({}))), 'players: old shape (no daily fields) still ok');
  await ok(assertSucceeds(setDoc(doc(user, 'players/anonUser'), card(daily))), 'players: daily fields ok');
  await ok(assertSucceeds(setDoc(doc(user, 'players/anonUser'), card({ ...daily, challenge: null, lastGoalDate: '', todayDate: day(-1) }))), 'players: challenge null / lastGoalDate empty / todayDate yesterday ok');
  await ok(assertSucceeds(setDoc(doc(user, 'players/anonUser'), card({ ...daily, lastGoalDate: day(-40), challenge: { date: day(-30), correct: false, timeSec: 600 } }))), 'players: old lastGoalDate / old challenge ok');
  const pbad = (m, extra) => ok(assertFails(setDoc(doc(user, 'players/anonUser'), card({ ...daily, ...extra }))), 'players validate: ' + m);
  await pbad('xp range', { xp: 10000001 });
  await pbad('xp int', { xp: 1.5 });
  await pbad('level range', { level: 0 });
  await pbad('dailyGoal value', { dailyGoal: 7 });
  await pbad('todayDate too old (> 2 days)', { todayDate: day(-5) });
  await pbad('todayDate in the future (> 2 days)', { todayDate: day(5) });
  await pbad('todayDate format', { todayDate: '2026/12/10' });
  await pbad('todayCount range', { todayCount: 1001 });
  await pbad('freezes max 2', { freezes: 3 });
  await pbad('goalStreak range', { goalStreak: 10001 });
  await pbad('lastGoalDate format', { lastGoalDate: '2026-12' });
  await pbad('challenge timeSec <= 600', { challenge: { date: day(0), correct: true, timeSec: 601 } });
  await pbad('challenge shape', { challenge: { date: day(0), correct: 'yes', timeSec: 1 } });
  await pbad('challenge date format', { challenge: { date: '12/10', correct: true, timeSec: 1 } });
  await pbad('unknown field', { gems: 100 });
  const ent = extra => ({ correct: true, timeSec: 8.5, nickname: '見習い', at: new Date().toISOString(), ...extra });
  await ok(assertSucceeds(setDoc(doc(user, `challenges/${day(0)}/entries/anonUser`), ent({}))), 'challenges: create own entry');
  await ok(assertFails(setDoc(doc(user, `challenges/${day(0)}/entries/anonUser`), ent({ timeSec: 3 }))), 'challenges: only once (no update)');
  await ok(assertFails(deleteDoc(doc(user, `challenges/${day(0)}/entries/anonUser`))), 'challenges: no delete');
  await ok(assertFails(setDoc(doc(user, `challenges/${day(0)}/entries/someoneElse`), ent({}))), 'challenges: only own uid');
  await ok(assertFails(setDoc(doc(guest, `challenges/${day(0)}/entries/anonUser`), ent({}))), 'challenges: signed out cannot create');
  await ok(assertFails(setDoc(doc(admin, `challenges/${day(-5)}/entries/adminA`), ent({}))), 'challenges: date too old');
  await ok(assertFails(setDoc(doc(admin, `challenges/${day(5)}/entries/adminA`), ent({}))), 'challenges: date in the future');
  await ok(assertFails(setDoc(doc(admin, 'challenges/2026-1-1/entries/adminA'), ent({}))), 'challenges: date format');
  await ok(assertFails(setDoc(doc(admin, `challenges/${day(0)}/entries/adminA`), ent({ timeSec: 601 }))), 'challenges: timeSec <= 600');
  await ok(assertFails(setDoc(doc(admin, `challenges/${day(0)}/entries/adminA`), ent({ extra: 1 }))), 'challenges: hasOnly');
  await ok(assertFails(setDoc(doc(admin, `challenges/${day(0)}/entries/adminA`), { correct: true, timeSec: 1, at: 'x' })), 'challenges: all fields required');
  await ok(assertSucceeds(setDoc(doc(admin, `challenges/${day(-1)}/entries/adminA`), ent({ correct: false, timeSec: 600, nickname: '' }))), 'challenges: yesterday (time zone) ok');
  await ok(assertSucceeds(getDocs(collection(guest, `challenges/${day(0)}/entries`))), 'challenges: anyone can read');

  /* ライセンス：飛び級とありえない値を止める */
  const lic = (f, e, sb) => ({ foil: { g: f, at: day(0), xpBase: 100 }, epee: { g: e, at: '', xpBase: 0 }, sabre: { g: sb, at: '', xpBase: 0 } });
  const lp = extra => card({ ...daily, ...extra });
  const licU = env.authenticatedContext('licU').firestore(), licU2 = env.authenticatedContext('licU2').firestore();
  await ok(assertSucceeds(setDoc(doc(licU, 'players/licU'), lp({ license: lic(1, 0, 0) }))), 'license: create with 3級 (one step from 仮免許)');
  await ok(assertFails(setDoc(doc(licU2, 'players/licU2'), lp({ license: lic(2, 0, 0) }))), 'license: create with 2級 denied (skip)');
  await ok(assertSucceeds(setDoc(doc(licU, 'players/licU'), lp({ license: lic(2, 1, 0) }))), 'license: +1 per weapon ok');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: lic(4, 1, 0) }))), 'license: skipping grades denied (2級→マスター)');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: lic(2, 1, 2) }))), 'license: skipping on another weapon denied');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: lic(5, 1, 0) }))), 'license: g <= 4');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: { foil: { g: 2, at: day(0), xpBase: 0 }, epee: { g: 1, at: '', xpBase: 0 } } }))), 'license: all three weapons required');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: { ...lic(2, 1, 0), foil: { g: 2, at: '2026/1/1', xpBase: 0 } } }))), 'license: date format');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: { ...lic(2, 1, 0), foil: { g: 2, at: day(0), xpBase: -1 } } }))), 'license: xpBase >= 0');
  await ok(assertSucceeds(setDoc(doc(licU, 'players/licU'), lp({ license: lic(2, 1, 0), examLock: { sabre: day(0) } }))), 'examLock ok');
  const rec = { score: 600, correct: 20, timeSec: 99.5, at: new Date().toISOString() };
  const cs = Object.fromEntries(['row-foil', 'row-sabre', 'epee', 'target', 'penalties', 'bout', 'commands', 'equipment', 'video'].map(k => [k, { n: 10, c: 5 }]));
  await ok(assertSucceeds(setDoc(doc(licU, 'players/licU'), lp({ license: lic(3, 2, 1), examLock: { foil: day(0), epee: day(-1), sabre: day(0) }, catStats: cs, best: rec, weekly: { week: '2026-W50', ...rec } }))), 'heaviest card (all fields) stays under the rules evaluation limit');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: lic(2, 1, 0), examLock: { sabre: 'tomorrow' } }))), 'examLock: date format');
  await ok(assertFails(setDoc(doc(licU, 'players/licU'), lp({ license: lic(2, 1, 0), examLock: { kendo: day(0) } }))), 'examLock: weapon keys only');

  /* ---------- 成績（results/{uid}/events/{eventId}）：本人だけ ---------- */
  {
    const me = env.authenticatedContext('resU').firestore(), other = env.authenticatedContext('resV').firestore();
    const ev = (patch = {}) => ({ name: '冬季オープン', date: '2026-12-06', weapon: 'foil', category: 'general', kind: 'ind', rank: 12, entrants: 40, ftl: 'https://www.fencingtimelive.com/events/results/ABC', memo: '優先権の判定で迷った', pool: 'V\t5\t3\t山田\nD\t2\t5\t\n', de: '32\tV\t15\t12\t高橋\nSF\tD\t14\t15\t伊藤\n', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...patch });
    const full = (de) => Array.from({ length: 30 }, (_, i) => (de ? '64\t' : '') + `V\t45\t44\t${'あ'.repeat(30)}\n`).join('');
    await ok(assertSucceeds(setDoc(doc(me, 'results/resU/events/e1'), ev())), 'results: owner creates an event');
    await ok(assertSucceeds(setDoc(doc(me, 'results/resU/events/e1'), ev({ rank: 8 }))), 'results: owner updates');
    await ok(assertSucceeds(getDoc(doc(me, 'results/resU/events/e1'))), 'results: owner reads');
    await ok(assertSucceeds(getDocs(collection(me, 'results/resU/events'))), 'results: owner lists');
    await ok(assertFails(getDoc(doc(other, 'results/resU/events/e1'))), 'results: others cannot read');
    await ok(assertFails(getDocs(collection(other, 'results/resU/events'))), 'results: others cannot list');
    await ok(assertFails(getDoc(doc(guest, 'results/resU/events/e1'))), 'results: signed-out cannot read');
    await ok(assertFails(setDoc(doc(other, 'results/resU/events/e2'), ev())), 'results: others cannot write');
    await ok(assertFails(deleteDoc(doc(other, 'results/resU/events/e1'))), 'results: others cannot delete');
    await ok(assertSucceeds(setDoc(doc(me, 'results/resU/events/e3'), ev({ rank: null, entrants: null, ftl: '', memo: '', pool: '', de: '' }))), 'results: optional values empty ok');
    await ok(assertSucceeds(setDoc(doc(me, 'results/resU/events/e4'), ev({ pool: full(false), de: full(true), memo: 'あ'.repeat(1000), name: 'あ'.repeat(60) }))), 'results: 30 pool + 30 DE + max lengths ok');
    const bad = (m, patch) => ok(assertFails(setDoc(doc(me, 'results/resU/events/bad'), ev(patch))), 'results validate: ' + m);
    await bad('31 pool bouts', { pool: full(false) + 'V\t5\t3\t\n' });
    await bad('pool line format', { pool: 'V\t5\t3\n' });
    await bad('pool V/D', { pool: 'W\t5\t3\t\n' });
    await bad('opponent name > 30', { pool: `V\t5\t3\t${'あ'.repeat(31)}\n` });
    await bad('DE round', { de: '12\tV\t15\t3\t\n' });
    await bad('pool not string', { pool: [{ vd: 'V' }] });
    await bad('name empty', { name: '' });
    await bad('name > 60', { name: 'あ'.repeat(61) });
    await bad('memo > 1000', { memo: 'あ'.repeat(1001) });
    await bad('date format', { date: '2026/12/06' });
    await bad('weapon', { weapon: 'kendo' });
    await bad('category', { category: 'pro' });
    await bad('kind', { kind: 'pair' });
    await bad('rank 0', { rank: 0 });
    await bad('rank not int', { rank: 1.5 });
    await bad('entrants too big', { entrants: 10000 });
    await bad('ftl http', { ftl: 'http://example.com' });
    await bad('ftl javascript:', { ftl: 'javascript:alert(1)' });
    await bad('unknown key', { extra: 1 });
    await ok(assertSucceeds(deleteDoc(doc(me, 'results/resU/events/e1'))), 'results: owner deletes');
  }

  /* 既存のルールが変わっていないこと */
  await ok(assertSucceeds(setDoc(doc(user, 'privateStats/anonUser'), { perQuestion: { 'v:x': { n: 1, c: 0, last: 50, b: 50 } } })), 'existing: privateStats owner write');
  await ok(assertFails(getDoc(doc(admin, 'privateStats/anonUser'))), 'existing: privateStats not readable by admins');
  await ok(assertSucceeds(getDoc(doc(guest, 'players/anyone'))), 'existing: players readable');

  await env.cleanup();
  console.log(fails ? `${fails} FAILED (${n})` : `ALL PASSED (${n})`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
