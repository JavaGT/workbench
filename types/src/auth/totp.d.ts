export declare function base32Encode(buffer: Uint8Array): string;
export declare function base32Decode(str: string): Buffer;
export declare function hotp(secret: string, counter: number): string;
export declare function verifyTotpStep(secret: string, token: string | number, atTime?: number): {
    valid: boolean;
    counter: number | null;
};
export declare function verifyTotp(secret: string, token: string | number, atTime?: number): boolean;
export declare function generateSecret(username?: string, issuerOrOptions?: string | {
    issuer?: string;
}): {
    secret: string;
    uri: string;
};
export declare function generateBackupCodes(n?: number): {
    plainCodes: string[];
    hashedCodes: string[];
};
export declare function verifyBackupCode(hashedCodes: string[], code: string): boolean;
