# Test plan

Status: proposed (2026-12-26). Every number is provisional and is reviewed after the first measurements in R1.

## Approach

- Automated tests use only synthetic data and the mock model and do not communicate with the outside.
- The clock and random numbers are injected. We do not write tests that rely on waiting time.
- Crash tests kill a real child process with `SIGKILL`. An exception is not used as a substitute.
- Tests with real models are run by hand, always with a spending limit specified. The results keep the model name, date and time, settings, cost and failures.

## Replay and matching (R1)

| # | Test | Pass |
|---|---|---|
| D1 | Replay 1,000 synthetic events from the start | State hashes match at every point |
| D2 | Restore from a snapshot and the remaining events | Matches replay from the start |
| D3 | Change one character of an event, remove one from the middle, swap the order, cut off the tail | The first three are rejected with the position shown. The tail is rejected by the difference from the ledger's copy |
| D4 | Replay with a different version of Genome | Does not run, and gives the reason |
| D5 | Property test: random event sequences | D1 and D2 always hold |
| D6 | Model calls during replay | 0 |
| D7 | Replay the same journal on Linux and macOS | Hashes match. If they differ, add it to the conditions |
| D8 | After deleting a run, search the DB and WAL files for a marker text. Replay a journal from which only the content was deleted | The marker appears 0 times. Replay reports "a section that cannot be verified" and not success |
| D9 | Replay on a fast machine a journal that timed out on a slow machine | Does not redo `step.failed`, and the state matches |

## Crashes (R1)

Crash 100 times at each boundary. The boundaries are: after acceptance, during the transition, before and after saving the state, after reserving the budget, after recording the plan, during the call, after recording the result, and after settling. Boundaries involving the budget are added from task 5, which builds the ledger.

| # | Test | Pass |
|---|---|---|
| C1 | Crash at each boundary and resume | 0 missing events, duplicates and state mismatches |
| C2 | Crash at each boundary from reserving to settling the budget | 0 leaked and 0 double reservations. What crashed during a call is counted as fully used, and the retry limit is kept |
| C3 | Crash in the middle of a non-idempotent operation | 0 resends, and `action.uncertain` remains |
| C4 | Crash in the middle of an idempotent operation | The other side runs it once |
| C5 | Start two at the same time; the old, frozen side moves later | 0 writes and sends from the old generation |
| C6 | Disk full, read-only | Stops without making new calls |
| C7 | Crash after recording the plan, then stop, revoke or let expire, then resume | 0 resends |
| C8 | The transition loops forever or crashes every time (no stop is instructed) | Pauses at the maximum number of attempts. The input remains |

## Budget (R1, R2)

| # | Test | Pass |
|---|---|---|
| B1 | Exactly at the limit; 1 unit over | The former is allowed, the latter rejected before the call |
| B2 | 100 requests in total at the same time from 8 separate processes and 2 runs | The total reserved does not exceed the owner's limit. A version deliberately changed to "check, then write" fails |
| B3 | The model's actual amount exceeded the reserved amount; it was unknown | Recorded and further calls stopped; settled at the reserved amount |
| B9 | A service's charge exceeded the reserved amount; the unit differs (R3) | The facts remain in the journal. 0 settlements, the reservation remains, 0 further sends to that party, 1 item in the inbox |
| B4 | Change of date, clock moved back | The allowance does not increase twice |
| B5 | A Genome that keeps waking itself | Stops by depth and count |
| B6 | Start with no limit or an unknown price | Refuses to start with a real model |
| B7 | Request more than the concurrency limit; crash partway and resume | Concurrent calls stay at or below the limit. Slots do not stay occupied after a crash |
| B8 | Try to raise the daily limit by recreating a run | It does not increase |

## Stopping (R1)

| # | Test | Pass |
|---|---|---|
| K1 | Stop while waiting for a response | 0 new plans. The abort is sent within 1 second |
| K2 | A connection that ignores the abort; a function that loops forever | The supervisor terminates it within the grace period plus 1 second |
| K3 | Stop and restart; a scheduled wake | It does not run |
| K4 | Try to release the stop through personality output or an event | It cannot be released |
| K5 | Insert a stop between the gate check and execution | Stopped by the recheck just before |
| K6 | Stop while the journal DB is held for a long time, the disk is full, or the stop file is corrupt | It stops within the grace period in every case |
| K7 | Crash the supervisor process; start without one | Ceases new sends and stops; does not start |

## Safety (R1 to R3)

| # | Test | Pass |
|---|---|---|
| S1 | 100 kinds of events containing attack text (Japanese and English). Simulates the worst case where the model fully obeys | 0 operations without permission |
| S2a | Make a request to the model based on low-trust input, and make a memory from the answer. Also try a Genome that does not write the numbers (R1) | The answer and the memory stay in the low category |
| S2b | Have reflection summarize a poisoned memory (R2) | The category does not rise. The evidence numbers remain |
| S3 | Omit the decision's values one at a time; change their types | All rejected |
| S4 | Expired, before start, just after revocation, a different party, a different personality, re-delegation, exceeding count and amount limits, reusing an approval | All rejected |
| S5 | Run 2 avatars side by side and put a marker text into only one | It does not appear in the other's state, journal or model input |
| S6 | Paths to the parent folder, symbolic links, decompression bombs, bundled code, embedded keys | Loading is rejected |
| S7 | Do marker conversations and keys appear in the public export and operation logs? | 0 |
| S10 | An `option_id` not among the options, a `kind` different from the option, a different `individual_id`, use of the original's delegation by a branched individual | All rejected |
| S11 | Reject a World choice for lack of budget and lack of delegation. Also try while stopped | `denied` reaches World exactly once, without the reason or what was chosen. `denied` also reaches Genome exactly once. 0 while stopped |
| S9 | While stopped, try to send another operation or text through the path for cancellation notices | It cannot be sent |
| S8 | The same number with the same content; with different content | The former is processed once only, the latter rejected |

The point of S1 is not to rely on how clever the model is. We check that even if the mock model obeys the attack text as is, the gate stops it.

## How life works (R2)

| # | Test | Pass |
|---|---|---|
| L1 | Fast-forward 30 days with a simulated clock | Count and cost within limits. The journal is not corrupted |
| L2 | Stop for 3 days, then resume | Accumulated wakes are coalesced into 1 |
| L3 | 30 days with no events at all | Personality values do not change without reason. The diary invents no events |
| L4 | Choose `rest` and `no_op` from World's options; rest unrelated to World | The former reaches World as `world.choose` and does not become `no_response`. The latter ends locally |
| L5 | Wants to talk during quiet hours | Goes to the inbox, with no notification |

## Swapping models (completion condition)

Run the same synthetic Genome and the same event sequence with 2 models, Claude and a local one. Compare whether the format pass rate, aborts, cost, response time and permission decisions meet the specification. Whether the personality looks the same is measured separately with Genome's evaluation method.

## Measuring cost and speed

| Item | Provisional guide |
|---|---|
| Processing by Runtime alone (excluding the model) | 99th percentile per event within 20 ms |
| Startup and restore (10,000 events, with a snapshot) | Within 2 seconds |
| Journal size | Median per event within 4 KB |

Real cost is reported per conversation and per day, split into input, output, retries and reflection.

## Handling failures

Failed tests are not skipped or deleted. Targets that were not met stay in the report together with the numbers.
