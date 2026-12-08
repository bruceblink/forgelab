# G1 gzip cancellation review — 2026-12-08

Reference PR #40 head: `5cdf17c084af43fcaefb7a6f8840e34051f91df3`.
Finding: [P1 stream cancellation](https://github.com/bruceblink/forgelab/pull/40#discussion_r4836628434).
The finding was originally attached to the preceding PR head. The
affected compressedStream/reader.cancel path remained present.

The exact pre-fix head passed eight targeted test process repetitions
and 100 concurrent-batch negative replays on the local locked Node
24.22.3. The reported uncaught ERR_INVALID_STATE was not independently
reproduced here. This is a preventative lifecycle repair of the reported
risk, not a claimed red-to-green reproduction.

The source uses highWaterMark=0 and an explicit stopped flag shared
between pull/cancel/finalization. Retain and observe the actual pipeTo
completion promise; stop input before cancel, await readable cancellation
and pipe settlement, then release the reader. On a successful parse,
also require the pipe to complete successfully. Preserve the primary
contract failure on rejection. No new runtime backend or dependency.

The shared Node and Chromium regression replays five original negative
fixtures in twelve concurrent batches (60 rejections), then eight
rejections of a pinned 18690-byte multi-slice compressed fixture
(A57 plus 16384 zero bytes), then a valid artifact in the same process.
The additional fixture independently pins chunk, whole-artifact and
Manifest digests; Python verifies those identities. Browser replay now
also fails on pageerror, including late unhandled exceptions observed
during the replay. Original fixed artifacts/expected values unchanged.

Actual local results: 340/340 combined G1 Node tests, Chromium 61/61
shared checks (68 negative replays in the cancellation check), independent
Python/Go reviews and 4/4 Go repack acceptance, environment 11/11.
See logs and SHA-256. This is not a physical decoder/Guest resource
measurement, actual Runner execution or universal proof of absence of
native stream bugs. Real deadline, Worker/Guest lifecycle and resource
measurements remain G4/G5.

G0 organizational decision: the project owner confirmed dot has taken
over; Issue #41 is closed on that basis. Private dot task/environment
and working-tree state were not independently inspected. Dot remains
sole active runtime writer; actual pre-write coordination remains
required. This PR is G1 contract/evidence only; no active Runner edits.
