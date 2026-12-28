// Last-holder guard (map(…, { keepAtLeast })). A change that would leave a guarded
// role below its minimum is refused with 409. Runs inside the writer's transaction.

import { MEMBER_COLUMN, membershipOwnerCol, membershipTable } from '../scope-sql.ts';

interface FloorDb {
  prepare(sql: string): { get(...args: unknown[]): unknown };
}

export function assertKeepsFloors(
  db: FloorDb,
  entityName: string,
  mapField: string,
  keepAtLeast: Record<string, number>,
  owner: string,
  member: string,
  nextRole: unknown,
): void {
  const table = membershipTable(entityName, mapField);
  const ownerCol = membershipOwnerCol(entityName);
  const current = db
    .prepare(`SELECT role FROM ${table} WHERE ${ownerCol} = ? AND ${MEMBER_COLUMN} = ?`)
    .get(owner, member) as { role?: unknown } | null | undefined;
  for (const [guardRole, floor] of Object.entries(keepAtLeast)) {
    if (current?.role !== guardRole || nextRole === guardRole) continue;
    const held = db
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
