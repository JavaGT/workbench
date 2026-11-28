import type { AdmissionReasonCode, ResourceCategory } from './authorization-adapter.js';
import type { OperationCategory } from './operation.js';
import { type Principal, type PrincipalStatus, type PrincipalType } from './principal.js';
export type AuditClassification = 'security' | 'diagnostic';
export type AuditOutcome = 'allow' | 'deny';
export type OpaqueId = string;
export declare function isOpaqueId(value: string): boolean;
export declare function sanitizeOpaqueId(value: string | null | undefined): string | null;
export interface AuditActor {
    readonly type: PrincipalType;
    readonly id: string | null;
    readonly status: PrincipalStatus;
}
export interface AuditMembershipDetail {
    readonly kind: 'membership';
    /** The affected member (subject), never the acting principal (that is actor). */
    readonly subjectId: string | null;
    readonly roleBefore: string | null;
    readonly roleAfter: string | null;
}
/** The closed set of structured details an event may carry. Extending this union is the only way new detail shapes enter the schema. */
export type AuditEventDetail = AuditMembershipDetail;
export interface AuditEvent {
    readonly id: string;
    readonly time: number;
    readonly actor: AuditActor;
    readonly operation: string | null;
    readonly resourceCategory: ResourceCategory;
    readonly resourceId: string | null;
    readonly outcome: AuditOutcome;
    readonly reasonCode: AdmissionReasonCode | null;
    readonly classification: AuditClassification;
    /** Structured, closed-vocabulary detail; sanitized and frozen by the emitter. */
    readonly detail?: AuditEventDetail | null;
}
export type AuditRetention = string;
export interface RetentionConfig {
    readonly security: AuditRetention;
    readonly diagnostic: AuditRetention;
}
export interface AuditInput {
    readonly principal: Principal;
    readonly operation: OperationCategory | string | null;
    readonly resourceCategory: ResourceCategory;
    readonly resourceId?: string | null;
    readonly outcome: AuditOutcome;
    readonly reasonCode?: AdmissionReasonCode | null;
    /** Optional closed-vocabulary detail (e.g. membership subject + role delta). */
    readonly detail?: AuditEventDetail | null;
}
export interface AuditSink {
    write(event: AuditEvent, retention: AuditRetention): void;
}
export declare const noopAuditSink: AuditSink;
export interface AuditorOptions {
    readonly sink?: AuditSink;
    readonly sinks?: Partial<Record<AuditClassification, AuditSink>>;
    readonly retentionConfig: RetentionConfig;
    readonly now?: () => number;
    readonly id?: () => string;
}
export interface Auditor {
    readonly retentionConfig: RetentionConfig;
    auditSecurity(input: AuditInput): AuditEvent;
    auditDiagnostic(input: AuditInput): AuditEvent;
}
export declare function createAuditor({ sink, sinks, retentionConfig, now, id, }: AuditorOptions): Auditor;
