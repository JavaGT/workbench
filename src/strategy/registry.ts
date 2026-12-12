import type { FieldKindContribution } from './index.ts';

// The field-kind registry core, as a leaf module: `scope-sql` and kind
// modules import registration/lookup from here directly, without pulling
// the strategy barrel (whose strategy modules transitively import
// scope-sql again). Kind modules contribute themselves when they load;
// registration is a module-load concern, never a per-request one.
//
// `scope-sql` (a transitive strategy dependency) loads
// `annotated-text-field`, so a kind can register while this module's
// dependents are still evaluating. The hoisted function/`var` bindings
// keep that cycle safe — a `const` Map would still be in its temporal
// dead zone at registration time. FIELD_KIND_CONTRIBUTIONS is a frozen
// snapshot refreshed on registration, so readers always see a frozen
// array while the registry itself stays extensible.
var fieldKindRegistryState: Map<string, FieldKindContribution> | undefined;

function fieldKindRegistry(): Map<string, FieldKindContribution> {
  if (fieldKindRegistryState === undefined) fieldKindRegistryState = new Map();
  return fieldKindRegistryState;
}

function fieldKindSnapshot(): readonly FieldKindContribution[] {
  return Object.freeze([...fieldKindRegistry().values()]);
}

export var FIELD_KIND_CONTRIBUTIONS: readonly FieldKindContribution[] = fieldKindSnapshot();

/**
 * Register a kind contribution. A second registration for the same kind
 * MERGES hooks (later wins per key) instead of throwing: a kind's base
 * module registers its declaration/DDL hooks, and the plugin assembly
 * module registers the heavy seams (crud/projection/kernel/live) that
 * would otherwise close import cycles through the base module.
 */
export function registerFieldKindContribution(contribution: FieldKindContribution): void {
  if (!contribution || typeof contribution !== 'object'
    || typeof contribution.kind !== 'string' || contribution.kind.length === 0) {
    throw new TypeError('field-kind contribution requires a non-empty kind');
  }
  const registry = fieldKindRegistry();
  const existing = registry.get(contribution.kind);
  if (existing === contribution) return;
  if (existing !== undefined) {
    registry.set(contribution.kind, Object.freeze({ ...existing, ...contribution }));
  } else {
    registry.set(contribution.kind, contribution);
  }
  FIELD_KIND_CONTRIBUTIONS = fieldKindSnapshot();
}

export function fieldKindContribution(kind: unknown): FieldKindContribution | undefined {
  return typeof kind === 'string' ? fieldKindRegistry().get(kind) : undefined;
}

/** Compiled metadata for a descriptor via its kind contribution, or null. */
export function compiledMetadataForDescriptor(descriptor: unknown): unknown {
  if (!descriptor || typeof descriptor !== 'object') return null;
  const kind = (descriptor as { kind?: unknown }).kind;
  if (typeof kind !== 'string') return null;
  return fieldKindContribution(kind)?.compiledMetadataFor?.(descriptor as never) ?? null;
}
