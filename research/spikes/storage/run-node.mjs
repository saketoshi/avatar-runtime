import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sqliteStore } from './sqlite-store.mjs'
import { conformance } from './conformance.mjs'

const dir = mkdtempSync(join(tmpdir(), 'store-'))
const open = (file, options, wal = true) => {
  const d = new DatabaseSync(join(dir, file))
  if (wal) d.exec('PRAGMA journal_mode=WAL')
  return sqliteStore({ exec: (s) => d.exec(s), run: (s, p) => d.prepare(s).run(...p), all: (s, p) => d.prepare(s).all(...p), close: () => d.close() }, options)
}
const { count, failed } = await conformance(() => open('c.db'))
console.log(`node:sqlite  conformance ${count - failed.length}/${count}`, failed)

const copies = (prefix, mark) => readdirSync(dir).filter((f) => f.startsWith(prefix)).reduce((n, f) => n + readFileSync(join(dir, f)).toString('latin1').split(mark).length - 1, 0)
for (const secureDelete of [false, true]) {
  const name = `r-${secureDelete}.db`
  const s = open(name, { secureDelete })
  const mark = 'MARK' + crypto.randomUUID()
  const epoch = await s.acquire()
  await s.commit({ expect: { epoch, head: 0 }, put: [['content', 'keep', 'k'.repeat(300)], ['content', 'x', mark + ' '.repeat(200)]] })
  await s.commit({ expect: { epoch, head: 0 }, del: [['content', 'x']] })
  const before = copies(name, mark)
  const scrubbed = await s.scrub(); const after = copies(name, mark)
  await s.close()
  console.log(`node:sqlite  secure_delete=${secureDelete}  copies of the deleted text on disk: after the delete ${before}, after scrub (${scrubbed}) ${after}`)
}
// A full-text index keeps its own copy of the words, with its own setting.
for (const wipe of [false, true]) {
  const name = `f-${wipe}.db`; const d = new DatabaseSync(join(dir, name)); const mark = 'zq' + crypto.randomUUID().replaceAll('-', '')
  d.exec('PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; CREATE VIRTUAL TABLE f USING fts5(t)')
  if (wipe) d.exec("INSERT INTO f(f, rank) VALUES('secure-delete', 1)")
  const add = d.prepare('INSERT INTO f VALUES(?)')
  for (let i = 1; i <= 50; i++) add.run(i === 21 ? mark : 'word' + i)
  d.exec('DELETE FROM f WHERE rowid = 21; PRAGMA wal_checkpoint(TRUNCATE)')
  console.log(`node:sqlite  FTS5 secure-delete=${wipe}  the deleted word is still on disk: ${copies(name, mark.slice(2)) > 0}`) // words share their first letters
  d.close()
}
rmSync(dir, { recursive: true })
process.exit(failed.length ? 1 : 0)
