import type { CensusEntry, EntityDeclaration, EntityRowOf, GrantDecision, KeyedRateLimitOptions } from './root-parity-1.ts';
import type { QueryDb, QueryEntity, QueryInvalidationHub, QuerySnapshotDb, SnapshotGrammar } from './root-parity-2.ts';
import type { AnnotatedTextFieldHandle } from './annotated-text-field-contracts.ts';
import type { DurableHistoryDescriptor, ErasureDirectivePreparationV1, ErasureDirectiveV1, OperationalEventSpec, Principal, RegisteredAction } from './core-contracts.ts';
import type { Capability, EventHandle, FieldDescriptor, WorkbenchEntity } from './entity-contracts.ts';
import type { QueryContract, QueryFamilyRequest, QueryPage } from './query-contracts.ts';
import type { AuthorizedRowRequirement } from './root-app-contracts.ts';
import type { AnnotatedTextClientEntityHandle, ComputedFieldFactory, DateFieldOptions, FieldOptions, ScopePredicate } from './root-field-contracts.ts';
import type { Auditor, AuditorOptions } from '../audit.ts';
import type { DenialAuditor, DenialAuditorOptions } from '../denial-log.ts';
import type { CompiledQueryFamily, ExecuteQueryFamilyOptions, QueryFamilyDeclaration } from '../query-family.ts';
import type { CompileQueryContractOptions, CompiledQuery, ExecuteQueryPageOptions } from '../query-scoped-read.ts';
import type { KeyedRateLimiter } from '../rate-limit.ts';
import type { SchemaReport } from '../schema-report.ts';

// Root declaration parity shim (3/5), authored from the legacy root surface.

export declare const admin: Capability<'admin'>;

export declare function annotatedTextClientHandle<E extends WorkbenchEntity>(
  entity: E,
  field: AnnotatedTextFieldHandle,
): AnnotatedTextClientEntityHandle & Readonly<Record<string, unknown>>;

export declare function anyOf(...clauses: ScopePredicate[]): ScopePredicate;

export declare function authorizedRows<Payload = Record<string, unknown>>(
  resolve: (context: { payload: Payload; principal: Principal }) => readonly AuthorizedRowRequirement[] | Promise<readonly AuthorizedRowRequirement[]>,
): RegisteredAction<Payload>['authorize'];

export declare function blob<const Options extends FieldOptions<string>>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;

export declare function boolean<const Options extends FieldOptions<boolean>>(options?: Options): FieldDescriptor<DeclaredValue<Options, boolean>, DeclaredMode<Options>>;
/** Date columns project ISO strings; declaration-level defaults and checks may use runtime Date values. */

export declare function compileQueryContract(
  input: QueryContract,
  entity: QueryEntity,
  options?: CompileQueryContractOptions,
): CompiledQuery;

export declare function compileQueryFamily(input: QueryFamilyDeclaration): CompiledQueryFamily;

export declare const computed: ComputedFieldFactory;

export declare const count: SnapshotGrammar['count'];

export declare function createAuditor(options: AuditorOptions): Auditor;

export declare function createDenialAuditor(options: DenialAuditorOptions): DenialAuditor;

export declare function createKeyedRateLimiter(options?: KeyedRateLimitOptions): KeyedRateLimiter;

export declare function createQueryInvalidationConsumer(
  hub: QueryInvalidationHub,
  db: QueryDb,
): (events: readonly unknown[]) => Promise<void>;

export declare function createQueryInvalidationHub(options?: { readonly maxRegistrations?: number }): QueryInvalidationHub;

export declare function createSchemaReport(
  db: { prepare(sql: string): { all(...params: unknown[]): unknown[] } },
  census: ReadonlyMap<string, CensusEntry>,
): SchemaReport;

export declare function date<const Options extends DateFieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;

export declare function dec(value: number): Readonly<{ kind: 'dec'; value: number }>;

export declare function defineOperationalEvent<TFields extends object, TPayload>(spec: OperationalEventSpec<TFields, TPayload>): OperationalEventSpec<TFields, TPayload>;

export declare function deny(reason?: unknown): GrantDecision;

export declare function durableHistory(options: DurableHistoryDescriptor): DurableHistoryDescriptor;

export declare const effect: {
  anyOf(...triggers: readonly unknown[]): symbol;
};

export declare function entity<const Name extends string, const Declaration extends EntityDeclaration<Record<string, unknown>>>(
  name: Name,
  declaration?: Declaration,
): WorkbenchEntity<EntityRowOf<Declaration>>;

export declare function ephemeral<Cells extends Record<string, FieldDescriptor | boolean> = Record<string, never>>(
  cells?: Cells,
): FieldDescriptor<unknown>;

export declare function erasureDirective(input: ErasureDirectiveV1): Readonly<ErasureDirectiveV1>;

export declare function erasureDirectivePreparation(
  input: Pick<ErasureDirectiveV1, 'owningScope' | 'subject' | 'census'>,
): Readonly<ErasureDirectivePreparationV1>;

export declare function event<State = unknown, Payload = Record<string, unknown>>(
  type: string | Readonly<Record<string, unknown>>,
  reduce: (state: State, payload: Payload) => State,
): EventHandle<State, Payload>;

export declare const everyone: ScopePredicate;

export declare function executeQueryFamily<Row extends Record<string, unknown> = Record<string, unknown>>(
  db: QuerySnapshotDb,
  family: CompiledQueryFamily,
  principal: unknown,
  request: QueryFamilyRequest,
  options?: ExecuteQueryFamilyOptions,
): QueryPage<Row>;

export declare function executeQueryPage<Row extends Record<string, unknown> = Record<string, unknown>>(
  db: QuerySnapshotDb,
  entity: QueryEntity,
  principal: unknown,
  compiled: CompiledQuery,
  options?: ExecuteQueryPageOptions,
): QueryPage<Row>;

export declare function grant(...capabilities: Capability[]): GrantDecision;

export declare function hash(options?: FieldOptions<string>): FieldDescriptor<string>;

type DeclaredMode<Options> = Options extends { optional: true } ? 'optional' : 'required';
// The value a descriptor carries for an options literal: `nullable` widens the
// base value with null (a column that stores NULL projects null).

type DeclaredValue<Options, Base> = Options extends { nullable: true } ? Base | null : Base;

