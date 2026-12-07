import { describe, expect, test } from 'bun:test';
import type { Days } from '../types/days';
import { day } from '../src/days';
import { buildView, jsonRows, sliceView } from '../src/report';

/** Prompts on the given days, Claude only. */
function promptDays(counts: Record<string, number>): Days {
	const days: Days = new Map();
	for (const [key, prompts] of Object.entries(counts)) day(days, key).prompts.claude = prompts;
	return days;
}

describe('sliceView', () => {
	const days = promptDays({ '2026-08-17': 9, '2026-09-01': 1, '2026-09-08': 3 });
	const view = buildView(days, ['prompts', 'commits'], 'all', 4);
	const slice = sliceView(view, 1, 2);

	test('cuts the same weeks out of every grid and names their first and last day', () => {
		for (const [, grid] of slice.grids) {
			expect(grid.weeks).toHaveLength(2);
			expect(grid.start).toBe(view.grids[0]![1].weeks[1]![0]!.key);
			expect(grid.end).toBe(view.grids[0]![1].weeks[2]![6]!.key);
		}
	});

	test("keeps levels and the whole window's summaries", () => {
		const full = view.grids[0]![1].weeks.slice(1, 3);
		expect(slice.grids[0]![1].weeks).toEqual(full);
		expect(slice.summaries).toBe(view.summaries);
	});

	test('a slice that reaches today ends today, not on the Saturday after', () => {
		const last = sliceView(view, 2, 2).grids[0]![1];
		expect(last.end).toBe(view.grids[0]![1].end);
	});
});

describe('jsonRows', () => {
	test('lists the active days from since to until, sorted, leaving out the rest of history', () => {
		const days = promptDays({ '2026-09-09': 2, '2025-01-01': 5, '2026-09-08': 1, '2026-09-20': 4 });
		expect(jsonRows(days, '2026-09-01', '2026-09-12').map((row) => row.date)).toEqual(['2026-09-08', '2026-09-09']);
		expect(jsonRows(days, '2000-01-01', '2026-12-31')).toHaveLength(4);
	});
});
