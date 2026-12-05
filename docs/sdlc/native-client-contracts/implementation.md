# Native client contract reservation — N01

Scope: reviewed candidate contracts before native handlers, not native runtime support.
Approved requirements/design/plan are tracked in PR 59 (plan 891f9b5). This increment leaves
active runtime 4 / daemon schema 6 / hub schema 8, Vendor, Methods, IpcHello and production imports unchanged.
A separate experimental-native package subpath provides strict candidate schemas,
canonical challenge serialization, bounds and nonsecret errors. DESIGN §19 and PROTOCOL
record environment/activation/reconnect/shared-source recovery and staged compatibility.

Encoding decisions made explicit here: lowercase UUID/hex encodings, positive safe-integer
catalog revisions/epochs, exact opaque birth, and compact ordered JSON UTF-8 challenge input
including source revision. Expiry remains server monotonic state, never a client timestamp.
The helper does not authenticate; handlers must enforce native peer/catalog/time/one-shot/
constant-time checks. No credential key schema is public and no new method is dispatched.

Tests cover active legacy hello corpus and new-branch rejection, strict mixed-authority
rejection, canonical bytes/order and bound-field sensitivity, invalid encodings/limits,
source-owner separation, public shared-label invariants and legacy Session parsing. Real
hub result interoperability, OS security, migration and vendor acceptance remain later gates.
No services, configurations, production queues, schema versions or release version changed.

Verification results will be recorded after ordered build/typecheck/test. Parent owns
independent review, QA and full release qualification; this report does not claim them.


The approved design lists minimum activation/retry persistence facts but does not specify
all persisted clock/reboot or journal encodings. This increment records their required
behavior and reserved reconnect constants; N06/N07 must define exact storage schemas and
transition tests before activating those handlers. It does not invent an executable
migration state machine or claim those later implementation tasks complete.

## Executed checks

- Frozen dependency installation completed in this isolated worktree.
- Initial build passed; initial typecheck caught use of `.regex` on the existing piped
  `Ident` schema. Replaced it with `.refine`; ordered build and typecheck then passed.
- Ordered workspace tests: protocol 48/48 (seven new), hub 276/276 and agentd 359/359 passed.
  CLI finished 400/408: eight existing activity-cwd fixture cases failed while establishing
  SessionStart, with preserved `ipc-hello` timeout traces around 100–110 ms. Hub upsert replies
  in those traces were approximately 0.5–1.2 ms; the delayed IPC phase is not explained.
- One focused sequential repeat of that same CLI file passed 16/16. It does not explain
  the original failure or make the full gate green. Adding a tsup entry can alter bundle
  layout, so unchanged production source alone is not proof of no timing contribution.
- `git diff --check` passed. No timeout, assertion, hook timer or production handler changed.
- Packaging, independent review, QA and hosted qualification remain parent-owned and pending.

Private logs are under `~/.local/state/kommutator-maintenance/dec04-native-clients/`:
`contracts-build*.log`, `contracts-typecheck*.log`, `contracts-test.log`, and
`contracts-cwd-focused.log`. No diagnostic production probes or service changes were made.

A bounded baseline control ran the same 16 CLI tests in the separate native-foundation
worktree (HEAD `971c02f74f8bd600da33f9bfc624e33d850bf7d8`). Its protocol/agentd/CLI tracked
sources had no diff from base `9711c9460fe6af8f6888cfeaaa34d6e9a381a837`; test/hooks source
hashes matched the candidate. Its previously built dist was retained, with distinct protocol
and CLI artifact hashes. Both worktrees resolved workspace links and `.pnpm` directories
inside their own trees; no mutable dependencies/dist were shared or rebuilt for this control.
Pinned Node 26.13.0 baseline focused run passed 16/16. Candidate focused pass and baseline
focused pass do not establish the cause of the eight original integrated candidate failures.
The private control log is `contracts-cwd-baseline.log`.


## First review correction — persisted versus fresh host identity

Correctness review found that the first descriptor schema incorrectly required every
persisted host to match fresh initialization's random-suffix grammar. That would reject
valid migrated POSIX identities such as `wsl-workstation`, contrary to the preservation
contract. The descriptor now uses existing `Ident`; separate `FreshNativeHostId` validates
only newly generated identities. Tests prove unchanged legacy host preservation and fresh
prefix/suffix bounds. Neither schema performs host reassignment; real conflicts still need
explicit operator recovery. The original finding is retained rather than described as an
implemented runtime failure: this candidate entrypoint was not active.

After the host-schema correction, ordered workspace build and typecheck passed, followed
by protocol tests 49/49. The earlier integrated CLI failures remain unresolved; no broad
local retry was performed. Review-round logs use the `contracts-*-review2.log` prefix.
