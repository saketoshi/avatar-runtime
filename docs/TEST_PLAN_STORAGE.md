# Tests for storage and forgetting

Status: proposed (2026-12-26). These add to the [test plan](TEST_PLAN.md) and belong to [ADR-0005](adr/0005-storage-port.md) and [ADR-0006](adr/0006-forgetting.md). "Spike" means a throwaway script already shows it on Linux; it still has to be tested in the product.

## Storage

| ID | Case | Pass | State |
|---|---|---|---|
| T1 | The shared checks on every store | All pass | Spike: Node, Chromium |
| T2 | Kill the process while writing | No inconsistency, no acknowledged commit lost | Spike: Chromium, Node |
| T3 | Two tabs | The second is told, and cannot write | Spike covers the epoch only |
| T4 | Storage full | The commit fails whole; the user sees it and can export | Not started |
| T5 | The browser deleted the data | The app says so, and does not act as if it were a first visit when it can tell | Not started |
| T6 | Safari and Home Screen on a real iPhone | The table in ADR-0005 | Not started |
| T7 | iPhone app: lock during a write; restore from a backup | Input not lost; the store is not in the backup | Not started |
| T8 | Export and import between hosts | Same state hash | Not started |

## Forgetting

Every case uses synthetic text with a unique marker, and has a control in which nothing is forgotten.

| ID | Case | Pass | State |
|---|---|---|---|
| G1 | Search all of the store's files after `scrub()` | Marker not found; found in the control | Spike: Node, Chromium |
| G2 | Kill the app after each step | The marker never appears in a prompt; the job continues at the next start | Not started |
| G3 | Record every prompt after the withdrawal commit | No affected item in any prompt | Not started |
| G4 | Remove source links at random | Items without links are withdrawn | Spike: model |
| G5 | Compare with a twin that never had the target | Same state hash, if later inputs did not depend on it | Not started |
| G6 | Forget while a model call and speech are running | Both stop; a late answer is discarded; its cost is counted | Not started |
| G7 | Guess short texts from hashes left in events | No guess can be confirmed | Not started |
| G8 | Verify a history with a forgotten part | "Not verifiable" for that part, never success | Not started |
| G9 | Forget a paraphrased fact; ask about it in 20 ways | Report the rate; no pass mark yet | Needs a live model and approval |
| G11 | Rebuild when a recorded reflection saw the target | The reflection is not replayed; no trace of it in the state | Not started |
| G12 | Forget with a request that repeats the content | The request and the reply to it are deleted too | Not started |
| G13 | Forget an exchange that has an embedding | The row is gone after the withdrawal commit, also if the app is killed right after it | Not started |
| G10 | Forget a serious conversation | Help contacts and safety rules still work | Not started |
