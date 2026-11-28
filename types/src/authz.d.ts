import type { ReadScopeTemplate } from './scope-sql.js';
interface EntityAuthzInput {
    fields: Record<string, unknown>;
    grant?: unknown;
    declaredChecks?: Record<string, unknown>;
    compiledChecks?: Record<string, unknown>;
}
interface EntityAuthz {
    registry: Record<string, unknown>;
    readScope?: ReadScopeTemplate;
    scopeAst?: unknown;
    clauses?: unknown;
}
export declare function compileEntityAuthz(name: string, { fields, grant, declaredChecks, compiledChecks }: EntityAuthzInput): EntityAuthz;
export {};
