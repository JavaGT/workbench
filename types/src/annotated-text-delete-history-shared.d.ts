export declare function canonicalEndpointJSON(endpoint: unknown): string;
export declare function membershipDigest(entries: ReadonlyArray<{
    ordinal: unknown;
    start: unknown;
    end: unknown;
}>): string;
/**
 * The single declaration identity used by delete capture, restore and history
 * compensation. Authored shapes (`annotation()` / `protectingAnnotation()`) and
 * compiled metadata normalize through this one function, so a default applied
 * on only one side cannot silently drift the fingerprint and turn a valid
 * native undo into a durable no-op.
 */
export declare function canonicalAnnotationDeclaration(declaration: {
    annotationName: string;
    fields?: unknown;
    empty?: unknown;
    cardinality?: unknown;
    protects?: unknown;
    placeholder?: unknown;
    accessPolicySource?: unknown;
}): Readonly<{
    annotationName: string;
    fields: Readonly<Record<string, unknown>>;
    kind: 'annotation';
    empty: 'delete' | 'orphan';
    cardinality: 'many' | 'one';
    protects: string | null;
    placeholder: string | null;
    accessPolicySource: string | null;
}>;
