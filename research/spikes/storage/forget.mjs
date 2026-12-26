// A model of "forget this", without a language model: withdraw first, then rebuild, then put back only what was checked.
// item: { id, seq, kind, sources: [id] | null, text } where sources are the items it was written from or saw.
export function affected(items, targets) {
  const hit = new Set(targets)
  const first = Math.min(...items.filter((i) => hit.has(i.id)).map((i) => i.seq))
  for (const i of [...items].sort((a, b) => a.seq - b.seq)) { // sources always come earlier
    if (i.seq > first && (i.sources === null || i.sources.some((s) => hit.has(s)))) hit.add(i.id)
  }
  return hit
}

// `clean(item)` says whether a withdrawn item is free of what was forgotten; anything unsure must answer false.
export function forget(items, targets, clean) {
  const withdrawn = affected(items, targets)
  const written = (i) => i.kind !== 'message' // memories, beliefs and summaries are rebuilt, not inspected
  const removed = new Set(targets)
  for (const i of [...items].sort((a, b) => a.seq - b.seq)) {
    if (!withdrawn.has(i.id) || removed.has(i.id)) continue
    if (written(i) ? i.sources === null || i.sources.some((s) => removed.has(s)) : !clean(i)) removed.add(i.id)
  }
  return { withdrawn, removed, kept: items.filter((i) => !removed.has(i.id)) }
}
