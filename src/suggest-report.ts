import type { SuggestedProject, Suggestion, SuggestMeta, SuggestSort } from '../types/suggest';
import { dayKey, dayKeysBetween } from './days';
import { fmt } from './grid';
import { cell, code, count, table } from './markdown';
import { PARAMS, paramNames } from './rules/params';
import { renderStatement, RULES } from './rules/registry';

// The `--suggest` draft as a Markdown report, written next to its JSON: an overview table, one
// section per project with its evidence, what wasn't suggested and why, and the rule that made it.
// The JSON is what to edit; this is what to read first.

/** Each sort key's overview column. */
const SORT_COLUMN: Record<SuggestSort, string> = {
	sessions: 'Sessions',
	prompts: 'Prompts',
	tokens: 'Tokens',
	files: 'Files written',
	commits: 'Commits'
};

/** How many titles and words a project section shows: the draft's own limit. */
const PROJECT_ROWS = 8;

/**
 * Say `1 project` or `2 projects`.
 *
 * @returns the count and the noun.
 * Called by: the section renderers.
 * Calls: count.
 */
const plural = (value: number, noun: string): string => `${count(value)} ${noun}${value === 1 ? '' : 's'}`;

/**
 * The title, window and what the draft is.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: dayKey, dayKeysBetween, plural.
 */
function header(draft: Suggestion, meta: SuggestMeta): string {
	const minor = draft.minor.length ? `, ${plural(draft.minor.length, 'group')} not suggested` : '';
	const weeks = Math.ceil(dayKeysBetween(draft.since, draft.until).length / 7);
	return [
		'# TigerGrid project suggestions',
		'',
		`**${draft.since} – ${draft.until}** · generated ${dayKey(meta.generated)} by tigergrid ${meta.version}`,
		'',
		`${plural(draft.projects.length, 'project')} for ${plural(draft.clients.length, 'client')}${minor}, guessed from the repos sessions wrote in, the folders they ran in, commits, session titles and prompt words. This is a draft: nothing in your settings changed. Edit the JSON next to this file and copy the projects you keep into the settings file’s \`projects\`; projects already there keep their names and clients.`,
		'',
		`**All counts cover this window only** (${plural(weeks, 'week')}; \`-w\` widens it): a session counts when it has a day in it, a commit when it was written in it, by its author date. A repo’s older commits don’t count, so a long-lived repo can show far fewer commits here than \`git rev-list --count\`.`
	].join('\n');
}

/**
 * The overview: one row per project, busiest first, then the clients with their projects.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: table, cell, code, count, plural.
 */
function overview(draft: Suggestion): string {
	const rows = draft.projects.map((project, index) => [
		String(index + 1),
		`[${cell(project.name)}](#${anchor(project, index)})`,
		project.client ? cell(project.client) : '–',
		count(project.evidence.sessions),
		count(project.evidence.prompts),
		fmt(project.evidence.tokens),
		count(project.evidence.writes),
		count(project.evidence.commits),
		count(project.paths.length)
	]);
	// The column the projects are sorted by carries an arrow.
	const columns = (['sessions', 'prompts', 'tokens', 'files', 'commits'] as const).map((key) =>
		key === draft.sort ? `${SORT_COLUMN[key]} ↓` : SORT_COLUMN[key]
	);
	const lines = [
		'## Overview',
		'',
		`Sorted by ${SORT_COLUMN[draft.sort].toLowerCase()}, busiest first; the other counts break ties. \`--sort sessions|prompts|tokens|files|commits\` changes it.`,
		'',
		table(
			['#', 'Project', 'Client', ...columns, 'Paths'],
			[true, false, false, true, true, true, true, true, true],
			rows
		)
	];
	if (draft.clients.length) {
		const clients = draft.clients.map(({ name }) => {
			const projects = draft.projects.filter((project) => project.client === name).length;
			return `${code(name)} (${plural(projects, 'project')})`;
		});
		lines.push(
			'',
			`**Clients:** ${clients.join(' · ')}. A client is the first folder below a git root that holds all of a project’s repos.`
		);
	}
	return lines.join('\n');
}

/**
 * The heading anchor of a project's section: its number and name, as GitHub slugs headings.
 *
 * @returns e.g. `3-tigergrid`.
 * Called by: overview, projectSection.
 * Calls: nothing.
 */
const anchor = (project: SuggestedProject, index: number): string =>
	`${index + 1}-${project.name}`
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.replace(/\s/g, '-');

/**
 * One project: its client, aliases and naming, then its paths with their evidence, its busiest
 * titles and its most distinctive words.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: cell, code, count, table, plural.
 */
function projectSection(project: SuggestedProject, index: number): string {
	const { evidence } = project;
	const facts = [
		`**Client:** ${project.client ? code(project.client) : 'none (its repos sit under different folders)'}`,
		`**Named after:** ${cell(evidence.named)}`
	];
	if (project.aliases.length) facts.push(`**Aliases:** ${project.aliases.map(code).join(', ')}`);
	const lines = [
		`### ${index + 1}. ${cell(project.name)}`,
		'',
		facts.join(' · '),
		'',
		`${plural(evidence.sessions, 'session')}, ${plural(evidence.prompts, 'prompt')}, ${fmt(evidence.tokens)} fresh tokens, ${plural(evidence.writes, 'file')} written, ${plural(evidence.commits, 'commit')}.`
	];
	if (evidence.merged.length) {
		lines.push('', '**Joined in:**', '', ...evidence.merged.map((line) => `- ${cell(line)}`));
	}
	if (evidence.repos.length) {
		lines.push(
			'',
			table(
				['Path', 'Sessions', 'Files written', 'Commits'],
				[false, true, true, true],
				evidence.repos.map((repo) => [code(repo.path), count(repo.sessions), count(repo.writes), count(repo.commits)])
			)
		);
	}
	if (evidence.titles.length) {
		lines.push(
			'',
			'**Busiest sessions:**',
			'',
			...evidence.titles.slice(0, PROJECT_ROWS).map((title) => `- ${cell(title)}`)
		);
	}
	if (evidence.terms.length) lines.push('', `**Distinctive words:** ${evidence.terms.map(code).join(', ')}`);
	return lines.join('\n');
}

/**
 * The groups not suggested as projects, with the reason, then each container's folders whose files
 * no project claimed.
 *
 * @returns the section's Markdown; empty when every group became a project.
 * Called by: suggestionReport.
 * Calls: table, cell, code, count.
 */
function minorSection(draft: Suggestion): string {
	if (!draft.minor.length) return '';
	const lines = [
		'## Not suggested',
		'',
		table(
			['Name', 'Why', 'Sessions', 'Commits', 'Paths'],
			[false, false, true, true, false],
			draft.minor.map((entry) => [
				cell(entry.name),
				cell(entry.why),
				count(entry.sessions),
				count(entry.commits),
				entry.paths.map(code).join(', ')
			])
		)
	];
	for (const entry of draft.minor.filter((item) => item.unclaimed?.length)) {
		lines.push(
			'',
			`### Unclaimed folders in ${cell(entry.name)}`,
			'',
			'Files written here name no project on their path. If a folder is a project, add it to the draft yourself.',
			'',
			table(
				['Folder', 'Files written'],
				[false, true],
				(entry.unclaimed ?? []).map((item) => [code(item.folder), count(item.writes)])
			)
		);
	}
	return lines.join('\n');
}

/**
 * The rule behind the draft, with the parameter values used.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: renderStatement, paramNames.
 */
function ruleSection(meta: SuggestMeta): string {
	const rules = RULES.filter((rule) => rule.command === '--suggest');
	const used = new Set<string>(rules.flatMap((rule) => rule.uses));
	const params = paramNames()
		.filter((name) => used.has(name))
		.map((name) => {
			const spec = PARAMS[name];
			const value = meta.params[name];
			const changed = value === spec.value ? '' : ` (settings file; default ${spec.value})`;
			return `\`${name}\` ${value} ${spec.unit}${changed}`;
		})
		.join(' · ');
	return [
		'## How projects were suggested',
		'',
		...rules.map((rule) => `- **${rule.title}**: ${renderStatement(rule, meta.params)}`),
		'',
		`Parameters: ${params}.`,
		'',
		'The draft names your folders, repos and session titles, so read it before you share it.'
	].join('\n');
}

/**
 * The `--suggest` draft as Markdown.
 *
 * @returns the report, ending in a newline.
 * Called by: cli (`--suggest`), tests.
 * Calls: header, overview, projectSection, minorSection, ruleSection.
 */
export function suggestionReport(draft: Suggestion, meta: SuggestMeta): string {
	const sections = [
		header(draft, meta),
		overview(draft),
		['## Projects', ...draft.projects.map(projectSection)].join('\n\n'),
		minorSection(draft),
		ruleSection(meta)
	];
	return `${sections.filter(Boolean).join('\n\n')}\n`;
}
