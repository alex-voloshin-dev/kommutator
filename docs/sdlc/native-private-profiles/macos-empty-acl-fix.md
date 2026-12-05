# Darwin absent ACL correction

Observed on Darwin 24.6.0 / ARM64 / Node 26.13.0 at source `8f82a25`, native run [47469421784](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47469421784). The selected raw observations are in `macos-acl-evidence.json`; the full log remains in permanent task state.

The empty temporary leaf and root returned a null ACL with errno 2 (ENOENT). Independently, `fstatx_np` succeeded and `filesec_query_property(FILESEC_ACL)` succeeded with presence zero. Explicit allow and deny leaves returned valid ACLs and successful FIRST_ENTRY with tags 1 and 2. The home ancestor returned a deny entry. Errno after a successful call is recorded evidence, not an error result.

The correction requires ENOENT plus successful independent absence metadata on the same held descriptor. Initialization, stat or property-query failure and any present ACL remain refusal. It does not admit default ACLs or deny ACLs. Existing actual Darwin controls cover empty/allow/deny paths; added one-shot query fault controls verify refusal and subsequent recovery without leaked query state.

Windows checkout evidence now proves 99 LF bytes equal tracked and generated content, with native foundation 16/16 and profiles 23/23 passing. Linux retains 22/23 with default-home refusal; macOS retains the failed 1/24 run as evidence. This correction has not yet received target execution or independent source review; no supported-platform qualification is claimed.
