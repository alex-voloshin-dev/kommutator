# Research and design review

Decision: proceed. Internal skeptical review approved both research and design,
with no findings. External technical review approved the design. External research
round 1 requested stable feedback attribution, explicit policy scope beyond the
reported -32602 case, reason-precedence qualification and a released-versus-pending
contract distinction. These findings were accepted and corrected. External research
round 2 approved without findings; both artifacts validate through handoff-load.

The recommendation is a narrow local historical-address exception, not a generic
malformed-record override. Preserve every non-address validation and recovery gate.
No remote row contents or prior outcomes are verified, and implementing the design
does not authorize production disposition. Independent code review and QA remain
required after baseline reproduction and implementation.
