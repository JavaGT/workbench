import { type DbHandle } from './driver.js';
import type { WriteQueue } from './write-queue.js';
export type MaintenanceSeam = {
    withForeignKeysDisabled<T>(fn: () => T | Promise<T>): Promise<T>;
};
export type MaintenanceDb = DbHandle | (() => DbHandle | null | undefined);
export declare function createMaintenanceSeam(dbOrHandle: MaintenanceDb, writeQueue: WriteQueue): MaintenanceSeam;
