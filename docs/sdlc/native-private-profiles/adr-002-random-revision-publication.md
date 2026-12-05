# ADR 002 — Random revisions and explicit uncertain publication

## Context

CAS must reject stale writes even when payload A changes to B and then back to A. Native
replacement/flush can fail after some namespace effects, and crash durability differs by OS.

## Decision

Store bounded payloads in a versioned binary envelope with a fresh random 128-bit revision.
Serialize cooperating reads and mutations through one private persistent writer lease.
Use atomic publication, exclusive native rename for create-if-absent, platform flushes and
postchecks. Any ambiguous failure after invoking publication returns the attempted revision
with `uncertain`; never retry. A documented destination-exists/no-effect outcome is conflict.

## Alternatives considered

- Content hashes identify unchanged content cheaply but accept A→B→A stale writers.
- Hash of inode/file ID plus content distinguishes most replacements, but inode reuse and
  in-place edits can recreate the old token. Not an adequate revision protocol.
- An embedded per-record counter can increment within the same envelope and writer section;
  it needs no extra transaction. It provides deterministic ordering until bounded-counter
  overflow, which must refuse writes. Recreating/restoring a record can reuse an old token;
  adding an incarnation random value solves recreation but approaches the chosen token's
  complexity. Random revisions avoid counter overflow and normally distinguish recreated
  records without claiming to detect an exact restored old envelope. Neither design alone
  detects full-profile rollback; ordering is not required by this byte-storage interface.
- SQLite would provide transactions/counters but broadens the dormant foundation into a
  datastore, adds driver/backup contracts and does not replace secure filesystem setup.
- Treat every OS error as not-committed: easy to use, unsafe after partial Windows replacement
  or failed post-rename flush. Explicit uncertainty preserves the actual knowledge boundary.
- `linkat` plus temp unlink offers portable no-replace creation but exposes a two-link record
  and a crash can retain that state. Recovering it safely would need additional provenance
  and recovery policy. Exclusive rename is available on selected native targets and preserves
  strict single-link checks, at the cost of refusing unsupported primitive/filesystem pairs.
- Lock-free readers are faster and could accept opened old generations with zero links, but
  require broader validation rules and careful publication-state distinction. Nonblocking
  reader serialization is simpler at this low-volume dormant boundary and explicitly returns
  busy; future performance changes require their own measured design and native fixtures.

## Consequences

Tokens are probabilistically unique, not rollback-resistant. Envelope is internal storage;
the descriptor payload remains exact N01 schema. Higher layers retain operation identity and
own reconciliation. Temp evidence can accumulate; there is no automatic cleanup API.
