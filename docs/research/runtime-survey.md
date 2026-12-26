# Comparison of existing runtimes (R0)

- Survey date: 2026-12-26
- The conclusion is in [ADR-0001](../adr/0001-runtime-host.md). Only the grounds are given here.
- How things were checked: **Measured** (run with the scripts in this repository), **Source** (read the code or documents of the commit in question), **Docs** (statements on the official site only).

## Points that had changed from the plan's assumptions

| Statement in the plan | What we confirmed | How |
|---|---|---|
| Compare Letta | The main branch of `letta-ai/letta` is now only a pointer page (`8816d3a`, 2026-10-18). The old server is retired, and `AGENTS.md` states explicitly that it must not be used for production, prototypes, comparative evaluation, research, porting or forks | Source |
| sleep-time compute | These are scripts to reproduce the paper ([arXiv:2504.13171](https://arxiv.org/abs/2504.13171)), not a component that can be embedded. Last updated 2025-04-30. The procedure depends on Docker for the retired `letta/letta` | Source |
| Letta's current code is letta-code | Correct. 0.34.122 (2026-12-25). The sleep-time feature is being replaced by local sub-agents under the name "dreaming / reflection". The server-side feature also remains ([official explanation](https://letta.com/blog/our-next-phase), [memory documentation](https://docs.letta.com/letta-code/memory/index.md)) | Source, Docs |

## Comparison table

The required properties were taken from R1 to R3 in the plan. "Replay" means being able to restore the same state without calling the model again.

| Candidate | Version and license | Placement | Replay | Budget and stopping | Default permissions | In this project |
|---|---|---|---|---|---|---|
| Letta Code | 0.34.122 / Apache-2.0 | CLI, Node process | Conversations are kept as JSONL, but no feature for replaying decisions was found | Has a spending limit and a maximum number of turns | The default in non-interactive runs is "allow everything". Can be changed to `standard` (Measured) | Not adopted. Kept as a candidate external host for comparison |
| sleep-time compute | `ffdf662` / MIT | Research scripts | None | None | Not applicable | Only the idea is referenced |
| AIRI | 0.17.1, `6d53fda` / MIT | Web, desktop | None | Number of decisions per turn (default 30) | Recipes need the owner's approval. After approval all tools can be used | Where display and voice connect |
| LangGraph JS | 1.8.2 / MIT | Library | From the checkpoint on, both models and APIs are **called again** ([official](https://docs.langchain.com/oss/javascript/langgraph/use-time-travel.md)) | Build it yourself | Build it yourself | Not adopted |
| DBOS Transact TS | 5.9.0 / MIT | Library and PostgreSQL | Reuses the results of completed steps | Cancellation takes effect at the next step boundary. A running step does not stop unless it watches `cancelSignal` ([official](https://docs.dbos.dev/typescript/tutorials/workflow-management.md)) | Out of scope | Not adopted now. First candidate for the stage of running on several machines |
| Temporal TS | 1.28.0 / MIT (SDK) | Needs a separate server | Deterministic replay ([official](https://docs.temporal.io/develop/typescript/workflows/basics.md)) | Build it yourself | Out of scope | Not adopted now |
| Restate TS | SDK 1.19.1 / MIT, server is BSL ([official](https://docs.restate.dev/get-restate.md)) | Needs a separate server if self-hosted | Resumes from a record | Build it yourself | Out of scope | Not adopted now |

Versions and dates were checked against npm and PyPI registry information. LangGraph, DBOS, Temporal and Restate were checked from documents only and not run.

## What we learned by running Letta Code

With `research/spikes/letta-local.sh` we connected it to a fake recording server in place of an external model and looked at what was actually sent.

| Condition (all non-interactive) | Length of system instructions (JSON characters) | Tools | What gets mixed in |
|---|---:|---:|---|
| New, personality `blank`, otherwise default | 27,573 | 25 | The long default instructions, the text "all tools auto-approved" |
| Own instructions, no tools, no personality specified | 838 | 0 | A memory block saying "coding assistant", the text "all tools auto-approved" |
| Own instructions, no tools, `blank`, `--permission-mode standard` | 849 | 0 | Descriptions of the empty personality and user memory blocks, a notice of the permission mode |
| Own instructions, `--ephemeral` (no memory), `standard` | 5,492 | 0 | A list of bundled skills and a notice cancelling it, a notice of the permission mode |

- It ran entirely locally and could connect to an OpenAI-compatible model. It took about 2 seconds including startup.
- **With the defaults, an unwanted personality and "allow everything" come in. Settings can remove most of it.** In what we tried, the notice of the permission mode always remained.
- So we cannot say "it is unusable because things get mixed in". The reason for not adopting it is that replay and reserving the budget in advance do not match the requirements.
- `src/backend/local/local-store.ts` appends conversations with `appendFileSync`. We found no `fsync` in the same file. We did not test consistency after a crash.

## What we learned by reading AIRI

- The README of `packages/server-runtime` says it "holds neither conversations nor model execution"; it relays events between authenticated components.
- The core of conversation, `packages/core-agent`, is `private: true` and not published on npm. Using it would require a fork.
- Memory and recipes are in the browser's IndexedDB ([ADR 2026-10-10](https://github.com/moeru-ai/airi/blob/main/docs/ai/adr/2026-10-10-skills-automations-and-memory.md)). `packages/memory-pgvector` was an empty implementation that only connects.
- There is a mechanism called `spark:notify` that can also choose "do not react" to an event. A design that makes "do nothing" a proper option is a useful reference.
- The published `@proj-airi/server-sdk` (0.17.1, MIT) looks usable for connecting. We have not tried connecting.

## Candidate components

| Use | Candidate | What we confirmed |
|---|---|---|
| Storing the journal | `node:sqlite` | Officially "1.2 release candidate" (from v24.15.0 and v25.7.0). The v22 line remains "1.1 in development", and 22.24 shows an experimental-feature warning (Measured) |
| Storing the journal (alternative) | better-sqlite3 13.2.0 / MIT | Needs native components. Not measured |
| Format checks | Ajv 8.20.0 / MIT | avatar-forge uses the same version |
| Permission decisions | Cedar 4.16.0 (`@cedar-policy/cedar-wasm`) / Apache-2.0 | Measurements below |
| JSON canonicalization | canonicalize 5.1.0 / Apache-2.0 | For hashing. Not measured |

### Measurements of SQLite

`research/spikes/kill9.sh`. Events of about 1 KB each were written in the same transaction as the state update (WAL, `synchronous=FULL`).

- Write time: median 0.07 ms, 99th percentile 0.3 to 0.4 ms (values in this cloud environment).
- `kill -9` was issued 30 times during writing, and the number of events and the state disagreed 0 times.
- Power loss was not reproduced. Writes are fast, so this environment cannot guarantee that the disk really synchronizes.

### Measurements of Cedar

`research/spikes/cedar-fail-closed.cjs`. The median for one decision was 0.2 ms and the 99th percentile 0.5 ms.

- Operations without a permit rule were rejected, as were those while stopped or expired.
- **Point to watch**: if you forget to pass `stopped`, the value expressing a stop, the rule "prohibited while stopped" errors and is ignored, and the result was **permit**. This follows the [official specification](https://docs.cedarpolicy.com/auth/authorization.html). For this reason we always place outside it a step that rejects if the decision contains even one error ([ADR-0003](../adr/0003-policy-and-budget.md)).
- Cedar cannot hold state, so the remaining budget and count limits are managed by Runtime.

## Prior work on safety

- **CaMeL** ([arXiv:2503.18813](https://arxiv.org/abs/2503.18813), preprint): separates control flow made from trusted instructions from untrusted data. It solved 77% of the AgentDojo tasks (84% without defense). This matches our policy of "protecting outside the model".
- **Memory poisoning** ([arXiv:2601.05504](https://arxiv.org/abs/2601.05504), preprint): in the experiment in section 8.2, a defense that had a model (Gemini-2.0-Flash) score trust accepted 82 items and gave all of them full marks; 54 of them were poisoned. Each model was run once, so this document judged that the numbers cannot be generalized (the counts were checked against the full text by another role). The abstract also says that the attack's effect drops greatly when legitimate memories are already there. In our design, the model does not decide the trust category; the input path does.
- **Standards for delegated authority**: the base is `act` in OAuth token exchange (RFC 8693). Extensions for AI agents are at the stage of several individual drafts, and the [actor profile](https://datatracker.ietf.org/doc/html/draft-mcguinness-oauth-actor-profile-00) is not endorsed by the IETF either. For now we implement no draft and only provide the fields that can map to `act`.

## What we have not checked

- Operation, cost and response time with real models (Claude, Ollama and others).
- Running LangGraph, DBOS, Temporal and Restate for real.
- Connecting to AIRI, running on Windows and macOS, storage inside a browser.
- Continuous operation over a long period.
