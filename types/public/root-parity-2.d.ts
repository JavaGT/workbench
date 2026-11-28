import type { PrincipalSnapshotDeclaration } from './root-parity-1.js';
import type { Principal, PrincipalType, WorkbenchDatabase } from './core-contracts.js';
import type { ActionHandle, Capability, FieldMode, WorkbenchEntity } from './entity-contracts.js';
import type { QueryFamilyRequest, QueryInvalidationSignal, QueryPage } from './query-contracts.js';
import type { ProjectionSourceField, QueryStatement } from './root-field-contracts.js';
import type { DataTier, HistoryVerb, HistoryVerbMode } from '../src/live-tier.js';
import type { OperationCategory } from '../src/operation.js';
import type { CompiledQueryFamily, ExecuteQueryFamilyOptions, QueryFamilyDeclaration } from '../src/query-family.js';
import type { QueryDependency } from '../src/query-scoped-read.js';
import type { ReadMirrorStatementKind } from '../src/read-mirror.js';
import type { SnapshotFieldHandle, SnapshotNode, SnapshotOrder, SnapshotOutput, SnapshotRelated, SnapshotRelation, SnapshotTombstones, SnapshotUser } from '../src/snapshot.js';
export interface PrincipalSnapshotPrincipalId {
    readonly [principalSnapshotPrincipalIdBrand]: true;
    readonly kind: 'principalId';
}
export interface PrincipalSnapshotTransaction {
    readonly db: WorkbenchDatabase;
    invalidate(declaration: PrincipalSnapshotDeclaration, recipient: {
        type: Exclude<PrincipalType, 'anonymous'>;
        id: string;
    }): void;
}
export interface ProjectionSource {
    readonly [projectionSourceBrand]: true;
    readonly kind: 'projectionSource';
    readonly schema: import('./server.js').SqliteSchemaResult | null;
    readonly table: string;
    /** Set for physical (host-declared) sources; undefined for schema sources. */
    readonly physicalColumns?: readonly string[];
    readonly field: Readonly<Record<string, ProjectionSourceField>>;
}
export declare const QUERY_EXPRESSION_MAX_DEPTH: 8;
export declare const QUERY_EXPRESSION_MAX_LEAVES: 32;
export declare const QUERY_OFFSET_MAX: 100000;
export declare const QUERY_PAGE_SIZE_CEILING: 500;
export declare const QUERY_PAGE_SIZE_MAX: 100;
export declare const QUERY_PAGE_SIZE_MIN: 1;
export declare const QUERY_REGISTRATION_MAX: 32;
export interface QueryDb {
    prepare(sql: string): QueryStatement;
    exec?(sql: string): unknown;
    readonly isTransaction?: boolean;
}
export interface QueryEntity {
    readonly name: string;
    readonly fields: Readonly<Record<string, {
        readonly kind?: string;
        readonly type?: string;
        readonly role?: unknown;
        readonly [property: string]: unknown;
    }>>;
    scopeFilter?(principal: unknown): {
        sql: string;
        params: Record<string, unknown>;
    };
    deserializeRow?(row: Record<string, unknown>): Record<string, unknown>;
    readonly scopeAst?: unknown;
}
export interface QueryFamilyRegistry {
    register(declaration: QueryFamilyDeclaration): CompiledQueryFamily;
    execute<Row extends Record<string, unknown> = Record<string, unknown>>(name: string, db: QuerySnapshotDb, principal: unknown, request: QueryFamilyRequest, options?: ExecuteQueryFamilyOptions): QueryPage<Row>;
    get(name: string): CompiledQueryFamily | undefined;
}
export interface QueryInvalidationHub {
    register(input: QueryInvalidationRegistrationInput): void;
    registerMany(inputs: readonly QueryInvalidationRegistrationInput[]): void;
    unregister(id: string, principal: unknown): void;
    notice(events: readonly unknown[], revision: number): void;
    changedSince(input: {
        readonly id: string;
        readonly principal: unknown;
        readonly sinceRevision: number;
        readonly revision: number;
    }): QueryInvalidationSignal;
    readonly size: number;
}
export interface QueryInvalidationRegistrationInput {
    readonly id: string;
    readonly dependency: QueryDependency;
    readonly principal: unknown;
    readonly entity: QueryEntity;
    readonly db: QueryDb;
    readonly revision: number;
}
export interface QuerySnapshotDb extends QueryDb {
    exec(sql: string): unknown;
}
export interface ReadMirrorDescription {
    readonly kind: 'read-mirror';
    readonly mode: 'read-only';
    readonly readOnly: true;
    readonly connectionString: string;
    readonly options?: Readonly<Record<string, unknown>>;
}
/** The opened read-mirror surface: `prepare`/`exec` are rejector-wrapped; no raw engine handle is exposed. */
export declare class ReadMirrorError extends Error {
    readonly code: 'WB_READ_MIRROR_REFUSED';
    readonly kind: Exclude<ReadMirrorStatementKind, 'read'>;
}
/** Open a read-mirror description as a rejector-wrapped, engine-read-only connection. */
export interface ReadMirrorHandle {
    prepare(sql: string): {
        run(...args: unknown[]): {
            changes: number;
        };
        get(...args: unknown[]): Record<string, unknown> | undefined;
        all(...args: unknown[]): Record<string, unknown>[];
    };
    exec(sql: string): unknown;
    close(): void;
}
/** A statement class a read-mirror rejector refuses (`write`/`ddl`/`pragma` mutations). */
export type ReservedDeclarationSlot = 'fields' | 'grant' | 'checks' | 'routes' | 'create' | 'effects' | 'admitsEffects' | 'schedule' | 'simulation' | 'gate' | 'on' | 'membership' | 'field' | 'history' | 'indexes' | 'applicationHttpActions' | 'live' | 'tier';
/** The row value one declared field descriptor projects: optional descriptors may be absent/null. */
export interface ResourceAdmitInput {
    readonly category: 'blob' | 'search' | 'subscription' | 'policy';
    readonly principal: Principal;
    readonly operation?: OperationCategory | string;
    readonly resourceName?: string;
    /** The row in STORED cell form (the shape SQL returns); for a named registered resource, admit() re-verifies it against the registered scope. */
    readonly row?: unknown;
    readonly resourceId?: string | null;
}
export interface ResourceRegistration {
    readonly category: 'blob' | 'search' | 'subscription' | 'policy';
    readonly name: string;
    readonly scope: (context: {
        readonly is: unknown;
        readonly fields: unknown;
    }) => unknown;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly checks?: Readonly<Record<string, (context: unknown) => boolean>>;
}
export interface RowRequirement {
    readonly entity: unknown;
    readonly verb: string;
    readonly row: unknown;
    readonly capability?: Capability;
}
export declare const Session: WorkbenchEntity;
export interface SnapshotDeclaration<Output extends SnapshotOutput = SnapshotOutput> {
    readonly kind: 'snapshot';
    readonly anchor: unknown;
    readonly output: Output;
    readonly tombstones?: SnapshotTombstones;
}
export interface SnapshotGrammar {
    <const Options extends {
        output: SnapshotOutput;
        tombstones?: SnapshotTombstones;
    }>(anchor: unknown, options?: Options): SnapshotDeclaration<Options['output']>;
    object<const Shape extends Readonly<Record<string, SnapshotSelect | SnapshotRelation | SnapshotUser>>>(shape: Shape): SnapshotOutput<Shape>;
    select<const Handles extends readonly SnapshotFieldHandle<unknown, string, FieldMode>[]>(...handles: Handles): SnapshotSelect<SelectedShape<Handles>>;
    one<const Options extends {
        via: SnapshotFieldHandle<unknown, string, FieldMode>;
        select?: SnapshotNode;
        include?: SnapshotNode;
        output?: SnapshotNode;
        orderBy?: SnapshotOrder;
    }>(entity: unknown, options?: Options): SnapshotRelation<'one', SnapshotChildProjection<Options>>;
    many<const Options extends {
        via: SnapshotFieldHandle<unknown, string, FieldMode>;
        require?: SnapshotRelated;
        select?: SnapshotNode;
        include?: SnapshotNode;
        output?: SnapshotNode;
        orderBy?: SnapshotOrder;
    }>(entity: unknown, options?: Options): SnapshotRelation<'many', SnapshotChildProjection<Options>>;
    keyed<const Options extends {
        via: SnapshotFieldHandle<unknown, string, FieldMode>;
        require?: SnapshotRelated;
        select?: SnapshotNode;
        include?: SnapshotNode;
        output?: SnapshotNode;
        orderBy?: SnapshotOrder;
    }>(entity: unknown, options?: Options): SnapshotRelation<'keyed', SnapshotChildProjection<Options>>;
    count<const Options extends {
        via: SnapshotFieldHandle<unknown, string, FieldMode>;
        require?: SnapshotRelated;
    }>(entity: unknown, options?: Options): SnapshotRelation<'count'>;
    related(childRef: SnapshotFieldHandle<unknown, string, FieldMode>, options: {
        via: SnapshotFieldHandle;
    }): SnapshotRelated;
    user(options: {
        via: SnapshotFieldHandle;
    }): SnapshotUser;
    tombstones(target: unknown, options: {
        entity: unknown;
        entityId: SnapshotFieldHandle<unknown, string, FieldMode>;
        scopeId?: SnapshotFieldHandle<unknown, string, FieldMode>;
        targetScopeId?: SnapshotFieldHandle<unknown, string, FieldMode>;
        targetScope?: unknown;
        terminalScope?: unknown;
        kind: SnapshotFieldHandle<unknown, string, FieldMode>;
        state: SnapshotFieldHandle<unknown, string, FieldMode>;
        kindValue: string;
        hidden: readonly string[];
    }): SnapshotTombstones;
    include<const Shape extends Readonly<Record<string, SnapshotSelect | SnapshotRelation>>>(shape: Shape): SnapshotOutput<Shape>;
    orderBy(field: SnapshotFieldHandle<unknown, string, FieldMode>, direction?: 'asc' | 'desc'): SnapshotOrder;
}
/** Any declaration grammar node. */
export interface SnapshotSelect<Shape = unknown> {
    readonly kind: 'select';
    readonly __shape?: Shape;
}
export type TierDeclaration = Readonly<{
    history?: Readonly<Partial<Record<HistoryVerb, HistoryVerbMode>>>;
    live?: boolean;
    tier?: DataTier;
}>;
export declare const TwoFactor: WorkbenchEntity;
export { SESSION_COOKIE, apiKeyPrincipalOf, createInvitationApi, emailSeam, matchRoute, noopTransport, parseCookies, serveStatic, sessionCookie, sessionPrincipalOf, sessionTokenOf, } from './server.js';
export type { EmailMessage, EmailSeam, EmailTransport, InvitationApi, Invitation as InvitationRecord, ServeStaticOptions, } from './server.js';
export declare const User: WorkbenchEntity;
export interface WriteQueue {
    run<T>(fn: () => Promise<T> | T): Promise<T>;
    close(): Promise<void>;
    readonly depth: number;
    readonly running: boolean;
    readonly closed: boolean;
    /** True when the current async context holds this queue's writer slot. This does not start a SQLite transaction. */
    readonly owned: boolean;
}
/**
 * Controlled, read-only connection description for external readers (S1/A5).
 * Open it with `openReadMirror`, which enforces read-only at the engine
 * (`mode=ro`) AND via a query-class rejector. It never carries a write path.
 */
export declare function action<Payload = Record<string, unknown>>(type: string): ActionHandle<Payload>;
type SelectedShape<Handles extends readonly unknown[]> = UnionToIntersection<{
    [Index in keyof Handles]: Handles[Index] extends SnapshotFieldHandle<infer Value, infer Key, infer Mode> ? string extends Key ? {} : Mode extends 'optional' ? {
        [Field in Key & string]?: Value;
    } : {
        [Field in Key & string]: Value;
    } : unknown;
}[number]>;
/** The child projection a relation carries: its include object, else its select, else nothing (count). */
type SnapshotChildProjection<Options> = Options extends {
    include: infer Included;
} ? Included : Options extends {
    select: infer Selected;
} ? Selected : Options extends {
    output: infer Output;
} ? Output : undefined;
/** The projected value of one relation entry, by kind. */
declare const projectionSourceBrand: unique symbol;
declare const principalSnapshotPrincipalIdBrand: unique symbol;
type UnionToIntersection<U> = (U extends unknown ? (intersection: U) => void : never) extends (intersection: infer I) => void ? I : never;
/** The row shape a select contributes: one entry per selected field, keyed by the handle's literal name. */
