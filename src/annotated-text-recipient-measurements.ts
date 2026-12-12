import type { AnnotatedTextMeasurementDescriptor, AnnotatedTextMeasurementRecipientInput, AnnotatedTextMeasurementRecipientRecord } from './annotated-text-field-types.ts';

export interface RecipientMeasurementShape {
  readonly id: string;
  readonly family: string;
  readonly formatVersion: number;
  readonly payload: any;
}

export interface RecipientRedactionMarker {
  readonly visibleStart: number;
  readonly placeholder: string;
}

const STRICT_JSON_INVALID = Symbol('strict-json-invalid');

function isArraySafely(value: unknown): value is unknown[] {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

function strictJsonCopy(value: unknown, seen: Set<object> = new Set()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : STRICT_JSON_INVALID;
  if (typeof value !== 'object') return STRICT_JSON_INVALID;
  if (seen.has(value)) return STRICT_JSON_INVALID;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return STRICT_JSON_INVALID;
      const lengthDescriptor = Object.getOwnPropertyDescriptor(value, 'length');
      if (lengthDescriptor === undefined || !('value' in lengthDescriptor)) return STRICT_JSON_INVALID;
      const length = lengthDescriptor.value;
      if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) return STRICT_JSON_INVALID;
      const keys = Reflect.ownKeys(value);
      if (keys.length !== length + 1) return STRICT_JSON_INVALID;
      for (const key of keys) {
        if (key === 'length') continue;
        if (typeof key !== 'string') return STRICT_JSON_INVALID;
        const index = Number(key);
        if (!Number.isSafeInteger(index) || index < 0 || index >= length || String(index) !== key) return STRICT_JSON_INVALID;
      }
      const copy: unknown[] = [];
      for (let index = 0; index < length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor === undefined || !('value' in descriptor) || descriptor.enumerable !== true) return STRICT_JSON_INVALID;
        const item = strictJsonCopy(descriptor.value, seen);
        if (item === STRICT_JSON_INVALID) return STRICT_JSON_INVALID;
        copy.push(item);
      }
      return copy;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return STRICT_JSON_INVALID;
    const copy: Record<string, unknown> = prototype === null ? Object.create(null) as Record<string, unknown> : {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') return STRICT_JSON_INVALID;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor) || descriptor.enumerable !== true) return STRICT_JSON_INVALID;
      const item = strictJsonCopy(descriptor.value, seen);
      if (item === STRICT_JSON_INVALID) return STRICT_JSON_INVALID;
      Object.defineProperty(copy, key, { value: item, enumerable: true, writable: true, configurable: true });
    }
    return copy;
  } catch {
    return STRICT_JSON_INVALID;
  } finally {
    seen.delete(value);
  }
}

function arrayElementValues(value: unknown[]): unknown[] | null {
  try {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, 'length');
    if (lengthDescriptor === undefined || !('value' in lengthDescriptor)) return null;
    const length = lengthDescriptor.value;
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) return null;
    const entries: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !('value' in descriptor)) return null;
      entries.push(descriptor.value);
    }
    return entries;
  } catch {
    return null;
  }
}

function recipientRecord(value: unknown, family: string, fail: (message: string) => never): RecipientMeasurementShape {
  const invalid = (): never => fail(`measurement family '${family}' recipient projection returned an invalid recipient record`);
  if (!value || typeof value !== 'object' || isArraySafely(value)) return invalid();
  let fields: Record<string, unknown> | null = null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      const keys = Reflect.ownKeys(value);
      const expectedKeys = ['id', 'family', 'formatVersion', 'payload'];
      if (keys.length === 4 && keys.every((key) => typeof key === 'string') && expectedKeys.every((key) => keys.includes(key))) {
        const collected: Record<string, unknown> = {};
        let complete = true;
        for (const key of expectedKeys) {
          const descriptor = Object.getOwnPropertyDescriptor(value, key);
          if (descriptor === undefined || !('value' in descriptor) || descriptor.enumerable !== true) { complete = false; break; }
          Object.defineProperty(collected, key, { value: descriptor.value, enumerable: true, writable: true, configurable: true });
        }
        if (complete) fields = collected;
      }
    }
  } catch {
    fields = null;
  }
  if (fields === null) return invalid();
  const { id, family: recordFamily, formatVersion, payload: rawPayload } = fields;
  if (typeof id !== 'string' || id.length === 0) return invalid();
  if (recordFamily !== family) return invalid();
  if (typeof formatVersion !== 'number' || !Number.isSafeInteger(formatVersion) || formatVersion < 1) return invalid();
  const payload = strictJsonCopy(rawPayload);
  if (payload === STRICT_JSON_INVALID) return fail(`measurement family '${family}' recipient projection is not strict JSON data`);
  return { id, family: recordFamily, formatVersion, payload };
}

/**
 * Fail closed under any redaction, like orphans: a measurement payload is
 * arbitrary extension JSON validated against the whole canonical document,
 * so it can embed hidden text or lengths, and measurement IDs and counts
 * can encode hidden content too. Under redaction the entire collection is
 * withheld unless the family's extension hook explicitly returns the
 * complete recipient record list — IDs, count, family, formatVersion, and
 * payloads are all chosen by the hook. The hook receives the canonical
 * measurements (payloads included): extension code is a trusted disclosure
 * boundary running server-side, so this is a disclosure decision by trusted
 * code, never a claim that only visible inputs were provided. Returning
 * undefined withholds the family's collection. Fully-visible recipients
 * are unchanged and never invoke the hook.
 */
export function projectMeasurementsForRecipient({ measurements, measurementConfigs, resolveExtension, text, redactions, fail }: {
  measurements: readonly RecipientMeasurementShape[];
  measurementConfigs: Readonly<Record<string, AnnotatedTextMeasurementDescriptor>>;
  resolveExtension: (config: AnnotatedTextMeasurementDescriptor | undefined) => { readonly projectForRecipient?: (input: AnnotatedTextMeasurementRecipientInput) => readonly AnnotatedTextMeasurementRecipientRecord[] | undefined } | null;
  text: string;
  redactions: readonly RecipientRedactionMarker[];
  fail: (message: string) => never;
}): RecipientMeasurementShape[] {
  if (!redactions.length) return measurements.map((measurement) => measurement);
  const byFamily = new Map<string, RecipientMeasurementShape[]>();
  for (const measurement of measurements) {
    const group = byFamily.get(measurement.family);
    if (group) group.push(measurement);
    else byFamily.set(measurement.family, [measurement]);
  }
  const frozenRedactions = Object.freeze(redactions.map((redaction) => Object.freeze({ visibleStart: redaction.visibleStart, placeholder: redaction.placeholder })));
  const projected: RecipientMeasurementShape[] = [];
  const seenIds = new Set<string>();
  for (const [family, group] of byFamily) {
    const extension = resolveExtension(measurementConfigs[family]);
    const hook = extension?.projectForRecipient;
    if (typeof hook !== 'function') continue;
    let result: unknown;
    try {
      result = hook(Object.freeze({
        version: 1 as const,
        family,
        measurements: Object.freeze(group.map((measurement) => Object.freeze({
          id: measurement.id,
          formatVersion: measurement.formatVersion,
          payload: measurement.payload,
        }))),
        text,
        redactions: frozenRedactions,
      }));
    } catch { fail(`measurement family '${family}' recipient projection failed`); }
    if (result === undefined) continue;
    if (!isArraySafely(result)) return fail(`measurement family '${family}' recipient projection must return recipient records or undefined`);
    const entries = arrayElementValues(result);
    if (entries === null) return fail(`measurement family '${family}' recipient projection returned an invalid recipient record`);
    for (const entry of entries) {
      const record = recipientRecord(entry, family, fail);
      if (seenIds.has(record.id)) fail(`measurement family '${family}' recipient projection returned duplicate id '${record.id}'`);
      seenIds.add(record.id);
      projected.push(record);
    }
  }
  return projected;
}
