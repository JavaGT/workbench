export interface ProjectionSource {
    kind: 'projectionSource';
    schema: unknown;
    table: string;
    /** Set for physical (host-declared) sources; null/undefined for schema sources. */
    physicalColumns?: readonly string[];
    field: Record<string, SourceFieldHandle>;
}
export interface SourceFieldHandle {
    kind: 'sourceField';
    source: ProjectionSource;
    column: string;
    entityName: string;
    fieldName: string;
    direction?: 'asc' | 'desc';
}
export interface JoinSpec {
    kind: 'join';
    source: ProjectionSource;
    on: {
        from: Readonly<SourceFieldHandle>;
        to: Readonly<SourceFieldHandle>;
    };
    select: Readonly<SourceFieldHandle[]>;
}
export interface PrincipalSnapshotPrincipalId {
    readonly kind: 'principalId';
}
export type PrincipalSnapshotFilter = {
    readonly kind: 'and' | 'or';
    readonly terms: readonly PrincipalSnapshotFilter[];
} | {
    readonly kind: 'in';
    readonly field: SourceFieldHandle;
    readonly values: readonly string[];
} | {
    readonly kind: 'isNull';
    readonly field: SourceFieldHandle;
} | {
    readonly kind: 'equal';
    readonly left: SourceFieldHandle;
    readonly right: SourceFieldHandle | PrincipalSnapshotPrincipalId;
} | {
    readonly kind: 'exists';
    readonly source: ProjectionSource;
    readonly principalField: SourceFieldHandle;
    readonly where: PrincipalSnapshotFilter;
};
export interface ManyCollection {
    kind: 'many';
    source?: ProjectionSource;
    via?: SourceFieldHandle;
    key?: SourceFieldHandle;
    select?: SourceFieldHandle[];
    orderBy?: SourceFieldHandle[];
    join?: JoinSpec;
    where?: PrincipalSnapshotFilter;
}
export interface OutputObject {
    kind: 'object';
    shape: Record<string, ManyCollection>;
}
export interface PrincipalSnapshotDeclaration {
    kind: 'principalSnapshot';
    name: string;
    principalType: unknown;
    output: OutputObject;
    fields: Record<string, ManyCollection>;
}
export declare function projectionSource(schema: unknown, table: string): ProjectionSource;
/**
 * A projection source over a host PHYSICAL table with an explicit column list,
 * decoupled from the application-schema declaration gate. This is the Decision
 * 0019 escape hatch for hub tables the host owns but cannot schema-declare
 * (single-owner / entity-owned / framework grant tables): the host names the
 * table and every column it will project, and the runtime validates the
 * declaration against that explicit list — fail closed (only declared columns
 * are ever projected). The field proxy exposes ONLY declared columns, so an
 * undeclared handle is rejected at declaration time.
 */
export declare function projectionSourcePhysical(table: string, columns: readonly string[]): ProjectionSource;
interface PrincipalSnapshotOptions {
    principalType: unknown;
    output: OutputObject;
}
declare const filter: Readonly<{
    and(...terms: readonly PrincipalSnapshotFilter[]): PrincipalSnapshotFilter;
    or(...terms: readonly PrincipalSnapshotFilter[]): PrincipalSnapshotFilter;
    in(field: SourceFieldHandle, values: readonly string[]): PrincipalSnapshotFilter;
    isNull(field: SourceFieldHandle): PrincipalSnapshotFilter;
    equal(left: SourceFieldHandle, right: SourceFieldHandle | PrincipalSnapshotPrincipalId): PrincipalSnapshotFilter;
    exists(source: ProjectionSource, principalField: SourceFieldHandle, where: PrincipalSnapshotFilter): PrincipalSnapshotFilter;
}>;
export declare function principalSnapshot(name: string, { principalType, output }: PrincipalSnapshotOptions): PrincipalSnapshotDeclaration;
export declare namespace principalSnapshot {
    var object: (shape: Record<string, ManyCollection>) => OutputObject;
    var many: (source: ProjectionSource, { via, key, select, orderBy, join, where }?: ManyOptions) => ManyCollection;
    var select: (...handles: SourceFieldHandle[]) => SourceFieldHandle[];
    var orderBy: (handle: SourceFieldHandle, direction?: 'asc' | 'desc') => SourceFieldHandle;
    export { filter };
    export var principal: Readonly<{
        id: PrincipalSnapshotPrincipalId;
    }>;
}
export interface principalSnapshot {
    object(shape: Record<string, ManyCollection>): OutputObject;
    many(source: ProjectionSource, options?: ManyOptions): ManyCollection;
    select(...handles: SourceFieldHandle[]): SourceFieldHandle[];
    orderBy(handle: SourceFieldHandle, direction?: 'asc' | 'desc'): SourceFieldHandle;
    readonly filter: typeof filter;
    readonly principal: {
        readonly id: PrincipalSnapshotPrincipalId;
    };
}
interface ManyOptions {
    via?: SourceFieldHandle;
    key?: SourceFieldHandle;
    select?: SourceFieldHandle[];
    orderBy?: SourceFieldHandle[];
    join?: JoinOptions;
    where?: PrincipalSnapshotFilter;
}
interface JoinOptions {
    source: ProjectionSource;
    on: {
        from: SourceFieldHandle;
        to: SourceFieldHandle;
    };
    select: SourceFieldHandle[];
}
export declare function isPrincipalSnapshotDeclaration(value: unknown): boolean;
export {};
