import { describe, expect, test } from 'bun:test';
import { DEFAULT_PARAMS } from '../src/rules/params';
import { suggestionReport } from '../src/suggest-report';
import type { Suggestion } from '../types/suggest';

// The Markdown report written next to the --suggest draft: overview, a section per product,
// what wasn't suggested (with a container's unclaimed folders) and the rule with its parameters.

const evidence = {
	sessions: 3,
	prompts: 12,
	tokens: 1_234_567,
	writes: 2,
	commits: 4,
	repos: [
		{ path: '~/code/acme/flows', sessions: 2, writes: 1, commits: 4 },
		{ path: '~/code/acme/org/02.TigerFlows', sessions: 1, writes: 1, commits: 0 }
	],
	titles: ['Flows DB migration', 'Roadmap review'],
	terms: ['migration'],
	named: '“Flows” in titles and prompts (weight 6)',
	merged: []
};
const draft: Suggestion = {
	note: 'a draft',
	since: '2026-11-01',
	until: '2026-12-31',
	sort: 'sessions',
	clients: [{ name: 'acme' }],
	products: [
		{ name: 'Flows', client: 'acme', aliases: ['flows', '02.TigerFlows'], paths: ['~/code/acme/flows/**'], evidence },
		{
			name: 'Side | project',
			aliases: [],
			paths: ['~/code/side/**'],
			evidence: {
				...evidence,
				sessions: 0,
				prompts: 0,
				tokens: 0,
				writes: 0,
				commits: 7,
				repos: [],
				titles: [],
				terms: []
			}
		}
	],
	minor: [
		{
			name: 'acme org',
			paths: ['~/code/acme/org/**'],
			sessions: 2,
			commits: 0,
			why: 'a container: files in its product folders count for those products; the rest stays with the client',
			unclaimed: [{ folder: 'Strategy_26/03.Widgets', writes: 1 }]
		}
	]
};
const report = suggestionReport(draft, {
	generated: new Date(2026, 11, 10, 9, 30),
	version: '9.9.9',
	params: { ...DEFAULT_PARAMS, suggestMinSessions: 3 }
});

describe('suggestionReport', () => {
	test('a header with the window, then an overview row per product linking to its section', () => {
		expect(report).toStartWith(
			'# TigerGrid product suggestions\n\n**2026-11-01 – 2026-12-31** · generated 2026-12-10 by tigergrid 9.9.9'
		);
		expect(report).toContain('2 products for 1 client, 1 group not suggested');
		expect(report).toContain('**All counts cover this window only** (9 weeks; `-w` widens it)');
		expect(report).toContain('| Sessions ↓ |');
		expect(report).toContain('Sorted by sessions, busiest first');
		expect(report).toContain('| Tokens |');
		expect(report).not.toContain('in window');
		expect(report).toMatch(/\| +1 \| \[Flows\]\(#1-flows\) +\| acme +\| +3 \| +12 \| +1\.2M \| +2 \| +4 \| +1 \|/);
		// A pipe in a name is escaped, and a product without a client shows a dash.
		expect(report).toMatch(/\| +2 \| \[Side \\\| project\]\(#2-side--project\) +\| – +\|/);
		expect(report).toContain('### 2. Side \\| project');
		expect(report).toContain('**Clients:** `acme` (1 product)');
	});

	test('a product section has its naming, aliases, paths with evidence, titles and words', () => {
		expect(report).toContain('### 1. Flows');
		expect(report).toContain('3 sessions, 12 prompts, 1.2M fresh tokens, 2 files written, 4 commits.');
		expect(report).toContain('**Aliases:** `flows`, `02.TigerFlows`');
		expect(report).toMatch(/\| `~\/code\/acme\/org\/02\.TigerFlows` +\| +1 \| +1 \| +0 \|/);
		expect(report).toContain('- Roadmap review');
		expect(report).toContain('**Distinctive words:** `migration`');
		expect(report).toContain('**Client:** none');
		// No paths with evidence, no empty table.
		expect(report).not.toContain('| Path | Sessions |');
	});

	test('what was not suggested, with a container’s unclaimed folders', () => {
		expect(report).toContain('## Not suggested');
		expect(report).toContain('### Unclaimed folders in acme org');
		expect(report).toMatch(/\| `Strategy_26\/03\.Widgets` +\| +1 \|/);
	});

	test('the rule, and parameters changed in the settings file with their defaults', () => {
		expect(report).toContain('- **Suggested products**: ');
		expect(report).toContain('`suggestMinSessions` 3 sessions (settings file; default 2)');
		expect(report).toContain('`suggestMinCommits` 5 commits · `suggestJoinPercent` 33 percent.');
		expect(report).toEndWith('so read it before you share it.\n');
	});
});
