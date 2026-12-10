// Framework-owned FTS / vector / hybrid search routes. Hit admission runs
// through the SAME entity adapter REST uses; unresolvable hits fail closed.
// The route admits a raw batch before slicing the caller's window and refills
// across batches, so a denied hit never shortens a page. Hybrid fusion is read
// at a fixed depth, which keeps concatenated batches over ONE ranking; a failed
// batch is disclosed as a failure, never as exhausted results.

import type { Principal } from './principal.ts';
import { collapseForAdmission, anonymous } from './principal.ts';
import { requireUser } from './route-gate.ts';
import { rawRow } from './entity/query.ts';
import type { CrudEntity } from './http-crud-dispatch.ts';
import type { EntityRecord } from './row-grant.ts';
import type { AuthorizationAdapter } from './authorization-adapter.ts';
import { hybridSearch, type SearchPluginRegistry } from './search-plugin.ts';
import {
  searchStalenessOf,
  searchPageWindow,
  SEARCH_MAX_RESULTS_CAP,
  SEARCH_MAX_WINDOW,
} from './search-response.ts';
import type { SearchRegistry } from './app.ts';
import { sendJson, type HttpResponseLike } from './http-response.ts';
import {
  type FrameworkApp,
  type FrameworkRequest,
  reject,
  readJsonObjectBody,
  queryAuthorization,
  admitQueryGate,
} from './http-routes-shared.ts';

type SearchMode = 'fts' | 'vector' | 'hybrid';

// Client-safe error surface: authored client-validation errors (the
// RangeError family — SearchWindowValidationError, RRF k/weight checks)
// carry safe messages worth returning. Everything else — raw SQLite/engine
// errors naming generation tables, codes, or paths — collapses to the
// generic fallback; detail stays server-side (registry lastError, logs).
function clientErrorMessage(err: unknown, fallback: string): string {
  return err instanceof RangeError ? err.message : fallback;
}

function resolveSearchMode(body: Record<string, unknown>): SearchMode | null {
  if (body.mode !== undefined) {
    return body.mode === 'fts' || body.mode === 'vector' || body.mode === 'hybrid' ? body.mode : null;
  }
  if (body.sources !== undefined && body.sources !== null && typeof body.sources === 'object') return 'hybrid';
  if (body.vector !== undefined) return 'vector';
  return 'fts';
}

// A vector query object. A `query` object wins verbatim (it may carry model,
// vector, scope, or scopeId); otherwise the flat `vector`/`model` fields form
// the plugin's `{ model, vector }` query shape.
function vectorQueryOf(body: Record<string, unknown>): Record<string, unknown> {
  if (body.query !== undefined && body.query !== null && typeof body.query === 'object' && !Array.isArray(body.query)) {
    return body.query as Record<string, unknown>;
  }
  const query: Record<string, unknown> = {};
  if (body.vector !== undefined) query.vector = body.vector;
  if (body.model !== undefined) query.model = body.model;
  return query;
}

function searchScope(body: Record<string, unknown>): Record<string, unknown> {
  const scope: Record<string, unknown> = {};
  if (body.scopeId !== undefined) scope.scopeId = body.scopeId;
  if (body.scope !== undefined) scope.scope = body.scope;
  return scope;
}

// The caller's requested page window. The route — not the registry call that
// happens to fetch a batch — owns the final window, because hits are admitted
// here before any slice is disclosed. The registry still owns its own window
// for each batch fetch.
function searchWindow(body: Record<string, unknown>): { readonly offset: number; readonly limit: number } {
  return searchPageWindow({
    ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
    ...(typeof body.offset === 'number' ? { offset: body.offset } : {}),
  });
}

// Resolve the source row a search hit must be re-authorized against. A derived
// plugin hit carries explicit provenance for the CURRENT parent row it was
// admitted against; otherwise the hit came from its source entity directly.
// A fused (hybrid) hit wraps the plugin hit under `hit`, so provenance is read
// from either level.
function fenceCell(value: unknown): string | null {
  if (typeof value === 'string') return value.length > 0 ? value : null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

interface DerivedHitFence {
  readonly entity: CrudEntity;
  readonly id: string;
  readonly projectId: string | null;
  readonly revision: string | null;
  readonly parentProjectField: string;
  readonly parentRevisionField: string;
  readonly parentOwns?: (row: Readonly<Record<string, unknown>>) => boolean;
}

function searchHitAuthorization(
  app: FrameworkApp,
  hit: unknown,
  indices: readonly string[],
): { readonly entity: CrudEntity; readonly id: string; readonly derivedFence?: Omit<DerivedHitFence, 'entity' | 'id'> } | undefined {
  if (!app.entities) return undefined;
  const outer = hit !== null && typeof hit === 'object' ? hit as Record<string, unknown> : null;
  if (!outer) return undefined;
  const nested = outer.hit !== null && typeof outer.hit === 'object' ? outer.hit as Record<string, unknown> : null;
  const plugins = (app as { searchPlugins?: SearchPluginRegistry }).searchPlugins;

  // Explicit provenance wins and is fail-closed: if it names an entity this
  // app does not know, the hit is not re-labeled with a guessed source.
  for (const record of [outer, nested]) {
    if (!record) continue;
    const entityName = record.authorizationEntity;
    const rowId = searchRowId(record.authorizationRowId);
    if (typeof entityName === 'string' && entityName.length > 0 && rowId !== null) {
      const entity = app.entities.get(entityName);
      if (!entity) return undefined;
      let parentProjectField = 'projectId';
      let parentRevisionField = 'revision';
      let parentOwns: ((row: Readonly<Record<string, unknown>>) => boolean) | undefined;
      for (const index of indices) {
        const plugin = typeof plugins?.get === 'function' ? plugins.get(index) as {
          parentSource?: { entity?: string; parentProjectField?: string; parentRevisionField?: string; owns?: (row: Readonly<Record<string, unknown>>) => boolean };
        } | undefined : undefined;
        if (plugin?.parentSource?.entity === entityName) {
          if (typeof plugin.parentSource.parentProjectField === 'string') parentProjectField = plugin.parentSource.parentProjectField;
          if (typeof plugin.parentSource.parentRevisionField === 'string') parentRevisionField = plugin.parentSource.parentRevisionField;
          if (typeof plugin.parentSource.owns === 'function') parentOwns = plugin.parentSource.owns;
          break;
        }
      }
      return {
        entity,
        id: rowId,
        derivedFence: {
          projectId: fenceCell(record.projectId),
          revision: fenceCell(record.sourceRevision),
          parentProjectField,
          parentRevisionField,
          parentOwns,
        },
      };
    }
  }

  const id = searchHitId(hit);
  if (id === null) return undefined;
  const candidates: string[] = [];
  const explicit = outer.entity;
  if (typeof explicit === 'string') candidates.push(explicit);
  for (const index of indices) {
    const plugin = typeof plugins?.get === 'function' ? plugins.get(index) : undefined;
    const interest = plugin?.sourceInterests?.[0];
    if (interest && typeof interest.entity === 'string') candidates.push(interest.entity);
  }
  for (const name of candidates) {
    const entity = app.entities.get(name);
    if (entity) return { entity, id };
  }
  return undefined;
}

// A hit's source row id. Plugin hits carry `id`; fused (hybrid) hits carry `key`
// and wrap the plugin hit under `hit`.
function searchRowId(value: unknown): string | null {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return null;
}

function searchHitId(hit: unknown): string | null {
  if (!hit || typeof hit !== 'object') return null;
  const record = hit as Record<string, unknown>;
  const nested = record.hit && typeof record.hit === 'object' ? record.hit as Record<string, unknown> : null;
  for (const candidate of [record.id, record.key, nested?.id, nested?.key]) {
    const id = searchRowId(candidate);
    if (id !== null) return id;
  }
  return null;
}

// Per-hit row admission through the SAME entity adapter REST uses. A hit whose
// source entity cannot be resolved, whose row is already gone, or whose id is
// missing is DROPPED — an unverifiable hit is never disclosed. A resolvable row
// goes through the adapter, so an injected denying adapter filters hits like a
// REST list. There is no pass-through branch for an unresolvable hit.
async function admitSearchHitsByEntity(
  app: FrameworkApp,
  authorization: AuthorizationAdapter,
  hits: readonly unknown[],
  principal: Principal,
  indices: readonly string[],
): Promise<unknown[]> {
  const admitted: unknown[] = [];
  for (const hit of hits) {
    const source = searchHitAuthorization(app, hit, indices);
    const stored = source !== undefined ? rawRow(app.db, source.entity.name, source.id) : undefined;
    // Fail closed: no source row, no id, or a row that vanished since the
    // index snapshot means this hit cannot be re-authorized. Drop it rather
    // than disclose a stale or plugin-forged row body.
    if (source === undefined || !stored) continue;
    const { entity, id, derivedFence } = source;
    const row = typeof entity.deserializeRow === 'function'
      ? entity.deserializeRow({ ...stored })
      : stored;
    // Re-verify the derived hit's projectId and sourceRevision fence against
    // the CURRENT parent row before disclosing, even when the principal can
    // read the updated parent.
    if (derivedFence !== undefined) {
      if (derivedFence.projectId === null || derivedFence.revision === null) continue;
      const currentProject = fenceCell((row as Record<string, unknown>)[derivedFence.parentProjectField]);
      const currentRevision = fenceCell((row as Record<string, unknown>)[derivedFence.parentRevisionField]);
      if (currentProject !== derivedFence.projectId || currentRevision !== derivedFence.revision) continue;
      if (derivedFence.parentOwns !== undefined) {
        let owned = false;
        try {
          owned = derivedFence.parentOwns(row as Record<string, unknown>) === true;
        } catch {
          owned = false;
        }
        if (!owned) continue;
      }
    }
    const decision = await authorization.admit({
      category: 'entity',
      verb: 'read',
      principal,
      entity: entity as unknown as EntityRecord,
      row,
      resourceId: id,
    });
    if (decision.admitted) admitted.push(hit);
  }
  return admitted;
}

// The closed metadata every batch outcome exposes. A batch that did not
// complete is a FAILURE, never a short page: returning it would let a timeout
// or a cancelled scan masquerade as exhausted results.
interface SearchBatchMeta {
  readonly ok: boolean;
  readonly cancelled?: boolean;
  readonly timedOut?: boolean;
  readonly lastError?: { readonly message?: string } | null;
}

// Admit before slicing. Fetch raw-ranked batches from the SAME search
// lifecycle, keep only rows the entity adapter admits, and only then apply the
// caller's offset/limit. A denied top hit therefore cannot shorten the page:
// scanning continues until the authorized page is full or the ranked results
// are exhausted. Each batch is a bounded registry request, so the plugin still
// owns retrieval and the route owns neither a second index nor a second auth
// engine. `truncated` discloses a window cut short by the raw scan bound; a
// failed batch returns its own outcome with no partial hits.
async function admittedSearchPage<Meta extends SearchBatchMeta>(
  app: FrameworkApp,
  authorization: AuthorizationAdapter,
  principal: Principal,
  indices: readonly string[],
  fetchPage: (offset: number, limit: number) => Promise<{ readonly hits: readonly unknown[]; readonly meta: Meta; readonly truncated?: boolean }>,
  window: { readonly offset: number; readonly limit: number },
): Promise<{ readonly hits: unknown[]; readonly meta: Meta | null; readonly truncated: boolean }> {
  const target = window.offset + window.limit;
  let batchSize = Math.min(SEARCH_MAX_RESULTS_CAP, Math.max(window.limit, window.limit * 4));
  const admitted: unknown[] = [];
  let meta: Meta | null = null;
  let rawOffset = 0;
  let poolTruncated = false;
  while (admitted.length < target) {
    if (rawOffset >= SEARCH_MAX_WINDOW) {
      return { hits: admitted.slice(window.offset, window.offset + window.limit), meta, truncated: true };
    }
    const batch = Math.min(batchSize, SEARCH_MAX_WINDOW - rawOffset);
    const page = await fetchPage(rawOffset, batch);
    if (!page.meta.ok) {
      return { hits: [], meta: page.meta, truncated: false };
    }
    if (meta === null) meta = page.meta;
    if (page.truncated) poolTruncated = true;
    if (page.hits.length === 0) break;
    const admittedBatch = await admitSearchHitsByEntity(app, authorization, page.hits, principal, indices);
    admitted.push(...admittedBatch);
    rawOffset += page.hits.length;
    if (page.hits.length < batch) break;
    // Denials consumed a full batch without filling the page: widen the next
    // batch so a heavily filtered index does not degrade into many tiny scans.
    if (admitted.length < target) batchSize = Math.min(SEARCH_MAX_RESULTS_CAP, batchSize * 2);
  }
  return {
    hits: admitted.slice(window.offset, window.offset + window.limit),
    meta,
    truncated: poolTruncated && admitted.length < target,
  };
}

// POST /search — FTS5, Float32 vector, or hybrid RRF retrieval over the app's
// registered search registry. Fail closed: requireUser admission, unknown index
// → 404, malformed payload → 400. Results carry the registry-derived staleness
// stamp, never a plugin-supplied one.
export async function handleSearchRoute(
  app: FrameworkApp | null | undefined,
  req: FrameworkRequest,
  res: HttpResponseLike,
  principal: Principal | null | undefined,
): Promise<boolean> {
  if (req.method !== 'POST') return false;
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/search') return false;
  if (!app) { reject(res, 404, 'not found'); return true; }

  const registry = (app as { searchRegistry?: SearchRegistry; searchPlugins?: SearchPluginRegistry }).searchRegistry
    ?? (app as { searchPlugins?: SearchPluginRegistry }).searchPlugins;
  if (!registry || (typeof (registry as SearchRegistry).search !== 'function' && typeof (registry as SearchRegistry).hybridSearch !== 'function')) {
    reject(res, 404, 'search is not engaged');
    return true;
  }

  const admitted = collapseForAdmission(principal ?? anonymous);
  const authorization = queryAuthorization(app);
  if (!await admitQueryGate(authorization, requireUser(), admitted)) {
    reject(res, 401, 'unauthorized');
    return true;
  }

  const body = await readJsonObjectBody(req, res);
  if (body === null) return true;

  const mode = resolveSearchMode(body);
  if (mode === null) { reject(res, 400, 'unknown search mode'); return true; }
  const registryHasIndex = (index: unknown): boolean => {
    if (typeof index !== 'string' || index.length === 0) return false;
    const has = (registry as SearchRegistry).has;
    return typeof has === 'function' ? has.call(registry, index) : true;
  };

  let window: { readonly offset: number; readonly limit: number };
  try {
    window = searchWindow(body);
  } catch (err) {
    reject(res, 400, clientErrorMessage(err, 'invalid search window'));
    return true;
  }

  if (mode === 'hybrid') {
    const sources = (body.sources ?? {}) as Record<string, unknown>;
    const sourceId = (value: unknown): string | undefined => {
      if (typeof value === 'string' && value.length > 0) return value;
      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (typeof record.index === 'string') return record.index;
        if (typeof record.pluginId === 'string') return record.pluginId;
      }
      return undefined;
    };
    const ftsIndex = sourceId(sources.fts);
    const vectorIndex = sourceId(sources.vector);
    if (!ftsIndex || !vectorIndex) {
      reject(res, 400, 'hybrid search requires sources.fts and sources.vector');
      return true;
    }
    if (!registryHasIndex(ftsIndex) || !registryHasIndex(vectorIndex)) {
      reject(res, 404, 'unknown search index');
      return true;
    }
    const weights = (body.weights ?? {}) as Record<string, unknown>;
    const ftsSource = sources.fts as Record<string, unknown> | undefined;
    const vectorSource = sources.vector as Record<string, unknown> | undefined;
    const ftsQuery = ftsSource?.query ?? body.query;
    const vectorQuery = vectorSource?.query ?? vectorQueryOf(body);
    const shared = {
      principal: admitted,
      fts: {
        pluginId: ftsIndex,
        index: ftsIndex,
        query: ftsQuery,
        ...(weights.fts !== undefined ? { weight: weights.fts } : {}),
      },
      vector: {
        pluginId: vectorIndex,
        index: vectorIndex,
        query: vectorQuery,
        ...(weights.vector !== undefined ? { weight: weights.vector } : {}),
      },
      ...(body.k !== undefined ? { k: body.k } : {}),
      ...searchScope(body),
    };
    try {
      const page = await admittedSearchPage(
        app,
        authorization,
        admitted,
        [ftsIndex, vectorIndex],
        async (offset, limit) => {
          const request = { ...shared, offset, limit };
          const next = typeof (registry as SearchRegistry).hybridSearch === 'function'
            ? await (registry as SearchRegistry).hybridSearch!(request)
            : await hybridSearch({ registry: registry as SearchPluginRegistry, ...request } as never);
          return { hits: next.hits ?? [], meta: next, truncated: next.truncated === true };
        },
        window,
      );
      const result = page.meta;
      if (result === null) {
        reject(res, 400, 'hybrid search did not return a result');
        return true;
      }
      // A failed batch (timeout, cancellation, branch error) is disclosed as a
      // failed result, never as an exhausted page.
      const failure = result.ok === true
        ? null
        : result.outcomes?.fts?.lastError ?? result.outcomes?.vector?.lastError ?? null;
      sendJson(res, 200, {
        ok: result.ok,
        mode: 'hybrid',
        staleness: result.staleness,
        hits: page.hits,
        totalCandidates: result.totalCandidates,
        k: result.k,
        cancelled: result.cancelled === true,
        timedOut: result.timedOut === true,
        truncated: page.truncated,
        ...(failure ? { error: 'hybrid search failed' } : {}),
      });
    } catch (err) {
      reject(res, 400, clientErrorMessage(err, 'invalid hybrid search request'));
      return true;
    }
    return true;
  }

  const index = body.index;
  if (typeof index !== 'string' || index.length === 0) {
    reject(res, 400, 'index is required');
    return true;
  }
  if (!registryHasIndex(index)) { reject(res, 404, 'unknown search index'); return true; }

  const request = {
    query: mode === 'vector' ? vectorQueryOf(body) : body.query,
    principal: admitted,
    ...searchScope(body),
  };
  try {
    const page = await admittedSearchPage(
      app,
      authorization,
      admitted,
      [index],
      async (offset, limit) => {
        const outcome = await (registry as SearchRegistry).search(index, { ...request, offset, limit });
        return { hits: outcome.result?.hits ?? [], meta: outcome, truncated: outcome.result?.truncated === true };
      },
      window,
    );
    const outcome = page.meta;
    if (outcome === null) {
      reject(res, 400, 'search did not return a result');
      return true;
    }
    if (!outcome.ok && !outcome.cancelled && !outcome.timedOut && outcome.lastError) {
      reject(res, 400, 'invalid search request');
      return true;
    }
    sendJson(res, 200, {
      ok: outcome.ok,
      mode,
      index,
      generation: outcome.generation,
      staleness: searchStalenessOf(outcome.state),
      hits: page.hits,
      cancelled: outcome.cancelled === true,
      timedOut: outcome.timedOut === true,
      truncated: page.truncated,
      ...(outcome.lastError ? { error: 'search failed' } : {}),
    });
  } catch (err) {
    reject(res, 400, clientErrorMessage(err, 'invalid search request'));
    return true;
  }
  return true;
}
