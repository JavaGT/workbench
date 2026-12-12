// The ONE log-row decoder (Finding 1), extracted from committed-log.ts:
// every _Log.eventData read goes through decodeLogRowData here, and
// committed-log re-exports both decoders so existing importers keep
// their paths. Versioned operated payloads dispatch through the
// engaged plugin log-event codec (strategy registry), fail-closed
// when no codec is engaged.

import { parseEventType } from './event-handle.ts';
import { STORAGE_ENVELOPE_PREFIX, unwrapStoredPayloadText } from './storage-envelope.ts';
import { logEventCodecViaContribution } from './strategy/registry.ts';

export interface LogRowLike {
  scope: unknown;
  seq: unknown;
  eventType: unknown;
  eventData: unknown;
  actionId: unknown;
  committedAt: unknown;
}

/**
 * The ONE log-row decoder (Finding 1). Every `_Log.eventData` read goes
 * through here: version-16 rows are dispatched through the strict stored
 * parser — duplicate keys, noncanonical bytes, and over-limits fail closed
 * with fixed opaque signatures BEFORE any value is produced — using the event
 * handle's entity/field for the error context; every other version keeps its
 * plain JSON.parse, and a malformed non-v16 row THROWS from here — this
 * decoder never degrades gracefully. Only `decodeConsumerLogRowData` below
 * catches plain parse errors for legacy consumers (v16 strictness failures
 * propagate through it unchanged). A v16-looking row whose type is not an
 * operated handle is rejected: raw v16 bytes may only ride on
 * `<entity>.<field>.operated`.
 */
export function decodeLogRowData(row: LogRowLike): unknown {
  // Storage-envelope unwrap (storage-envelope.ts): a gzip-enveloped row is
  // decompressed to its EXACT original text first, so v16 canonicality and
  // every plain-JSON rule below see the same bytes they always have. Old
  // plain rows pass through unchanged — mixed histories decode by probe.
  const text = unwrapStoredPayloadText(row.eventData as string | null);
  if (!text) return null;
  const probe: unknown = JSON.parse(text);
  const codec = logEventCodecViaContribution();
  const isVersioned = codec
    ? codec.isVersionedProbe(probe)
    : (probe && typeof probe === 'object' && !Array.isArray(probe) && (probe as { version?: unknown }).version === 16);
  if (isVersioned) {
    if (!codec) throw new Error('versioned operated eventData requires the plugin log-event codec (not engaged)');
    let entity = 'Unknown';
    let field = 'unknown';
    try {
      const handle = parseEventType(row.eventType as string);
      if (handle.kind === 'native' && handle.nativeName === 'operated') {
        entity = handle.entity;
        field = handle.field;
      } else {
        throw new Error('not an operated handle');
      }
    } catch {
      throw new Error('v16 eventData reached a non-operated event type');
    }
    return codec.parseStored(text, { entity, field });
  }
  return probe;
}

/**
 * Consumer-safe variant of the one log-row decoder for background effect
 * consumers (Finding 1, review round 2). Identical v16 strictness — a
 * tampered/duplicate-key/noncanonical v16 row throws the same fixed opaque
 * signatures — but a non-v16 row's malformed JSON degrades to `fallback`
 * exactly as those consumers behaved before, preserving their existing
 * error boundaries.
 */
export function decodeConsumerLogRowData(row: LogRowLike, fallback: Record<string, unknown>): Record<string, unknown> {
  try {
    const decoded = decodeLogRowData(row);
    return (decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? decoded as Record<string, unknown>
      : fallback);
  } catch (error) {
    // Only genuine v16 strictness failures propagate; plain JSON errors on
    // non-v16 rows keep the consumer's legacy degrade-to-fallback behavior.
    // A malformed STORAGE ENVELOPE is neither: an envelope that fails to
    // decompress is corruption of a replay-authoritative row, so it throws
    // exactly like v16 strictness instead of degrading (fail closed).
    const text = row.eventData as string | null;
    if (typeof text === 'string' && text.startsWith(STORAGE_ENVELOPE_PREFIX)) {
      throw error;
    }
    let probe: unknown;
    try { probe = text ? JSON.parse(text) : undefined; } catch { return fallback; }
    const consumerCodec = logEventCodecViaContribution();
    const consumerIsVersioned = consumerCodec
      ? consumerCodec.isVersionedProbe(probe)
      : (probe && typeof probe === 'object' && !Array.isArray(probe) && (probe as { version?: unknown }).version === 16);
    if (consumerIsVersioned) {
      throw error;
    }
    return fallback;
  }
}
