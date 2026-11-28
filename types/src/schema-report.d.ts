import { type MigrationLedgerState } from './migration-ledger.js';
import type { CensusEntry } from './schema-census.js';
export type SchemaLifecyclePhase = 'framework-bases' | 'entity-roots' | 'entity-side-tables' | 'indexes-and-constraints' | 'plugin-derived-resources';
export interface SchemaReportObject {
    readonly name: string;
    readonly kind: CensusEntry['objectKind'];
    readonly ownerKind: CensusEntry['kind'] | 'undeclared';
    readonly owner: string;
    readonly lifecyclePhase: SchemaLifecyclePhase | 'undeclared';
    readonly state: 'present' | 'absent';
}
export interface SchemaReport {
    readonly objects: readonly SchemaReportObject[];
    readonly ledger: MigrationLedgerState;
}
interface SchemaReportDb {
    prepare(sql: string): {
        all(...params: unknown[]): Array<Record<string, unknown>>;
    };
}
/** Build the support/pin-verification report from the SQLite catalog and census. */
export declare function createSchemaReport(db: SchemaReportDb, census: ReadonlyMap<string, CensusEntry>): SchemaReport;
export {};
