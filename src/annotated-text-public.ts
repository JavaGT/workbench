// The optional package entry is an alias over the existing declaration authority.
// Importing it also engages the plugin assembly (heavy seam registrations).
import './annotated-text-contribution.ts';
export {
  annotatedText,
  annotation,
  protectingAnnotation,
  measurement,
  annotationAction,
  annotationEntityAction,
  annotationEntityRemoveAction,
} from './field.ts';
export {
  registerAnnotatedTextContract,
  registerAnnotatedTextStructuralExtension,
} from './annotated-text-field.ts';
export {
  annotatedTextAction,
  annotatedTextPosition,
  annotatedTextCreateAction,
  annotatedTextReplaceAction,
  annotatedTextRetireAction,
} from './annotated-text-action.ts';
export { parseRegionEditDescriptor, isRegionEditDescriptor } from './annotated-text-region-descriptor.ts';
export { annotatedTextOperation } from './annotated-text-region-operation.ts';
export { exportAnnotatedText, readAnnotatedTextForRecipient } from './annotated-text-snapshot.ts';
export { annotatedTextAnnotationAction } from './annotated-text-thread-action.ts';
// @ts-expect-error -- hand-maintained public leaf; types live in annotated-text.d.ts
export { createAnnotatedTextHttpSession, openAnnotatedTextHttpSession, projectDocumentRanges } from '../public/workbench-client-annotated-http.mjs';
// @ts-expect-error -- hand-maintained public leaf; types live in annotated-text.d.ts
export { bindAnnotatedTextEditor } from '../public/workbench-annotated-text-editor.mjs';
// @ts-expect-error -- hand-maintained public leaf; types live in annotated-text.d.ts
export { materializeAnnotatedTextSnapshot } from '../public/workbench-annotated-text-snapshot.mjs';
// @ts-expect-error -- hand-maintained public leaf; types live in annotated-text.d.ts
export { projectEndpointToOffset } from '../public/workbench-annotated-text-continuous.mjs';
export { annotatedTextClientHandle } from './annotated-text-field.ts';
export { ValidationError, type AnnotatedTextErrorCode, type ValidationFailureDetails } from './field-strategy.ts';
