export type FieldAccessFn = (context: Record<string, unknown>, defaults?: unknown) => unknown;
type FieldValidator = (value: unknown) => string | true;
export type FieldMode = 'required' | 'optional';
export interface FieldDescriptor<Value = unknown, Mode extends FieldMode = 'required'> {
    readonly kind: string;
    readonly type?: string;
    readonly validate?: FieldValidator | undefined;
    readonly access?: FieldAccessFn | undefined;
    readonly can: (fn: FieldAccessFn) => FieldDescriptor<Value, Mode>;
    readonly __value?: Value;
    readonly __mode?: Mode;
    readonly [property: string]: unknown;
}
type FieldOptions = Record<string, unknown>;
type DeclaredMode<Options> = Options extends {
    optional: true;
} ? 'optional' : 'required';
type DeclaredValue<Options, Base> = Options extends {
    nullable: true;
} ? Base | null : Base;
export declare function text<const Options extends FieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
export declare function annotatedText(options?: FieldOptions): FieldDescriptor;
export { annotation, protectingAnnotation, measurement, annotationAction, annotationEntityAction, annotationEntityRemoveAction } from './annotated-text-field.js';
export { normalizeTierDeclaration, tierOf, isDataTier, isEntityTier, DATA_TIERS, ENTITY_TIERS, TIER_DESCRIPTIONS, type DataTier, type EntityTier, type HistoryMode, type HistoryVerb, type HistoryVerbMode, type ResolvedTier, type TierDeclaration, } from './live-tier.js';
export declare const raster: {
    crdt: (options?: FieldOptions) => FieldDescriptor<unknown, "required">;
};
export declare const polyline: {
    crdt: (options?: FieldOptions) => FieldDescriptor<unknown, "required">;
};
export declare function boolean<const Options extends FieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, boolean>, DeclaredMode<Options>>;
export declare function date<const Options extends FieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
export declare function number<const Options extends FieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, number>, DeclaredMode<Options>>;
export declare function json<const Options extends FieldOptions>(shape?: unknown, options?: Options): FieldDescriptor<DeclaredValue<Options, unknown>, DeclaredMode<Options>>;
export declare function vector<const Options extends FieldOptions>(dimensions: number, options?: Options): FieldDescriptor<DeclaredValue<Options, number[]>, DeclaredMode<Options>>;
export declare function hash(options?: FieldOptions): FieldDescriptor;
export declare function ref<const Options extends FieldOptions>(target: unknown, options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
export declare function blob<const Options extends FieldOptions>(options?: Options): FieldDescriptor<DeclaredValue<Options, string>, DeclaredMode<Options>>;
export declare function map(of: unknown, { role, default: fallback }?: {
    role?: readonly unknown[];
    default?: unknown;
}): FieldDescriptor;
export declare function log(entry?: Record<string, unknown>): FieldDescriptor;
export declare function list(of: unknown, options?: FieldOptions): FieldDescriptor;
type ComputeFn = (...args: unknown[]) => unknown;
export declare function computed({ compute }?: {
    compute?: ComputeFn;
}): FieldDescriptor;
export declare const projected: {
    async: ({ compute, from }?: {
        compute?: ComputeFn;
        from?: unknown;
    }) => FieldDescriptor<unknown, "required">;
};
export declare function ephemeral(cells?: Record<string, unknown>): FieldDescriptor;
export declare function state<const Options extends {
    values?: readonly unknown[];
    transitions?: Record<string, unknown>;
    effects?: Record<string, unknown>;
    auto?: unknown;
}>(options?: Options): FieldDescriptor<StateValueOf<Options>, 'required'>;
type StateValueOf<Options> = Options extends {
    values: readonly (infer Value)[];
} ? (Value extends string ? Value : string) : string;
export declare function link({ tiers, tier, token }?: {
    tiers?: readonly unknown[];
    tier?: unknown;
    token?: unknown;
}): FieldDescriptor;
