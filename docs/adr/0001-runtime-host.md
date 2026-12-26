# ADR-0001: Build a small core ourselves and use existing components

- Status: proposed (2026-12-26). Finalized after the review of Genome's contract and baseline experiment.
- Grounds: [comparison of existing runtimes](../research/runtime-survey.md)

## What to decide

Whether to put Genome packages on an existing platform such as Letta, or build our own.

## Decision

Build in TypeScript a small core that runs in one process (event journal, replay, budget, stopping, permission gate). Use SQLite for storage, Ajv for format checks, Cedar for permission decisions and each company's official SDK for model connections, and do not rebuild them.

Existing platforms are used in the following roles.

| Party | Role |
|---|---|
| AIRI | Where display and voice connect. Joined by an adapter |
| Letta Code | If needed, a comparison that runs the same Genome on a different platform |
| DBOS | Migration candidate if we need to run on several machines |

## Reasons

1. **Replay means something different.** In this plan, replay restores the same state using the recorded answers of the model. LangGraph calls again from the checkpoint on. Letta Code has a record of conversations, but we found no feature that replays decisions.
2. **It does not fit the shape of Genome's interface.** Genome will be a pure function that takes a state and returns "what it wants done". A platform like Letta Code holds the order of state updates and model calls itself.
3. **Stopping and authority must be placed outside.** Among those we examined, no platform had all of reserving the budget in advance, immediate stop, and deny by default. We would end up building this part ourselves.
4. **We do not bring in a separate server.** Temporal, Restate and DBOS are strong in durability but need a server or PostgreSQL. That is heavy for the stage of running one avatar on one machine.

Letta Code's defaults bring in an unwanted personality and "allow everything", but settings can remove most of it, so this is not counted as a reason for not adopting it.

Our reasons against the plan's "do not build your own mechanism without good reason" are 1 to 3 above, and what we build ourselves is limited to that scope.

## What we do not build

Multi-agent orchestration, a workflow language, vector search, a plugin market, screens. If they become necessary, a separate ADR decides.

## Conditions for reconsidering

- We need to run one avatar on several machines.
- The part we build ourselves (excluding tests) is about to exceed 3,000 lines. This is a guide; if exceeded, we re-evaluate replacing it with DBOS.
- An existing platform provides replay from a record and reserving the budget before a call.

## Language

TypeScript, Node 24.15 or later, matching the version in which `node:sqlite` became a release candidate. The language is the same as avatar-forge (22 or later), and the core can also be used in a browser. If Genome is written in Python, we connect it as a child process exchanging JSON over standard input and output, so this decision does not change.
