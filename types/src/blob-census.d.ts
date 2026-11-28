export type BlobLifecycleKind = 'pending' | 'adopt' | 'finalize';
export type BlobErasureCategory = 'deletable' | 'retained' | 'derived';
export type BlobOwnership = 'exclusive' | 'shared';
export interface BlobReference {
    /** SQL table holding the blob id column. */
    table: string;
    /** SQL column holding the blob id. */
    column: string;
    /** The resource generation that owns these bytes. */
    owningResource: string;
    /** Field name on the owning resource. */
    field: string;
    /** Lifecycle stage a reference must reach before its bytes are reapable. */
    lifecycle: BlobLifecycleKind;
    /** What erasure does with the bytes when the owning generation is removed. */
    erasureCategory: BlobErasureCategory;
    /** Explicit ownership model; hash equality never implies shared ownership. */
    ownership: BlobOwnership;
}
/** Action-level blob-field declaration. owningResource + erasureCategory are required (S6 #4). */
export interface BlobFieldDeclaration {
    actionName: string;
    field: string;
    resourceField: string;
    purgeActionName?: string;
    owningResource: string;
    erasureCategory: BlobErasureCategory;
    ownership?: BlobOwnership;
    lifecycle?: BlobLifecycleKind;
}
export interface BlobCensus {
    /** Every declared blob reference, in deterministic (table, column) order. */
    readonly references: readonly BlobReference[];
    /**
     * Entity-derived references only — the subset the framework blob pipeline
     * (adopt-in-dispatch, the blob.finalize post-commit consumer, and its boot
     * reconcile sweep) resolves blob ids from. Action-level declarations whose
     * column is not an entity `blob: true` field are NOT here: those bytes are
     * owned by the pending-blob pipeline, which finalizes them itself.
     */
    readonly entityReferences: readonly BlobReference[];
    readonly byResource: ReadonlyMap<string, readonly BlobReference[]>;
    readonly byTableColumn: ReadonlyMap<string, readonly BlobReference[]>;
}
export interface BlobCensusInput {
    entities: ReadonlyMap<string, {
        name: string;
        fields?: Readonly<Record<string, unknown>>;
    }>;
    declaredBlobFields?: readonly BlobFieldDeclaration[];
}
/** Deterministic, DB-free census compilation from declarations (S6/A3). */
export declare function compileBlobCensus({ entities, declaredBlobFields }: BlobCensusInput): BlobCensus;
/** The empty census — an unengaged blob seam with no declared references. */
export declare const EMPTY_BLOB_CENSUS: BlobCensus;
