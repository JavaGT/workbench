/** A durable endpoint whose anchor/basis no longer exists in the live family. */
export declare class AnnotatedTextLostAnchorError extends Error {
    readonly code = "annotated-text-lost-anchor";
    constructor(message: string);
}
