import { type HttpResponseLike } from './http-response.js';
import { type Principal } from './principal.js';
import { type FrameworkApp, type FrameworkRequest } from './http-routes-shared.js';
export interface BlobUploadRouteOptions {
    maxBytes?: number;
}
export declare function handleBlobUploadRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal: Principal | null | undefined, options?: BlobUploadRouteOptions): Promise<boolean>;
export declare function handleBlobReadRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal?: Principal | null): Promise<boolean>;
