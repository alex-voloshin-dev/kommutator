# ADR 003 — Explicit fresh initialization, no inferred migration

## Context

Absent native descriptor can mean a fresh directory or an existing POSIX installation.
Generating a new host in the latter would disconnect established identity from pending work.

## Decision

Separate existing and fresh open modes. Fresh initialization serializes on bootstrap, permits
only empty storage plus verified initialization lock leaves, then creates the immutable
descriptor if absent. Existing mode validates and preserves any N01 Ident-compatible host.
Legacy descriptor creation awaits an explicit stopped-writer/config-revision migration design.

## Alternatives considered

- Automatic adoption from a config filename is convenient but cannot prove stopped legacy
  writers and silently changes recovery/installation policy. Rejected.
- Accept an `existingHost` string from callers preserves the label but does not bind it to a
  verified config revision or prove migration safety. Rejected until migration contract exists.
- Initialize missing descriptors everywhere maximizes convenience but can mint a second scope
  after damage or copied state. Rejected in favor of explicit bounded refusal.

## Consequences

N03 can open a correctly migrated descriptor but cannot migrate active or legacy state.
Fresh tests exercise one stable scope/host; existing tests preserve unsuffixed legacy hosts.
No active installation is modified, and future setup must expose the separate migration gate.
