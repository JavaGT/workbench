// Auth adoption: moves an app's existing accounts, live sessions, invitations and
// memberships into Workbench's auth tables, keeping each stored value as it is.
//
// Rules:
//   - A record whose id or key already exists with the same data is skipped
//     ("unchanged"), so a rerun does nothing.
//   - A record whose id or key exists with different data is a conflict. Any
//     conflict stops the whole run. Nothing is written.
//   - Every record is checked before the first write. The writes run in one
//     exclusive transaction on the write queue, so no other write can interleave.
//   - Password hashes are checked for a format Workbench can verify. The password
//     itself is never seen. Session and invitation codes arrive as SHA-256 hex
//     digests, so raw codes never leave the old system.

import { randomUUID } from 'node:crypto';
import { exclusiveTxn, type DbHandle } from '../driver.ts';
import { isRecognizedPasswordHash } from '../password-hash.ts';
import { MEMBER_COLUMN, membershipOwnerCol, membershipTable } from '../scope-sql.ts';
import { invitationTargetFor, type InvitationTargetEntity } from './invitation.ts';

export interface AdoptedUser {
  id: string;
  username: string;
  password: string;
  email?: string | null;
  displayName?: string | null;
  name?: string | null;
  image?: string | null;
  phone?: string | null;
  bio?: string | null;
  // App metadata (avatar, colour, blocks, locale, ...) stored as JSON.
  profile?: Record<string, unknown> | null;
}

export interface AdoptedSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface AdoptedInvitation {
  id: string;
  tokenHash: string;
  email?: string | null;
  targetEntity: string;
  targetId: string;
  role: string;
  targetUser?: string | null;
  maxUses?: number | null;
  useCount?: number;
  expiresAt?: number | null;
  createdBy: string;
  createdAt: string;
}

export interface AdoptedMembership {
  entity: string;
  field: string;
  owner: string;
  userId: string;
  role: string;
}

export interface AdoptedAccessRequest {
  id: string;
  targetEntity: string;
  targetId: string;
  userId: string;
  role: string;
  status: 'pending' | 'approved' | 'declined' | 'resolved';
  createdAt: string;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
}

export interface AuthAdoptionData {
  users?: AdoptedUser[];
  sessions?: AdoptedSession[];
  invitations?: AdoptedInvitation[];
  memberships?: AdoptedMembership[];
  accessRequests?: AdoptedAccessRequest[];
}

export interface AuthAdoptionResult {
  added: { users: number; sessions: number; invitations: number; memberships: number; accessRequests: number };
  unchanged: number;
}

// The parts of the app that adoption touches. `writeQueue` serializes the run
// with every other write; `entity` resolves a declared entity by name.
export interface AdoptionApp {
  db: DbHandle;
  writeQueue: { run<T>(fn: () => T): Promise<T> };
  entity(name: string): InvitationTargetEntity;
}

type Row = Record<string, unknown>;

const USER_FIELDS = ['username', 'password', 'email', 'displayName', 'name', 'image', 'phone', 'bio', 'profile'] as const;
const SESSION_FIELDS = ['token', 'principalType', 'principalId', 'createdAt', 'expiresAt'] as const;
const INVITATION_FIELDS = [
  'tokenHash', 'email', 'targetEntity', 'targetId', 'role', 'targetUser', 'maxUses', 'useCount', 'expiresAt', 'createdBy', 'createdAt',
] as const;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SAFE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

class AdoptionRejected extends Error {
  readonly status: number;
  readonly conflicts: string[];
  constructor(status: number, message: string, conflicts: string[] = []) {
    super(message);
    this.status = status;
    this.conflicts = conflicts;
  }
}

function invalid(problem: string): never {
  throw new AdoptionRejected(400, `auth adoption rejected: ${problem}`);
}

function requireKnownKeys(record: object, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) invalid(`${label} has unknown field '${key}'`);
  }
}

function nonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) invalid(`${label} must be a non-empty string`);
  return value;
}

function optionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') invalid(`${label} must be a string or null`);
  return value;
}

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(`${label} must be a finite number`);
  return value;
}

function optionalNumber(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  return finiteNumber(value, label);
}

function profileJson(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) invalid(`${label} profile must be an object`);
  return JSON.stringify(value);
}

// Same stored values, field by field. Missing and NULL count as equal.
function sameFields(stored: Row, expected: Row, fields: readonly string[]): boolean {
  return fields.every((field) => (stored[field] ?? null) === (expected[field] ?? null));
}

function assertNoDuplicates(records: readonly { key: string }[], label: string): void {
  const seen = new Set<string>();
  for (const { key } of records) {
    if (seen.has(key)) invalid(`${label} '${key}' appears more than once`);
    seen.add(key);
  }
}

function listOf<T>(value: unknown, label: string): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid(`${label} must be an array`);
  return value as T[];
}

function resolveMapField(app: AdoptionApp, entityName: string, fieldName: string, role: string): void {
  if (!SAFE_NAME_RE.test(entityName) || !SAFE_NAME_RE.test(fieldName)) invalid(`'${entityName}.${fieldName}' is not a valid name`);
  let entity: ReturnType<AdoptionApp['entity']>;
  try {
    entity = app.entity(entityName);
  } catch {
    invalid(`unknown entity '${entityName}'`);
  }
  const descriptor = entity.fields[fieldName];
  if (descriptor?.kind !== 'store' || descriptor.type !== 'map' || !Array.isArray(descriptor.roles)) {
    invalid(`'${entityName}.${fieldName}' is not a map field`);
  }
  if (!descriptor.roles.includes(role)) invalid(`role '${role}' is not declared on '${entityName}.${fieldName}'`);
}

function adoptInTransaction(app: AdoptionApp, data: AuthAdoptionData): AuthAdoptionResult {
  const db = app.db;
  const users = listOf<AdoptedUser>(data.users, 'users');
  const sessions = listOf<AdoptedSession>(data.sessions, 'sessions');
  const invitations = listOf<AdoptedInvitation>(data.invitations, 'invitations');
  const memberships = listOf<AdoptedMembership>(data.memberships, 'memberships');
  const accessRequests = listOf<AdoptedAccessRequest>(data.accessRequests, 'accessRequests');
  const conflicts: string[] = [];
  let unchanged = 0;

  // ---- Phase 1: check every record. No writes happen in this phase. ----
  const userIds = new Set<string>();
  const userRows: Row[] = [];
  assertNoDuplicates(users.map((u) => ({ key: nonEmpty(u?.id, 'user.id') })), 'user id');
  const inputUsernames = new Set<string>();
  for (const user of users) {
    const id = nonEmpty(user.id, 'user.id');
    requireKnownKeys(user, ['id', ...USER_FIELDS], `user ${id}`);
    const username = nonEmpty(user.username, `user ${id} username`);
    if (!isRecognizedPasswordHash(user.password)) invalid(`user ${id} has a password hash Workbench cannot verify`);
    if (inputUsernames.has(username)) invalid(`username '${username}' appears more than once`);
    inputUsernames.add(username);
    const row: Row = {
      username,
      password: user.password,
      email: optionalText(user.email, `user ${id} email`),
      displayName: optionalText(user.displayName, `user ${id} displayName`),
      name: optionalText(user.name, `user ${id} name`),
      image: optionalText(user.image, `user ${id} image`),
      phone: optionalText(user.phone, `user ${id} phone`),
      bio: optionalText(user.bio, `user ${id} bio`),
      profile: profileJson(user.profile, `user ${id}`),
    };
    const stored = db.prepare('SELECT * FROM User WHERE id = ?').get(id) as Row | undefined;
    if (stored) {
      if (sameFields(stored, row, USER_FIELDS)) unchanged += 1;
      else conflicts.push(`user ${id} already exists with different data`);
      userIds.add(id);
      continue;
    }
    const takenName = db.prepare('SELECT id FROM User WHERE username = ?').get(username);
    if (takenName) conflicts.push(`username '${username}' belongs to another user`);
    userIds.add(id);
    userRows.push({ id, ...row });
  }
  const userExists = (id: string): boolean =>
    userIds.has(id) || db.prepare('SELECT 1 FROM User WHERE id = ?').get(id) !== undefined;

  const sessionRows: Row[] = [];
  assertNoDuplicates(sessions.map((s) => ({ key: String(s?.tokenHash) })), 'session tokenHash');
  for (const session of sessions) {
    if (typeof session.tokenHash !== 'string' || !SHA256_HEX_RE.test(session.tokenHash)) {
      invalid('session tokenHash must be a SHA-256 hex digest');
    }
    const userId = nonEmpty(session.userId, 'session userId');
    if (!userExists(userId)) invalid(`session refers to unknown user '${userId}'`);
    const createdAt = finiteNumber(session.createdAt, 'session createdAt');
    const expiresAt = finiteNumber(session.expiresAt, 'session expiresAt');
    const expected = { token: session.tokenHash, principalType: 'user', principalId: userId, createdAt, expiresAt };
    const stored = db.prepare('SELECT * FROM Session WHERE token = ?').get(session.tokenHash) as Row | undefined;
    if (stored) {
      if (sameFields(stored, expected, SESSION_FIELDS)) unchanged += 1;
      else conflicts.push('a session with this token hash already exists with different data');
      continue;
    }
    sessionRows.push(expected);
  }

  const invitationRows: Row[] = [];
  assertNoDuplicates(invitations.map((i) => ({ key: nonEmpty(i?.id, 'invitation id') })), 'invitation id');
  for (const invitation of invitations) {
    const id = nonEmpty(invitation.id, 'invitation id');
    if (typeof invitation.tokenHash !== 'string' || !SHA256_HEX_RE.test(invitation.tokenHash)) {
      invalid(`invitation ${id} tokenHash must be a SHA-256 hex digest`);
    }
    const targetEntity = nonEmpty(invitation.targetEntity, `invitation ${id} targetEntity`);
    const targetId = nonEmpty(invitation.targetId, `invitation ${id} targetId`);
    const role = nonEmpty(invitation.role, `invitation ${id} role`);
    invitationTargetFor({ entityOf: (target) => app.entity(String(target)) }, targetEntity, role);
    const createdBy = nonEmpty(invitation.createdBy, `invitation ${id} createdBy`);
    if (!userExists(createdBy)) invalid(`invitation ${id} refers to unknown creator '${createdBy}'`);
    const targetUser = optionalText(invitation.targetUser, `invitation ${id} targetUser`);
    if (targetUser !== null && !userExists(targetUser)) invalid(`invitation ${id} refers to unknown user '${targetUser}'`);
    const maxUses = optionalNumber(invitation.maxUses, `invitation ${id} maxUses`);
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) invalid(`invitation ${id} maxUses must be a positive integer`);
    const useCount = optionalNumber(invitation.useCount ?? 0, `invitation ${id} useCount`) ?? 0;
    const expected: Row = {
      id,
      tokenHash: invitation.tokenHash,
      email: optionalText(invitation.email, `invitation ${id} email`),
      targetEntity,
      targetId,
      role,
      targetUser,
      maxUses,
      useCount,
      expiresAt: optionalNumber(invitation.expiresAt, `invitation ${id} expiresAt`),
      createdBy,
      createdAt: nonEmpty(invitation.createdAt, `invitation ${id} createdAt`),
    };
    const stored = db.prepare('SELECT * FROM Invitation WHERE id = ?').get(id) as Row | undefined;
    if (stored) {
      if (sameFields(stored, expected, INVITATION_FIELDS)) unchanged += 1;
      else conflicts.push(`invitation ${id} already exists with different data`);
      continue;
    }
    const sameCode = db.prepare('SELECT id FROM Invitation WHERE tokenHash = ?').get(expected.tokenHash);
    if (sameCode) conflicts.push(`invitation ${id} reuses a code that belongs to another invitation`);
    invitationRows.push(expected);
  }

  const membershipRows: { entity: string; table: string; ownerCol: string; owner: string; userId: string; role: string }[] = [];
  for (const membership of memberships) {
    const entity = nonEmpty(membership.entity, 'membership entity');
    const field = nonEmpty(membership.field, 'membership field');
    const owner = nonEmpty(membership.owner, 'membership owner');
    const userId = nonEmpty(membership.userId, 'membership userId');
    const role = nonEmpty(membership.role, 'membership role');
    resolveMapField(app, entity, field, role);
    if (!db.prepare(`SELECT 1 FROM ${entity} WHERE id = ?`).get(owner)) invalid(`membership refers to unknown ${entity} '${owner}'`);
    if (!userExists(userId)) invalid(`membership refers to unknown user '${userId}'`);
    const table = membershipTable(entity, field);
    const ownerCol = membershipOwnerCol(entity);
    const stored = db.prepare(`SELECT role FROM ${table} WHERE ${ownerCol} = ? AND ${MEMBER_COLUMN} = ?`).get(owner, userId) as Row | undefined;
    if (stored) {
      if (stored.role === role) unchanged += 1;
      else conflicts.push(`${entity} ${owner} already grants ${userId} a different role`);
      continue;
    }
    membershipRows.push({ entity, table, ownerCol, owner, userId, role });
  }
  const plannedMemberships = new Set(
    membershipRows.map((membership) => `${membership.table}\u0000${membership.owner}\u0000${membership.userId}`),
  );

  const accessRequestRows: Row[] = [];
  assertNoDuplicates(accessRequests.map((request) => ({ key: nonEmpty(request?.id, 'access request id') })), 'access request id');
  const pendingAccessRequests = new Set<string>();
  for (const request of accessRequests) {
    const id = nonEmpty(request.id, 'access request id');
    requireKnownKeys(request, ['id', 'targetEntity', 'targetId', 'userId', 'role', 'status', 'createdAt', 'resolvedAt', 'resolvedBy'], `access request ${id}`);
    const targetEntity = nonEmpty(request.targetEntity, `access request ${id} targetEntity`);
    const targetId = nonEmpty(request.targetId, `access request ${id} targetId`);
    const userId = nonEmpty(request.userId, `access request ${id} userId`);
    const role = nonEmpty(request.role, `access request ${id} role`);
    const target = invitationTargetFor({ entityOf: (entity) => app.entity(String(entity)) }, targetEntity, role);
    if (!db.prepare(`SELECT 1 FROM ${target.entity.name} WHERE id = ?`).get(targetId)) invalid(`access request ${id} refers to unknown ${target.entity.name} '${targetId}'`);
    if (!userExists(userId)) invalid(`access request ${id} refers to unknown user '${userId}'`);
    if (!['pending', 'approved', 'declined', 'resolved'].includes(request.status)) invalid(`access request ${id} has invalid status`);
    const createdAt = nonEmpty(request.createdAt, `access request ${id} createdAt`);
    const resolvedAt = optionalText(request.resolvedAt, `access request ${id} resolvedAt`);
    const resolvedBy = optionalText(request.resolvedBy, `access request ${id} resolvedBy`);
    if (request.status === 'pending' && (resolvedAt !== null || resolvedBy !== null)) invalid(`pending access request ${id} cannot have resolution fields`);
    if (request.status === 'resolved' && (resolvedAt !== null || resolvedBy !== null)) invalid(`resolved access request ${id} cannot invent resolution metadata`);
    if ((request.status === 'approved' || request.status === 'declined') && (!resolvedAt || !resolvedBy || !userExists(resolvedBy))) invalid(`decided access request ${id} requires a timestamp and known resolver`);
    const pair = `${targetEntity}\u0000${targetId}\u0000${userId}`;
    if (request.status === 'pending' && pendingAccessRequests.has(pair)) invalid(`more than one pending access request for ${targetEntity} '${targetId}' and user '${userId}'`);
    if (request.status === 'pending') pendingAccessRequests.add(pair);
    const alreadyMember = Boolean(db.prepare(
      `SELECT 1 FROM ${target.table} WHERE ${target.ownerColumn} = ? AND ${MEMBER_COLUMN} = ?`,
    ).get(targetId, userId)) || plannedMemberships.has(`${target.table}\u0000${targetId}\u0000${userId}`);
    const status = request.status === 'pending' && alreadyMember ? 'resolved' : request.status;
    const expected = {
      id, targetEntity, targetId, userId, role, status, createdAt,
      resolvedAt: status === 'resolved' ? null : resolvedAt,
      resolvedBy: status === 'resolved' ? null : resolvedBy,
    };
    const stored = db.prepare('SELECT * FROM AccessRequest WHERE id = ?').get(id) as Row | undefined;
    if (stored) {
      if (sameFields(stored, expected, ['targetEntity', 'targetId', 'userId', 'role', 'status', 'createdAt', 'resolvedAt', 'resolvedBy'])) unchanged += 1;
      else conflicts.push(`access request ${id} already exists with different data`);
      continue;
    }
    const pending = db.prepare("SELECT id FROM AccessRequest WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'").get(targetEntity, targetId, userId);
    if (request.status === 'pending' && pending) conflicts.push(`a pending access request already exists for ${targetEntity} '${targetId}' and user '${userId}'`);
    accessRequestRows.push(expected);
  }

  if (conflicts.length > 0) {
    throw new AdoptionRejected(409, `auth adoption refused: ${conflicts.length} conflict(s), nothing was written`, conflicts);
  }

  // ---- Phase 2: write. Only reached when every record checked out. ----
  for (const row of userRows) {
    db.prepare(`INSERT INTO User (id, ${USER_FIELDS.join(', ')}) VALUES (:id, ${USER_FIELDS.map((f) => `:${f}`).join(', ')})`)
      .run(row);
  }
  for (const row of sessionRows) {
    db.prepare(`INSERT INTO Session (id, ${SESSION_FIELDS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(randomUUID(), row.token, row.principalType, row.principalId, row.createdAt, row.expiresAt);
  }
  for (const row of invitationRows) {
    const columns = ['id', ...INVITATION_FIELDS];
    db.prepare(`INSERT INTO Invitation (${columns.join(', ')}) VALUES (${columns.map((c) => `:${c}`).join(', ')})`).run(row);
  }
  for (const row of membershipRows) {
    db.prepare(`INSERT INTO ${row.table} (${row.ownerCol}, ${MEMBER_COLUMN}, role) VALUES (?, ?, ?)`)
      .run(row.owner, row.userId, row.role);
    db.prepare(
      "UPDATE AccessRequest SET status = 'resolved' WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'",
    ).run(row.entity, row.owner, row.userId);
  }
  for (const row of accessRequestRows) {
    db.prepare('INSERT INTO AccessRequest (id, targetEntity, targetId, userId, role, status, createdAt, resolvedAt, resolvedBy) VALUES (:id, :targetEntity, :targetId, :userId, :role, :status, :createdAt, :resolvedAt, :resolvedBy)').run(row);
  }

  return {
    added: {
      users: userRows.length,
      sessions: sessionRows.length,
      invitations: invitationRows.length,
      memberships: membershipRows.length,
      accessRequests: accessRequestRows.length,
    },
    unchanged,
  };
}

// adoptAuthData(app, data) — the one entry point. Resolves when the whole run is
// committed. Rejects (status 400 for an invalid record, 409 for conflicts) with
// nothing written.
export function adoptAuthData(app: AdoptionApp, data: AuthAdoptionData): Promise<AuthAdoptionResult> {
  return app.writeQueue.run(() => exclusiveTxn(app.db, () => adoptInTransaction(app, data)) as AuthAdoptionResult);
}
