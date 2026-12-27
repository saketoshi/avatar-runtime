# Where a conversation can be kept: browser, iPhone and Node

Date: 2026-12-26. Purpose: evidence for [ADR-0005](../adr/0005-storage-port.md) and [ADR-0006](../adr/0006-forgetting.md).

The runtime should run on the user's own device, first in a browser and later in an iPhone app, with no developer-side user database. This note collects what those places can and cannot promise. "Measured" means run by the scripts in [`research/spikes/storage`](../../research/spikes/storage). "Documented" means taken from the linked page.

## Findings

1. **One atomic `commit` fits every host. A `transaction(fn)` interface does not.** IndexedDB closes a transaction when nothing is pending on it, so unrelated asynchronous work cannot happen inside one.
2. **The browser may delete the data.** A server-less web app must show this risk and offer an export.
3. **Deleting a row is not the same as removing it from the disk.** In our test, text deleted from LevelDB-backed IndexedDB was still on disk after the browser quit, and even after the whole database was deleted. SQLite with `secure_delete` left none.
4. **A non-extractable browser key is still readable on disk.** Encrypting data with a key kept in the same browser does not protect against someone who can read the disk.
5. **Not tested: Safari, a real iPhone, native SQLite on iOS, and power loss.**

## Measured

Setup: Linux container; Node 22.24 with SQLite 3.54.1; Chrome for Testing 159.0.8154.112, headless; `@sqlite.org/sqlite-wasm` 3.55.0-build1 with the OPFS SAHPool VFS. All data is synthetic.

### Same behaviour on three engines

All four configurations pass the same 15 checks: atomic commit, refusal of a stale position or an old writer, no half-written commit, and reopening. In the browser, one commit is about 1 KB of event plus one state row, 300 times.

| Store | Checks | Commit p50 | Commit p99 |
|---|---|---|---|
| `node:sqlite` | 15/15 | not measured | not measured |
| IndexedDB, `strict` | 15/15 | 1.0 ms | 2.2 to 3.4 ms |
| IndexedDB, `relaxed` | 15/15 | 0.6 ms | 1.1 to 1.5 ms |
| SQLite WASM on OPFS | 15/15 | 1.3 ms | 2.4 to 4.2 ms |

Any of these is fast enough for a conversation. Speed does not decide between them.

### Killing the browser while it writes

The whole browser was killed with SIGKILL 10 times per browser store. No store was inconsistent and no acknowledged commit was missing. This does not simulate power loss, so it cannot show the difference between `strict` and `relaxed`.

### What stays on disk after a delete

A unique text was stored, deleted, and then searched for in every file of the store or browser profile. Each browser case has a control in which the text is never deleted; the search found it every time.

| Store | While running | After quitting | After deleting the whole database |
|---|---|---|---|
| IndexedDB on LevelDB | 2 copies | **2 copies** | **1 copy** |
| IndexedDB on SQLite | 2 copies | 0 | 0 |
| SQLite WASM on OPFS, `secure_delete` off | 1 copy | **1 copy** | not tested |
| SQLite WASM on OPFS, `secure_delete` on | 0 | 0 | not tested |

| `node:sqlite` in WAL mode | After the delete | After `wal_checkpoint(TRUNCATE)` |
|---|---|---|
| `secure_delete` off | 2 copies | **1 copy** |
| `secure_delete` on | 1 copy, in the log | 0 |

- The same Chromium uses LevelDB or SQLite for IndexedDB depending on a field trial. A page cannot choose.
- LevelDB removes old data when it compacts its files. The test did not wait for that, so the result is "may stay for an unknown time", not "stays forever".
- A deleted non-extractable `CryptoKey` behaved the same way: its raw bytes were in the LevelDB files after deletion. Before deletion they were readable in both engines.
- SQLite's full-text index needs its own setting. With `secure_delete` on but FTS5's `secure-delete` off, the deleted word was still in the file. With both on, it was gone.
- The search finds only plain, uncompressed copies. It says nothing about copies inside the SSD, swap, or operating-system snapshots.

### Forgetting in a synthetic history

`run-forget.mjs` builds 300 synthetic histories of 30 days, 10 turns a day. One user message holds a secret. Each reply sees the last 23 messages and 5 memories, and repeats the secret 15% of the time when it is in view. Memories and beliefs are then written from the messages.

| What is removed | Share of the history removed | Histories where the secret is still found |
|---|---|---|
| Only the message | 0.1% | 100% |
| The message, and memories and beliefs written from it | 0.4% | 96.7% |
| Everything that could have seen it | 29.7% | 0% |
| Withdraw all of that, then return what passes a check | 3.9% | 0% |

With 1% of the source links missing, the last row becomes 4.0% removed and still 0%, because an item without sources is treated as affected.

**These numbers show the shape of the problem, not real performance.** The 15% is an assumption, and the check in this model recognises the secret perfectly. A real check will miss paraphrases and hints.

## Documented

### Browser

| Fact | Source |
|---|---|
| Safari deletes script-created data after seven days of browser use without interaction with the site, when cross-site tracking prevention is on | [MDN, storage quotas](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) |
| WebKit evicts least recently used sites when space runs out. Sites in persistent mode are exempt. WebKit decides by its own rules, for example whether the page was opened as a Home Screen web app | [WebKit, storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/) |
| IndexedDB is `relaxed` by default since Chrome 121; `strict` can be requested | [Chrome for Developers](https://developer.chrome.com/blog/indexeddb-durability-mode-now-defaults-to-relaxed) |
| New IndexedDB stores move to SQLite from Chrome 150; existing LevelDB data is not migrated in that step | [blink-dev announcement](https://groups.google.com/a/chromium.org/g/blink-dev/c/jS0khnC5IWA) |
| The OPFS SAHPool VFS needs no special HTTP headers, but only one connection can use it at a time | [SQLite WASM, persistence](https://sqlite.org/wasm/doc/trunk/persistence.md) |

`navigator.storage.persist()` is available only in a page, not in a worker (measured).

Also seen in Chromium while building the phone test page:

- After a reload or a kill, opening the SQLite pool failed for a moment because the old page still held its files. Retrying worked.
- The library's documentation says that a failed start tries to delete the pool unless `preserveOnInitFailure` is set.
- `localStorage` had not been written 8 seconds after a change when the browser was killed. IndexedDB with `strict` had.

The SQLite WASM file is 909 KB, or 416 KB with gzip. The package is Apache-2.0.

### iPhone app

| Fact | Source |
|---|---|
| Data in the web view (LocalStorage, IndexedDB) must be treated as temporary because iOS may reclaim it. SQLite is suggested for larger data | [Capacitor, storage](https://capacitorjs.com/docs/guides/storage) |
| App files are by default protected until the first unlock after a restart. `NSFileProtectionComplete` protects them whenever the device is locked | [Apple, Data Protection](https://support.apple.com/guide/security/data-protection-classes-secb010e978a/web) |
| A file can be excluded from backups, but some file operations reset the setting, so it must be set again on each save | [Apple, isExcludedFromBackupKey](https://developer.apple.com/documentation/foundation/urlresourcekey/isexcludedfrombackupkey) |

### Forgetting

- [MemCut (arXiv 2610.21405)](https://arxiv.org/abs/2610.21405): deleting only the message that disclosed a fact left it recoverable 85 to 99% of the time from the rest of the conversation. Deleting the 10 most related items still left 48 to 86%.
- [MEMOREPAIR (arXiv 2605.07242)](https://arxiv.org/abs/2605.07242): withdraws everything derived first, then rebuilds and republishes. Systems that ignored derived data leaked 69.8 to 94.3%. With complete source links it leaked 0%; losing 1% of links raised this to 17.7%.
- [AfterDeleteBench (arXiv 2610.31366)](https://arxiv.org/abs/2610.31366), preprint, abstract only: one direct question recovered 55 to 75% of secrets from summary memory. Deleting or rebuilding the memories recorded as depending on the source removed exact recovery in the tested settings.

The first two papers were read through a summarising tool. Check the figures against the full text before quoting them elsewhere.

## Reproduce

```sh
cd research/spikes
npm install
npm run store:node
npm run store:browser        # needs Playwright and Chromium; CHROMIUM=/path/to/chromium to choose one
npm run forget
```
