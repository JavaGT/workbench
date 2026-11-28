export declare const SEARCH_STALENESS_TABLE_NAME = "_SearchStaleness";
export declare const DERIVED_RESOURCE_TABLE_NAME = "_DerivedResource";
export declare const SCHEMA_MAINTENANCE_TABLE_NAME = "_SchemaMaintenance";
export declare function renderSearchStalenessDdl(tableName: string): string;
export declare const SEARCH_STALENESS_LEDGER_DDL: string;
export declare const DERIVED_RESOURCE_TABLE_DDL = "CREATE TABLE IF NOT EXISTS _DerivedResource (\n  id TEXT PRIMARY KEY,\n  state TEXT NOT NULL,\n  attempts INTEGER NOT NULL,\n  lastError TEXT,\n  updatedAt TEXT NOT NULL\n)";
export declare const SCHEMA_MAINTENANCE_TABLE_DDL = "CREATE TABLE IF NOT EXISTS _SchemaMaintenance (\n  id TEXT PRIMARY KEY,\n  description TEXT NOT NULL,\n  state TEXT NOT NULL,\n  progress TEXT NOT NULL,\n  attempts INTEGER NOT NULL,\n  lastError TEXT\n)";
export declare const OPERATIONAL_LEDGER_DDL: readonly string[];
