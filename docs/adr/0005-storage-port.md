# ADR-0005: A replaceable store for the browser, iPhone and Node

- Status: proposed (2026-12-26)
- Evidence: [storage survey](../research/storage-survey.md)
- Extends [ADR-0002](0002-event-journal-and-replay.md). The journal rules there stay the same; this record says how they reach the disk on each host.

## Decision

1. The kernel talks to one small interface, `Store`. It never sees SQL, IndexedDB or a file path.
2. All writes go through one atomic call, `commit(batch)`. There is no `transaction(fn)`.
3. SQLite is the engine on all three hosts:

| Host | Engine | Where |
|---|---|---|
| Browser | SQLite WASM, SAHPool VFS, in a worker | OPFS |
| iPhone app | Native SQLite | App container, outside the web view's storage |
| Node | `node:sqlite` | File |

4. IndexedDB is the fallback in the browser, not the default.

## The interface

```ts
type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

interface Store {
  /** Become the only writer. Every earlier writer's commits are refused from now on. */
  acquire(): Promise<number>            // the new epoch
  head(): Promise<number>               // the last event number, 0 if empty

  /** Everything or nothing. Throws Conflict if the epoch or the head has moved. */
  commit(batch: {
    expect: { epoch: number; head: number }
    append?: Json[]                     // events, numbered head+1, head+2, ...
    put?: [table: string, key: string, value: Json][]
    del?: [table: string, key: string][]
  }): Promise<number>                   // the new head

  get(table: string, key: string): Promise<Json | undefined>
  list(table: string): Promise<[key: string, value: Json][]>
  events(from: number, limit: number): Promise<[seq: number, event: Json][]>

  /** Remove deleted text from the store's own files. False means it cannot promise that. */
  scrub(): Promise<boolean>
  close(): Promise<void>
}
```

Rules for callers:

- Prepare everything before `commit`: hashes, encryption, model calls. Nothing can be awaited inside it.
- After `Conflict`, read again and decide again. Never repeat the same batch blindly.
- Send an effect only after the commit that planned it has returned.
- Events hold references and never text. Text lives in the `content` table, where it can be deleted ([ADR-0006](0006-forgetting.md)).

One conversation and its avatar form one store. Deleting all of it means deleting the store. The owner's budget ledger stays separate, as in ADR-0002.

## Why

**Why one `commit`.** SQLite in Node is synchronous, a native plugin is asynchronous, and IndexedDB ends a transaction as soon as nothing is pending. A callback-style transaction would work on one host and break on another. A single batch also crosses the bridge to a native plugin once.

**Why SQLite in the browser.** Speed and crash behaviour were equal in our tests. Two things differ:

- *Deletion.* With `secure_delete`, deleted text was gone from the files. IndexedDB on LevelDB still had it after the database itself was deleted, and a page cannot tell which engine it has.
- *One format.* The same tables, migrations and export work on all hosts.

The price is a 416 KB download (gzip), a worker, and one open tab at a time.

**Why keep IndexedDB.** It needs no download and no worker. It already passes the same checks, so it is a tested way out if OPFS fails on a real iPhone. `scrub()` returns `false` there, and the screen must then say that deleted text may stay on the device for a while.

## Per host

### Browser

- Hold a Web Lock while the store is open. A second tab shows "open in another tab" instead of a broken conversation. The epoch still protects the data if the lock is ever wrong.
- Open the pool with `preserveOnInitFailure: true`. By default, the SQLite library tries to delete the whole pool when it fails to start. Also set `forceReinitIfPreviouslyFailed` and retry for a few seconds: after a reload or a crash, the old page can still hold the files (seen in Chromium).
- Call `navigator.storage.persist()` from the page after the first real conversation, and show the result honestly.
- Offer an export file early. In Safari, data can be deleted after seven days of browser use without a visit. Nothing in the page can prevent that for certain.
- Do not claim encryption at rest. A key in the same browser protects nothing against a reader of the disk.
- There is no supervisor process as in ADR-0003. Closing the page stops the avatar. The stop button must abort model calls and speech in the page itself.

### iPhone app

- Do not use the web view's storage for conversations.
- Protection class: `NSFileProtectionComplete`. The avatar does not run in the background in the first product, so it does not need the file while the phone is locked. If a write fails because of locking, keep the input on screen and retry after unlock.
- Backup: exclude the store directory and check the setting at every start. A deleted conversation then does not come back from a backup. Moving to a new phone uses the export file. This is a product choice for the owner, because losing the phone then loses the avatar.
- The full-text index, if any, needs FTS5's own `secure-delete` option too. A [memory-disclosure bug](https://sqlite.org/bugs/forumpost/ea229da1bf) in that option was reported in December 2026 and is marked resolved. Before using it, check that the SQLite version contains the fix.

### Node

- WAL mode, `synchronous=FULL`, `secure_delete=ON`; `scrub()` truncates the log.

## What would change this decision

Measure on a real iPhone, in Safari and as a Home Screen web app, with the [storage test page](https://saketoshi.github.io/avatar-runtime/storage-test/). It uses synthetic text, sends nothing, and is built by `npm run store:page`. Turn GitHub Pages off when the measurements are done.

| Question | Keep SQLite on OPFS if | Otherwise |
|---|---|---|
| Do all checks pass? | 15 of 15 | IndexedDB in Safari |
| Is a commit fast enough? | p99 under 50 ms (provisional) | IndexedDB in Safari |
| Does the data survive closing the app from the app switcher while writing? | No inconsistency in 20 tries | Find the cause first |
| What does `persist()` return? | Any answer; it decides the wording on screen | |

Not chosen: `localStorage` (small, synchronous, no transactions), a wrapper such as Dexie or `idb` (the fallback is under 60 lines without one), and a sync service (outside the promise that data stays on the device).
