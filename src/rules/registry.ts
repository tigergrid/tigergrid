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
	},
	{
		id: 'session.title',
		title: 'Session title',
		statement:
			'in Claude Code the last `custom-title` record (a rename), else the last `ai-title`; in Codex the last `thread_name` for the thread in `session_index.jsonl`. A session without one has no title.',
		uses: []
	},
	{
		id: 'session.writes',
		title: 'Files a session wrote',
		statement:
			'the path of every Claude Code {writeTools} call, and every file a Codex `apply_patch` adds, updates or deletes, relative paths taken from the thread’s folder. Files changed through shell commands aren’t seen.',
		uses: ['writeTools']
	},
	{
		id: 'suggest.product',
		title: 'Suggested products',
		statement:
			'each session’s evidence falls on the repos it wrote files in, by share of its writes; a session that wrote none counts for its folder when that is in a repo, holds repos or lies below a directory the git scan starts from. Commits count for their repo. Repos whose folder names start alike (`flows`, `flows-cloud`) form one product, except names like {genericNames}, which group only with their siblings. A repo named like {containerNames} is a container, not a product: a file written in it counts for the product named by the shallowest folder on its path that is that product’s name or ends with it (`02.TigerFlows` → Flows); its other files, sessions and commits stay with its client, and the draft lists the folders no product claimed. A product is named after the spelling of its folder name its titles and prompts use most. Products with the same name join, a folder joins the repos it holds when one name contains the other, and a product joins a busier one when {suggestJoinPercent}% of its sessions name it. Fewer than {suggestMinSessions} sessions and {suggestMinCommits} commits make a product minor; containers and folders holding several products are listed as minor too. A product’s client is the first folder below the scan’s start that holds all its repos, archives aside. Its distinctive words leave out {stopWords}. Products named in the settings file come first: they take the repos and folders below their paths and those named like them or an alias, a group named like them or an alias joins them, and they keep their name and client, are never minor and never join another.',
		uses: [
			'genericNames',
			'containerNames',
			'suggestJoinPercent',
			'suggestMinSessions',
			'suggestMinCommits',
			'stopWords'
		],
		command: '--suggest'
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
