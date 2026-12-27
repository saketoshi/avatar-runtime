// The behaviour every Store must share. `open()` returns a Store on the same data each time.
export async function conformance(open) {
  const failed = []
  let count = 0
  const check = (ok, name) => { count++; if (!ok) failed.push(name) }
  const rejects = async (p) => { try { await p; return false } catch { return true } }

  let s = await open()
  let epoch = await s.acquire()
  check(await s.head() === 0, 'a new store is empty')
  let head = await s.commit({ expect: { epoch, head: 0 }, append: [{ t: 'a' }, { t: 'b' }], put: [['state', 'now', { n: 2 }], ['content', 'c1', 'x'], ['content', 'c2', 'y'], ['contents', 'z', 'other']] })
  check(head === 2, 'commit returns the new head')
  check((await s.get('state', 'now')).n === 2, 'a value is read back')
  check(JSON.stringify(await s.list('content')) === '[["c1","x"],["c2","y"]]', 'list keeps to its own table, in key order')
  check(JSON.stringify(await s.events(2, 10)) === '[[2,{"t":"b"}]]', 'events are read from a position')
  check(await rejects(s.commit({ expect: { epoch, head: 1 }, append: [{ t: 'late' }], put: [['state', 'now', { n: 99 }]] })), 'a stale head is refused')
  check(await s.head() === 2 && (await s.get('state', 'now')).n === 2, 'a refused commit changes nothing')
  const cyclic = {}; cyclic.self = cyclic; cyclic.f = () => {}
  check(await rejects(s.commit({ expect: { epoch, head: 2 }, append: [{ t: 'half' }], put: [['state', 'now', { n: 98 }], ['state', 'bad', cyclic]] })), 'a value that cannot be stored fails the commit')
  check(await s.head() === 2 && (await s.get('state', 'now')).n === 2, 'a commit that fails half way changes nothing')
  head = await s.commit({ expect: { epoch, head: 2 }, append: [{ t: 'gone' }], del: [['content', 'c1']] })
  check(head === 3 && await s.get('content', 'c1') === undefined, 'append and delete happen together')
  check(typeof await s.scrub() === 'boolean' && await s.head() === 3, 'scrub reports whether it worked and changes nothing')
  await s.close()

  s = await open()
  check(await s.head() === 3 && await s.get('content', 'c2') === 'y', 'data is there after reopening')
  const old = epoch
  epoch = await s.acquire()
  check(epoch > old, 'the epoch grows')
  check(await rejects(s.commit({ expect: { epoch: old, head: 3 }, append: [{ t: 'zombie' }] })), 'an old epoch is refused')
  const two = await Promise.allSettled([1, 2].map((n) => s.commit({ expect: { epoch, head: 3 }, append: [{ t: 'race', n }] })))
  check(two.filter((r) => r.status === 'fulfilled').length === 1 && await s.head() === 4, 'of two commits on one head, one wins')
  await s.close()
  return { count, failed }
}
