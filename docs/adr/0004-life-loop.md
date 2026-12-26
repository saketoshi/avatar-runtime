# ADR-0004: Spontaneous activity separates the waking mechanism from motivation

- Status: proposed (2026-12-26). Scope of R2.

## Decision

Runtime decides **when to wake it**; Genome decides **what it wants to do once awake**.

```text
Reason for waking (schedule, event in the environment, the owner speaking to it, end of rest)
  -> Runtime checks the wake budget and quiet hours
  -> Genome looks at the state and returns candidates (always including doing nothing)
  -> Permission gate
  -> Record the result and reserve just one next wake time
```

- Genome can wish for the next time to wake, but Runtime trims it by the minimum interval and the number of times per day.
- A wake that ends without calling the model is treated as normal. If scoring the candidates can be done by rules alone, the model is not called.
- There is one reservation per avatar, kept in the same DB as the journal. Reservations that passed during a restart are coalesced into one, not repeated for each that accumulated.
- Chains of waking (where its own action causes the next event) have a depth limit.

## States

`stopped`, `paused`, `sleeping` (waiting for the next reservation), `awake` (processing), `reflecting`. Only a person can release `stopped` and `paused`. `life.changed` is recorded at every change. When the budget runs out it moves to `sleeping` and the reason is kept.

## Reflection and diary

- There are limits on the number of reflections, the range of events read and the length of output. Reflection cannot call reflection.
- Reflection returns only **proposed** changes. Genome holds the rules for accepting them, and Runtime checks only whether the ids of the evidence events exist.
- Each sentence in the diary carries the ids of its evidence events. Events without evidence are shown as "fiction".

## How it gets in touch

Even when it spontaneously has something to say, by default it is only placed in the inbox on the screen. Device notifications are sent only when the owner has permitted them, deciding the frequency and hours. This setting is added in the second half of R2 and cannot be selected until then.

## What to measure

Number of wakes, share in which the model was not called, share in which nothing was done, cost per day, number of wishes trimmed. Doing nothing is not counted as a failure.
