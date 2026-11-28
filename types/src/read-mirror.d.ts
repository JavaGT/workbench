import { type SqliteStatement } from './sqlite-driver.js';
import type { ReadMirrorDescription } from './db-adapter.js';
export type ReadMirrorStatementKind = 'read' | 'write' | 'ddl' | 'pragma' | 'transaction' | 'refuse';
export declare class ReadMirrorError extends Error {
    readonly code = "WB_READ_MIRROR_REFUSED";
    readonly kind: ReadMirrorStatementKind;
    constructor(kind: Exclude<ReadMirrorStatementKind, 'read'>, detail: string);
}
export declare function classifyReadMirrorStatement(sql: string): ReadMirrorStatementKind;
export type ReadMirrorHandle = {
    prepare(sql: string): SqliteStatement;
    exec(sql: string): unknown;
    close(): void;
};
export declare function openReadMirror(description: ReadMirrorDescription): ReadMirrorHandle;
