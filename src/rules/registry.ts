import type { ListName, ParamName, Params, Rule } from '../../types/rules';
import { LISTS } from './dictionaries';
import { PARAMS } from './params';

// Every rule behind the report's numbers and links, in the order the report prints them. A rule's
// logic stays in code, whose JSDoc names it (`Implements rule: <id>`); its wording lives only
// here, so the report ("How this report links things") can't drift from what the code does.
// test/rules.test.ts checks that every rule is implemented and every parameter and list is used.

export const RULES: readonly Rule[] = [
	{
		id: 'session.identity',
		title: 'Session',
		statement:
			'one agent conversation, by the id its tool records (Claude Code’s `sessionId`, Codex’s `session_meta` id). A sub-agent’s records count toward the session that started it.',
		uses: []
	},
	{
		id: 'prompt.human',
		title: 'Prompt',
		statement:
			'a message a person typed. In Claude Code: a user message that isn’t a tool result, a slash-command echo, a task notification, a meta message or a sub-agent’s. In Codex: a turn started outside a sub-agent thread.',
		uses: []
	},
	{
		id: 'tokens.fresh',
		title: 'Fresh tokens',
		statement:
			'uncached input + cache writes + output; cache reads aren’t counted. One API response is counted once, however many lines repeat it.',
		uses: []
	},
	{
		id: 'repo.scan',
		title: 'Repos',
		statement:
			'git repos up to {repoScanDepth} folders below each directory the scan starts from, and their submodules at any depth. Dot-folders and {skipDirs} are skipped.',
		uses: ['repoScanDepth', 'skipDirs']
	},
	{
		id: 'session.project',
		title: 'Session → project',
		statement:
			'the folder the session ran in, taken up to the innermost repo that holds it. A folder that isn’t in a repo but holds repos, and that a session ran in, is a project with those repos in it. The home directory and the directories the git scan starts from never group repos.',
		uses: []
	},
	{
		id: 'commit.session',
		title: 'Commit → session',
		statement:
			'the commit’s author time falls while the session was active, or up to {graceMinutes} minutes after, and the session ran in the commit’s repo or in a folder that holds it. A session is active from one record to the next unless {gapMinutes} minutes pass without one, so a session resumed days later doesn’t claim the commits in between. Of several such sessions, the one in the deepest folder wins, then the one that started last.',
		uses: ['graceMinutes', 'gapMinutes']
	},
	{
		id: 'commit.ai',
		title: 'AI co-authored',
		statement:
			'the message has a `Co-authored-by` trailer naming {aiCoAuthors}, or a “Generated with” footer naming {aiFooters}.',
		uses: ['aiCoAuthors', 'aiFooters']
	},
	{
		id: 'commit.issue',
		title: 'Issue',
		statement: '`#12`, `GH-12`, `owner/repo#12` or a GitHub issue URL in the commit message.',
		uses: []
	},
	{
		id: 'session.short-id',
		title: 'Session ids',
		statement: 'shortened to {shortIdLength} characters; the session and commit tables share them.',
		uses: ['shortIdLength']
	}
];

/** `{name}` in a statement. */
const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Whether a placeholder names a parameter (as opposed to a list).
 *
 * @returns true for a ParamName.
 * Called by: renderStatement.
 * Calls: nothing.
 */
const isParam = (name: ParamName | ListName): name is ParamName => name in PARAMS;

/**
 * The names a statement's placeholders refer to, in order.
 *
 * @returns the names between braces, repeats kept.
 * Called by: tests.
 * Calls: nothing.
 */
export const placeholders = (statement: string): string[] =>
	[...statement.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');

/**
 * A rule's statement with its placeholders filled: a parameter by its value in force, a list by
 * its items in backticks, joined with commas.
 *
 * @returns the statement as the report prints it.
 * Called by: markdown.rules, tests.
 * Calls: isParam.
 */
export function renderStatement(rule: Rule, params: Params): string {
	return rule.statement.replace(PLACEHOLDER, (whole, name: string) => {
		const used = rule.uses.find((entry) => entry === name);
		if (!used) return whole;
		if (isParam(used)) return String(params[used]);
		const items = LISTS[used].items.map((item) => `\`${item}\``);
		return items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : (items[0] ?? '');
	});
}
