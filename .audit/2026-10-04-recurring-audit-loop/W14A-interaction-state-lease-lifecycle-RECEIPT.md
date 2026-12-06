# W14-A receipt — interaction-state · authoring-lease lifecycle (adjacent to #229)

- Date: 2026-10-05 01:0x–01:2x local (cycle W14-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `src/annotated-text-authoring-stream.ts` +
  `public/workbench-client.mjs` + lease lifecycle tests. #229's core claim (leases never released)
  deliberately excluded, not restated.

## Claims → verdicts → dispositions

- **C1 (major) — capacity exhaustion feedback gap → CONFIRMED → FILED as #252.** Bootstrap's
  `retry` reason (`lease-budget-exhausted`) is discarded at `public/workbench-client.mjs:3375-3379`
  (generic backoff only; `result.reason` never read); no consumer in `public/` or the demo host
  references the reason vocabulary; no lease state on the client status surface; no release path.
  Checker (`ses_ef7a3e576ffewd20kHuNXtniRQ`, identity-verified) CONFIRMED with a consumer census.
- **C2 (minor) — same-nonce concurrent acquisition race → REFUTED.** Checker
  (`ses_ef7a3e583ffeOPe55zW8RLVkxl`, identity-verified) closed all three angles: `ensureLease`
  (`src/annotated-text-authoring-stream.ts:145-171`) is fully synchronous with no await between
  nonce check, count, and insert, under a driver contract mandating synchronous embedded
  single-writer semantics (`src/driver.ts:24-31`) — no interleaving point exists; additionally a
  UNIQUE index on `(stream_id, client_nonce_hash)` (`src/annotated-text-field.ts:885`, wired
  `src/ddl.ts:323`) makes duplicate same-nonce inserts fail closed.

## Rider observation (receipt-recorded, not filed)

The test fixture DDL omits the `(stream_id, client_nonce_hash)` unique index — the lifecycle tests
do not exercise the fail-closed constraint production has. Test-fidelity drift; worth folding into
whichever PR next touches the lease tests.

## Tickets

- **#252** — lease-capacity retry reason discarded; full-cap bootstrap shows only generic recovery.
  Dedup clean. Compounds with (but is distinct from) #229.

## Non-findings held by auditor (checker did not contest)

Expired leases recover capacity on later acquisition (`:157-165`, test `:82-103`); same nonce
reuses one lease (test `:44-60`).

## Re-audit trigger

After #252's fix (and #229's), re-walk the full-cap bootstrap journey with the capacity state
surfaced; if the driver contract ever allows async storage, re-open C2's race question.

## Coverage gaps

No browser session (visible recovery status, retry timing unverified); sequential tests only.
