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
  const validPlayer = d => keysOk(d, ['nickname', 'totalAnswered', 'totalCorrect', 'catStats', 'best', 'weekly', 'sessions', 'streakDays', 'lastPlayed', 'updatedAt'])
    && isStr(d.nickname) && d.nickname.length <= 20 && isInt(d.totalAnswered) && d.totalAnswered >= 0 && isInt(d.totalCorrect) && d.totalCorrect >= 0 && d.totalCorrect <= d.totalAnswered
    && isMap(d.catStats) && Object.keys(d.catStats).length <= 20
    && (d.best === null || (isMap(d.best) && keysOk(d.best, ['score', 'correct', 'timeSec', 'at']) && rec(d.best)))
    && (d.weekly === null || (isMap(d.weekly) && keysOk(d.weekly, ['week', 'score', 'correct', 'timeSec', 'at']) && isStr(d.weekly.week) && d.weekly.week.length <= 10 && rec(d.weekly)))
    && isInt(d.sessions) && d.sessions >= 0 && isInt(d.streakDays) && d.streakDays >= 0 && isStr(d.lastPlayed) && d.lastPlayed.length <= 10 && isStr(d.updatedAt) && d.updatedAt.length <= 40;
  const validSession = d => keysOk(d, ['at', 'mode', 'weapon', 'cats', 'level', 'total', 'correct', 'score', 'timeSec'])
    && isStr(d.at) && ['practice', 'ranked'].includes(d.mode) && isStr(d.weapon) && d.weapon.length <= 10 && Array.isArray(d.cats) && d.cats.length <= 20 && isStr(d.level) && d.level.length <= 5
    && isInt(d.total) && d.total >= 1 && d.total <= 500 && isInt(d.correct) && d.correct >= 0 && d.correct <= d.total && isInt(d.score) && d.score >= 0 && d.score <= d.total * 30
    && isNum(d.timeSec) && d.timeSec >= 0 && d.timeSec <= 5999 && (d.mode === 'practice' || (d.total === 20 && d.score <= 600));
  const fb = globalThis.__fb = {
    uid: cfg.uid, signIns: 0, subs: 0, denied: [], writes: [], violations: [], inflight: new Set(), listeners: new Set(), imports: [],
    auth: { currentUser: cfg.signedIn ? { uid: cfg.uid, isAnonymous: true } : null, authStateReady: async () => {} },
    dump: () => Object.fromEntries(docs),
    get: p => (docs.has(p) ? clone(docs.get(p)) : undefined),
    readable: p => { const s = p.split('/'); if (s[0] === 'privateStats') return !!fb.auth.currentUser && fb.auth.currentUser.uid === s[1]; return s[0] === 'players'; },
    check(p, d) {
      const s = p.split('/'), me = fb.auth.currentUser && fb.auth.currentUser.uid;
      if (cfg.denyAll) return false;
      if (s[0] === 'players' && s.length === 2) return me === s[1] && validPlayer(d);
      if (s[0] === 'players' && s[2] === 'sessions' && s.length === 4) return me === s[1] && !docs.has(p) && validSession(d);
      if (s[0] === 'privateStats' && s.length === 2) return me === s[1] && keysOk(d, ['perQuestion']) && isMap(d.perQuestion);
      return false;
    },
    async set(p, d) {
      if (fb.inflight.has(p)) fb.violations.push(p);
      fb.inflight.add(p);
      try {
        await new Promise(r => setTimeout(r, 5 + Math.random() * 15));
        if (!fb.check(p, d)) { fb.denied.push(p); const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; }
        docs.set(p, clone(d)); fb.writes.push(p);
        setTimeout(() => fb.listeners.forEach(l => l()), 0);
      } finally { fb.inflight.delete(p); }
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
    export function onAuthStateChanged(auth, cb){ setTimeout(() => cb(auth.currentUser), 0); return () => {}; }`,
  'firebase-firestore.js': `
    const fb = globalThis.__fb;
    const getIn = (o, f) => f.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
    const snapDoc = p => { const d = fb.readable(p) ? fb.get(p) : undefined; return { id: p.split('/').pop(), exists: () => d !== undefined, data: () => d, metadata: { fromCache: false, hasPendingWrites: false } }; };
    export function getFirestore(){ fb.imports.push('firestore'); return { type: 'db' }; }
    export const doc = (db, path) => { if (path.split('/').length % 2) throw new Error('bad doc path ' + path); return { type: 'doc', path }; };
    export const collection = (db, path) => { if (path.split('/').length % 2 === 0) throw new Error('bad collection path ' + path); return { type: 'collection', path }; };
    export const orderBy = (field, dir = 'asc') => ({ kind: 'order', field, dir });
    export const limit = n => ({ kind: 'limit', n });
    export const query = (col, ...cs) => ({ type: 'query', path: col.path, cs });
    function run(q){
      let ds = fb.children(q.path).map(snapDoc);
      for (const c of (q.cs || [])) {
        if (c.kind === 'order') { ds = ds.filter(d => getIn(d.data(), c.field) !== undefined); ds.sort((a, b) => { const x = getIn(a.data(), c.field), y = getIn(b.data(), c.field); const v = x === y ? 0 : x === null ? -1 : y === null ? 1 : x > y ? 1 : -1; return c.dir === 'desc' ? -v : v; }); }
        if (c.kind === 'limit') ds = ds.slice(0, c.n);
      }
      return { docs: ds, size: ds.length, empty: !ds.length, metadata: { fromCache: false, hasPendingWrites: false } };
    }
    export async function getDoc(ref){ await new Promise(r => setTimeout(r, 5)); return snapDoc(ref.path); }
    export async function getDocs(q){ await new Promise(r => setTimeout(r, 5)); return run(q.type === 'query' ? q : { path: q.path, cs: [] }); }
    export function setDoc(ref, data){ return fb.set(ref.path, data); }
    export function onSnapshot(q, next, err){ fb.subs++; const l = () => next(run(q.type === 'query' ? q : { path: q.path, cs: [] })); fb.listeners.add(l); setTimeout(l, 0); return () => fb.listeners.delete(l); }`
};
