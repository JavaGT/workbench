# Legacy declaration baseline

These files are byte copies of the hand-written `index.d.ts`, `client.d.ts`,
and `server.d.ts` at the start of the B1 declaration-generation slice.

`scripts/check-dts-parity.mjs` resolves both the current published declarations
and this baseline (including their relative re-exports) and compares every
exported declaration member by member. The comparison is temporary: it makes
drift visible while the remaining hand-written surfaces are migrated onto the
authored TypeScript authority in `src/public/`.

Delete the relevant fixture entry from `LEGACY_COMPARISONS` once that surface is
fully generated. Do not edit these files to accept drift.
