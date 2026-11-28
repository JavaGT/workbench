type TriggerFunction = ((...args: unknown[]) => unknown) | undefined;
type WithPayload = undefined | null | ((...args: unknown[]) => unknown) | Record<string, unknown>;
interface ScheduleOptions {
    key?: string;
    while?: unknown;
    with?: unknown;
    when?: unknown;
}
interface ScheduleDescriptorBase {
    key: string | undefined;
    field: unknown;
    when: TriggerFunction;
    while: TriggerFunction;
    with: WithPayload;
}
interface ScheduleAtDescriptor extends ScheduleDescriptorBase {
    kind: 'schedule.at';
}
export interface ScheduleAfterDescriptor extends ScheduleDescriptorBase {
    kind: 'schedule.after';
    delay: number;
}
export declare const schedule: {
    at(field: unknown, options?: ScheduleOptions): ScheduleAtDescriptor;
    after(field: unknown, delay: number | string, options?: ScheduleOptions): ScheduleAfterDescriptor;
};
export declare function triggerList<T>(triggerOrTriggers: T | T[] | null | undefined): T[];
export declare function schedulerSource(entityName: string, verb: string, triggerId: string): string;
export declare const tick: {
    hz(n: number, options?: ScheduleOptions): {
        kind: 'tick.hz';
        key: string | undefined;
        hertz: number;
        when: TriggerFunction;
        while: TriggerFunction;
        with: WithPayload;
    };
    every(duration: number | string, options?: ScheduleOptions): {
        kind: 'tick.every';
        key: string | undefined;
        intervalMs: number;
        when: TriggerFunction;
        while: TriggerFunction;
        with: WithPayload;
    };
};
export declare function simulate({ hz, step, when }?: SimulateOptions): SimulateDescriptor;
interface SimulateOptions {
    hz?: number;
    step?: unknown;
    when?: unknown;
}
interface SimulateDescriptor {
    kind: 'simulate';
    hz: number;
    step: (...args: unknown[]) => unknown;
    when: ((...args: unknown[]) => unknown) | undefined;
}
export declare function tickSource(entityName: string, verb: string, triggerId?: string): string;
export { discoverDueSchedules, discoverTickedRows, admitSystemMutation, startClockTriggers, rearmChangedScheduleReceipts, clearRemovedScheduleReceipts, pruneInactiveScheduleReceipts, } from './schedule-runtime.js';
export { machinePrincipal, isMachinePrincipal, machineAllows, machineOperations, type MachinePrincipal, type MachinePrincipalInput, } from './machine-principal.js';
