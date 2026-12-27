// Schema statements (DDL) for an annotatedText field: the document, annotation,
// range, membership, measurement, and authoring-session tables. This module only
// generates SQL text. The declaration rules it relies on live in annotated-text-field.ts.
import { geometryAnchorStatements } from './annotated-text-anchor-store.ts';
import { targetName, targetProjectField, validateAnnotatedTextDeclaration } from './annotated-text-field.ts';
import type { AnnotatedTextFieldDeclaration } from './annotated-text-field-types.ts';
import type { FieldDescriptor as WorkbenchFieldDescriptor, FieldMode } from './field.ts';
import type { FieldDescriptor } from './strategy/index.ts';

const ORPHAN_TABLE_SUFFIX = '_annotation_orphan_state';

function columnType(descriptor: unknown): string {
  const type = (descriptor as { readonly type?: unknown }).type;
  if (type === 'boolean' || type === 'date') return 'INTEGER';
  if (type === 'number') return 'REAL';
  return 'TEXT';
}

function extensionColumns(fields: Readonly<Record<string, WorkbenchFieldDescriptor<unknown, FieldMode>>>, names: string[]): string[] {
  return names.map((name) => `${name} ${columnType(fields[name])}${fields[name].nullable || fields[name].optional ? '' : ' NOT NULL'}`);
}

export function annotatedTextDDL(entity: string, field: string, descriptor: FieldDescriptor, fields: Readonly<Record<string, FieldDescriptor>>): string[] {
  const declaration = descriptor as unknown as AnnotatedTextFieldDeclaration;
  const { families, measurements } = validateAnnotatedTextDeclaration(entity, field, declaration, fields);
  const prefix = `${entity}_${field}`;
  const projectTarget = targetName(fields[declaration.project]);
  const ownerTarget = targetName(fields[declaration.owner]);
  const annotation = `${prefix}_annotation`;
  const orphan = `${prefix}${ORPHAN_TABLE_SUFFIX}`;
  const protectedTarget = `${prefix}_annotation_protected_target`;
  const range = `${prefix}_range`;
  const membership = `${prefix}_membership`;
  const measurement = `${prefix}_measurement`;
  const state = `${prefix}_state`;
  const retired = `${prefix}_retired`;
  const statements = [
    `CREATE TABLE IF NOT EXISTS ${retired} (\n  document_id TEXT PRIMARY KEY,\n  generation TEXT NOT NULL,\n  retired_at TEXT NOT NULL\n);`,
    `CREATE TABLE IF NOT EXISTS ${state} (\n  document_id TEXT PRIMARY KEY,\n  structure_version INTEGER NOT NULL CHECK (structure_version >= 0),\n  family_checkpoint TEXT NOT NULL CHECK (json_valid(family_checkpoint)),\n  FOREIGN KEY (document_id) REFERENCES ${entity}(id) ON DELETE CASCADE\n);`,
    `CREATE TABLE IF NOT EXISTS ${annotation} (\n  id TEXT PRIMARY KEY,\n  document_id TEXT NOT NULL,\n  project_id TEXT NOT NULL,\n  owner_id TEXT NOT NULL,\n  family TEXT NOT NULL CHECK (family IN (${families.map((name) => `'${name}'`).join(', ')})),\n  UNIQUE (id, document_id),\n  FOREIGN KEY (document_id) REFERENCES ${entity}(id) ON DELETE CASCADE,\n  FOREIGN KEY (project_id) REFERENCES ${projectTarget}(id) ON DELETE CASCADE,\n  FOREIGN KEY (owner_id) REFERENCES ${ownerTarget}(id) ON DELETE CASCADE\n);`,
    `CREATE TABLE IF NOT EXISTS ${protectedTarget} (\n  annotation_id TEXT NOT NULL,\n  target_annotation_id TEXT NOT NULL,\n  PRIMARY KEY (annotation_id, target_annotation_id),\n  FOREIGN KEY (annotation_id) REFERENCES ${annotation}(id) ON DELETE CASCADE,\n  FOREIGN KEY (target_annotation_id) REFERENCES ${annotation}(id) ON DELETE RESTRICT\n);`,
    `CREATE INDEX IF NOT EXISTS idx_${prefix}_annotation_protected_target_target ON ${protectedTarget} (target_annotation_id, annotation_id);`,
    `CREATE TABLE IF NOT EXISTS ${orphan} (\n  annotation_id TEXT PRIMARY KEY,\n  saved_quote TEXT NOT NULL,\n  last_range TEXT NOT NULL CHECK (json_valid(last_range)),\n  FOREIGN KEY (annotation_id) REFERENCES ${annotation}(id) ON DELETE CASCADE\n);`,
  ];
  for (const family of families) {
    const annConfig = declaration.annotations.find((a) => a.annotationName === family);
    const annFields = annConfig ? annConfig.fields : {};
    const names = Object.keys(annFields).sort();
     const refs = names.filter((name: string) => annFields[name]?.type === 'ref').map((name: string) => {
       const target = targetName(annFields[name]);
       return target ? `,\n  FOREIGN KEY (${name}) REFERENCES ${target}(id) ON DELETE RESTRICT` : '';
     }).join('');
     statements.push(`CREATE TABLE IF NOT EXISTS ${prefix}_annotation_${family} (\n  annotation_id TEXT PRIMARY KEY${names.length ? `,\n  ${extensionColumns(annFields, names).join(',\n  ')}` : ''},\n  FOREIGN KEY (annotation_id) REFERENCES ${annotation}(id) ON DELETE CASCADE${refs}\n);`);
     for (const name of names.filter((candidate: string) => annFields[candidate]?.type === 'ref')) {
       const target = targetName(annFields[name]);
       const projectField = targetProjectField(annFields[name]);
       if (!target || !projectField) continue;
       const trigger = `${prefix}_annotation_${family}_${name}_project_guard`;
       statements.push(`CREATE TRIGGER IF NOT EXISTS ${trigger} BEFORE INSERT ON ${prefix}_annotation_${family} BEGIN SELECT CASE WHEN (SELECT ${projectField} FROM ${target} WHERE id = NEW.${name}) != (SELECT project_id FROM ${annotation} WHERE id = NEW.annotation_id) THEN RAISE(ABORT, 'annotation relation project mismatch') END; END;`);
     }
  }
  statements.push(
    `CREATE TABLE IF NOT EXISTS ${range} (\n  id INTEGER PRIMARY KEY,\n  document_id TEXT NOT NULL,\n  start_point TEXT NOT NULL CHECK (json_valid(start_point)),\n  end_point TEXT NOT NULL CHECK (json_valid(end_point)),\n  UNIQUE (document_id, start_point, end_point),\n  UNIQUE (id, document_id),\n  FOREIGN KEY (document_id) REFERENCES ${entity}(id) ON DELETE CASCADE\n);`,
    `CREATE TRIGGER IF NOT EXISTS ${prefix}_range_immutable_update BEFORE UPDATE ON ${range} BEGIN SELECT RAISE(ABORT, 'annotated-text ranges are immutable'); END;`,
    `CREATE TABLE IF NOT EXISTS ${membership} (\n  annotation_id TEXT NOT NULL,\n  range_id INTEGER NOT NULL,\n  document_id TEXT NOT NULL,\n  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),\n  PRIMARY KEY (annotation_id, range_id),\n  UNIQUE (annotation_id, ordinal),\n  FOREIGN KEY (annotation_id, document_id) REFERENCES ${annotation}(id, document_id) ON DELETE CASCADE,\n  FOREIGN KEY (range_id, document_id) REFERENCES ${range}(id, document_id) ON DELETE CASCADE\n);`,
    `CREATE TABLE IF NOT EXISTS ${measurement} (\n  id TEXT PRIMARY KEY,\n  document_id TEXT NOT NULL,\n  family TEXT NOT NULL CHECK (family IN (${measurements.map((name) => `'${name}'`).join(', ')})),\n  format_version INTEGER NOT NULL CHECK (format_version > 0),\n  payload TEXT NOT NULL CHECK (json_valid(payload)),\n  FOREIGN KEY (document_id) REFERENCES ${entity}(id) ON DELETE CASCADE\n);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_${prefix}_measurement_once ON ${measurement} (document_id, family);`,
  );
  statements.push(...geometryAnchorStatements({
    prefix,
    annotationTable: annotation,
    families: declaration.annotations.flatMap((entry) => (entry.kind === 'annotation' ? [entry] : [])),
  }));
  return statements;
}

export function annotatedTextAuthoringStreamDDL(entity: string, field: string): string[] {
  const prefix = `${entity}_${field}`;
  return [
    `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_stream (\n  id TEXT PRIMARY KEY,\n  document_id TEXT NOT NULL,\n  principal_type TEXT NOT NULL,\n  principal_id TEXT NOT NULL,\n  created_at TEXT NOT NULL,\n  last_used_at TEXT NOT NULL,\n  expires_at TEXT NOT NULL,\n  FOREIGN KEY (document_id) REFERENCES ${entity}(id) ON DELETE CASCADE\n);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_${prefix}_authoring_stream_doc_principal ON ${prefix}_authoring_stream (document_id, principal_type, principal_id);`,
    `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_lease (\n  id TEXT PRIMARY KEY,\n  stream_id TEXT NOT NULL,\n  client_nonce_hash TEXT NOT NULL,\n  acknowledged_fence INTEGER NOT NULL DEFAULT 0,\n  created_at TEXT NOT NULL,\n  expires_at TEXT NOT NULL,\n  FOREIGN KEY (stream_id) REFERENCES ${prefix}_authoring_stream(id) ON DELETE CASCADE\n);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_${prefix}_authoring_lease_stream_nonce ON ${prefix}_authoring_lease (stream_id, client_nonce_hash);`,
     `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_checkpoint (\n  id TEXT PRIMARY KEY,\n  lease_id TEXT NOT NULL,\n  family_checkpoint TEXT NOT NULL CHECK (json_valid(family_checkpoint)),\n  created_at TEXT NOT NULL,\n  FOREIGN KEY (lease_id) REFERENCES ${prefix}_authoring_lease(id) ON DELETE CASCADE\n);`,
     `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_position (\n  token TEXT PRIMARY KEY,\n  lease_id TEXT NOT NULL,\n  issued_fence INTEGER NOT NULL,\n  checkpoint_id TEXT NOT NULL,\n  visible_at_issue INTEGER NOT NULL DEFAULT 1,\n  redactions TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(redactions)),\n  created_at TEXT NOT NULL,\n  FOREIGN KEY (lease_id) REFERENCES ${prefix}_authoring_lease(id) ON DELETE CASCADE,\n  FOREIGN KEY (checkpoint_id) REFERENCES ${prefix}_authoring_checkpoint(id) ON DELETE RESTRICT\n);`,
    `CREATE INDEX IF NOT EXISTS idx_${prefix}_authoring_position_lease ON ${prefix}_authoring_position (lease_id, issued_fence);`,
    `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_snapshot (\n  id TEXT PRIMARY KEY,\n  lease_id TEXT NOT NULL,\n  fence INTEGER NOT NULL,\n  issued_at TEXT NOT NULL,\n  acknowledged_at TEXT,\n  FOREIGN KEY (lease_id) REFERENCES ${prefix}_authoring_lease(id) ON DELETE CASCADE\n);`,
    `CREATE INDEX IF NOT EXISTS idx_${prefix}_authoring_snapshot_lease ON ${prefix}_authoring_snapshot (lease_id, fence);`,
    `CREATE TABLE IF NOT EXISTS ${prefix}_authoring_snapshot_position (\n  snapshot_id TEXT NOT NULL,\n  position_token TEXT NOT NULL,\n  PRIMARY KEY (snapshot_id, position_token),\n  FOREIGN KEY (snapshot_id) REFERENCES ${prefix}_authoring_snapshot(id) ON DELETE CASCADE,\n  FOREIGN KEY (position_token) REFERENCES ${prefix}_authoring_position(token) ON DELETE CASCADE\n);`,
    `CREATE INDEX IF NOT EXISTS idx_${prefix}_authoring_snapshot_position_token ON ${prefix}_authoring_snapshot_position (position_token, snapshot_id);`,
  ];
}
