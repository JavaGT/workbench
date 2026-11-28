import { type DbHandle } from './driver.js';
export type TableGuardFail = (message: string) => never;
export declare function applicationTable(db: DbHandle, table: unknown, allowedTables: ReadonlySet<string>, operation: 'reads' | 'writes', fail: TableGuardFail): string;
