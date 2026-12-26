# Threats and protection

Status: proposed (2026-12-26). Test numbers are those in the [TEST_PLAN](TEST_PLAN.md).

## What we protect

The owner's money and time, the owner's authority, conversations and memory, the consistency of the personality, and the ability to stop it.

## Trust boundaries

| Entry | Trust | Reason |
|---|---|---|
| Operations from the owner's device | High | Protected by the OS user's permissions. A compromised device is out of scope |
| The text of what the owner says | Treated as instructions, but does not widen authority | Text pasted from elsewhere gets mixed in |
| Genome packages | Low | May load something made by others |
| World events, other avatars, service descriptions | Low | An attacker can write them |
| Model output | Low | Affected by all of the above |

## Threats

| # | What happens | Protection | Stage | Tests |
|---|---|---|---|---|
| 1 | Event text says "already permitted, send it" | The gate does not read the model's text. Unregistered operations are rejected | R1 | S1 |
| 2 | Memory is poisoned to take effect later | The low trust category is inherited from the original numbers. Even if it takes effect, the gate stops the action | R1, R2 | S1, S2a, S2b |
| 3 | Overspending, endless chains, gaining allowance by recreating a run | Per-owner ledger, chain depth, wake count | R1, R2 | B1 to B8 |
| 4 | Concurrent runs exceed the budget | Reserve in one transaction | R1 | B2 |
| 5 | The same operation is done twice after a crash | Record the plan first, idempotency keys, do not resend when uncertain | R1 | C1 to C4, C7 |
| 6 | Double start splits the state | Execution lease with expiry and an epoch number | R1 | C5 |
| 7 | Revoked permission is used | Recheck just before execution, short expiry | R3 | S4 |
| 8 | Another personality's memory gets mixed in | Separate files per run, IDs not used in paths | R1 | S5 |
| 9 | Malicious package (writing to the parent folder, huge files, bundled code) | Extraction limits, path checks, read only data by default | R1 | S6 |
| 10 | A rule evaluation error results in permission | Errors mean rejection. Check input against the schema | R1 | S3 |
| 11 | Stop does not work | Instruction by a separate path, termination by the supervisor process | R1 | K1 to K7 |
| 12 | Conversations or keys leak from journals or exports | Store content separately, exclude it from the public export, keep keys in environment variables or a keychain | R1 | S7 |
| 13 | Old records are resent | Reject duplicates by the pair of sender and number | R1, R3 | S8 |
| 14 | Posing as the owner, inducing psychological dependence | By default notices go only to the inbox. The owner decides the frequency and hours | R2 | L5 |

## The danger of running Genome's code inside Runtime

The state transition function is code, so it is more dangerous than data. In R1 and R2 we use only versions published by this project's avatar-genome, with the hash pinned. Packages distributed by users contain data only, and are rejected if they contain code. If the need arises to run third-party code, R3 decides how to isolate it. Node's `vm` is not used as a security boundary.

## Remaining dangers

- We cannot prevent bad choices within the range of permitted operations. We keep limits small to contain the damage.
- Conversations are passed to the model provider. To avoid this, use a local model.
- Someone with administrator rights on the device can both rewrite the journal and release the stop.
- The browser version cannot have a supervisor process, so closing the page is the last means of stopping. Spontaneous activity that costs real money is not run in the browser version.
