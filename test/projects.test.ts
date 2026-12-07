import { describe, expect, test } from 'bun:test';
import { activeSpans, inside } from '../src/projects';
import { machineReport } from './helpers/machine';

// The report's semantic layer on the hand-built machine in helpers/machine.ts.

const MINUTE = 60_000;
const report = machineReport();
const project = (name: string) => report.projects.find((entry) => entry.name === name);
const sessionRow = (id: string) =>
	report.projects.flatMap((entry) => entry.sessions).find((row) => row.session.id === id);

describe('projects', () => {
	test('a folder that holds repos and that a session ran in is one project, with the repos and gone folders in it', () => {
		const org = project('org');
		expect(org?.kind).toBe('umbrella');
		expect(org?.rows.map((row) => [row.name, row.isRepo, row.gone])).toEqual([
			['.', false, false],
			['api', true, false],
			['old', false, true],
			['web', true, false]
		]);
	});

	test('a repo nested in another belongs to the outer one', () => {
		expect(project('solo')?.kind).toBe('repo');
		expect(project('solo')?.rows.map((row) => row.name)).toEqual(['sub']);
		expect(project('sub')).toBeUndefined();
	});

	test('the home directory never groups the repos below it, and a session without a folder gets a project of its own', () => {
		expect(project('u')?.kind).toBe('folder');
		expect(project('u')?.rows.map((row) => row.name)).toEqual(['.']);
		expect(project('(no folder recorded)')?.totals.prompts).toBe(1);
	});

	test('projects come busiest first; sessions and commits outside the window are left out', () => {
		expect(report.projects.map((entry) => entry.name)).toEqual(['org', '(no folder recorded)', 'u', 'solo']);
		expect(sessionRow('too-old')).toBeUndefined();
		expect(project('solo')?.totals.commits).toBe(1);
	});

	test('rows count sessions, prompts, tokens, commits, AI commits, lines and issues', () => {
		const api = project('org')?.rows.find((row) => row.name === 'api');
		expect(api).toMatchObject({
			sessions: 1,
			prompts: 3,
			tokens: 300,
			commits: 4,
			aiCommits: 1,
			inSession: 2,
			added: 10,
			removed: 2
		});
		expect([...(api?.issues ?? [])]).toEqual(['#3']);
		expect([...(api?.branches ?? [])]).toEqual(['main']);
	});
});

describe('commit → session links', () => {
	test('of two active sessions that cover the repo, the one in the deeper folder wins', () => {
		expect(sessionRow('in-api')?.commits.map((entry) => entry.hash)).toContain('c1');
	});

	test('a session in a folder that holds the repo gets its commits', () => {
		expect(sessionRow('in-org')?.commits.map((entry) => entry.hash)).toEqual(['c2']);
	});

	test('a commit within 30 minutes after a stretch of activity is linked, a resumed session claims nothing in between', () => {
		expect(sessionRow('in-api')?.commits.map((entry) => entry.hash)).toEqual(['c1', 'c4']);
	});

	test('a session in the home directory links no commits', () => {
		expect(sessionRow('at-home')?.commits).toEqual([]);
	});

	test('totals add up the projects', () => {
		expect(report.totals).toMatchObject({ sessions: 5, prompts: 12, commits: 6, aiCommits: 2, inSession: 3 });
		// #3 in api and #3 in sub are different issues; acme/x#4 is qualified.
		expect(report.issues).toBe(3);
	});
});

describe('models', () => {
	test('lists each model once per tool, most tokens first', () => {
		expect(report.models).toEqual([
			{ model: 'm1', tool: 'claude', sessions: 1, tokens: 500 },
			{ model: 'm2', tool: 'claude', sessions: 1, tokens: 300 }
		]);
	});
});

describe('activeSpans', () => {
	test('splits record times wherever 30 minutes pass without one', () => {
		const times = [65, 0, 10, 20, 60].map((minutes) => minutes * MINUTE);
		expect(activeSpans(times)).toEqual([
			[0, 20 * MINUTE],
			[60 * MINUTE, 65 * MINUTE]
		]);
		expect(activeSpans([])).toEqual([]);
	});
});

describe('inside', () => {
	test('matches a path and the paths below it, not its siblings', () => {
		expect(inside('/a/b', '/a/b')).toBe(true);
		expect(inside('/a/b/c', '/a/b')).toBe(true);
		expect(inside('/a/bc', '/a/b')).toBe(false);
	});
});
