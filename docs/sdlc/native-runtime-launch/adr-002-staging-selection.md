# ADR 002 — immutable staging with read-only selection

Status: accepted design; implementation and target qualification pending.

## Context

Multiple wrappers share a runtime outside vendor caches. N03 supplies private profile authority and revision/CAS records. N06 owns initial/upgrade activation and durable state safety. Staging must not silently replace another client's selected daemon.

## Decision

Use bounded native verified copy, fixed existing bootstrap lease, nonreplacing whole-directory publication and full winner verification. Reserve raw runtime.manifest.json and fixed-length runtime.manifest.sig outside the file list; persist/flush their exact authenticated bytes with publication and reverify them on open/reuse after restart/cache deletion. Every other extra leaf remains forbidden. Expose selection asynchronously through a private retained-native record bridge that preserves N03 readPrivate envelope/lock/permission/revision semantics. Never invoke the synchronous JS facade on the event loop or from a worker. Retain authority and quotas until actual OS completion; reject late/cancelled observations without accepting their bytes. No N05 selection mutation API. Initial and existing-profile selection both remain N06, with its activation fences and explicit recovery. Uncertain rename/flush remains uncertain; diagnostic staging attempt ID is not an observation capability, and explicit open reports current verified content without proving prior durability; retain evidence and never repair/prune automatically.

## Alternatives considered

1. In-place cache execution/update: avoids copying and uses less disk; breaks cache independence and can replace code underneath other clients. Rejected.
2. Auto-select highest compatible candidate: convenient updates, but compatibility does not establish safe activation, absent state or downgrade permission. Rejected.
3. New provisioning lease purpose: would separate long staging from bootstrap initialization, but expands shared N03 contract unnecessarily. Existing nonblocking bootstrap lease is adequate for bounded setup-only work; contention is surfaced.
4. Direct synchronous readPrivate adoption: reuses the facade with minimal changes, but OS stalls can block Node and defeat the launch deadline. Promise-wrapping that call still blocks JS. Reject in favor of bounded native workers with retained authority and native record access.
5. Fully OS-enforced immutable same-user files: stronger adversarial guarantee, but needs privilege/separate principal or platform-specific sealing unavailable in the current private-user model. Use cooperative immutability and disclose same-principal limitation.

## Consequences

Storage can accumulate; automatic GC is deferred. Busy/uncertain require explicit retry or reconciliation. Parent activation architecture remains authoritative; staging success proves neither selection nor readiness. Native source/target ownership checks and actual filesystem tests are mandatory.

Windows publication closes staging descendants before directory rename, retains the lease/verified parent and dedicated rename handle, then reopens and verifies the published closure before authority creation. Failure after publication remains uncertain and never changes selection. Target sharing-mode fixtures are mandatory.

Selection reads have a 100-ms maximum caller-shortenable monotonic deadline and share two bounded filesystem workers without a queue. The private ProfileRecordRead/read_record_retained seam is naming-coordinated with the N04 bridge owner but unimplemented and subject to serialized integration review. Cancellation does not free live OS resources; close/invalidation and late results cannot advance launch. Blocked-read heartbeat, deadline, quota retention/recovery and profile-generation controls are required before adoption.

The same worker-only adoption boundary covers staging bootstrap acquisition/release, directory revalidation and launch-descriptor CAS. Proposed retained lease/read/write bridge methods reuse N03 native semantics rather than invoking its JS facade. Held leases and attempted CAS revisions survive cancellation until actual cleanup; a late published descriptor never triggers a cancelled launch. These shared-file additions remain serialized integration work.
