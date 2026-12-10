// Edit-overlap side effects for annotated text (Decision 0025 policy 4 / M4):
// pre-image capture for annotations an edit removes or patches, and their
// undo/redo reversal. Extracted from annotated-text-crud.ts so the CRUD
// handler generator stays under its file-size ratchet; the capture shape
// below is the durable overlapRemovals/overlapPatches fact payload.

import { deserializeField, serializeField,                      } from './field-strategy.mjs';
import { invalidateAnnotatedTextSnapshotCache } from './annotated-text-snapshot.mjs';

/**
 * Capture pre-image data for annotations affected by edit-overlap behavior
 * (Decision 0025 policy 4 / M4). Reads the DB before projection applies the
 * overlap side effects, so annotations and their typed rows still exist.
 * Returns null when no overlap side effects are present.
 */
export function captureOverlapPreImages(db     , { prefix, documentId, descriptor, planFacts }

 )                                                                                                                                                                                                                                                                                                                                                                                                                      {
  const emptied = planFacts?.emptiedAnnotations                                                              ;
  const updates = planFacts?.annotationUpdates                                                                                ;
  if ((!emptied || emptied.length === 0) && (!updates || updates.length === 0)) return null;
  const declarations = (descriptor.annotations ?? [])                                                                      ;
  const removed             = [];
  const patched             = [];
  if (emptied && emptied.length > 0) {
    for (const entry of emptied) {
      const ann = db.prepare(`SELECT id, family, project_id, owner_id FROM ${prefix}_annotation WHERE id = ? AND document_id = ?`).get(entry.annotationId, documentId)                                                                                    ;
      if (!ann) continue;
      const typed = db.prepare(`SELECT * FROM ${prefix}_annotation_${ann.family} WHERE annotation_id = ?`).get(entry.annotationId)                                       ;
      const membership = db.prepare(`SELECT range_id, ordinal FROM ${prefix}_membership WHERE annotation_id = ?`).get(entry.annotationId)                                                     ;
      const decl = declarations.find((d) => d.annotationName === ann.family);
      const fields                          = {};
      if (decl && typed) {
        for (const [key, desc] of Object.entries(decl.fields)) {
          fields[key] = deserializeField(desc       , (typed                           )[key]);
        }
      }
      // Protected-target edges incident to the removed annotation (#179):
      // outgoing targets it protects and incoming protectors protecting it.
      // Deletion destroys both directions, so the pre-image must carry both
      // for undo to restore the annotation with its edges intact.
      const protectedTargetIds = (db.prepare(`SELECT target_annotation_id FROM ${prefix}_annotation_protected_target WHERE annotation_id = ? ORDER BY target_annotation_id`).all(entry.annotationId)                                           ).map((edge) => edge.target_annotation_id);
      const protectorIds = (db.prepare(`SELECT annotation_id FROM ${prefix}_annotation_protected_target WHERE target_annotation_id = ? ORDER BY annotation_id`).all(entry.annotationId)                                    ).map((edge) => edge.annotation_id);
      removed.push({ annotationId: entry.annotationId, family: ann.family, fields, projectId: ann.project_id, ownerId: ann.owner_id, empty: entry.empty, rangeId: membership?.range_id ?? null, ordinal: membership?.ordinal ?? 0, protectedTargetIds, protectorIds });
    }
  }
  if (updates && updates.length > 0) {
    const updatesById = new Map(updates.map((u) => [u.annotationId, u.fields]));
    for (const update of updates) {
      const ann = db.prepare(`SELECT id, family FROM ${prefix}_annotation WHERE id = ? AND document_id = ?`).get(update.annotationId, documentId)                                              ;
      if (!ann) continue;
      const typed = db.prepare(`SELECT * FROM ${prefix}_annotation_${ann.family} WHERE annotation_id = ?`).get(update.annotationId)                                       ;
      const decl = declarations.find((d) => d.annotationName === ann.family);
      const originalFields                          = {};
      if (decl && typed) {
        for (const [key, desc] of Object.entries(decl.fields)) {
          originalFields[key] = deserializeField(desc       , (typed                           )[key]);
        }
      }
      patched.push({ annotationId: update.annotationId, family: ann.family, originalFields, newFields: { ...(updatesById.get(update.annotationId) ?? {}) } });
    }
  }
  return { removedAnnotations: removed, patchedAnnotations: patched };
}

/**
 * Apply or reverse overlap side effects for undo/redo compensation (M4).
 * Called AFTER the text operation has been applied. Undo re-creates removed
 * annotations and restores original field values; redo re-deletes and re-applies.
 */
export function applyOverlapSideEffects(db     , { prefix, descriptor, payload, sourceFact, direction }

 )       {
  const declarations = (descriptor.annotations ?? [])                                                                      ;
  if (direction === 'undo') {
    const removals = sourceFact.overlapRemovals                          ;
    if (removals && removals.length > 0) {
      for (const removal of removals) {
        db.prepare(`INSERT INTO ${prefix}_annotation (id, document_id, project_id, owner_id, family) VALUES (?, ?, ?, ?, ?)`).run(removal.annotationId, payload.id, removal.projectId, removal.ownerId, removal.family);
        const decl = declarations.find((d) => d.annotationName === removal.family);
        if (decl) {
          const fieldNames = Object.keys(removal.fields);
          if (fieldNames.length > 0) {
            const values = fieldNames.map((key) => serializeField(decl.fields[key]       , removal.fields[key]));
            db.prepare(`INSERT INTO ${prefix}_annotation_${removal.family} (annotation_id, ${fieldNames.join(', ')}) VALUES (?, ${fieldNames.map(() => '?').join(', ')})`).run(removal.annotationId, ...values);
          }
        }
        if (removal.rangeId !== null) {
          db.prepare(`INSERT INTO ${prefix}_membership (annotation_id, range_id, document_id, ordinal) VALUES (?, ?, ?, ?)`).run(removal.annotationId, removal.rangeId, payload.id, removal.ordinal);
        }
      }
      // Restore protected-target edges captured beside each removal (#179).
      // Redo deletes edges in both directions (`annotation_id = ? OR
      // target_annotation_id = ?`), so undo re-inserts both the restored
      // annotation's outgoing targets and its incoming protectors. Runs
      // after every base row exists, so an edge between two annotations
      // removed by the same edit is FK-safe; the set deduplicates an edge
      // captured from both sides. Facts captured before #179 carry neither
      // key — their edges were destroyed unrecorded and cannot be recovered.
      const edges = new Map                                   ();
      for (const removal of removals) {
        for (const targetId of (removal.protectedTargetIds ?? [])            ) edges.set(JSON.stringify([removal.annotationId, targetId]), [removal.annotationId, targetId]         );
        for (const protectorId of (removal.protectorIds ?? [])            ) edges.set(JSON.stringify([protectorId, removal.annotationId]), [protectorId, removal.annotationId]         );
      }
      const sortedEdges = [...edges.values()].sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0);
      // Out-of-order targeted undo past a deleted endpoint fails closed:
      // this unconditional insert throws on the FK, rolling back the whole
      // undo rather than silently dropping the edge. LIFO undo is unaffected.
      for (const [protectorId, targetId] of sortedEdges) {
        db.prepare(`INSERT INTO ${prefix}_annotation_protected_target (annotation_id, target_annotation_id) VALUES (?, ?)`).run(protectorId, targetId);
      }
    }
    const patches = sourceFact.overlapPatches                          ;
    if (patches && patches.length > 0) {
      for (const patch of patches) {
        const decl = declarations.find((d) => d.annotationName === patch.family);
        if (decl) {
          const fieldNames = Object.keys(patch.originalFields);
          if (fieldNames.length > 0) {
            const values = fieldNames.map((key) => serializeField(decl.fields[key]       , patch.originalFields[key]));
            db.prepare(`UPDATE ${prefix}_annotation_${patch.family} SET ${fieldNames.map((f) => `${f} = ?`).join(', ')} WHERE annotation_id = ?`).run(...values, patch.annotationId);
          }
        }
      }
    }
  } else if (direction === 'redo') {
    const removals = sourceFact.overlapRemovals                          ;
    if (removals && removals.length > 0) {
      for (const removal of removals) {
        db.prepare(`DELETE FROM ${prefix}_membership WHERE annotation_id = ?`).run(removal.annotationId);
        db.prepare(`DELETE FROM ${prefix}_annotation_protected_target WHERE annotation_id = ? OR target_annotation_id = ?`).run(removal.annotationId, removal.annotationId);
        db.prepare(`DELETE FROM ${prefix}_annotation_${removal.family} WHERE annotation_id = ?`).run(removal.annotationId);
        db.prepare(`DELETE FROM ${prefix}_annotation WHERE id = ?`).run(removal.annotationId);
      }
    }
    const patches = sourceFact.overlapPatches                          ;
    if (patches && patches.length > 0) {
      for (const patch of patches) {
        const decl = declarations.find((d) => d.annotationName === patch.family);
        if (decl) {
          const fieldNames = Object.keys(patch.newFields);
          if (fieldNames.length > 0) {
            const values = fieldNames.map((key) => serializeField(decl.fields[key]       , patch.newFields[key]));
            db.prepare(`UPDATE ${prefix}_annotation_${patch.family} SET ${fieldNames.map((f) => `${f} = ?`).join(', ')} WHERE annotation_id = ?`).run(...values, patch.annotationId);
          }
        }
      }
    }
  }
  invalidateAnnotatedTextSnapshotCache(db, prefix, payload.id);
}
