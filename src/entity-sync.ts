// entity-sync.ts — dispatch-level idempotent row sync for host backfills.
//
// Hosts migrating legacy rows into Workbench entities hand-rolled the same
// recipe: deterministic action ids (so a re-run dedupes instead of
// double-creating), find-by-id, diff, then create-or-update dispatch.
// This module is that recipe over the public app surface; row shaping
// (which legacy columns become which payload fields) stays host policy.

import { createHash } from 'node:crypto';

export interface EntitySyncDispatchRequest {
  readonly actionId: string;
  readonly type: string;
  readonly scope?: string;
  readonly principal: unknown;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type EntitySyncDispatchResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly failure: { readonly message: string } };

export interface EntitySyncApp {
  entity(name: string): {
    findByIdFor(id: string, principal: unknown): Promise<Readonly<Record<string, unknown>> | null>;
  };
  dispatch(request: EntitySyncDispatchRequest): Promise<EntitySyncDispatchResult>;
}

export function deterministicActionId(kind: string, ...parts: unknown[]): string {
  const digest = createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
  return `sync-${kind}-${digest}`;
}

export async function dispatchOrThrow(app: EntitySyncApp, request: EntitySyncDispatchRequest): Promise<void> {
  const result = await app.dispatch(request);
  if (!result.ok) {
    throw new Error(`Workbench ${request.type} failed: ${result.failure.message}`);
  }
}

function rowDiffers(existing: Readonly<Record<string, unknown>>, desired: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(desired).some(([key, value]) => !Object.is(existing[key], value));
}

export async function upsertEntityRow(
  app: EntitySyncApp,
  input: {
    readonly entity: string;
    readonly id: string;
    readonly row: Readonly<Record<string, unknown>>;
    readonly scope?: string;
    readonly principal: unknown;
  },
): Promise<'created' | 'updated' | 'unchanged'> {
  const existing = await app.entity(input.entity).findByIdFor(input.id, input.principal);
  if (existing === null) {
    await dispatchOrThrow(app, {
      actionId: deterministicActionId(`${input.entity}-create`, input.entity, input.id, input.row),
      type: `${input.entity}.create`,
      ...(input.scope !== undefined ? { scope: input.scope } : {}),
      principal: input.principal,
      payload: { id: input.id, ...input.row },
    });
    return 'created';
  }
  if (!rowDiffers(existing, input.row)) return 'unchanged';
  await dispatchOrThrow(app, {
    actionId: deterministicActionId(`${input.entity}-update`, input.entity, input.id, input.row),
    type: `${input.entity}.update`,
    ...(input.scope !== undefined ? { scope: input.scope } : {}),
    principal: input.principal,
    payload: { id: input.id, ...input.row },
  });
  return 'updated';
}
