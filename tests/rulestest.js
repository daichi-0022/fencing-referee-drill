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

  /* 既存のルールが変わっていないこと */
  await ok(assertSucceeds(setDoc(doc(user, 'privateStats/anonUser'), { perQuestion: { 'v:x': { n: 1, c: 0, last: 50, b: 50 } } })), 'existing: privateStats owner write');
  await ok(assertFails(getDoc(doc(admin, 'privateStats/anonUser'))), 'existing: privateStats not readable by admins');
  await ok(assertSucceeds(getDoc(doc(guest, 'players/anyone'))), 'existing: players readable');

  await env.cleanup();
  console.log(fails ? `${fails} FAILED (${n})` : `ALL PASSED (${n})`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
