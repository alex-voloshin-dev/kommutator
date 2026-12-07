---
type: test-strategy
feature: native-runtime-launch
status: final
scope: "F01W and F01M qualification of N02-N04 native foundation"
risks:
  - "PID reuse or denied process inspection could authorize a stale owner."
  - "Crash, abort or teardown could leak a lease, native credit or ambiguous record."
  - "Same-user fixtures can conceal cross-account and remote-client failures."
  - "A green draft head might differ from the later integrated N05 source."
test_levels:
  - unit
  - native-process-integration
  - cross-principal-security
  - isolated-target-memory
cases:
  - id: F01-01
    priority: P0
    expect: [record exact target and build identity, reject required-case skips]
  - id: F01-02
    priority: P0
    expect: [exact birth survives PID reuse, denied observation remains unknown]
  - id: F01-03
    priority: P0
    expect: [cross-process lease contention is busy, crash releases without unlink]
  - id: F01-04
    priority: P0
    expect: [default home chain and real second account are checked, nonlocal state is denied]
  - id: F01-05
    priority: P0
    expect: [one fresh descriptor wins, CAS rejects stale and A-B-A revisions]
  - id: F01-06
    priority: P0
    expect: [prepublication fault preserves old state, postpublication ambiguity retains evidence]
  - id: F01-07
    priority: P0
    expect: [two native IPC peers retain distinct identities, forged or changed peer is rejected]
  - id: F01-08
    priority: P0
    expect: [Windows exclusive pipe and later clients coexist, remote and second-account clients are denied]
  - id: F01-09
    priority: P0
    expect: [macOS socket owner and inode are checked, peer UID PID and exact birth are checked]
  - id: F01-10
    priority: P1
    expect: [framing and READY stay bounded, EOF preserves response order and unknown is not a receipt]
  - id: F01-11
    priority: P1
    expect: [connection and pending-operation ceilings refuse excess, actual cleanup restores capacity]
  - id: F01-12
    priority: P1
    expect: [isolated memory lane executes real N03 and N04 behavior, normal teardown is witnessed]
  - id: F01-13
    priority: P0
    expect: [affected N02-N04 cases rerun on exact integrated Windows and macOS heads after P05]
---

# F01 native foundation test strategy

This handoff covers [F01W/F01M](plan.md#f01w--f01m--requalify-the-n02n04-native-foundation-per-target), not N05 staging or a vendor release. Run native fault, crash, sanitizer and load cases only on isolated Windows x64 or macOS ARM64 target CI/VMs, never on the working WSL host. Use Node 26.13.0, pnpm 12.18.0 and the matching compiler/SDK. Retain OS build, exact source and addon hashes, toolchain identity, first failures, positive child progress markers and cleanup outcome. An unavailable second account or skipped case remains an open gate.

## Existing evidence and missing witnesses

| Boundary | Already observed | Required for F01 signoff |
| --- | --- | --- |
| N02 process and lease | The [native workflow](../../../.github/workflows/native-foundation.yml) runs `foundation.test.mjs` on Windows and macOS: held birth witness, cross-process lease contention, crash release, unsafe lock leaves and capacity. | Exact PID replacement and denied-query controls, target-specific lock/path behavior and [N02W/N02M memory and crash evidence](../desktop-platform-clients/plan.md#n02w--n02m--execute-the-foundation-on-one-native-target). |
| N03 profile and CAS | The workflow runs `profiles.test.mjs`: concurrent initialization, CAS A-B-A, barriers, uncertain publication and default-home inspection. | `profiles-target.test.mjs` is **not wired** into the workflow. Provision actual separate ordinary accounts and accessible nonlocal or cross-environment fixtures; verify Windows WSL UNC/junction and macOS narrow ancestor ACL on real chains. See [N03 acceptance](../native-private-profiles/tech-design.md#5-tests-risks-and-acceptance). |
| N04 private IPC | Draft [PR #69](https://github.com/alex-voloshin-dev/kommutator/pull/69) target jobs ran READY 4/4, idle terminal 2/2 and queued terminal 1/1 at `67795c5`. | The draft PR's QA round 7 remains **changes/incomplete**: real second principal and Windows remote denial, PID replacement, saturation, paused consumer, native memory and teardown. The draft does not prove an integrated-head pass. |
| Native memory | [Opt-in lane](../../../native/platform-foundation/memory/README.md) exists on Windows/macOS. | Its documented real suite covers N02 only. Linking N03/N04 without executing their behaviors is not ASan qualification. |

## Priority and levels

**P0 authority and durable state (F01-01–09, F01-13).** Confirm exact build/OS evidence, then process birth and lease ownership, actual default-home/second-account/nonlocal exclusion, record CAS and fault phases, and target peer identity. Prove the attacked branch ran: a timeout or absent callback cannot count as denial. Windows specifically tests protected exclusive first pipe instance, later instances and remote denial; macOS tests socket path/inode, peer UID/PID/birth and ancillary-fd refusal. N03 postpublication failures retain attempted revision and temporary evidence without automatic retry.

**P1 bounds and lifecycle (F01-10–12).** Exercise 256/257 connections, 64/65 pending operations, fragmented/coalesced prelude and frames, silent/paused consumers, EOF response ordering, partial writes, invalidation while queued/running/completed, and late generation reuse. Require actual cleanup/reaping before credits recover. Run opt-in instrumented ordinary and test addons in isolated target CI/VM; the diagnostic canary must fail for its intended memory fault, not a generic crash. Include real N03/N04 behavior in the memory suite.

**Exact-head requalification.** After P05 changes shared N03/N04 bridge code, P10W and P10M each rerun affected F01 cases, parser/read and addon symbol-closure checks on one immutable integrated target head. Preserve first failures alongside successes. Windows never substitutes for macOS. Target qualification does not prove real Claude CLI, Codex CLI or Windows Claude Desktop sessions, day-long delivery, subnet restrictions, unattended reboot or native idle wake.

No production hub mutation or user installation is part of this strategy.
