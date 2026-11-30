/** A durable endpoint whose anchor/basis no longer exists in the live family. */
export class AnnotatedTextLostAnchorError extends Error {
           code = 'annotated-text-lost-anchor';

  constructor(message        ) {
    super(message);
    this.name = 'AnnotatedTextLostAnchorError';
  }
}
