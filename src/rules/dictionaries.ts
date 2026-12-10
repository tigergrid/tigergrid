import type { ListName, ListSpec } from '../../types/rules';

// The word lists and patterns the rules match against (src/rules/registry.ts). Code builds its
// matchers from these; the report prints the lists a rule names.

export const LISTS: Readonly<Record<ListName, ListSpec>> = {
	aiCoAuthors: {
		items: ['claude', 'anthropic', 'codex', 'openai', 'copilot', 'cursor', 'gemini', 'aider', 'devin'],
		meaning: 'A `Co-authored-by` trailer naming one of these marks a commit an agent co-authored.'
	},
	aiFooters: {
		items: ['claude code', 'codex', 'cursor'],
		meaning: 'A “Generated with” footer naming one of these marks a commit an agent co-authored.'
	},
	skipDirs: {
		items: ['node_modules', 'vendor', 'dist', 'build', '.venv', 'Pods', 'DerivedData', 'target'],
		meaning: 'Dependency and build folders the repo scan never enters.'
	},
	writeTools: {
		items: ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'],
		meaning: 'Claude Code tools whose calls write a file: their path counts as written by the session.'
	},
	genericNames: {
		items: [
			'org',
			'docs',
			'doc',
			'web',
			'api',
			'apis',
			'app',
			'apps',
			'site',
			'www',
			'services',
			'service',
			'server',
			'client',
			'libs',
			'lib',
			'packages',
			'design',
			'data',
			'config',
			'configs',
			'scripts',
			'tools',
			'utils',
			'common',
			'core',
			'shared',
			'infra',
			'notes',
			'research',
			'experiments',
			'files',
			'worktree',
			'worktrees'
		],
		meaning: 'Folder names that say nothing about the product: such a folder groups only with its siblings.'
	},
	containerNames: {
		items: ['org', 'docs', 'doc', 'notes', 'wiki', 'handbook', 'knowledge', 'research'],
		meaning:
			'Names of repos that cover several products, like a company’s strategy or notes repo: their files count for the products their folders name.'
	},
	stopWords: {
		items: [
			'about',
			'after',
			'again',
			'also',
			'and',
			'any',
			'are',
			'because',
			'been',
			'before',
			'being',
			'both',
			'but',
			'can',
			'cannot',
			'could',
			'did',
			'does',
			'doing',
			'done',
			'each',
			'even',
			'every',
			'few',
			'for',
			'from',
			'further',
			'had',
			'has',
			'have',
			'having',
			'haven',
			'her',
			'here',
			'him',
			'his',
			'how',
			'into',
			'its',
			'just',
			'let',
			'like',
			'make',
			'more',
			'most',
			'much',
			'must',
			'need',
			'not',
			'now',
			'only',
			'other',
			'our',
			'out',
			'over',
			'please',
			'same',
			'see',
			'should',
			'some',
			'such',
			'than',
			'that',
			'the',
			'their',
			'them',
			'then',
			'there',
			'these',
			'they',
			'this',
			'those',
			'through',
			'too',
			'under',
			'until',
			'use',
			'very',
			'want',
			'was',
			'way',
			'were',
			'what',
			'when',
			'where',
			'which',
			'while',
			'who',
			'why',
			'will',
			'with',
			'would',
			'yes',
			'you',
			'your',
			'don',
			'doesn',
			'isn',
			'okay',
			'think',
			'still',
			'already',
			'currently',
			'proceed'
		],
		meaning: 'Common English words, never a product’s distinctive term.'
	}
};

/**
 * GitHub-style issue references, as TigerGrid hq's matching reads them: an issue URL,
 * `owner/repo#12`, and a bare `#12` or `GH-12`. Global, for `matchAll` and `replace`.
 */
export const ISSUE_PATTERNS = {
	url: /github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/g,
	crossRepo: /(?<![\w/.-])([\w.-]+\/[\w.-]+)#(\d+)\b/g,
	bare: /(?<![\w/])(?:#|GH-)(\d+)\b/gi
} as const;

/**
 * Escape text for use inside a regular expression.
 *
 * @returns `text` with every regex metacharacter backslashed.
 * Called by: aiMarkers.
 * Calls: nothing.
 */
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The matcher for agent trailers and footers, built from `aiCoAuthors` and `aiFooters`.
 *
 * Implements rule: commit.ai
 *
 * @returns a case-insensitive RegExp, not global (safe for repeated `test`).
 * Called by: sources/git (module top level), tests.
 * Calls: escapeRegex.
 */
export function aiMarkers(): RegExp {
	const coAuthors = LISTS.aiCoAuthors.items.map(escapeRegex).join('|');
	const footers = LISTS.aiFooters.items.map(escapeRegex).join('|');
	return new RegExp(`co-authored-by:[^\\n]*(${coAuthors})|generated with \\[?(${footers})`, 'i');
}
