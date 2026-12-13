import type { FieldDescriptor, FieldKindContribution, FieldKindEntity, FieldKindRow } from './index.ts';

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
 * Register a kind contribution. Exactly one registration per kind: the
 * plugin assembly module registers the full annotatedText contribution
 * (base declaration hooks + heavy seams), so a duplicate registration
 * is a programming error and throws.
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
    throw new Error(`field-kind contribution '${contribution.kind}' is already registered`);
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

/** True when any engaged contribution canonical-checks the value as its delete fact. */
export function isContributedDeleteFact(value: unknown): boolean {
  return FIELD_KIND_CONTRIBUTIONS.some((c) => c.isDeleteFact?.(value) === true);
}

/**
 * Parse a delete fact via the first engaged contribution that parses facts.
 * Throws when none is engaged (fail closed) or the value is invalid.
 */
export function parseContributedDeleteFact<T = any>(value: unknown): T {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.parseDeleteFact) return c.parseDeleteFact(value) as T;
  }
  throw new TypeError('no field-kind contribution can parse delete facts (plugin not engaged)');
}

/** True when any engaged contribution canonical-checks the value as its native text-history fact. */
export function isContributedNativeTextHistoryFact(value: unknown): boolean {
  return FIELD_KIND_CONTRIBUTIONS.some((c) => c.isNativeTextHistoryFact?.(value) === true);
}

/**
 * Parse a native text-history fact via the first engaged contribution that
 * parses facts. Throws when none is engaged (fail closed) or the value is invalid.
 */
export function parseContributedNativeTextHistoryFact<T = any>(value: unknown): T {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.parseNativeTextHistoryFact) return c.parseNativeTextHistoryFact(value) as T;
  }
  throw new TypeError('no field-kind contribution can parse native text history facts (plugin not engaged)');
}

/** True when any engaged contribution canonical-checks the value as its native-compensation fact. */
export function isContributedNativeCompensationFact(value: unknown): boolean {
  return FIELD_KIND_CONTRIBUTIONS.some((c) => c.isNativeCompensationFact?.(value) === true);
}

/**
 * Parse a native-compensation fact via the first engaged contribution that
 * parses facts. Throws when none is engaged (fail closed) or the value is invalid.
 */
export function parseContributedNativeCompensationFact<T = any>(value: unknown): T {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.parseNativeCompensationFact) return c.parseNativeCompensationFact(value) as T;
  }
  throw new TypeError('no field-kind contribution can parse native compensation facts (plugin not engaged)');
}

/** The log-event codec from the first engaged contribution that provides one, if any. */
export function logEventCodecViaContribution(): NonNullable<FieldKindContribution['logEventCodec']> | undefined {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.logEventCodec) return c.logEventCodec;
  }
  return undefined;
}

/** The authoring-stream seam from the first engaged contribution that provides one. */
export function authoringStreamViaContribution(): NonNullable<FieldKindContribution['authoringStream']> {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.authoringStream) return c.authoringStream;
  }
  throw new Error('no engaged field-kind contribution provides an authoring stream');
}

/** Normalize an operated event via the first engaged contribution that can. */
export function normalizeOperatedViaContribution(data: unknown, context: { entity: string; field: string }): any {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.normalizeOperated) return c.normalizeOperated(data, context);
  }
  throw new Error('no engaged field-kind contribution normalizes operated events');
}

/** Project a recipient snapshot via the first engaged contribution that can. */
export async function projectRecipientSnapshotViaContribution(context: any): Promise<any> {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.projectRecipientSnapshot) return c.projectRecipientSnapshot(context);
  }
  throw new Error('no engaged field-kind contribution projects recipient snapshots');
}

/** Redactions in a recipient snapshot via the first engaged contribution that can; empty when none. */
export function recipientRedactionsViaContribution(snapshot: unknown): readonly unknown[] {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.recipientRedactions) return c.recipientRedactions(snapshot);
  }
  return [];
}

/** Fold envelopes via the first engaged contribution that can; null when none handles it. */
export async function buildFoldEnvelopesViaContribution(context: any, deps: any): Promise<any> {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.buildFoldEnvelopes) return c.buildFoldEnvelopes(context, deps);
  }
  return null;
}

/** Caret-live seam via the first engaged contribution that provides one, if any. */
export function createCaretLiveViaContribution(context: any): any {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.createCaretLive) return c.createCaretLive(context);
  }
  return undefined;
}

/** The family-checkpoint codec from the first engaged contribution that provides one. */
export function familyCheckpointCodecViaContribution(): NonNullable<FieldKindContribution['familyCheckpointCodec']> {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.familyCheckpointCodec) return c.familyCheckpointCodec;
  }
  throw new Error('no engaged field-kind contribution provides a family checkpoint codec');
}

/** History session identity via the first engaged contribution that can. */
export function historySessionViaContribution(session: string, identity: { entity: string; field: string; documentId: string }): string {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.historySession) return c.historySession(session, identity);
  }
  throw new Error('no engaged field-kind contribution mints history sessions');
}

/** Strict offset-edit validation via the first engaged contribution that can. */
export function assertOffsetEditViaContribution(entity: string, fieldName: string, payload: unknown): any {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.assertOffsetEditPayload) return c.assertOffsetEditPayload(entity, fieldName, payload);
  }
  throw new Error('no engaged field-kind contribution validates offset-edit payloads');
}

/** Annotation-transition parse via the first engaged contribution that can. */
export function parseAnnotationTransitionViaContribution(value: unknown): unknown {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.parseAnnotationTransition) return c.parseAnnotationTransition(value);
  }
  throw new Error('no engaged field-kind contribution parses annotation transitions');
}

/** Canonicalize a text operation via the first engaged contribution that can. */
export function canonicalOperationViaContribution(operation: unknown): unknown {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.canonicalOperation) return c.canonicalOperation(operation);
  }
  throw new Error('no engaged field-kind contribution canonicalizes text operations');
}

/** The pure text-state codec from the first engaged contribution that provides one. */
export function textStateCodecViaContribution(): NonNullable<FieldKindContribution['textStateCodec']> {
  for (const c of FIELD_KIND_CONTRIBUTIONS) {
    if (c.textStateCodec) return c.textStateCodec;
  }
  throw new Error('no engaged field-kind contribution provides a text-state codec');
}

/**
 * Owning scope for a row via whichever contributed kind owns one: the named
 * field when given, else the first field whose kind contributes
 * `resolveOwningScope`. Null when no engaged kind contributes one.
 */
export function owningScopeForContributedField(
  entity: { readonly name: string; readonly fields?: Readonly<Record<string, { readonly kind?: unknown } | undefined>> },
  row: FieldKindRow,
  fieldName?: string,
): string | null {
  const fields = (entity.fields ?? {}) as Readonly<Record<string, FieldDescriptor>>;
  const normalized: FieldKindEntity = { name: entity.name, fields };
  const entries: readonly (readonly [string, FieldDescriptor | undefined])[] = fieldName !== undefined
    ? [[fieldName, fields[fieldName]]]
    : Object.entries(fields);
  for (const [name, descriptor] of entries) {
    if (!descriptor) continue;
    const contribution = fieldKindContribution(descriptor.kind);
    if (contribution?.resolveOwningScope) {
      return contribution.resolveOwningScope({ entity: normalized, fieldName: name, descriptor, fields, row });
    }
  }
  return null;
}

