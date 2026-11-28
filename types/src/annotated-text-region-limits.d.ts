import { ValidationError } from './field-strategy.js';
export declare const REGION_REPLACEMENT_MAX_UTF8_BYTES: number;
export declare const REGION_AFFECTED_ANNOTATION_MAX = 4096;
export declare const REGION_MEMBERSHIP_MAX = 8192;
export declare const REGION_TRANSITION_MAX = 4096;
export declare const REGION_PROTECTED_EDGE_MAX = 8192;
export declare const REGION_PREREQUISITE_MAX = 8192;
export declare const REGION_DESCRIPTOR_MAX_UTF8_BYTES: number;
export declare const REGION_V16_MAX_EVENT_BYTES: number;
export declare const REGION_V16_MAX_STRING_BYTES: number;
export declare const REGION_V16_MAX_DEPTH = 32;
export declare const SHA256_HEX: RegExp;
export declare const ANNOTATED_TEXT_REGION_LIMIT = "annotated-text-region-limit";
export declare const ANNOTATED_TEXT_STALE = "annotated-text-stale";
export declare function utf8ByteLength(value: string): number;
export declare function regionLimitError(reason: string): ValidationError;
export declare function regionStaleError(reason: string): ValidationError;
export declare function assertSha256Digest(value: unknown, label: string): string;
/**
 * Canonical digest input: 32-bit big-endian length + UTF-8 bytes per field.
 * Delimiter-ambiguous JSON and caller-supplied raw bytes are rejected.
 */
export declare function lengthPrefixedUtf8Digest(fields: readonly string[]): string;
export declare function sha256Utf8(value: string): string;
