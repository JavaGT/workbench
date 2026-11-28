import type { KeyObject } from 'node:crypto';
export interface RpConfig {
    name: string;
    id: string;
    origin: string;
    requireUserVerification?: boolean;
}
interface RpOptions {
    rp?: Partial<RpConfig>;
}
export declare function rpConfig(cfg?: RpOptions): Readonly<RpConfig>;
export declare function generateChallenge(length?: number): string;
interface SqlStatementLike {
    run(...params: unknown[]): {
        changes: number | bigint;
    };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
}
interface SqlDbLike {
    exec?(sql: string): unknown;
    prepare(sql: string): SqlStatementLike;
}
export interface ChallengeEntry {
    created: number;
    [key: string]: unknown;
}
export interface ChallengeStore {
    set(challenge: string, data?: Record<string, unknown>): string;
    get(challenge: string): ChallengeEntry | null;
    consume(challenge: string): ChallengeEntry | null;
    size(): number;
    destroy(): void;
}
export interface ChallengeStoreOptions {
    ttlMs?: number;
    maxSize?: number;
    db?: SqlDbLike | null;
    now?: () => number;
}
export declare function createChallengeStore(ttlMsOrOptions?: number | ChallengeStoreOptions, extraOptions?: Omit<ChallengeStoreOptions, 'ttlMs'>): ChallengeStore;
export declare const challengeStore: ChallengeStore;
export declare function parseClientDataJSON(base64urlStr: string): Record<string, unknown>;
export declare function parseAuthenticatorData(authData: Buffer): {
    rpIdHash: Buffer;
    flags: number;
    signCount: number;
};
export interface CborResult {
    value: unknown;
    pos: number;
}
export interface CborTag {
    tag: number;
    value: unknown;
}
export declare function decodeCbor(buf: Buffer, offset?: number, depth?: number): CborResult;
export declare function decodeCosePublicKey(coseBuf: Buffer): Buffer;
interface PublicKeyCredential {
    id?: string;
    rawId?: string;
    type?: string;
    name?: string;
    transports?: string | string[];
    backedUp?: unknown;
    response: {
        clientDataJSON: string;
        attestationObject?: string;
        authenticatorData?: string;
        signature?: string;
        userHandle?: string;
    };
}
interface StoredCredential {
    credentialId: string;
    publicKey: string;
    signCount?: number;
}
export interface VerifyAuthenticationOptions {
    requireUserVerification?: boolean;
}
export declare function verifyRegistration(challenge: string, credential: PublicKeyCredential, rp: Readonly<RpConfig>): {
    credentialId: string;
    publicKey: string;
    signCount: number;
};
export declare function verifyAuthentication(challenge: string, credential: PublicKeyCredential, storedCredential: StoredCredential, rp: Readonly<RpConfig>, options?: VerifyAuthenticationOptions): {
    signCount: number;
};
export declare function buildRpIdHash(rpId: string): Buffer;
export declare function buildAuthenticatorData({ rpIdHash, flags, signCount, credentialId, publicKey }: {
    rpIdHash: Buffer;
    flags: number;
    signCount: number;
    credentialId?: string;
    publicKey?: string;
}): Buffer;
export declare function buildClientDataJSON({ challenge, origin, type }: {
    challenge: string;
    origin: string;
    type: string;
}): string;
export declare function signAssertion(privateKey: KeyObject, authenticatorDataBuf: Buffer, clientDataJSONBase64url: string): string;
export declare function cosePublicKeyFromKeyPair(keypair: {
    publicKey: {
        export(options: {
            format: 'jwk';
        }): {
            kty?: string;
            crv?: string;
            x?: string;
            y?: string;
            n?: string;
            e?: string;
        };
    };
}): string;
export declare function buildAttestationObject({ fmt, attStmt, authData }: {
    fmt?: string;
    attStmt?: Record<string, unknown>;
    authData: string | Buffer;
}): string;
export {};
