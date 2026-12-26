import { sqliteStore } from './sqlite-store.mjs'
import { indexedDbStore } from './indexeddb-store.mjs'
import { conformance } from './conformance.mjs'

let pool
async function wasmStore(name, options) {
  if (!pool) {
    const { default: init } = await import('/node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs')
    pool = await (await init()).installOpfsSAHPoolVfs({ name: 'spike-pool', initialCapacity: 12 })
  }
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
  async write(kind) { // until the browser is killed
    const s = await open(kind, 'kill-' + kind); const epoch = await s.acquire(); let head = await s.head()
    for (;;) { head = await s.commit({ expect: { epoch, head }, append: [{ text: 'x'.repeat(1000) }], put: [['state', 'now', { n: head + 1 }]] }); postMessage({ ack: head }) }
  },
  async verify(kind) {
    const s = await open(kind, 'kill-' + kind); const head = await s.head(); const n = (await s.get('state', 'now'))?.n ?? 0
    const events = await s.events(1, 1e9); await s.close()
    return { head, consistent: n === head && events.length === head && events.every(([k], i) => k === i + 1) }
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
  drop: (kind) => new Promise((ok, no) => { const r = indexedDB.deleteDatabase('res-' + kind); r.onsuccess = () => ok(true); r.onerror = () => no(r.error) }),
}
onmessage = async ({ data: { id, op, args } }) => {
  try { postMessage({ id, result: await ops[op](...args) }) } catch (e) { postMessage({ id, error: String(e?.stack ?? e) }) }
}
