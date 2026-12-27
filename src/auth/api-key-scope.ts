// Scoped API-key authority: may this principal create a key limited to one
// entity and role? The creator must hold admin authority on that entity's rows
// within their own scope, and the role must be declared on the entity.
import { rowAdminAuthority } from './invitation.ts';
import { isValidApiKeyEntityName } from './session.ts';
import type { DbHandle } from '../driver.ts';
import type { Principal } from '../principal.ts';

export interface ApiKeyTargetEntity {
  name: string;
  fields?: Record<string, { type?: string; kind?: string; role?: unknown; roles?: unknown }>;
  registry?: Record<string, unknown>;
  scopeFilter?: (principal: Principal) => { sql: string; params: Record<string, unknown> };
  deserializeRow?: (row: unknown) => Record<string, unknown>;
}

function declaredEntityRoles(target: ApiKeyTargetEntity): Set<string> {
  const roles = new Set<string>();
  for (const descriptor of Object.values(target.fields ?? {})) {
    if (descriptor?.type === 'ref' && typeof descriptor.role === 'string') {
      roles.add(descriptor.role);
    }
    if (descriptor?.kind === 'store' && descriptor.type === 'map' && Array.isArray(descriptor.roles)) {
      for (const r of descriptor.roles) {
        if (typeof r === 'string') roles.add(r);
      }
    }
  }
  for (const checkName of Object.keys(target.registry ?? {})) {
    roles.add(checkName);
  }
  return roles;
}

export async function authorizeScopedApiKey({
  target,
  role,
  principal,
  db,
}: {
  target: ApiKeyTargetEntity;
  role: string | null;
  principal: Principal;
  db: DbHandle;
}): Promise<{ ok: true } | { ok: false; status: 400 | 403; message: string }> {
  if (
    !isValidApiKeyEntityName(target.name)
    || typeof target.scopeFilter !== 'function'
    || typeof target.deserializeRow !== 'function'
  ) {
    return { ok: false, status: 403, message: `not authorized to create an API key for entity '${target.name}'` };
  }
  let storedRows: Record<string, unknown>[];
  try {
    const { sql: where, params: scopeParams } = target.scopeFilter(principal);
    storedRows = db.prepare(`SELECT * FROM ${target.name} AS t0 WHERE ${where}`).all(scopeParams) as Record<string, unknown>[];
  } catch {
    return { ok: false, status: 403, message: `not authorized to create an API key for entity '${target.name}'` };
  }
  let hasAdmin = false;
  const adminCapabilities = new Set<string>();
  for (const storedRow of storedRows) {
    try {
      const row = target.deserializeRow({ ...storedRow });
      const verdict = await rowAdminAuthority(target as Parameters<typeof rowAdminAuthority>[0], row, principal);
      if (verdict.admin) {
        hasAdmin = true;
        for (const capability of verdict.capabilities) {
          adminCapabilities.add(capability);
        }
      }
    } catch {
      // Fail closed on any row whose grant evaluation throws.
    }
  }
  if (!hasAdmin) {
    return { ok: false, status: 403, message: `admin authority on '${target.name}' is required to create a scoped API key` };
  }
  if (role !== null) {
    const allowedRoles = declaredEntityRoles(target);
    if (!allowedRoles.has(role) && !adminCapabilities.has(role)) {
      return { ok: false, status: 400, message: `role '${role}' is not valid on '${target.name}'` };
    }
  }
  return { ok: true };
}
