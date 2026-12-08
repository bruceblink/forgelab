# G1 decoder shutdown follow-up review — 2026-12-08

Reference main: `3205d8542384d804f252e2e35ea14038486ba919`.
Merged PR #40 head: `f6b919c8d95110e9add6f97e0ad4d7811735c397`.
Outstanding finding: https://github.com/bruceblink/forgelab/pull/40#discussion_r4838763670.

The merged baseline passed both CI workflows. Its native decoder shutdown
still cancels the readable while the producer may be active. On the locked
local Node 24.22.3, twelve groups of the original 68 negative replays passed;
the reported uncaught ERR_INVALID_STATE was not independently reproduced.
A new regression observes actual native decoder objects (not fake decoder
results) and fails on the old implementation's readable.cancel calls.
This is a red-to-green shutdown invariant, not a reproduction of the
reviewer's reported uncaught exception.

The replacement has a single explicit producer with a decoder writer.
It submits 4096-byte slices and waits for each write; no custom readable
source, pull/enqueue callback, pipeTo, or readable.cancel path remains.
On rejection, stop new input, drain/discard output from already submitted
input while the producer finishes its pending write and aborts/closes the
writable. Observe writer.closed and the producer completion. Release both
locks, preserve the primary ContractError, and do not expose discarded bytes.
A successful parse also requires successful writer completion.

The parser's existing byte/payload bounds are unchanged. Draining uses no
retained payload buffer and never submits new compressed input after stop.
Native buffering can still expand already submitted input; this is not a
physical memory or cleanup-latency proof. G4/G5 must enforce the overall
host deadline/Worker termination and measure real resource use. No active
Runner wiring, environment change, external dependency or deployment.

The regression runs the same 68 actual negative replays and one successful
retry, checks all 69 native decoder objects for no readable cancellation,
exactly one explicit writer and reader release, no outstanding write, and
unlocked streams. After restoring the constructor, another valid artifact
must succeed. The original fixed corpora are unchanged.

Actual validation: Node 341/341, real Chromium 61/61 (68 negative replays
within cancellation check), environment 11/11, independent Python/Go
reference checks and 4/4 Go repacks. See the bound logs. G0 remains
OWNER-CONFIRMED / PASS; G1 stays open pending exact-head CI and review.

before.log: trailing horizontal whitespace normalized; raw SHA-256 4250db1c027e7fd530279c2346c4db8623ed4fa47c7423d591e1227b39bf15eb.
