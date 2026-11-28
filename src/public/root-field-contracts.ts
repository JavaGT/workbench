import type { PrincipalSnapshotPrincipalId, PrincipalSnapshotTransaction, ProjectionSource } from './root-parity-2.ts';
import type { GrantDecision, PrincipalSnapshotDeclaration, PrincipalSnapshotFilter } from './root-parity-1.ts';
import type { Principal, PrincipalType, WorkbenchDatabase } from './core-contracts.ts';
import type { FieldDescriptor, EntityFields, QueryPredicate } from './entity-contracts.ts';
import type { AnnotatedTextActionAnnotation, AnnotatedTextAuthoringBinding } from './annotated-text-entry.ts';

// Authored remaining root vocabulary: field/schedule/principal-snapshot contracts.
// These were the last locally declared shapes in index.d.ts.

export type CensusObjectKind = 'table' | 'index' | 'trigger' | 'virtual-table';

export type CensusOwnerKind = 'framework' | 'entity' | 'schema' | 'plugin' | 'sqlite-artifact';

export type MigrationLedgerEntry = Readonly<{ namespace: string; version: number }>;

export type FieldOptions<Value = unknown> = Readonly<{
  optional?: boolean;
  nullable?: boolean;
  readonly?: boolean;
  immutable?: boolean;
  touch?: boolean;
  default?: Value | (() => Value);
  validate?: (value: Value) => true | string;
  canonicalize?: (value: Value) => Value;
  oneOf?: readonly Value[];
  indexed?: string;
  /** Emit a SQLite foreign key and one-column index for a declaration-bound ref. */
  physical?: boolean;
  role?: string | readonly string[];
}> & Readonly<Record<string, unknown>>;

// The absence mode a declaration utility reads off an options literal: `optional`
// makes the projected key omittable; everything else projects always.

export interface TextFieldFactory {
  <const Options extends FieldOptions<string>>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
  crdt<const Options extends FieldOptions<string>>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
}

export interface AnnotatedTextClientEntityHandle {
  readonly name: string;
  readonly fields: Readonly<Record<string, { readonly kind: string }>>;
}

export interface AnnotatedTextAnnotation {
  readonly id: string;
  readonly family: string;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Principal id of the user who applied this annotation; absent on legacy/interop snapshots that predate attribution. */
  readonly owner?: string;
}
/**
 * Document-scoped measurement. Blockless model: measurements belong to the
 * whole document — there is no blockId (issue #33).
 */

export interface AnnotatedTextPosition {
  readonly positionToken: string;
  readonly offset: number;
  readonly affinity: 'left' | 'right';
}
/** The authoring binding every v9 command carries: one document-scoped
 * position frame, minted server-side from a stream + lease. */

export interface AnnotatedTextInsertCommand extends AnnotatedTextCommandBase {
  readonly kind: 'text.insert';
  readonly at: AnnotatedTextPosition;
  readonly text: string;
}

export interface AnnotatedTextDeleteCommand extends AnnotatedTextCommandBase {
  readonly kind: 'text.delete';
  readonly from: AnnotatedTextPosition;
  readonly to: AnnotatedTextPosition;
}

export interface AnnotatedTextReplaceCommand extends AnnotatedTextCommandBase {
  readonly kind: 'text.replace';
  readonly from: AnnotatedTextPosition;
  readonly to: AnnotatedTextPosition;
  readonly text: string;
}

export interface AnnotatedTextApplyAnnotationCommand extends AnnotatedTextCommandBase {
  readonly kind: 'annotation.apply';
  readonly annotation: AnnotatedTextActionAnnotation;
  readonly from: AnnotatedTextPosition;
  readonly to: AnnotatedTextPosition;
}

export interface AnnotatedTextRemoveAnnotationCommand extends AnnotatedTextCommandBase {
  readonly kind: 'annotation.remove';
  readonly annotationId: string;
}

export type DateFieldOptions = Omit<FieldOptions<string>, 'default' | 'validate' | 'canonicalize'> & {
  default?: string | Date | (() => string | Date);
  validate?: (value: string | Date) => true | string;
  canonicalize?: (value: string | Date) => string | Date;
};

export interface StateFieldFactory {
  <const Options extends { values?: readonly unknown[]; transitions?: Record<string, unknown>; effects?: Record<string, unknown>; auto?: unknown }>(options?: Options): FieldDescriptor<StateValueOf<Options>, 'required'>;
  transition<From extends string, To extends string>(
    from: From,
    to: To,
  ): Readonly<{
    brand: 'state-transition-handle';
    from: From;
    to: To;
    readonly type: `transition:${From}->${To}`;
    toString(): string;
  }>;
}

export interface ComputedFieldFactory {
  <Value = unknown>(
    options: { compute: (row: Readonly<Record<string, unknown>>) => Value },
  ): FieldDescriptor<Value>;
  stored<Value = unknown>(
    options: { compute: (row: Readonly<Record<string, unknown>>) => Value },
  ): FieldDescriptor<Value>;
}

export interface ProjectedFieldFactory {
  async<Value = unknown>(options: {
    compute: (
      row: Readonly<Record<string, unknown>>,
      context: { readonly db: WorkbenchDatabase },
    ) => Value | Promise<Value>;
    from?: string | readonly string[];
  }): FieldDescriptor<Value>;
}

export interface OwnerFieldFactory {
  (): FieldDescriptor<string>;
  only(): readonly ScopeClause[];
}

export interface ScopeClause {
  readonly predicate?: (context: unknown) => boolean;
  can(check: (context: unknown) => GrantDecision): ScopeClause;
  readonly [property: string]: unknown;
}

export type ScopePredicate = (context: unknown) => unknown;

export interface DispatchRequest<Payload = Record<string, unknown>> {
  actionId: string;
  type: string;
  payload: Payload;
  principal: Principal;
  scope?: string;
  /** Caller-owned session identifier recorded with the immutable action receipt. */
  clientId?: string;
  history?: { session: string };
}

export interface BatchAction<Payload = Record<string, unknown>> {
  readonly type: string;
  readonly payload: Payload;
  readonly scope?: string;
}

export type BatchActionFactory<Action extends BatchAction = BatchAction> =
  () => readonly Action[];

// S3 — live data tier vocabulary. `history` | `live` are entity tiers;
// `derived` and `operational` are resource categories (declared via their own
// producer + staleness contract, not entity mutation tiers). The default tier
// is `history` with full history — zero behavior change for existing entities.

export interface ProjectionSourceField {
  readonly [projectionSourceFieldBrand]: true;
  readonly kind: 'sourceField';
  readonly source: ProjectionSource;
  readonly column: string;
  readonly entityName: string;
  readonly fieldName: string;
}

export interface ProjectionSourceFieldWithDirection extends ProjectionSourceField {
  readonly direction: 'asc' | 'desc';
}

export interface PrincipalSnapshotJoin {
  readonly [principalSnapshotManyBrand]: true;
  readonly kind: 'join';
  readonly source: ProjectionSource;
  readonly on: { readonly from: ProjectionSourceField; readonly to: ProjectionSourceField };
  readonly select: readonly ProjectionSourceField[];
}

export interface PrincipalSnapshotMany {
  readonly [principalSnapshotManyBrand]: true;
  readonly kind: 'many';
  readonly source: ProjectionSource;
  readonly via: ProjectionSourceField;
  readonly key: ProjectionSourceField;
  readonly select: readonly ProjectionSourceField[];
  readonly orderBy?: readonly ProjectionSourceFieldWithDirection[];
  readonly join?: PrincipalSnapshotJoin;
  readonly where?: PrincipalSnapshotFilter;
}

export interface PrincipalSnapshotObject {
  readonly [principalSnapshotObjectBrand]: true;
  readonly kind: 'object';
  readonly shape: Readonly<Record<string, PrincipalSnapshotMany>>;
}

export interface PrincipalSnapshotGrammar {
  (name: string, options: { principalType: Exclude<PrincipalType, 'anonymous'>; output: PrincipalSnapshotObject }): PrincipalSnapshotDeclaration;
  object(shape: Readonly<Record<string, PrincipalSnapshotMany>>): PrincipalSnapshotObject;
  many(source: ProjectionSource, options: {
    via: ProjectionSourceField;
    key: ProjectionSourceField;
    select: readonly ProjectionSourceField[];
    orderBy?: readonly ProjectionSourceFieldWithDirection[];
    join?: { source: ProjectionSource; on: { from: ProjectionSourceField; to: ProjectionSourceField }; select: readonly ProjectionSourceField[] };
    where?: PrincipalSnapshotFilter;
  }): PrincipalSnapshotMany;
  select(...handles: readonly ProjectionSourceField[]): readonly ProjectionSourceField[];
  orderBy(handle: ProjectionSourceField, direction?: 'asc' | 'desc'): ProjectionSourceFieldWithDirection;
  readonly filter: {
    and(...terms: readonly PrincipalSnapshotFilter[]): PrincipalSnapshotFilter;
    or(...terms: readonly PrincipalSnapshotFilter[]): PrincipalSnapshotFilter;
    in(field: ProjectionSourceField, values: readonly string[]): PrincipalSnapshotFilter;
    isNull(field: ProjectionSourceField): PrincipalSnapshotFilter;
    equal(left: ProjectionSourceField, right: ProjectionSourceField | PrincipalSnapshotPrincipalId): PrincipalSnapshotFilter;
    exists(source: ProjectionSource, principalField: ProjectionSourceField, where: PrincipalSnapshotFilter): PrincipalSnapshotFilter;
  };
  readonly principal: { readonly id: PrincipalSnapshotPrincipalId };
}

export interface PrincipalSnapshotTransactionApi {
  transaction<T>(callback: (tx: PrincipalSnapshotTransaction) => T): Promise<T>;
}

export interface ScheduleOptions<Row extends object = Record<string, unknown>> {
  readonly key?: string;
  readonly while?: (context: { readonly fields: EntityFields<Row> }) => QueryPredicate;
  readonly when?: (context: { readonly row: Readonly<Row & { id: string }> }) => boolean;
  readonly with?: Partial<Row> | null | (
    (context: { readonly row: Readonly<Row & { id: string }> }) => Partial<Row>
  );
}

export type ScheduleTrigger<Row extends object = Record<string, unknown>> =
  | (ScheduleOptions<Row> & Readonly<{
      kind: 'schedule.at';
      field: FieldDescriptor;
    }>)
  | (ScheduleOptions<Row> & Readonly<{
      kind: 'schedule.after';
      field: FieldDescriptor;
      delay: number;
    }>)
  | (ScheduleOptions<Row> & Readonly<{
      kind: 'tick.hz';
      hertz: number;
    }>)
  | (ScheduleOptions<Row> & Readonly<{
      kind: 'tick.every';
      intervalMs: number;
    }>);

export interface QueryStatement {
  get(...args: unknown[]): unknown;
  all(...args: unknown[]): unknown[];
}

// Non-exported helpers mirrored from the old root declaration; they shape the
// factory interfaces above but are not part of the public surface.
type DeclaredMode<Options> = Options extends { optional: true } ? 'optional' : 'required';
type DeclaredValue<Options, Base> = Options extends { nullable: true } ? Base | null : Base;
type StateValueOf<Options> = Options extends { values: readonly (infer Value)[] } ? (Value extends string ? Value : string) : string;
declare const projectionSourceFieldBrand: unique symbol;
declare const principalSnapshotManyBrand: unique symbol;
declare const principalSnapshotObjectBrand: unique symbol;
interface AnnotatedTextCommandBase {
  readonly id: string;
  readonly authoring: AnnotatedTextAuthoringBinding;
}




