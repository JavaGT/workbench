import { type Principal } from './principal.js';
import type { DbHandle } from './driver.js';
export interface IncOperator {
    readonly kind: 'inc';
    readonly value: number;
}
export interface DecOperator {
    readonly kind: 'dec';
    readonly value: number;
}
export type FieldOperator = IncOperator | DecOperator;
export declare function inc(n: number): IncOperator;
export declare function dec(n: number): DecOperator;
export interface SelfSentinel {
    readonly kind: 'self';
    readonly name?: undefined;
}
export declare const self: SelfSentinel;
export interface EffectTarget {
    readonly name?: string;
    readonly kind?: undefined;
    readonly admitsEffects?: (ctx: {
        effect: string;
        principal: Principal;
        delta: unknown;
        origin: {
            id?: string;
        };
    }) => boolean;
}
export interface ManySentinel {
    readonly kind: 'many';
    readonly target: EffectTarget;
    readonly overField: unknown;
    readonly name?: undefined;
}
export declare function many(target: EffectTarget, { over }: {
    over: unknown;
}): ManySentinel;
export type EffectMutate = EffectTarget | SelfSentinel | ManySentinel;
export interface EffectWithContext {
    delta: Record<string, unknown>;
    origin: {
        id?: string;
    };
    member?: unknown;
}
export interface EffectWhenContext {
    delta: Record<string, unknown>;
    origin: {
        id?: string;
    };
}
export interface EffectStateTransition {
    readonly fieldName: string;
    readonly from?: unknown;
    readonly to?: unknown;
}
export interface EffectDeclaration {
    readonly mutate?: EffectMutate;
    readonly with?: ((ctx: EffectWithContext) => Record<string, unknown>) | Record<string, unknown>;
    readonly when?: (ctx: EffectWhenContext) => boolean;
    readonly _stateTransition?: EffectStateTransition;
}
export interface EffectTriggerEvent {
    readonly type: string;
    readonly scope: string;
    readonly data?: Record<string, unknown>;
    readonly _stateTransitions?: readonly EffectStateTransition[];
}
export interface TargetEvent {
    type: string;
    scope: string;
    data: Record<string, unknown>;
    _effectSource: string;
    _effectPrincipal: Principal;
    _parentActionId: string;
}
export interface ExecuteEffectContext {
    triggerEvent: EffectTriggerEvent;
    actionId: string;
    sourceEntityName: string;
    db: DbHandle | null | undefined;
    overFieldName?: string;
}
export declare function executeEffect(effect: EffectDeclaration, { triggerEvent, actionId, sourceEntityName, db, overFieldName }: ExecuteEffectContext): TargetEvent[];
export interface RegistryEffectEntry {
    sourceEntity: string;
    effect: EffectDeclaration;
    overFieldName?: string;
}
export declare function executeEffectsForEvent(event: EffectTriggerEvent, effectsRegistry: Map<string, RegistryEffectEntry[]>, { actionId, db }: {
    actionId: string;
    db?: DbHandle | null;
}): TargetEvent[];
