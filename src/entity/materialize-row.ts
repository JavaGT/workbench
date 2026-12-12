import { deserializeField, NON_STRATEGY_FIELD_KINDS, structCellColumn, verifyHash, type FieldDescriptor } from '../field-strategy.ts';
import { textStateCodecViaContribution } from '../strategy/index.ts';
import { reportSwallowedError } from '../log.ts';

// Convert one SQLite result into the field values an application declared.
// It installs no database-backed collection handles, so it is safe for
// lifecycle callbacks and projection computations. Its only side effect is
// classify-and-log diagnostics for swallowed deserialize/compute failures —
// the raw-value fallbacks are unchanged and no row values are emitted.
export function materializeStoredRow(
  storedRow: Record<string, unknown> | null | undefined,
  fields: Record<string, FieldDescriptor>,
  { freeze = false }: { freeze?: boolean } = {},
): Record<string, unknown> | null | undefined {
  if (!storedRow) return storedRow;
  const row: Record<string, unknown> = { ...storedRow };

  for (const [fieldName, descriptor] of Object.entries(fields)) {
    if (descriptor.kind === 'crdt' && descriptor.type === 'text') {
      if (!Object.prototype.hasOwnProperty.call(row, fieldName)) continue;
      const checkpoint = JSON.parse(row[fieldName] as string);
      const codec = textStateCodecViaContribution();
      const state = codec.restore(checkpoint);
      row[fieldName] = codec.materialize(state);
      continue;
    }
    if (descriptor.kind === 'struct') {
      const value: Record<string, unknown> = {};
      let present = false;
      for (const [cellName, cellDescriptor] of Object.entries(descriptor.cells ?? {})) {
        const column = structCellColumn(fieldName, cellName);
        if (!Object.prototype.hasOwnProperty.call(row, column)) continue;
        const stored = row[column];
        value[cellName] = deserializeField(cellDescriptor, stored);
        delete row[column];
        if (stored !== null && stored !== undefined) present = true;
      }
      row[fieldName] = present ? Object.freeze(value) : null;
      continue;
    }

    if (!Object.prototype.hasOwnProperty.call(row, fieldName)) continue;
    if (descriptor.kind === 'hash') {
      const stored = row[fieldName];
      row[fieldName] = stored == null
        ? stored
        : Object.freeze({ verify: (plaintext: unknown) => verifyHash(plaintext, stored) });
      continue;
    }
    // Non-strategy kinds have no stored-cell conversion: skip silently and
    // retain the raw value, exactly as the previous catch-all did.
    if (!NON_STRATEGY_FIELD_KINDS.has(descriptor.kind)) {
      try {
        row[fieldName] = deserializeField(descriptor, row[fieldName]);
      } catch (err) {
        reportSwallowedError('dispatch', 'deserialize', 'unexpected', err, { field: fieldName });
      }
    }
  }

  for (const [fieldName, descriptor] of Object.entries(fields)) {
    if (descriptor.kind !== 'computed' || descriptor.mode !== 'pull') continue;
    try { row[fieldName] = (descriptor.compute as (row: Record<string, unknown>) => unknown)(row); } catch (err) {
      reportSwallowedError('dispatch', 'computed-pull', 'unexpected', err, { field: fieldName });
    }
  }

  return freeze ? Object.freeze(row) as Record<string, unknown> : row;
}
