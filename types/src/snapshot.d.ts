export declare const isSnapshotFieldHandle: (handle: unknown) => boolean;
/** Register a runtime field handle as a closed grammar handle (scope-sql calls this for every real handle). */
export declare const registerSnapshotFieldHandle: (handle: object) => void;
/**
 * A structure-only field handle for environments that evaluate a declaration
 * without the entity compiler (browser validator derivation, test doubles).
 * Carries the field name and passes every grammar brand check, so the SAME
 * declaration builder runs over real handles (server) and tokens (client).
 */
export declare function snapshotFieldHandle<Key extends string>(fieldName: Key): SnapshotFieldHandle<never, Key>;
/** How a declared field treats absence: required columns always project; optional ones may be missing/null. */
export type FieldMode = 'required' | 'optional';
/**
 * A field handle as the snapshot grammar reads it. `Key` carries the field
 * NAME as a literal type (real entity handles satisfy this structurally via
 * their own `fieldName`), and the phantoms carry the value/mode knowledge the
 * projection utilities read. Never constructed directly — use entity handles
 * or `snapshotFieldHandle`.
 */
export interface SnapshotFieldHandle<Value = unknown, Key extends string = string, Mode extends FieldMode = 'required'> {
    readonly fieldName: Key;
    readonly entityName?: string;
    readonly __value?: Value;
    readonly __mode?: Mode;
}
/** Scalar selection: projects each named field flat onto the enclosing row. The phantom carries the selected shape. */
export interface SnapshotSelect<Shape = unknown> {
    readonly kind: 'select';
    readonly fields: readonly string[];
    readonly __shape?: Shape;
}
/** An output object: the keyed branches of a snapshot projection. */
export interface SnapshotOutput<Shape extends Record<string, unknown> = Record<string, unknown>> {
    readonly kind: 'object';
    readonly shape: Shape;
}
/** A relation branch: one/many/keyed/count. The phantom carries the child projection node. */
export interface SnapshotRelation<Kind extends 'one' | 'many' | 'keyed' | 'count' = 'one' | 'many' | 'keyed' | 'count', Child = unknown> {
    readonly kind: Kind;
    readonly __child?: Child;
}
export interface SnapshotRelated {
    readonly kind: 'related';
}
export interface SnapshotOrder {
    readonly kind: 'orderBy';
}
/** A recipient User branch: projects the fixed recipient identity shape. */
export interface SnapshotUser {
    readonly kind: 'user';
}
export interface SnapshotTombstones {
    readonly kind: 'tombstones';
}
/** A complete snapshot declaration over an anchor entity. */
export interface SnapshotDeclaration<Output extends SnapshotOutput = SnapshotOutput> {
    readonly kind: 'snapshot';
    readonly anchor: unknown;
    readonly output: Output;
    readonly tombstones?: SnapshotTombstones;
}
/** Any declaration grammar node. */
export type SnapshotNode = SnapshotSelect | SnapshotOutput | SnapshotRelation | SnapshotUser;
type UnionToIntersection<U> = (U extends unknown ? (intersection: U) => void : never) extends (intersection: infer I) => void ? I : never;
/**
 * The row shape a select contributes: one entry per selected field name, with
 * the handle's value type. Handles without a literal name contribute nothing,
 * so loose/test handles degrade gracefully instead of poisoning the shape.
 */
type SelectedShape<Handles extends readonly unknown[]> = UnionToIntersection<{
    [Index in keyof Handles]: Handles[Index] extends SnapshotFieldHandle<infer Value, infer Key, infer Mode> ? string extends Key ? {} : Mode extends 'optional' ? {
        [Field in Key & string]?: Value;
    } : {
        [Field in Key & string]: Value;
    } : unknown;
}[number]>;
/** The child projection a relation carries: its include object, else its select, else nothing (count). */
type ChildProjection<Options> = Options extends {
    include: infer Included;
} ? Included : Options extends {
    select: infer Selected;
} ? Selected : Options extends {
    output: infer Output;
} ? Output : undefined;
/** The projected value of one relation entry, by kind. */
type RelationValue<Kind extends 'one' | 'many' | 'keyed' | 'count', Child> = Kind extends 'count' ? number : Kind extends 'one' ? SnapshotChildValue<Child> | null : Kind extends 'keyed' ? {
    readonly [id: string]: SnapshotChildValue<Child>;
} : readonly SnapshotChildValue<Child>[];
/** A relation child row: nested include objects recurse; selects flatten onto the id. */
type SnapshotChildValue<Child> = Child extends SnapshotOutput<infer Shape> ? SnapshotRowOf<Shape> : Child extends SnapshotSelect<infer Shape> ? {
    readonly id: string;
} & Shape : {
    readonly id: string;
};
/** The recipient User projection shape (see projectSnapshot's user branch). */
export interface SnapshotUserValue {
    readonly id: string;
    readonly name: string | null;
    readonly image: string | null;
}
/** One output branch value: relations by kind, users as the fixed identity shape. Selects flatten (never a key). */
type EntryValue<Entry> = Entry extends SnapshotRelation<infer Kind, infer Child> ? RelationValue<Kind, Child> : Entry extends SnapshotUser ? SnapshotUserValue | null : unknown;
/**
 * The projected row for an output shape: `id`, every select flattened flat
 * onto the row (the entry KEY of a select is ignored by the projector), plus
 * one property per relation/user branch.
 */
type SnapshotRowOf<Shape extends Record<string, unknown>> = {
    readonly id: string;
} & UnionToIntersection<{
    [Key in keyof Shape]: Shape[Key] extends SnapshotSelect<infer Flattened> ? Flattened : {};
}[keyof Shape]> & {
    [Key in keyof Shape as Shape[Key] extends SnapshotSelect ? never : Key & string]: EntryValue<Shape[Key]>;
};
/**
 * The data shape a snapshot declaration projects. Accepts a full declaration
 * or a bare output object; unknown/loose declarations degrade to `unknown`.
 * This is THE type utility hosts derive their snapshot types from — the
 * declaration is written once and every projected shape flows from it.
 */
export type SnapshotValue<Declaration> = Declaration extends SnapshotDeclaration<infer Output> ? SnapshotRowOf<Output['shape']> : Declaration extends SnapshotOutput<infer Shape> ? SnapshotRowOf<Shape> : unknown;
interface SnapshotEntity {
    readonly name: string;
    readonly fields: Readonly<Record<string, unknown>>;
}
interface TombstonesOptions {
    entity?: SnapshotEntity;
    entityId?: SnapshotFieldHandle;
    scopeId?: SnapshotFieldHandle;
    targetScopeId?: SnapshotFieldHandle;
    targetScope?: SnapshotEntity;
    terminalScope?: SnapshotEntity;
    kind?: SnapshotFieldHandle;
    state?: SnapshotFieldHandle;
    kindValue?: string;
    hidden?: readonly string[];
}
export declare function object<const Shape extends Readonly<Record<string, SnapshotNode>>>(shape: Shape): SnapshotOutput<Shape>;
interface RelationOptions {
    via?: SnapshotFieldHandle;
    require?: SnapshotRelated;
    select?: SnapshotNode;
    include?: SnapshotNode;
    output?: SnapshotNode;
    orderBy?: SnapshotOrder;
    [key: string]: unknown;
}
export declare function one<const Options extends RelationOptions>(entity: unknown, options?: Options): SnapshotRelation<'one', ChildProjection<Options>>;
export declare function many<const Options extends RelationOptions>(entity: unknown, options?: Options): SnapshotRelation<'many', ChildProjection<Options>>;
export declare function keyed<const Options extends RelationOptions>(entity: unknown, options?: Options): SnapshotRelation<'keyed', ChildProjection<Options>>;
export declare function count<const Options extends RelationOptions>(entity: unknown, options?: Options): SnapshotRelation<'count', ChildProjection<Options>>;
export declare function select<const Handles extends readonly SnapshotFieldHandle<unknown, string, FieldMode>[]>(...handles: Handles): SnapshotSelect<SelectedShape<Handles>>;
export declare function include<const Shape extends Readonly<Record<string, SnapshotNode>>>(shape: Shape): SnapshotOutput<Shape>;
export declare function orderBy(handle: SnapshotFieldHandle, direction?: 'asc' | 'desc'): SnapshotOrder;
export declare function related(childRef: SnapshotFieldHandle, { via }?: {
    via?: SnapshotFieldHandle;
}): SnapshotRelated;
export declare function user({ via }?: {
    via?: SnapshotFieldHandle;
}): SnapshotUser;
export declare function tombstones(target: unknown, { entity, entityId, scopeId, targetScopeId, targetScope, terminalScope, kind, state, kindValue, hidden }?: TombstonesOptions): SnapshotTombstones;
/**
 * The snapshot declaration grammar: callable as `snapshot(anchor, { output })`
 * with every builder attached. The generic signature lives on the exported
 * `snapshot` type so declarations carry their shapes.
 */
export interface SnapshotGrammar {
    <const Options extends {
        output: SnapshotOutput;
        tombstones?: SnapshotTombstones;
    }>(anchor: unknown, options?: Options): SnapshotDeclaration<Options['output']>;
    object: typeof object;
    one: typeof one;
    keyed: typeof keyed;
    many: typeof many;
    select: typeof select;
    include: typeof include;
    orderBy: typeof orderBy;
    count: typeof count;
    related: typeof related;
    user: typeof user;
    tombstones: typeof tombstones;
}
export declare const snapshot: SnapshotGrammar;
export {};
