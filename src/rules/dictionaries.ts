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
