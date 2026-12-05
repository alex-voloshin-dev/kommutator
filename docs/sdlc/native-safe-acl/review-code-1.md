# Safe ACL source review and race-control correction

Reviewed source: `221cdd1`. Parent reported security approval and external approval with no findings (`safe-acl-external.log`). Independent correctness review found one major test defect: the global one-shot `acl-default-read` pause could be consumed by an earlier accepted ancestor, while the test mutated a later fixture directory. This did not reliably exercise a size/read race on the same object. The first review findings remain preserved; the approvals did not waive this defect.

A bounded baseline on the original source added an earlier default ACL inside an owned disposable chain, paused globally, grew the later fixture ACL and observed `opened`, proving the mis-target. Raw evidence is retained as `n03-round2/acl-race-old-control.log`. No host ancestor ACL was modified.

The correction binds a test-only pause to native-checked device/inode identity. The native test helper opens the selected owned directory without following links, captures its identity and closes the setup handle. At the intended size/read boundary, the held query descriptor must match that identity before consuming the pause. The pause output includes its matched identity. Production policy and acquisition logic are unchanged; no new hook is exported in the ordinary addon.

The revised fixture contains an earlier owned default ACL and preserves the unbound control as a behavioral contrast. It then restores the later ACL, binds the pause, verifies the matched identity, grows exactly that directory's ACL and requires refusal without retry or profile-file creation. This correction awaits independent verification before any target push.
