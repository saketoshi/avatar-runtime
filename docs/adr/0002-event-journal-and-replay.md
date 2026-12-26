# ADR-0002: Record everything as events, and define the scope of replay

- Status: proposed (2026-12-26). Findings of an independent review are reflected.

## Decision

1. The authority is an append-only journal. The state is the result computed from the journal, and a snapshot is only a copy for fast reading.
2. There is always exactly one writer per run.
3. Genome's state transition is called as a pure function. It does not touch the clock, random numbers, models or communication. What it needs is returned as "what it wants done" (effect); Runtime carries it out and returns the result as input.
4. Model output is always recorded. Replay uses that record and does not call the model.

## Not losing input

Input is saved as `input.accepted` **before** the transition is called. Then `step.started`, including the attempt count, is saved, and the transition is called. If it succeeds, `step.applied`, the new state and `effect.proposed` are saved in one transaction. After a crash partway, we resume from the first unprocessed `input.accepted`.

`step.applied` always includes the number of the input, the seed and time that were passed, and the resulting state hash. Replay compares against these values.

Only `input.accepted` calls the transition, and it is processed one at a time in numerical order. Other events are records and do not call the transition. Model answers, results of actions and rejections are also put back in as `input.accepted` before being passed to Genome.

## Handling timeouts

The transition runs in a separate thread (worker); if it exceeds the limit it is terminated and `step.failed` is kept. An input that has failed the maximum number of times is not skipped; the run is paused and a person is told. If the person decides to "skip this input", that is recorded too.

Timeouts vary with the speed of the machine, so replay treats `step.failed` as a recorded fact and does not redo it.

## The three kinds of replay

| Kind | Calls the model? | What should match | Use |
|---|---|---|---|
| `verify` | No | State hashes of every `step.applied` | Checking consistency, tests |
| `resume` | Only for what is unfinished | The state up to just before the crash | Resuming after a crash |
| `rerun` | Yes | Only input that came from outside | Comparison with another model. Results may differ |

We do not promise "the same answer for the same seed". The output of a real model can change even with the same settings, so determinism comes from the record.

A match in `verify` is promised when the hash of the Genome package, the versions of the contract and transition, the version of Runtime, and the major version of the JavaScript environment are all the same. If any differs, it refuses to run and gives the reason. Numbers in the state are integers in units of 1/1000, following Genome's contract draft.

## Recording effects and the budget

The budget is kept in a ledger (`ledger`) per owner. Because several runs share the limit, it is a separate file from each run's journal, and the two cannot be put in one transaction. So `effect_id` is the common key, and every operation gives the same result even if done twice.

| Order | What to do | Resuming if it crashed right after |
|---|---|---|
| 1 | `effect.proposed` in the journal | Redo from the gate |
| 2 | Reserve in the ledger (once only per `effect_id`) | Redo from the gate. The same reservation is used and does not increase |
| 3 | `effect.planned` in the journal | Follow the table below |
| 4 | Recheck just before, send | Follow the table below |
| 5 | The result and the next `input.accepted` in the journal | Settle the ledger |
| 6 | Settle the ledger (once only) | Already done |

If the recheck after 3 rejects it, it becomes `effect.failed` (reason `denied_at_recheck`) and the reservation is returned. At startup the ledger and the journal are matched: if the journal says `proposed`, go to the gate; if `planned`, to the table below; if finished, to settling. Settling is done against the allowance for the date when it was reserved.

An effect left as `planned` "may have been sent". **In every case, recheck the stop, the expiry and revocation of the delegation, and the execution lease** before handling it as follows. If rejected, do not resend; make it `effect.uncertain`.

| Subject | What happens on resuming |
|---|---|
| Model call | The previous attempt is taken to have used the full reserved amount. If within the limit, issue it as a new attempt with a separate budget reservation |
| Operation declared idempotent | Resend with the same number as the idempotency key |
| Any other operation | Do not resend; make it `effect.uncertain`. Query it if possible, and tell a person if not |

We do not promise "runs exactly once". What we promise is not to take in the same result twice, and not to treat the unknown as success.

## Double start

Only one execution lease is issued at a time, with an expiry and an epoch number. Writes from an old epoch are rejected, and the expiry and epoch are **also checked just before sending**. Before taking over, the supervisor process terminates the old main process.

The only case that cannot be prevented is when an old, frozen main process on another machine was stopped between the check and the send. R1 and R2 are limited to running on one machine, and the other side's idempotency keys contain the damage.

## Preparing for tampering and loss

Each event includes the hash of the one before. Rewriting, omission and swapping in the middle are detected. Cutting off the tail cannot be seen from the chain alone, so the latest number and hash are also noted in the ledger. The ledger being behind is normal (just after a crash); being ahead is abnormal. This has no effect against someone who can rebuild everything.

## Deleting personal information

- The body of an event or effect contains no text, only a reference to a separate table `content` and a hash. The same goes for input to and output from the model.
- The state may contain text from Genome's memory. When content is deleted, all snapshots from the affected point on are deleted, Genome is given a "forget" input, and a new state is rebuilt. The contract for forgetting is undecided on the Genome side, so until it is decided we do not offer deletion by individual content and provide only deletion of a whole run.
- SQLite's `secure_delete` is enabled, and the WAL is cleaned up after deletion. We make no guarantee about what remains in backups or inside an SSD.
- `verify` over a deleted section reports "cannot be verified". It does not report success.
