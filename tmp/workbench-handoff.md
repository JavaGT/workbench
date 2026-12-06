# Handoff: Workbench improvement-wave run

**Date:** 2026-09-09
**Repo:** `/Users/server/Development/workbench`
**Tracker:** `gh -R JavaGT/workbench`
**Run shape:** one-off manual run, now (not yet on the daily schedule)
**Coordinator + workers:** GPT 5.6 Luna (opencode2) · **Consultants:** GLM-5.3-Flash (ZCode/zai), Muse Spark 1.3, Omen Alpha, DeepSeek v4.1 Flash

---

## Objective

Run the `generic-codebase-improvement` process over Workbench: delegate one subagent per
named playbook, run them in parallel, and **do not stop until every admitted playbook has had a
complete round** — evidence-backed findings, a GitHub ticket created and claimed before any
implementation, the smallest safe fix where the playbook calls for it, focused checks, and an
independent hostile review before a ticket is closed. Keep discovery, implementation, and review
distinct.

This is the same process as the daily ZCode waves, with one inversion: **Luna coordinates and does
all the grunt work; the consultant roster cross-evaluates** (see Model routing).

## Why Workbench

It is the strongest expansion candidate in `repo-opportunities.md`: 1,044 files, 392 test files,
full CI/lint/typecheck/`verify:concise`, `AGENTS.md` + `CONTEXT.md`, and 63 open tracker issues.
It is the only candidate that can sustain all 21 playbooks. See
`~/.zcode/automations-redesign/repo-opportunities.md` for the assessment.

## Model routing (the inversion)

| Role | Model / route | Rules |
|---|---|---|
| **Coordinator** | GPT 5.6 Luna via opencode2 | Owns admission, ticketing, lane assignment, reconciliation, and the final gate. |
| **Workers (all grunt work)** | **GPT 5.6 Luna** via opencode2 | Luna does every explorer, scanner, auditor, and implementer task. Do **not** route grunt work to MiMo or other cheap routes. Parallelise heavily; one subagent per playbook, disjoint lanes. |
| **Consultants** | **GLM-5.3-Flash** (ZCode/zai), **Muse Spark 1.3**, **Omen Alpha**, **DeepSeek v4.1 Flash** | **Cross-evaluate, do not rotate:** give every consultant the same candidate solutions and landed implementations and have each independently assess them, then reconcile agreement and disagreement. Use them on demand for domain/architecture judgment, ambiguous invariants, and hard tradeoffs. **Not bulk workers** — do not delegate implementation to them. |
| **Reviewers** | opencode2, a **different** model from the implementer, READ-ONLY | Evidence = `file:line`; verdict `BLOCK / FIX-FIRST / MINOR / APPROVED`. Grok 4.6 only if the owner explicitly asks. |

Why: opencode2 work draws on a separate budget, so it uses the ZCode rate far less. Reserve the
ZCode/GLM budget for judgment, not throughput. Consultant routes: GLM-5.3-Flash via ZCode; Muse
`--agent openrouter-muse-spark-1.3-contributor --model openrouter/meta/muse-spark-1.3-contributor`;
DeepSeek v4.1 `--agent openrouter-deepseek-v4.1-flash --model openrouter/deepseek/deepseek-v4.1-flash`.
Omen Alpha is currently unavailable (its model vanished from the catalog). Every `opencode2 run`
passes both `--agent` and `--model` — an agent ID alone silently falls back to the global default.
Canonical table: `~/.config/opencode/MODEL-ROUTING.md`. Cross-evaluation is the point: independent
assessments of the same options surface agreement and disagreement that any single model would miss.

### Cross-evaluation protocol

When a solution or implementation is on the table, send the **same candidate set** to each
consultant independently (GLM, Muse, Omen, DeepSeek v4.1) before the coordinator decides. Each
returns an independent verdict with evidence; the coordinator reconciles the agreements and, more
importantly, the **disagreements** — a split is a signal to dig, not to average. This is
evaluation, not rotation: every seat sees the same candidate.

## Guardrails (Workbench's own AGENTS.md is binding)

- **Read first:** `AGENTS.md`, `CONTEXT.md`, `docs/architecture-map.md`,
  `docs/semantic-operations.md`, `docs/adr/`, `docs/agents/` (issue-tracker, triage-labels,
  domain).
- **Three loops, one machine:** compile → commit → deliver. Reject any change that invents a
  second write path, second auth engine, or second fold. Kernel stays thin; declaration absorbs
  imperative wiring; subtract before you add; the deletion test gates every abstraction.
- **`src/**/*.ts` is authored, `build/**/*.mjs` is derived.** Never hand-edit `build/`; regenerate
  with `pnpm emit:ts` / `pnpm build`. Run `pnpm setup:hooks` once per clone (stale emissions fail
  the pre-push guard).
- **Shared checkout:** inspect `git status` first; never overwrite another agent's uncommitted
  work; commit only owned paths; never destructive git. If parallel lanes share files, use the
  repo's lane tooling rather than ad-hoc worktrees.
- **Never commit** credentials, logs, research data, or transcripts. Bounded commands (≤120s);
  ground truth is `git log` + the files, never a completion message.

## Verification

- `pnpm verify:concise` — lint + typecheck + annotated-text single-authority + architecture map + tests.
- `pnpm check:heavy` — single-flight wrapper; use during parallel waves instead of racing `pnpm test`.
- Focused: `pnpm test:playwright`, `pnpm test:coverage`, `pnpm check:architecture-map`.
- Performance: results are directional unless tied to a recorded commit — read
  `docs/performance-results.md`.

## Playbooks

All 21 are in scope. **First wave (dispatch in parallel now):**

`quick-scan` · `contract-guessing` · `simplification-grill` · `quality-army` · `review-fleet` · `pain-journal`

**Then expand as capacity allows:**

`abstraction-zoom` · `reusable-systems` · `arch-reports` · `forced-subtraction` ·
`intent-interrogation` · `region-lens-scan` · `blind-rebuild` · `ia-audit` · `performance-audit` ·
`config-review` · `mutation-canaries` · `ticket-trio` · `continuous-harvest` · `implement-fleet`

Ticket every finding — Strong, Worth exploring, and Speculative alike. Speculative findings are
framed as "evaluate whether this is worth doing"; implementation is explicitly NOT the todo.

## Suggested skills

- `generic-codebase-improvement` — the playbook catalogue this run is built on.
- `code-review` — for the review-fleet lens work.
- `diagnosing-bugs` — when a finding turns into a hard bug.
- `tdd` — for implementation lanes.
- `handoff` — for the next session's brief.

## Receipt to return

Status (`success` / `meaningful-progression` / `honest-stop`); playbooks completed; tickets
created/claimed/closed with IDs; commits (SHAs); reviews dispatched and their verdicts; focused
checks and results; one blocker; next action.

## References

- Opportunity report: `~/.zcode/automations-redesign/repo-opportunities.md`
- Automation manifest: `~/.zcode/automations-redesign/manifest.md`
- If this run is clean, Workbench can take the free **11:00–13:00** daily slot as a recurring wave.
