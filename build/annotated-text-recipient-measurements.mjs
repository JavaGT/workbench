













/**
 * Fail closed under any redaction, like orphans: a measurement payload is
 * arbitrary extension JSON validated against the whole canonical document,
 * so it can embed hidden text or lengths. Without an explicit recipient
 * hook the measurement is withheld; a hook must return recipient-safe
 * aggregate data (or undefined to withhold). Fully-visible recipients are
 * unchanged and never invoke the hook.
 */
export function projectMeasurementsForRecipient({ measurements, measurementConfigs, resolveExtension, text, redactions, fail }






 )                              {
  const projected                              = [];
  for (const measurement of measurements) {
    if (!redactions.length) { projected.push(measurement); continue; }
    const extension = resolveExtension(measurementConfigs[measurement.family]);
    const hook = extension?.projectForRecipient;
    if (typeof hook !== 'function') continue;
    let result         ;
    try {
      result = hook(Object.freeze({
        version: 1         ,
        formatVersion: measurement.formatVersion,
        payload: measurement.payload,
        text,
        redactions: Object.freeze(redactions.map((redaction) => Object.freeze({ visibleStart: redaction.visibleStart, placeholder: redaction.placeholder }))),
      }));
    } catch { fail(`measurement '${measurement.id}' recipient projection failed`); }
    if (result === undefined) continue;
    try { JSON.stringify(result); } catch { fail(`measurement '${measurement.id}' recipient projection is not JSON data`); }
    projected.push({ ...measurement, payload: result });
  }
  return projected;
}
