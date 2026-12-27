import { read, write } from '../grant.ts';
import { membershipTable, membershipOwnerCol, MEMBER_COLUMN } from '../scope-sql.ts';
import * as eventHandles from '../event-handle.ts';
import { scopeOf } from '../scope-handle.ts';
import { authorizeFieldOp, dispatchFieldMutation, mapMutationAction } from './shared.ts';
import type {
  FieldDescriptor,
  FieldEntries,
  MutateHandlerInput,
  SideTableHandleInput,
  SideTableProjectionInput,
  SideTableStrategy,
} from './index.ts';

function mapHandle({ record, entityName, fieldName, descriptor, row, principal, dispatch, db, entityOf }: SideTableHandleInput) {
  const table = membershipTable(entityName, fieldName);
  const ownerCol = membershipOwnerCol(entityName);
  const oid = String(row.id);
  const ofDescriptor = descriptor.of;
  const targetDeclaration = ofDescriptor && ofDescriptor.kind === 'value' && ofDescriptor.type === 'ref'
    ? ofDescriptor.target
    : null;
  const hasRole = Array.isArray(descriptor.roles) && descriptor.roles.length > 0;

  const probe = (memberId: unknown) =>
    db
      .prepare(`SELECT 1 FROM ${table} WHERE ${ownerCol} = :owner AND ${MEMBER_COLUMN} = :member`)
      .get({ owner: oid, member: String(memberId) });

  const probeRow = (memberId: unknown) =>
    db
      .prepare(`SELECT * FROM ${table} WHERE ${ownerCol} = :owner AND ${MEMBER_COLUMN} = :member`)
      .get({ owner: oid, member: String(memberId) });

  return {
    set: async (memberId: unknown, { role }: { role?: unknown } = {}) => {
      await authorizeFieldOp(record, fieldName, write, row, principal);
      const mid = String(memberId);
      const existing = probeRow(memberId);
      const operation =
        !existing ? 'add'
        : hasRole && existing.role !== (role ?? null) ? 'setRole'
        : null;
      if (operation === null) return;
      const action = mapMutationAction({
        entityName, fieldName, operation, owner: oid, member: mid, role: role ?? null,
      });
      await dispatchFieldMutation({
        entityName, fieldName, dispatch, principal,
        ...action,
      });
    },
    remove: async (memberId: unknown) => {
      await authorizeFieldOp(record, fieldName, write, row, principal);
      const mid = String(memberId);
      if (!probe(memberId)) return;
      const action = mapMutationAction({
        entityName, fieldName, operation: 'remove', owner: oid, member: mid,
      });
      await dispatchFieldMutation({
        entityName, fieldName, dispatch, principal,
        ...action,
      });
    },
    has: (memberId: unknown) => probe(memberId) !== undefined,
    get: (memberId: unknown) => {
      const mid = String(memberId);
      return db
        .prepare(`SELECT * FROM ${table} WHERE ${ownerCol} = :owner AND ${MEMBER_COLUMN} = :member`)
        .get({ owner: oid, member: mid }) ?? undefined;
    },
    toArray: async () => {
      await authorizeFieldOp(record, fieldName, read, row, principal);
      const selectCols = hasRole ? `${MEMBER_COLUMN} AS member_id, role` : `${MEMBER_COLUMN} AS member_id`;
      const rows = db
        .prepare(`SELECT ${selectCols} FROM ${table} WHERE ${ownerCol} = :owner`)
        .all({ owner: oid });
      const target = targetDeclaration ? entityOf(targetDeclaration) : null;
      if (!target) return rows.map((r) => [null, hasRole ? r.role : null]);
      const targetName = target.name;
      const memberIds = rows.map((r) => r.member_id);
      const members: Record<string, unknown>[] = [];
      for (let i = 0; i < memberIds.length; i += 500) {
        const batch = memberIds.slice(i, i + 500);
        const placeholders = batch.map(() => '?').join(',');
        members.push(...db.prepare(
          `SELECT * FROM ${targetName} WHERE id IN (${placeholders})`,
        ).all(...batch));
      }
      for (const m of members) target.hydrate(m, principal);
      const memberMap = Object.fromEntries(members.map((m) => [m.id as string, m]));
      return rows.map((r) => [memberMap[r.member_id as string] ?? null, hasRole ? r.role : null]);
    },
  };
}

// Last-holder guard (map(…, { keepAtLeast })). A change that would leave a guarded
// role below its minimum is refused with 409 before any event is written. Reads
// the current rows through the dispatch transaction's db. Without that db the
// guard cannot run, so it fails closed.
function assertKeepsFloors(
  input: MutateHandlerInput,
  entityName: string,
  mapField: string,
  keepAtLeast: Record<string, number>,
  owner: string,
  member: string,
  nextRole: unknown,
): void {
  if (!input.db) throw Object.assign(new Error(`${entityName}.${mapField} guard needs a database`), { status: 500 });
  const table = membershipTable(entityName, mapField);
  const ownerCol = membershipOwnerCol(entityName);
  const current = input.db
    .prepare(`SELECT role FROM ${table} WHERE ${ownerCol} = ? AND ${MEMBER_COLUMN} = ?`)
    .get(owner, member) as { role?: unknown } | undefined;
  for (const [guardRole, floor] of Object.entries(keepAtLeast)) {
    if (current?.role !== guardRole || nextRole === guardRole) continue;
    const held = input.db
      .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${ownerCol} = ? AND role = ?`)
      .get(owner, guardRole) as { n: number };
    if (held.n <= floor) {
      throw Object.assign(
        new Error(`${entityName}.${mapField} must keep at least ${floor} member(s) with role '${guardRole}'`),
        { status: 409 },
      );
    }
  }
}

function mapMutateHandlers(entityName: string, fieldEntries: FieldEntries): Record<string, (input: MutateHandlerInput) => unknown> {
  const handlers: Record<string, (input: MutateHandlerInput) => unknown> = {};
  for (const [mapField, descriptor] of fieldEntries) {
    const hasRole = Array.isArray(descriptor.roles) && descriptor.roles.length > 0;
    const floors = descriptor.keepAtLeast as Record<string, number> | undefined;
    const requireOwnerMember = (payload: Record<string, unknown> | null | undefined) => {
      const { owner, member } = payload ?? {};
      if (owner == null || member == null) {
        throw Object.assign(
          new Error(`${entityName}.${mapField} action requires owner + member`),
          { status: 400 },
        );
      }
      return { owner: String(owner), member: String(member) };
    };
    handlers[`${entityName}.${mapField}.add`] = ({ payload }) => {
      const { owner, member } = requireOwnerMember(payload);
      const handle = eventHandles.native(entityName, mapField, 'added');
      return [{
        handle,
        type: handle.type,
        scope: scopeOf(entityName, owner).key,
        data: { owner, member, role: hasRole ? (payload?.role ?? null) : undefined },
      }];
    };
    handlers[`${entityName}.${mapField}.setRole`] = (input) => {
      const { payload } = input;
      const { owner, member } = requireOwnerMember(payload);
      if (!hasRole) {
        throw Object.assign(new Error(`${entityName}.${mapField}.setRole on a role-less map`), { status: 400 });
      }
      if (floors) assertKeepsFloors(input, entityName, mapField, floors, owner, member, payload?.role ?? null);
      const handle = eventHandles.native(entityName, mapField, 'roleChanged');
      return [{
        handle,
        type: handle.type,
        scope: scopeOf(entityName, owner).key,
        data: { owner, member, role: payload?.role ?? null },
      }];
    };
    handlers[`${entityName}.${mapField}.remove`] = (input) => {
      const { payload } = input;
      const { owner, member } = requireOwnerMember(payload);
      if (floors) assertKeepsFloors(input, entityName, mapField, floors, owner, member, null);
      const handle = eventHandles.native(entityName, mapField, 'removed');
      return [{
        handle,
        type: handle.type,
        scope: scopeOf(entityName, owner).key,
        data: { owner, member },
      }];
    };
  }
  return handlers;
}

function mapProjectionApply({ entityName, fieldEntries, handle, event, db }: SideTableProjectionInput): boolean {
  const reconcileAccessRequest = (fieldName: string, owner: string, member: string, role: unknown) => {
    if (typeof role !== 'string') return;
    const candidates = fieldEntries.filter(([, candidate]) =>
      candidate.of?.type === 'ref'
      && candidate.of.target === 'User'
      && candidate.roles?.includes(role));
    if (candidates.length !== 1 || candidates[0][0] !== fieldName) return;
    const descriptor = fieldEntries.find(([name]) => name === fieldName)?.[1];
    if (descriptor?.of?.type !== 'ref' || descriptor.of.target !== 'User' || !descriptor.roles?.length) return;
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'AccessRequest'").get()) return;

    const requests = db.prepare(
      "SELECT id, role FROM AccessRequest WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'",
    ).all(entityName, owner, member) as Array<{ id: string; role: string }>;
    for (const request of requests) {
      const requestCandidates = fieldEntries.filter(([, candidate]) =>
        candidate.of?.type === 'ref'
        && candidate.of.target === 'User'
        && candidate.roles?.includes(request.role));
      if (requestCandidates.length !== 1 || requestCandidates[0][0] !== fieldName) continue;
      db.prepare("UPDATE AccessRequest SET status = 'resolved' WHERE id = ? AND status = 'pending'").run(request.id);
    }
  };
  for (const [mapField, descriptor] of fieldEntries) {
    if (handle.kind !== eventHandles.EventKind.native) continue;
    if (handle.field !== mapField) continue;
    const sideTable = membershipTable(entityName, mapField);
    const ownerCol = membershipOwnerCol(entityName);
    const hasRole = Array.isArray(descriptor.roles) && descriptor.roles.length > 0;
    if (handle.nativeName === 'added') {
      const cols = [ownerCol, MEMBER_COLUMN];
      const vals = [':owner', ':member'];
      const params: Record<string, unknown> = { owner: String(event.data?.owner), member: String(event.data?.member) };
      if (hasRole) { cols.push('role'); vals.push(':role'); params.role = event.data?.role ?? null; }
      db.prepare(`INSERT INTO ${sideTable} (${cols.join(', ')}) VALUES (${vals.join(', ')})`).run(params);
      reconcileAccessRequest(mapField, String(params.owner), String(params.member), params.role);
      return true;
    }
    if (handle.nativeName === 'roleChanged' && hasRole) {
      db.prepare(`UPDATE ${sideTable} SET role = :role WHERE ${ownerCol} = :owner AND ${MEMBER_COLUMN} = :member`)
        .run({ owner: String(event.data?.owner), member: String(event.data?.member), role: event.data?.role ?? null });
      reconcileAccessRequest(mapField, String(event.data?.owner), String(event.data?.member), event.data?.role);
      return true;
    }
    if (handle.nativeName === 'removed') {
      db.prepare(`DELETE FROM ${sideTable} WHERE ${ownerCol} = :owner AND ${MEMBER_COLUMN} = :member`)
        .run({ owner: String(event.data?.owner), member: String(event.data?.member) });
      return true;
    }
  }
  return false;
}

function mapDDL(entityName: string, fieldName: string, descriptor: FieldDescriptor): string {
  const tableName = `${entityName}_${fieldName}`;
  const ownerCol = `${entityName}_id`;
  const cols = [`${ownerCol} TEXT NOT NULL`, 'member_id TEXT NOT NULL'];
  if (Array.isArray(descriptor.roles) && descriptor.roles.length > 0) {
    cols.push('role TEXT NOT NULL');
  }
  cols.push(`PRIMARY KEY (${ownerCol}, member_id)`);
  return `CREATE TABLE IF NOT EXISTS ${tableName} (\n  ${cols.join(',\n  ')}\n);`;
}

const MAP_SIDE_TABLE_STRATEGY: SideTableStrategy = Object.freeze({
  matches: (descriptor: FieldDescriptor) => descriptor.kind === 'store' && descriptor.type === 'map',
  handle: mapHandle,
  eventTypes: (entityName: string, fieldEntries: FieldEntries) => fieldEntries.flatMap(([fieldName]) => [
    eventHandles.native(entityName, fieldName, 'added').type,
    eventHandles.native(entityName, fieldName, 'roleChanged').type,
    eventHandles.native(entityName, fieldName, 'removed').type,
  ]),
  mutateHandlers: mapMutateHandlers,
  projectionApply: mapProjectionApply,
  ddl: mapDDL,
});

export { MAP_SIDE_TABLE_STRATEGY };
