# W21-B receipt — contract-reality · snapshot declaration builders (zero-finding wave; claim refuted)

- Date: 2026-10-05 02:5x–03:2x local (cycle W21-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w21B` → contract-reality. Target: `src/snapshot.ts` `related`/`user`
  declaration builders vs runtime requirements (`src/snapshot-projection.ts`, ADR-0006).

## Claims → verdicts → dispositions

- **F1 optional-via signature mismatch → REFUTED.** The public types package (`index.d.ts:1803-1804`
  — what `package.json` points to) declares `related`/`user` with **required** `via`; only the
  internal `src/snapshot.ts` signature is optional, and its runtime path fails closed anyway
  (`isSnapshotFieldHandle`/`refOf`). `snapshot-projection.ts:165-171` is runtime forged-node
  validation, not compile-time enforcement. The public contract is accurate. Checker
  `ses_ef78a80baffeEhEmS7Ul2ZQGoh` (identity-verified).

## Auditor note retained

The internal signature's optional `via` could still mislead internal callers, but the public
contract — the contract-reality lens — is truthful. Recorded, not filed.

## Tickets

None.

## Re-audit trigger

If the public `.d.ts` ever inherits the internal optional signature, or the builders' runtime paths
change their fail-closed behavior.

## Coverage gaps

No compile-time fixture or runtime omitted-via invocation executed (declared); refutation is
type-surface + code-path analysis.
