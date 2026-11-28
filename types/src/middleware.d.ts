import { type HttpResponseLike } from './http-response.js';
export declare const applySecurityHeaders: (res: HttpResponseLike & {
    setHeader(name: string, value: string): unknown;
}) => void;
export type TrustedProxies = boolean | readonly string[] | ((ip: string) => boolean);
export declare function isTrustedProxy(ip: string | undefined | null, trustedProxies?: TrustedProxies): boolean;
export interface ClientIpRequestLike {
    headers?: {
        'x-forwarded-for'?: string | string[];
        [key: string]: string | string[] | undefined;
    };
    socket?: {
        remoteAddress?: string;
    };
}
export declare function resolveClientIp(req: ClientIpRequestLike, trustedProxies?: TrustedProxies): string | undefined;
export declare function sameOriginAsHost(headerValue: string | undefined, host: string | undefined): boolean | null;
export interface SameOriginRequestLike {
    headers: {
        host?: string;
        origin?: string;
        referer?: string;
        'x-forwarded-host'?: string | string[];
        'x-forwarded-proto'?: string | string[];
    };
    socket?: {
        remoteAddress?: string;
    };
}
export interface SameOriginOptions {
    trustedProxies?: TrustedProxies;
}
export declare function isSameOriginRequest(req: SameOriginRequestLike, options?: SameOriginOptions): boolean;
export declare function renderError(res: HttpResponseLike, err: unknown, { env }?: {
    env?: string | undefined;
}): void;
