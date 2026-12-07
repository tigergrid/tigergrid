import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import { join, relative } from 'node:path';
import { findRepos, loadGit } from '../src/sources/git';
import { buildGitFixture, buildPolyFixture } from './helpers/git-fixture';

const SINCE = '2026-09-01';
const ME = ['dev@acme.test'];

describe('loadGit on the fixture repos', () => {
	const fixture = buildGitFixture();
	const days: Days = new Map();
	let repos = 0;
	beforeAll(async () => {
		repos = await loadGit(days, SINCE, [fixture.root], ME);
	});
	afterAll(() => fixture.cleanup());

	test('finds acme/api, acme/web and the clone; skips node_modules and repos past depth 4', () => {
		expect(repos).toBe(3);
	});

	test('counts only my commits inside the window, each hash once despite the clone, never the stash', () => {
		const commits = Object.fromEntries([...days].map(([key, aggregate]) => [key, aggregate.commits]));
		// No 2026-09-10 entry: that day only has the stash in acme/web.
		expect(commits).toEqual({ '2026-09-08': 2, '2026-09-09': 1, '2026-09-12': 1 });
	});

	test("flags Co-Authored-By trailers and 'Generated with' footers as AI-assisted", () => {
		const ai = Object.fromEntries([...days].map(([key, aggregate]) => [key, aggregate.aiCommits]));
		// 09-08: Claude trailer (the README typo fix is human), 09-09: Claude Code footer, 09-12: Codex trailer
		expect(ai).toEqual({ '2026-09-08': 1, '2026-09-09': 1, '2026-09-12': 1 });
	});

	test("without an author filter, the colleague's commit shows up too", async () => {
		const all: Days = new Map();
		await loadGit(all, SINCE, [fixture.root], []);
		expect(all.get('2026-09-09')!.commits).toBe(2);
	});

	test('leaves agent counters alone', () => {
		for (const aggregate of days.values()) {
			expect(aggregate.prompts).toEqual({ claude: 0, codex: 0 });
			expect(aggregate.tokens).toEqual({ claude: 0, codex: 0 });
		}
	});
});

describe('loadGit edge cases', () => {
	test("ignores roots that don't exist", async () => {
		const days: Days = new Map();
		expect(await loadGit(days, SINCE, ['test/fixtures/does-not-exist'], ME)).toBe(0);
		expect(days.size).toBe(0);
	});
});

describe('repo discovery in a polyrepo', () => {
	const fixture = buildPolyFixture();
	afterAll(() => fixture.cleanup());

	test('walks into repos to depth 4 and follows every checked-out submodule at any depth', async () => {
		const found = (await findRepos(fixture.root, 4)).map((repo) => relative(fixture.root, repo));
		expect([...new Set(found)].sort()).toEqual([
			'mono',
			'mono/apps/inner',
			'mono/libs/shallow',
			'mono/vendor/a/b/c/d/sub',
			'mono/vendor/a/b/c/d/sub/x/y/z/leaf'
		]);
	});

	test('counts a repo reached twice, or under overlapping roots, once', async () => {
		const days: Days = new Map();
		expect(await loadGit(days, SINCE, [fixture.root, join(fixture.root, 'mono')], ME)).toBe(5);
	});
});
