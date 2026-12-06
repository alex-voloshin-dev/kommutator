# P01 — native source-chain inventory

Observed 2026-12-06 UTC. This is a reconciliation of source candidates, not a
native-client support or release claim. The parent [work plan](plan.md) and
[N05 design](tech-design.md) define the remaining acceptance gates. The installed
baseline remains 0.19.2 unless independently rechecked.

## Exact candidate chain

| PR | Draft tip and reviewed source | Actual branch point | Implemented boundary | Exact target evidence |
| --- | --- | --- | --- | --- |
| [#69](https://github.com/alex-voloshin-dev/kommutator/pull/69) N04 | `20189f77b96f5afa9b5b15756b10051cd5722b48` | `86c8d8c7275c81dc5ccc5b454b3855bdee8311a2` | Dormant Windows named-pipe/macOS socket transport, held profile/lease authority, bounded framing and peer evidence. No daemon transport switch. | At `67795c5`, all ten branch/PR checks passed; target READY 4/4, idle terminal 2/2 and queued terminal 1/1. The later draft tip has passing Windows/macOS/Linux native and Linux release/secret checks. N04 QA still marks production support incomplete. |
| [#70](https://github.com/alex-voloshin-dev/kommutator/pull/70) retained read | `378cf50e031f299d54f00e25f7bf2804b431ebf7`; source `c0f512633a285fc66a2a45a400514f31d128a1c1` | #69 tip `20189f7` | Addon-private retained `runtime/selected` read capped at 4 KiB; test-only asynchronous harness. No package `readSelection` export. | Source passed ten branch/PR checks; Windows job `146261966237` and macOS job `146261965869` ran the new read test. Final docs-only head checks passed. |
| [#71](https://github.com/alex-voloshin-dev/kommutator/pull/71) parser | `e523be437b42ff335e47d33caeb6f16b493c0bb1`; source `734b1751fff3a9323d4485ba7e7175959dae5dca` | #70 source `c0f5126` | Standalone native parser and advisory TypeScript decoder with one corpus; parser and retained read remain separate. | Source passed ten branch/PR checks. Windows `146267551759` and macOS `146267551739` ran the parser corpus; Windows ran the CRLF regression. Final docs-only head Linux release/secret checks passed. |
| [#72](https://github.com/alex-voloshin-dev/kommutator/pull/72) scheduler | `3f8f93d21a996d2d9d5735b24c51e080b89d7422`; source closure `37af0410824fc350e7a70bba18474b4963123d33` | #71 source `734b175` | Addon-private two-worker read scheduler, fixed credits and absolute deadline, worker-side parse, retained completion cleanup. `runtime.ts` is internal and is not a package export. | Corrected source passed all five PR checks. Mac `146285435328` and Windows `146285435429` ran scheduler 7/7; former hidden-control Mac diagnostic passed. Final docs-only head Linux release `146286710019` and secret `146286709382` passed. |

The GitHub PR base references form #69 → #70 → #71 → #72, but Git ancestry of
their **final tips** is not strictly linear. #71 branched at #70's source commit,
and #72 branched at #71's source commit. #70's docs-only patch was re-created as
`28bd780` on #71; #71's final docs evidence is present in #72's tree without
the original `e523be4` ancestor. `git merge-base --is-ancestor` therefore
fails for final tips #70→#71 and #71→#72. Compare final trees and preserve
unique evidence during serial integration; do not infer ancestry from PR base
labels or blindly merge/rebase the stack.

## Review and QA scope

| Candidate | Review/QA record and verdict | Exact scope boundary |
| --- | --- | --- |
| #69 N04 | [Correctness](https://github.com/alex-voloshin-dev/kommutator/blob/20189f77b96f5afa9b5b15756b10051cd5722b48/docs/sdlc/native-private-ipc/review-correctness-2.md) and [security](https://github.com/alex-voloshin-dev/kommutator/blob/20189f77b96f5afa9b5b15756b10051cd5722b48/docs/sdlc/native-private-ipc/review-security-2.md) approve the scoped source at `15c1e57`, not a new review of final tip `20189f7`. [QA round 7](https://github.com/alex-voloshin-dev/kommutator/blob/20189f77b96f5afa9b5b15756b10051cd5722b48/docs/sdlc/native-private-ipc/qa-7.md) targets `67795c5070456fedbd68580276834f8f678d3e13` and says **changes/incomplete**. | Named READY, idle and queued terminal target fixtures pass; second-principal, PID replacement, saturation, memory/teardown and vendor-session gates remain. Neither source review nor target fixture pass approves production support. |
| #70 retained read | [Review and static QA](https://github.com/alex-voloshin-dev/kommutator/blob/378cf50e031f299d54f00e25f7bf2804b431ebf7/docs/sdlc/native-runtime-launch/review-retained-read-1.md) approve only the private primitive at source `c0f512633a285fc66a2a45a400514f31d128a1c1`; hosted target tests at that source then passed. | No production scheduler, public export, quota/late-completion proof or vendor result. Local workspace tests twice failed in unchanged IPC timeout cases. |
| #71 parser | [Standalone parser review](https://github.com/alex-voloshin-dev/kommutator/blob/e523be437b42ff335e47d33caeb6f16b493c0bb1/docs/sdlc/native-runtime-launch/review-parser-1.md) and [QA](https://github.com/alex-voloshin-dev/kommutator/blob/e523be437b42ff335e47d33caeb6f16b493c0bb1/docs/sdlc/native-runtime-launch/qa-parser-1.md) approve the earlier pure-parser/corpus source through `658cc6215c17b8a3b7e01348047d0456afee39ef`, **not** the final integrated head. [Integration record](https://github.com/alex-voloshin-dev/kommutator/blob/e523be437b42ff335e47d33caeb6f16b493c0bb1/docs/sdlc/native-runtime-launch/selection-integration.md) records scoped correctness/security/QA and third external approval plus exact `734b175` target CI. | Parser and reader are still separate; this review does not cover worker authority, image verification, launch or package export. First local hub timeout remains unexplained. |
| #72 internal scheduler | [Review and QA](https://github.com/alex-voloshin-dev/kommutator/blob/3f8f93d21a996d2d9d5735b24c51e080b89d7422/docs/sdlc/native-runtime-launch/review-read-selection-2.md) approve an internal source candidate through scheduler `e5560ac37a5c492ce498ef53fdd5f3a741374d5c`; [symbol-closure follow-up](https://github.com/alex-voloshin-dev/kommutator/blob/3f8f93d21a996d2d9d5735b24c51e080b89d7422/docs/sdlc/native-runtime-launch/symbol-closure-followup.md) records separate static review/QA/external approval and target CI at correction `37af0410824fc350e7a70bba18474b4963123d33`. | Target scheduler 7/7 and corrected hidden-control job pass. The original Mac crash instruction was not captured; opt-in memory/teardown, public API, launch and real clients remain open. |

## Implemented symbols and ownership

Maintainer integration decision (2026-12-06): no separate component owner is
recorded in this candidate chain or in CODEOWNERS. The Kommutator maintainer
assumes shared N03/N04/N05 integration ownership for this sequence and assigns
one writer at a time to the files below. The order is N04 authority/IPC,
retained read, parser, scheduler, then the N05 worker-backed lease/CAS bridge.
Before each source mutation, refresh the draft heads and compare final trees;
carry unique documentation forward explicitly. Reconfirm ownership if another
maintainer takes responsibility for a shared file. This is the P01 ordering
decision, not approval of a source merge or a platform support claim.

| Boundary | Existing source at #72 tip | Owner for integration | Still proposed or absent |
| --- | --- | --- | --- |
| Retained native profile and lease | `profile-authority.h`, `profiles.cc`, `profile-access.ts`; `n04::retain_profile`, `scope_snapshot`, `revalidate`, `liveness_signal`, and held endpoint/lease accessors | N04/N03 bridge owner; serialize changes to these files | N05's bootstrap lease acquire/release and retained record CAS publication are not present. N03 public synchronous record API is not a worker-safe N05 bridge. |
| Native private IPC | `ipc.cc`, `ipc-darwin.cc`, `ipc-windows.cc`, `ipc-reactor.h`, `ipc-core.ts`, `ipc.ts`; `privateIpc` behind `./ipc` | N04 owner; N05 must consume reviewed authority and transport without rewriting it | No native daemon IPC activation, session/shared-source binding, or vendor-client authority. Linux/WSL production socket path remains separate. |
| Fixed retained selected record | `n04::read_record_retained` in `profile-authority.h`/`profiles.cc`; fixed `runtime`/`selected`, max 4 KiB | N04 bridge and N05 read owner jointly; serialize header and `profiles.cc` edits | No generic public retained-read API. A read result alone grants no runtime/image/launch authority. |
| Selected-runtime codec | `runtime-selection-parser.h/.cc`, `runtime-selection.ts`, shared corpus/driver | N05 parser owner | Standalone parser and advisory TypeScript decoder do not verify an image or publish selection. |
| Internal read scheduler | `runtime-read.cc`, `runtime-core.ts`, `runtime.ts`, `foundation.cc`; `createRuntimeRead`/`privateRuntimeRead` | N05 scheduler owner; N04 owns shared addon initializer/build list | Internal `privateRuntimeRead` differs from designed `privateRuntime` facade. `package.json` has no `./runtime` export. Stage, open, launch, launch reread, image/attempt ownership and N06 publication are absent. |
| Build/test source closure | `addon-sources.mjs`, `build.mjs`, `memory/run.mjs`, `test/diagnose-symbol-binding.mjs`, native CI workflow | One integration owner at a time for addon source list, initializer and target CI | Opt-in target memory/teardown and paused-kernel-work qualification remain open. New C++ units must enter all addon variants together. |

The existing `readSelection` path accepts only an already verified profile,
reserves at most two process slots/one profile slot without a queue, uses a
100-ms maximum absolute deadline, and retains native work after public
timeout/abort. It is an **internal source seam**, not a supported call. N05's
designed `privateRuntime.stage/open/readSelection/launchDaemon`, verified
bootstrap, immutable image, launch attempt and N06 activation are not
implemented by these PRs. No runtime contract or database schema is activated.

## Integration order and unresolved evidence

1. Keep #69–72 as draft candidates while reconciling their final trees and
   unique documentation. Assign one owner to the shared `profile-authority.h`,
   `profiles.cc`, `foundation.cc`, `build.mjs`, addon source list, memory runner
   and native CI workflow at each step. The N04 bridge changes for bootstrap
   lease and CAS must be reviewed before N05 consumes them. Preserve N03 record
   semantics and N04 private transport authority. Obtain explicit shared-file
   owner agreement before mutating these files. The maintainer decision above
   establishes one integration owner and the serial order for P01; each later
   change still needs its own review and target qualification.
2. Record N05 uncertainty and recovery contracts in DESIGN §19 before stage or
   launch behavior. Reconcile PROTOCOL and executable schemas only for actual
   behavior changes. The trusted bootstrap/signing route is a separate gate.
3. Re-run N02–N04 target fixtures after bridge changes on the exact integrated
   Windows and macOS source heads. Re-run parser/read and addon symbol-closure
   tests there. The draft branches' earlier green jobs do not replace this gate.
4. Keep production imports dormant until worker-backed stage/open/launch and
   N06 selection/activation have separate review, QA and target qualification.
   Windows and each WSL distribution retain independent daemon/state identity.

Retained failures are part of the inventory. #69 had intermittent N03 Mac
initialization and local hook/IPC timeouts with unknown causes; its N04 QA does
not approve production support. #70 had two local unchanged IPC timeout failures;
#71 first local hub migration test timed out. #72's first Mac hidden-control
job `146282763238` crashed with `SIGSEGV`; static review found omitted new
translation units in that manual addon build, and corrected target CI passed,
but the old crash instruction was not captured. A later green job does not
explain all earlier failures. No native fault, saturation, sanitizer or crash
diagnostic is run on the working host; use isolated hosted target jobs for the
remaining memory, second-principal, PID replacement, paused-work and teardown
gates. None of these candidates has real Windows/macOS Claude or Codex session
evidence, and no merge, release or deployment is authorized by P01 alone.
