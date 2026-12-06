# N05 selection-parser integration candidate

Status: dependent source candidate on N04 and the retained-read primitive. No public
`readSelection`, native runtime launch, installation, release, or production activation.

## Integrated scope

The reviewed standalone C++ parser and advisory TypeScript decoder now share one
dependent branch with the addon-private 4 KiB retained `runtime/selected` reader.
The native-foundation CI matrix builds a standalone parser executable and runs the
shared native/TypeScript corpus plus the TypeScript codec tests on Windows x64,
macOS ARM64, and Linux x64. The parser is still separate from the retained worker;
this is a cross-platform validation gate, not the production completion path.

The existing N03 profile validator accepts canonical RFC-variant UUIDs plus the exact
nil and all-`f` profile UUIDs. An external review found that both selection parsers
initially rejected those two valid profile IDs. Both now use the N03-compatible
profile rule for the expected and record `profileId` only. `activationEpoch` keeps
the stricter UUID rule. The parity corpus exercises both exceptions, rejects them
as epochs, and rejects uppercase forms.

## Checks and review

- Node 26.13.0, pnpm 12.18.0; frozen install passed.
- Final ordered workspace build, typecheck, and tests passed: protocol 53/53,
  hub 304/304, agentd 359/359, CLI 416/416 (1,132 total).
- The first workspace test attempt failed in an unchanged hub migration case:
  303/304 passed, one exceeded its existing 5-second timeout. Later packages did
  not run in that attempt. The successful final attempt does not explain it.
- Native facade build and no-emit check passed. The safe standalone parser and
  TypeScript tests passed 7/7 on Linux. Native profile fault/denial/saturation
  fixtures were intentionally not run locally.
- Independent correctness/security review and QA approved the scoped integration.
  External review approved with a verified minor profile-UUID mismatch, which was
  fixed and re-reviewed. A second external review returned `changes` because the
  standalone driver result splitter did not handle Windows CRLF. A direct CRLF
  regression test reproduced the parsing difference; the splitter now accepts LF
  and CRLF, and the safe focused suite passed. A third external review of the
  corrected integrated diff approved with no findings. The original external
  findings are retained here; target Windows CI must verify actual driver output.

At exact source head `734b1751fff3a9323d4485ba7e7175959dae5dca`, all ten push/PR
checks passed, including native Windows/macOS/Linux jobs, Linux release checks,
and secret scans. Windows PR job `146267551759` explicitly ran the standalone
parser/TypeScript parity corpus and the CRLF regression; macOS PR job
`146267551739` ran the same parser tests. This qualifies the dormant parser
integration on those hosted runners but does not explain the first local hub
timeout or prove production read scheduling.

The production gate still
requires the bounded two-worker scheduler, per-profile/process credits, retained
completion ownership after timeout/close, worker-side parse and profile match,
launch reread, target memory/teardown checks, and real vendor sessions.
