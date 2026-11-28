import { type Principal } from './principal.js';
import { type OperationCategory } from './operation.js';
export type MachinePrincipal = Principal & {
    readonly type: 'system';
    readonly id: string;
    readonly attributes: Readonly<{
        source: string;
        machine: true;
        operations: readonly string[];
    }>;
};
export interface MachinePrincipalInput {
    id: string;
    operations: readonly string[];
}
export declare function machinePrincipal({ id, operations }: MachinePrincipalInput): MachinePrincipal;
export declare function isMachinePrincipal(principalLike: unknown): principalLike is MachinePrincipal;
export declare function machineOperations(principalLike: Principal | null | undefined): readonly string[] | null;
export declare function machineAllows(principalLike: Principal | null | undefined, operation: string | OperationCategory | null | undefined): boolean;
