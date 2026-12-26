# ADR-0003: Permission, budget and stopping are enforced outside the personality

- Status: proposed (2026-12-26)

## Decision

Every action and model call goes through a single gate (gate). The order is fixed, and after a crash partway we redo from the gate.

1. Check for stop and pause
2. Check the format (unknown fields and unknown operations are rejected)
3. Check the delegation (personality, target, operation, expiry, revocation)
4. Decision by Cedar. For model calls, only connections registered in the settings are permitted
5. Reserve the budget. If the delegation has a limit, reserve that allowance at the same time
6. Record the plan
7. Just before sending, check stop, expiry, revocation and the execution lease once more
8. Send

The order of saving and the handling of crashes partway are in [ADR-0002](0002-event-journal-and-replay.md). A rejection is also returned to Genome as input. If it were not, the personality would keep waiting for an answer.

## Rules to keep

- **Deny by default.** In R1 and R2, not a single external operation is registered.
- **Errors mean rejection.** Cedar ignores a "forbid" rule whose evaluation failed. We measured that merely forgetting to pass the stop value results in permission. If the decision's `errors` is not empty, reject, and check required values against the schema in advance.
- **Model output is not grounds for authority.** Even if a proposal says "already permitted", it is not read. The format check drops it.
- **The trust category is decided by the input path.** There are four: the owner's operation, environment, others, model. The model is not asked to score trust.
- **Summarizing does not erase the source.** Requests to the model and memories carry the numbers of the events and memories they are based on. Runtime attaches the lowest trust category among them to both the answer and the memory. If there are no numbers, it is the lowest category. Only a person can raise the category. We cannot tell whether Genome wrote the numbers correctly, so this is a guide and is not used for permission decisions.
- **Genome packages contain no permissions or credentials.** If found, loading is rejected.
- **A person's authentication token is not handed to the personality.** The component that carries out the operation holds its own credentials, limited in purpose.

## Delegation

A person issues it explicitly. The fields are who delegated, the personality acting on their behalf, the target service, the permitted operations, limits, start and expiry, and a number for revocation. The terms take a form that maps to `sub` (the person) and `act` (the one acting for them) in RFC 8693. We create no authentication scheme of our own, and use an existing implementation for identity verification.

Re-delegation is prohibited until R3. Limits on the number of calls and on the amount are enforced in the ledger as a budget allowance per delegation. The gate converts dates and times to integers of UTC milliseconds before passing them to Cedar.

Before building delegation in R3, we compare existing identity and delegation mechanisms (OAuth authorization servers and others) and choose in a separate ADR.

## Budget

- Amounts are held as integers in units of one millionth of a dollar. Decimals are not used.
- Before a call the maximum amount is reserved, and afterwards it is settled at the actual amount. If the actual amount is unknown, it is finalized at the reserved amount.
- There is one budget ledger per owner. Adding or recreating runs does not raise the daily limit. The limit per run is placed inside it.
- Limits have three levels: per call, per day, and cumulative. In addition, there are limits on the number of tokens, calls and wakes, on concurrency, and on the time per call.
- If even one limit is not set, starting with a real model is refused.
- Models that the price table does not know are rejected. Local models are registered with an explicit price of 0.
- The SDK's automatic retries are turned off. Retries too are recorded by Runtime and use budget.

## Stopping

- The stop instruction is written to a small file separate from the journal and ledger, and is also conveyed directly to the supervisor process. It is not affected by congestion in writing to the journal or by waiting for a model response.
- If the stop file cannot be read or is corrupt, it is regarded as stopped. If it cannot be written (disk full and so on), the supervisor process terminates the main process directly.
- Without a supervisor process, the main process does not start. If it disappears partway, the main process ceases new sends and stops.
- On stopping, no new plans are accepted and an abort is sent to calls in progress. After the grace period (default 5 seconds, provisional), the supervisor process terminates the main process.
- The stop continues after a restart. Only a person's operation releases it; neither the personality nor a scheduled wake can. The main process copies a stop it finds into the journal as `control.changed`.
- Operations already sent cannot be undone. The screen after a stop always shows operations whose result is unknown.

### Telling the other party about cancellation

On stop and revocation, we first stop ourselves and then tell the other party about the cancellation. This is not an action by the personality, so it takes a dedicated path that does not go through the gate's "prohibited while stopped". All that can be sent is a cancellation using the number of an operation already sent; no text can be attached. The supervisor process tries once only, at the end, and it is later copied into the journal as `cancel.sent`. We do not wait for the other party's reply.

### Telling World that a choice was "stopped"

When the gate rejects a proposal chosen from World's options, we tell that World only `denied`. Otherwise the stopped choice would look like no response. This too is not an action by the personality, so it is sent by a path dedicated to Runtime.

- Only the slot and individual numbers and `denied` are sent. The reason, what was chosen and the remaining budget are not sent.
- The recipient is limited to the World that offered the options, among those whose connection is registered in the settings.
- It is not sent while stopped, nor to a party to which sending has been stopped because of a billing mismatch. A slot open while stopped is processed anew after resuming.
- The fact of sending is recorded as `denial.sent`. A resend for the same slot uses the same number.

## Recording choice and permission separately

"The avatar chose it" is kept as a proposal (`effect.proposed`) and "it was permitted" as a decision (`policy.decided`), in separate events.

An operation that needs the owner's approval is rejected with the reason `owner_approval_required`. When the owner approves it with `avatar-runtime approve`, `approval.granted` is kept and becomes a one-time delegation with a short expiry, usable only for that operation and its arguments. The personality receives the input "approved" and proposes again. We do not hold an execution while waiting for approval.

## Conditions for reconsidering

If there are still fewer than 10 Cedar rules and every branch can be written in code, consider removing the dependency or reconsidering it before R3.
