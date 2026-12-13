// Self-test for scripts/check-architecture-map.mjs. Exercises the four-class
// token grammar end-to-end on tmp trees so the live guard cannot silently
// weaken. Lives in test/ so the workbench test runner picks it up.
//
// Plan reference: docs/skill-audits/next-authority-migration-plan.md §3.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classify, resolveToken, BACKTICK_TOKEN } from '../scripts/check-architecture-map.mjs';

// Build a tmp tree mirroring the layout check-architecture-map expects.
function makeTree(layout) {
	const root = mkdtempSync(join(tmpdir(), 'check-architecture-map-'));
	const build = join(root, 'build');
	const publicDir = join(root, 'public');
	mkdirSync(build, { recursive: true });
	mkdirSync(publicDir, { recursive: true });
	for (const [rel, content] of Object.entries(layout)) {
		const full = join(root, rel);
		mkdirSync(join(full, '..'), { recursive: true });
		writeFileSync(full, content ?? '');
	}
	return {
		root,
		build,
		public: publicDir,
		cleanup: () => rmSync(root, { recursive: true, force: true }),
	};
}

// Resolve a token against a tmp tree via the guard's own resolveToken —
// the test must not carry a second copy of the expansion logic to drift.
function resolveAgainst(root, token) {
	return resolveToken(token, root);
}

// Classification table — explicit precedence, disjoint classes.
test('classification table — explicit precedence, disjoint classes', () => {
	// GLOB-DOC: contains `**`
	assert.equal(classify('build/**/*.mjs'), 'GLOB-DOC');
	// PATTERN: single-segment `*` only
	assert.equal(classify('http-response*.mjs'), 'PATTERN');
	assert.equal(classify('public/workbench-local-*.mjs'), 'PATTERN');
	// PUBLIC: starts with public/, no wildcard
	assert.equal(classify('public/workbench-client.mjs'), 'PUBLIC');
	// BUILD: anything else
	assert.equal(classify('pipeline.mjs'), 'BUILD');
	assert.equal(classify('auth/session.mjs'), 'BUILD');
	assert.equal(classify('db.mjs'), 'BUILD');
});

// (a) BUILD hit exists → pass
test('(a) BUILD hit exists → pass', () => {
	const t = makeTree({ 'build/pipeline.mjs': '' });
	try {
		const r = resolveAgainst(t.root, 'pipeline.mjs');
		assert.equal(r.ok, true);
		assert.equal(r.kind, 'BUILD');
	} finally { t.cleanup(); }
});

// (b) BUILD miss → fail naming the module
test('(b) BUILD miss → fail naming the module', () => {
	const t = makeTree({ 'build/other.mjs': '' });
	try {
		const r = resolveAgainst(t.root, 'pipeline.mjs');
		assert.equal(r.ok, false);
		assert.equal(r.kind, 'BUILD');
		assert.match(r.error, /pipeline\.mjs/);
	} finally { t.cleanup(); }
});

// (c) PUBLIC exact hit → pass
test('(c) PUBLIC exact hit → pass', () => {
	const t = makeTree({ 'public/workbench-client.mjs': '' });
	try {
		const r = resolveAgainst(t.root, 'public/workbench-client.mjs');
		assert.equal(r.ok, true);
		assert.equal(r.kind, 'PUBLIC');
	} finally { t.cleanup(); }
});

// (d) PUBLIC miss → fail
test('(d) PUBLIC miss → fail', () => {
	const t = makeTree({ 'public/other.mjs': '' });
	try {
		const r = resolveAgainst(t.root, 'public/workbench-client.mjs');
		assert.equal(r.ok, false);
		assert.equal(r.kind, 'PUBLIC');
	} finally { t.cleanup(); }
});

// (e) PATTERN with ≥1 expansion → pass
test('(e) PATTERN with ≥1 expansion → pass', () => {
	const t = makeTree({
		'build/http-response.mjs': '',
		'build/http-response-factory.mjs': '',
	});
	try {
		const r = resolveAgainst(t.root, 'http-response*.mjs');
		assert.equal(r.ok, true);
		assert.equal(r.kind, 'PATTERN');
		assert.ok(r.matches.length >= 1);
	} finally { t.cleanup(); }
});

// (f) PATTERN with 0 expansions → fail
test('(f) PATTERN with 0 expansions → fail', () => {
	const t = makeTree({ 'build/other.mjs': '' });
	try {
		const r = resolveAgainst(t.root, 'http-response*.mjs');
		assert.equal(r.ok, false);
		assert.equal(r.kind, 'PATTERN');
	} finally { t.cleanup(); }
});

// (g) GLOB-DOC token → ignored
test('(g) GLOB-DOC token → ignored', () => {
	const t = makeTree({});
	try {
		const r = resolveAgainst(t.root, 'build/**/*.mjs');
		assert.equal(r.ok, true);
		assert.equal(r.kind, 'GLOB-DOC');
		assert.equal(r.skipped, true);
	} finally { t.cleanup(); }
});

// (h) class table is closed: every .mjs suffix either contains **, *, starts
//     with public/, or is BUILD — no fourth class can silently appear.
test('(h) class table is closed — only GLOB-DOC / PATTERN / PUBLIC / BUILD', () => {
	const known = new Set(['GLOB-DOC', 'PATTERN', 'PUBLIC', 'BUILD']);
	for (const t of [
		'pipeline.mjs',
		'auth/session.mjs',
		'public/workbench-client.mjs',
		'public/workbench-local-*.mjs',
		'http-response*.mjs',
		'build/**/*.mjs',
		'db.mjs',
	]) {
		assert.ok(known.has(classify(t)), `unknown class for ${t}: ${classify(t)}`);
	}
});

// (i) live overlap: public/workbench-local-*.mjs classifies as PATTERN and
//     expands ≥1 against the real public/ tree.
test('(i) live public/workbench-local-*.mjs overlap → PATTERN with ≥1 match', () => {
	const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
	const publicDir = join(repoRoot, 'public');
	if (!existsSync(publicDir)) return;
	const matches = readdirSync(publicDir).filter((name) => /^workbench-local-.+\.mjs$/.test(name));
	if (matches.length === 0) return;
	const r = resolveAgainst(repoRoot, 'public/workbench-local-*.mjs');
	assert.equal(r.ok, true);
	assert.equal(r.kind, 'PATTERN');
	assert.ok(r.matches.length >= 1, 'PATTERN must expand ≥1');
});

// Token regex correctness
test('BACKTICK_TOKEN extracts .mjs tokens only', () => {
	const src = '| `pipeline.mjs` / `db.mjs` / `foo.d.ts` | `build/**/*.mjs` note |';
	const tokens = [...src.matchAll(BACKTICK_TOKEN)].map((m) => m[1]);
	// Grammar is closed on .mjs only: foo.d.ts is excluded, but the glob
	// pattern `build/**/*.mjs` IS a valid token (and is classified as
	// GLOB-DOC, not BUILD).
	assert.deepEqual(tokens, ['pipeline.mjs', 'db.mjs', 'build/**/*.mjs']);
});

// (j) PATTERN directory segment is contractual: a same-basename file in the
// wrong directory must not satisfy the token.
test('(j) PATTERN directory segment is contractual', () => {
	const t = makeTree({ 'build/other.mjs': '', 'build/nested/entity.mjs': '' });
	try {
		const wrongDir = resolveAgainst(t.root, 'entity/*.mjs');
		assert.equal(wrongDir.ok, false, 'basename in wrong directory must not match');
		const bare = resolveAgainst(t.root, 'entity.mjs*');
		assert.equal(bare.ok, false, 'bare pattern matches build root only, not nested');
	} finally { t.cleanup(); }
});

// (k) PATTERN with correct directory expands segment-wise only.
test('(k) PATTERN expands only the named directory', () => {
	const t = makeTree({
		'build/entity/query.mjs': '',
		'build/query.mjs': '',
		'build/entity/nested/deep.mjs': '',
	});
	try {
		const r = resolveAgainst(t.root, 'entity/*.mjs');
		assert.equal(r.ok, true);
		assert.deepEqual(r.matches, ['build/entity/query.mjs']);
	} finally { t.cleanup(); }
});
