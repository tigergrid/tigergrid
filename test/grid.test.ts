import { describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import { day } from '../src/days';
import { buildGrid, fmt, gridStart, monthLabels, PALETTES, summarize, value, windowEnd } from '../src/grid';

// Grid week: Sun 2026-09-06 .. Sat 2026-09-12, as on GitHub. "Today" is Saturday 2026-09-12.
const TODAY = new Date(2026, 8, 12);

/** Build a Days map from `{ "YYYY-MM-DD": promptCount }`, all as Claude prompts. */
function promptDays(counts: Record<string, number>): Days {
	const days: Days = new Map();
	for (const [key, count] of Object.entries(counts)) day(days, key).prompts.claude = count;
	return days;
}

// Same per-day prompt totals the Claude + Codex fixtures produce together.
const FIXTURE_PROMPTS = { '2026-09-08': 2, '2026-09-09': 2, '2026-09-10': 1, '2026-09-11': 1, '2026-09-12': 1 };

describe('value', () => {
	const aggregate = day(new Map(), '2026-09-09');
	aggregate.prompts = { claude: 2, codex: 3 };
	aggregate.tokens = { claude: 100, codex: 50 };
	aggregate.sessions = { claude: new Set(['a', 'b']), codex: new Set(['c']) };
	aggregate.commits = 4;
	aggregate.aiCommits = 1;

	test('sums agent metrics over the selected tools', () => {
		expect(value(aggregate, 'prompts', 'all')).toBe(5);
		expect(value(aggregate, 'prompts', 'claude')).toBe(2);
		expect(value(aggregate, 'tokens', 'codex')).toBe(50);
		expect(value(aggregate, 'sessions', 'all')).toBe(3);
	});

	test('git metrics ignore the tool filter', () => {
		expect(value(aggregate, 'commits', 'claude')).toBe(4);
		expect(value(aggregate, 'ai', 'codex')).toBe(1);
	});

	test('a day without data is 0', () => {
		expect(value(undefined, 'tokens', 'all')).toBe(0);
	});
});

describe('gridStart', () => {
	test('starts on the Sunday `weeks - 1` weeks before the current week', () => {
		expect(gridStart(1, TODAY)).toEqual(new Date(2026, 8, 6));
		expect(gridStart(2, TODAY)).toEqual(new Date(2026, 7, 30));
	});

	test('a Sunday starts a new week', () => {
		expect(gridStart(1, new Date(2026, 8, 13))).toEqual(new Date(2026, 8, 13));
	});
});

describe('windowEnd', () => {
	test('is today unmoved, else the Saturday ending the week that many weeks back', () => {
		expect(windowEnd(0, TODAY)).toEqual(TODAY);
		const wednesday = new Date(2026, 8, 9);
		expect(windowEnd(1, wednesday)).toEqual(new Date(2026, 8, 5));
		expect(windowEnd(4, wednesday)).toEqual(new Date(2026, 7, 15));
	});

	test('a moved window is whole weeks, with no future days', () => {
		const grid = buildGrid(new Map(), 'prompts', 'all', 3, windowEnd(2, new Date(2026, 8, 9)));
		expect(grid.start).toBe('2026-08-09');
		expect(grid.end).toBe('2026-08-29');
		expect(grid.weeks.flat().some((cell) => cell.future)).toBe(false);
	});
});

describe('buildGrid', () => {
	const grid = buildGrid(promptDays(FIXTURE_PROMPTS), 'prompts', 'all', 2, TODAY);

	test('has one column per week, Sunday to Saturday', () => {
		expect(grid.weeks).toHaveLength(2);
		expect(grid.weeks.map((col) => col.map((cell) => cell.key))).toEqual([
			['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'],
			['2026-09-06', '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12']
		]);
		expect(grid.start).toBe('2026-08-30');
		expect(grid.end).toBe('2026-09-12');
	});

	test('marks days after today as future', () => {
		expect(grid.weeks[1]!.some((cell) => cell.future)).toBe(false); // Saturday ends the week
		const thursday = buildGrid(promptDays(FIXTURE_PROMPTS), 'prompts', 'all', 1, new Date(2026, 8, 10));
		expect(thursday.weeks[0]!.filter((cell) => cell.future).map((cell) => cell.key)).toEqual([
			'2026-09-11',
			'2026-09-12'
		]);
	});

	test('reads the metric into each cell', () => {
		expect(grid.weeks[1]!.map((cell) => cell.value)).toEqual([0, 0, 2, 2, 1, 1, 1]);
	});

	test('levels are quartiles over active days: [1,1,1,2,2] puts 1 at level 1 and 2 at level 3', () => {
		expect(grid.weeks[1]!.map((cell) => cell.level)).toEqual([0, 0, 3, 3, 1, 1, 1]);
	});

	test('levels rank against every day loaded, so a day keeps its level whatever the window', () => {
		// One quiet day this week, three busy ones in June, long before any of the windows below.
		const days = promptDays({ '2026-09-11': 2, '2026-06-01': 10, '2026-06-02': 10, '2026-06-03': 10 });
		const levelOn = (weeks: number) =>
			buildGrid(days, 'prompts', 'all', weeks, TODAY)
				.weeks.flat()
				.find((cell) => cell.key === '2026-09-11')!.level;
		// Ranked against the window alone it would be the busiest day there, level 4.
		expect(levelOn(1)).toBe(1);
		expect(levelOn(8)).toBe(1);
		expect(levelOn(20)).toBe(1);
	});

	test('a wide spread uses all four levels', () => {
		const spread = buildGrid(
			promptDays({
				'2026-09-07': 1,
				'2026-09-08': 2,
				'2026-09-09': 3,
				'2026-09-10': 4,
				'2026-09-11': 5,
				'2026-09-12': 100
			}),
			'prompts',
			'all',
			1,
			TODAY
		);
		// sorted [1,2,3,4,5,100] → q1 = 2, q2 = 4, q3 = 5
		expect(spread.weeks[0]!.map((cell) => cell.level)).toEqual([0, 1, 1, 2, 2, 3, 4]);
	});
});

describe('summarize', () => {
	test('totals, active days, streaks and busiest day for the fixture week', () => {
		const summary = summarize(buildGrid(promptDays(FIXTURE_PROMPTS), 'prompts', 'all', 2, TODAY));
		expect(summary).toMatchObject({ total: 7, activeDays: 5, totalDays: 14, currentStreak: 5, longestStreak: 5 });
		expect(summary.busiest?.key).toBe('2026-09-08'); // ties go to the earlier day
	});

	test("a quiet today doesn't break the current streak, a quiet yesterday does", () => {
		const quietToday = summarize(
			buildGrid(promptDays({ '2026-09-10': 1, '2026-09-11': 1 }), 'prompts', 'all', 1, TODAY)
		);
		expect(quietToday.currentStreak).toBe(2);
		const quietYesterday = summarize(buildGrid(promptDays({ '2026-09-10': 1 }), 'prompts', 'all', 1, TODAY));
		expect(quietYesterday.currentStreak).toBe(0);
	});

	test('an empty grid has no busiest day', () => {
		const summary = summarize(buildGrid(new Map(), 'prompts', 'all', 1, TODAY));
		expect(summary).toMatchObject({ total: 0, activeDays: 0, currentStreak: 0, longestStreak: 0, busiest: null });
	});
});

describe('fmt', () => {
	test('uses separators below 10k and compact units above', () => {
		expect(fmt(7)).toBe('7');
		expect(fmt(9999)).toBe('9,999');
		expect(fmt(25_000)).toBe('25.0k');
		expect(fmt(115_200_000)).toBe('115.2M');
		expect(fmt(1_300_000_000)).toBe('1.3B');
	});
});

describe('monthLabels', () => {
	test('labels the first column of each month', () => {
		const grid = buildGrid(new Map(), 'prompts', 'all', 6, TODAY);
		// Columns start Sun 08-02, 08-09, 08-16, 08-23, 08-30, 09-06: 08-30 is still August.
		expect([...monthLabels(grid)]).toEqual([
			[0, 'Aug'],
			[5, 'Sep']
		]);
	});
});

describe('PALETTES', () => {
	test('every metric has five valid hex colours per theme', () => {
		for (const { light, dark } of Object.values(PALETTES)) {
			for (const ramp of [light, dark]) {
				expect(ramp).toHaveLength(5);
				for (const cell of ramp) expect(cell).toMatch(/^#[0-9a-f]{6}$/);
			}
		}
	});
});
