import { type DbHandle } from './driver.js';
export interface ProtectedArtefactWriteCapability {
    /** Insert a row into a declared application-owned protected table, atomically with this action's commit. */
    write(table: string, values: Readonly<Record<string, unknown>>): number;
    /** Permanently delete rows from a declared protected table by equality predicate, atomically with this action's commit. */
    erase(table: string, where: Readonly<Record<string, unknown>>): number;
}
export interface ProtectedArtefactCapability extends ProtectedArtefactWriteCapability {
    close(): void;
}
export declare function validateProtectedArtefactsDeclaration(declaration: unknown, label: string): readonly string[];
export declare function protectedArtefactCapability(db: DbHandle, tables: readonly string[]): ProtectedArtefactCapability;
