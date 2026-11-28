import type { read, subscribe, write } from './root-parity-5.js';
import type { admin } from './root-parity-3.js';
import type { ReadMirrorDescription, SnapshotDeclaration, WriteQueue } from './root-parity-2.js';
import type { DispatchResult, PostCommitEffectId, PostCommitEffectRunner, PrincipalSnapshotDeclaration } from './root-parity-1.js';
import type { IncomingMessage, Server } from 'node:http';
import type { Principal, WorkbenchDatabase, AnyWorkbenchEntity, RegisteredAction, RegisteredProjection } from './core-contracts.js';
import type { WorkbenchEntity, BoundWorkbenchEntity, Handler, EntityTarget, RouteBuilder } from './entity-contracts.js';
import type { WorkbenchOptions } from './workbench-options.js';
import type { AuthorizationAdapter } from '../src/authorization-adapter.js';
import type { SchemaReport } from '../src/schema-report.js';
import type { SearchPlugin, SearchPluginRegistry } from '../src/search-plugin.js';
import type { PrincipalSnapshotAuthorize } from '../src/principal-snapshot-delivery.js';
import type { PrincipalSnapshotTransactionApi, DispatchRequest, BatchAction, BatchActionFactory } from './root-field-contracts.js';
export interface WorkbenchLog {
    readonly level: number;
    readonly channels: Readonly<Record<string, string>>;
    readonly format: string;
    trace(channel: string, message: string, context?: Record<string, unknown>): void;
    debug(channel: string, message: string, context?: Record<string, unknown>): void;
    info(channel: string, message: string, context?: Record<string, unknown>): void;
    warn(channel: string, message: string, context?: Record<string, unknown>): void;
    error(channel: string, message: string, context?: Record<string, unknown>): void;
}
export interface WorkbenchClock {
    add(options: {
        name: string;
        intervalMs: number;
        fn: () => void | Promise<void>;
        delayMs?: number;
    }): {
        remove(): void;
    };
    stop(): void;
}
export interface RateLimitWindow {
    windowMs: number;
    max: number;
}
export interface ListenOptions {
    principalOf?: (request: IncomingMessage) => Principal;
    onListening?: () => void;
    env?: string;
    rateLimit?: {
        ip: RateLimitWindow;
        session?: RateLimitWindow;
        /** Optional raised window for trusted local peers (loopback/private-network addresses — the operator's own machine). When present, loopback/private peers are capped by `local` instead of `ip`/`session`, so self-hosted / dev traffic (e.g. Vite's per-module asset fetches) does not trip the production edge budget. Remote (public) peers ALWAYS use `ip`/`session`. */
        local?: RateLimitWindow;
    };
    csp?: string;
    hsts?: boolean;
    cors?: {
        origins: readonly string[];
    };
    requestLog?: boolean;
    /** The authorization adapter — THE admission path for the route gate, REST CRUD dispatch, live delivery, and registered durable actions. */
    authorization?: AuthorizationAdapter;
}
/**
 * The Node-shaped request the Web Fetch adapter passes to `principalOf`, so a
 * Bearer/session resolver reads the same headers it reads under node:http.
 */
export interface AppLiveDeliveryOptions {
    /** Uses the same authenticated principal shape as the application kernel. */
    principalOf(request: IncomingMessage): Principal | Promise<Principal>;
    path?: string;
    maxSubscriptions?: number;
    /** Constrained relational snapshots; no event, SQL, or callback access. */
    snapshots?: readonly SnapshotDeclaration[];
    /** Read-only principal-anchored recipient snapshots. */
    principalSnapshots?: readonly PrincipalSnapshotDeclaration[];
    /** Host reauthorization for principal snapshots; every principal-snapshot
     *  access fails closed without one. */
    principalSnapshotAuthorize?: PrincipalSnapshotAuthorize | null;
    maxCatchupEvents?: number;
}
/** Transport-neutral delivery operations for focused hosts and tests. */
export interface ApplicationDeliveryTestSurface {
    bootstrap(input: {
        principal: Principal;
        scope: string;
        document?: unknown;
        capabilities?: readonly string[];
    }): Promise<unknown>;
    catchup(input: {
        principal: Principal;
        scope: string;
        after?: number | Readonly<{
            anchor: number;
            aggregate: number;
        }>;
        document?: unknown;
        capabilities?: readonly string[];
        projectionToken?: string;
    }): Promise<unknown>;
    subscribe(input: Record<string, unknown>): Promise<unknown>;
}
/** Read-only application delivery state; the test surface shares live authority with transports. */
export interface ApplicationDelivery {
    readonly attached: boolean;
    readonly test: ApplicationDeliveryTestSurface | null;
}
export interface AuthorizedRowRequirement {
    readonly entity: string | AnyWorkbenchEntity;
    readonly id: string;
    readonly capability: typeof read | typeof write | typeof subscribe | typeof admin;
}
export interface ClaimedPostCommitEffect {
    readonly id: PostCommitEffectId;
    readonly key: string;
    readonly verification: string;
    readonly payload: unknown;
    readonly fence: number;
    readonly leaseUntil: number;
}
export interface WorkbenchApp extends RouteBuilder {
    readonly db?: WorkbenchDatabase;
    readonly routes: readonly unknown[];
    readonly config: Readonly<Record<string, unknown>>;
    readonly entities: ReadonlyMap<string, AnyWorkbenchEntity>;
    readonly actions: readonly RegisteredAction<unknown, RegisteredProjection>[];
    readonly log: WorkbenchLog;
    readonly clock: WorkbenchClock;
    readonly writeQueue: WriteQueue;
    /** The platform write coordinator (S1/A5) — the same object as `writeQueue`; every write category enters through it. */
    readonly writeCoordinator: WriteQueue;
    /** Whether package-owned live delivery is attached, plus its transport-neutral test seam. */
    readonly delivery: ApplicationDelivery;
    /** Controlled read-only description for external readers; throws fail-closed on a raw-handle app. */
    readMirror(): ReadMirrorDescription;
    /**
     * Shared-state PRAGMA maintenance seam (S1/A5): runs `fn` with
     * `foreign_keys = OFF` inside one coordinated write turn and restores `ON`
     * in a finally even when `fn` throws. The sole route for shared-state PRAGMA
     * toggles.
     */
    withForeignKeysDisabled<T>(fn: () => Promise<T> | T): Promise<T>;
    readonly port?: number;
    readonly httpServer?: Server;
    readonly jobs?: unknown;
    readonly postCommitEffects?: PostCommitEffectRunner;
    readonly blobs?: unknown;
    readonly principalSnapshots?: PrincipalSnapshotTransactionApi;
    readonly history?: DurableHistoryRuntime;
    /** Registered server-side search plugins and their lifecycle state. */
    readonly searchPlugins: SearchPluginRegistry;
    resolveScope?: WorkbenchOptions['resolveScope'];
    scopeSnapshot?: WorkbenchOptions['scopeSnapshot'];
    readonly ready?: Promise<WorkbenchApp>;
    mount(path: string, target: EntityTarget | RouteBuilder | Handler): this;
    use(path: string, target: EntityTarget | RouteBuilder | Handler): this;
    entity<Row extends object>(declaration: WorkbenchEntity<Row>): BoundWorkbenchEntity<Row>;
    entity<Row extends object = Record<string, unknown>>(name: string): BoundWorkbenchEntity<Row>;
    /** Register a search plugin before the app starts; returns this app for chaining. */
    registerSearchPlugin(plugin: SearchPlugin): this;
    register(...declarations: readonly (WorkbenchEntity | readonly WorkbenchEntity[])[]): this;
    auth(options?: {
        identifyBy?: readonly string[];
        minimumPasswordLength?: number;
    }): this;
    static(prefix: string, directory: string, options?: import('./server.js').ServeStaticOptions): this;
    /** The schema report captured by the last completed `prepareSchema`, or null before it runs. */
    schemaReport(): SchemaReport | null;
    prepareSchema(): Promise<this>;
    ddl(): Promise<this>;
    /** Attach package-owned HTTP/SSE delivery to this app before start or listen. */
    attachLiveDelivery(options: AppLiveDeliveryOptions): this;
    start(): Promise<this>;
    /** Close an unstarted database synchronously; rejects after startup begins. */
    releaseUnstartedDatabase(): this;
    onShutdown(name: string, hook: () => void | Promise<void>, options?: {
        timeoutMs?: number;
    }): void;
    shutdown(): Promise<void>;
    dispatch<Payload = Record<string, unknown>>(request: DispatchRequest<Payload>): Promise<DispatchResult>;
    /** Rebuild explicitly private-fact projections from private facts and receipt event references. */
    replayPrivateFactProjections(): Promise<{
        projected: number;
    }>;
    batch<Action extends BatchAction>(actions: readonly Action[] | BatchActionFactory<Action>, options?: {
        principal?: Principal;
        clientId?: string;
        scope?: string;
    }): Promise<DispatchResult>;
    listen(): this;
    listen(callback: () => void): this;
    listen(options: ListenOptions): this;
    listen(port: number, callback?: () => void): this;
    listen(port: number, options: ListenOptions): this;
}
export interface HistorySessionOptions {
    readonly scope: string;
    readonly session: string;
    readonly principal: Principal;
    /** Stable retry identity. Required for mutation; omitted only by cursor reads. */
    readonly actionId: string;
    /** Cursor revision returned by cursor(); stale revisions fail with conflict. */
    readonly revision: string;
}
export interface DurableHistoryRuntime {
    cursor(options: Omit<HistorySessionOptions, 'actionId' | 'revision'>): Promise<Readonly<{
        undo: number;
        redo: number;
        revision: string;
    }>>;
    undo(options: HistorySessionOptions): Promise<DispatchResult & {
        readonly empty?: boolean;
    }>;
    redo(options: HistorySessionOptions): Promise<DispatchResult & {
        readonly empty?: boolean;
    }>;
}
