import type { SuggestedProduct, Suggestion, SuggestMeta, SuggestSort } from '../types/suggest';
import { dayKey, dayKeysBetween } from './days';
import { fmt } from './grid';
import { cell, code, count, table } from './markdown';
import { PARAMS, paramNames } from './rules/params';
import { renderStatement, RULES } from './rules/registry';

// The `--suggest` draft as a Markdown report, written next to its JSON: an overview table, one
// section per product with its evidence, what wasn't suggested and why, and the rule that made it.
// The JSON is what to edit; this is what to read first.

/** Each sort key's overview column. */
const SORT_COLUMN: Record<SuggestSort, string> = {
	sessions: 'Sessions',
	prompts: 'Prompts',
	tokens: 'Tokens',
	files: 'Files written',
	commits: 'Commits'
};

/** How many titles and words a product section shows: the draft's own limit. */
const PRODUCT_ROWS = 8;

/**
 * Say `1 product` or `2 products`.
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
		'# TigerGrid product suggestions',
		'',
		`**${draft.since} – ${draft.until}** · generated ${dayKey(meta.generated)} by tigergrid ${meta.version}`,
		'',
		`${plural(draft.products.length, 'product')} for ${plural(draft.clients.length, 'client')}${minor}, guessed from the repos sessions wrote in, the folders they ran in, commits, session titles and prompt words. This is a draft: nothing in your settings changed. Edit the JSON next to this file and copy the products you keep into the settings file’s \`products\`; products already there keep their names and clients.`,
		'',
		`**All counts cover this window only** (${plural(weeks, 'week')}; \`-w\` widens it): a session counts when it has a day in it, a commit when it was written in it, by its author date. A repo’s older commits don’t count, so a long-lived repo can show far fewer commits here than \`git rev-list --count\`.`
	].join('\n');
}

/**
 * The overview: one row per product, busiest first, then the clients with their products.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: table, cell, code, count, plural.
 */
function overview(draft: Suggestion): string {
	const rows = draft.products.map((product, index) => [
		String(index + 1),
		`[${cell(product.name)}](#${anchor(product, index)})`,
		product.client ? cell(product.client) : '–',
		count(product.evidence.sessions),
		count(product.evidence.prompts),
		fmt(product.evidence.tokens),
		count(product.evidence.writes),
		count(product.evidence.commits),
		count(product.paths.length)
	]);
	// The column the products are sorted by carries an arrow.
	const columns = (['sessions', 'prompts', 'tokens', 'files', 'commits'] as const).map((key) =>
		key === draft.sort ? `${SORT_COLUMN[key]} ↓` : SORT_COLUMN[key]
	);
	const lines = [
		'## Overview',
		'',
		`Sorted by ${SORT_COLUMN[draft.sort].toLowerCase()}, busiest first; the other counts break ties. \`--sort sessions|prompts|tokens|files|commits\` changes it.`,
		'',
		table(
			['#', 'Product', 'Client', ...columns, 'Paths'],
			[true, false, false, true, true, true, true, true, true],
			rows
		)
	];
	if (draft.clients.length) {
		const clients = draft.clients.map(({ name }) => {
			const products = draft.products.filter((product) => product.client === name).length;
			return `${code(name)} (${plural(products, 'product')})`;
		});
		lines.push(
			'',
			`**Clients:** ${clients.join(' · ')}. A client is the first folder below a git root that holds all of a product’s repos.`
		);
	}
	return lines.join('\n');
}

/**
 * The heading anchor of a product's section: its number and name, as GitHub slugs headings.
 *
 * @returns e.g. `3-tigergrid`.
 * Called by: overview, productSection.
 * Calls: nothing.
 */
const anchor = (product: SuggestedProduct, index: number): string =>
	`${index + 1}-${product.name}`
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, '')
		.replace(/\s/g, '-');

/**
 * One product: its client, aliases and naming, then its paths with their evidence, its busiest
 * titles and its most distinctive words.
 *
 * @returns the section's Markdown.
 * Called by: suggestionReport.
 * Calls: cell, code, count, table, plural.
 */
function productSection(product: SuggestedProduct, index: number): string {
	const { evidence } = product;
	const facts = [
		`**Client:** ${product.client ? code(product.client) : 'none (its repos sit under different folders)'}`,
		`**Named after:** ${cell(evidence.named)}`
	];
	if (product.aliases.length) facts.push(`**Aliases:** ${product.aliases.map(code).join(', ')}`);
	const lines = [
		`### ${index + 1}. ${cell(product.name)}`,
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
			...evidence.titles.slice(0, PRODUCT_ROWS).map((title) => `- ${cell(title)}`)
		);
	}
	if (evidence.terms.length) lines.push('', `**Distinctive words:** ${evidence.terms.map(code).join(', ')}`);
	return lines.join('\n');
}

/**
 * The groups not suggested as products, with the reason, then each container's folders whose files
 * no product claimed.
 *
 * @returns the section's Markdown; empty when every group became a product.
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
			'Files written here name no product on their path. If a folder is a product, add it to the draft yourself.',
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
		'## How products were suggested',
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
 * Calls: header, overview, productSection, minorSection, ruleSection.
 */
export function suggestionReport(draft: Suggestion, meta: SuggestMeta): string {
	const sections = [
		header(draft, meta),
		overview(draft),
		['## Products', ...draft.products.map(productSection)].join('\n\n'),
		minorSection(draft),
		ruleSection(meta)
	];
	return `${sections.filter(Boolean).join('\n\n')}\n`;
}
