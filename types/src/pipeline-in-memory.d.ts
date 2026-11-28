import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { DataTier } from './live-tier.js';
export declare function createInMemoryServer({ handlers, authorizeFn, tierOfEvent, authorization }: {
    handlers: Record<string, any>;
    authorizeFn: (context: any) => unknown;
    tierOfEvent?: (handle: any) => DataTier | undefined;
    authorization?: AuthorizationAdapter | null;
}): {
    dispatch: ({ actionId, type, payload, principal, scope }: any) => import("./outcome.js").FailureOutcome | Readonly<{
        ok: boolean;
        deduped: boolean;
        events: unknown;
    }>;
    dispatchBatch: ({ actionId, actions, principal, scope }: {
        actionId: any;
        actions?: any[];
        principal: any;
        scope?: any;
    }) => import("./outcome.js").FailureOutcome | Readonly<{
        ok: boolean;
        deduped: boolean;
        events: unknown;
    }>;
    log: any[];
};
