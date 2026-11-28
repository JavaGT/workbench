import type { DbHandle } from './driver.js';
import type { CompositeEvidence, CompositeJournalConfig } from './pipeline-event-core.js';
export declare function captureCompositeBeforeEvidence(db: DbHandle, finalizedEvents: any[], compositeJournal: CompositeJournalConfig | undefined): CompositeEvidence | null;
export declare function recordCompositeJournalEvidence(db: DbHandle, finalizedEvents: any[], compositeJournal: CompositeJournalConfig, compositeEvidence: CompositeEvidence | null, { actionId, now, privateFact }: {
    actionId: string;
    now: string;
    privateFact: unknown;
}): void;
