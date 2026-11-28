import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { OwnedLiveDelivery } from './live-delivery-public.js';
export declare const DEFAULT_BOOTSTRAP_LIMIT: number;
/**
 * Bind a public LiveDelivery to conventional Node HTTP routes.
 *
 * `GET {path}/bootstrap?scope=<scope>&mode=snapshot|catchup&after=<cursor>`
 * returns a package-owned recipient snapshot/catch-up result. `GET
 * {path}/events?scope=<scope>&after=<cursor>` is an SSE stream whose data
 * frames are arrays of recipient envelopes. Return false for unrelated routes.
 */
export declare function createLiveDeliveryHttpHandler({ delivery, principalOf, path, maxSubscriptions, bootstrapLimit, log, }: {
    delivery: OwnedLiveDelivery;
    principalOf: (request: IncomingMessage, hint?: {
        viewAs?: unknown;
    }) => Principal | Promise<Principal>;
    path?: string;
    maxSubscriptions?: number;
    bootstrapLimit?: number;
    log?: FrameworkLog | null;
}): (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
