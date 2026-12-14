// test-harness.ts — the in-memory app boot recipe every consumer test
// hand-copied: in-memory database, header-driven fixture principal,
// live-delivery attach, schema preparation, ephemeral-port listen, and a
// query client that speaks as any fixture user. Domain seeding (which
// rows to dispatch after boot) stays with the host test.

import workbench from './app.ts';
import { principal, type Principal } from './principal.ts';
import { openSqliteDatabase, type SqliteDatabase } from './sqlite-driver.ts';
// The query client ships in the separate @workbench/client package, which
// the packed core tarball deliberately excludes — a static import of the
// public leaf would break every packed consumer at load time. Load it
// lazily at harness creation: the installed package first, then the
// in-repo public leaf (workbench's own test runs have no self-install).
type QueryClientFactory = (options: { readonly baseUrl: string; readonly fetchImpl: typeof fetch }) => unknown;

async function loadQueryClientFactory(): Promise<QueryClientFactory | null> {
  try {
    const clientPkg = await import('@workbench/client');
    if (typeof clientPkg.createQueryClient === 'function') return clientPkg.createQueryClient as QueryClientFactory;
  } catch {
    // fall through to the in-repo leaf
  }
  try {
    // @ts-expect-error -- hand-maintained public leaf; types live in client.d.ts
    const leaf = await import('../public/workbench-client-auth.mjs');
    if (typeof leaf.createQueryClient === 'function') return leaf.createQueryClient as QueryClientFactory;
  } catch {
    return null;
  }
  return null;
}

export interface WorkbenchTestHarnessOptions {
  readonly entities: readonly unknown[];
  /** Existing handle to share; the harness opens (and closes) its own in-memory database when omitted. */
  readonly db?: unknown;
  /** Fixture user assumed when the request carries no x-test-user header. */
  readonly defaultUser?: string;
  /** Silence app logging (level: error). */
  readonly quiet?: boolean;
}

export interface WorkbenchTestHarness {
  readonly app: ReturnType<typeof workbench>;
  readonly db: unknown;
  readonly origin: string;
  principalOf(request: { readonly headers: unknown }): Principal;
  principal(userId: string): Principal;
  queryAs<TClient = unknown>(userId: string): TClient;
  close(): Promise<void>;
}

function headerValue(headers: unknown, name: string): string | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const record = headers as Record<string, unknown> & { get?: (key: string) => string | null };
  if (typeof record.get === 'function') return record.get(name) ?? undefined;
  const titled = name.replace(/(^|-)([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  const raw = record[name] ?? record[titled];
  if (Array.isArray(raw)) return typeof raw[0] === 'string' ? raw[0] : undefined;
  return typeof raw === 'string' ? raw : undefined;
}

export async function createWorkbenchTestHarness(options: WorkbenchTestHarnessOptions): Promise<WorkbenchTestHarness> {
  const defaultUser = options.defaultUser ?? 'alice';
  const ownsDb = options.db === undefined;
  const db = (options.db ?? openSqliteDatabase(':memory:')) as SqliteDatabase;
  const app = workbench({
    db: db as never,
    entities: options.entities as never,
    ...(options.quiet ? { log: { level: 'error' } } : {}),
  });
  const principalFor = (userId: string): Principal => principal({ type: 'user', id: userId, attributes: {} });
  const principalOf = (request: { readonly headers: unknown }): Principal =>
    principalFor(headerValue(request.headers, 'x-test-user') ?? defaultUser);
  for (const entity of options.entities) {
    const name = (entity as { readonly name?: unknown })?.name;
    if (typeof name === 'string' && name) app.mount(`/${name}`, entity as never);
  }
  app.attachLiveDelivery({ principalOf });
  await app.prepareSchema();
  app.listen(0, { principalOf });
  await app.ready;

  const address = app.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  if (!port) throw new Error('Test harness server did not bind a port');
  const origin = `http://127.0.0.1:${port}`;
  const queryClientFactory = await loadQueryClientFactory();

  return {
    app,
    db,
    origin,
    principalOf,
    principal: principalFor,
    queryAs<TClient = unknown>(userId: string): TClient {
      if (!queryClientFactory) {
        throw new Error('createWorkbenchTestHarness queryAs needs @workbench/client installed alongside workbench');
      }
      const fetchWithPrincipal: typeof fetch = Object.assign(
        async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => fetch(input, {
          ...init,
          headers: { ...(init?.headers ?? {}), 'x-test-user': userId },
        }),
        { preconnect: (fetch as unknown as { preconnect?: unknown }).preconnect },
      ) as typeof fetch;
      return queryClientFactory({ baseUrl: origin, fetchImpl: fetchWithPrincipal }) as TClient;
    },
    async close() {
      app.httpServer?.closeAllConnections?.();
      await app.shutdown();
      if (ownsDb) db.close();
    },
  };
}
