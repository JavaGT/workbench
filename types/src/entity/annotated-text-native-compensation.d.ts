import type { DbHandle } from '../driver.js';
import { type RegionCompensationContext, type RegionCompensationEvent } from '../annotated-text-region-compensation.js';
import { type CanonicalOperatedEvent } from '../annotated-text-operated-event.js';
import { type NativeCompensationFact, type NativeTextHistoryFact } from './annotated-text-native-history.js';
export type NativeTextCompensationResult = Readonly<{
    outcome: 'applied';
    event: RegionCompensationEvent;
    eventDataText: string;
}> | Readonly<{
    outcome: 'noop';
    code: 'insert-partially-deleted' | 'target-moved' | 'unsupported-target';
    reason: string;
}>;
export declare function planNativeTextCompensation({ origin, target, context, actionId, direction, db, }: {
    origin: NativeTextHistoryFact;
    target: CanonicalOperatedEvent;
    context: RegionCompensationContext;
    actionId: string;
    direction: 'undo' | 'redo';
    db: DbHandle;
}): NativeTextCompensationResult;
export type NativeCompensationApplication = Readonly<{
    events: readonly unknown[];
    privateFact: NativeCompensationFact;
    historyOutcome: 'applied' | 'noop';
}>;
export declare function compensateNativeTextHistory({ db, name, fieldName, descriptor, scope, principal, actionId, payload, sourceFact, }: {
    db: DbHandle;
    name: string;
    fieldName: string;
    descriptor: unknown;
    scope: string;
    principal: unknown;
    actionId: string;
    payload: {
        readonly id: string;
        readonly history: {
            readonly rootActionId: string;
            readonly targetActionId: string;
            readonly direction: 'undo' | 'redo';
        };
    };
    sourceFact: unknown;
}): NativeCompensationApplication | null;
