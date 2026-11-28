declare const PRINCIPAL_TYPES: readonly ['user', 'link', 'system', 'apiKey'];
type PrincipalType = (typeof PRINCIPAL_TYPES)[number];
export interface PrincipalSnapshotInput {
    declaration: string;
    principal: {
        type: string;
        id: string;
    };
}
export interface ParsedPrincipalSnapshotScope {
    declaration: string;
    type: PrincipalType;
    id: string;
}
export declare function principalSnapshotScope({ declaration, principal: { type, id } }: PrincipalSnapshotInput): string;
export declare function parsePrincipalSnapshotScope(key: string): ParsedPrincipalSnapshotScope;
export {};
