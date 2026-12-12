// Optional annotated-text subpath entry.
//
// TYPE AUTHORITY: the blockless continuous annotated-text model. See
//   src/annotated-text-continuous.ts           one RGA text stream per document,
//                                              absolute UTF-16 offsets, annotations
//                                              as character ranges resolved to
//                                              structural endpoints (issue #33)
//   src/annotated-text-recipient-projection.ts canonical -> recipient projection
// The canonical document is {kind:'workbench.annotatedText.canonical', version:1,
// text, annotations, ranges, measurements, capabilityHints, orphans?}; the
// recipient projection is {kind:'workbench.annotatedText.recipient', version:3
// (fully-visible, anchored ranges) or version:1 (redacted/restricted, offset
// ranges), text, ranges, annotations, measurements, capabilityHints}. Version
// map and deprecation policy: docs/annotated-text.md (`Version map and
// deprecations`); only the legacy unified `AnnotatedTextRecipientDocument`
// name below is `@deprecated`.

export {
  annotatedText,
  annotation,
  protectingAnnotation,
  measurement,
  annotationAction,
  annotationEntityAction,
  annotationEntityRemoveAction,
  registerAnnotatedTextContract,
  registerAnnotatedTextStructuralExtension,
  annotatedTextAction,
  annotatedTextPosition,
  annotatedTextAnnotationAction,
  annotatedTextCreateAction,
  annotatedTextRetireAction,
  exportAnnotatedText,
  readAnnotatedTextForRecipient,
  ValidationError,
} from './index.js';

export type {
  AnnotatedTextOptions,
  AnnotatedTextAnnotationDescriptor,
  AnnotatedTextShowThrough,
  AnnotatedTextProtectingAnnotationDescriptor,
  AnnotatedTextMeasurementDescriptor,
  AnnotatedTextActionDescriptor,
  AnnotatedTextAnnotationEntityActionDescriptor,
  AnnotatedTextAnnotationEntityActionHandle,
  AnnotatedTextAnnotationEntityRemoveContext,
  AnnotatedTextAnnotationEntityRemoveActionDescriptor,
  AnnotatedTextAnnotationEntityRemoveActionHandle,
  AnnotatedTextCompiledActionHandle,
  AnnotatedTextActionHandles,
  AnnotatedTextAnnotationActionValues,
  AnnotatedTextAnnotationHandle,
  AnnotatedTextMeasurementHandle,
  AnnotatedTextCapabilityHandle,
  AnnotatedTextFieldHandle,
  AnnotatedTextMeasurementValidationInput,
  AnnotatedTextMeasurementEditInput,
  AnnotatedTextMeasurementEditResult,
  AnnotatedTextMeasurementPartitionInput,
  AnnotatedTextMeasurementPartitionResult,
  AnnotatedTextMeasurementCombineSide,
  AnnotatedTextMeasurementCombineInput,
  AnnotatedTextMeasurementCombineResult,
  AnnotatedTextMeasurementRecipientInput,
  AnnotatedTextMeasurementRecipientRecord,
  AnnotatedTextMeasurementRecipientSource,
  AnnotatedTextMeasurementRecipientRedaction,
  AnnotatedTextStructuralExtensionSpec,
  AnnotatedTextAuthoringBinding,
  AnnotatedTextOperationCommand,
  AnnotatedTextOperationEdit,
  AnnotatedTextOperationPayload,
  AnnotatedTextActionAnnotation,
  AnnotatedTextActionRequest,
  AnnotatedTextCanonicalDocument,
  AnnotatedTextDocumentRange,
  AnnotatedTextRecipientRange,
  AnnotatedTextStructuralEndpoint,
  AnnotatedTextOrphan,
  AnnotatedTextMeasurement,
  AnnotatedTextRecipientRedaction,
  AnnotatedTextRecipientWireDocument,
  AnnotatedTextRecipientWireV1Document,
  AnnotatedTextRecipientWireV2Document,
  AnnotatedTextRecipientWireV3Document,
  AnnotatedTextRecipientCompactRange,
  AnnotatedTextStructuralPoint,
  AnnotatedTextFrontier,
  AnnotatedTextRecipientMaterializedDocument,
  AnnotatedTextRecipientDocument,
  AnnotatedTextExpectedOwningScope,
  AnnotatedTextRecipientReadResult,
  AnnotatedTextCreateInput,
  AnnotatedTextCreateSourceMeasurement,
  AnnotatedTextRegionRelativeRange,
  AnnotatedTextRegionEditTransition,
  AnnotatedTextRegionEditDescriptor,
  AnnotatedTextRegionBuildInput,
  AnnotatedTextOperationRegion,
  AnnotatedTextOperationHandle,
  AnnotatedTextErrorCode,
  ValidationFailureDetails,
} from './index.js';

export { parseRegionEditDescriptor, isRegionEditDescriptor, annotatedTextOperation } from './index.js';
