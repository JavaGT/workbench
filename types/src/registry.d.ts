import type { DbHandle } from './driver.js';
interface CheckRuntime {
    db: DbHandle;
    entityOf: (target: unknown) => unknown;
}
interface CheckRunContext {
    entity: Record<string, unknown>;
    principal: {
        id: string | null;
        attributes: Readonly<Record<string, unknown>>;
    };
    runtime: CheckRuntime;
}
interface CheckEntry {
    harvest: (() => unknown) | undefined;
    run: (ctx: CheckRunContext) => boolean;
    /** Declaring field, for a precise duplicate-ref-role diagnostic. */
    sourceField?: string;
}
export type CheckRegistry = Readonly<Record<string, CheckEntry>>;
export interface CheckRegistryOptions {
    fields?: Record<string, unknown>;
    declaredChecks?: Record<string, (ctx: unknown) => boolean>;
    entityName?: string;
}
export declare function buildCheckRegistry({ fields, declaredChecks, entityName }: CheckRegistryOptions): CheckRegistry;
export {};
