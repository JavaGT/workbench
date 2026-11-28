import { type SearchPlugin } from './search-plugin.js';
import { type SearchShadowCapabilities } from './search-reconcile.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { EntityRecord } from './row-grant.js';
export type Fts5Tokenizer = 'unicode61' | 'porter' | 'trigram';
export declare class Fts5QueryValidationError extends Error {
    constructor(message: string);
}
export interface Fts5PluginSource {
    readonly entity: string;
    readonly fields: readonly string[];
    readonly scopeField?: string;
}
export interface Fts5SearchAdmission {
    readonly entity: EntityRecord;
    readonly adapter: AuthorizationAdapter;
}
export interface Fts5PluginOptions {
    readonly id: string;
    readonly version: string;
    readonly source: Fts5PluginSource;
    readonly tokenizer?: Fts5Tokenizer;
    readonly snippetLength?: number;
    readonly admission: Fts5SearchAdmission;
}
export interface Fts5SearchHit extends Readonly<Record<string, unknown>> {
    readonly id: string;
    readonly rank: number;
    readonly excerptField?: string;
    readonly excerpt?: string;
}
export interface Fts5Plugin extends SearchPlugin, SearchShadowCapabilities {
    readonly tokenizer: Fts5Tokenizer;
}
export declare function fts5TableDdl(entity: string, field: string, tokenizer?: Fts5Tokenizer): string;
/**
 * Turn a raw caller query into a safe FTS5 MATCH expression.
 *
 * Every term is quoted, so punctuation and FTS5 metacharacters in user text
 * are literal content rather than syntax. The three boolean operators and
 * prefix `*` are preserved only in their valid structural positions, so
 * multi-term AND/OR and phrase/prefix search keep working. Malformed syntax
 * (dangling/adjacent operators, unbalanced quotes, stray wildcards) is
 * rejected here instead of reaching SQLite as a parser error.
 */
export declare function sanitizeFts5Query(query: string): string;
export declare function createFts5Plugin(options: Fts5PluginOptions): Fts5Plugin;
