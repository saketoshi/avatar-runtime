# ADR-0007: Speech that was cut off, and results nobody knows

- Status: proposed (2026-12-26), at the request of [avatar-self](https://github.com/saketoshi/avatar-self/blob/main/docs/research/EXPERIMENT_PROTOCOL.md). avatar-genome agreed to `unknown` and `utterance.ended` on 2026-12-26. The speech fields are still to be agreed with avatar-forge.

The avatar should not believe that it said something the user never heard, or that it did something that may not have happened.

## Speech

Add one event, `utterance.ended`, appended when speech finishes or is stopped:

```json
{ "effect_id": "eff-12", "played_chars": 18, "total_chars": 42, "precision": "estimated", "ended_by": "user_stop" }
```

- `played_chars` counts Unicode code points of the displayed text, from the start. It holds no text, so it survives forgetting safely.
- `precision` is `exact` if the speech engine reports positions, `estimated` if it is computed from time, and `unknown` if neither is possible. With `unknown`, `played_chars` is `null`.
- `ended_by` is `finished`, `user_stop`, `interrupted`, `error` or `app_closed`.
- Audio handed to the device is not proof of hearing. The device may be muted. The name says "played", not "heard".
- If the app closes during speech, the next start appends the event with `app_closed` and `unknown`.

The event also becomes an input, so that Genome can remember the difference. In the next prompt, the runtime gives the full reply and states where the speech stopped. If the full text was also on screen, it says that too, because the user may have read it.

## Uncertain results

`effect.uncertain` already means "sent, but no answer that proves the result". Genome's `outcome.status` has no equal, so the avatar would have to be told `done` or `failed`, and both would be invented.

Agreed with avatar-genome:

- Add `unknown` to `outcome.status`.
- The memory says that the action was tried and the result is not known. It does not count as success or failure for learning.
- If the result becomes known later, a second outcome with the same `effect_id` replaces `unknown`. Only `unknown` may be replaced.
- The runtime does not repeat the action by itself, as ADR-0002 already says.

## Tests

| ID | Case | Pass |
|---|---|---|
| U1 | Stop speech half way | One `utterance.ended`; `played_chars` is below the total |
| U2 | Kill the app during speech | The next start adds one event with `app_closed` |
| U3 | Lose the connection after sending an action | Genome receives `unknown`, never `done` or `failed` |
| U4 | The result arrives later | `unknown` is replaced once; a third result is refused |
