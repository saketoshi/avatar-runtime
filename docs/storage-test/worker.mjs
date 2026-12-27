import { sqliteStore } from './sqlite-store.mjs'
import { indexedDbStore } from './indexeddb-store.mjs'
import { conformance } from './conformance.mjs'

let pool
async function openPool() {
  const { default: init } = await import(new URL(self.location).searchParams.get('sqlite') ?? '/node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs')
  const sqlite3 = await init()
  // One page at a time. The lock is held until this worker ends.
  await new Promise((ok, no) => navigator.locks.request('spike-pool', { signal: AbortSignal.timeout(10000) }, () => { ok(); return new Promise(() => {}) }).catch(no))
  for (let tries = 0; ; tries++) { // after a reload or a kill, the old page may keep its files open for a moment
    // Without preserveOnInitFailure, a failed start tries to delete every database in the pool.
    try { return await sqlite3.installOpfsSAHPoolVfs({ name: 'spike-pool', initialCapacity: 12, preserveOnInitFailure: true, forceReinitIfPreviouslyFailed: true }) } catch (e) { if (tries >= 20) throw e }
    await new Promise((ok) => setTimeout(ok, 250))
  }
}
async function wasmStore(name, options) {
  pool ??= await openPool()
  const d = new pool.OpfsSAHPoolDb('/' + name)
  return sqliteStore({
    exec: (s) => d.exec(s), run: (s, bind) => d.exec({ sql: s, bind: bind.length ? bind : undefined }),
    all: (s, bind) => d.exec({ sql: s, bind: bind.length ? bind : undefined, rowMode: 'object', returnValue: 'resultRows' }), close: () => d.close(),
  }, options)
}
const open = (kind, name) => ({
  'idb-strict': () => indexedDbStore(name, { durability: 'strict' }), 'idb-relaxed': () => indexedDbStore(name, { durability: 'relaxed' }),
  'opfs-sqlite': () => wasmStore(name), 'opfs-sqlite-nowipe': () => wasmStore(name, { secureDelete: false }),
})[kind]()

const ops = {
  conformance: (kind) => conformance(() => open(kind, 'conf-' + kind)),
  async latency(kind, n) {
    const s = await open(kind, 'lat-' + kind); const epoch = await s.acquire(); let head = await s.head(); const t = []
    for (let i = 0; i < n; i++) { const a = performance.now(); head = await s.commit({ expect: { epoch, head }, append: [{ i, text: 'x'.repeat(1000) }], put: [['state', 'now', { i }]] }); t.push(performance.now() - a) }
    await s.close(); t.sort((a, b) => a - b)
    return { p50: t[n >> 1], p99: t[Math.floor(n * 0.99)] }
  },
  async write(kind, run = 0) { // until the browser is killed
    const s = await open(kind, 'kill-' + kind); const epoch = await s.acquire(); let head = await s.head()
    for (;;) { head = await s.commit({ expect: { epoch, head }, append: [{ run, text: 'x'.repeat(1000) }], put: [['state', 'now', { n: head + 1 }]] }); postMessage({ kind, ack: head }) }
  },
  async verify(kind) {
    const s = await open(kind, 'kill-' + kind); const head = await s.head(); const n = (await s.get('state', 'now'))?.n ?? 0
    const events = await s.events(1, 1e9); await s.close()
    return { head, run: events.at(-1)?.[1].run, consistent: n === head && events.length === head && events.every(([k], i) => k === i + 1) }
  },
  async residue(kind, mark, rawKey, keep = false) {
    const name = 'res-' + kind; const s = await open(kind, name); const epoch = await s.acquire()
    await s.commit({ expect: { epoch, head: 0 }, put: [['content', 'keep', 'k'.repeat(300)], ['content', 'x', mark + ' '.repeat(200)]] })
    if (rawKey && kind.startsWith('idb')) {
      const key = await crypto.subtle.importKey('raw', new Uint8Array(rawKey), 'AES-GCM', false, ['encrypt', 'decrypt']) // non-extractable
      await s.commit({ expect: { epoch, head: 0 }, put: [['key', 'x', key]] })
    }
    if (keep) return s.close() // the control: the search has to find what was not deleted
    await s.commit({ expect: { epoch, head: 0 }, del: [['content', 'x'], ['key', 'x']] })
    await s.scrub()
    const gone = (await s.get('content', 'x')) === undefined
    await s.close(); return gone
  },
  async clear(kind, name) { // forget an earlier run, so that a store starts empty
    if (kind.startsWith('opfs')) { await (await wasmStore(name)).close(); pool.unlink('/' + name) } else await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = ok; r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked')) })
    return true
  },
  drop: (kind) => new Promise((ok, no) => { const r = indexedDB.deleteDatabase('res-' + kind); r.onsuccess = () => ok(true); r.onerror = () => no(r.error) }),
}
onmessage = async ({ data: { id, op, args } }) => {
  try { postMessage({ id, result: await ops[op](...args) }) } catch (e) { postMessage({ id, error: String(e?.stack ?? e) }) }
}
