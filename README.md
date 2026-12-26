# Avatar Runtime

An execution runtime that loads an AI avatar's personality (Genome), runs it while keeping a record, and holds it within a set budget and set permissions.

**Status: research and design proposal (R0) only. There is no working implementation yet.** Implementation starts after avatar-genome's contract and baseline experiment have been reviewed.

## Conclusions of R0

- We **build only a small core ourselves**, which handles budget, stopping, permission and replay, and use existing components for storage, format checks, permission decisions and model connections.
- The old Letta server has been retired, and the project asks that it not be used even for research or comparison. The current Letta Code did run, but replay from a record and reserving the budget in advance do not fit our requirements, so we do not use it as the base.
- AIRI is used as the place to connect display and voice.

## Reading order

1. [Comparison of existing runtimes](docs/research/runtime-survey.md)
2. Decision records: [what we build ourselves](docs/adr/0001-runtime-host.md), [record and replay](docs/adr/0002-event-journal-and-replay.md), [permission, budget and stopping](docs/adr/0003-policy-and-budget.md), [spontaneous activity](docs/adr/0004-life-loop.md)
3. [Design](docs/ARCHITECTURE.md), [threats and protection](docs/THREAT_MODEL.md)
4. [Test plan](docs/TEST_PLAN.md), [implementation order](docs/BACKLOG.md)
5. [Research and development plan](IMPLEMENTATION_PLAN.md) (the governing plan)

For how this fits in the whole, see the [long-term vision for 2040](https://github.com/saketoshi/avatar-forge/blob/main/VISION_2040.md) and the [overall roadmap](https://github.com/saketoshi/avatar-forge/blob/main/PORTFOLIO_ROADMAP.md).

## Reproducing the survey

Run inside `research/spikes` with Node 22 or later. This is not product code.

```sh
npm install --ignore-scripts
npm run schemas   # draft schemas and permission rules
npm run journal   # forced-termination test of SQLite
npm run cedar     # points to watch in permission decisions
npm run letta     # what Letta Code actually sends (no external model is used)
```

Only synthetic data is placed in this public repository. Personal conversations and secrets are not included. Human-like behavior does not indicate consciousness, legal personhood or independent authority.

## License

Original code and documentation: [MIT](LICENSE). The packages that the research scripts install, and the projects compared, remain under their own licenses, listed in the [comparison](docs/research/runtime-survey.md).
