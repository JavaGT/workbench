# W19-A receipt — surface-craft · annotated-doc host visual communication (1 clustered filing)

- Date: 2026-10-05 02:4x–03:1x local (cycle W19-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `projects/annotated-doc/public/index.html` craft lens (W16-A took
  the structural IA lens on the same file; editor module dirty/excluded).

## Claims → verdicts → dispositions

- **C1 theme mismatch → CONFIRMED.** `color-scheme: light dark` (`:8`) over a fixed-light palette;
  no `prefers-color-scheme` rules project-wide; 4 UA-styled selects; buttons styled background-
  without-`color` → dark native text on white panels in dark-preference environments. Checker
  `ses_ef7890630ffeZvGvKYySOAX5r4` (identity-verified).
- **C2 placeholder contrast → CONFIRMED.** `#98a2b3` on `#fff` = 2.58:1 (recomputed; 15px regular,
  not exempt); the palette's own `--muted:#667085` passes at 4.98:1 — fix in hand.
- Both folded into **#255** (clustered craft ticket, same file; chat-demo cluster is #244, different
  host — dedup clean).

## Non-findings held (checker did not contest)

Status/control text contrast passes (#667085 4.97:1, #b91c1c 6.47:1, #15803d 5.02:1, white-on-#1d4ed8
6.70:1); active-annotation underline is a secondary accent, not a control boundary; state vocabulary
present in source (rendered quality unexercised).

## Tickets

- **#255** — clustered: theme mismatch + placeholder contrast. One-line fixes each.

## Re-audit trigger

Rendered verification in a dark-preference browser after the fix; narrow-viewport geometry remains
unexercised (declared).
