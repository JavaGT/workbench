export declare const EventKind: Readonly<{
    readonly created: 'created';
    readonly updated: 'updated';
    readonly removed: 'removed';
    readonly fieldSet: 'fieldSet';
    readonly native: 'native';
}>;
export type EventKind = typeof EventKind[keyof typeof EventKind];
interface EventHandleBase {
    readonly brand: 'event-handle';
    readonly entity: string;
    toString(): string;
}
export type EventIdentityHandle = (EventHandleBase & {
    readonly kind: typeof EventKind.created;
    readonly type: string;
}) | (EventHandleBase & {
    readonly kind: typeof EventKind.updated;
    readonly type: string;
}) | (EventHandleBase & {
    readonly kind: typeof EventKind.removed;
    readonly type: string;
}) | (EventHandleBase & {
    readonly kind: typeof EventKind.fieldSet;
    readonly field: string;
    readonly type: string;
}) | (EventHandleBase & {
    readonly kind: typeof EventKind.native;
    readonly field: string;
    readonly nativeName: string;
    readonly type: string;
});
export declare function created(entity: string): EventIdentityHandle;
export declare function updated(entity: string): EventIdentityHandle;
export declare function removed(entity: string): EventIdentityHandle;
export declare function fieldSet(entity: string, field: string): EventIdentityHandle;
export declare function native(entity: string, field: string, nativeName: string): EventIdentityHandle;
export declare function parseEventType(type: string): EventIdentityHandle;
export declare function lifecycleVerb(handle: EventIdentityHandle | undefined | null): 'create' | 'update' | 'remove' | undefined;
export {};
