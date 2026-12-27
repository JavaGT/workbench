# Resumable blob uploads

Large files can be sent in chunks. If the connection drops, the client asks the
server how many bytes it has, and sends the rest. Byte limits and a concurrency
cap apply to both these uploads and the single-request `POST /blobs`.

## Words used here

- **Session**: one resumable upload, from open to finalize or abort.
- **Staging file**: the bytes of an open session, kept under the blob root in
  `<root>/.resumable-uploads/<session id>`.
- **Pending slot**: where the blob store holds bytes before a blob is adopted.
  Finalize writes the bytes here.
- **Pending row**: the `BlobStore` row, with status `pending`, that goes with a
  pending slot.
- **Reaper**: the background sweep that removes expired sessions and stale files.

## Requirements

- Sessions need a file-backed root: `workbench({ blobs: { root } })`. A memory
  database or a custom byte store refuses them with 501. Single `POST /blobs`
  uploads still work there.
- Upload sessions and their quotas are per app process. Only one process should
  write to a given database.

## Routes

Every route needs a signed-in caller (401 otherwise). A session that belongs to
another caller returns 404, the same as a missing session.

| Route | Does |
| --- | --- |
| `POST /blobs/uploads?scope=` | Opens a session. Body: `filename`, `contentType`, `expectedSize`, optional `expectedSha256`. Returns 201 and the session. |
| `GET /blobs/uploads/:id` | Returns the session: `receivedBytes`, `expectedSize`, `status`, `expiresAt`. |
| `PATCH /blobs/uploads/:id` | Appends one chunk. Send `Upload-Offset: <bytes already received>` and the raw bytes (at most 16 MiB). |
| `POST /blobs/uploads/:id/finalize` | Registers the blob and returns `{ id, md5, sha256, size, mime }`. Safe to repeat. |
| `DELETE /blobs/uploads/:id` | Aborts the session and deletes its staging file. Safe to repeat. |

`POST /blobs?scope=` is the single-request upload. Its body is raw bytes.

## Status values

- `open`: holds its declared size and one concurrency slot.
- `finalized`: the blob is registered. `blobId` is set.
- `aborted`: the caller aborted it.
- `expired`: it was not finalized or aborted within `sessionTtlMs`.

Finalize, abort and expiry each change the status. That change releases the
bytes and the slot at once. No separate counter needs to be cleared.

## Chunks and resume

- A chunk must start at the session's `receivedBytes`. Any other offset gets
  409 with the current `receivedBytes`.
- A chunk is written and then recorded. If the connection drops mid-chunk, the
  server records nothing. The client asks for `receivedBytes` and resends.
- A chunk may not run past `expectedSize` (413).

## Finalize

1. The bytes are copied into the pending slot. The copy computes the SHA-256.
   The original staging file is left in place until the end.
2. A checksum that does not match `expectedSha256` returns 422. The pending slot
   is removed and no row is written.
3. The pending row and the session's `finalized` status are written in one
   write-coordinator turn.
4. The staging file is deleted.

Finalize copies the bytes once rather than renaming the file. The blob store
writes its pending slot itself, so the file must be copied in. A later
zero-copy import would need a new byte-store method.

## Quotas

Set them in `workbench({ blobs: { root, quotas } })`. Every field is optional.

| Field | Limits |
| --- | --- |
| `maxFileBytes` | One file. Defaults to 50 MiB. |
| `maxOwnerBytes` | Bytes one owner holds across all scopes. |
| `maxScopeBytes` | Bytes one scope holds. |
| `maxTotalBytes` | Bytes all owners hold together. |
| `maxConcurrentUploads` | Open sessions plus single uploads in flight, per owner. |
| `sessionTtlMs` | How long an open session lasts. Defaults to 24 hours. |

Unset byte and count limits are not enforced. Defaults that matter here: the
file size limit is 50 MiB and sessions last 24 hours.

A limit is checked against three things together:

1. Blobs already stored (`BlobStore` rows, including pending ones).
2. The `expectedSize` of each open session.
3. Single uploads still streaming, which are held in memory.

A single `POST /blobs` that sends no `Content-Length` holds `maxFileBytes`
until it finishes. Clients should send `Content-Length`.

Going over a byte limit returns 413. Going over the concurrency cap returns 429.
The `details` of the error name the limit that was hit.

## Expiry and cleanup

The blob reaper runs `reapExpiredUploadSessions`. It:

- marks each open session past its `expiresAt` as `expired` and deletes its
  staging file;
- deletes any staging file with no open session, such as one left by a crash.

## Owner and scope on blobs

Migration v14 adds `BlobStore.ownerId` and `BlobStore.scope`. Both sessions and
single uploads record them, so per-owner and per-scope totals count every upload.
Blobs written any other way (`upload()`, pending-blob staging) have no owner and
count only toward `maxTotalBytes`.

## Migrating live data

A caller that moves existing files into the blob store can read each file as a
stream and write it through `stagePendingStream` and `recordPending`. This copies
the bytes and leaves the originals in place. No separate import call exists.

## Code

- `src/blob-quota.ts`: limits and accounting.
- `src/blob-resumable.ts`: sessions, staging, finalize, expiry.
- `src/http-routes-blob-uploads.ts`: routes and the gate.
- `src/http-routes-blobs.ts`: single `POST /blobs`, which uses the same quotas.
- `src/workbench-migrations-blobs.ts`: migration v14.
