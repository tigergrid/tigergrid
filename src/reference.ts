import type { Reference } from '../types/reference';
import { CLAUDE_CONTRACT } from './contracts/claude';
import { CODEX_CONTRACT, CODEX_INDEX, CODEX_LEDGER } from './contracts/codex';
import { GIT_LOG, GIT_SHORTSTAT } from './contracts/git';
import { ISSUE_PATTERNS, LISTS } from './rules/dictionaries';
import { DEFAULT_PARAMS, PARAMS } from './rules/params';
import { renderStatement, RULES } from './rules/registry';

// The rules registry and the source contracts as one JSON document: what a release attaches as
// reference.json (scripts/reference.ts), and what the docs site renders. Built from the same
// definitions the code runs on, so the docs can't describe anything the release doesn't do.

/**
 * The reference for this build.
 *
 * @returns plain data (no RegExp, Map or function), ready for JSON.stringify.
 * Called by: scripts/reference.ts, tests.
 * Calls: renderStatement.
 */
export function buildReference(version: string, commit: string): Reference {
	const issuePatterns = Object.fromEntries(
		Object.entries(ISSUE_PATTERNS).map(([name, pattern]) => [name, { source: pattern.source, flags: pattern.flags }])
	);
	return {
		version,
		commit,
		rules: RULES.map((rule) => ({ ...rule, rendered: renderStatement(rule, DEFAULT_PARAMS) })),
		params: { ...PARAMS },
		lists: { ...LISTS },
		issuePatterns,
		sources: [CLAUDE_CONTRACT, CODEX_CONTRACT],
		codexLedger: CODEX_LEDGER,
		codexIndex: CODEX_INDEX,
		git: { log: GIT_LOG, shortstat: GIT_SHORTSTAT }
	};
}
