export declare const CASCADE_PREAUTHORIZED: unique symbol;
export declare const CASCADE_DESCENDANT: unique symbol;
interface FieldDescriptor {
    kind?: string;
    type?: string;
    onRemove?: string;
    target?: string | {
        name?: string;
    };
    access?: unknown;
}
interface EntityRecord {
    name: string;
    fields: Record<string, FieldDescriptor>;
    crudHandlers: Record<string, {
        inTransaction?: boolean;
    }>;
}
interface ChildRef {
    entity: EntityRecord;
    fieldName: string;
}
export declare function installRemovalCascades(entities: Map<string, EntityRecord>): Map<string, ChildRef[]>;
export {};
