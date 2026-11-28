import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { PaceProfile } from './field-pace.js';
import type { WorkbenchFailure } from './outcome.js';
import type { LiveConn, LiveDatabase, LiveEntityRecord, LiveFanoutHandle, MayVerb } from './live-fanout.js';
export interface NormalizedSubscribe {
    scope: string;
    interest: Record<string, unknown>;
}
export declare function parseSubscribeMsg(msg: unknown): NormalizedSubscribe | null;
export type SubscriptionAdmission = {
    admitted: false;
    failure: WorkbenchFailure;
} | {
    admitted: true;
    scope: string;
    entityName: string;
    id: unknown;
    idStr: string;
    fields: Record<string, true> | null;
    pace: PaceProfile | null;
    carets: string[] | null;
    interest: Record<string, unknown>;
};
export declare function authorizeSubscription(msg: unknown, conn: LiveConn, { resolveEntity, mayVerb, authorization, db, fanout, }: {
    resolveEntity: ((name: string) => LiveEntityRecord | undefined | null) | null | undefined;
    mayVerb: MayVerb | null | undefined;
    authorization?: AuthorizationAdapter;
    db: LiveDatabase | null | undefined;
    fanout: LiveFanoutHandle;
}): Promise<SubscriptionAdmission>;
export declare const normalizeSubscribeMsg: typeof parseSubscribeMsg;
