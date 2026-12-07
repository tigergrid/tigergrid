import { describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import { day } from '../src/days';
import { CSV_COLUMNS, csvText } from '../src/report';

// bun test runs in UTC unless TZ is set, so local day keys equal UTC dates here.
const TODAY = new Date(2026, 8, 12);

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
	const lines = csvText(sample(), '2026-09-08', TODAY).split('\n');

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

	test('widens the range rather than drop a day outside it', () => {
		const days = sample();
		day(days, '2026-09-14').commits = 1;
		const rows = csvText(days, '2026-09-10', TODAY).trim().split('\n').slice(1);
		expect(rows[0]).toStartWith('2026-09-09,');
		expect(rows.at(-1)).toBe('2026-09-14,0,0,0,0,0,0,1,0');
		expect(rows).toHaveLength(6);
	});

	test('with no activity at all, is still one zero row per day', () => {
		expect(csvText(new Map(), '2026-09-11', TODAY)).toBe(
			`${CSV_COLUMNS.join(',')}\n2026-09-11,0,0,0,0,0,0,0,0\n2026-09-12,0,0,0,0,0,0,0,0\n`
		);
	});
});
