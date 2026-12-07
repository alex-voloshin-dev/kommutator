# P02 recovery-contract review, round 2

Verdict: **changes**. The revised DESIGN §19 amendment resolved the round-1
findings, but the independent skeptic and external technical lens found new
recovery gaps. Both reviews were read-only; the external lens returned exit 1
(`changes`).

| Severity | Verified gap | Required correction |
| --- | --- | --- |
| Major | Cancellation or deadline after stage rename submission was not classified explicitly. | Retain the original uncertain stage ID/digest even if native work later finishes; suppress late image success. |
| Major | The launch descriptor uses a random key, while a direct post-CAS `not-created` or failed JS settlement can leave that key unknown to N06 after restart. N03 has no enumeration API. | Positively persist a canonical attempt ID in N06's activation journal before N05 CAS and pass it as correlation, not authority. An uncertain journal blocks launch. Retain the attempt after CAS and use snapshot observation for proven no-child results. |
| Minor | N03 create-if-absent `conflict` had no `LaunchResult` mapping. | Map proven prepublication conflict to fixed no-child `descriptor-conflict`, never to `busy` or automatic retry. |
| Minor | Final stage settlement did not recheck deadline, cancellation and live generation. | Gate the stage result at JS delivery; after publication submission retain uncertainty rather than deliver late image success. |

The attempt-correlation gap also exists in the approved N05 tech design. It must
be amended with DESIGN §19 before P02 can proceed. No wire, executable schema,
runtime-contract or active-service change is implied by this document review.
