export type BlobRetentionPolicyName = 'abandoned-upload' | 'replaced-generation' | 'deleted-file' | 'privacy-erasure' | 'backup-retention';
export declare const BLOB_RETENTION_POLICY_NAMES: readonly BlobRetentionPolicyName[];
export interface BlobRetentionPolicies {
    /** Abandoned-upload TTL (ms): a staged, never-claimed upload is reaped after this. */
    abandonedUploadTtlMs: number;
    /** Replaced-generation retention (ms): the readable window after the owning reference switched before reap. */
    replacedGenerationRetentionMs: number;
    /** Deleted-file cleanup (ms): the deleted live-bytes sweep delay (0 = immediate). */
    deletedFileCleanupMs: number;
    /** Privacy-erasure (ms): the erasure-class deletion sweep delay (0 = immediate). */
    privacyErasureMs: number;
    /** Backup-retention (ms): how long retained backups hold generation copies before trim. */
    backupRetentionMs: number;
}
export declare const blobRetentionDefaults: Readonly<BlobRetentionPolicies>;
/**
 * Validate + normalize a (possibly partial) named-policies override against
 * the defaults. Every policy must be a finite, non-negative millisecond
 * number; unknown policy names are rejected. Returns the frozen, fully-filled
 * policies object (the shared defaults reference when no override is given).
 */
export declare function validateBlobRetentionPolicies(policies?: Readonly<Partial<BlobRetentionPolicies>>): Readonly<BlobRetentionPolicies>;
/**
 * The single central evaluator: one named policy → its effective millisecond
 * value, fail-closed on a malformed (or missing, after validation) value.
 */
export declare function retentionMs(policies: Readonly<BlobRetentionPolicies>, name: BlobRetentionPolicyName): number;
