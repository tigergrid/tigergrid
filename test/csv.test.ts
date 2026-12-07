import { describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import { day } from '../src/days';
import { CSV_COLUMNS, csvText } from '../src/report';

/** Two active days: Claude and git on the 9th, Codex on the 11th. */
function sample(): Days {
	const days: Days = new Map();
	const ninth = day(days, '2026-09-09');
	ninth.sessions.claude.add('a').add('b');
	ninth.prompts.claude = 3;
	ninth.tokens.claude = 750;
	ninth.commits = 2;
	ninth.aiCommits = 1;
	ninth.projects.set('acme/api', 3);
	const eleventh = day(days, '2026-09-11');
	eleventh.sessions.codex.add('c');
	eleventh.prompts.codex = 1;
	eleventh.tokens.codex = 1200;
	return days;
}

describe('csvText', () => {
	const lines = csvText(sample(), '2026-09-08', '2026-09-12').split('\n');

	test('starts with the header and ends with a newline', () => {
		expect(lines[0]).toBe(CSV_COLUMNS.join(','));
		expect(lines.at(-1)).toBe('');
	});

	test('has a row for every day from since to today, zeros on quiet days', () => {
		expect(lines.slice(1, -1)).toEqual([
			'2026-09-08,0,0,0,0,0,0,0,0',
			'2026-09-09,2,0,3,0,750,0,2,1',
			'2026-09-10,0,0,0,0,0,0,0,0',
			'2026-09-11,0,1,0,1,0,1200,0,0',
			'2026-09-12,0,0,0,0,0,0,0,0'
		]);
	});

	test('covers only the window: days before since and after until are left out', () => {
		const days = sample();
		day(days, '2026-09-14').commits = 1;
		const rows = csvText(days, '2026-09-10', '2026-09-12').trim().split('\n').slice(1);
		expect(rows.map((row) => row.slice(0, 10))).toEqual(['2026-09-10', '2026-09-11', '2026-09-12']);
	});

	test('with no activity at all, is still one zero row per day', () => {
		expect(csvText(new Map(), '2026-09-11', '2026-09-12')).toBe(
			`${CSV_COLUMNS.join(',')}\n2026-09-11,0,0,0,0,0,0,0,0\n2026-09-12,0,0,0,0,0,0,0,0\n`
		);
	});
});
