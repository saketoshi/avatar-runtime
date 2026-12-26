# Design (R1 to R3)

Status: proposed (2026-12-26). There is no implementation yet. For the reasons behind decisions, see the [ADRs](adr/).

## Overview

```mermaid
flowchart LR
  IN[Owner speaks / World events / clock] --> Q[Intake]
  Q --> K[Core loop]
  K <-->|passes state and event; receives new state and what it wants done| G[Genome pure function]
  K --> GATE[Permission gate: stop / format / delegation / Cedar / budget]
  GATE --> P[Model connection]
  GATE --> A[Carry out operations, mock only until R3]
  P --> J
  A --> J
  K --> J[(Journal SQLite)]
  J --> S[Copy of state]
  GATE <--> L[(Owner ledger: budget, delegation)]
  STOP[Stop instruction, separate path] --> GATE
  STOP --> W[Supervisor process]
  W -. terminates after grace period .-> K
  K --> OUT[Speech, expression, diary: CLI / AIRI / avatar-view]
```

## Components and responsibilities

| Component | Responsibility | What it does not have |
|---|---|---|
| `kernel` | Processes events one at a time; replays. Does not depend on Node-specific features | Personality rules, reading the time directly |
| `store` | Stores the journal, ledger, execution lease and stop file | Interpretation of meaning |
| `gate` | Enforces permission, budget and stopping | Exceptions for the personality's convenience |
| `providers` | Absorbs differences between models | Deciding on retries |
| `actions` | Carries out registered operations. Mock only in R1 and R2 | Running arbitrary code |
| `scheduler` | Time, interval and number of wakes (R2) | Motivation |
| `supervisor` | Checks that the main process is alive, terminates it by force, sends cancellation notices | Connections to models |
| `cli` | Create, run, stop, replay, inspect | Business rules |

At first these are folders inside one package and are not published separately.

## Connection to Genome

The authority is avatar-genome's [contract draft draft-0](https://github.com/saketoshi/avatar-genome/pull/1) (not final). Runtime does not copy those types; it loads a pinned version and checks against it.

```text
step(individual, input, seed, now) -> { individual, effects[] }
```

| `effect.kind` in draft-0 | How Runtime handles it |
|---|---|
| `model_request` | To the gate as the operation `model.invoke`. The answer is returned as an event with `event_type: "model_result"` |
| `proposal` | To the gate, following "Turning a proposal into an operation" below. The result is returned as an `outcome`, and a rejection as `status: "denied"` |
| `wake_at` | A wish for the next wake. Trimmed by interval and count |
| `no_op` | Recorded only |

- `seed` is made from the run's seed and the number of the input. `now` is the `sim_time` attached to the input, in seconds since the start of the world (integer). The real time `recorded_at` is attached by Runtime. Both are kept in `step.applied`.
- Decisions are tied to `effect_id`, because model calls have no `proposal_id`. For proposals, `proposal_id` is written alongside.
- `step` has a time limit and runs in a separate thread.
- The personality's conversational replies also go through the gate as a `proposal` (`kind: "utterance"`).
- The trust category attached to an answer is decided from `source_event_ids` and `source_memory_ids` of the `model_request`.

### Turning a proposal into an operation

| Chosen candidate | Operation passed to the gate | Target |
|---|---|---|
| An option World offered in the triggering event (including `rest` and `no_op`) | `world.choose`, regardless of `kind` | The World that offered the option |
| `utterance`, `rest`, `no_op` that is not one of World's options | The same name as `kind` | `local` |
| Neither | Rejected (`unknown_option`) | None |

- Whether it is one of World's options is decided by whether the same `option_id` is in `options` of the event in the journal. If `kind` differs from the option, it is rejected (`kind_mismatch`).
- Every operation toward World needs a delegation. If `rest` and `no_op` were not delivered either, World would close the slot as no reply (a failure), and the choice of "doing nothing" would turn into a failure.
- When the gate rejects, World is told only `denied` ([ADR-0003](adr/0003-policy-and-budget.md)). Runtime makes just one `outcome` for the rejection and returns it to Genome; a `denied` arriving from World with the same `proposal_id` is only recorded and not passed on twice.
- `kind` and `option_id` are kept in `effect.proposed` and `effect.planned`. They are not used for permission decisions.

### Numbers of individuals

`persona_id` in the `run-manifest` and in delegations has the same value as Genome's `individual_id`. Input and output with a different `individual_id` are rejected. A branched individual has a new `individual_id`, so it cannot use the original individual's delegation.

When going outside, it is replaced with a pseudonym for each party. Runtime keeps the mapping in the owner's ledger and does not hand it to Genome, to the other party or to the public export.

Undecided on the Genome side: for the forget input (proposed as `forget_request`), how far to roll back beliefs that arose from a deleted memory. Until this is decided, we provide only deletion of a whole run.

## Flow of one input

1. Check the format and size, attach a trust category by input path, discard duplicates, and save `input.accepted`.
2. Save `step.started` and call `step` in a separate thread.
3. Save the new state, `step.applied` and `effect.proposed` in one transaction.
4. Pass them through the gate one at a time and send. The order follows the table in [ADR-0002](adr/0002-event-journal-and-replay.md).
5. Return results and rejections to 1 as a new `input.accepted`. The depth of the chain goes up to the limit (default 8, provisional).

## Form of storage

The journal per run, `runs/<internal number>/journal.db`:

```sql
CREATE TABLE event (
  seq INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL, trust TEXT NOT NULL, occurred_at TEXT NOT NULL, epoch INTEGER NOT NULL,
  causation_id TEXT, body TEXT NOT NULL, content_ref TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE TABLE cursor   (id INTEGER PRIMARY KEY CHECK (id = 1), last_input_seq INTEGER NOT NULL);
CREATE TABLE content  (ref TEXT PRIMARY KEY, sha256 TEXT NOT NULL, data BLOB, deleted_at TEXT);
CREATE TABLE state    (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, state_hash TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE snapshot (seq INTEGER PRIMARY KEY, state_hash TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE effect   (effect_id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, attempt INTEGER NOT NULL, content_ref TEXT);
CREATE TABLE wake     (id INTEGER PRIMARY KEY CHECK (id = 1), due_at TEXT, reason TEXT);
CREATE TABLE lease    (id INTEGER PRIMARY KEY CHECK (id = 1), epoch INTEGER NOT NULL, holder TEXT, expires_at TEXT);
```

The ledger per owner, `owner/ledger.db`:

```sql
CREATE TABLE budget (scope TEXT, unit TEXT, period TEXT, used INTEGER NOT NULL, reserved INTEGER NOT NULL, cap INTEGER NOT NULL,
                     CHECK (used >= 0 AND reserved >= 0), PRIMARY KEY (scope, unit, period));
CREATE TABLE reservation (run_id TEXT, effect_id TEXT, attempt INTEGER, scope TEXT, unit TEXT, period TEXT,
                          amount INTEGER NOT NULL, settled INTEGER, PRIMARY KEY (run_id, effect_id, attempt, scope, unit));
CREATE TABLE delegation (delegation_id TEXT PRIMARY KEY, body TEXT NOT NULL, revoked_at TEXT);
CREATE TABLE pseudonym (individual_id TEXT, audience TEXT, pseudonym TEXT NOT NULL, PRIMARY KEY (individual_id, audience), UNIQUE (audience, pseudonym));
CREATE TABLE journal_head (run_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, hash TEXT NOT NULL);
```

The stop instruction, `runs/<internal number>/control.json`, is a file separate from both DBs. It is written to a temporary file and then swapped in.

- `scope` is one of the owner as a whole, a run, or a delegation. One reservation raises all the applicable allowances at the same time, and if even one is exceeded, all of it is abandoned.
- `effect.status` is `proposed → denied | planned → succeeded | failed | uncertain`.
- The default location is the user's data folder, not inside the repository.

## Exchanges with the outside (R3 and later)

These follow the [avatar-protocol draft](https://github.com/saketoshi/avatar-protocol/pull/1) (not approved).

- Cancellation notices sent after a stop go out by a path dedicated to the supervisor process.
- Duplicates are decided by the pair of "authenticated sender" and `messageId`, from which `event_id` is made. If the content differs for the same number, it is rejected.
- A service's `maxAmount` is reserved before starting, and we cut off by ourselves at `maxSeconds`. The amount string is converted to an integer with the number of digits set for each unit, and rejected if it does not divide evenly. Mock currency and real cost are separate budgets.
- The organizer's record of a result is taken in with the trust category `environment` after its format is checked.
- If the charge exceeds the reserved `maxAmount` or the unit differs, only the facts that arrived are recorded, and the reservation is kept without settling. Further sending to that party is stopped and the owner's inbox is told. The owner decides whether to resume.
- Only the component that carries out operations holds tokens; they are not put in events, state or model input.

## Model connection

```ts
interface Provider {
  readonly id: string
  describe(): { models: ModelInfo[]; supportsSchema: boolean; supportsSeed: boolean; local: boolean }
  estimate(req: ModelRequest): { maxInputTokens: number; maxMicroUsd: number }
  invoke(req: ModelRequest, signal: AbortSignal): Promise<ModelResult>
}
```

`ModelResult` holds the content, finish reason, name of the model that actually responded, token counts, actual amount (`null` if unknown) and time taken.

| Connection | Stage | Note |
|---|---|---|
| `mock` | R1 | Answers according to a script. Delays, failures, invalid formats and disconnections partway can also be scripted |
| `anthropic` | End of R1 | Official SDK. Automatic retries off |
| `openai-compatible` | End of R1 | Local models such as Ollama and llama.cpp. State the price 0 explicitly |

Tests with real models run only when a key and a spending limit are specified. Automated tests do not call them.

Changing the model records `provider.changed`, and the state continues as it is. Model-specific records of thinking are not carried over.

## Commands

```text
avatar-runtime init <genome-dir> --run <name>
avatar-runtime run <name> [--provider mock|anthropic|openai-compatible] [--max-usd 0.50] [--until <time>]
avatar-runtime send <name> "Hello"
avatar-runtime pause|resume|stop <name>
avatar-runtime approve <name> <effect-id>
avatar-runtime skip-input <name> <seq>
avatar-runtime replay <name> --mode verify|rerun
avatar-runtime inspect <name> [--costs] [--uncertain]
avatar-runtime export <name> --public|--private
```

`export --public` does not include conversations, memory, keys or delegations.

## Boundaries with other repositories

| Party | Receives | Hands over | Undecided |
|---|---|---|---|
| Genome | Package, `step`, type schemas | Events and results, reasons for rejection | Scope of forgetting, implementation language |
| Forge | Settings for looks and voice (contents are not read) | Instructions for speech, expression and gestures | Mapping table of expression names |
| World | Events, options, results of actions | Permitted actions, `action_id` | None. As in [World's design draft](https://github.com/saketoshi/avatar-world/pull/1) (not approved), World holds simulated time and Runtime attaches real time to the journal. Runtime judges and reports reply timeouts |
| Protocol | Format of exchanges with the outside | Proof of experience made from the journal | Signature method |
| Market | Mock budget and receipts | Permitted choices | Budgets for mock currency and real cost are separate units |

## Draft schemas

Only the formats that Runtime owns are in [`design/schemas`](../design/schemas). `research/spikes/check-schemas.mjs` checks them with both samples and bad examples.
