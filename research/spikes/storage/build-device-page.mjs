// Collects the phone test into docs/storage-test, which GitHub Pages serves as it is.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = new URL('.', import.meta.url)
const lib = new URL('../node_modules/@sqlite.org/sqlite-wasm/', here)
const out = new URL('../../../docs/storage-test/', here)
rmSync(out, { recursive: true, force: true })
mkdirSync(new URL('sqlite/', out), { recursive: true })
copyFileSync(new URL('device-page.html', here), new URL('index.html', out))
for (const f of ['worker.mjs', 'sqlite-store.mjs', 'indexeddb-store.mjs', 'conformance.mjs']) copyFileSync(new URL(f, here), new URL(f, out))
const main = readFileSync(new URL('dist/index.mjs', lib), 'utf8')
const needed = readdirSync(new URL('dist/', lib)).filter((f) => main.includes(f) || f === 'sqlite3.wasm' || f === 'sqlite3-opfs-async-proxy.js')
for (const f of ['index.mjs', ...needed]) copyFileSync(new URL('dist/' + f, lib), new URL('sqlite/' + f, out))
copyFileSync(new URL('LICENSE.md', lib), new URL('sqlite/LICENSE.md', out))
writeFileSync(new URL('manifest.json', out), JSON.stringify({ name: '保存テスト', short_name: '保存テスト', start_url: './', scope: './', display: 'standalone' }) + '\n')
writeFileSync(new URL('../.nojekyll', out), '')
console.log(fileURLToPath(out), readdirSync(out), readdirSync(new URL('sqlite/', out)))
