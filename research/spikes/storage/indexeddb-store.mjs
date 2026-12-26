// The same Store on IndexedDB. Everything inside commit() stays in one transaction, so nothing else may be awaited there.
import { Conflict } from './sqlite-store.mjs'

const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error) })

export async function indexedDbStore(name, { durability = 'strict' } = {}) {
  const open = indexedDB.open(name, 1)
  open.onupgradeneeded = () => {
    open.result.createObjectStore('ev'); open.result.createObjectStore('kv'); open.result.createObjectStore('meta')
  }
  const db = await done(open)
  const tx = (mode, work) => new Promise((ok, no) => {
    const t = db.transaction(['ev', 'kv', 'meta'], mode, { durability })
    let result, failure
    t.oncomplete = () => ok(result)
    t.onabort = () => no(failure ?? t.error)
    work(t).then((r) => { result = r }, (e) => { failure = e; try { t.abort() } catch { no(e) } })
  })
  const lastSeq = async (t) => (await done(t.objectStore('ev').openKeyCursor(null, 'prev')))?.key ?? 0
  const epochOf = async (t) => (await done(t.objectStore('meta').get('epoch'))) ?? 0
  return {
    acquire: () => tx('readwrite', async (t) => { const n = (await epochOf(t)) + 1; await done(t.objectStore('meta').put(n, 'epoch')); return n }),
    head: () => tx('readonly', lastSeq),
    commit: ({ expect, append = [], put = [], del = [] }) => tx('readwrite', async (t) => {
      const [e, h] = await Promise.all([epochOf(t), lastSeq(t)])
      if (expect.epoch !== e || expect.head !== h) throw new Conflict('stale')
      let seq = h
      const all = []
      for (const body of append) all.push(done(t.objectStore('ev').add(body, ++seq)))
      for (const [tbl, k, v] of put) all.push(done(t.objectStore('kv').put(v, [tbl, k])))
      for (const [tbl, k] of del) all.push(done(t.objectStore('kv').delete([tbl, k])))
      await Promise.all(all)
      return seq
    }),
    get: (tbl, k) => tx('readonly', (t) => done(t.objectStore('kv').get([tbl, k]))),
    list: (tbl) => tx('readonly', async (t) => {
      const range = IDBKeyRange.bound([tbl], [tbl, []])
      const [ks, vs] = await Promise.all([done(t.objectStore('kv').getAllKeys(range)), done(t.objectStore('kv').getAll(range))])
      return ks.map((k, i) => [k[1], vs[i]])
    }),
    events: (from, limit) => tx('readonly', async (t) => {
      const range = IDBKeyRange.lowerBound(from)
      const [ks, vs] = await Promise.all([done(t.objectStore('ev').getAllKeys(range, limit)), done(t.objectStore('ev').getAll(range, limit))])
      return ks.map((k, i) => [k, vs[i]])
    }),
    scrub: async () => false, // the browser decides when deleted data leaves the disk
    close: async () => db.close(),
  }
}
