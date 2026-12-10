// Generated CRUD Action grammar — the ONE owner for recognizing the
// framework-generated action types `Entity.create`, `Entity.update`, and
// `Entity.remove` (issue #195).
//
// These are Actions (requests still subject to denial), not Events: the
// committed-log counterparts are the past-tense Event handles in
// `event-handle.ts` (`Entity.created`, …), whose parser rightly rejects
// `Entity.create`. Before this module, the kernel's conditional-history
// gate and the application-HTTP adapter each hand-rolled a parser — and a
// copy of the verb list — and the two disagreed on dotted types. The entity
// compiler held a third copy of the verb list. All three now read this
// grammar.
//
// Shape: exactly two dot-free, non-empty segments. Entity names are SQL
// identifiers (see `entity/compile.ts`), so a generated CRUD type can never
// carry a dot in its entity segment; three-segment types belong to other
// grammars (field operations, annotations, …) and never parse here.

export const GeneratedCrudVerb = Object.freeze({
  create: 'create',
  update: 'update',
  remove: 'remove',
} as const);

export type GeneratedCrudVerb = typeof GeneratedCrudVerb[keyof typeof GeneratedCrudVerb];

export const GENERATED_CRUD_VERBS: readonly GeneratedCrudVerb[] = Object.freeze([
  GeneratedCrudVerb.create,
  GeneratedCrudVerb.update,
  GeneratedCrudVerb.remove,
]);

const GENERATED_CRUD_VERB_SET: ReadonlySet<string> = new Set(GENERATED_CRUD_VERBS);

export interface GeneratedCrudActionType {
  readonly entityName: string;
  readonly verb: GeneratedCrudVerb;
}

/**
 * Parse a generated CRUD Action type, or return null when the type is not
 * one. Non-string input parses to null so callers can pass untrusted or
 * optional action type fields without a pre-check.
 */
export function parseGeneratedCrudActionType(type: unknown): GeneratedCrudActionType | null {
  if (typeof type !== 'string') return null;
  const dot = type.indexOf('.');
  if (dot <= 0 || dot === type.length - 1) return null;
  const entityName = type.slice(0, dot);
  const verb = type.slice(dot + 1);
  if (verb.includes('.')) return null;
  if (!GENERATED_CRUD_VERB_SET.has(verb)) return null;
  return Object.freeze({ entityName, verb: verb as GeneratedCrudVerb });
}
