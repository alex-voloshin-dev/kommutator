# SDK snapshot — review round 1

Independent review requested a capture-bound correction; external review approved without
findings (`native-memory-sdk-external.log`). Other probe, error, deadline, shell and
environment boundaries were approved. No target run was performed on this candidate.

The synchronous command runner previously truncated decoded strings by UTF-16 character
count. Non-ASCII output or replacement characters from invalid UTF-8 could exceed the
promised retained UTF-8 byte limit. It now captures raw buffers, limits raw input, decodes
and re-encodes, then trims at a valid UTF-8 boundary. Any output truncation or expansion
beyond the byte budget makes the command fail with `CAPTURE_LIMIT` unless an earlier
spawn/overflow/deadline error already explains the failure.

Controls cover actual multibyte stdout/stderr overflow, invalid-byte output, and partial
UTF-8 boundaries. Local synchronous correction tests passed **19/19**, zero skips; syntax and
diff checks passed. No assertions, SDK settings or runtime policies were weakened. Source
awaits independent QA verification before any target observation.

The analogous asynchronous-stage discrepancy was reported and included at the parent's
request. Stage stdout/stderr now use fixed bounded raw buffers and decode once through the
same checked helper. This preserves valid multibyte characters spanning stream chunks;
raw overflow and decoded expansion both reject success. Deadline/report gates are unchanged.
Additional controls deterministically split valid UTF-8 into one-byte chunks and exercise
actual invalid-byte stdout/stderr expansion from successful child processes. Final combined
controls passed **21/21**, zero skips; syntax and diff checks passed. Source is frozen for
independent review/QA verification; no push or target execution occurred.
