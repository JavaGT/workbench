import type { Principal } from './principal.js';
import type { SharedClock } from './clock-runner.js';
import type { FieldDescriptor } from './field-strategy.js';
import type { DbHandle } from './driver.js';
interface ScheduleEntity {
    name: string;
    fields?: Record<string, FieldDescriptor>;
    schedule?: Record<string, unknown>;
}
interface ScheduleDiscovery {
    entity: string;
    verb: string;
    rowId: string;
    payload: Record<string, unknown>;
    triggerId: string;
}
interface ClockDispatch {
    (input: {
        actionId: string;
        type: string;
        principal: Principal;
        payload: Record<string, unknown>;
    }): unknown;
}
export declare function discoverDueSchedules(db: DbHandle, entities: Array<ScheduleEntity | null | undefined>, now: number): ScheduleDiscovery[];
export declare function discoverTickedRows(db: DbHandle, entities: Array<ScheduleEntity | null | undefined>, _now: number, intervalMs?: number | null): ScheduleDiscovery[];
export declare function rearmChangedScheduleReceipts({ entity, event, principal, db }: {
    entity?: ScheduleEntity | null;
    event?: {
        data?: unknown;
    } | null;
    principal?: {
        type?: string;
        attributes?: Record<string, unknown>;
    } | null;
    db?: DbHandle | null;
}): number;
export declare function clearRemovedScheduleReceipts({ entity, rowId, db }: {
    entity?: ScheduleEntity | null;
    rowId?: unknown;
    db?: DbHandle | null;
}): number;
export declare function pruneInactiveScheduleReceipts({ db, entities }: {
    db?: DbHandle | null;
    entities?: ReadonlyMap<string, ScheduleEntity> | Array<ScheduleEntity | null | undefined> | null;
}): number;
export declare function admitSystemMutation({ entity, verb, rowId, payload, principal, db, now }: {
    entity: ScheduleEntity;
    verb: string;
    rowId: unknown;
    payload?: Record<string, unknown> | null;
    principal?: {
        type?: string;
        attributes?: Record<string, unknown>;
    } | null;
    db: DbHandle;
    now?: number | Date | string | null;
}): boolean;
/**
 * startClockTriggers — singular Schedule clock-dispatch seam.
 *
 * Owns discover → principal → dispatch for both deadline (schedule.at/after)
 * and tick (tick.hz/every) triggers. Returns a no-op `{stop(){}}` when no
 * triggers of either kind exist. Per-row deny/throw logs and continues —
 * never aborts the sweep. Admission stays on the durable variant's
 * beforeProjection seam (ADR-0002); this starter is a clock trigger only.
 *
 * @param {object} opts
 * @param {object} opts.db
 * @param {Map<string, object>|object[]} opts.entities
 * @param {function} opts.dispatch
 * @param {function} [opts.now=Date.now]
 * @param {object} [opts.clock]
 * @returns {{stop(): void}}
 */
export declare function startClockTriggers({ db, entities, dispatch, now, clock }: {
    db: DbHandle;
    entities: ReadonlyMap<string, ScheduleEntity> | ScheduleEntity[];
    dispatch: ClockDispatch;
    now?: () => number;
    clock?: SharedClock | null;
}): {
    stop(): void;
};
export {};
