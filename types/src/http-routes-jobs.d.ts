import { type HttpResponseLike } from './http-response.js';
import { type MachinePrincipal } from './machine-principal.js';
import { type FrameworkApp, type FrameworkRequest } from './http-routes-shared.js';
export declare function workerMachinePrincipal(bearer: string | null, jobs: {
    authenticate(bearer: string): string | null;
}): MachinePrincipal | null;
export declare function handleJobRoute(app: FrameworkApp | null | undefined, req: FrameworkRequest, res: HttpResponseLike): Promise<boolean>;
