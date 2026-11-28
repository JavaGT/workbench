import type { Server, IncomingMessage } from 'node:http';
import type { LiveDeliveryCore } from './live-delivery-core.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { LiveEntityRecord, MayVerb } from './live-fanout.js';
import type { Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { LiveDatabase } from './live-fanout.js';
/**
 * Create the Live Delivery subsystem and attach it to an HTTP server.
 *
 * @param {import('node:http').Server} httpServer
 * @param {object} [options]
 * @param {string} [options.path='/events']
 * @param {Function|null} [options.mayVerb] — same engine REST uses
 * @param {Function} [options.principalOf] — same principal resolver HTTP uses
 * @param {object|null} [options.db]
 * @param {Function|null} [options.resolveEntity] — name → entity record
 * @param {Function} [options.ready] — resolves when protocol admission is safe
 * @param {object|null} [options.log] — application-owned structured logger
 * @returns {{ count: Function, close: Function, createConsumer: Function, wake: Function, core: LiveDeliveryCore }}
 */
export declare function createWebSocketLiveDelivery(httpServer: Server, { path, mayVerb, authorization, principalOf, db, resolveEntity, ready, log, }?: {
    path?: string;
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    principalOf?: (req: IncomingMessage) => Principal | Promise<Principal>;
    db?: LiveDatabase | null;
    resolveEntity?: ((name: string) => LiveEntityRecord | undefined | null) | null;
    ready?: () => Promise<unknown>;
    log?: FrameworkLog | null;
}): {
    count: () => number;
    close: () => Promise<void>;
    createConsumer: () => (events: Array<{
        scope?: string;
    }>) => Promise<void>;
    wake: (scope: string) => void;
    core: LiveDeliveryCore;
};
/** @deprecated Use createWebSocketLiveDelivery — same function. */
export declare const createLiveServer: typeof createWebSocketLiveDelivery;
