import type { SharedClock } from './clock-runner.js';
import type { Principal } from './principal.js';
interface SimulationDb {
    prepare(sql: string): {
        all(...params: unknown[]): RowLike[];
    };
}
interface RowLike {
    id: string | number;
    [field: string]: unknown;
}
interface SimulationDispatchArgs {
    actionId: string;
    type: string;
    principal: Principal;
    payload: Record<string, unknown>;
}
export interface StartSimulationOptions {
    db: SimulationDb;
    entities: Iterable<unknown>;
    dispatch: (args: SimulationDispatchArgs) => unknown;
    clock: SharedClock | null | undefined;
}
export interface SimulationHandle {
    stop(): void;
    _tick?(ms: number): Promise<void>;
}
export declare function startSimulation({ db, entities, dispatch, clock }: StartSimulationOptions): SimulationHandle;
export {};
