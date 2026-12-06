# W26-A receipt — surface-craft · populated panel presentation (1 combined polish filing)

- Date: 2026-10-05 11:0x–11:4x local (cycle W26-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: populated-state craft of `codebook-panel.mjs` +
  `comment-panel.mjs` (W23-A took the states lens; the editor module remains dirty/excluded).

## Claims → verdicts → dispositions

- **C1 quote tails unreachable → CONFIRMED, polish.** Classless quote `<p>` inherits
  nowrap+ellipsis (`index.html:77`/`:69`, no override at `comment-panel.mjs:101-102,169-170`) AND
  JS-sliced at 72 chars (`:36`) with no title/expand — tail unrecoverable in the panel. Checker
  judged by-design-preview (editor is recovery) → below standalone threshold.
- **C2 cards without thread metadata → CONFIRMED, borderline.** `if (thread)`-only render
  (`comment-panel.mjs:103-111`); timing: renderSession subscribes before the threads fetch
  (`index.html:473` vs `:476-477`) and `refreshCommentThreads` runs only from local `addComment`
  (`:558`) — foreign live events don't refresh.
- Gate's worthiness call adopted: **one combined polish ticket** → **#259** (needs-triage; `polish`
  label does not exist in this repo — noted).

## Non-findings held (checker did not contest)

Codebook control collision refuted (flex row shrinks/ellipsizes); mobile single-column breakpoint
works; resolved comments keep state distinction (dimmed swatch, strike-through, Reopen label).

## Tickets

- **#259** — combined panel polish. Dedup clean.

## Re-audit trigger

If quote rendering gains an expand affordance or thread refresh moves to live events; rendered
geometry still unverified (declared).

## Coverage gaps

No live render/viewport/interaction evidence (declared).
