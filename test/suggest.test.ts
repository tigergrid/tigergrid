import { describe, expect, test } from 'bun:test';
import type { Activity, Commit, Session } from '../types/activity';
import { emptyActivity } from '../src/activity';
import { DEFAULT_PARAMS } from '../src/rules/params';
import { patchedPaths } from '../src/sources/codex';
import { stemOf, suggestProducts } from '../src/suggest';

// --suggest drafts products from evidence (rule suggest.product). A small fictional machine: one
// client folder with two flows repos and an org repo (a container with numbered strategy folders),
// a second client with its own org repo, a TigerGrid folder holding grid and hq, a one-commit
// experiment, and a session in ~/Downloads.

const HOME = '/home/dev';
const CODE = `${HOME}/code`;
const DAY = '2026-12-01';

let ids = 0;
/** A session on DAY in `folder`, with its title, prompt words and written files. */
function session(folder: string, options: { title?: string; words?: string[]; writes?: string[] } = {}): Session {
	ids++;
	const terms = new Map<string, number>();
	for (const word of options.words ?? []) terms.set(word, (terms.get(word) ?? 0) + 1);
	return {
		id: `s${ids}`,
		tool: 'claude',
		folder,
		branches: new Set(),
		first: `${DAY}T09:00:00Z`,
		last: `${DAY}T10:00:00Z`,
		times: [],
		days: new Map([[DAY, { prompts: 3, tokens: 100, models: new Map() }]]),
		title: options.title,
		writes: new Map((options.writes ?? []).map((path) => [path, 1])),
		terms
	};
}

/** `count` commits in `repo` on DAY. */
const commits = (repo: string, count: number): Commit[] =>
	Array.from({ length: count }, (_, index) => ({
		hash: `${repo}-${index}`,
		repo,
		time: `${DAY}T09:30:00Z`,
		day: DAY,
		subject: 'work',
		ai: false,
		issues: []
	}));

function machine(): Activity {
	const activity = emptyActivity();
	activity.roots = [CODE];
	activity.repos = [
		`${CODE}/acme/flows`,
		`${CODE}/acme/flows-cloud`,
		`${CODE}/acme/org`,
		`${CODE}/globex/org`,
		`${CODE}/TigerGrid/grid`,
		`${CODE}/TigerGrid/hq`,
		`${CODE}/scratch`
	];
	const migration = session(`${CODE}/acme/flows`, {
		title: 'Flows DB migration',
		writes: [`${CODE}/acme/flows/src/db.ts`]
	});
	// It started before the window: that day's prompts and tokens don't count.
	migration.days.set('2026-10-15', { prompts: 50, tokens: 9999, models: new Map() });
	const sessions = [
		migration,
		session(`${CODE}/acme/flows-cloud`, { title: 'Deploy flows cloud', words: ['flows', 'deploy'] }),
		// One file goes to Flows; the other two name no product and stay with the container.
		session(`${CODE}/acme/org`, {
			title: 'Roadmap review',
			writes: [
				`${CODE}/acme/org/plan.md`,
				`${CODE}/acme/org/Strategy_26/02.TigerFlows/pricing.md`,
				`${CODE}/acme/org/Strategy_26/03.Widgets/idea.md`
			]
		}),
		session(`${CODE}/acme/org`, { title: 'Hiring plan' }),
		session(`${CODE}/TigerGrid`, { title: 'TigerGrid docs site', words: ['TigerGrid', 'tigergrid'] }),
		session(`${CODE}/TigerGrid/grid`, { title: 'Grid CLI flags', writes: [`${CODE}/TigerGrid/grid/src/cli.ts`] }),
		// hq's sessions: half of them name TigerGrid, though the folder says hq.
		session(`${CODE}/TigerGrid/hq`, { title: 'TigerGrid eval sweep', words: ['TigerGrid'] }),
		session(`${CODE}/TigerGrid/hq`, { title: 'Cascade ranking', words: ['cascade'] }),
		session(`${HOME}/Downloads`, { title: 'Upgrade system' })
	];
	for (const entry of sessions) activity.sessions.set(`claude:${entry.id}`, entry);
	activity.commits = [
		...commits(`${CODE}/acme/flows`, 4),
		...commits(`${CODE}/globex/org`, 6),
		...commits(`${CODE}/TigerGrid/grid`, 3),
		...commits(`${CODE}/scratch`, 1)
	];
	return activity;
}

const draft = suggestProducts(machine(), { since: '2026-11-01', until: '2026-12-31', home: HOME });
const product = (name: string) => draft.products.find((entry) => entry.name === name);

describe('stemOf', () => {
	test('the first telling part of a folder name', () => {
		expect(stemOf('flows-cloud')).toBe('flows');
		expect(stemOf('flows_private')).toBe('flows');
		expect(stemOf('ai-citations')).toBe('citations');
		expect(stemOf('OLD_steps')).toBe('steps');
		expect(stemOf('grid')).toBe('grid');
	});
});

describe('suggestProducts', () => {
	test('repos whose names start alike are one product, named as its titles spell it', () => {
		const flows = product('Flows');
		expect(flows?.paths).toContain('~/code/acme/flows-cloud/**');
		expect(flows?.paths).toContain('~/code/acme/flows/**');
		expect(flows?.client).toBe('acme');
	});

	test('a generic-named repo is a container: its files go to the products its folders name', () => {
		const flows = product('Flows');
		expect(flows?.paths).toContain('~/code/acme/org/Strategy_26/02.TigerFlows/**');
		// The roadmap session counts a third for Flows: one of its three files.
		expect(flows?.evidence).toMatchObject({ sessions: 3, commits: 4, writes: 2 });
		// Two whole sessions and a third of the roadmap one, on window days only: 3 + 3 + 1 prompts.
		expect(flows?.evidence).toMatchObject({ prompts: 7, tokens: 233 });
		expect(flows?.evidence.titles).toContain('Roadmap review');
		const minor = Object.fromEntries(draft.minor.map((entry) => [entry.name, entry]));
		// A folder naming no product founds none; the container lists it for a person to judge.
		expect(draft.products.map((entry) => entry.name)).not.toContain('Widgets');
		expect(minor['acme org']?.unclaimed).toEqual([
			{ folder: '.', writes: 1 },
			{ folder: 'Strategy_26/03.Widgets', writes: 1 }
		]);
		// The containers keep the rest, carry their client's name, and are not products.
		expect(minor['acme org']).toMatchObject({ sessions: 2, commits: 0 });
		expect(minor['globex org']).toMatchObject({ sessions: 0, commits: 6 });
		expect(minor['acme org']?.why).toStartWith('a container');
		expect(draft.products.map((entry) => entry.name)).not.toContain('acme org');
	});

	test('a folder takes in the repos it holds when the names agree; sessions naming it join it', () => {
		const grid = product('TigerGrid');
		expect(grid?.paths).toEqual(['~/code/TigerGrid/**', '~/code/TigerGrid/grid/**', '~/code/TigerGrid/hq/**']);
		expect(grid?.client).toBe('TigerGrid');
		expect(grid?.evidence.merged.some((line) => line.startsWith('hq (50% of its sessions name'))).toBe(true);
		expect(grid?.evidence.titles).toContain('Cascade ranking');
	});

	test('little evidence is minor; a session outside the workspace counts nowhere', () => {
		expect(draft.minor.find((entry) => entry.name === 'scratch')).toEqual({
			name: 'scratch',
			paths: ['~/code/scratch/**'],
			sessions: 0,
			commits: 1,
			why: 'too little evidence'
		});
		expect(draft.products.flatMap((entry) => entry.evidence.titles)).not.toContain('Upgrade system');
	});

	test('clients are the products’ first folders; the busiest product comes first', () => {
		expect(draft.clients).toEqual([{ name: 'TigerGrid' }, { name: 'acme' }]);
		expect(draft.products[0]?.name).toBe('TigerGrid');
	});

	test('products sort by the chosen count, the others breaking ties', () => {
		expect(draft.sort).toBe('sessions');
		const byCommits = suggestProducts(machine(), {
			since: '2026-11-01',
			until: '2026-12-31',
			home: HOME,
			sort: 'commits'
		});
		expect(byCommits.sort).toBe('commits');
		const commits = byCommits.products.map((entry) => entry.evidence.commits);
		expect(commits).toEqual([...commits].sort((left, right) => right - left));
		const byTokens = suggestProducts(machine(), {
			since: '2026-11-01',
			until: '2026-12-31',
			home: HOME,
			sort: 'tokens'
		});
		const tokens = byTokens.products.map((entry) => entry.evidence.tokens);
		expect(tokens).toEqual([...tokens].sort((left, right) => right - left));
		const byFiles = suggestProducts(machine(), { since: '2026-11-01', until: '2026-12-31', home: HOME, sort: 'files' });
		const files = byFiles.products.map((entry) => entry.evidence.writes);
		expect(files).toEqual([...files].sort((left, right) => right - left));
		// The fixture's busiest product by sessions is not its busiest by commits.
		expect(byCommits.products[0]?.name).not.toBe(draft.products[0]?.name);
	});

	test('a product from the settings takes the groups its aliases name, and its client wins', () => {
		// Flows was renamed Lattice and moved to globex.
		const renamed = suggestProducts(machine(), {
			since: '2026-11-01',
			until: '2026-12-31',
			home: HOME,
			products: [{ name: 'Lattice', client: 'globex', aliases: ['Flows'] }]
		});
		const lattice = renamed.products.find((entry) => entry.name === 'Lattice');
		expect(renamed.products.map((entry) => entry.name)).not.toContain('Flows');
		expect(lattice?.client).toBe('globex');
		expect(lattice?.aliases).toContain('Flows');
		// The same evidence Flows had, the container's TigerFlows folder included.
		expect(lattice?.evidence).toMatchObject({ sessions: 3, commits: 4, writes: 2, named: 'your settings' });
		expect(lattice?.paths).toContain('~/code/acme/org/Strategy_26/02.TigerFlows/**');
		// The flows folder is Lattice's by its name; the flows-cloud group joins by its own, an alias.
		expect(lattice?.evidence.merged).toEqual(['flows (an alias in your settings)']);
		expect(renamed.clients).toContainEqual({ name: 'globex' });
	});

	test('a product from the settings is never minor or joined away; its paths and folder names claim repos', () => {
		const mine = suggestProducts(machine(), {
			since: '2026-11-01',
			until: '2026-12-31',
			home: HOME,
			products: [{ name: 'Scratchpad', paths: [`${CODE}/scratch`] }, { name: 'HQ' }, { name: 'Ghost' }]
		});
		const named = (name: string) => mine.products.find((entry) => entry.name === name);
		// One commit would make scratch minor; named in the settings, it is a product.
		expect(named('Scratchpad')).toMatchObject({ paths: ['~/code/scratch/**'], evidence: { commits: 1 } });
		expect(mine.minor.map((entry) => entry.name)).not.toContain('scratch');
		// The hq folder is HQ's by its name, so its sessions naming TigerGrid no longer join it there.
		expect(named('HQ')?.paths).toEqual(['~/code/TigerGrid/hq/**']);
		expect(named('HQ')?.evidence.sessions).toBe(2);
		expect(named('TigerGrid')?.paths).not.toContain('~/code/TigerGrid/hq/**');
		// A product without evidence in the window is still listed.
		expect(named('Ghost')?.evidence).toMatchObject({ sessions: 0, commits: 0 });
	});

	test('a higher join share keeps hq apart', () => {
		const strict = suggestProducts(
			machine(),
			{ since: '2026-11-01', until: '2026-12-31', home: HOME },
			{ ...DEFAULT_PARAMS, suggestJoinPercent: 100, suggestMinSessions: 1 }
		);
		expect(strict.products.map((entry) => entry.name)).toContain('hq');
	});
});

describe('patchedPaths', () => {
	test('a patch, and a patch quoted inside code; relative paths from the folder', () => {
		const patch = '*** Begin Patch\n*** Update File: src/a.ts\n*** Move to: src/b.ts\n*** Delete File: /x/c.ts\n';
		expect(patchedPaths(patch, '/repo')).toEqual(['/repo/src/a.ts', '/repo/src/b.ts', '/x/c.ts']);
		const code = 'text(await tools.apply_patch("*** Begin Patch\\n*** Add File: /repo/d.md\\n+# D\\n"))';
		expect(patchedPaths(code, '/repo')).toEqual(['/repo/d.md']);
	});
});
