import type { HttpResponseLike } from './http-response.js';
import { type FrameworkApp, type FrameworkRequest } from './http-routes-shared.js';
export declare function handleClientSdkRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike): boolean;
