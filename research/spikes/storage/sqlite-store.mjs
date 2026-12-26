// Store on top of any synchronous SQLite handle: { exec(sql), run(sql, params), all(sql, params) }.
export class Conflict extends Error {}

export function sqliteStore(db, { secureDelete = true } = {}) {
  db.exec(`PRAGMA secure_delete=${secureDelete ? 'ON' : 'OFF'}`)
  db.exec('PRAGMA synchronous=FULL')
  db.exec('CREATE TABLE IF NOT EXISTS ev(seq INTEGER PRIMARY KEY, body TEXT NOT NULL)')
  db.exec('CREATE TABLE IF NOT EXISTS kv(tbl TEXT, k TEXT, v TEXT NOT NULL, PRIMARY KEY(tbl, k)) WITHOUT ROWID')
  db.exec('CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1), epoch INTEGER NOT NULL)')
  db.exec('INSERT OR IGNORE INTO meta VALUES(1, 0)')
  const head = () => db.all('SELECT coalesce(max(seq), 0) AS n FROM ev', [])[0].n
  const epoch = () => db.all('SELECT epoch AS n FROM meta', [])[0].n
  const tx = (work) => {
    db.exec('BEGIN IMMEDIATE')
    try { const r = work(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
  }
  return {
    async acquire() { return tx(() => { db.run('UPDATE meta SET epoch = epoch + 1', []); return epoch() }) },
    async head() { return head() },
    async commit({ expect, append = [], put = [], del = [] }) {
      return tx(() => {
        if (expect.epoch !== epoch() || expect.head !== head()) throw new Conflict('stale')
        let seq = expect.head
        for (const body of append) db.run('INSERT INTO ev VALUES(?, ?)', [++seq, JSON.stringify(body)])
        for (const [tbl, k, v] of put) db.run('INSERT INTO kv VALUES(?, ?, ?) ON CONFLICT DO UPDATE SET v = excluded.v', [tbl, k, JSON.stringify(v)])
        for (const [tbl, k] of del) db.run('DELETE FROM kv WHERE tbl = ? AND k = ?', [tbl, k])
        return seq
      })
    },
    async get(tbl, k) { const r = db.all('SELECT v FROM kv WHERE tbl = ? AND k = ?', [tbl, k]); return r.length ? JSON.parse(r[0].v) : undefined },
    async list(tbl) { return db.all('SELECT k, v FROM kv WHERE tbl = ? ORDER BY k', [tbl]).map((r) => [r.k, JSON.parse(r.v)]) },
    async events(from, limit) { return db.all('SELECT seq, body FROM ev WHERE seq >= ? ORDER BY seq LIMIT ?', [from, limit]).map((r) => [r.seq, JSON.parse(r.body)]) },
    // Fold the write-ahead log into the file and empty it, so that deleted text does not stay there. False if a reader held it back.
    async scrub() { return db.all('PRAGMA wal_checkpoint(TRUNCATE)', [])[0].busy === 0 },
    async close() { db.close() },
  }
}
