import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Days } from '../types/days';
import type { ReportMeta } from '../types/report';
import { markdownReport } from '../src/markdown';
import { aiMarkers, LISTS } from '../src/rules/dictionaries';
import { DEFAULT_PARAMS, PARAMS, paramNames, resolveParams } from '../src/rules/params';
import { placeholders, renderStatement, RULES } from '../src/rules/registry';
import { HOME, machineReport } from './helpers/machine';

// The registry stays true: every rule is implemented somewhere in src/ and printed by the report,
// every parameter and list is named by a rule, and a statement names exactly what it declares.

/** Every .ts and .tsx file under `dir`, recursively. */
function sources(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.filter((file) => /\.tsx?$/.test(file))
		.map((file) => join(dir, file));
}

/** The rule ids each `Implements rule: a, b` line in src/ names. */
const implemented = sources('src').flatMap((file) =>
	[...readFileSync(file, 'utf8').matchAll(/Implements rule: ([\w.\-, ]+)/g)].flatMap((match) =>
		(match[1] ?? '').split(',').map((id) => id.trim())
	)
);

const META: ReportMeta = {
	generated: new Date(2026, 8, 12, 18, 30),
	version: '9.9.9',
	home: HOME,
	claudeFiles: 1,
	codexFiles: 1,
	repos: 1,
	withGit: true,
	claudeDirs: [],
	codexDirs: [],
	gitRoots: [HOME]
};
const days: Days = new Map();

describe('the registry', () => {
	test('rule ids are unique', () => {
		const ids = RULES.map((rule) => rule.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test('every rule is implemented in src/, and every implementation names a registered rule', () => {
		const ids: string[] = RULES.map((rule) => rule.id);
		expect(ids.filter((id) => !implemented.includes(id))).toEqual([]);
		expect(implemented.filter((id) => !ids.includes(id))).toEqual([]);
	});

	test('a statement names exactly the parameters and lists the rule declares', () => {
		for (const rule of RULES) expect([...placeholders(rule.statement)].sort()).toEqual([...rule.uses].sort());
	});

	test('every parameter and every list is used by some rule', () => {
		const used = new Set(RULES.flatMap((rule) => rule.uses));
		expect(paramNames().filter((name) => !used.has(name))).toEqual([]);
		expect(Object.keys(LISTS).filter((name) => !used.has(name as never))).toEqual([]);
	});

	test('every parameter says what it decides and where its default comes from', () => {
		for (const name of paramNames()) {
			const spec = PARAMS[name];
			expect(spec.meaning.length).toBeGreaterThan(10);
			expect(spec.provenance.length).toBeGreaterThan(10);
			expect(spec.value).toBeGreaterThanOrEqual(spec.min);
		}
	});
});

describe('params', () => {
	test('the defaults, with overrides on top', () => {
		expect(DEFAULT_PARAMS).toEqual({
			gapMinutes: 30,
			graceMinutes: 30,
			repoScanDepth: 4,
			shortIdLength: 8,
			suggestMinSessions: 2,
			suggestMinCommits: 5,
			suggestJoinPercent: 33
		});
		expect(resolveParams({ gapMinutes: 45 })).toEqual({ ...DEFAULT_PARAMS, gapMinutes: 45 });
		expect(resolveParams()).toEqual({ ...DEFAULT_PARAMS });
	});
});

describe('rendering', () => {
	test('fills parameters with their values and lists with their items', () => {
		const linking = RULES.find((rule) => rule.id === 'commit.session');
		const ai = RULES.find((rule) => rule.id === 'commit.ai');
		if (!linking || !ai) throw new Error('rule missing');
		const text = renderStatement(linking, resolveParams({ gapMinutes: 45, graceMinutes: 10 }));
		expect(text).toContain('or up to 10 minutes after');
		expect(text).toContain('unless 45 minutes pass without one');
		expect(renderStatement(ai, DEFAULT_PARAMS)).toContain('naming `claude`, `anthropic`,');
		expect(renderStatement(ai, DEFAULT_PARAMS)).toContain('`codex` or `cursor`.');
	});

	test('the report prints every rule of its own and the parameters it was made with', () => {
		const text = markdownReport(days, machineReport(), { ...META, params: resolveParams({ gapMinutes: 45 }) });
		for (const rule of RULES.filter((entry) => !entry.command)) expect(text).toContain(`- **${rule.title}**: `);
		expect(text).not.toContain('Suggested products');
		expect(text).not.toContain('suggestJoinPercent');
		expect(text).toContain('unless 45 minutes pass without one');
		expect(text).toContain('`gapMinutes` 45 minutes (settings file; default 30) · `graceMinutes` 30 minutes ·');
		expect(text).not.toMatch(/\{\w+\}/);
	});
});

describe('aiMarkers', () => {
	test('matches agent trailers and footers, not people or prose', () => {
		const markers = aiMarkers();
		expect(markers.test('Fix\n\nCo-Authored-By: Claude Opus <noreply@anthropic.com>')).toBe(true);
		expect(markers.test('Fix\n\n🤖 Generated with [Claude Code](https://claude.com)')).toBe(true);
		expect(markers.test('Fix\n\nCo-authored-by: Jane Doe <jane@example.com>')).toBe(false);
		expect(markers.test('Talked to claude about it')).toBe(false);
	});
});
