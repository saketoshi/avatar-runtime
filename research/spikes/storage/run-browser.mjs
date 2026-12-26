// Runs the same checks in Chromium: conformance, commit time, killing the browser while it writes, and what stays on disk after a delete.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const here = fileURLToPath(new URL('.', import.meta.url))
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm' }
const server = createServer((q, r) => {
  const path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^\/+/, '')
  const file = [here, join(here, '..')].map((d) => join(d, path)).find((f) => existsSync(f))
  if (!file || path.startsWith('..')) return r.writeHead(404).end()
  r.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
}).listen(0, '127.0.0.1')
await new Promise((ok) => server.once('listening', ok))
const url = `http://127.0.0.1:${server.address().port}/page.html`

const profiles = []
const profile = () => { const d = mkdtempSync(join(tmpdir(), 'chrome-')); profiles.push(d); return d }
async function start(dir, flags = []) {
  rmSync(join(dir, 'DevToolsActivePort'), { force: true })
  const p = spawn(process.env.CHROMIUM ?? chromium.executablePath(), ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}`, ...flags, 'about:blank'], { stdio: 'ignore', detached: true })
  const port = join(dir, 'DevToolsActivePort')
  for (let i = 0; i < 200 && !existsSync(port); i++) await new Promise((ok) => setTimeout(ok, 50))
  await new Promise((ok) => setTimeout(ok, 50))
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + readFileSync(port, 'utf8').split('\n')[0])
  const page = await browser.contexts()[0].newPage()
  await page.goto(url)
  await page.waitForFunction(() => window.ready)
  const exited = new Promise((ok) => p.once('exit', ok))
  return {
    page, call: (...a) => page.evaluate((x) => window.call(...x), a),
    kill: async () => { try { process.kill(-p.pid, 'SIGKILL') } catch {} await exited; await browser.close().catch(() => {}) },
    quit: async () => { const c = await browser.newBrowserCDPSession(); await c.send('Browser.close').catch(() => {}); await exited },
  }
}
const files = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
const copies = (dir, bytes) => files(dir).reduce((n, f) => { const b = readFileSync(f); for (let i = b.indexOf(bytes); i >= 0; i = b.indexOf(bytes, i + 1)) n++; return n }, 0)

const rounds = Number(process.argv[2] ?? 10)
let bad = 0
try {
  const kinds = ['idb-strict', 'idb-relaxed', 'opfs-sqlite']
  const b = await start(profile())
  for (const kind of kinds) {
    const { count, failed } = await b.call('conformance', kind); bad += failed.length
    const t = await b.call('latency', kind, 300)
    console.log(`${kind}  conformance ${count - failed.length}/${count} ${failed}  commit p50 ${t.p50.toFixed(2)} ms, p99 ${t.p99.toFixed(2)} ms`)
  }
  await b.quit()

  await Promise.all(kinds.map(async (kind) => {
    const dir = profile(); let broken = 0; let lost = 0; let head = 0
    for (let i = 0; i < rounds; i++) {
      const w = await start(dir)
      w.page.evaluate((k) => { window.call('write', k) }, kind).catch(() => {})
      await new Promise((ok) => setTimeout(ok, 300 + Math.random() * 500))
      const acked = await w.page.evaluate(() => window.ack ?? 0)
      await w.kill()
      const v = await start(dir); const r = await v.call('verify', kind); await v.quit()
      if (!r.consistent) broken++
      if (r.head < acked) lost++
      head = r.head
    }
    bad += broken
    console.log(`${kind}  browser killed ${rounds} times: inconsistent ${broken}, acknowledged commits missing ${lost}, events ${head}`)
  }))

  // Chromium keeps IndexedDB in LevelDB or in SQLite depending on a field trial, so both are looked at.
  const levelDb = ['--disable-field-trial-config']
  for (const [kind, flags] of [['idb-strict', levelDb], ['idb-strict', []], ['opfs-sqlite-nowipe', []], ['opfs-sqlite', []]]) {
    const mark = 'MARK' + crypto.randomUUID(); const key = crypto.getRandomValues(new Uint8Array(32))
    const count = (dir, bytes = mark) => copies(dir, Buffer.from(bytes))
    const control = profile(); const dir = profile()
    let w = await start(control, flags); await w.call('residue', kind, mark, [...key], true); await w.quit()
    w = await start(dir, flags); await w.call('residue', kind, mark, [...key])
    await new Promise((ok) => setTimeout(ok, 500)); const running = count(dir); await w.quit()
    const engine = !kind.startsWith('idb') ? '' : files(dir).some((f) => f.includes('.indexeddb.leveldb')) ? ' (LevelDB)' : files(dir).some((f) => /IndexedDB/.test(f) && readFileSync(f).subarray(0, 15).equals(Buffer.from('SQLite format 3'))) ? ' (SQLite)' : ' (unknown engine)'
    let line = `${kind}${engine}  copies of the deleted text on disk: ${running} while the browser runs, ${count(dir)} after it quits (${count(control)} if never deleted)`
    if (engine) {
      const keys = count(dir, key)
      w = await start(dir, flags); await w.quit(); line += `, after a restart ${count(dir)}`
      w = await start(dir, flags); await w.call('drop', kind); await w.quit(); line += `, after deleting the whole database ${count(dir)}`
      line += `; copies of the deleted non-extractable key ${keys} (${count(control, key)} if never deleted)`
    }
    console.log(line)
  }
} finally { server.close(); for (const d of profiles) rmSync(d, { recursive: true, force: true, maxRetries: 5 }) }
process.exit(bad ? 1 : 0)
