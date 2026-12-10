// Slot/directory fsync for the fs blob store's durability claim.
//
// Pending bytes are synced BEFORE digests are attested, and promote
// (link+unlink) syncs the final file and both slot directories after —
// without these the DB's WAL FULL sync alone leaves blob bytes themselves
// exposed to an OS crash despite `durability: 'durable'`.

import { closeSync, fsyncSync, openSync, statSync, unlinkSync } from 'node:fs';

export function syncSlotFile(slotPath        , syncFile                       = fsyncSync)       {
  const fd = openSync(slotPath, 'r');
  try { syncFile(fd); } finally { closeSync(fd); }
}

/**
 * Post-stream attestation check: the pending slot must still exist with
 * exactly the streamed byte length. A mid-stream reaper unlink leaves the
 * writer hashing a dead inode — attesting those digests would adopt a
 * blob with no bytes. Throws (and removes any torn slot) on mismatch.
 */
export function verifyPendingSlot(slotPath        , id        , byteLength        )       {
  let onDisk        ;
  try {
    onDisk = statSync(slotPath).size;
  } catch {
    throw new Error(`pending blob slot for '${id}' vanished during streaming write`);
  }
  if (onDisk !== byteLength) {
    try { unlinkSync(slotPath); } catch {}
    throw new Error(`pending blob slot for '${id}' is truncated: attested ${byteLength} bytes, found ${onDisk}`);
  }
}

export function syncDirectory(dir        )       {
  // Platforms that cannot fsync directories (ENOTSUP/EINVAL/EISDIR)
  // degrade best-effort; everywhere else promote metadata is durable.
  let fd        ;
  try { fd = openSync(dir, 'r'); } catch { return; }
  try { fsyncSync(fd); } catch (err) {
    const code = (err                     ).code;
    if (code !== 'ENOTSUP' && code !== 'EINVAL' && code !== 'EISDIR') throw err;
  } finally { closeSync(fd); }
}
