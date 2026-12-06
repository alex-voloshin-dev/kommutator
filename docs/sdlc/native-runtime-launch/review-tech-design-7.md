# Technical design review — round 7

Reviewed substantive design SHA-256: `c90508500b6ba3d452d202efd2e8d645ab090af61ce1450b5cf6eb1e548adc38`. After approval only readiness metadata changed to `proceed`.

Independent internal architecture review: **approve**, no findings. External technical review: **approve**, no findings. The handoff schema parsed successfully; the shared review-decision command returned **proceed** at iteration 7. The user explicitly extended this feature from six to eight rounds; round 8 was not needed.

The full design and three ADRs were checked against approved parent N05 and existing N03/N04 contracts. The final revision makes readSelection asynchronous with bounded native worker ownership, original deadlines, retained resources and terminal delivery checks. It also audits staging leases/validation and descriptor CAS: workers use retained native operations, never synchronous N03 JavaScript methods or N-API result construction. Publication evidence is preallocated and retained before mutation. Launch filesystem phases have single admission with no nested worker waits.

## Earlier findings and their resolution

| Rounds | Findings retained in history | Final resolution |
| --- | --- | --- |
| 1 | Undefined addon manifest trust, absent persisted manifest, outcome/retained quota gaps, blocking child reaper | Noncircular detached signature trust, reserved exact metadata, explicit outcome/resource contracts, bounded exact-PID reaping |
| 2–3 | Suspended child cancellation/completed resume failure, contradictory direct-addon test, missing error mapping | Explicit native launch states and cleanup ownership; distinct bootstrap/direct-addon controls; closed error mapping |
| 4 | Windows publication handle transition and competing reaper assumptions | Close/reopen/full verification around publication; qualified exclusive reaping route |
| 5 | First bootstrap Node launch could inherit preload environment | Fixed verified controller/argv, fresh environment/cwd/loader requirements, first-launch poisoned-environment controls |
| 6 | Synchronous selection read violated N03 adoption boundary | Bounded asynchronous retained-record bridge and complete N03 adoption audit |

Earlier approvals did not cover later discovered defects. Round 6 exhausted the then-authorized budget, so the design was marked escalated and remained uncommitted until the user granted two further rounds. All original review reports and external outputs are retained in private maintenance evidence; this final aggregate preserves their findings.

## Qualification boundary

This is a design approval, not runtime implementation or platform support. No code or target behavior tests ran for this documentation phase. Protected signing/distribution, pinned native SDK behavior, bootstrap poison controls, real worker cancellation/reaping, target file sharing and vendor integration remain explicit gates. N04 implementation/bridge must be independently qualified before N05 integration. Active services, protocol, schemas, hooks and installation configuration were not changed.
