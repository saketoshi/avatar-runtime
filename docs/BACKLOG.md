# Implementation order

Status: proposed (2026-12-26). **The condition for starting is that the review of Genome's contract and baseline experiment is complete and the owner decides to start.** One row is roughly one pull request.

## What must be decided before starting

| To decide | Decided by | Provisional handling if undecided |
|---|---|---|
| Finalizing the contract draft draft-0 (the connection section of the [design](ARCHITECTURE.md)) | Genome | Use a small synthetic Genome with draft-0 as it is |
| Daily limit on real cost | Owner | 0 (mock model only) |

## R1: the smallest run that can be reproduced after a crash

| # | What to build | Condition for finishing (tests) | Depends on |
|---|---|---|---|
| 1 | Package base, schema checks, CI | Draft schemas and samples pass | Contract finalized |
| 2 | `store`: journal, hash chain, snapshots, execution lease | D3 except the tail, writes in C5, C6 | 1 |
| 3 | `kernel` and a synthetic Genome, transitions in a separate thread | D1, D2, D4, D5, D9, C8 | 2 |
| 4 | Mock model, plans and results of calls | C1, sending in C5, D6 | 3 |
| 5 | Ledger, reserving and settling the budget, price table | C2, tail in D3, B1 to B4, B6 to B8 | 4 |
| 6 | Permission gate, Cedar, mock operations | S1, S2a, S3, S8, S10, C3, C4 | 5 |
| 7 | Stop, pause, supervisor process | K1 to K7, C7, S9 | 6 |
| 8 | CLI, export, deleting content, loading packages | S5, S6, S7, D8 | 7 |
| 9 | Connections to Claude and to OpenAI-compatible models | Swapping models. Report of cost and speed | 8, approval of cost |

If the interface between 2 and 3 (`Store`) is decided first, the mock model in 4 and package loading in 8 can proceed in parallel.

## R2: spontaneous life

| # | What to build | Condition for finishing |
|---|---|---|
| 10 | Wake reservations, minimum interval, coalescing | L1, L2, B5 |
| 11 | Rest, doing nothing, quiet hours, inbox | L4, L5 |
| 12 | Reflection and diary, checking evidence | L3, S2b |
| 13 | Connecting display to avatar-view or AIRI | Speech and expressions appear. The mouth stops too when stopped |

## R3: delegated operations

| # | What to build | Condition for finishing |
|---|---|---|
| 14a | Comparing and deciding on existing identity and delegation mechanisms | A separate ADR |
| 14b | Issuing delegation, expiry, revocation, recheck just before | S4 |
| 15 | Connection to World's mock services | 0 operations without permission, receipts remain, B9, S11 |
| 16 | Comparing and deciding how to isolate external code | A separate ADR. Independent security review |

Real transactions with outside parties, activity in public places and always-on operation are not in this list. They need separate approval.

## Main risks

- **Contract changes**: if Genome's format changes, everything from 3 on is affected. Keep the connecting part thin, and share the synthetic Genome as a sample of the contract.
- **Changes to `node:sqlite`**: even in Node 24.15 and later it is a release candidate, not stable. Make `Store` replaceable, and keep it in a form where better-sqlite3 can be used instead.
- **Building too much**: if the guide for line count is exceeded, review [ADR-0001](adr/0001-runtime-host.md).
