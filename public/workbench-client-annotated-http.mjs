// workbench-client-annotated-http.mjs — browser SDK slice. The public surface is re-exported by
// ./workbench-client.mjs; this module is loaded by the browser over HTTP.
import { install0 } from './workbench-client-annotated-http-ops-1.mjs';
import { install1 } from './workbench-client-annotated-http-ops-2.mjs';
import { install2 } from './workbench-client-annotated-http-ops-3.mjs';
import { projectEndpointToOffset } from './workbench-annotated-text-continuous.mjs';

let generatedHistoryCounter = 0;

function defaultHistorySession() {
  generatedHistoryCounter += 1;
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ? `wb-session-${uuid}-${generatedHistoryCounter}` : `wb-session-${Date.now()}-${generatedHistoryCounter}`;
}

// Browser bundles cannot import the server-side entity/field handles a
// session context normally carries, so hosts hand-built literal stand-ins
// cast through `as never`. Accept the names directly and build the same
// stand-ins here, where the wire shape they feed is owned.
function normalizeContext(context) {
  if (!context || typeof context.entityName !== 'string') return context;
  const fieldName = context.fieldName;
  const annotations = {};
  for (const family of context.annotationFamilies ?? []) annotations[family] = {};
  const measurements = {};
  for (const name of context.measurements ?? []) measurements[name] = {};
  return {
    entity: {
      name: context.entityName,
      fields: { [fieldName]: { kind: 'annotatedText' } },
    },
    field: {
      fieldName,
      annotations,
      measurements,
      capabilities: null,
    },
    documentId: context.documentId,
    ...(context.viewAs !== undefined ? { viewAs: context.viewAs } : {}),
  };
}

export function createAnnotatedTextHttpSession({ baseUrl, context, historySession, fetchImpl, eventSourceFactory, createActionId, onRecoveryDelayed, onFoldApplied, carets, typingBurstIdleMs = 75, typingBurstMaxMs = 150 }) {
  const S = {
  baseUrl,
  context: normalizeContext(context),
  historySession: historySession ?? defaultHistorySession(),
  fetchImpl,
  eventSourceFactory,
  createActionId,
  onRecoveryDelayed,
  onFoldApplied,
  carets,
  typingBurstIdleMs,
  typingBurstMaxMs,
  };
  install0(S);
  install1(S);
  install2(S);
return Object.freeze(S.annotatedSurface);
}

export async function openAnnotatedTextHttpSession(config) {
  const { readyTimeoutMs, ...sessionConfig } = config;
  const session = createAnnotatedTextHttpSession(sessionConfig);
  if (readyTimeoutMs === undefined) {
    await session.ready;
    return session;
  }
  let timer;
  try {
    await Promise.race([
      session.ready,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Annotated text session timed out after ${readyTimeoutMs}ms`)), readyTimeoutMs);
      }),
    ]);
  } catch (error) {
    session.close();
    throw error;
  } finally {
    clearTimeout(timer);
  }
  return session;
}

export function projectDocumentRanges(document, family, annotationFamily) {
  if (!document) return [];
  const ranges = [];
  for (const range of document.ranges ?? []) {
    if (annotationFamily !== undefined && !document.annotations?.some((entry) => entry.id === range.annotationId && entry.family === annotationFamily)) continue;
    const start = typeof range.start === 'number' ? range.start : projectEndpointToOffset(family, range.start);
    const end = typeof range.end === 'number' ? range.end : projectEndpointToOffset(family, range.end);
    ranges.push({ annotationId: range.annotationId, start, end, text: document.text.slice(start, end) });
  }
  return ranges;
}
