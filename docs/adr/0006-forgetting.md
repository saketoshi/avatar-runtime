# ADR-0006: Forgetting

- Status: proposed (2026-12-26). How far forgetting reaches is the owner's decision. The Genome parts are agreed as a draft.
- Evidence: [storage survey](../research/storage-survey.md)
- Replaces two points of [ADR-0002](0002-event-journal-and-replay.md): plain content hashes, and "only whole runs can be deleted".

## The problem

A user says "forget that". Deleting the message is not enough. The avatar's later replies may repeat it, its memories and beliefs were built from it, and its mood may come from it. In our synthetic histories, deleting the message and everything written from it still left the secret in 96.7% of them, because later replies had seen it.

## Decision

Forgetting has three steps, in this order:

1. **Withdraw.** One commit deletes the chosen text and makes everything that could have seen it unavailable.
2. **Rebuild.** The avatar's state is computed again without it.
3. **Return.** Withdrawn items come back only if they pass a check. Anything unsure stays out.

If the app closes between the steps, the avatar remembers too little. It never remembers too much.

"Forget" here always means deletion at the user's request. The natural fading of memories is a separate matter for avatar-genome; it only lowers how often a memory is recalled.

## What the user can choose

| Choice | How it works | Certainty |
|---|---|---|
| Everything | Delete the store | Highest |
| A conversation or a day | The three steps, starting from all its messages | High |
| A message or a memory | The three steps, starting from it | Depends on the check |
| "Forget about X" | The app finds candidates, the user confirms them, then the three steps | Depends on the search and the check |

Before deleting, the app shows what will be removed. After confirmation there is no undo, because an undo would need the text.

## Step 1: withdraw

An item is **affected** if it is a target, or if any item it was made from is affected.

"Made from" means everything that was in the model's view, not only what it claims to have used. The runtime knows this, because it builds each prompt. It therefore records the list itself (`source_event_ids`, `source_memory_ids`) and does not rely on the model.

The request itself ("forget that I ...") and the avatar's reply to it are targets too, because they repeat the content.

An item later than the first target **without a source list is affected.** A missing link must never count as proof of innocence.

One commit then:

- appends `forget.requested`, with internal numbers only: no text, no topic, no reason
- deletes the content of the targets
- marks every other affected item as withdrawn
- deletes the current state, and every snapshot and summary later than the first target
- deletes affected entries from search indexes, including embeddings

From then on, prompts, recall, search and export skip withdrawn items. Model calls and speech in progress that saw an affected item are cancelled. If an answer still arrives, it is discarded and its cost is still counted.

## Step 2: rebuild

- Start from the last snapshot before the first target. If there is none, start from the beginning.
- Pass the remaining inputs through Genome's `step` again, with the recorded seeds and times.
- Use recorded model answers. Do not call a model, and do not carry out any effect that comes out; the outside world has already seen those.
- **Never replay a model answer that saw an affected item, or whose sources are unknown.** This includes replies, appraisals and reflections. Replaying them would bring the forgotten content back in other words. A missing reflection stays missing, or is asked for again later with a new model call.

Numbers such as mood and trust are rebuilt the same way, so the forgotten event no longer influences them. Genome needs no special forgetting code. It needs one property: **`step` must accept a history with gaps**, for example an outcome whose proposal is gone.

A memory written from the target is dropped, not edited. Writing it again from the remaining messages costs a model call, so it is optional and comes later.

## Step 3: return

Withdrawn user messages and replies may return if a check finds no trace of the target. A returned user message is an input again, so the state is rebuilt once more with it. A returned reply is only shown and used as conversation text; it never feeds the rebuilt state. The check has three layers:

1. The same words, names and numbers. This is a fixed rule.
2. The same meaning, judged by the model the user has already chosen. Never send the text to a new provider in order to forget it.
3. The user, for items the first two disagree on.

"No model available" and "not sure" both mean the item stays out. Memories, beliefs and summaries never return through this check; they come only from step 2. When the job ends, items that did not return are deleted, `forget.completed` is appended with counts only, and `scrub()` runs.

**The first version can skip this step** and delete everything affected. It loses more, about 30% of the history in our synthetic case against 4% with a perfect check, but it is simple and errs on the safe side.

## Keeping text in one place

Deletion works only if text exists in one place.

- Events, effects and state hold references. Text lives only in `content`.
- This covers the whole body of an input, not only its sentences. "Sadness 900 at 23:40" also says something.
- When saving state, the runtime replaces text fields with references, and puts the text back before calling `step`. Genome can keep plain text in its types. Genome marks each text field in its schema with `"x-text": true`, so that the runtime does not have to guess.
- `state_hash` is computed over the form with references.

**An embedding is content, not a number.** Published work recovers short texts from their embeddings ([arXiv 2310.06816](https://arxiv.org/abs/2310.06816)). avatar-genome's memory study favours search by meaning, with one embedding per exchange. Each one is a row in its own table, keyed by the exchange, with its source event ids and the name and version of the embedding model. It is deleted in the withdrawal commit and made again only from items that return. It never appears in events or in `state_hash`. If the embedding model changes, all rows are made again. At 384 numbers of one byte each, 10,000 exchanges need about 4 MB, so a plain scan is enough and no vector database is needed.

**No plain hashes of content.** ADR-0002 stored a SHA-256 of each text. Someone who guesses a short sentence can confirm it from the hash after the text is deleted. Instead, each content row gets a random 128-bit salt, stored in that row, and events store `SHA-256(salt + text)`. Deleting the row deletes the salt.

`SHA-256(salt + text)` still lets the runtime detect changed text while the row exists.

## Replay after forgetting

Events are never removed or rewritten, so the hash chain stays valid. Replay in `verify` mode reports three kinds of result: matched, failed, and **not verifiable because of forgetting**. The third is never shown as success. After `forget.completed`, verification starts again from the rebuilt state.

The event list still shows that something happened at a certain time and that something was forgotten. Only deleting the whole store removes that.

## What we do not promise

The screen must not say "completely forgotten". It should say what was done, and name these limits where they apply:

- Someone may still guess the fact from what remains.
- Text already sent to a model provider is under that provider's rules.
- Exports, screenshots and backups made earlier still contain it. Importing an old export brings it back, so the app warns before importing.
- With the IndexedDB fallback, deleted text may stay on the device for an unknown time.
- Wear levelling and system snapshots are outside the app's control.

## Serious conversations

A conversation about crisis or self-harm is marked as sensitive when it is stored. It is not used to form memories, beliefs or relationship changes, and the user can delete it at any time with one action. Forgetting it must not remove the fixed safety rules or the help contacts, which are part of the app and not of memory.

## Agreed with avatar-genome

On 2026-12-26 the two designs were aligned on the scope, the order of the steps, the `x-text` marker, histories with gaps, and the rule on replaying model answers. Genome will add them to its contract draft.

## Alternatives not chosen

| Alternative | Why not |
|---|---|
| Tell the model "do not mention this" | The text stays, and the instruction repeats it |
| Hide it from recall only | Good as natural fading, but not deletion |
| Delete only the message, or only what was written from it | Still found in 100% and 96.7% of the synthetic histories |
| A separate key per text, and delete the key | A deleted browser key stayed on disk just like deleted text. Useful only if backups are included later |
| Subtract the event's effect from the state | The updates are not linear; replay is exact |

## Open decisions

| Question | Who | Proposal |
|---|---|---|
| Should beliefs and mood that came from the forgotten thing also go? | Owner | Yes |
| Exclude conversations from iPhone backups? | Owner | Yes, with an export file |
| Same meaning in the export format, so that a forgotten item is not exported | avatar-protocol | Withdrawn items are never exported |
