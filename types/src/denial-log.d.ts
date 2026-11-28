import type { AdmissionReasonCode, ResourceCategory } from './authorization-adapter.js';
import { type AuditActor, type AuditEvent, type Auditor } from './audit.js';
import type { OperationCategory } from './operation.js';
import { type Principal } from './principal.js';
import { type KeyedRateLimiter } from './rate-limit.js';
export interface DenialInput {
    readonly principal: Principal;
    readonly operation: OperationCategory | string | null;
    readonly resourceCategory: ResourceCategory;
    readonly resourceId?: string | null;
    readonly reasonCode: AdmissionReasonCode;
}
export interface DenialAuditorOptions {
    readonly auditor: Auditor;
    readonly windowMs?: number;
    readonly now?: () => number;
    readonly limiter?: KeyedRateLimiter;
}
export interface DenialAuditor {
    readonly windowMs: number;
    auditDenial(input: DenialInput): AuditEvent | null;
    keyOf(actor: AuditActor, reasonCode: AdmissionReasonCode): string;
}
export declare function createDenialAuditor({ auditor, windowMs, now, limiter, }: DenialAuditorOptions): DenialAuditor;
