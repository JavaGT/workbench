import type { Principal } from './principal.js';
import { type HttpResponseLike } from './http-response.js';
import { type FrameworkApp, type FrameworkRequest } from './http-routes-shared.js';
export declare function handleResyncRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike, principal: Principal | null | undefined): Promise<boolean>;
