import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Days } from '../types/days';
import { emptyActivity, issueRefs } from '../src/activity';
import { loadClaude } from '../src/sources/claude';
import { loadCodex } from '../src/sources/codex';
import { gitSince, lineStats, loadGit } from '../src/sources/git';
import { buildGitFixture } from './helpers/git-fixture';

// The session and commit records the loaders keep for the Markdown report, from the fixtures
// described in test/fixtures/README.md.

const SINCE = '2026-09-01';

const claude = emptyActivity();
await loadClaude(new Map(), SINCE, 'test/fixtures/claude', claude);
const codex = emptyActivity();
await loadCodex(new Map(), SINCE, 'test/fixtures/codex', codex);
const git = buildGitFixture();
afterAll(git.cleanup);
const days: Days = new Map();
const scanned = emptyActivity();
await loadGit(days, SINCE, [git.root], ['dev@acme.test'], scanned);

describe('Claude sessions', () => {
	const activity = claude;
	const api = activity.sessions.get('claude:claude-api-1');
	const web = activity.sessions.get('claude:claude-web-1');

	test('keeps each session with its folder, branch, and per-day prompts and tokens', () => {
		expect(api?.folder).toBe('/Users/dev/acme/api');
		expect([...(api?.branches ?? [])]).toEqual(['main']);
		expect(api?.days.get('2026-09-08')).toMatchObject({ prompts: 2, tokens: 1400 });
		expect(api?.days.get('2026-09-09')).toMatchObject({ prompts: 1 });
		expect(api?.days.get('2026-09-08')?.models.get('claude-opus-5-5')).toBe(1400);
	});

	test('folds sub-agent files into the session that started them', () => {
		expect(web?.days.get('2026-09-09')).toMatchObject({ prompts: 1, tokens: 700 });
		expect(activity.sessions.size).toBe(2);
	});

	test('records first and last times, and every record time, from since on', () => {
		expect(web?.first).toBe('2026-09-09T14:00:00Z');
		expect(web?.last).toBe('2026-09-09T14:00:10Z');
		expect(api?.first.startsWith('2026-09-08')).toBe(true);
		expect(api?.times.length).toBeGreaterThan(3);
	});
});

describe('Codex sessions', () => {
	const activity = codex;
	const native = activity.sessions.get('codex:codex-native-1');

	test("adds a sub-agent thread's tokens to the session that started it", () => {
		expect(native?.days.get('2026-09-10')).toMatchObject({ prompts: 1, tokens: 1150 });
		// The sub-agent's file names no model, so its 300 tokens count under none.
		expect(native?.days.get('2026-09-10')?.models.get('gpt-5.5')).toBe(850);
		expect(native?.days.get('2026-09-11')).toMatchObject({ prompts: 1, tokens: 10 });
		expect(native?.folder).toBe('/Users/dev/acme/api');
	});

	test('keeps no session for the sub-agent or the imported thread', () => {
		expect([...activity.sessions.keys()].sort()).toEqual(['codex:codex-legacy-1', 'codex:codex-native-1']);
	});
});

describe('commits', () => {
	const activity = scanned;

	test('keeps each commit once, under the first repo in path order, with subject and AI flag', () => {
		expect(activity.commits).toHaveLength(4);
		const pagination = activity.commits.find((commit) => commit.subject === 'Add pagination');
		expect(pagination).toMatchObject({ repo: join(git.root, 'acme/api'), day: '2026-09-08', ai: true });
		expect(activity.commits.find((commit) => commit.subject === 'Fix typo in README')?.ai).toBe(false);
	});

	test('records the repos, roots and authors of the scan', () => {
		expect(activity.repos).toEqual(['acme/api', 'acme/web', 'forks/api-clone'].map((path) => join(git.root, path)));
		expect(activity.roots).toEqual([git.root]);
		expect(activity.authors).toEqual(['dev@acme.test']);
	});

	test('counts the same commits as the per-day totals', () => {
		const total = [...days.values()].reduce((sum, day) => sum + day.commits, 0);
		expect(activity.commits).toHaveLength(total);
	});
});

describe('lineStats', () => {
	const repo = mkdtempSync(join(tmpdir(), 'tigergrid-lines-'));
	afterAll(() => rmSync(repo, { recursive: true, force: true }));
	const env = {
		...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
		GIT_CONFIG_GLOBAL: '/dev/null',
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_AUTHOR_NAME: 'dev',
		GIT_AUTHOR_EMAIL: 'dev@acme.test',
		GIT_COMMITTER_NAME: 'dev',
		GIT_COMMITTER_EMAIL: 'dev@acme.test'
	};
	/** Run git in the test repo. Called by: the lineStats tests. Calls: Bun.spawnSync. */
	const run = (...args: string[]) =>
		Bun.spawnSync(['git', ...args], { cwd: repo, env })
			.stdout.toString()
			.trim();

	test('reads lines added and removed per commit; empty commits get no entry', async () => {
		run('init', '-q', '-b', 'main');
		writeFileSync(join(repo, 'notes.txt'), 'one\ntwo\nthree\n');
		run('add', '.');
		run('commit', '-q', '-m', 'Add notes');
		const added = run('rev-parse', 'HEAD');
		writeFileSync(join(repo, 'notes.txt'), 'one\n2\n');
		run('commit', '-q', '-am', 'Edit notes');
		const edited = run('rev-parse', 'HEAD');
		run('commit', '-q', '--allow-empty', '-m', 'Nothing');
		const empty = run('rev-parse', 'HEAD');

		const stats = await lineStats([repo], '1970-01-01', ['dev@acme.test']);
		expect(stats.get(added)).toEqual({ added: 3, removed: 0 });
		expect(stats.get(edited)).toEqual({ added: 1, removed: 2 });
		expect(stats.has(empty)).toBe(false);
	});
});

describe('gitSince', () => {
	test('gives git the day before, since git reads a date as that day at the current time of day', () => {
		expect(gitSince('2026-09-01')).toEqual(['--since=2026-08-31']);
		expect(gitSince('2026-01-01')).toEqual(['--since=2025-12-31']);
		expect(gitSince('2026-03-30')).toEqual(['--since=2026-03-29']);
	});

	test('passes no --since for all history, which git can read as a moment before the epoch', () => {
		expect(gitSince('1970-01-01')).toEqual([]);
	});
});

describe('issueRefs', () => {
	test('reads bare, GH- and repo-qualified references and issue URLs, once each, in order', () => {
		expect(issueRefs('Fix #12 and GH-13, see #12 again')).toEqual(['#12', '#13']);
		expect(issueRefs('Closes acme/api#7')).toEqual(['acme/api#7']);
		expect(issueRefs('See https://github.com/acme/web/issues/9 for details')).toEqual(['acme/web#9']);
	});

	test('ignores numbers that are not references', () => {
		expect(issueRefs('UTF-8, SHA-256, a#1, path/to#2x, #0 and issue 12')).toEqual([]);
		expect(issueRefs('')).toEqual([]);
	});
});
