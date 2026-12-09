import { deserializeField, NON_STRATEGY_FIELD_KINDS, structCellColumn, verifyHash,                      } from '../field-strategy.mjs';
import { materializeText, restoreTextCheckpoint } from '../annotated-text.mjs';
import { reportSwallowedError } from '../log.mjs';

// Convert one SQLite result into the field values an application declared.
// It installs no database-backed collection handles, so it is safe for
// lifecycle callbacks and projection computations. Its only side effect is
// classify-and-log diagnostics for swallowed deserialize/compute failures —
// the raw-value fallbacks are unchanged and no row values are emitted.
export function materializeStoredRow(
  storedRow                                            ,
  fields                                 ,
  { freeze = false }                       = {},
)                                             {
  if (!storedRow) return storedRow;
  const row                          = { ...storedRow };

  for (const [fieldName, descriptor] of Object.entries(fields)) {
    if (descriptor.kind === 'crdt' && descriptor.type === 'text') {
      if (!Object.prototype.hasOwnProperty.call(row, fieldName)) continue;
      const checkpoint = JSON.parse(row[fieldName]          );
      const state = restoreTextCheckpoint(checkpoint);
      row[fieldName] = materializeText(state);
      continue;
    }
    if (descriptor.kind === 'struct') {
      const value                          = {};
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
        : Object.freeze({ verify: (plaintext         ) => verifyHash(plaintext, stored) });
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
    try { row[fieldName] = (descriptor.compute                                             )(row); } catch (err) {
      reportSwallowedError('dispatch', 'computed-pull', 'unexpected', err, { field: fieldName });
    }
  }

  return freeze ? Object.freeze(row)                            : row;
}
