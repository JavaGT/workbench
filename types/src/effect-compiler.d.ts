import { type EffectDeclaration, type EffectMutate, type RegistryEffectEntry } from './effect-runtime.js';
export { inc, dec, self, many, executeEffect, executeEffectsForEvent } from './effect-runtime.js';
interface EventHandleLike {
    readonly brand: 'event-handle';
    readonly type: string;
}
interface StateTransitionHandleLike {
    readonly brand: 'state-transition-handle';
    readonly type: string;
}
interface EffectEntityRecord {
    name: string;
    effects?: unknown;
    fields?: Record<string, unknown>;
    admitsEffects?: unknown;
}
type TriggerHandle = EventHandleLike | StateTransitionHandleLike | symbol;
export declare function effectEntries(effects: unknown, { sourceEntityName }?: {
    sourceEntityName?: string;
}): Array<[TriggerHandle, EffectDeclaration]>;
export declare const effect: Readonly<{
    anyOf(...triggers: Array<EventHandleLike | StateTransitionHandleLike>): symbol;
}>;
export declare function validateEffectDeclaration(effect: unknown, { triggerHandle, sourceEntityName }: {
    triggerHandle: unknown;
    sourceEntityName: string;
}): {
    valid: true;
    targetEntity: EffectMutate;
};
export declare function compileEntityEffects(entityRecord: EffectEntityRecord, _allEntities: unknown): {
    compiledEffects: Map<TriggerHandle, EffectDeclaration>;
    effectGraphEntry: Set<string>;
} | null;
export declare function buildEffectsRegistry(entities: EffectEntityRecord[]): Map<string, RegistryEffectEntry[]>;
export declare function detectCrossEntityCycles(effectsGraph: Map<string, Set<string>>): true;
export declare function verifyAdmissionHandshake(effectsGraph: Map<string, Set<string>>, allEntities: EffectEntityRecord[]): void;
export declare function buildEffectsGraph(entities: EffectEntityRecord[]): Map<string, Set<string>>;
export declare function validateEffects(entities: EffectEntityRecord[]): void;
