// Firebase SDK（gstatic の ESM）を page.route で差し替えるための偽モジュール
// 状態は addInitScript で globalThis.__fb に置く（ページごとにメモリ上）

// ---- init script：偽バックエンドの状態と、firestore.rules と同じ検証 ----
exports.init = function (cfg) {
  if (cfg.config) window.FIREBASE_CONFIG = cfg.config;
  const docs = new Map(Object.entries(cfg.state || {}));
  const clone = o => JSON.parse(JSON.stringify(o));
  const isInt = x => Number.isInteger(x);
  const isNum = x => typeof x === 'number' && Number.isFinite(x);
  const isStr = x => typeof x === 'string';
  const isMap = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const keysOk = (d, ks) => Object.keys(d).every(k => ks.includes(k)) && ks.every(k => k in d);
  const rec = r => isInt(r.score) && r.score >= 0 && r.score <= 600 && isInt(r.correct) && r.correct >= 0 && r.correct <= 20 && isNum(r.timeSec) && r.timeSec >= 0 && r.timeSec <= 5999 && isStr(r.at) && r.at.length <= 40;
  /* 毎日学習・ライセンスの追加項目（無くても通る）。日付はページの時計から±2日（ルールの request.time の代わり） */
  const BASE = ['nickname', 'totalAnswered', 'totalCorrect', 'catStats', 'best', 'weekly', 'sessions', 'streakDays', 'lastPlayed', 'updatedAt'];
  const OPT = ['xp', 'level', 'dailyGoal', 'todayDate', 'todayCount', 'freezes', 'goalStreak', 'lastGoalDate', 'challenge', 'license', 'examLock'];
  const isDay = x => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);
  /* firestore.rules の validResult と同じ */
  const optInt = (d, k) => !(k in d) || d[k] === null || (Number.isInteger(d[k]) && d[k] >= 1 && d[k] <= 9999);
  const validResult = d => isMap(d) && Object.keys(d).every(k => ['name', 'date', 'weapon', 'category', 'kind', 'rank', 'entrants', 'ftl', 'memo', 'pool', 'de', 'createdAt', 'updatedAt'].includes(k))
    && ['name', 'date', 'weapon', 'category', 'kind', 'pool', 'de'].every(k => k in d)
    && isStr(d.name) && d.name.length >= 1 && d.name.length <= 60 && isDay(d.date) && ['foil', 'epee', 'sabre'].includes(d.weapon)
    && ['general', 'univ', 'high', 'junior', 'elem', 'veteran', 'other'].includes(d.category) && ['ind', 'team'].includes(d.kind) && optInt(d, 'rank') && optInt(d, 'entrants')
    && (!('ftl' in d) || d.ftl === '' || (isStr(d.ftl) && d.ftl.length <= 300 && /^https:\/\/\S+$/.test(d.ftl))) && (!('memo' in d) || (isStr(d.memo) && d.memo.length <= 1000))
    && isStr(d.pool) && /^([VD]\t\d{1,2}\t\d{1,2}\t[^\t\n]{0,30}\n){0,30}$/.test(d.pool) && isStr(d.de) && /^((256|128|64|32|16|8|SF|F)\t[VD]\t\d{1,2}\t\d{1,2}\t[^\t\n]{0,30}\n){0,30}$/.test(d.de);
  const nearNow = x => isDay(x) && Math.abs(Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10)) - Date.now()) <= 3 * 864e5;
  const has = (d, k) => Object.prototype.hasOwnProperty.call(d, k);
  const validLic = l => isMap(l) && Object.keys(l).every(k => ['g', 'at', 'xpBase'].includes(k)) && [0, 1, 2, 3, 4].includes(l.g) && (l.at === '' || isDay(l.at)) && isInt(l.xpBase) && l.xpBase >= 0;
  const validDaily = d => (!has(d, 'xp') || (isInt(d.xp) && d.xp >= 0 && d.xp <= 1e7)) && (!has(d, 'level') || (isInt(d.level) && d.level >= 1 && d.level <= 999))
    && (!has(d, 'dailyGoal') || [5, 10, 20].includes(d.dailyGoal)) && (!has(d, 'todayDate') || d.todayDate === '' || nearNow(d.todayDate))
    && (!has(d, 'todayCount') || (isInt(d.todayCount) && d.todayCount >= 0 && d.todayCount <= 1000)) && (!has(d, 'freezes') || (isInt(d.freezes) && d.freezes >= 0 && d.freezes <= 2))
    && (!has(d, 'goalStreak') || (isInt(d.goalStreak) && d.goalStreak >= 0 && d.goalStreak <= 10000)) && (!has(d, 'lastGoalDate') || d.lastGoalDate === '' || isDay(d.lastGoalDate))
    && (!has(d, 'challenge') || d.challenge === null || (isMap(d.challenge) && isDay(d.challenge.date) && typeof d.challenge.correct === 'boolean' && isNum(d.challenge.timeSec) && d.challenge.timeSec >= 0 && d.challenge.timeSec <= 600))
    && (!has(d, 'license') || (isMap(d.license) && keysOk(d.license, ['foil', 'epee', 'sabre']) && ['foil', 'epee', 'sabre'].every(w => validLic(d.license[w]))))
    && (!has(d, 'examLock') || (isMap(d.examLock) && Object.keys(d.examLock).every(k => ['foil', 'epee', 'sabre'].includes(k) && isDay(d.examLock[k]))));
  const licStep = (d, old) => !has(d, 'license') || ['foil', 'epee', 'sabre'].every(w => d.license[w].g <= ((old && old.license && old.license[w] && old.license[w].g) || 0) + 1);
  const validPlayer = d => isMap(d) && BASE.every(k => has(d, k)) && Object.keys(d).every(k => BASE.includes(k) || OPT.includes(k)) && validDaily(d)
    && isStr(d.nickname) && d.nickname.length <= 20 && isInt(d.totalAnswered) && d.totalAnswered >= 0 && isInt(d.totalCorrect) && d.totalCorrect >= 0 && d.totalCorrect <= d.totalAnswered
    && isMap(d.catStats) && Object.keys(d.catStats).length <= 20
    && (d.best === null || (isMap(d.best) && keysOk(d.best, ['score', 'correct', 'timeSec', 'at']) && rec(d.best)))
    && (d.weekly === null || (isMap(d.weekly) && keysOk(d.weekly, ['week', 'score', 'correct', 'timeSec', 'at']) && isStr(d.weekly.week) && d.weekly.week.length <= 10 && rec(d.weekly)))
    && isInt(d.sessions) && d.sessions >= 0 && isInt(d.streakDays) && d.streakDays >= 0 && isStr(d.lastPlayed) && d.lastPlayed.length <= 10 && isStr(d.updatedAt) && d.updatedAt.length <= 40;
  const validSession = d => keysOk(d, ['at', 'mode', 'weapon', 'cats', 'level', 'total', 'correct', 'score', 'timeSec'])
    && isStr(d.at) && ['practice', 'ranked'].includes(d.mode) && isStr(d.weapon) && d.weapon.length <= 10 && Array.isArray(d.cats) && d.cats.length <= 20 && isStr(d.level) && d.level.length <= 5
    && isInt(d.total) && d.total >= 1 && d.total <= 500 && isInt(d.correct) && d.correct >= 0 && d.correct <= d.total && isInt(d.score) && d.score >= 0 && d.score <= d.total * 30
    && isNum(d.timeSec) && d.timeSec >= 0 && d.timeSec <= 5999 && (d.mode === 'practice' || (d.total === 20 && d.score <= 600));
  /* videoQuestions（firestore.rules と同じ検証の写し） */
  const PH = w => (w === 'epee' ? ['first-l', 'first-r', 'double', 'none'] : ['atk-l', 'atk-r', 'pr-l', 'pr-r', 'ca-l', 'ca-r', 'rem-l', 'rem-r', 'pal-l', 'pal-r', 'simul', ...(w === 'foil' ? ['nv'] : [])]);
  const isTime = x => isNum(x) && x >= 0 && x <= 3600;
  const MARKS = /^(?:(?:(?:[0-9]|[1-9][0-9]{1,2}|[1-2][0-9]{3}|3[0-5][0-9]{2})(?:\.[0-9]{1,3})?|3600)\t[^\t\n]{1,40}\n){0,20}$/u;
  const validVQ = d => {
    const keys = ['youtubeId', 'in', 'out', 'fps', 'weapon', 'lamps', 'answer', 'marks', 'title', 'explanation', 'rule', 'consent', 'status', 'createdBy', 'createdAt', 'updatedAt'];
    if (!isMap(d) || !keysOk(d, keys)) return false;
    const w = d.weapon, L = w === 'foil' ? [[null, 'red', 'white'], [null, 'green', 'white']] : [[null, 'red'], [null, 'green']], a = d.answer || {};
    const ok = isStr(d.youtubeId) && (d.youtubeId === '' || /^[A-Za-z0-9_-]{11}$/.test(d.youtubeId))
      && (d.in === null || isTime(d.in)) && (d.out === null || isTime(d.out)) && (d.in === null || d.out === null || d.in < d.out)
      && [30, 60].includes(d.fps) && ['foil', 'epee', 'sabre'].includes(w)
      && isMap(d.lamps) && keysOk(d.lamps, ['left', 'right']) && L[0].includes(d.lamps.left) && L[1].includes(d.lamps.right)
      && isMap(a) && keysOk(a, ['point', 'phrase', 'card'])
      && (a.point === null || (w === 'epee' ? ['left', 'right', 'none', 'both'] : ['left', 'right', 'none']).includes(a.point))
      && (a.phrase === null || PH(w).includes(a.phrase))
      && (a.card === null || ['none', 'yellow-left', 'yellow-right', 'red-left', 'red-right', 'black-left', 'black-right'].includes(a.card))
      && isStr(d.marks) && d.marks.length <= 1200 && MARKS.test(d.marks)
      && isStr(d.title) && [...d.title].length <= 60 && isStr(d.explanation) && [...d.explanation].length <= 1000 && isStr(d.rule) && [...d.rule].length <= 60
      && typeof d.consent === 'boolean' && ['draft', 'published'].includes(d.status) && isStr(d.createdBy) && isStr(d.createdAt) && isStr(d.updatedAt);
    return ok && (d.status === 'draft' || (d.youtubeId !== '' && d.in !== null && d.out !== null && a.point !== null && a.phrase !== null && a.card !== null && d.explanation.length > 0 && d.consent === true));
  };
  /* reports（firestore.rules と同じ検証の写し） */
  const validReport = (d, me) => isMap(d) && keysOk(d, ['qid', 'qtype', 'kind', 'comment', 'mode', 'picked', 'nickname', 'uid', 'createdAt', 'status'])
    && isStr(d.qid) && d.qid.length >= 1 && d.qid.length <= 40 && ['text', 'video'].includes(d.qtype)
    && ['answer', 'explanation', 'wording', 'typo', 'video', 'other'].includes(d.kind) && (d.kind !== 'video' || d.qtype === 'video')
    && isStr(d.comment) && [...d.comment].length <= 500 && ['practice', 'ranked', 'retry', 'video'].includes(d.mode)
    && isStr(d.picked) && [...d.picked].length <= 200 && isStr(d.nickname) && [...d.nickname].length <= 20
    && d.uid === me && isStr(d.createdAt) && d.createdAt.length <= 40 && d.status === 'open';
  const fb = globalThis.__fb = {
    uid: cfg.uid, signIns: 0, subs: 0, denied: [], writes: [], violations: [], inflight: new Set(), listeners: new Set(), imports: [],
    auth: { currentUser: cfg.signedIn ? { uid: cfg.uid, isAnonymous: true } : cfg.googleSignedIn ? { uid: cfg.google.uid, isAnonymous: false, displayName: cfg.google.name || '', email: '' } : null, authStateReady: async () => {}, cbs: new Set() },
    google: cfg.google || null, popupFails: !!cfg.popupFails, redirects: 0,
    isAdmin: () => { const u = fb.auth.currentUser; return !!u && docs.has('admins/' + u.uid); },
    dump: () => Object.fromEntries(docs),
    get: p => (docs.has(p) ? clone(docs.get(p)) : undefined),
    readable: p => { const s = p.split('/'); if (s[0] === 'challenges') return true; if (s[0] === 'results') return !!fb.auth.currentUser && fb.auth.currentUser.uid === s[1]; if (s[0] === 'reports') return fb.isAdmin(); if (s[0] === 'privateStats') return !!fb.auth.currentUser && fb.auth.currentUser.uid === s[1]; if (s[0] === 'admins') return !!fb.auth.currentUser && fb.auth.currentUser.uid === s[1]; if (s[0] === 'videoQuestions') { const d = docs.get(p); return !!d && (d.status === 'published' || fb.isAdmin()); } return s[0] === 'players'; },
    check(p, d) {
      const s = p.split('/'), me = fb.auth.currentUser && fb.auth.currentUser.uid;
      if (cfg.denyAll) return false;
      if (s[0] === 'players' && s.length === 2) return me === s[1] && validPlayer(d) && licStep(d, docs.get(p));
      if (s[0] === 'challenges' && s[2] === 'entries' && s.length === 4) return me === s[3] && !docs.has(p) && nearNow(s[1]) && isMap(d) && keysOk(d, ['correct', 'timeSec', 'nickname', 'at']) && typeof d.correct === 'boolean' && isNum(d.timeSec) && d.timeSec >= 0 && d.timeSec <= 600 && isStr(d.nickname) && [...d.nickname].length <= 20 && isStr(d.at);
      if (s[0] === 'results' && s[2] === 'events' && s.length === 4) return me === s[1] && validResult(d);
      if (s[0] === 'players' && s[2] === 'sessions' && s.length === 4) return me === s[1] && !docs.has(p) && validSession(d);
      if (s[0] === 'privateStats' && s.length === 2) return me === s[1] && keysOk(d, ['perQuestion']) && isMap(d.perQuestion);
      if (s[0] === 'reports' && s.length === 2) { if (fb.failReports) return 'fail'; return !!me && !docs.has(p) && validReport(d, me); }
      if (s[0] === 'videoQuestions' && s.length === 2) { if (!fb.isAdmin() || !validVQ(d)) return false; const prev = docs.get(p); return prev ? d.createdBy === prev.createdBy : d.createdBy === me; }
      return false;
    },
    async set(p, d) {
      if (fb.inflight.has(p)) fb.violations.push(p);
      fb.inflight.add(p);
      try {
        await new Promise(r => setTimeout(r, 5 + Math.random() * 15));
        const okW = fb.check(p, d);
        if (okW === 'fail') { const e = new Error('Failed to get document because the client is offline.'); e.code = 'unavailable'; throw e; }
        if (!okW) { fb.denied.push(p); const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; }
        docs.set(p, clone(d)); fb.writes.push(p);
        setTimeout(() => fb.listeners.forEach(l => l()), 0);
      } finally { fb.inflight.delete(p); }
    },
    async upd(p, patch) {
      await new Promise(r => setTimeout(r, 5));
      const prev = docs.get(p), s = p.split('/'), deny = () => { fb.denied.push(p); const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; };
      if (!prev) { const e = new Error('No document to update'); e.code = 'not-found'; throw e; }
      const next = { ...prev, ...clone(patch) };
      if (s[0] === 'reports') {
        const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(prev[k]));
        if (!fb.isAdmin() || !changed.every(k => ['status', 'note'].includes(k)) || !['open', 'done', 'wontfix'].includes(next.status) || ('note' in next && !(isStr(next.note) && [...next.note].length <= 500))) deny();
      } else if (!fb.check(p, next)) deny();
      docs.set(p, next); fb.writes.push(p);
    },
    async del(p) {
      await new Promise(r => setTimeout(r, 5));
      const s = p.split('/');
      const own = s[0] === 'results' && s.length === 4 && fb.auth.currentUser && fb.auth.currentUser.uid === s[1];
      if (!own && !(['videoQuestions', 'reports'].includes(s[0]) && fb.isAdmin())) { fb.denied.push(p); const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; }
      docs.delete(p);
    },
    children: path => { const n = path.split('/').length + 1; return [...docs.keys()].filter(k => k.startsWith(path + '/') && k.split('/').length === n && fb.readable(k)); }
  };
};

// ---- 偽 ESM モジュールのソース ----
exports.modules = {
  'firebase-app.js': `
    export function initializeApp(cfg){ globalThis.__fb.imports.push('app'); globalThis.__fb.config = cfg; return { options: cfg }; }`,
  'firebase-auth.js': `
    export function getAuth(app){ globalThis.__fb.imports.push('auth'); return globalThis.__fb.auth; }
    export async function signInAnonymously(auth){ await new Promise(r => setTimeout(r, 10)); auth.currentUser = { uid: globalThis.__fb.uid, isAnonymous: true }; globalThis.__fb.signIns++; return { user: auth.currentUser }; }
    export function onAuthStateChanged(auth, cb){ auth.cbs.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => auth.cbs.delete(cb); }
    const fire = auth => setTimeout(() => auth.cbs.forEach(cb => cb(auth.currentUser)), 0);
    export class GoogleAuthProvider {}
    export async function signInWithPopup(auth){ const fb = globalThis.__fb; await new Promise(r => setTimeout(r, 10)); if (fb.popupFails) { const e = new Error('popup'); e.code = 'auth/popup-blocked'; throw e; } auth.currentUser = { uid: fb.google.uid, isAnonymous: false, displayName: fb.google.name || '', email: '' }; fire(auth); return { user: auth.currentUser }; }
    export async function signInWithRedirect(auth){ const fb = globalThis.__fb; fb.redirects++; auth.currentUser = { uid: fb.google.uid, isAnonymous: false, displayName: fb.google.name || '', email: '' }; fire(auth); }
    export async function getRedirectResult(){ return null; }
    export async function signOut(auth){ auth.currentUser = null; fire(auth); }`,
  'firebase-firestore.js': `
    const fb = globalThis.__fb;
    const getIn = (o, f) => f.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
    const snapDoc = p => { const d = fb.readable(p) ? fb.get(p) : undefined; return { id: p.split('/').pop(), exists: () => d !== undefined, data: () => d, metadata: { fromCache: false, hasPendingWrites: false } }; };
    export function getFirestore(){ fb.imports.push('firestore'); return { type: 'db' }; }
    export const doc = (db, ...segs) => { const path = segs.join('/'); if (path.split('/').length % 2) throw new Error('bad doc path ' + path); return { type: 'doc', path }; };
    export function deleteDoc(ref){ return fb.del(ref.path); }
    export async function addDoc(col, data){ const id = 'r' + Math.random().toString(36).slice(2, 12); const path = col.path + '/' + id; await fb.set(path, data); return { id, path, type: 'doc' }; }
    export function updateDoc(ref, patch){ return fb.upd(ref.path, patch); }
    export const collection = (db, path) => { if (path.split('/').length % 2 === 0) throw new Error('bad collection path ' + path); return { type: 'collection', path }; };
    export const orderBy = (field, dir = 'asc') => ({ kind: 'order', field, dir });
    export const limit = n => ({ kind: 'limit', n });
    export const where = (field, op, value) => ({ kind: 'where', field, op, value });
    export const query = (col, ...cs) => ({ type: 'query', path: col.path, cs });
    function run(q){
      let ds = fb.children(q.path).map(snapDoc);
      for (const c of (q.cs || [])) {
        if (c.kind === 'order') { ds = ds.filter(d => getIn(d.data(), c.field) !== undefined); ds.sort((a, b) => { const x = getIn(a.data(), c.field), y = getIn(b.data(), c.field); const v = x === y ? 0 : x === null ? -1 : y === null ? 1 : x > y ? 1 : -1; return c.dir === 'desc' ? -v : v; }); }
        if (c.kind === 'limit') ds = ds.slice(0, c.n);
        if (c.kind === 'where') ds = ds.filter(d => { const v = getIn(d.data(), c.field); return c.op === '==' ? v === c.value : c.op === '!=' ? v !== c.value : true; });
      }
      return { docs: ds, size: ds.length, empty: !ds.length, metadata: { fromCache: false, hasPendingWrites: false } };
    }
    export async function getDoc(ref){ await new Promise(r => setTimeout(r, 5)); return snapDoc(ref.path); }
    export async function getDocs(q){ await new Promise(r => setTimeout(r, 5)); return run(q.type === 'query' ? q : { path: q.path, cs: [] }); }
    export function setDoc(ref, data){ return fb.set(ref.path, data); }
    export function onSnapshot(q, next, err){ fb.subs++; const l = () => next(run(q.type === 'query' ? q : { path: q.path, cs: [] })); fb.listeners.add(l); setTimeout(l, 0); return () => fb.listeners.delete(l); }`
};
