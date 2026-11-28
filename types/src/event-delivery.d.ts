export declare function isAuthoritativeEnvelope(envelope: unknown): envelope is {
    type: 'event' | 'state';
};
export declare function envelopeDiagnostics(envelope: unknown): Readonly<{
    kind: string;
    entity?: string;
    id?: string;
    seq?: number;
    reason?: string;
}>;
export declare function publicEvent<T extends {
    data?: Record<string, unknown> | null;
}>(event: T): T;
