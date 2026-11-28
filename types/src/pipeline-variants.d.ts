import { type SharedMutationVariantOptions, type ApplyInTxnArgs, type CompositeJournalConfig } from './pipeline-event-core.js';
export declare function durableMutationVariant({ compositeJournal, ...options }?: SharedMutationVariantOptions & {
    /** Compiled patch plans + journal routing (#122). Undefined keeps the pre-patch behavior unchanged. */
    compositeJournal?: CompositeJournalConfig;
}): Readonly<{
    name: string;
    applyInTxn(db: unknown, events: any[], args: ApplyInTxnArgs): Promise<any[]>;
    requiresPrivateFact(events: any[], actionType: unknown): boolean;
    afterCommit(events: unknown, context: unknown): Promise<void>;
}>;
export declare function liveMutationVariant(options?: SharedMutationVariantOptions): Readonly<{
    name: string;
    applyInTxn(db: unknown, events: any[], args: ApplyInTxnArgs): Promise<any[]>;
    requiresPrivateFact(events: any[], actionType: unknown): boolean;
    afterCommit(events: unknown, context: unknown): Promise<void>;
}>;
