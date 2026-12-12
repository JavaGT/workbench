import type { AnnotatedTextMeasurementDescriptor, AnnotatedTextMeasurementRecipientInput } from './annotated-text-field-types.ts';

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

/**
 * Fail closed under any redaction, like orphans: a measurement payload is
 * arbitrary extension JSON validated against the whole canonical document,
 * so it can embed hidden text or lengths. Without an explicit recipient
 * hook the measurement is withheld; a hook must return recipient-safe
 * aggregate data (or undefined to withhold). Fully-visible recipients are
 * unchanged and never invoke the hook.
 */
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

export function projectMeasurementsForRecipient({ measurements, measurementConfigs, resolveExtension, text, redactions, fail }: {
  measurements: readonly RecipientMeasurementShape[];
  measurementConfigs: Readonly<Record<string, AnnotatedTextMeasurementDescriptor>>;
  resolveExtension: (config: AnnotatedTextMeasurementDescriptor | undefined) => { readonly projectForRecipient?: (input: AnnotatedTextMeasurementRecipientInput) => unknown } | null;
  text: string;
  redactions: readonly RecipientRedactionMarker[];
  fail: (message: string) => never;
}): RecipientMeasurementShape[] {
  const projected: RecipientMeasurementShape[] = [];
  for (const measurement of measurements) {
    if (!redactions.length) { projected.push(measurement); continue; }
    const extension = resolveExtension(measurementConfigs[measurement.family]);
    const hook = extension?.projectForRecipient;
    if (typeof hook !== 'function') continue;
    let result: unknown;
    try {
      result = hook(Object.freeze({
        version: 1 as const,
        formatVersion: measurement.formatVersion,
        payload: measurement.payload,
        text,
        redactions: Object.freeze(redactions.map((redaction) => Object.freeze({ visibleStart: redaction.visibleStart, placeholder: redaction.placeholder }))),
      }));
    } catch { fail(`measurement '${measurement.id}' recipient projection failed`); }
    if (result === undefined) continue;
    if (!isStrictJsonValue(result)) fail(`measurement '${measurement.id}' recipient projection is not strict JSON data`);
    projected.push({ ...measurement, payload: result });
  }
  return projected;
}
