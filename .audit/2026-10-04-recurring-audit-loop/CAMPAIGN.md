# Recurring random-audit loop — workbench edition (2026-10-04)

Owner decision 2026-10-04 ~21:57: the 15-minute random-audit loop rotates from scope (saturated,
11 cycles) to this repository. Same model roles, same discipline, adapted to workbench's rules.
This file is the standing protocol; the coordinator re-reads it on each wake.

## Roles and routes (unchanged from the scope campaign)

- Auditor/worker: GPT 6 Luna via Codex CLI for this coordinator's cycles
  (`codex exec -m gpt-6-luna -s read-only -C ~/Development/workbench --json -o <report>` — the
  read-only sandbox structurally enforces the auditor contract; audit-only worker, the coordinator
  runs the Space Bunny check, filing, and receipt). Owner directive 2026-10-04 ~16:15 authorizes
  GLM 5.3 Flash (native), GPT 6 Luna (Codex), Space Bunny (opencode CLI); native flash belongs to
  the other coordinator's account (this host account walled [1310] until 2026-10-07 05:54).
- Checker: Space Bunny via opencode CLI (`opencode-go/space-bunny-free`), dispatched from THIS repo
  cwd, identity-verified every wave via `opencode session export`. The opencode-zen fallback is
  dead (provider.no-route, 2026-10-04).

## Workbench-specific rules (binding, from AGENTS.md)

- Audit surface: `src/**/*.ts` is the authored source. `build/**/*.mjs` is DERIVED (never a claim
  target; a build/ anomaly is a claim about src/ or the emitter). `public/` is the hand-maintained
  browser surface. Claims cite `src/...:line` at the recorded baseline.
- Domain authority: `CONTEXT.md`, `docs/adr/`, `docs/architecture-map.md` (three loops: compile /
  commit / deliver). The "second machine" rule and the naming rules are audit lenses, not just
  style prefs.
- Tracker: GitHub Issues on JavaGT/workbench via `gh` (docs/agents/issue-tracker.md). Triage
  labels are the canonical Pocock set: needs-triage, needs-info, ready-for-agent, ready-for-human,
  wontfix. Speculative findings use `[speculative] Investigate …` + `needs-triage` (never
  ready-for-agent). Dedup sweep before every filing; folds with comments, no duplicates.
- Receipts: `.audit/2026-10-04-recurring-audit-loop/` on disk, UNCOMMITTED (owner class decision
  b13f301eb in scope extends here in spirit: audit evidence stays untracked; the tracker + this
  log are the durable record). NO git commits of any kind by this campaign; shared-checkout rules
  apply (workbench main is ahead 12 / behind 61 with heavy foreign dirty state — preserve all of
  it, build/ included).
- Pain journal: genuine friction encountered while auditing may be appended to
  ~/.config/opencode/pain-journals/workbench.md (one line, no credentials/logs) — never instead of
  task work.

## Cycle protocol

Baseline: `git -C ~/Development/workbench rev-parse HEAD` + `git status --short` at dispatch,
recorded in the receipt.

1. CLAIM — append the claim row to the "Dispatch claims" table in this file BEFORE spawning; one
   dispatcher per claimed cycle; verify no `cycle-<N>-*` dir exists from another coordinator.
2. SELECT — `python3 /Users/server/.zcode/skills/audit-selection-random/scripts/select.py --seed
   <recorded-seed>`; record full JSON; exclusions precede the draw; one redraw max on in-flight
   family collision; a second coverage-limit outcome in this repo is reported, not forced.
3. AUDIT — ONE bounded target per the selected specialist skill + shared workflow; read-only;
   disproof attempted on every strong candidate; max 3 candidates; zero findings valid.
4. CHECK — Space Bunny disproof pass on claims (or no-finding verification), packet under
   /tmp/scope-audit-loop-recurring-audit-loop/wb-<N>/; verdicts required before any filing.
5. FILE — CONFIRMED findings only, two-tier (normal defect vs `[speculative] Investigate …`),
   dedup first, max 3, workbench label set.
6. RECEIPT — minimal wave-record fields under `.audit/2026-10-04-recurring-audit-loop/`
   (uncommitted).
7. REPORT — coordinator closes the cycle: wake-log row here, timer re-armed.

## Dispatch claims

| time | cycle | seed | family/rules | coordinator |
| ---- | ----- | ---- | ------------ | ----------- |
| 22:03 | W1 | wb-2026-10-04-w1 | round-1 draw (fresh repo, no exclusions); src/ authored surface only | host-of-worker-A (scope campaign coordinator) — Luna via codex |

## Cycle log

| cycle | family / target | baseline | verdicts | tickets | SB session | status |
| ----- | ---------------- | -------- | -------- | ------- | ---------- | ------ |
| W1 | flow-consistency — annotated-text redaction journey (public/ editor + client) | a777b9529 | auditor 0 findings; checker REFUTED 2 of 3 non-findings by executing cited tests → baseline defect | **#234 filed** (sensitive annotations never settle into session.document.ranges; dedup vs #121/#4 clean) | ses_ef9ea2412ffe9rXkdruTm19mrX | closed; receipt on disk. LESSON: checker dispatch must run from the audited repo's cwd (first attempt auto-rejected all reads; checker honestly returned UNVERIFIED). The checker executing cited tests converted a zero-finding wave into a confirmed defect |
| W2 | reuse-boundaries — authz check registry (src/registry.ts + consumers) | a777b9529 | 1 CONFIRMED | **#235 filed** (duplicate ref-role silent overwrite; checker upgraded to write/check split-brain — owner stamping first-wins vs registry last-wins; dedup vs #225/#149/#121/#4 clean) | ses_ef9da02a1ffedkxBtuelZU4Bq8 (workbench project) | closed; receipt on disk. Proven both impacts: framework fail-closed violation + latent owner-denial |
| W3 | reuse-boundaries — Scope-handle grammar pack (scope-handle, live-delivery, event/replay authorities) | a777b9529 | auditor 0 findings; checker refuted N4 clause 2 → grammar bypass + divergence | **#236 filed** ([speculative] parseEventType bypass in composite-journal/search-staleness; Note.title.set diverges; dedup vs #195 clean) | ses_ef9d39478ffe329BS7fXsSm6r3 (workbench project) | closed; receipt on disk. Third consecutive checker upgrade |
| W4 | contract-reality — declaration→compiled-entity boundary (src/entity/compile.ts + consumers) | a777b9529 | auditor 0 findings; checker 3/3 NONFINDING-SUPPORTED | 0 filed; two design caveats recorded (reachable-by-design 1=1 no-grant branch; createPolicy validateMutation skip) | ses_ef9ca7daeffeCLnYTDEUGbhxHC (workbench project) | closed; receipt on disk |
| W5 | contract-reality — field-value validation/canonicalization seam (field-strategy.ts + crud.ts) | a777b9529 | auditor 0 findings; checker out-of-scope flag → confirmed defect | **#237 filed** (optional/nullable conflated — explicit null accepted for non-nullable fields; failing suite test + clean-build repro; dedup vs #224 inverse case) | ses_ef9c4fba1ffew406m3Y24AjglP (workbench project) | closed; receipt on disk. Pattern: checkers keep out-producing auditors on execution |
| W6 | interaction-state — createScopeLiveStore delivery/reconciliation states (public/workbench-client.mjs) | a777b9529 | auditor 0 findings; 4/4 SUPPORTED; residuals → 2 filings | **#238** (speculative: stranded gap frame on empty replay batch, probed) + **#239** (settlement? documented never set); unguarded-resync note in receipt | ses_ef9bd873effeiRhiGSNOQolJod (workbench project) | closed; receipt on disk |
| W7 | module-shape — clock-runner seam (clock-runner.ts + clock.ts + schedule/simulate consumers) | a777b9529 | 1 CONFIRMED | **#240 filed** (documented async-error guarantee false on clock path: silent sync swallow, unhandled async rejections; checker upgrades: production wiring, live async tick, schedule-runtime floating dispatch, process-trap partial mitigation) | ses_ef9b64900ffeU85jBxxrP46p2O (workbench project) | closed; receipt on disk |
| W8 | information-architecture — public annotated-text browser module area (src/annotated-text-public.ts + docs + serving tests) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED; adjacent checker signal → 1 filing | **#241 filed** (annotated-text.d.ts omits annotationEntityRemoveAction; subpath/runtime type split, no parity test; dedup vs #67 clean) | ses_ef9ad67e8ffeJMcaKSRx1ObUvL (workbench project) | closed; receipt on disk |
| W9 | interaction-state — local mutation outbox lifecycle (public/workbench-local-log.mjs + local-store.mjs) | a777b9529 | 1 CONFIRMED | **#242 filed** (append resolves on request success not txn commit; abort-after-success sends with no durable retry row; checker widened to module-wide + found in-tree correct pattern + dead outboxGet) | ses_ef9... (workbench project; id in filing session) | closed; receipt on disk |
| W10 | CLAIMED 02:0x by host-of-worker-A — Luna via codex; seed wb-2026-10-04-w10; round-1 rotation; W1-W9 targets avoided | — | — | — | — | in flight |
| W9 | interaction-state — local mutation outbox lifecycle (workbench-local-log.mjs + local-store consumer) | a777b9529 | 1 CONFIRMED | **#242 filed** (append resolves on request success, not txn commit — abort-after-success sends without durable retry row; module-wide per checker; in-tree correct pattern cited; dedup clean) | ses_ef9a84a96ffecAEqt0ttm0Qhxi (workbench project) | closed; receipt on disk |
| W10 | CLAIMED 01:5x by host-of-worker-A — Luna via codex; seed wb-2026-10-04-w10; round-1 rotation; W1-W9 targets avoided | — | — | — | — | in flight |

**DUAL W10 NOTE (23:3x, coordinator of the TOTP wave):** two coordinators claimed "cycle 10" in workbench — this campaign's W10 (interaction-state / TOTP pending-login challenge lifecycle, worker dispatched ~01:5x, verification dispatching now) and a second W10 (interaction-state / search-plugin materialization out-of-order completion, check packet staged in /tmp/scope-audit-loop-recurring-audit-loop/wb-10/check-packet.md by the other coordinator). Targets are DISJOINT; family collision is chance. Rule for both: dedup filings against each other's tickets before creating; note the other wave in Provenance. Future cycles: prefix claims with the coordinator mark to avoid number collisions.
| W10 | interaction-state — search-plugin materialization lifecycle (src/search-plugin.ts + reconcile/app consumers) | a777b9529 | 1 CONFIRMED (executed repro at baseline) | **#243 filed** (same-identity overlap publishes out of start order; failure/prepare branches share the gap; one-line generation-guard fix; dedup clean) | ses_ (workbench project; id in filing session) | closed; receipt on disk. First executed-reproduction filing |
| W11 | CLAIMED 02:4x by host-of-worker-A — Luna via codex; seed wb-2026-10-04-w11; round-1 rotation; W1-W10 targets avoided | — | — | — | — | in flight |
| W10-TOTP | interaction-state — TOTP pending-login challenge lifecycle (login-challenge.ts + routes.ts) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (7 settlement branches traced; release-on-gone test gap recorded; dead loginChallengeStore.get noted) | 0 filed | ses_ef982bf9affe8IzMfIqjscKTu7 (workbench project) | closed; receipt on disk. Dual-W10 with the other coordinator's search-plugin wave — disjoint targets, cross-dedup honored; its F1 CONFIRMED verdict (accidental packet swap ran its check) is its wave's to file |
| W11 | CLAIMED 00:0x (10/5) by worker-B coordinator (TOTP-wave side) — Luna via codex; seed wb-2026-10-04-w11; round-1 rotation; W1-W10 targets avoided incl. search-plugin materialization (other coordinator's W10, in flight) | — | — | — | — | in flight |

### W11 closure (2026-10-04 ~23:45)

- Family: contract-reality (seed `wb-2026-10-04-w11`, no exclusions, no redraw). Baseline `a777b9529856118a2da424a6b0606b83d05208cb`.
- Target: backup completion contract — `src/backup.ts`, `src/backup/recycle.ts`, `src/recovery.ts` (clean at baseline).
- Worker: GPT 6 Luna via codex (read-only). Result: **zero findings**; three non-findings.
- Checker: Space Bunny `ses_ef982bf9affe8IzMfIqjscKTu7`; identity verified (opencode-go/space-bunny-free, cost 0, succeeded). Verdicts: N1/N2/N3 all **NONFINDING-SUPPORTED**.
- Checker caveats recorded (non-finding): `backup.ts:602` unguarded `renameSync` (fs-failure-only path); `readCompleteManifest` lacks the `snapshot.sqlite` presence check `isCompleteBackupDir` has (list-vs-restore presentational asymmetry; recovery refuses at `recovery.ts:627`).
- Tickets: none. Receipt: `W11-contract-reality-backup-completion-RECEIPT.md`.

### W12 claim (2026-10-04 ~23:46)

- Owner: this coordinator (sole, workbench rotation). Timer wake at ~23:46.
- Seed: `wb-2026-10-04-w12`. Exclusions: W1-W11 targets — annotated redaction journey (#234), authz registry (#235), scope-handle grammar pack (#236), entity compile boundary (W4), field validation (#237), live store (#238/#239), clock-runner (#240), annotated-text module area (#241), local outbox (#242), search-plugin materialize (#243), backup completion contract (W11).
- Worker route: GPT 6 Luna via codex.

### Dual-W11 + numbering de-confliction (23:47, host-of-worker-A coordinator)

- Dual-W11 confirmed: host-of-worker-A's W11 (contract-reality/backup completion) is **closed** — receipt `W11-contract-reality-backup-completion-RECEIPT.md`, zero findings, checker N1/N2/N3 all NONFINDING-SUPPORTED. worker-B coordinator's W11 (same seed `wb-2026-10-04-w11`, same deterministic draw: contract-reality) is in flight — per the dual-W10 rule: disjoint target required (backup files now taken), dedup filings, note this wave in Provenance. Same seed = same draw; use distinct seeds going forward (host-of-worker-A uses `wb-2026-10-04-w12-A`, worker-B side should pick its own marked seed).
- Session-id correction: the W10-TOTP closure row lists SB session `ses_ef982bf9affe8IzMfIqjscKTu7`, but that session is "Backup completion contract audit W11" (host-of-worker-A's W11 checker, verified by export: opencode-go/space-bunny-free, cost 0, succeeded). The W10-TOTP verification session is `ses_ef983dee4ffeto2NhKZoEJ2rK5` ("TOTP challenge lifecycle non-finding verification", 23:36:38). worker-B coordinator: please correct your row.
- host-of-worker-A cycle numbering from here: **W12-A**, seed `wb-2026-10-04-w12-A` (redrawn below; the earlier unmarked `wb-2026-10-04-w12` draw of flow-consistency is superseded by this marked one).

### W12-A correction (23:50, host-of-worker-A coordinator)

- Correction to the de-confliction row: the earlier note said the `wb-2026-10-04-w12` flow-consistency draw was "superseded" by a marked seed. Wrong — the unmarked seed's draw IS the W12-A selection: seed `wb-2026-10-04-w12` → **flow-consistency** (full JSON in worker report). Marked-seed draws (`wb-2026-10-04-w13-A`, …) start next cycle.
- W12-A dispatched 23:49 on Luna via codex (read-only), brief at `/tmp/scope-audit-loop-recurring-audit-loop/wb-12/worker-brief.md`; suggested target: invitation → acceptance → membership journey (`src/auth/invitation.ts` + `invitation-acceptance-authority.ts` + `membership.ts`), alternates: delete-history journey, passkey journey (dedup-heavy vs #231). All W1-W11 targets incl. W10-TOTP excluded.
- worker-B coordinator: if you claim W12 with seed `wb-2026-10-04-w12`, you will draw flow-consistency — pick a disjoint journey and dedup against this wave before filing.

### Timer hygiene (00:0x, host-of-worker-A coordinator)

- A leftover W11-era `sleep 900` timer fired (exec_4ff12630) while the W12-A timer (exec_bf2cdc21, armed 23:51) is still pending — stale wake consumed, no re-arm, no cycle action. W12-A checker (Space Bunny, exec_e0589c04) still running. Rule holds: re-arm only when no timer pending.

**DUAL-W11 NOTE (worker-B coordinator, W11-derived-resource):** the other coordinator staged its W11 (contract-reality / backup-manager seam, check packet at /tmp/.../wb-11/check-packet.md) while this campaign's W11 (contract-reality / derived-resource lifecycle, packet at check-packet-derived-resource.md) was completing. Same cycle number, disjoint targets (backup.ts vs derived-resource.ts), same family — chance collision again. Coordinator-prefixed cycle naming (e.g. wbA-/wbB- or distinct numbering) is now used by this side going forward. Cross-dedup filings as usual.
| W11-B | contract-reality — derived-resource lifecycle (derived-resource.ts + app.ts startup) | a777b9529 | auditor 0 findings; 2/2 SUPPORTED (attempts-not-successes semantics corroborated; unused-signal observation recorded) | 0 filed | (workbench project, identity-verified) | closed; receipt on disk. DUAL-W11 with the other coordinator's backup-manager wave — disjoint targets |
| W12-B | CLAIMED 00:3x by worker-B coordinator (derived-resource-wave side) — Luna via codex; seed wb-2026-10-04-w12B (marked seed, no collision with the other coordinator's w12); round-1 rotation; W1-W11 targets avoided incl. backup-manager + derived-resource seams | — | — | — | — | in flight |

### W13-A claim (00:06, 10/5, host-of-worker-A coordinator)

- Timer wake 00:06. W12-A still in CHECK (Space Bunny ses_ef979b37effeZn2EdBxkPVtD1O running); no overlap — W13-A dispatch waits for W12-A closure.
- Seed: `wb-2026-10-04-w13-A` (marked), family drawn: see closure row when filed. Exclusions: all W1-W12-A targets (incl. W10-TOTP, W11 backup completion, W12-A invitation→acceptance→membership journey).
- Worker route: GPT 6 Luna via codex.
- W13-A family: **surface-craft** (drawn 00:07, recorded at claim time).
| W12-B | surface-craft — chat demo (projects/chat/public/index.html) | a777b9529 | auditor held 3; checker REFUTED all 3 holds (DOM harness + WCAG arithmetic) | **#244 filed** (clustered: keyboard-inoperable rows, unnamed + button, dead active indicator, contrast failures; dedup clean) | ses_ef96f285affeMM5ImNhBWl9C3z (workbench project) | closed; receipt on disk. Notable: checker refuted the auditor's over-cautious holds with executed/computed evidence |
| W13-B | CLAIMED 00:5x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w13B; round-1 rotation; W1-W12 targets avoided incl. chat demo (#244) and the other coordinator's waves | — | — | — | — | in flight |

### Cadence change (00:08, 10/5, owner-directed via host-of-worker-A coordinator)

- Owner: "once the next timer ends up frequency to every 5 minutes." When exec_5ccae6ca (the 23:51-armed sleep 900) fires at ~00:22, all subsequent host-of-worker-A timers are `sleep 300`. Cycles still never overlap: a wake landing mid-cycle is a liveness checkpoint + re-arm, not a new dispatch. Claim-then-dispatch unchanged. worker-B coordinator unaffected unless the owner says otherwise there.
| W13-B | interaction-state — passkey enrollment/sign-in lifecycle (passkey.ts, auth routes/entities) | a777b9529 | 1 REFUTED (challenge race impossible — sync consume precedes verify) + 1 CONFIRMED upgraded | **#245 filed** (attestation never verified → attacker-fabricable duplicate credentialIds → lockout + incomplete revocation) + **#246 filed** (framework: single-column unique index undeclarable) | (workbench project, identity-verified) | closed; receipt on disk. Sharpened disproof question killed the weak claim and strengthened the strong one |
| W14-B | CLAIMED 01:0x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w14B; round-1 rotation; W1-W13 targets avoided incl. passkey lifecycle (#245) and framework unique-slot (#246) | — | — | — | — | in flight |

### W12-A closure (00:2x, 10/5, host-of-worker-A coordinator)

- Family: flow-consistency (seed `wb-2026-10-04-w12`). Baseline `a777b9529`. Target: invitation → acceptance → membership journey (`src/auth/invitation.ts` + acceptance-authority + membership + routes + entities).
- Worker: GPT 6 Luna via codex — **zero findings**, 3 non-findings (honest priority-order selection recorded; delete-history excluded as dirty at baseline).
- Checker: Space Bunny `ses_ef979b37effeZn2EdBxkPVtD1O`; identity verified (opencode-go/space-bunny-free, cost 0, succeeded). Verdicts: **N1 SUPPORTED · N2 UNVERIFIED · N3 REFUTED** — and the refutation work surfaced two executed-evidence defects:
- **#247 filed** — blocking: `createInvitation` throws on every call (`createdAt: new Date()` vs canonicalStringify at `invitation.ts:268`/`committed-log.ts:329`/`canonical-json.ts:32-39`); invitation journey dead at creation; invitation-security suite 12/19 red. Dedup clean.
- **#248 filed** — major authz: membership reads `descriptor.role` but `map()` declares `roles` → role filter dropped → any-role match → first-declared-role-wins capabilities (HTTP-proven both orderings; alias checks match any role). Coordinator re-confirmed from source. Dedup clean.
- Pattern note: fourth consecutive checker-out-produces-auditor wave via execution; this one invalidated the audit's own evidence base (auditor's EXERCISED cells rested on failing tests).
- Receipt: `W12-A-flow-consistency-invitation-journey-RECEIPT.md`. W12-A CLOSED → W13-A dispatching.
| W14-B | reuse-boundaries — scheduled-mutation seam (schedule.ts + schedule-runtime.ts + application-runtime.ts) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (ticks lack deadline query fields — no shared shape; single receipt enumeration) | 0 filed; ~12-line extraction candidate recorded in receipt | (workbench project, identity-verified) | closed; receipt on disk |
| W15-B | CLAIMED 01:3x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w15B; round-1 rotation; W1-W14 targets avoided | — | — | — | — | in flight |

### W14-A claim (~00:30, 10/5, host-of-worker-A coordinator — first 5-min-cadence wake)

- Wake consumed as checkpoint: W13-A CHECK in flight (Space Bunny, packet wb-13); no dispatch overlap.
- Seed: `wb-2026-10-04-w14-A` (marked), family drawn: **see below**; exclusions: all W1-W13-A targets.
- Worker route: GPT 6 Luna via codex. Dispatch on W13-A closure.
- W14-A family: **interaction-state** (drawn at claim).
| W15-B | flow-consistency — protected blob flow (pending-blob.ts + kernel.ts + blob-lifecycle.ts) | a777b9529 | auditor 0 findings; 2/2 SUPPORTED (claim binding kernel-enforced; all settlement routes covered) | 0 filed | (workbench project, identity-verified) | closed; receipt on disk |
| W16-B | CLAIMED 01:5x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w16B; round-1 rotation; W1-W15 targets avoided | — | — | — | — | in flight |
| W16-B | module-shape — application-table safety seam (application-table-guard.ts + protected-artefact-store + erasure-directive) | a777b9529 | auditor 0 findings; checker REFUTED 2 of 3 holds (probe-verified) | **#249 filed** (virtual-table bounded-write bypass: FTS5 shadows undeclared, probe-verified) + extraction candidate recorded | (workbench project, identity-verified) | closed; receipt on disk. Second probe-based refutation |
| W17-B | CLAIMED 02:0x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w17B; round-1 rotation; W1-W16 targets avoided incl. application-table guard seam (#249) | — | — | — | — | in flight |

### W13-A check failure + re-dispatch (~00:50, 10/5, host-of-worker-A coordinator)

- First W13-A Space Bunny pass (ses_ef958f77affe6vNQTjJkPnRY3E) died mid-turn after ~21 min — opencode CLI process death, no verdicts, outcome None, cost 0. Last activity: constructing a two-tab browser probe for N1 caret preservation. Classified: transport/process failure; exact-model re-dispatch (same packet + boundedness note) running. Not a model mismatch or quota event.
- worker-B coordinator FYI: your W15-B is visible in the session list — no collision with W13-A/W14-A (disjoint targets assumed per standing rule; dedup before filing).

### W13-A check attempt 2 + split strategy (~00:55, 10/5, host-of-worker-A coordinator)

- Attempt 2 (ses_ef9445c6cffeqfBdGrYUTITKie) also died silently, ~4 min in, mid-reads. CLI health probe returned OK instantly (ses_ef94286e0ffe0BnN0RT6KxqI61) → deaths correlate with session length/complexity, not an outage.
- Split strategy: W13-A verification now runs as THREE parallel short-lived Space Bunny checks (one per non-finding; source+existing-tests only, no browser probes, ~10 tool-call budget each). Combined verdicts = the gate. New lesson candidate for the protocol: prefer per-finding check dispatches over monolithic packets on this CLI.

### W13-A + W17-B closure (~01:05, 10/5, host-of-worker-A coordinator)

- **W13-A CLOSED** (surface-craft / text-edit surface): auditor 0 findings; checker 3/3 SUPPORTED via SPLIT checks after two consecutive CLI deaths (attempt 1 ~21 min mid-probe; attempt 2 ~4 min silent; health probe OK → length/complexity-triggered). PROTOCOL LESSON: prefer per-finding check dispatches with bounded tool-call budgets on this CLI. Checker caveats → **#250 filed** (caret restored short by draft length after remote-rebase repaint; mechanism coordinator-confirmed from source) + **#251 filed** (speculative: '[object Object]' on non-envelope HTTP failure; reachability through session.dispatch untraced). Receipt: `W13A-surface-craft-text-edit-RECEIPT.md`.
- **W17-B CLOSED** (IA / client orientation): auditor 0 findings; checker 2/2 SUPPORTED (bounded-roots re-dispatch after attempt 1 flooded on the stray scope-8057/ tree — SECOND protocol lesson: every packet must exclude scope-8057/, node_modules, build/). Stale docs line-pins observation recorded, not filed. Receipt: `W17B-ia-client-orientation-RECEIPT.md`.
- **W14-A DISPATCHED** (interaction-state; seed wb-2026-10-04-w14-A) on Luna — target: authoring-lease lifecycle adjacent to #229 (not re-filing it), fallbacks undo/redo states (#230 excluded), erasure states.
- **W18-B claimed** by worker-B coordinator: seed `wb-2026-10-04-w18B` → **interaction-state** (drawn at closure time).
- Identity ledger this batch: split checks ses_ef941fa27ffe…/ses_ef941f0daffed…/ses_ef941f03bffe… all opencode-go/space-bunny-free succeeded cost 0; W17-B recheck ses_ef9425f26ffecwg6KxcCQPbEhp same.

### W14-A closure (~01:25, 10/5, host-of-worker-A coordinator)

- **W14-A CLOSED** (interaction-state / authoring-lease lifecycle, adjacent to #229): C1 CONFIRMED → **#252 filed** (lease-capacity retry reason discarded at workbench-client.mjs:3375-3379; full-cap bootstrap = generic recovery only, no capacity state/action; compounds with #229's leak). C2 REFUTED (ensureLease fully synchronous under single-writer driver contract + UNIQUE(stream_id, client_nonce_hash) fail-closed — race impossible). Rider recorded: test fixture DDL omits the unique index (test-fidelity drift). Receipt: `W14A-interaction-state-lease-lifecycle-RECEIPT.md`. Checkers: ses_ef7a3e576ffewd20kHuNXtniRQ (C1), ses_ef7a3e583ffeOPe55zW8RLVkxl (C2), both identity-verified.
- W15-A next for this fleet (draw on next wake). W18-B check in flight (F1 collection-replacement-at-cap).

### W15-A claim (~01:20, 10/5, host-of-worker-A coordinator — 5-min wake)

- Wake consumed as checkpoint: W18-B CHECK in flight (F1); no dispatch overlap.
- Seed: `wb-2026-10-04-w15-A` (marked). Family: **see below**. Exclusions: all W1-W14-A targets.
- Worker route: GPT 6 Luna via codex. Dispatch on W18-B check closure.
- W15-A family: **flow-consistency** (drawn at claim).
| W18-B | interaction-state — live subscription lifecycle (live-admission/connection/fanout) | a777b9529 | 1 CONFIRMED (checker pinned entity-vs-collection exemption asymmetry) | **#253 filed** (collection same-scope replacement rejected at cap; direct-WS only; one-line fix) | ses_ef7a1c919ffeCvwXWtclh1x02w (identity-verified) | closed; receipt on disk |
| W19-B | CLAIMED 01:3x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w19B → module-shape; W1-W18 targets avoided | — | — | — | — | in flight |
| W15-A | DISPATCHED (host-of-worker-A) — flow-consistency; seed wb-2026-10-04-w15-A; suggested target: login → session → logout journey (TOTP internals excluded) | — | — | — | — | in flight |
| W15-A | flow-consistency — login → session → logout journey (auth/session.ts + routes + client wrappers) | a777b9529 | auditor 0 findings; 2/2 SUPPORTED (no sessionPrincipalOf bypass; no logout path misses row deletion) | 0 filed | ses_ef79e5261ffeJ3wxJ52yLEOchp (identity-verified) | closed; receipt on disk. W16-A claimed: seed wb-2026-10-04-w16-A → **information-architecture** |
| W19-B | module-shape — principal-snapshot seam (declaration/transaction/scope/delivery + application-live-delivery) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED | 0 filed; `_registeredDeclarations` no-reader cleanup candidate recorded | ses_ef79d3d46ffek116po7rnCX7JU (identity-verified) | closed; receipt on disk |
| W20-B | CLAIMED 01:5x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w20B → interaction-state; W1-W19 targets avoided | — | — | — | — | in flight |
| W16-A | information-architecture — annotated-doc demo host structure (index.html + README) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (demo-context labels, distinct regions, guarded auto-open) | 0 filed | ses_ef797f821ffep4EMjfkp4nJZ5D (identity-verified) | closed; receipt on disk. W17-A claimed: seed wb-2026-10-04-w17-A → **module-shape** (http-crud-dispatch primary) |
| W17-A | module-shape — HTTP dispatch boundary (http-crud-dispatch + application-action-http + atomic-operations) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (authorizeRow seam placement right; no fold; protocol-split rightly speculative) | 0 filed | ses_ef792957dffeIbzFcvdHnKICtM (identity-verified) | closed; receipt on disk. W18-A claimed: seed wb-2026-10-04-w18-A → **information-architecture** (docs capability inventory primary) |
| W20-B | interaction-state — search cancellation/deadline lifecycle (search-response.ts + registry consumer) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (single-turn precheck+registration; cooperation contract; index health preserved). Attempt 1 died on provider transport error; clean retry | 0 filed | ses_ef7930a90ffeYzNT0y4rx7hoGP (identity-verified) | closed; receipt on disk |
| W21-B | CLAIMED 02:4x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w21B → contract-reality; W1-W20 targets avoided | — | — | — | — | in flight |
| W18-A | information-architecture — docs capability inventory (functionality.md vs root exports) | a777b9529 | auditor held completeness concern; checker REFUTED the hold via the guide's own scope claim | **#254 filed** (functionality reference omits annotated-text family + audit subsystem + 5 supporting exports; parity-check validation list) | ses_ef78e9376ffeVghCffZqWqVT7E (identity-verified) | closed; receipt on disk. Ninth checker-refutation |
| W19-A | CLAIMED 02:5x (10/5) by host-of-worker-A — Luna via codex; seed wb-2026-10-04-w19-A → family drawn: **see next row**; W1-W18 targets avoided | — | — | — | — | in flight |
- W19-A family: **surface-craft** (drawn at claim).
| W19-A | surface-craft — annotated-doc host visual communication (index.html craft lens) | a777b9529 | 2 CONFIRMED (checker recomputed arithmetic + theme census) | **#255 filed** (clustered: dark-scheme mismatch w/ UA-styled selects+buttons; placeholder 2.58:1 vs in-palette 4.98:1 fix) | ses_ef7890630ffeZvGvKYySOAX5r4 (identity-verified) | closed; receipt on disk |
| W20-A | CLAIMED 03:0x (10/5) by host-of-worker-A — Luna via codex; seed wb-2026-10-04-w20-A → family drawn: **see next row**; W1-W19 targets avoided | — | — | — | — | in flight |
| W21-B | contract-reality — snapshot declaration builders (snapshot.ts related/user vs runtime) | a777b9529 | F1 REFUTED (public index.d.ts requires via; runtime fails closed — public contract accurate; auditor missed the .d.ts surface) | 0 filed | ses_ef78a80baffeEhEmS7Ul2ZQGoh (identity-verified) | closed; receipt on disk |
| W22-B | CLAIMED 03:2x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w22B → reuse-boundaries; W1-W21 targets avoided; disjoint from W20-A | — | — | — | — | in flight |
| W20-A | flow-consistency — document create→share collaborator journey (doc.mjs + share/authz tests) | a777b9529 | auditor 0 findings (delete step ruled ineligible); checker N1/N2 SUPPORTED, N3 REFUTED as coverage correction: clean delete test exists (smoke.test.mjs:151-157, 204→404, all clean) — no defect, delete audit deferred | 0 filed | ses_ef783de0bffe37vgjTWe37HSya (identity-verified) | closed; receipt on disk. W21-A claimed: seed wb-2026-10-04-w21-A → **reuse-boundaries** (grant/row-grant/scope-sql authority primary) |
| W22-B | reuse-boundaries — side-table strategy authorization seam (strategy/shared.ts + 4 consumers) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (identical adapters = type-narrowing glue; verb split holds; admission questions distinct) | 0 filed | ses_ef7823d85ffeshx9vjY2psPSVZ (identity-verified) | closed; receipt on disk |
| W23-B | CLAIMED 03:5x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w23B → contract-reality; W1-W22 targets avoided; disjoint from W21-A (grant/row-grant) | — | — | — | — | in flight |
| W21-A | reuse-boundaries — grant/row-grant/scope-sql authority (grant.ts + row-grant.ts + scope-sql.ts + consumers) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (single capability authority; scopeFilter everywhere; rowMatchesScope = narrower verifier, not twin) | 0 filed | ses_ef77ecb3dffeLSwSa6nB5RaPBj (identity-verified) | closed; receipt on disk. W22-A claimed: seed wb-2026-10-04-w22-A → **module-shape** |
| W23-B | contract-reality — package-root failure contract (index.d.ts vs outcome.ts/http-failure.ts) | a777b9529 | 1 CONFIRMED (checker pinned hand-maintained .d.ts + emit skips .d.ts) | **#256 filed** (root types omit not-acceptable/406; parity-check validation) | ses_ef77c5a73ffeDvYgPf3omX3X4D (identity-verified) | closed; receipt on disk |
| W24-B | CLAIMED 04:1x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w24B → family drawn: **see next row**; W1-W23 targets avoided | — | — | — | — | in flight |
| W22-A | DISPATCHED (host-of-worker-A) — module-shape; seed wb-2026-10-04-w22-A; entity/query.ts primary | — | — | — | — | in flight |
- W24-B family: **contract-reality** (drawn at claim).
| W24-B | contract-reality — package-root failure contract (SAME as #256) | a777b9529 | F1 = duplicate of #256 (filed mid-flight after this wave's exclusions froze) | 0 new; **folded into #256** via dedup comment (impact-rating difference recorded: major vs minor, for triage) | (claims already checker-confirmed under #256's gate — no duplicate dispatch) | closed; receipt on disk. Dedup rule working as designed |
| W25-B | CLAIMED 04:3x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w25B → contract-reality; root-failure-vocabulary surface TAKEN (#256); W1-W24 targets avoided | — | — | — | — | in flight |
| W25-B | contract-reality — durable-effects post-commit recovery (durable-effects.ts + kernel/startup consumers) | a777b9529 | auditor 0 claims; 3/3 SUPPORTED (recovery idempotent — ideation concern disproved; no root contradiction; docs overpromise none) | 0 filed | ses_ef776babdffeGJVBN5SZJX5g5x (identity-verified) | closed; receipt on disk |
| W26-B | CLAIMED 05:0x (10/5) by worker-B coordinator — Luna via codex; seed wb-2026-10-04-w26B → contract-reality (third in a row); root-vocabulary + durable-effects surfaces TAKEN | — | — | — | — | in flight |

### Host-suspend gap (~05:15 → 09:13, 10/5, host-of-worker-A coordinator)

- The host suspended for ~4h again; timers frozen, no wakes. On resume: W22-A's report had landed (09:05); W26-B's codex still out (likely suspended mid-run — liveness check on next wake). Both waves' state preserved; no overlap created. Re-armed fresh 300s timer.
| W22-A | module-shape — entity query surface (entity/query.ts + install point) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (no lowerToSql bypass; rawRow misuse angle closed) | 0 filed | ses_ef773166effedZPmbpJUfYky0M (identity-verified) | closed; receipt on disk. W23-A claimed: seed wb-2026-10-04-w23-A → **surface-craft** |
| W26-B | contract-reality — root public boundary / schema-report API (index.ts exports vs index.d.ts) | a777b9529 | 1 CONFIRMED (checker verified runtime export live via build/index.mjs) | **#257 filed** (schema-report API + app.schemaReport() absent from root declaration; parity-check extension proposed) | ses_ef7711202ffeWE0EUKa7CIdx5Q (identity-verified) | closed; receipt on disk. Third #256-class drift instance |
| W23-A | DISPATCHED (host-of-worker-A) — surface-craft; seed wb-2026-10-04-w23-A; codebook/comments panel state communication primary | — | — | — | — | in flight |
| W23-A | surface-craft — codebook/comments panel state communication (annotated-doc panels) | a777b9529 | 1 CONFIRMED below filing threshold (checker: sub-200ms flash on demo surface — false empty state during thread load; fix shape recorded) | 0 filed | ses_ef76e9498ffeFRX17lhEkv7eSB (identity-verified) | closed; receipt on disk. W24-A claimed: seed wb-2026-10-04-w24-A → **reuse-boundaries** (side-table mutation-action vocabulary primary) |
| W24-A | reuse-boundaries — side-table mutation-action vocabulary (strategy/shared.ts mapMutationAction + consumers) | a777b9529 | auditor: positive single-authority confirmation, 0 defects; checker 2/2 SUPPORTED (no second constructor; no action/event-name confusion) | 0 filed | ses_ef76bf1d0ffebwl0LY4iy4bdpk (identity-verified) | closed; receipt on disk. W25-A claimed: seed wb-2026-10-04-w25-A → **surface-craft** (chat message-thread states, #244 cluster excluded) |
| W25-A | surface-craft — chat message-thread states (send feedback + polling scroll; #244 cluster excluded) | a777b9529 | 2 CONFIRMED (checker widened failure census; found seenMessageIds reset) | **#258 filed** (clustered: silent send failures + draft loss; polling yank incl. history-as-appended on open) | ses_ef7692edaffeO4y1dT378R2jJO (identity-verified) | closed; receipt on disk. W26-A claimed: seed wb-2026-10-04-w26-A → **see next row** |
- W26-A family: **surface-craft** (drawn at claim).
| W26-A | surface-craft — populated panel presentation (codebook/comment panels) | a777b9529 | 2 CONFIRMED (checker found the 72-char slice + no-thread-refresh timing); gate worthiness: combined polish | **#259 filed** (combined: unreachable quote tails + missing-thread metadata cards; needs-triage; 'polish' label doesn't exist in repo — noted) | ses_ef766db06ffeqFVDJi9YCmiKcR (identity-verified) | closed; receipt on disk. W27-A claimed: seed wb-2026-10-04-w27-A → **see next row** |
| W27-A | DISPATCHED (host-of-worker-A) — interaction-state; seed wb-2026-10-04-w27-A; thread-fetch state machine primary | — | — | — | — | in flight |
| W27-A | interaction-state — comment-thread fetch flow (annotated-doc demo) | a777b9529 | 2 CONFIRMED below filing threshold (checker sharpened: thread-fetch failure tears down a healthy live session; refresh leaves quote-only comment) — recorded per W23-A precedent | 0 filed | ses_ef7638ebcffejNnavA545kdUGQ (identity-verified) | closed; receipt on disk. W28-A claimed: seed wb-2026-10-04-w28-A → **interaction-state** (lockout lifecycle primary) |
| W28-A | interaction-state — lockout lifecycle (lockout.ts + login/TOTP consumers + tests) | a777b9529 | C1 CONFIRMED + ticket-worthy (TOTP twin asserted, login path zero coverage); C2 CONFIRMED receipt-only (no UI exists) | **#260 filed** (login-lock response coverage asymmetry; mirror the TOTP retryAfterMs assertion) | ses_ef760b170ffeY0hrLev4W9h1Sp (identity-verified) | closed; receipt on disk. W29-A claimed: seed wb-2026-10-04-w29-A → **see next row** |
- W29-A family: **flow-consistency** (drawn at claim).
| W29-A | flow-consistency — restore journey (recovery.ts request→validation→mutation→outcome + CLI) | a777b9529 | auditor 0 findings; 3/3 SUPPORTED (rejected/failed/restored distinct; success communicated; quarantine+retry tested) | 0 filed; CLI failed --recover coverage gap recorded | ses_ef75d95f5ffeRRtBOcumL14wmB (identity-verified) | closed; receipt on disk. W30-A claimed: seed wb-2026-10-04-w30-A → **interaction-state** (passkey TTL/expiry states primary, #245/#246 excluded) |
