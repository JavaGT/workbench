// Effect compiler — compile-time validation of effect declarations (ADR #6, #22).
//
// Effects are declared on an entity as array pairs so typed trigger handles are
// preserved rather than stringified by JavaScript object-key coercion:
//   effects: (Note) => [
//     [Note.created, { mutate: Inbox, with: ({ delta, origin }) => ({...}) }],
//     [Note.collaborators.added, { mutate: Counter, with: { count: inc(1) } }],
//   ]
//
// Runtime effect execution lives in ./effect-runtime.mjs.

import {
  type EffectDeclaration,
  type EffectMutate,
  type ManySentinel,
  type RegistryEffectEntry,
} from './effect-runtime.ts';

export { inc, dec, self, many, executeEffect, executeEffectsForEvent } from './effect-runtime.ts';

// ---- effect namespace — compound trigger combinators (P6c-C step 3) ----

// Backing store for anyOf symbol → original handles (module lifetime).
const anyOfTriggers = new Map<symbol, ReadonlyArray<EventHandleLike | StateTransitionHandleLike>>();

interface EventHandleLike {
  readonly brand: 'event-handle';
  readonly type: string;
}

interface StateTransitionHandleLike {
  readonly brand: 'state-transition-handle';
  readonly type: string;
}

interface EffectEntityRecord {
  name: string;
  effects?: unknown;
  fields?: Record<string, unknown>;
  admitsEffects?: unknown;
}

type TriggerHandle = EventHandleLike | StateTransitionHandleLike | symbol;

function isEventHandle(handle: unknown): handle is EventHandleLike {
  return !!handle && typeof handle === 'object' && (handle as EventHandleLike).brand === 'event-handle' && typeof (handle as EventHandleLike).type === 'string';
}

function isStateTransitionHandle(handle: unknown): handle is StateTransitionHandleLike {
  return !!handle && typeof handle === 'object' && (handle as StateTransitionHandleLike).brand === 'state-transition-handle' && typeof (handle as StateTransitionHandleLike).type === 'string';
}

function isTriggerHandle(handle: unknown): handle is TriggerHandle {
  return isEventHandle(handle) || isStateTransitionHandle(handle) || typeof handle === 'symbol';
}

function isDurableEffectDeclaration(effect: unknown): boolean {
  return !!effect && typeof effect === 'object' && typeof (effect as { durable?: unknown }).durable === 'string';
}

export function effectEntries(effects: unknown, { sourceEntityName }: { sourceEntityName?: string } = {}): Array<[TriggerHandle, EffectDeclaration]> {
  if (effects === null || effects === undefined) return [];
  if (!Array.isArray(effects)) {
    throw new Error(
      `effects on entity '${sourceEntityName ?? '<unknown>'}' must be an array of ` +
      `[triggerHandle, effect] pairs. Object-keyed effects stringify typed handles; ` +
      `use effects: (Self) => [[Self.created, { ... }]].`,
    );
  }
  return effects.map((entry, index) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new Error(`effects[${index}] on entity '${sourceEntityName ?? '<unknown>'}' must be [triggerHandle, effect].`);
    }
    return entry as [TriggerHandle, EffectDeclaration];
  });
}

// effect.anyOf(...triggers) — mints a Symbol key for compound fan-IN.
// The N original triggers are stored keyed by the symbol, and fanned out
// at registry-build time to N event-type slots.
// VALIDATION: throws if triggers.length <= 0 (fail-closed).
export const effect = Object.freeze({
  anyOf(...triggers: Array<EventHandleLike | StateTransitionHandleLike>): symbol {
    if (triggers.length === 0) {
      throw new Error(
        'effect.anyOf() requires at least one trigger handle — ' +
        'a compound trigger with zero members is meaningless.',
      );
    }
    for (const trigger of triggers) {
      if (!isEventHandle(trigger) && !isStateTransitionHandle(trigger)) {
        throw new Error(
          `effect.anyOf() trigger '${stringifyTrigger(trigger)}' must be a typed event handle ` +
          `or state transition handle. Strings are not accepted.`,
        );
      }
    }
    const sym = Symbol('effect.anyOf');
    anyOfTriggers.set(sym, Object.freeze([...triggers]));
    return sym;
  },
});

// ---- Compile-time validation ----

// Validate an effect declaration at load time.
// Returns { valid: true } or throws a load-time error.
// For Part 1, validates: mutate (typed entity handle), with (fn or object), when? (fn)
export function validateEffectDeclaration(effect: unknown, { triggerHandle, sourceEntityName }: { triggerHandle: unknown; sourceEntityName: string }): { valid: true; targetEntity: EffectMutate } {
  if (!effect || typeof effect !== 'object') {
    throw new Error(
      `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
      `must be an object with { mutate, with, when? }.`,
    );
  }
  if (!isTriggerHandle(triggerHandle)) {
    throw new Error(
      `effect trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
      `must be a typed event handle, state transition handle, or effect.anyOf(...). Strings are not accepted.`,
    );
  }
  const declaration = effect as { mutate?: EffectMutate; with?: unknown; when?: unknown };

  // mutate: must be a typed entity handle (e.g. Inbox) OR the `self` sentinel OR `many` fan-out
  const isSelf = declaration.mutate && typeof declaration.mutate === 'object' && declaration.mutate.kind === 'self';
  const isMany = declaration.mutate && typeof declaration.mutate === 'object' && declaration.mutate.kind === 'many';
  if (!declaration.mutate || typeof declaration.mutate !== 'object' || (!declaration.mutate.name && !isSelf && !isMany)) {
    throw new Error(
      `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
      `must have 'mutate' as a typed entity handle (e.g. mutate: Inbox), the 'self' sentinel, or 'many' fan-out.`,
    );
  }

  // Validate `many` sentinel: requires target entity with .name and overField descriptor
  if (isMany) {
    const manySentinel = declaration.mutate as ManySentinel;
    if (!manySentinel.target || !manySentinel.target.name) {
      throw new Error(
        `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
        `uses 'many' but target entity is missing or has no .name.`,
      );
    }
    if (!manySentinel.overField || typeof manySentinel.overField !== 'object') {
      throw new Error(
        `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
        `uses 'many' but 'over' field descriptor is missing or not an object.`,
      );
    }
  }

  // with: must be a function ({delta, origin}) => {...} OR an object with field operators
  if (!declaration.with || (typeof declaration.with !== 'function' && typeof declaration.with !== 'object')) {
    throw new Error(
      `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
      `must have 'with' as a function or object template.`,
    );
  }

  // when (optional): must be a function ({delta, origin}) => boolean
  if (declaration.when !== undefined && typeof declaration.when !== 'function') {
    throw new Error(
      `effect for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
      `'when' must be a function ({delta, origin}) => boolean.`,
    );
  }

  // Validate the `when` predicate is compilable (only references delta+origin)
  // A non-compilable when (references I/O, external state) is a LOAD-TIME error.
  if (declaration.when) {
    validateWhenPredicate(declaration.when as () => unknown, { triggerHandle, sourceEntityName });
  }

  return { valid: true, targetEntity: declaration.mutate };
}

// Validate a when predicate — developer guardrail, not a security boundary.
// Effect bodies are app-developer code registered at entity declaration time, not
// runtime user input. An attacker who can inject code into the entity declaration
// already controls the process. The regex check is a best-effort lint to catch
// accidental I/O or external state access in a when clause.
function validateWhenPredicate(fn: () => unknown, { triggerHandle, sourceEntityName }: { triggerHandle: unknown; sourceEntityName: string }) {
  const fnStr = fn.toString();
  // Forbidden patterns: anything that suggests I/O or external scope access
  const forbidden = [
    /\bfetch\s*\(/,
    /\bdb\b(?![_\.])/,  // bare 'db' but not 'db_' or 'db.'
    /\brequire\s*\(/,
    /\bimport\s*\(/,
    /\bprocess\./,
    /\bglobal\./,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(fnStr)) {
      throw new Error(
        `effect 'when' predicate for trigger '${stringifyTrigger(triggerHandle)}' on entity '${sourceEntityName}' ` +
        `references forbidden scope (I/O or external state). 'when' may only reference delta and origin.`,
      );
    }
  }
}

// Compile all declared effects for an entity at load time.
// Returns a compiled effects map or null if no effects declared.
export function compileEntityEffects(entityRecord: EffectEntityRecord, _allEntities: unknown): {
  compiledEffects: Map<TriggerHandle, EffectDeclaration>;
  effectGraphEntry: Set<string>;
} | null {
  const { name, effects } = entityRecord;
  if (!effects) return null;

  const compiledEffects = new Map<TriggerHandle, EffectDeclaration>();
  const effectGraphEntry = new Set<string>(); // target entities for cycle detection

  for (const [triggerHandle, effect] of effectEntries(effects, { sourceEntityName: name })) {
    if (isDurableEffectDeclaration(effect)) continue;
    const validation = validateEffectDeclaration(effect, {
      triggerHandle,
      sourceEntityName: name,
    });

    if (validation.valid) {
      compiledEffects.set(triggerHandle, effect);

      // Graph edge: self has no edge, many uses .target.name, plain uses .name
      let edgeName: string | undefined;
      if (validation.targetEntity?.kind === 'many') {
        edgeName = validation.targetEntity.target?.name;
      } else if (validation.targetEntity?.name) {
        edgeName = validation.targetEntity.name;
      }
      if (edgeName) {
        effectGraphEntry.add(edgeName);
      }
    }
  }

  return {
    compiledEffects,
    effectGraphEntry,
  };
}

// Resolve a typed trigger handle to an event-type string.
function resolveTriggerEventType(handle: EventHandleLike | StateTransitionHandleLike, { entityRecord }: { entityRecord: EffectEntityRecord }): string {
  if (isEventHandle(handle)) {
    return handle.type;
  }
  if (isStateTransitionHandle(handle)) {
    return handle.type;
  }
  throw new Error(
    `effect trigger handle on entity '${entityRecord.name}' must be a typed event handle ` +
    `or state transition handle. Strings are not accepted.`,
  );
}

// Build an effects registry from compiled entities.
// Returns Map<eventType, Array<{sourceEntity, effect}>>
export function buildEffectsRegistry(entities: EffectEntityRecord[]): Map<string, RegistryEffectEntry[]> {
  const registry = new Map<string, RegistryEffectEntry[]>();

  for (const entityRecord of entities) {
    const { name, effects } = entityRecord;
    if (!effects) continue;

    for (const [key, effect] of effectEntries(effects, { sourceEntityName: name })) {
      if (isDurableEffectDeclaration(effect)) continue;
      const isSymbol = typeof key === 'symbol';
      if (!isTriggerHandle(key)) {
        throw new Error(
          `Effect declaration on entity '${name}' uses trigger '${stringifyTrigger(key)}'; ` +
          `use a typed event handle, state transition handle, or effect.anyOf(...).`,
        );
      }

      const triggerHandles: ReadonlyArray<EventHandleLike | StateTransitionHandleLike> = isSymbol
        ? (anyOfTriggers.has(key as symbol) ? (anyOfTriggers.get(key as symbol) as ReadonlyArray<EventHandleLike | StateTransitionHandleLike>) : (() => {
            throw new Error(
              `Effect declaration on entity '${name}' uses an unknown symbol trigger key ` +
              `(did you mean effect.anyOf(...)?).`,
            );
          })())
        : [key as EventHandleLike | StateTransitionHandleLike];

      // Dedupe resolved event types (so anyOf(X.updated, X.updated) fires once)
      const resolvedEventTypes = new Set<string>();
      for (const handle of triggerHandles) {
        resolvedEventTypes.add(resolveTriggerEventType(handle, { entityRecord }));
      }

      // Resolve overFieldName for `many` effects (shared logic for string + symbol paths)
      let overFieldName: string | null | undefined = null;
      if (effect.mutate?.kind === 'many') {
        const manySentinel = effect.mutate;
        const fields = entityRecord.fields;
        overFieldName = fields
          ? Object.keys(fields).find(
              (k) => fields[k] === manySentinel.overField,
            )
          : null;
        if (!overFieldName) {
          throw new Error(
            `effect for trigger '${isSymbol ? String(key) : stringifyTrigger(key)}' on entity '${name}' ` +
              `uses 'many' but 'over' does not resolve to a declared field on '${name}'.`,
          );
        }
      }

      // Build the entry ONCE, push to each resolved event-type slot
      const entry: RegistryEffectEntry = { sourceEntity: name, effect };
      if (overFieldName) entry.overFieldName = overFieldName;

      for (const eventType of resolvedEventTypes) {
        if (!registry.has(eventType)) {
          registry.set(eventType, []);
        }
        registry.get(eventType)!.push(entry);
      }
    }
  }

  return registry;
}

// Detect structural cycles across all entities' effects.
// effectsGraph: Map<sourceEntityName, Set<targetEntityName>>
export function detectCrossEntityCycles(effectsGraph: Map<string, Set<string>>): true {
  const graph = new Map<string, Set<string>>();

  for (const [source, targets] of effectsGraph) {
    if (!graph.has(source)) graph.set(source, new Set());
    for (const target of targets) {
      graph.get(source)!.add(target);
    }
  }

  // DFS-based cycle detection
  const visited = new Set<string>();
  const recStack = new Set<string>();
  const cyclePath: string[] = [];

  function dfs(node: string): string[] | null {
    visited.add(node);
    recStack.add(node);
    cyclePath.push(node);

    const neighbors = graph.get(node) || new Set<string>();
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        const cycle = dfs(neighbor);
        if (cycle) return cycle;
      } else if (recStack.has(neighbor)) {
        const cycleStart = cyclePath.indexOf(neighbor);
        return cyclePath.slice(cycleStart).concat([neighbor]);
      }
    }

    cyclePath.pop();
    recStack.delete(node);
    return null;
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      const cycle = dfs(node);
      if (cycle) {
        throw new Error(
          `Structural cycle detected in effect graph: ${cycle.join(' → ')}. ` +
          `Effects form a directed graph where A→B means A's effect mutates B. ` +
          `A cycle is a load-time error (ADR #22). Break the cycle by removing one effect.`,
        );
      }
    }
  }

  return true;
}

// Verify admission handshake: each effect target must admit effects from its sources.
export function verifyAdmissionHandshake(effectsGraph: Map<string, Set<string>>, allEntities: EffectEntityRecord[]): void {
  const errors: string[] = [];
  const entityMap = new Map(allEntities.map((e) => [e.name, e]));

  for (const [sourceName, targets] of effectsGraph) {
    for (const targetName of targets) {
      const targetEntity = entityMap.get(targetName);
      if (!targetEntity) {
        errors.push(`Target entity '${targetName}' not found for effect from '${sourceName}'`);
        continue;
      }

      const admitsFn = targetEntity.admitsEffects;
      if (!admitsFn) {
        errors.push(
          `entity '${targetName}' has no 'admitsEffects' declaration, but is the target of ` +
          `an effect from '${sourceName}'. Add admitsEffects: ({ effect }) => is.<check>() to the target entity.`,
        );
        continue;
      }

      // Verify the admits function is callable
      if (typeof admitsFn !== 'function') {
        errors.push(
          `entity '${targetName}' admitsEffects is not a function (got ${typeof admitsFn})`,
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Effect admission errors:\n${errors.join('\n')}`);
  }
}

// Build the cross-entity effects graph from a set of entities.
// Returns Map<sourceEntityName, Set<targetEntityName>> — the input shape for
// detectCrossEntityCycles + verifyAdmissionHandshake. A node with no effects (or
// an entity whose effects all use `when` false) still appears as a source if it
// declares effects, so its targets are admitted. Entities without effects are
// absent (a no-op graph → validateEffects is a no-op for an app with no effects,
// zero blast radius for the existing suite).
export function buildEffectsGraph(entities: EffectEntityRecord[]): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  for (const entityRecord of entities) {
    const { name, effects } = entityRecord;
    if (!effects) continue;
    const targets = new Set<string>();
    for (const [, effect] of effectEntries(effects, { sourceEntityName: name })) {
      if (isDurableEffectDeclaration(effect)) continue;
      const tgt = effect && effect.mutate;
      if (tgt) {
        // self: skip (no edge), many: use .target.name, plain use .name
        if (tgt.name) {
          targets.add(tgt.name);
        } else if (tgt.kind === 'many' && tgt.target?.name) {
          targets.add(tgt.target.name);
        }
      }
    }
    if (targets.size > 0) graph.set(name, targets);
  }
  return graph;
}

// Global validation pass (gap #4). Runs at app boot, AFTER every entity is known,
// to make effect safety load-time-enforced rather than exported-but-uncalled.
// Builds the effects graph, detects structural cycles (A→B→A), and verifies the
// admission handshake (every target declares admitsEffects). A failure throws —
// the app fails to boot, fail-closed (ADR #22). No-op when no effects declared.
export function validateEffects(entities: EffectEntityRecord[]): void {
  const graph = buildEffectsGraph(entities);
  if (graph.size === 0) return;
  detectCrossEntityCycles(graph);
  verifyAdmissionHandshake(graph, entities);
}

// ---- Helpers ----

const stringifyTrigger = (h: unknown) =>
  typeof h === 'string' ? h
  : typeof h === 'symbol' ? h.toString()
  : (h as { toString?: () => string } | null | undefined)?.toString?.() ?? String(h);

// The app's effects registry, with the boot validation pass over its entities
// and the framework's own.
export function buildValidatedEffectsRegistry(entities: Map<string, any>, framework: readonly any[]): Map<string, RegistryEffectEntry[]> {
  const effectsRegistry = buildEffectsRegistry([...entities.values()]);
  if (effectsRegistry.size > 0) {
    validateEffects([...entities.values(), ...framework.filter((fe) => fe && !entities.has(fe.name))]);
  }
  return effectsRegistry;
}
