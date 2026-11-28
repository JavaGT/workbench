import type { InheritDirective, MachinePrincipal, OptimisticQueryPage } from './root-parity-1.ts';
import type { SnapshotGrammar } from './root-parity-2.ts';
import type { AnyWorkbenchEntity, OperationalConsumer, PostCommitEffectDeclaration, Principal, PrincipalStatus, PrincipalType, WorkbenchDatabase } from './core-contracts.ts';
import type { BoundWorkbenchEntity, FieldDescriptor, WorkbenchEntity } from './entity-contracts.ts';
import type { QueryPage } from './query-contracts.ts';
import type { FieldOptions, OwnerFieldFactory, PrincipalSnapshotGrammar, ProjectedFieldFactory, ScopePredicate } from './root-field-contracts.ts';
import type { UserPrincipal } from './server-contracts.ts';
import type { LogRetentionReport } from '../committed-log.ts';
import type { OperationCategory } from '../operation.ts';
import type { CompiledQuery, PendingQueryWrite } from '../query-scoped-read.ts';

// Root declaration parity shim (4/5), authored from the legacy root surface.

export declare function inc(value: number): Readonly<{ kind: 'inc'; value: number }>;

export declare const include: SnapshotGrammar['include'];

export declare function inherit(
  parent: AnyWorkbenchEntity,
  options: { via: string },
): InheritDirective;

export declare function isMachinePrincipal(value: unknown): value is MachinePrincipal;

export declare function json<Value = unknown>(shape?: unknown, options?: FieldOptions<Value>): FieldDescriptor<Value>;

export declare const keyed: SnapshotGrammar['keyed'];

export declare function link(options?: Readonly<Record<string, unknown>>): FieldDescriptor<Record<string, unknown>>;

export declare function list<Value = unknown>(
  value: FieldDescriptor<Value>,
  options?: FieldOptions<Value[]>,
): FieldDescriptor<Value[]>;

export declare function log<Entry extends Record<string, FieldDescriptor> = Record<string, never>>(
  entry?: Entry,
): FieldDescriptor<unknown[]>;

export declare function logRetentionReport(db: WorkbenchDatabase, retentionDays: number, nowMs?: number): LogRetentionReport;

// ── unified query-scoped reads & registered query families (#225, #289) ──────

export declare function machineAllows(
  principal: Principal | null | undefined,
  operation: string | { readonly operation: string } | null | undefined,
): boolean;

export declare function machineOperations(principal: Principal | null | undefined): readonly string[] | null;

// Raised by principal() when a status outside the closed union is declared
// (fail closed, sibling to the type-union error).

export declare function machinePrincipal(options: {
  id: string;
  operations: readonly string[];
}): MachinePrincipal;

export declare function many(
  target: WorkbenchEntity,
  options: { over: FieldDescriptor },
): Readonly<Record<string, unknown>>;

export declare function map<Value = unknown>(
  value: FieldDescriptor<Value>,
  options?: FieldOptions<Record<string, Value>>,
): FieldDescriptor<Record<string, Value>>;

export declare function membership<Row extends object>(
  entity: BoundWorkbenchEntity<Row>,
  roles: Readonly<Record<string, unknown>>,
): BoundWorkbenchEntity<Row>;
export declare function membership<Row extends object>(
  entity: WorkbenchEntity<Row>,
  roles: Readonly<Record<string, unknown>>,
): WorkbenchEntity<Row>;

export declare const never: ScopePredicate;

export declare const now: Readonly<{ kind: 'deferred'; resolve: 'commit-instant' }>;

export declare function number<const Options extends FieldOptions<number>>(options?: Options): FieldDescriptor<DeclaredValue<Options, number>, DeclaredMode<Options>>;

export declare const object: SnapshotGrammar['object'];

export declare const one: SnapshotGrammar['one'];

export declare function operationalConsumer<TPayload, TFields extends object>(consumer: OperationalConsumer<TPayload, TFields>): OperationalConsumer<TPayload, TFields>;

export declare const operations: {
  readonly read: OperationCategory;
  readonly subscribe: OperationCategory;
  readonly create: OperationCategory;
  readonly update: OperationCategory;
  readonly deleteOp: OperationCategory;
  readonly delete: OperationCategory;
  readonly execute: OperationCategory;
  readonly search: OperationCategory;
  readonly blobRead: OperationCategory;
  readonly 'blob-read': OperationCategory;
  readonly administrative: OperationCategory;
  readonly OPERATION_CATEGORIES: readonly OperationCategory[];
  operationCategory(verb: string): OperationCategory;
};

export declare const orderBy: SnapshotGrammar['orderBy'];

export declare function overlayOptimisticQueryPage<Row extends Record<string, unknown> = Record<string, unknown>>(
  page: QueryPage<Row>,
  pending: readonly PendingQueryWrite[],
  compiled: CompiledQuery,
): OptimisticQueryPage<Row>;

export declare const owner: OwnerFieldFactory;

export declare const polyline: { crdt(options?: Readonly<Record<string, unknown>>): FieldDescriptor<unknown> };

export declare function postCommitEffect(input: PostCommitEffectDeclaration): Readonly<PostCommitEffectDeclaration>;

export declare function principal(options: {
  type: 'user';
  id: string;
  attributes?: Record<string, unknown>;
  status?: PrincipalStatus;
}): UserPrincipal;
export declare function principal(options?: {
  type?: PrincipalType;
  id?: string | null;
  attributes?: Record<string, unknown>;
  status?: PrincipalStatus;
}): Principal;

export declare const principalSnapshot: PrincipalSnapshotGrammar;

export declare function principalSnapshotScope(options: { declaration: string; principal: { type: Exclude<PrincipalType, 'anonymous'>; id: string } }): string;

/**
 * Host reauthorization for principal snapshots. Invoked before every recipient
 * projection (bootstrap / catchup / subscribe / resync). A denial, an
 * authorizer error, or a non-true result fails closed: one-shot reads return
 * revoked, and an open subscription is revoked before any replacement
 * projection is delivered. With NO authorizer supplied, every access is denied.
 */

export declare const projected: ProjectedFieldFactory;

type DeclaredMode<Options> = Options extends { optional: true } ? 'optional' : 'required';
// The value a descriptor carries for an options literal: `nullable` widens the
// base value with null (a column that stores NULL projects null).

type DeclaredValue<Options, Base> = Options extends { nullable: true } ? Base | null : Base;

