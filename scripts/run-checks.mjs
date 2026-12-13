export function outcomeOf(outcome) {
  if (typeof outcome === "boolean") return { ok: outcome, code: outcome ? 0 : 1 };
  const code = typeof outcome?.code === "number" ? outcome.code : outcome?.ok === true ? 0 : 1;
  return { ok: code === 0, code };
}

export function skippedStepNames(results) {
  const executed = new Set(results.filter((result) => result.status !== "SKIP").map((result) => result.name));
  return [...new Set(results.filter((result) => result.status === "SKIP" && !executed.has(result.name)).map((result) => result.name))];
}

export async function runEntriesAsync(
  entries,
  { execute, continueOnError = false, skipStep = () => false, afterStep, shouldStop } = {},
) {
  const results = [];
  const failures = [];
  let halted = false;
  for (const step of entries) {
    const label = step.label ?? step.name;
    if (skipStep(step) || halted) {
      results.push({ name: step.name, label, status: "SKIP", code: null });
      continue;
    }
    const outcome = await execute(step);
    const { ok, code } = outcomeOf(outcome);
    const result = { name: step.name, label, status: ok ? "PASS" : "FAIL", code, ok };
    results.push(result);
    if (!ok) failures.push(step.name);
    let extraFailed = false;
    if (afterStep) {
      for (const extra of (await afterStep(step, result)) ?? []) {
        results.push(extra);
        if (extra.status !== "PASS") {
          failures.push(extra.name);
          extraFailed = true;
        }
      }
    }
    if ((!ok || extraFailed) && !continueOnError) halted = true;
    if (shouldStop?.(result)) halted = true;
  }
  return { ok: failures.length === 0, failures, results };
}
