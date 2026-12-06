# W12-A receipt — flow-consistency · invitation → acceptance → membership journey

- Date: 2026-10-04 23:49 – 2026-10-05 00:2x local (cycle W12-A)
- Coordinator: recurring-audit-loop (this session), workbench rotation, marked numbering W12-A
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w12` → flow-consistency (deterministic draw; the brief then gave
  Luna a prioritized candidate list — recorded honestly in the worker's SELECTION block as
  priority-order, not seeded choice). Target picked: invitation journey (priority 1, clean files);
  delete-history excluded (dirty at baseline), passkey not reached.

## Target

`src/auth/invitation.ts`, `src/auth/invitation-acceptance-authority.ts`, `src/auth/membership.ts`,
`src/auth/routes.ts`, `src/auth/entities.ts`. Lens: one intention ("add a member") across create →
deliver/list → accept/reject → membership outcome.

## Auditor outcome

Zero findings; three non-findings (create/accept authorization alignment; lifecycle state
consistency; role/capability vocabulary).

## Checker gate

- Dispatch: `cd /Users/server/Development/workbench && opencode run --model opencode-go/space-bunny-free --format json "$(cat /tmp/scope-audit-loop-recurring-audit-loop/wb-12/check-packet.md)"`
- Session: `ses_ef979b37effeZn2EdBxkPVtD1O` ("W12-A invitation journey verification", workbench project)
- Identity (export): providerID=`opencode-go`, model=`space-bunny-free`, cost=`0`, outcome=`succeeded` ✓
- Verdicts: **N1 NONFINDING-SUPPORTED · N2 UNVERIFIED · N3 REFUTED**

## What the checker found (wave's filings)

1. **Blocking — `createInvitation` throws on every call.** `createdAt: new Date()`
   (`invitation.ts:268`) fails `canonicalStringify` (`canonical-json.ts:32-39` classifies Date
   non-plain; `committed-log.ts:329` applies it to every batch payload). No Invitation row can ever
   be written; the journey is dead at creation. Executed evidence:
   `node --test test/invitation-security.test.mjs` → 12/19 fail (all creation-needing tests red,
   denial tests green); checker seeded rows by raw INSERT to test downstream. → **#247**
2. **Major authz — membership role mapping silently dropped for map fields.** `map()` declares
   `roles` (plural, `field.ts:263`); membership reads `descriptor.role` (singular,
   `membership.ts:306`) → `dbRoles` empty (`:135-137`) → runtime check drops `role IN (…)`
   (`:348-351`) → any role matches → `canBody` first-match (`:165-174`) decides capabilities by
   config key order. Checker's HTTP probe: viewer-invited user gets 200 on PATCH when editor is
   declared first; editor-invited gets 403 when viewer is first. Alias checks match any role.
   Coordinator re-confirmed both sides from source. → **#248**

N2 (lifecycle consistency) is UNVERIFIED solely because creation is dead — downstream lifecycle
cases could not be exercised end-to-end; checker used raw-INSERT seeding for partial coverage.

## Tickets

- **#247** — createInvitation always throws (canonical-stringify vs Date). Dedup sweep clean.
- **#248** — membership() descriptor.role vs map() roles; first-declared-role-wins authz. Dedup sweep clean.

## Checker value-add

Fourth consecutive wave where the checker out-produces the auditor via execution: it converted a
zero-finding audit into two confirmed defects, one of which invalidates the audit's own evidence base
(the auditor's "EXERCISED" cells for create-path rows rested on tests that fail at baseline).

## Coordinator notes

- My own `node --test test/invitation-security.test.mjs` run did not complete within ~6 min
  (stopped; process hung — consistent with, but not proof of, an open handle in the failing suite).
  Execution evidence cited above is the checker's run; the mechanism is independently confirmed from
  source at the cited lines.
- `timeout` is not available in this zsh; the Bash tool's own timeout parameter is the bound.

## Re-audit trigger

After #247's fix lands: re-audit the invitation journey end-to-end (creation restored, lifecycle
reachable); after #248's fix: re-check accept-path capabilities against declared role maps.

## Coverage gaps

No browser/email delivery surface; no live server beyond the checker's probe; lifecycle interleavings
under concurrency unexercised (blocked by #247).
