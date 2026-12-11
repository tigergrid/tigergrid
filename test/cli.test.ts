import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonDay } from '../types/cli';
import type { Suggestion } from '../types/suggest';
import { loadConfig } from '../src/config';
import { dayKey } from '../src/days';
import { gridStart } from '../src/grid';
import { CSV_COLUMNS } from '../src/report';
import { buildGitFixture } from './helpers/git-fixture';

// End-to-end: run the real CLI against all fixtures. The window is 520 weeks so the
// fixture dates stay inside it for years; the old 2026-08-01 records are therefore included.
const git = buildGitFixture();
const out = mkdtempSync(join(tmpdir(), 'tigergrid-out-'));
afterAll(() => {
	git.cleanup();
	rmSync(out, { recursive: true, force: true });
});

const FIXTURE_ARGS = [
	'-w',
	'520',
	'--claude-dir',
	'test/fixtures/claude',
	'--codex-dir',
	'test/fixtures/codex',
	'--git-root',
	git.root,
	'--author',
	'dev@acme.test'
];

/**
 * Run the CLI with plain output; returns exit code, stdout and stderr. XDG_CONFIG_HOME points at
 * a directory with no config, so the developer's own ~/.config/tigergrid/config.json can't leak in.
 */
function cli(...args: string[]) {
	const result = Bun.spawnSync(['bun', 'src/cli.ts', ...args], {
		env: { ...process.env, NO_COLOR: '1', XDG_CONFIG_HOME: join(out, 'no-config') }
	});
	return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

describe('--json', () => {
	const { code, stdout } = cli('--json', ...FIXTURE_ARGS);
	// Our own --json output, whose shape types/cli.ts defines.
	const rows = JSON.parse(stdout) as JsonDay[];
	const byDate = Object.fromEntries(rows.map((result) => [result.date, result]));

	test('exits cleanly with one row per active day, sorted by date, and no footer', () => {
		expect(code).toBe(0);
		expect(rows.map((result) => result.date)).toEqual([
			'2026-08-01',
			'2026-09-08',
			'2026-09-09',
			'2026-09-10',
			'2026-09-11',
			'2026-09-12'
		]);
	});

	test('merges all three sources per day', () => {
		expect(byDate['2026-09-09']).toEqual({
			date: '2026-09-09',
			sessions: { claude: 2, codex: 0 },
			prompts: { claude: 2, codex: 0 },
			tokens: { claude: 750, codex: 0 },
			commits: 1,
			aiCommits: 1,
			projects: { 'acme/api': 1, 'acme/web': 1 }
		});
		expect(byDate['2026-09-12']).toMatchObject({
			prompts: { claude: 0, codex: 1 },
			tokens: { claude: 0, codex: 1200 },
			commits: 1,
			aiCommits: 1
		});
	});
});

describe('terminal output', () => {
	const { code, stdout } = cli('-m', 'prompts', ...FIXTURE_ARGS);

	test('prints the headline and the per-source summary', () => {
		expect(code).toBe(0);
		expect(stdout).toContain('8 prompts in the last 520 weeks · Claude Code + Codex');
		expect(stdout).toMatch(/Claude Code\s+2 sessions · 5 prompts · 2,150 tokens/);
		expect(stdout).toMatch(/Codex\s+2 sessions · 3 prompts · 2,360 tokens/);
		expect(stdout).toMatch(/git\s+5 commits · 3 AI-assisted \(60%\)/);
		expect(stdout).toMatch(/top projects\s+acme\/api 6 · acme\/web 2/);
		expect(stdout).toContain('scanned 3 Claude + 4 Codex transcripts, 3 repos');
	});

	test('--tool claude hides the Codex line', () => {
		const result = cli('-t', 'claude', ...FIXTURE_ARGS);
		expect(result.stdout).toContain('5 prompts in the last 520 weeks · Claude Code');
		expect(result.stdout).not.toMatch(/Codex\s+\d+ sessions/);
	});
});

describe('--svg', () => {
	test('writes a git-titled SVG and creates missing parent directories', () => {
		const path = join(out, 'nested', 'ai.svg');
		const result = cli('-m', 'ai', '--svg', path, ...FIXTURE_ARGS);
		expect(result.code).toBe(0);
		expect(existsSync(path)).toBe(true);
		const svg = readFileSync(path, 'utf8');
		expect(svg).toContain('Git activity');
		expect(svg).toContain('ui-monospace'); // matrix by default, like the terminal
		expect(svg).toContain('AI-assisted commits');
		expect(svg).not.toContain('href=');
		expect(svg).not.toContain('Made with');
	});
});

describe('argument errors', () => {
	test('--version names the package version; from source the commit is "dev"', () => {
		const result = cli('--version');
		expect(result.code).toBe(0);
		expect(result.stdout.trim()).toMatch(/^tigergrid \d+\.\d+\.\d+ \(dev\)$/);
	});

	test('--help prints usage', () => {
		const result = cli('--help');
		expect(result.code).toBe(0);
		expect(result.stdout).toStartWith('TigerGrid — contribution graphs');
	});

	test('an unknown metric exits 1 with a message', () => {
		const result = cli('-m', 'vibes');
		expect(result.code).toBe(1);
		expect(result.stderr).toContain('tigergrid: unknown metric "vibes"');
	});

	test('an unknown --sort exits 1 and names the choices', () => {
		const result = cli('--sort', 'busy');
		expect(result.code).toBe(1);
		expect(result.stderr).toContain('unknown --sort "busy": use sessions, prompts, tokens, files, commits');
	});

	test('an unknown cell style or theme exits 1', () => {
		expect(cli('--cells', 'round').stderr).toContain('tigergrid: unknown cell style "round"');
		expect(cli('--theme', 'solarized').stderr).toContain('tigergrid: unknown theme "solarized"');
	});

	test('both cell styles render', () => {
		for (const style of ['wide', 'matrix']) {
			const result = cli('--cells', style, '--theme', 'light', ...FIXTURE_ARGS);
			expect(result.code).toBe(0);
			expect(result.stdout).toContain('Mon ');
			expect(result.stdout).not.toContain('Less');
		}
	});

	test('matrix is the default: two columns per week', () => {
		const grid = cli('-w', '8', ...FIXTURE_ARGS.slice(2)).stdout.split('\n');
		expect(grid.find((line) => line.startsWith('Mon '))).toHaveLength(4 + 8 * 2);
	});

	test('a comma list of metrics draws one combined graph: a bar per metric and a gap per week', () => {
		const result = cli('-m', 'prompts,sessions,ai', '-w', '8', ...FIXTURE_ARGS.slice(2));
		expect(result.code).toBe(0);
		const lines = result.stdout.split('\n');
		expect(lines.find((line) => line.startsWith('Mon '))).toHaveLength(4 + 8 * 4);
		expect(result.stdout).toContain('bars, left to right: prompts · agent sessions · AI-assisted commits');
		expect(result.stdout).toContain('Claude Code + Codex + git');
		for (const metric of ['prompts', 'sessions', 'ai']) {
			expect(lines.some((line) => line.trimStart().startsWith(`${metric} `))).toBe(true);
		}
	});

	test('a combined graph rejects unknown metrics', () => {
		expect(cli('-m', 'prompts,vibes').stderr).toContain('tigergrid: unknown metric "vibes"');
	});

	test('--svg with several metrics writes a combined card', () => {
		const path = join(out, 'combined.svg');
		expect(cli('-m', 'prompts,ai', '--svg', path, ...FIXTURE_ARGS).code).toBe(0);
		const svg = readFileSync(path, 'utf8');
		expect(svg).toContain('Agent activity · Claude Code + Codex + git');
		expect(svg).toContain('<title>2026-09-08: 2 prompts · 1 AI-assisted commits</title>');
		expect(svg).not.toContain('Less');
	});

	test('errors go to stderr alone, the usage text to stdout', () => {
		const result = cli('-m', 'vibes');
		expect(result.stderr.trim()).toBe('tigergrid: unknown metric "vibes"');
		expect(result.stdout).toContain('Usage: tigergrid [options]');
	});

	test('--interactive without a terminal exits 1 instead of drawing into a pipe', () => {
		const result = cli('-i', ...FIXTURE_ARGS);
		expect(result.code).toBe(1);
		expect(result.stderr).toContain('tigergrid: --interactive needs a terminal');
	});

	test('an unknown tool exits 1', () => {
		expect(cli('-t', 'cursor').code).toBe(1);
	});

	test('--weeks must be a positive integer', () => {
		expect(cli('-w', '0').stderr).toContain('--weeks must be a positive integer');
		expect(cli('-w', 'two').code).toBe(1);
	});
});

describe('config file', () => {
	/** Write a config file into the temp dir; returns its path. */
	function config(name: string, settings: unknown): string {
		const path = join(out, name);
		writeFileSync(path, typeof settings === 'string' ? settings : JSON.stringify(settings));
		return path;
	}

	/** The --json rows of a run: our own output, whose shape types/cli.ts defines. */
	const rowsOf = (stdout: string) => JSON.parse(stdout) as JsonDay[];

	const fromFlags = rowsOf(cli('--json', ...FIXTURE_ARGS).stdout);

	test('sets every source the flags do', () => {
		const path = config('all.json', {
			gitRoots: [git.root],
			authors: ['dev@acme.test'],
			claudeDir: [join(process.cwd(), 'test/fixtures/claude')],
			codexDir: join(process.cwd(), 'test/fixtures/codex')
		});
		const result = cli('--json', '-w', '520', '--config', path);
		expect(result.code).toBe(0);
		expect(rowsOf(result.stdout)).toEqual(fromFlags);
	});

	test('is read from $XDG_CONFIG_HOME/tigergrid/config.json by default', () => {
		const xdg = join(out, 'xdg');
		mkdirSync(join(xdg, 'tigergrid'), { recursive: true });
		writeFileSync(join(xdg, 'tigergrid', 'config.json'), JSON.stringify({ gitRoots: [join(out, 'nothing-here')] }));
		const result = Bun.spawnSync(['bun', 'src/cli.ts', '-m', 'commits', ...FIXTURE_ARGS.slice(0, 6)], {
			env: { ...process.env, NO_COLOR: '1', XDG_CONFIG_HOME: xdg }
		});
		expect(result.stdout.toString()).toContain('transcripts, 0 repos');
	});

	test('a flag replaces the whole list from the file', () => {
		const path = config('roots.json', { gitRoots: [join(out, 'nothing-here')], authors: ['nobody@acme.test'] });
		const fileOnly = cli('-m', 'commits', '--config', path, ...FIXTURE_ARGS.slice(0, 6));
		expect(fileOnly.stdout).toContain('transcripts, 0 repos');
		const overridden = cli('--json', '--config', path, ...FIXTURE_ARGS);
		expect(rowsOf(overridden.stdout)).toEqual(fromFlags);
	});

	test('a broken file stops the run with the file and the problem on stderr, and no usage text', () => {
		const path = config('broken.json', { gitRoot: ['~'] });
		const result = cli('--config', path, ...FIXTURE_ARGS);
		expect(result.code).toBe(1);
		expect(result.stderr.trim()).toBe(
			`tigergrid: config ${path}: unknown key "gitRoot"; known keys: gitRoots, authors, claudeDir, codexDir, rules, products`
		);
		expect(result.stdout).toBe('');
	});

	test('a --config file that does not exist is an error', () => {
		const result = cli('--config', join(out, 'absent.json'));
		expect(result.code).toBe(1);
		expect(result.stderr).toContain(`config ${join(out, 'absent.json')}: no such file`);
	});

	test('config.example.json in the repo is valid', () => {
		expect(loadConfig('config.example.json', true).gitRoots).toHaveLength(2);
	});
});

describe('--csv', () => {
	const { code, stdout } = cli('--csv', ...FIXTURE_ARGS);
	const lines = stdout.trim().split('\n');
	const byDate = new Map(lines.slice(1).map((line) => [line.slice(0, 10), line]));

	test('prints the header, then one row per day from the window start to today', () => {
		expect(code).toBe(0);
		expect(lines[0]).toBe(CSV_COLUMNS.join(','));
		// 520 weeks back to a Sunday, through today.
		expect(lines.length - 1).toBe(519 * 7 + new Date().getDay() + 1);
		expect(lines[1]?.slice(0, 10)).toBe(dayKey(gridStart(520)));
		expect(lines.at(-1)?.slice(0, 10)).toBe(dayKey(new Date()));
	});

	test('counts as --json does, with zeros on quiet days', () => {
		expect(byDate.get('2026-09-09')).toBe('2026-09-09,2,0,2,0,750,0,1,1');
		expect(byDate.get('2026-09-12')).toBe('2026-09-12,0,1,0,1,0,1200,1,1');
		expect(byDate.get('2026-09-01')).toBe('2026-09-01,0,0,0,0,0,0,0,0');
	});

	test('cannot be combined with --json', () => {
		const result = cli('--csv', '--json', ...FIXTURE_ARGS);
		expect(result.code).toBe(1);
		expect(result.stderr).toContain('tigergrid: --json and --csv both print to stdout; pick one');
	});
});

describe('--md', () => {
	const file = join(out, 'report', 'tigergrid.md');
	const { code, stdout } = cli('--md', file, ...FIXTURE_ARGS);
	const text = existsSync(file) ? readFileSync(file, 'utf8') : '';

	test('writes the report and its SVG next to it, and still draws the graph', () => {
		expect(code).toBe(0);
		expect(stdout).toContain(`wrote ${file} and ${join(out, 'report', 'tigergrid.svg')}`);
		expect(stdout).toContain('in the last 520 weeks');
		expect(existsSync(join(out, 'report', 'tigergrid.svg'))).toBe(true);
		expect(text).toContain('![8 prompts, ');
		expect(text).toContain('](tigergrid.svg)');
	});

	test('counts the window as --json does', () => {
		expect(text).toMatch(/\| Prompts +\| +5 \| +3 \| +8 \|/);
		expect(text).toMatch(/\| Commits +\| +5 \|/);
		expect(text).toMatch(/\| AI co-authored +\| +3 \(60 %\) \|/);
	});

	test('shows the fixture folders as gone and the repos with their commits', () => {
		expect(text).toContain('`/Users/dev/acme/api` · **folder no longer on disk**');
		expect(text).toContain(`\`${join(git.root, 'acme/api')}\` · a repo`);
		expect(text).toMatch(/\| `claude-a` +\| [-\d]+ \| [^|]+\| Claude \| `claude-opus-5-5` \| +4 \|/);
	});

	test('starts the months at the first one with a record', () => {
		const months = text.slice(text.indexOf('## Month by month'), text.indexOf('## Projects'));
		expect(months).toMatch(/\| Month +\|[^\n]+\n\|[^\n]+\n\| 2026-08 \|/);
		expect(months).toContain('nothing was recorded before 2026-08.');
	});
});

describe('--suggest', () => {
	const file = join(out, 'suggest.json');
	const { code, stdout } = cli('--suggest', file, ...FIXTURE_ARGS);

	test('writes a Markdown report next to the draft', () => {
		const report = readFileSync(join(out, 'suggest.md'), 'utf8');
		expect(report).toStartWith('# TigerGrid product suggestions');
		expect(report).toContain('## Overview');
		expect(report).toContain('## Not suggested');
	});

	test('writes a draft, changes nothing else, and still draws the graph', () => {
		expect(code).toBe(0);
		expect(stdout).toContain(
			`wrote ${file} and ${join(out, 'suggest.md')}: a draft with 0 products, 0 clients; nothing was changed in your settings`
		);
		expect(stdout).toContain('in the last 520 weeks');
		// Our own --suggest output, whose shape types/suggest.ts defines.
		const draft = JSON.parse(readFileSync(file, 'utf8')) as Suggestion;
		// The fixture sessions ran in folders outside the git root; 3 and 2 commits are too few.
		expect(draft.minor.map((entry) => [entry.name, entry.commits, entry.why])).toEqual([
			['api', 3, 'too little evidence'],
			['web', 2, 'too little evidence']
		]);
	});
});

describe('a window wider than the terminal', () => {
	/**
	 * Run the CLI on a pseudo-terminal `cols` wide, as people see it.
	 *
	 * @returns its output with colour codes removed.
	 */
	async function onTerminal(cols: number, ...args: string[]): Promise<string> {
		let output = '';
		const decoder = new TextDecoder();
		// Streamed: a character split across two chunks would otherwise decode as U+FFFD and widen its line.
		const terminal = new Bun.Terminal({
			cols,
			rows: 60,
			data: (_, data) => (output += decoder.decode(data, { stream: true }))
		});
		const proc = Bun.spawn(['bun', 'src/cli.ts', '--theme', 'dark', ...args], {
			terminal,
			env: { ...process.env, XDG_CONFIG_HOME: join(out, 'no-config') }
		});
		await proc.exited;
		terminal.close();
		return output.replace(/\x1b\[[0-9;]*m/g, ''); // eslint-disable-line no-control-regex
	}

	test('on a terminal, draws the most recent weeks that fit and says so', async () => {
		const text = await onTerminal(60, '-w', '30', ...FIXTURE_ARGS.slice(2));
		const mon = text.split(/\r?\n/).find((line) => line.startsWith('Mon '))!;
		// (60 - 6) / 2 columns per week.
		expect(mon).toHaveLength(4 + 27 * 2);
		expect(text).toContain('the graph shows the last 27 of 30 weeks; the stats cover all 30 (-i scrolls)');
		expect(text).toContain('in the last 30 weeks');
	});

	test('shows 52 weeks by default, and a wider -w in full when the terminal fits it', async () => {
		expect(await onTerminal(250, ...FIXTURE_ARGS.slice(2))).toContain('in the last 52 weeks');
		const wide = await onTerminal(250, '-w', '100', ...FIXTURE_ARGS.slice(2));
		expect(wide.split(/\r?\n/).find((line) => line.startsWith('Mon '))).toHaveLength(4 + 100 * 2);
		expect(wide).not.toContain('the graph shows the last');
	});

	test('piped, draws the whole window for a pager to scroll', () => {
		const { stdout } = cli('-w', '80', ...FIXTURE_ARGS.slice(2));
		expect(stdout.split('\n').find((line) => line.startsWith('Mon '))).toHaveLength(4 + 80 * 2);
		expect(stdout).not.toContain('the graph shows the last');
	});
});
