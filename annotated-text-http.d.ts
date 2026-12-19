// Browser HTTP subpath declaration for @workbench/annotated-text/http.
// Re-exports the single declaration authority in annotated-text.d.ts; the
// runtime leaf is public/workbench-client-annotated-http.mjs.

export {
  createAnnotatedTextHttpSession,
  openAnnotatedTextHttpSession,
  projectDocumentRanges,
} from './annotated-text.js';

export type {
  AnnotatedTextPosition,
  AnnotatedTextAuthoringContext,
  AnnotatedTextNamedContext,
  AnnotatedTextHttpSessionConfig,
  AnnotatedTextEditPosition,
  AnnotatedTextHttpSession,
  AnnotatedTextDocument,
} from './annotated-text.js';
