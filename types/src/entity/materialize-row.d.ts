import { type FieldDescriptor } from '../field-strategy.js';
export declare function materializeStoredRow(storedRow: Record<string, unknown> | null | undefined, fields: Record<string, FieldDescriptor>, { freeze }?: {
    freeze?: boolean;
}): Record<string, unknown> | null | undefined;
