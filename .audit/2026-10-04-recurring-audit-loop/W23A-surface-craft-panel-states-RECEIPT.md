# W23-A receipt — surface-craft · codebook/comments panel states (confirmed-below-threshold wave)

- Date: 2026-10-05 09:3x–10:1x local (cycle W23-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: codebook/comments side sections' state communication
  (`projects/annotated-doc/public/index.html` + `codebook-panel.mjs` + `comment-panel.mjs`; all
  clean at baseline).

## Claims → verdicts → dispositions

- **F1 false empty state during thread loading → CONFIRMED, below filing threshold.** Source-accurate:
  `index.html:473` subscribes `renderSession` before the `/docs` thread fetch at `:475`;
  `comment-panel.mjs:87` toggles the empty label purely on comment-annotation count — the pre-fetch
  window paints "No comments yet" (and quote-only cards) before threads load. Checker
  (`ses_ef76e9498ffeFRX17lhEkv7eSB`, identity-verified) confirmed the code claim but judged
  perceptibility a sub-200ms text flash on a demo surface — file-worthiness low. **Recorded, not
  filed.** Fix shape if ever touched: gate the empty label on thread-load state.
- Codebook loading/error and comments error states held sound (shared status bar; catch path closes
  cleanly).

## Tickets

None.

## Re-audit trigger

If loading-state markup or thread-fetch ordering changes, or a browser session becomes available to
measure realistic fetch latency (the sub-200ms judgment is estimated, not measured).

## Coverage gaps

No browser session, viewport captures, runtime timing, or a11y interaction checks (declared).
