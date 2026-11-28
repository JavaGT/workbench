export type Capability = {
    readonly capability: string;
};
export type GrantDecision = {
    readonly granted: true;
    readonly capabilities: readonly Capability[];
} | {
    readonly granted: false;
    readonly reason: string | null;
};
export declare const read: Capability;
export declare const write: Capability;
export declare const subscribe: Capability;
export declare const admin: Capability;
export declare function grant(...capabilities: Capability[]): Extract<GrantDecision, {
    granted: true;
}>;
export declare function deny(reason?: string | null): Extract<GrantDecision, {
    granted: false;
}>;
