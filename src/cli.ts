#!/usr/bin/env bun
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import type { Config } from '../types/config';
import type { LoadOptions, SummaryLine } from '../types/cli';
import type { CellStyle, Metric, TerminalTheme, ToolFilter } from '../types/grid';
import { defaultConfigPath, expandPath, loadConfig } from './config';
import { dayKey } from './days';
import { gridStart, isMetric, isToolFilter } from './grid';
import { ALL_HISTORY, loadSources } from './load';
import {
	buildView,
	csvText,
	jsonRows,
	scopeOf,
	sliceView,
	summaryLines,
	totalsLine,
	writeMarkdown,
	writeSvg
} from './report';
import { barsWidth, bold, cellWidth, dim, isCellStyle, renderBars, renderGrid } from './render/terminal';
import { detectTheme, isTerminalTheme } from './render/theme';
import { resolveParams } from './rules/params';
import { SUGGEST_SORTS, suggestProducts } from './suggest';
import { suggestionReport } from './suggest-report';
import pkg from '../package.json';

/** The window without `-w`: a year, in whole weeks. */
const DEFAULT_WEEKS = 52;

const HELP = `TigerGrid — contribution graphs of your AI coding agents

Usage: tigergrid [options]

  -m, --metric <name>   prompts | sessions | tokens | commits | ai   (default: prompts)
                        or a comma list (prompts,sessions,ai) for one combined graph
  -t, --tool <name>     claude | codex | all                          (default: all)
  -w, --weeks <n>       weeks to show                                (default: 52)
  -r, --git-root <dir>  where to look for git repos, repeatable      (default: ~)
  -a, --author <pat>    git author filter, repeatable                (default: git config user.email)
                        given authors replace the default: list your own email too to keep it
      --claude-dir <d>  Claude Code projects dir, repeatable         (default: ~/.claude/projects)
      --codex-dir <d>   Codex home dir, repeatable                   (default: ~/.codex)
      --config <file>   settings file                                (default: ~/.config/tigergrid/config.json)
      --no-git          skip the git scan
      --svg <file>      also write an embeddable SVG
      --md <file>       also write a Markdown report of the window: totals, months, and
                        projects with their repos, sessions and commits (plus its SVG)
      --suggest <file>  also write a draft of the settings file's clients and products,
                        guessed from the window's repos, titles and prompts, with evidence
                        (plus a Markdown report of it next to the file)
      --sort <count>    with --suggest: sessions | prompts | tokens | files | commits,
                        the count products are sorted by, busiest first  (default: sessions)
      --json            print per-day data as JSON instead of the graph
      --csv             print every day in the window as CSV instead of the graph
      --cells <style>   matrix | wide                                (default: matrix)
      --theme <name>    light | dark                                 (default: ask the terminal)
  -i, --interactive     open the interactive TUI; the other flags set where it starts
  -v, --version         print the version and the commit it was built from
  -h, --help

Sources: Claude Code transcripts, Codex rollouts, and git repos up to 4 levels under --git-root,
plus every checked-out submodule of those, however deep.
Settings: a flag beats the config file, which beats the default. A repeatable flag replaces the
file's whole list: with -r ~/work, only ~/work is searched. See config.example.json.
"tokens" counts fresh tokens (uncached input + cache writes + output); cache reads are excluded.
"ai" counts commits carrying an agent Co-Authored-By trailer or a "Generated with" footer.
A combined graph draws one bar per metric per day; its height is that metric's level.`;

const { values: args } = parseArgs({
	options: {
		metric: { type: 'string', short: 'm', default: 'prompts' },
		tool: { type: 'string', short: 't', default: 'all' },
		weeks: { type: 'string', short: 'w' },
		'git-root': { type: 'string', short: 'r', multiple: true },
		author: { type: 'string', short: 'a', multiple: true },
		'claude-dir': { type: 'string', multiple: true },
		'codex-dir': { type: 'string', multiple: true },
		config: { type: 'string' },
		'no-git': { type: 'boolean', default: false },
		svg: { type: 'string' },
		md: { type: 'string' },
		suggest: { type: 'string' },
		sort: { type: 'string', default: 'sessions' },
		json: { type: 'boolean', default: false },
		csv: { type: 'boolean', default: false },
		cells: { type: 'string', default: 'matrix' },
		theme: { type: 'string' },
		interactive: { type: 'boolean', short: 'i', default: false },
		version: { type: 'boolean', short: 'v', default: false },
		help: { type: 'boolean', short: 'h', default: false }
	}
});

/**
 * The `--version` line. Compiled binaries carry the commit they were built from
 * (scripts/build.ts sets process.env.TIGERGRID_COMMIT at compile time); running from
 * source says `dev`.
 *
 * @returns e.g. `tigergrid 0.1.0 (3d9b5ea)`.
 * Called by: main.
 * Calls: nothing.
 */
const versionLine = () => `tigergrid ${pkg.version} (${process.env.TIGERGRID_COMMIT ?? 'dev'})`;

/**
 * Abort on invalid input: print the message to stderr and, for a bad flag, the usage text to
 * stdout; exit with code 1.
 *
 * @returns never.
 * Called by: main (argument validation), readConfig.
 * Calls: console.error, process.exit.
 */
function die(message: string, usage = true): never {
	// Only the error goes to stderr (terminals often colour it); the usage text is ordinary output.
	console.error(`tigergrid: ${message}`);
	if (usage) console.log(`\n${HELP}`);
	process.exit(1);
}

/**
 * Load the settings file: the `--config` path, which must exist, or the default one, which may not.
 *
 * @returns the file's settings, `{}` when there's no default file; exits on any problem with the file.
 * Called by: main.
 * Calls: expandPath, defaultConfigPath, loadConfig, die.
 */
function readConfig(): Config {
	const path = args.config ? expandPath(args.config, process.cwd()) : defaultConfigPath();
	try {
		return loadConfig(path, args.config !== undefined);
	} catch (error: unknown) {
		// The usage text says nothing about the file's contents, so it would only bury the error.
		die(error instanceof Error ? error.message : String(error), false);
	}
}

/**
 * Print the stats block under the graph, one aligned `label  value` line each.
 *
 * @returns nothing; writes to stdout.
 * Called by: main.
 * Calls: dim.
 */
function printSummary(lines: SummaryLine[]) {
	for (const line of lines) console.log(line ? `  ${dim(line.label.padEnd(16))}${line.text}` : '');
}

/**
 * Entry point: validate flags and the settings file, then either open the TUI, or load all sources in parallel from
 * the start of the grid window and dump JSON or CSV, or print the graph and summary, writing the SVG
 * if asked.
 *
 * @returns resolves when output is written or the TUI closes; exits early on `--help`, bad flags, `--json` or `--csv`.
 * Called by: module top level.
 * Calls: versionLine, die, readConfig, expandPath, resolveParams, isMetric, isToolFilter, isCellStyle, isTerminalTheme, cellWidth, barsWidth, detectTheme,
 *        runTui (tui/app, loaded on demand), loadSources, jsonRows, csvText, buildView, sliceView, scopeOf, totalsLine, renderGrid,
 *        renderBars, summaryLines, printSummary, writeSvg, writeMarkdown.
 */
async function main() {
	if (args.version) {
		console.log(versionLine());
		process.exit(0);
	}
	if (args.help) {
		console.log(HELP);
		process.exit(0);
	}
	const sortKey = args.sort;
	if (!SUGGEST_SORTS.some((key) => key === sortKey)) {
		die(`unknown --sort "${sortKey}": use ${SUGGEST_SORTS.join(', ')}`);
	}
	const metrics: Metric[] = [];
	for (const name of args.metric.split(',').map((part) => part.trim())) {
		if (!isMetric(name)) die(`unknown metric "${name}"`);
		if (!metrics.includes(name)) metrics.push(name);
	}
	const [metric] = metrics;
	if (!metric) die('--metric needs at least one metric');
	const combined = metrics.length > 1;
	if (!isToolFilter(args.tool)) die(`unknown tool "${args.tool}"`);
	const filter: ToolFilter = args.tool;
	if (!isCellStyle(args.cells)) die(`unknown cell style "${args.cells}"`);
	const cells: CellStyle = args.cells;
	if (args.theme !== undefined && !isTerminalTheme(args.theme)) die(`unknown theme "${args.theme}"`);
	if (args.json && args.csv) die('--json and --csv both print to stdout; pick one');

	const weekWidth = combined ? barsWidth(metrics.length) : cellWidth(cells);
	// The graph is indented two columns and has four for weekday labels; a few more stay free.
	const fitWeeks = Math.max(4, Math.floor(((process.stdout.columns || 110) - 6) / weekWidth));
	const weeks = args.weeks ? Number(args.weeks) : DEFAULT_WEEKS;
	if (!Number.isInteger(weeks) || weeks < 1) die(`--weeks must be a positive integer`);

	// Flag, else config file, else default. Flag paths resolve against the working directory.
	const config = readConfig();
	const fromFlag = (path: string) => expandPath(path, process.cwd());
	const withGit = !args['no-git'];
	const sources: LoadOptions = {
		claudeDir: args['claude-dir']?.map(fromFlag) ?? config.claudeDir,
		codexDir: args['codex-dir']?.map(fromFlag) ?? config.codexDir,
		withGit,
		gitRoots: args['git-root']?.map(fromFlag) ?? config.gitRoots ?? [homedir()],
		authors: args.author ?? config.authors,
		params: resolveParams(config.rules?.params)
	};

	if (args.interactive) {
		if (!process.stdin.isTTY || !process.stdout.isTTY) die('--interactive needs a terminal');
		// Ask before Ink takes over stdin: the question reads the terminal's reply from it.
		const theme: TerminalTheme = args.theme ?? (await detectTheme());
		// Loaded on demand, so the plain CLI never pays for React and Ink at startup.
		const { runTui } = await import('./tui/app');
		await runTui({ metrics, tool: filter, weeks, cells, theme, withGit }, sources);
		return;
	}

	// All history, so colour levels rank each day against every other; the window is cut out below.
	const { days, activity, claudeFiles, codexFiles, repos, seconds } = await loadSources(sources, ALL_HISTORY);
	const since = dayKey(gridStart(weeks));
	const until = dayKey(new Date());

	if (args.json) {
		console.log(JSON.stringify(jsonRows(days, since, until), null, 2));
		return;
	}
	if (args.csv) {
		process.stdout.write(csvText(days, since, until));
		return;
	}

	const view = buildView(days, metrics, filter, weeks);
	const { scope } = scopeOf(metrics, filter);
	console.log();
	console.log(`  ${bold(totalsLine(view))} ${dim(`in the last ${weeks} weeks · ${scope}`)}`);
	console.log();
	// Only ask the terminal for its background when the grid is actually drawn.
	const theme: TerminalTheme = args.theme ?? (await detectTheme());
	// A terminal can't scroll sideways, so a window wider than it shows its most recent weeks.
	// Piped output gets them all (`less -RS` scrolls it).
	const shown = process.stdout.isTTY ? Math.min(weeks, fitWeeks) : weeks;
	const drawn = shown < weeks ? sliceView(view, weeks - shown, shown) : view;
	console.log(combined ? renderBars(drawn.grids, { theme }) : renderGrid(drawn.grids[0]![1], metric, { cells, theme }));
	if (shown < weeks) {
		console.log(
			dim(`  the graph shows the last ${shown} of ${weeks} weeks; the stats cover all ${weeks} (-i scrolls)`)
		);
	}
	console.log();
	printSummary(summaryLines(days, view, filter, withGit));
	console.log();
	console.log(
		dim(`  scanned ${claudeFiles} Claude + ${codexFiles} Codex transcripts, ${repos} repos in ${seconds.toFixed(1)}s`)
	);

	if (args.svg) console.log(dim(`  wrote ${await writeSvg(args.svg, view, filter, cells)}`));
	if (args.md) {
		const loaded = { days, activity, claudeFiles, codexFiles, repos, seconds };
		const settings = { filter, cells, sources, since, until, version: pkg.version };
		const written = await writeMarkdown(args.md, loaded, view, settings);
		console.log(dim(`  wrote ${written.report} and ${written.svg}`));
	}
	if (args.suggest) {
		const params = sources.params ?? resolveParams();
		const sort = SUGGEST_SORTS.find((key) => key === args.sort) ?? 'sessions';
		const context = { since, until, home: homedir(), sort, products: config.products };
		const draft = suggestProducts(activity, context, params);
		const file = expandPath(args.suggest, process.cwd());
		// The report sits next to the JSON: `suggest.json` → `suggest.md`.
		const report = `${file.replace(/\.json$/i, '')}.md`;
		await writeFile(file, `${JSON.stringify(draft, null, '\t')}\n`);
		await writeFile(report, suggestionReport(draft, { generated: new Date(), version: pkg.version, params }));
		const counts = `${draft.products.length} products, ${draft.clients.length} clients`;
		console.log(dim(`  wrote ${file} and ${report}: a draft with ${counts}; nothing was changed in your settings`));
	}
	console.log();
}

await main();
