import '../annotated-text-field.ts';
/** Top-level declaration slots the compiler owns; never row fields. Mirrors RESERVED_DECLARATION_SLOTS below. */
export type ReservedDeclarationSlot = 'fields' | 'grant' | 'checks' | 'routes' | 'create' | 'effects' | 'admitsEffects' | 'schedule' | 'simulation' | 'gate' | 'on' | 'membership' | 'field' | 'history' | 'indexes' | 'unique' | 'applicationHttpActions' | 'live' | 'tier';
/** The row value one declared field descriptor projects: optional descriptors may be absent/null. */
type DescriptorRowValue<Descriptor> = Descriptor extends {
    readonly __value?: infer Value;
    readonly __mode?: infer Mode;
} ? Mode extends 'optional' ? Value | null | undefined : Value : unknown;
/** The hydrated row shape derived from an entity declaration record. */
export type EntityRowOf<Declaration> = {
    [Key in keyof Declaration as Key extends ReservedDeclarationSlot ? never : Key & string]: DescriptorRowValue<Declaration[Key]>;
};
/** The typed field namespace of a derived row: literal names carrying value/mode phantoms. */
export type EntityFieldsOf<Row extends object> = {
    readonly id: {
        readonly fieldName: 'id';
    };
} & {
    [Key in keyof Row & string]-?: {
        readonly fieldName: Key;
        readonly __value?: Row[Key];
        readonly __mode?: undefined extends Row[Key] ? 'optional' : 'required';
    };
};
/** The compiled entity handle as the runtime consumes it — loose beyond the typed name/field surface. */
export interface CompiledEntity<Row extends object = Record<string, unknown>> {
    readonly name: string;
    readonly fields: Readonly<Record<string, any>>;
    readonly field: EntityFieldsOf<Row>;
    readonly [member: string]: any;
}
export declare function entity<const Name extends string, const Declaration extends Record<string, unknown>>(name: Name, declaration?: Declaration): CompiledEntity<EntityRowOf<Declaration>>;
export {};
