export declare function mintToken(): string;
interface EffectDescriptor {
    mutate?: unknown;
    durable?: unknown;
    [key: string]: unknown;
}
interface StateFieldDescriptor {
    kind?: string;
    type?: string;
    effects?: Record<string, EffectDescriptor | undefined>;
    transitions?: Record<string, string[] | undefined>;
    values?: string[];
    auto?: {
        when?: string;
        after?: number | string;
        to?: string;
        from?: unknown;
    };
    [key: string]: unknown;
}
type Fields = Record<string, StateFieldDescriptor>;
type Row = Record<string, unknown>;
type Statement = {
    get(...args: unknown[]): Row | undefined;
};
type Db = {
    prepare(sql: string): Statement;
};
export declare function stateEffectEntries(entityName: string, fieldName: string, descriptor: StateFieldDescriptor): (Readonly<{
    durable?: unknown;
    mutate: unknown;
    _stateTransition: Readonly<{
        from: string;
        to: string;
        fieldName: string;
    }>;
}> | import("../event-handle.js").EventIdentityHandle)[][];
export declare function assertSqlIdentifier(kind: string, value: unknown): void;
export declare function autoStateScheduleTrigger(entityName: string, fieldName: string, descriptor: StateFieldDescriptor, fields: Fields): Readonly<{
    key: string | undefined;
    field: unknown;
    when: ((...args: unknown[]) => unknown) | undefined;
    while: ((...args: unknown[]) => unknown) | undefined;
    with: Record<string, unknown> | ((...args: unknown[]) => unknown) | null | undefined;
    kind: 'schedule.after';
    delay: number;
    autoState: Readonly<{
        fieldName: string;
        when: string;
    }>;
    sourceName: string;
}>;
interface DeclaredScheduleTrigger {
    kind?: string;
    field?: unknown;
    when?: unknown;
    while?: unknown;
    with?: unknown;
    delay?: number;
    hertz?: number;
    intervalMs?: number;
    autoState?: {
        fieldName?: string;
        when?: string;
    };
    sourceName?: string | null;
    key?: string;
}
export declare function validateScheduleTrigger({ name, verbName, trigger, fields, registry }: {
    name: string;
    verbName: string;
    trigger: DeclaredScheduleTrigger;
    fields: Fields;
    registry: unknown;
}): Readonly<{
    kind: string | undefined;
    field: unknown;
    fieldName: string | null;
    delay: number | undefined;
    whileSql: string | undefined;
    whileParams: Record<string, unknown> | undefined;
    whileAst: unknown;
    when: Function | undefined;
    with: object | null | undefined;
    autoState: {
        fieldName?: string;
        when?: string;
    } | undefined;
    sourceName: string | null;
    triggerId: string | null;
    matches: (db: Db, row: Row) => boolean;
}> | Readonly<{
    kind: string | undefined;
    hertz: number;
    intervalMs: number;
    whileSql: string | undefined;
    whileParams: Record<string, unknown> | undefined;
    whileAst: unknown;
    when: Function | undefined;
    with: object | null | undefined;
    sourceName: string | null;
    triggerId: string | null;
    matches: (db: Db, row: Row) => boolean;
}>;
export {};
