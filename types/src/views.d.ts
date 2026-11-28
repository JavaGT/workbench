import { type HttpResponseLike } from './http-response.js';
export declare function parseAcceptEncoding(headerValue: string | undefined): Record<string, number>;
export declare function mergeVary(existing: string | undefined | null, name: string): string;
export declare function escapeHtml(value: unknown): string;
export declare function resolveTemplate(viewsDir: string, name: string, data?: Record<string, unknown>): string;
export declare function matchExtension(filename: string): string;
export declare function isSafePath(root: string, requested: string): boolean;
export declare function stripPrefix(url: string, prefix?: string): string;
export interface StaticRequest {
    url?: string;
    params?: {
        path?: string;
    };
    headers?: Record<string, string | undefined>;
}
export interface ServeStaticOptions {
    prefix?: string;
    isManagedPath?: (resolvedPath: string) => boolean;
    cacheControl?: Record<string, string>;
    precompressed?: boolean;
}
export declare function serveStatic(dir: string, options?: ServeStaticOptions): (req: StaticRequest, res: HttpResponseLike, next?: (err?: unknown) => unknown) => unknown;
export declare function matchCacheControl(relPath: string, policies: Record<string, string> | undefined): string | undefined;
