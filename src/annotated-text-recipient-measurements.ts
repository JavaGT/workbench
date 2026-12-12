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

function isStrictJsonValue(value: unknown, seen: Set<object> = new Set()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.every((item) => isStrictJsonValue(item, seen));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Reflect.ownKeys(value).every((key) => {
      if (typeof key !== 'string') return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor !== undefined && 'value' in descriptor && descriptor.enumerable === true && isStrictJsonValue(descriptor.value, seen);
    });
  } finally {
    seen.delete(value);
  }
}

function recipientRecord(value: unknown, family: string, fail: (message: string) => never): RecipientMeasurementShape {
  const invalid = (): never => fail(`measurement family '${family}' recipient projection returned an invalid recipient record`);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const record = value as Record<string, unknown>;
  const keys = Reflect.ownKeys(record);
  if (keys.length !== 4 || keys.some((key) => typeof key !== 'string' || !['id', 'family', 'formatVersion', 'payload'].includes(key))) return invalid();
  if (typeof record.id !== 'string' || record.id.length === 0) return invalid();
  if (record.family !== family) return invalid();
  if (typeof record.formatVersion !== 'number' || !Number.isSafeInteger(record.formatVersion) || record.formatVersion < 1) return invalid();
  if (!isStrictJsonValue(record.payload)) return fail(`measurement family '${family}' recipient projection is not strict JSON data`);
  return { id: record.id, family: record.family, formatVersion: record.formatVersion, payload: record.payload };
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
    if (!Array.isArray(result)) return fail(`measurement family '${family}' recipient projection must return recipient records or undefined`);
    for (const entry of result as unknown[]) {
      const record = recipientRecord(entry, family, fail);
      if (seenIds.has(record.id)) fail(`measurement family '${family}' recipient projection returned duplicate id '${record.id}'`);
      seenIds.add(record.id);
      projected.push(record);
    }
  }
  return projected;
}
