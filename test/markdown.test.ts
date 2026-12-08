import { describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import type { ReportMeta } from '../types/report';
import { day } from '../src/days';
import { cell, markdownReport, table } from '../src/markdown';
import { HOME, machineReport } from './helpers/machine';

// The Markdown report for the hand-built machine in helpers/machine.ts, with per-day totals
// that match its sessions and commits.

const days: Days = new Map();
const monday = day(days, '2026-09-08');
monday.prompts.claude = 9;
monday.tokens.claude = 800;
for (const id of ['in-org', 'in-api', 'at-home']) monday.sessions.claude.add(id);
monday.commits = 4;
monday.aiCommits = 1;
const tuesday = day(days, '2026-09-09');
tuesday.prompts.codex = 2;
tuesday.prompts.claude = 1;
tuesday.sessions.codex.add('in-old');
tuesday.sessions.claude.add('nowhere');
tuesday.commits = 1;
const wednesday = day(days, '2026-09-10');
wednesday.commits = 1;
wednesday.aiCommits = 1;

const META: ReportMeta = {
	generated: new Date(2026, 8, 12, 18, 30),
	version: '9.9.9',
	home: HOME,
	claudeFiles: 3,
	codexFiles: 2,
	repos: 4,
	withGit: true,
	claudeDirs: [`${HOME}/.claude/projects`, '/mnt/data/.claude/projects'],
	codexDirs: [`${HOME}/.codex`],
	gitRoots: [HOME],
	image: { file: 'my report.svg', alt: '12 prompts' }
};
const text = markdownReport(days, machineReport(), META);
const withoutGit = markdownReport(days, machineReport(), { ...META, withGit: false, image: undefined });

describe('header', () => {
	test('names the window, the version, the graph and what was scanned', () => {
		expect(text).toStartWith('# TigerGrid report\n');
		expect(text).toContain('**2026-09-01 – 2026-09-12** · 2 weeks · generated 2026-09-12 18:30 by tigergrid 9.9.9');
		expect(text).toContain('![12 prompts](my%20report.svg)');
		expect(text).toContain('| Claude Code | 3 transcripts in `~/.claude/projects`, `/mnt/data/.claude/projects`');
		expect(text).toContain('4 repos under `~` · authors: `git config user.email`');
	});

	test('lists given authors instead of the default', () => {
		const given = markdownReport(days, machineReport(), { ...META, authors: ['me@x.test', 'Me'] });
		expect(given).toContain('authors: `me@x.test`, `Me`');
	});
});

describe('summary', () => {
	test('agents per tool, from the per-day totals', () => {
		expect(text).toMatch(/\| Sessions +\| +4 \| +1 \| +5 \|/);
		expect(text).toMatch(/\| Prompts +\| +10 \| +2 \| +12 \|/);
	});

	test('git totals, with the share made during a session and the lines', () => {
		expect(text).toMatch(/\| AI co-authored +\| +2 \(33 %\) \|/);
		expect(text).toMatch(/\| Made during a session +\| +3 \(50 %\) \|/);
		expect(text).toMatch(/\| Lines +\| +\+10 −2 \|/);
		expect(text).toMatch(/\| Issues referenced +\| +3 \|/);
	});

	test('active days and streaks count days with a prompt or a commit', () => {
		expect(text).toMatch(/\| Active days +\| +3 of 12 \|/);
		expect(text).toMatch(/\| Longest streak +\| +3 days \(2026-09-08 – 2026-09-10\) \|/);
		expect(text).toMatch(/\| Busiest day +\| +2026-09-08 · 9 prompts \|/);
	});
});

describe('month by month', () => {
	test("one row per month, with a bar per week of the month's prompts", () => {
		expect(text).toMatch(/\| 2026-09 \| ·█ +\| +5 \| +12 \| +800 \| +6 \| +2 \|/);
	});
});

describe('projects', () => {
	test('an overview line per project, busiest first', () => {
		const overview = text.slice(text.indexOf('## Projects'), text.indexOf('### '));
		expect(overview.indexOf('| org')).toBeLessThan(overview.indexOf('| solo'));
		expect(overview).toMatch(/\| org +\| +2 \| +3 \| +10 \|/);
	});

	test('a section per project: where it is, its repos and folders, models and issues', () => {
		expect(text).toContain('### org\n\n`~/dev/org` · a folder holding 2 repos');
		expect(text).toMatch(/\| \*the folder itself\* +\| +1 \| +5 \|/);
		expect(text).toMatch(/\| api +\| +1 \| +3 \| +300 \| +4 \| +1 \| +2 \| \+10 −2 +\| `main` +\|/);
		expect(text).toContain('| old (gone)');
		expect(text).toContain('Gone folders are named in transcripts but are no longer on disk');
		expect(text).toContain('**Models** (by tokens): `m1` 63 % · `m2` 38 %');
		expect(text).toContain('**Issues referenced**: api #3');
		expect(text).toContain('### solo\n\n`~/dev/solo` · a repo with 1 more inside it');
	});

	test('the busiest sessions, and the commits made during them, share short session ids', () => {
		expect(text).toMatch(
			/\| `in-api` +\| 2026-09-08 \| \d\d:\d\d–\d\d:\d\d +\| Claude \| `m2` +\| +3 \| +300 \| `main` +\| +2 \|/
		);
		expect(text).toMatch(/\| `in-api` +\| api +\| `c4` +\| commit c4 +\|/);
		expect(text).toMatch(/\| `in-org` +\| web +\| `c2` +\|/);
	});

	test('sessions without a model show a dash; a single record shows one time', () => {
		expect(text).toMatch(/\| `in-old` +\| 2026-09-08 \| \d\d:\d\d +\| Codex +\| – +\|/);
	});
});

describe('the rest', () => {
	test('models over the window, and the linking rules', () => {
		expect(text).toMatch(/\| `m1` +\| Claude \| +1 \| +500 \| +63 % \|/);
		expect(text).toContain('## How this report links things');
		expect(text).toContain('It doesn’t estimate time or effort.');
	});

	test('never prints a missing value', () => {
		expect(text).not.toMatch(/undefined|NaN|null/);
		expect(withoutGit).not.toMatch(/undefined|NaN|null/);
	});

	test('without git: no git table or columns, and the scan says so', () => {
		expect(withoutGit).toContain('| Git         | skipped (--no-git)');
		expect(withoutGit).not.toContain('Made during a session');
		expect(withoutGit).not.toContain('| Commits');
		expect(withoutGit).not.toContain('![');
	});
});

describe('cell', () => {
	test('escapes what would break a table or become markup', () => {
		expect(cell('a|b *c* `d` [e] <f> \\g')).toBe('a\\|b \\*c\\* \\`d\\` \\[e\\] \\<f> \\\\g');
		expect(cell('_x_ flows_private')).toBe('\\_x\\_ flows_private');
		expect(cell('two\n  lines')).toBe('two lines');
		expect(cell('#12 -> done')).toBe('#12 -> done');
	});
});

describe('table', () => {
	test('pads columns, right-aligning the numeric ones', () => {
		expect(
			table(
				['Name', 'Count'],
				[false, true],
				[
					['api', '12'],
					['a', '3']
				]
			)
		).toBe(['| Name | Count |', '| ---- | ----: |', '| api  |    12 |', '| a    |     3 |'].join('\n'));
	});
});
