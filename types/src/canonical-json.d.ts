import { ValidationError } from './field-strategy.js';
/** Typed rejection for a non-JSON-safe value handed to canonicalStringify. */
export declare class CanonicalJsonError extends ValidationError {
    constructor(message: string);
}
/**
 * Canonical stable serialization: recursively sorted object keys, arrays in
 * their given order. Two JSON-equivalent plain-JSON payloads always produce the
 * same string. Throws `CanonicalJsonError` naming the offending path on ANY
 * non-JSON-safe value — never a silent coercion.
 */
export declare function canonicalStringify(value: unknown): string;
