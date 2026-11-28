import type { ProjectionSource, QueryDb, QueryInvalidationHub, SnapshotGrammar } from './root-parity-2.ts';
import type { AnyWorkbenchEntity, WorkbenchFailure } from './core-contracts.ts';
import type { Capability, FieldDescriptor, RouteBuilder } from './entity-contracts.ts';
import type { QueryInvalidationSignal } from './query-contracts.ts';
import type { FieldOptions, ScheduleOptions, ScheduleTrigger, ScopeClause, ScopePredicate, StateFieldFactory, TextFieldFactory } from './root-field-contracts.ts';
import type { CompiledQueryFamily } from '../query-family.ts';

// Root declaration parity shim (5/5), authored from the legacy root surface.

export declare function projectionSource(schema: import('./server.ts').SqliteSchemaResult, table: string): ProjectionSource;
/**
 * A projection source over a host PYSICAL table with an explicit column list,
 * decoupled from the application-schema declaration gate. For hub tables the
 * host owns but cannot schema-declare (single-owner / entity-owned / framework
 * grant tables). Fail closed: only the declared columns are ever projected, and
 * the field proxy exposes only declared columns.
 */

export declare function queryFamilyChangedSince(
  hub: QueryInvalidationHub,
  input: {
    readonly id: string;
    readonly family: CompiledQueryFamily;
    readonly principal: unknown;
    readonly sinceRevision: number;
    readonly revision: number;
  },
): QueryInvalidationSignal;

export declare const raster: { crdt(options?: Readonly<Record<string, unknown>>): FieldDescriptor<unknown> };

export declare const read: Capability<'read'>;

export declare function ref<const Options extends FieldOptions<string> & { role?: string | readonly string[] }>(
  target: string | AnyWorkbenchEntity,
  options?: Options,
): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;

export declare function registerQueryFamilyInvalidation(
  hub: QueryInvalidationHub,
  input: {
    readonly id: string;
    readonly family: CompiledQueryFamily;
    readonly principal: unknown;
    readonly db: QueryDb;
    readonly revision: number;
    readonly scope: string;
    readonly scopeField?: string;
    readonly hostFields?: readonly string[];
  },
): void;

export declare const related: SnapshotGrammar['related'];

export declare function router(options?: { mergeParams?: boolean }): RouteBuilder;

export declare function sanitizeUnexpectedFailure(value?: unknown): WorkbenchFailure;

export declare const schedule: {
  at<Row extends object = Record<string, unknown>>(field: FieldDescriptor, options?: ScheduleOptions<Row>): ScheduleTrigger<Row>;
  after<Row extends object = Record<string, unknown>>(field: FieldDescriptor, delay: number | string, options?: ScheduleOptions<Row>): ScheduleTrigger<Row>;
};

export declare function scope(predicate: ScopePredicate): ScopeClause;

export declare const select: SnapshotGrammar['select'];

export declare const self: Readonly<Record<string, unknown>>;

export declare function simulate(options: Readonly<Record<string, unknown>>): unknown;

export declare const state: StateFieldFactory;

// A state field's row value: the closed declared domain when it is a literal
// tuple of names, else plain string.

export declare function statusForFailure(failure: WorkbenchFailure): 400 | 403 | 404 | 406 | 409 | 500;

export declare const subscribe: Capability<'subscribe'>;

export declare const text: TextFieldFactory;

export declare const tick: {
  hz<Row extends object = Record<string, unknown>>(value: number, options?: ScheduleOptions<Row>): ScheduleTrigger<Row>;
  every<Row extends object = Record<string, unknown>>(delay: number | string, options?: ScheduleOptions<Row>): ScheduleTrigger<Row>;
};

export declare const tombstones: SnapshotGrammar['tombstones'];

export declare const user: SnapshotGrammar['user'];

export declare function vector<const Options extends FieldOptions<number[]>>(dimensions: number, options?: Options): FieldDescriptor<DeclaredValue<Options, number[]>, DeclaredMode<Options>>;

export declare const write: Capability<'write'>;

type DeclaredMode<Options> = Options extends { optional: true } ? 'optional' : 'required';
// The value a descriptor carries for an options literal: `nullable` widens the
// base value with null (a column that stores NULL projects null).

type DeclaredValue<Options, Base> = Options extends { nullable: true } ? Base | null : Base;

