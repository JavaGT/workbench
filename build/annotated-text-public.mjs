// The optional package entry is an alias over the existing declaration authority.
// It deliberately owns no registry or initialization state.
export {
  annotatedText,
  annotation,
  protectingAnnotation,
  measurement,
  annotationAction,
  annotationEntityAction,
  annotationEntityRemoveAction,
} from './field.mjs';
export {
  registerAnnotatedTextContract,
  registerAnnotatedTextStructuralExtension,
} from './annotated-text-field.mjs';
export {
  annotatedTextAction,
  annotatedTextPosition,
  annotatedTextCreateAction,
  annotatedTextRetireAction,
} from './annotated-text-action.mjs';
export { parseRegionEditDescriptor, isRegionEditDescriptor } from './annotated-text-region-descriptor.mjs';
export { annotatedTextOperation } from './annotated-text-region-operation.mjs';
export { exportAnnotatedText, readAnnotatedTextForRecipient } from './annotated-text-snapshot.mjs';
export { annotatedTextAnnotationAction } from './annotated-text-thread-action.mjs';
export { ValidationError,                                                            } from './field-strategy.mjs';
