import { relative } from 'node:path';
import type { Commit } from '../types/activity';
import type { Day, Days, Tool } from '../types/days';
import type { Project, ProjectRow, Report, ReportMeta, SessionRow } from '../types/report';
import type { Params } from '../types/rules';
import { dayKey, dayKeysBetween } from './days';
import { fmt } from './grid';
import { DEFAULT_PARAMS, PARAMS, paramNames } from './rules/params';
import { renderStatement, RULES } from './rules/registry';

// The `--md` report: plain GitHub-flavoured Markdown (headings, tables, emphasis), so any
// converter turns it into HTML or PDF. Totals come from the same per-day counts as the graph,
// the CSV and the JSON; the project sections come from the linked records (src/projects.ts).

/** Projects with a section of their own; the rest are only in the overview table. */
export const PROJECT_SECTIONS = 12;
/** Rows in the overview table, the session tables and the commit tables. */
const OVERVIEW_ROWS = 25;
const SESSION_ROWS = 10;
const COMMIT_ROWS = 15;

const TOOL_NAME: Record<Tool, string> = { claude: 'Claude', codex: 'Codex' };
const BLOCKS = '▁▂▃▄▅▆▇█';

/**
 * Escape text for a table cell or heading, so a commit subject can't break the table or turn into
 * markup: backslashes, pipes, backticks, brackets, `<`, asterisks, and underscores that aren't
 * inside a word (GFM never reads those as emphasis, so `flows_private` stays as it is).
 *
 * @returns the escaped text, line breaks as spaces.
 * Called by: the section renderers, tests.
 * Calls: nothing.
 */
export const cell = (text: string): string =>
	text.replace(/[\\|*`[\]<]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\$&').replace(/\s*\n\s*/g, ' ');

/**
 * Shorten text to `length` characters, ending in `…` when cut.
 *
 * @returns the text, at most `length` characters long.
 * Called by: commitTable.
 * Calls: nothing.
 */
const clip = (text: string, length: number): string =>
	text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;

/**
 * Issue references in number order, qualified ones (`owner/repo#12`) after the bare ones.
 *
 * @returns the sorted references.
 * Called by: commitTable, projectSection.
 * Calls: nothing.
 */
const sortIssues = (issues: Iterable<string>): string[] =>
	[...issues].sort((left, right) => {
		// A bare reference has an empty repo part, which sorts first.
		const [leftRepo = '', leftNumber = '0'] = left.split('#');
		const [rightRepo = '', rightNumber = '0'] = right.split('#');
		return leftRepo.localeCompare(rightRepo) || Number(leftNumber) - Number(rightNumber);
	});

/** Say `1 session` or `2 sessions`. Called by: sessionTable. Calls: count. */
const plural = (value: number, noun: string): string => `${count(value)} ${noun}${value === 1 ? '' : 's'}`;

/**
 * Show a name, hash or path as code. Backticks inside become quotes; pipes are escaped, which GFM
 * tables honour even inside code.
 *
 * @returns the code span.
 * Called by: the section renderers.
 * Calls: nothing.
 */
export const code = (text: string): string => `\`${text.replaceAll('`', "'").replaceAll('|', '\\|')}\``;

/** A whole number with thousands separators: `1,204`. Called by: the section renderers. Calls: nothing. */
export const count = (value: number): string => value.toLocaleString('en-US');

/** `part` as a whole percentage of `whole`; 0 when there's no whole. Called by: the section renderers. Calls: nothing. */
const percent = (part: number, whole: number): string => `${whole ? Math.round((part / whole) * 100) : 0} %`;

/** A path with the home directory shown as `~`. Called by: the section renderers. Calls: relative. */
const homePath = (path: string, home: string): string => {
	const below = relative(home, path);
	if (!below) return '~';
	return below.startsWith('..') || path === below ? path : `~/${below}`;
};

/** A local `HH:MM`. Called by: sessionTime. Calls: nothing. */
const clock = (date: Date): string =>
	`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/**
 * Lay out a table with padded columns, so the Markdown reads well as plain text too.
 *
 * @returns the table's lines, joined.
 * Called by: the section renderers.
 * Calls: nothing.
 */
export function table(headers: string[], right: boolean[], rows: string[][]): string {
	const widths = headers.map((header, column) =>
		Math.max(3, header.length, ...rows.map((row) => (row[column] ?? '').length))
	);
	/** One table line from its cells. Called by: table. Calls: nothing. */
	const line = (cells: string[]) =>
		`| ${cells.map((text, column) => (right[column] ? text.padStart(widths[column]!) : text.padEnd(widths[column]!))).join(' | ')} |`;
	const rule = widths.map((width, column) => (right[column] ? `${'-'.repeat(width - 1)}:` : '-'.repeat(width)));
	return [line(headers), `| ${rule.join(' | ')} |`, ...rows.map(line)].join('\n');
}

/**
 * The days of the window that have a record, keyed by day.
 *
 * @returns the window's entries, in date order.
 * Called by: summary, months.
 * Calls: dayKeysBetween.
 */
const windowDays = (days: Days, since: string, until: string): [string, Day | undefined][] =>
	dayKeysBetween(since, until).map((key) => [key, days.get(key)]);

/** Whether a day had a prompt or a commit. Called by: activityTable. Calls: nothing. */
const isActive = (aggregate: Day | undefined): boolean =>
	Boolean(aggregate && aggregate.prompts.claude + aggregate.prompts.codex + aggregate.commits > 0);

/** A day's prompts from both tools. Called by: activityTable, months. Calls: nothing. */
const promptsOf = (aggregate: Day | undefined): number =>
	aggregate ? aggregate.prompts.claude + aggregate.prompts.codex : 0;

/**
 * The header: title, window, the graph, and what was scanned.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: homePath, code, count, table.
 */
function header(report: Report, meta: ReportMeta): string {
	const weeks = Math.ceil(dayKeysBetween(report.since, report.until).length / 7);
	const generated = `${dayKey(meta.generated)} ${clock(meta.generated)}`;
	const authors = meta.authors?.length ? meta.authors.map(code).join(', ') : code('git config user.email');
	const paths = (dirs: string[]) => dirs.map((dir) => code(homePath(dir, meta.home))).join(', ');
	const roots = paths(meta.gitRoots);
	const git = meta.withGit ? `${count(meta.repos)} repos under ${roots} · authors: ${authors}` : 'skipped (--no-git)';
	const lines = [
		'# TigerGrid report',
		'',
		`**${report.since} – ${report.until}** · ${weeks} weeks · generated ${generated} by tigergrid ${meta.version}`,
		''
	];
	if (meta.image) lines.push(`![${cell(meta.image.alt)}](${encodeURI(meta.image.file)})`, '');
	lines.push(
		table(
			['Source', 'Scanned'],
			[false, false],
			[
				['Claude Code', `${count(meta.claudeFiles)} transcripts in ${paths(meta.claudeDirs)}`],
				['Codex', `${count(meta.codexFiles)} rollout files in ${paths(meta.codexDirs)}`],
				['Git', git]
			]
		)
	);
	return lines.join('\n');
}

/**
 * The longest run of active days in the window, with its dates, and the current run (today may
 * still be quiet without ending it, as in the graph's stats).
 *
 * @returns the longest run's length and dates, and the current run's length.
 * Called by: summary.
 * Calls: isActive.
 */
function streaks(entries: [string, Day | undefined][]): { longest: number; from: string; to: string; current: number } {
	let longest = 0;
	let from = '';
	let to = '';
	let run = 0;
	entries.forEach(([key, aggregate], index) => {
		run = isActive(aggregate) ? run + 1 : 0;
		if (run > longest) {
			longest = run;
			from = entries[index - run + 1]?.[0] ?? key;
			to = key;
		}
	});
	let current = 0;
	for (let index = entries.length - 1; index >= 0; index--) {
		if (isActive(entries[index]?.[1])) current++;
		else if (index === entries.length - 1) continue;
		else break;
	}
	return { longest, from, to, current };
}

/**
 * The summary: agents per tool, git totals, and active days and streaks.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: windowDays, table, count, fmt, percent, streaks, promptsOf, isActive.
 */
function summary(days: Days, report: Report, meta: ReportMeta): string {
	const entries = windowDays(days, report.since, report.until);
	const present = entries.map(([, aggregate]) => aggregate).filter((aggregate): aggregate is Day => Boolean(aggregate));
	/** Sum a per-day number over the window. Called by: summary. Calls: nothing. */
	const sum = (pick: (aggregate: Day) => number) => present.reduce((total, aggregate) => total + pick(aggregate), 0);
	/** Distinct sessions of a tool in the window. Called by: summary. Calls: nothing. */
	const sessions = (tool: Tool) => new Set(present.flatMap((aggregate) => [...aggregate.sessions[tool]])).size;

	const agentRows = [
		['Sessions', sessions('claude'), sessions('codex'), count],
		['Prompts', sum((day) => day.prompts.claude), sum((day) => day.prompts.codex), count],
		['Fresh tokens', sum((day) => day.tokens.claude), sum((day) => day.tokens.codex), fmt]
	] as const;
	const parts = [
		'## Summary',
		'',
		table(
			['Agents', 'Claude', 'Codex', 'Total'],
			[false, true, true, true],
			agentRows.map(([label, claude, codex, format]) => [label, format(claude), format(codex), format(claude + codex)])
		)
	];

	if (meta.withGit) {
		const commits = sum((day) => day.commits);
		const aiCommits = sum((day) => day.aiCommits);
		const { inSession, added, removed } = report.totals;
		parts.push(
			'',
			table(
				['Git', ''],
				[false, true],
				[
					['Commits', count(commits)],
					['AI co-authored', `${count(aiCommits)} (${percent(aiCommits, commits)})`],
					['Made during a session', `${count(inSession)} (${percent(inSession, commits)})`],
					['Lines', `+${count(added)} −${count(removed)}`],
					['Issues referenced', count(report.issues)]
				]
			)
		);
	}

	const runs = streaks(entries);
	const [busiestKey, busiestDay] = entries.reduce<[string, Day | undefined]>(
		(best, entry) => (promptsOf(entry[1]) > promptsOf(best[1]) ? entry : best),
		['', undefined]
	);
	const activity = [
		[
			'Active days',
			`${count(entries.filter(([, aggregate]) => isActive(aggregate)).length)} of ${count(entries.length)}`
		],
		['Longest streak', runs.longest ? `${runs.longest} days (${runs.from} – ${runs.to})` : '0 days'],
		['Current streak', `${runs.current} days`]
	];
	if (busiestKey) activity.push(['Busiest day', `${busiestKey} · ${count(promptsOf(busiestDay))} prompts`]);
	parts.push('', table(['Activity', ''], [false, true], activity));
	parts.push('', 'Active days are days with a prompt or a commit.');
	return parts.join('\n');
}

/**
 * Month by month: sessions, prompts, tokens and commits, with a bar per week of the month
 * (its prompts, scaled to the busiest week of the window; `·` for a week without any). Months
 * before the first one with any record are left out, so a long window doesn't open with years
 * of empty rows; a line says from when.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: windowDays, promptsOf, table, count, fmt.
 */
function months(days: Days, report: Report, meta: ReportMeta): string {
	type Month = { weeks: Map<string, number>; entries: Day[] };
	const byMonth = new Map<string, Month>();
	for (const [key, aggregate] of windowDays(days, report.since, report.until)) {
		const [year = 0, month = 1, date = 1] = key.split('-').map(Number);
		const sunday = dayKey(new Date(year, month - 1, date - new Date(year, month - 1, date).getDay()));
		const entry: Month = byMonth.get(key.slice(0, 7)) ?? { weeks: new Map(), entries: [] };
		entry.weeks.set(sunday, (entry.weeks.get(sunday) ?? 0) + promptsOf(aggregate));
		if (aggregate) entry.entries.push(aggregate);
		byMonth.set(key.slice(0, 7), entry);
	}
	const busiestWeek = Math.max(1, ...[...byMonth.values()].flatMap(({ weeks }) => [...weeks.values()]));
	/** One week's bar. Called by: months. Calls: nothing. */
	const bar = (prompts: number) =>
		prompts ? (BLOCKS[Math.ceil((prompts / busiestWeek) * BLOCKS.length) - 1] ?? '█') : '·';

	const headers = ['Month', 'Weeks', 'Sessions', 'Prompts', 'Tokens'];
	if (meta.withGit) headers.push('Commits', 'AI commits');
	const all = [...byMonth];
	const first = all.findIndex(([, { entries }]) => entries.length > 0);
	if (first < 0) return ['## Month by month', '', 'Nothing was recorded in this window.'].join('\n');
	const rows = all.slice(first).map(([month, { weeks, entries }]) => {
		/** Sum a per-day number over the month. Called by: months. Calls: nothing. */
		const sum = (pick: (aggregate: Day) => number) => entries.reduce((total, aggregate) => total + pick(aggregate), 0);
		const sessions = new Set(
			entries.flatMap((aggregate) => [...aggregate.sessions.claude, ...aggregate.sessions.codex])
		);
		const row = [
			month,
			[...weeks.values()].map(bar).join(''),
			count(sessions.size),
			count(sum(promptsOf)),
			fmt(sum((aggregate) => aggregate.tokens.claude + aggregate.tokens.codex))
		];
		if (meta.withGit) {
			row.push(count(sum((aggregate) => aggregate.commits)), count(sum((aggregate) => aggregate.aiCommits)));
		}
		return row;
	});
	const parts = ['## Month by month', '', table(headers, [false, false, true, true, true, true, true], rows)];
	if (first > 0) parts.push('', `The window starts ${report.since}; nothing was recorded before ${all[first]?.[0]}.`);
	return parts.join('\n');
}

/**
 * The project overview: one line per project, busiest first.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: table, count, fmt, cell.
 */
function overview(report: Report, meta: ReportMeta): string {
	const headers = ['Project', 'Repos', 'Sessions', 'Prompts', 'Tokens'];
	if (meta.withGit) headers.push('Commits', 'AI', 'In session', 'Issues');
	const rows = report.projects.slice(0, OVERVIEW_ROWS).map((project) => {
		const { totals } = project;
		const row = [
			cell(project.name),
			count(project.rows.filter((projectRow) => projectRow.isRepo).length),
			count(totals.sessions),
			count(totals.prompts),
			fmt(totals.tokens)
		];
		if (meta.withGit) {
			const issues = new Set(
				project.rows.flatMap((projectRow) => [...projectRow.issues].map((issue) => `${projectRow.path}${issue}`))
			);
			row.push(count(totals.commits), count(totals.aiCommits), count(totals.inSession), count(issues.size));
		}
		return row;
	});
	const parts = [
		'## Projects',
		'',
		'A project is the folder a session ran in, taken up to the repo that holds it, or to the folder above that holds several repos and that a session ran in.',
		'',
		table(
			headers,
			headers.map((_, column) => column > 0),
			rows
		)
	];
	const rest = report.projects.slice(OVERVIEW_ROWS);
	if (rest.length) {
		const sessions = rest.reduce((total, project) => total + project.totals.sessions, 0);
		const commits = rest.reduce((total, project) => total + project.totals.commits, 0);
		parts.push(
			'',
			`${rest.length} smaller projects aren't listed: ${count(sessions)} sessions, ${count(commits)} commits.`
		);
	}
	return parts.join('\n');
}

/**
 * What kind of project this is, in a few words, for the line under its heading.
 *
 * @returns e.g. `a folder holding 3 repos`.
 * Called by: projectSection.
 * Calls: nothing.
 */
function describe(project: Project): string {
	const repos = project.rows.filter((row) => row.isRepo).length;
	if (project.kind === 'umbrella') return `a folder holding ${repos} repo${repos === 1 ? '' : 's'}`;
	if (project.kind === 'repo') {
		const nested = project.rows.filter((row) => row.isRepo && row.name !== '.').length;
		return nested ? `a repo with ${nested} more inside it` : 'a repo';
	}
	if (!project.path) return 'sessions whose transcripts name no folder';
	return project.rows.some((row) => row.gone) ? '**folder no longer on disk**' : 'a folder outside the scanned repos';
}

/**
 * The name of a project table row: the repo or folder relative to the project.
 *
 * @returns the cell text.
 * Called by: projectSection.
 * Calls: cell.
 */
function rowName(project: Project, row: ProjectRow): string {
	let name = row.name === '.' ? cell(project.name) : cell(row.name);
	if (row.name === '.' && project.kind === 'umbrella') name = '*the folder itself*';
	return row.gone ? `${name} (gone)` : name;
}

/**
 * The time a session ran: `HH:MM–HH:MM` within a day, else with the last day's date.
 *
 * @returns the cell text.
 * Called by: sessionTable.
 * Calls: clock, dayKey.
 */
function sessionTime(row: SessionRow): string {
	const first = new Date(row.session.first);
	const last = new Date(row.session.last);
	if (clock(first) === clock(last) && dayKey(first) === dayKey(last)) return clock(first);
	if (dayKey(first) === dayKey(last)) return `${clock(first)}–${clock(last)}`;
	return `${clock(first)} – ${dayKey(last).slice(5)} ${clock(last)}`;
}

/** The model a session used most, by tokens. Called by: sessionTable. Calls: nothing. */
const mainModel = (row: SessionRow): string | undefined =>
	[...row.models].sort((left, right) => right[1] - left[1])[0]?.[0];

/**
 * A short session id, as the session and commit tables share it: its first `length` characters.
 *
 * Implements rule: session.short-id
 *
 * @returns the id in backticks.
 * Called by: sessionTable, commitTable.
 * Calls: code.
 */
const shortId = (row: SessionRow, length: number): string => code(row.session.id.slice(0, length));

/**
 * A project's busiest sessions.
 *
 * @returns the table, and a line for the sessions left out.
 * Called by: projectSection.
 * Calls: table, shortId, sessionTime, mainModel, code, count, fmt.
 */
function sessionTable(project: Project, withGit: boolean, idLength: number): string {
	const headers = ['Session', 'Date', 'Time', 'Tool', 'Model', 'Prompts', 'Tokens', 'Branch'];
	if (withGit) headers.push('Commits');
	const rows = project.sessions.slice(0, SESSION_ROWS).map((row) => {
		const model = mainModel(row);
		const branches = [...row.session.branches];
		const branch = branches.slice(0, 2).map(code).join(', ') + (branches.length > 2 ? ', …' : '');
		const cells = [
			shortId(row, idLength),
			dayKey(new Date(row.session.first)),
			sessionTime(row),
			TOOL_NAME[row.session.tool],
			model ? code(model) : '–',
			count(row.prompts),
			fmt(row.tokens),
			branch || '–'
		];
		if (withGit) cells.push(count(row.commits.length));
		return cells;
	});
	const right = headers.map((header) => ['Prompts', 'Tokens', 'Commits'].includes(header));
	const parts = ['#### Busiest sessions', '', table(headers, right, rows)];
	const more = project.sessions.length - SESSION_ROWS;
	if (more > 0) parts.push('', `…and ${plural(more, 'more session')}.`);
	return parts.join('\n');
}

/**
 * The commits made during the sessions in a project's session table, newest first.
 *
 * @returns the table, or an empty string when those sessions made no commits.
 * Called by: projectSection.
 * Calls: table, shortId, code, cell.
 */
function commitTable(project: Project, idLength: number): string {
	const listed = project.sessions.slice(0, SESSION_ROWS);
	const commits = listed
		.flatMap((row) => row.commits.map((commit): [SessionRow, Commit] => [row, commit]))
		.sort((left, right) => right[1].time.localeCompare(left[1].time));
	if (!commits.length) return '';
	const rows = commits
		.slice(0, COMMIT_ROWS)
		.map(([row, commit]) => [
			shortId(row, idLength),
			cell(relative(project.path, commit.repo) || project.name),
			code(commit.hash.slice(0, 7)),
			cell(clip(commit.subject, 72)),
			commit.ai ? '✓' : '',
			sortIssues(commit.issues).map(cell).join(', ')
		]);
	const parts = [
		'#### Commits made during these sessions',
		'',
		table(['Session', 'Repo', 'Commit', 'Subject', 'AI', 'Issues'], [false, false, false, false, false, false], rows)
	];
	if (commits.length > COMMIT_ROWS) parts.push('', `…and ${count(commits.length - COMMIT_ROWS)} more.`);
	return parts.join('\n');
}

/**
 * One project's section: what it is, its repos and folders, its models and issues, its busiest
 * sessions and the commits made during them.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: describe, rowName, table, count, fmt, code, cell, homePath, percent, sessionTable, commitTable.
 */
function projectSection(project: Project, meta: ReportMeta): string {
	const where = project.path ? `${code(homePath(project.path, meta.home))} · ` : '';
	const parts = [`### ${cell(project.name)}`, '', `${where}${describe(project)}`, ''];

	const headers = ['Repo or folder', 'Sessions', 'Prompts', 'Tokens'];
	if (meta.withGit) headers.push('Commits', 'AI', 'In session', 'Lines');
	headers.push('Branches');
	const rows = project.rows.map((row) => {
		const cells = [rowName(project, row), count(row.sessions), count(row.prompts), fmt(row.tokens)];
		if (meta.withGit) {
			const lines = row.added || row.removed ? `+${count(row.added)} −${count(row.removed)}` : '–';
			cells.push(count(row.commits), count(row.aiCommits), count(row.inSession), lines);
		}
		const branches = [...row.branches];
		cells.push(branches.length ? branches.slice(0, 3).map(code).join(', ') + (branches.length > 3 ? ', …' : '') : '–');
		return cells;
	});
	const right = headers.map((header, column) => column > 0 && header !== 'Lines' && header !== 'Branches');
	parts.push(table(headers, right, rows));
	if (project.rows.some((row) => row.gone)) {
		parts.push(
			'',
			'Gone folders are named in transcripts but are no longer on disk, so no commits can be read from them.'
		);
	}

	const notes: string[] = [];
	const totalTokens = [...project.models.values()].reduce((total, tokens) => total + tokens, 0);
	const models = [...project.models].sort((left, right) => right[1] - left[1]);
	if (models.length) {
		const shown = models.slice(0, 4).map(([model, tokens]) => `${code(model)} ${percent(tokens, totalTokens)}`);
		notes.push(`**Models** (by tokens): ${shown.join(' · ')}${models.length > 4 ? ' · …' : ''}`);
	}
	const issueGroups = project.rows
		.filter((row) => row.issues.size)
		.map((row) => `${rowName(project, row)} ${sortIssues(row.issues).map(cell).join(', ')}`);
	if (issueGroups.length) notes.push(`**Issues referenced**: ${issueGroups.join(' · ')}`);
	if (notes.length) parts.push('', notes.join('  \n'));

	const { shortIdLength } = meta.params ?? DEFAULT_PARAMS;
	if (project.sessions.length) parts.push('', sessionTable(project, meta.withGit, shortIdLength));
	const commits = meta.withGit ? commitTable(project, shortIdLength) : '';
	if (commits) parts.push('', commits);
	return parts.join('\n');
}

/**
 * The models used over the window, most tokens first.
 *
 * @returns the section's Markdown, or an empty string when no model was recorded.
 * Called by: markdownReport.
 * Calls: table, code, count, fmt, percent.
 */
function modelSection(report: Report): string {
	if (!report.models.length) return '';
	const total = report.models.reduce((sum, row) => sum + row.tokens, 0);
	const rows = report.models.map((row) => [
		code(row.model),
		TOOL_NAME[row.tool],
		count(row.sessions),
		fmt(row.tokens),
		percent(row.tokens, total)
	]);
	return [
		'## Models',
		'',
		table(['Model', 'Tool', 'Sessions', 'Tokens', 'Share'], [false, false, true, true, true], rows),
		'',
		'A session counts once for every model it used, so sub-agents on a smaller model count it again.'
	].join('\n');
}

/** The rules that shape the report: those not tied to another command's output. */
const REPORT_RULES = RULES.filter((rule) => !rule.command);

/**
 * The parameters line under the rules: each value in force that a report rule uses, with its unit,
 * and for one the settings file changed, its default.
 *
 * @returns e.g. `gapMinutes` 45 minutes (default 30) · `graceMinutes` 30 minutes.
 * Called by: rules.
 * Calls: paramNames.
 */
function paramsLine(params: Params): string {
	const used = new Set<string>(REPORT_RULES.flatMap((rule) => rule.uses));
	return paramNames()
		.filter((name) => used.has(name))
		.map((name) => {
			const spec = PARAMS[name];
			const changed = params[name] === spec.value ? '' : ` (settings file; default ${spec.value})`;
			return `\`${name}\` ${params[name]} ${spec.unit}${changed}`;
		})
		.join(' · ');
}

/**
 * The rules behind the report's numbers and links, so a reader can check each one: rendered from
 * the registry (src/rules/registry.ts) with the parameter values the report was made with. Rules
 * that shape another command's output (`--suggest`) are left out.
 *
 * @returns the section's Markdown.
 * Called by: markdownReport.
 * Calls: renderStatement, paramsLine.
 */
const rules = (params: Params): string =>
	[
		'## How this report links things',
		'',
		...REPORT_RULES.map((rule) => `- **${rule.title}**: ${renderStatement(rule, params)}`),
		'',
		`Parameters: ${paramsLine(params)}.`,
		'',
		'The report counts and links what’s recorded on this machine. It doesn’t estimate time or effort.'
	].join('\n');

/**
 * The whole Markdown report for a window: header, summary, months, projects, models and rules.
 *
 * @returns the report's text, ending in a newline.
 * Called by: report.writeMarkdown, tests.
 * Calls: header, summary, months, overview, projectSection, modelSection, rules.
 */
export function markdownReport(days: Days, report: Report, meta: ReportMeta): string {
	const detailed = report.projects
		.filter((project) => project.totals.prompts || project.totals.tokens || project.totals.commits)
		.slice(0, PROJECT_SECTIONS);
	const sections = [
		header(report, meta),
		summary(days, report, meta),
		months(days, report, meta),
		overview(report, meta)
	];
	sections.push(...detailed.map((project) => projectSection(project, meta)));
	const left = report.projects.length - detailed.length;
	if (left > 0) sections.push(`The other ${left} projects are only in the table above.`);
	sections.push(modelSection(report), rules(meta.params ?? DEFAULT_PARAMS));
	return (
		sections
			.filter(Boolean)
			.join('\n\n')
			.replace(/\n{3,}/g, '\n\n') + '\n'
	);
}
