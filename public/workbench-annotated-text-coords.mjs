// The annotated-text coordinate grammar for recipient documents: wire↔display
// redaction mapping and scalar-bounded edit intervals. Consumers (including
// the Scope transcript flow) import this one subpath instead of copying the
// predicates; it re-exports source modules only, never copies them. The
// scalar helpers come from the redaction-coords leaf directly, not the
// editor, so importing this aggregator never loads the editor/DOM modules.
export {
  wireToDisplayPosition,
  displayToWirePosition,
  classifyDisplayOffset,
  selectionCrossesDisplayRedaction,
  placeholderDisplayWidth,
  scalarStart,
  scalarEnd,
  changedRange,
} from './workbench-annotated-text-redaction-coords.mjs';
