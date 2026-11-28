import { type WorkbenchFailure } from './outcome.js';
import { type SendJson } from './http-failure.js';
import type { HttpResponseLike } from './http-response.js';
import type { Principal } from './principal.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
declare const ACTION_PATH = "/workbench/actions";
declare const BATCH_ACTION_PATH = "/workbench/actions/batch";
declare const HISTORY_PATH = "/workbench/history";
export interface AppEntityField {
    kind?: string;
    type?: string;
    [key: string]: unknown;
}
export interface AppEntity {
    name: string;
    fields?: Readonly<Record<string, AppEntityField>>;
    applicationHttpActions?: readonly string[];
    crudHandlers?: Record<string, unknown>;
    inherit?: {
        parent: string;
        via: string;
    };
    gate?: Readonly<Record<string, (principal: unknown) => boolean>>;
    [key: string]: unknown;
}
export interface AppDb {
    prepare(sql: string): {
        get(...params: unknown[]): unknown;
        all(...params: unknown[]): unknown[];
    };
}
export interface DispatchResult {
    ok?: boolean;
    failure?: WorkbenchFailure;
    resultData?: unknown;
}
export interface ApplicationApp {
    actions?: readonly {
        type?: string;
    }[];
    entities?: ReadonlyMap<string, AppEntity>;
    db?: AppDb;
    dispatch(args: unknown): Promise<DispatchResult>;
    history?: unknown;
    log?: {
        error?(channel: string, message: string, ctx?: Record<string, unknown>): void;
    };
    _applicationLiveDelivery?: {
        wake(scope: string | undefined): unknown;
    };
    _authorization?: AuthorizationAdapter | null;
    [key: string]: unknown;
}
interface AdmittableAction {
    type?: string;
    payload?: unknown;
    scope?: string;
}
interface ActionHttpRequest {
    url?: string;
    method?: string;
    headers: Record<string, string | undefined>;
    on(event: string, listener: (...args: never[]) => void): unknown;
    off(event: string, listener: (...args: never[]) => void): unknown;
    pause(): unknown;
    resume(): unknown;
    aborted?: boolean;
    destroyed?: boolean;
}
export declare function installHistoryHttpDispatcher(app: ApplicationApp, dispatch: (command: unknown, args: unknown) => Promise<DispatchResult>): void;
export declare function installBatchHttpDispatcher(app: ApplicationApp, dispatch: (args: unknown) => Promise<DispatchResult>): void;
/** Single admission predicate for registered, opted-in CRUD, and annotated-text actions. */
export declare function admitsApplicationHttpAction(app: ApplicationApp, request: AdmittableAction): boolean;
export interface PrincipalOf {
    (req: unknown, hint?: {
        viewAs?: unknown;
    }): Promise<Principal> | Principal;
}
/** Handle the fixed HTTP skin for application-registered actions. */
export declare function handleApplicationActionHttp(app: ApplicationApp, req: ActionHttpRequest, res: HttpResponseLike, principalOf: PrincipalOf, sendJson: SendJson): Promise<boolean>;
export { ACTION_PATH, BATCH_ACTION_PATH, HISTORY_PATH };
