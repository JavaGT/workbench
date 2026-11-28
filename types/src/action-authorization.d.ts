import type { Capability } from './grant.js';
import { type AuthorizationAdapter } from './authorization-adapter.js';
import type { Principal } from './principal.js';
declare const AUTHORIZED_ROWS: unique symbol;
interface AuthorizedRowRequirement {
    readonly entity: string | {
        readonly name: string;
    };
    readonly id: string;
    readonly capability: Capability;
}
type AuthorizeContext = {
    readonly payload: unknown;
    readonly principal: Principal;
};
type AuthorizedRowsResolver = (context: AuthorizeContext) => readonly AuthorizedRowRequirement[] | Promise<readonly AuthorizedRowRequirement[]>;
type AuthorizedRowsDeclaration = ((context: AuthorizeContext) => readonly AuthorizedRowRequirement[] | Promise<readonly AuthorizedRowRequirement[]>) & {
    readonly [AUTHORIZED_ROWS]: true;
};
export declare function authorizedRows(resolve: AuthorizedRowsResolver): AuthorizedRowsDeclaration;
export declare function isAuthorizedRows(value: unknown): value is AuthorizedRowsDeclaration;
interface RowEntity {
    readonly name: string;
    deserializeRow(row: Record<string, unknown>): unknown;
}
interface WorkbenchAppLike {
    readonly entities?: ReadonlyMap<string, RowEntity>;
}
export declare function bindAuthorizedRows(declaration: AuthorizedRowsDeclaration, app: WorkbenchAppLike, authorization?: AuthorizationAdapter): (context: AuthorizeContext) => Promise<boolean>;
export {};
