import { describe, expect, test } from 'bun:test';
import { buildReference } from '../src/reference';
import { PARAMS } from '../src/rules/params';
import { RULES } from '../src/rules/registry';

// reference.json is what the docs site renders: every rule with its statement filled in, every
// parameter, list and contract, as plain JSON that survives a round trip unchanged.

const reference = buildReference('9.9.9', 'abc1234');

describe('buildReference', () => {
	test('names its version and commit', () => {
		expect(reference.version).toBe('9.9.9');
		expect(reference.commit).toBe('abc1234');
	});

	test('every rule, rendered with the defaults and no placeholder left', () => {
		expect(reference.rules.map((rule) => rule.id)).toEqual(RULES.map((rule) => rule.id));
		for (const rule of reference.rules) expect(rule.rendered).not.toMatch(/\{\w+\}/);
		const linking = reference.rules.find((rule) => rule.id === 'commit.session');
		expect(linking?.rendered).toContain(`up to ${PARAMS.graceMinutes.value} minutes after`);
	});

	test('the parameters, lists, issue patterns, both sources, the ledger and git', () => {
		expect(Object.keys(reference.params)).toEqual(Object.keys(PARAMS));
		expect(reference.lists.skipDirs.items).toContain('node_modules');
		expect(reference.issuePatterns.bare).toEqual({ source: String.raw`(?<![\w/])(?:#|GH-)(\d+)\b`, flags: 'gi' });
		expect(reference.sources.map((source) => source.source)).toEqual(['claude', 'codex']);
		expect(reference.codexLedger.kind).toBe('import ledger');
		expect(reference.git.log.fields.map((field) => field.placeholder)).toEqual(['%H', '%aI', '%B']);
	});

	test('is plain JSON: a round trip changes nothing', () => {
		expect(JSON.parse(JSON.stringify(reference))).toEqual(reference);
	});
});
