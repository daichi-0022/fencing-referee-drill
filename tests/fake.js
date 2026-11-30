// Playwright addInitScript 用：メモリ上の偽 window.claude.use（db / user）
module.exports = function fakeClaude(cfg) {
  if (cfg.seedLocal && !localStorage.getItem('refdrill.v1')) localStorage.setItem('refdrill.v1', JSON.stringify(cfg.seedLocal));
  if (cfg.mode === 'none') return; // window.claude 自体なし（file:// 相当）
  const docs = new Map(Object.entries(cfg.state || {}));
  const listeners = new Set();
  const inflight = new Set();
  window.__fake = { violations: [], writes: [], subs: 0, dump: () => Object.fromEntries(docs) };
  const segs = p => p.split('/');
  const clone = o => JSON.parse(JSON.stringify(o));
  const wait = () => new Promise(r => setTimeout(r, 5 + Math.random() * 20));
  const err = code => ({ code, message: code });
  const visible = p => { const s = segs(p); return !(s[0] === 'data' && s[1] === 'users' && s[2] !== cfg.uid); };
  const writable = p => {
    if (cfg.mode === 'refuse') return false;
    const s = segs(p);
    if (s[0] === 'players') return s[1] === cfg.uid;
    if (s[0] === 'data' && s[1] === 'users') return s[2] === cfg.uid;
    return false;
  };
  const snap = p => { const d = docs.get(p); const ok = d !== undefined && visible(p); return { id: segs(p).pop(), exists: ok, data: () => (ok ? clone(d) : undefined), metadata: { fromCache: false, hasPendingWrites: false } }; };
  const notify = () => setTimeout(() => listeners.forEach(l => l()), 0);
  function docRef(path) {
    if (segs(path).length % 2) throw new TypeError('doc path parity ' + path);
    const write = async (data, merge) => {
      if (inflight.has(path)) window.__fake.violations.push(path);
      inflight.add(path);
      try {
        await wait();
        if (!writable(path)) throw err('invalid_argument');
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw err('invalid_argument');
        docs.set(path, merge ? { ...(docs.get(path) || {}), ...clone(data) } : clone(data));
        window.__fake.writes.push(path);
        notify();
      } finally { inflight.delete(path); }
    };
    return {
      id: segs(path).pop(), path,
      get: async () => { await wait(); return snap(path); },
      set: d => write(d, false),
      update: d => { if (!docs.has(path)) return Promise.reject(err('invalid_argument')); return write(d, true); },
      delete: async () => { await wait(); if (!writable(path)) throw err('invalid_argument'); docs.delete(path); notify(); },
      onSnapshot(next) { window.__fake.subs++; const run = () => next(snap(path)); listeners.add(run); setTimeout(run, 0); return () => listeners.delete(run); },
      collection: p => collRef(path + '/' + p)
    };
  }
  function collRef(path, o = {}) {
    if (segs(path).length % 2 === 0) throw new TypeError('collection path parity ' + path);
    const n = segs(path).length + 1;
    const qsnap = () => {
      let ds = [...docs.keys()].filter(k => k.startsWith(path + '/') && segs(k).length === n && visible(k)).sort().map(snap);
      if (o.order) { const [f, dir] = o.order; ds.sort((a, b) => { const x = a.data()[f], y = b.data()[f]; return (x > y ? 1 : x < y ? -1 : 0) * (dir === 'desc' ? -1 : 1); }); }
      if (o.limit) ds = ds.slice(0, o.limit);
      return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
    };
    return {
      path,
      where: () => collRef(path, o),
      orderBy: (f, dir = 'asc') => collRef(path, { ...o, order: [f, dir] }),
      limit: l => collRef(path, { ...o, limit: l }),
      doc: id => docRef(path + '/' + (id || Math.random().toString(36).slice(2))),
      add: async d => { const r = docRef(path + '/' + Math.random().toString(36).slice(2)); await r.set(d); return r; },
      get: async () => { await wait(); return qsnap(); },
      onSnapshot(next) { window.__fake.subs++; const run = () => next(qsnap()); listeners.add(run); setTimeout(run, 0); return () => listeners.delete(run); }
    };
  }
  const DB = Object.freeze({ doc: docRef, collection: p => collRef(p) });
  const names = cfg.names || {};
  const USER = Object.freeze({
    id: async () => cfg.uid,
    me: async () => ({ id: cfg.uid, name: names[cfg.uid] || '', avatarUrl: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 10 10%22%3E%3Crect width=%2210%22 height=%2210%22 fill=%22%23888%22/%3E%3C/svg%3E', color: '#888', email: null, isOwner: false, canEdit: false }),
    profiles: async ids => Object.fromEntries([].concat(ids).map(id => [id, { id, name: names[id] || '', avatarUrl: '', color: '#888', email: null, isMe: id === cfg.uid, guest: false, roles: null }])),
    can: async () => (cfg.canWrite === undefined ? null : cfg.canWrite),
    isOwner: async () => false, canEdit: async () => false, name: async () => names[cfg.uid] || ''
  });
  window.claude = Object.freeze({ use: async n => (cfg.mode === 'nodb' ? null : n === 'db' ? DB : n === 'user' ? USER : null) });
};
