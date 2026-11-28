import { type Principal } from './principal.js';
import { type QueryInvalidationHub } from './query-scoped-read.js';
import { type HttpResponseLike } from './http-response.js';
import { type FrameworkApp, type FrameworkRequest } from './http-routes-shared.js';
export declare function handleQueryRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal: Principal | null | undefined): Promise<boolean>;
export declare function handleQueryFamilyRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal: Principal | null | undefined): Promise<boolean>;
export declare function ensureQueryInvalidationHub(app: FrameworkApp): QueryInvalidationHub;
export declare function handleQueryInvalidationRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal: Principal | null | undefined): Promise<boolean>;
