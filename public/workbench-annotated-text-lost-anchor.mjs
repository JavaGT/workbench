export class AnnotatedTextLostAnchorError extends Error {
  code = "annotated-text-lost-anchor";
  constructor(message) {
    super(message);
    this.name = "AnnotatedTextLostAnchorError";
  }
}
