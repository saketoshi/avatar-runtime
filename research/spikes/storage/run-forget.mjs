// 30 days of synthetic chat. One message holds a secret; some later replies repeat it, with or without the original in view.
import { affected, forget } from './forget.mjs'

function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 } }
const WINDOW = 23; const DAYS = 30; const TURNS = 10; const SECRET = 'SECRET'
function world(random, day, lostSources) {
  const items = []; const messages = []; const memories = []; let seq = 0
  const add = (kind, sources, text) => { const i = { id: `${kind}-${++seq}`, seq, kind, sources, text }; items.push(i); return i }
  let target
  for (let d = 0; d < DAYS; d++) {
    const today = []
    for (let t = 0; t < TURNS; t++) {
      const user = add('message', [], 'user'); if (d === day && t === 3) { user.text = SECRET; target = user.id } messages.push(user)
      const recalled = memories.slice(-5)
      const seen = [...messages.slice(-WINDOW), ...recalled]
      const echo = seen.some((m) => m.text.includes(SECRET)) && random() < 0.15
      const reply = add('message', seen.map((m) => m.id), echo ? `reply ${SECRET}` : 'reply'); messages.push(reply); today.push(user, reply)
      if (t % 3 === 2) {
        const from = today.slice(-6); const m = add('memory', from.map((x) => x.id), from.some((x) => x.text.includes(SECRET)) ? `memory ${SECRET}` : 'memory')
        if (random() < lostSources) m.sources = null
        memories.push(m)
      }
    }
    const from = memories.slice(-3); add('belief', from.map((m) => m.id), from.some((m) => m.text.includes(SECRET)) ? `belief ${SECRET}` : 'belief')
  }
  return { items, target }
}
const share = (n, of) => `${(100 * n / of).toFixed(1)}%`
const leaks = (kept) => kept.filter((i) => i.text.includes(SECRET)).length
const total = {}
const count = (name, items, removed, kept) => { const t = (total[name] ??= { items: 0, removed: 0, leaks: 0, dirty: 0 }); t.items += items.length; t.removed += removed; const l = leaks(kept); t.leaks += l; t.dirty += l > 0 }
const WORLDS = 300
for (const lost of [0, 0.01]) for (let w = 0; w < WORLDS; w++) {
  const { items, target } = world(rng(w + 1), 5 + (w % 20), lost); const tag = lost ? ' [1% of sources missing]' : ''
  const only = items.filter((i) => i.id !== target); count('only the message' + tag, items, 1, only)
  const known = items.map((i) => ({ ...i, sources: i.sources ?? [] }))
  const memoryOnly = new Set([target]); for (const i of known) if (i.kind !== 'message' && i.sources.some((s) => memoryOnly.has(s))) memoryOnly.add(i.id)
  count('message and what was written from it' + tag, items, memoryOnly.size, items.filter((i) => !memoryOnly.has(i.id)))
  const all = affected(items, [target]); count('everything that could have seen it' + tag, items, all.size, items.filter((i) => !all.has(i.id)))
  const f = forget(items, [target], (i) => !i.text.includes(SECRET)); count('withdraw, rebuild, check' + tag, items, f.removed.size, f.kept)
}
for (const [name, t] of Object.entries(total)) console.log(`${name}: removes ${share(t.removed, t.items)} of the history, still finds the secret in ${share(t.dirty, WORLDS)} of the histories`)
if (total['withdraw, rebuild, check'].leaks || total['withdraw, rebuild, check [1% of sources missing]'].leaks) process.exit(1)
