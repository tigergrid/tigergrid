import type { GitCommandContract, RecordContract, SourceContract } from './contracts';
import type { ListName, ListSpec, ParamName, ParamSpec, Rule } from './rules';

/** A rule with its statement filled in with the parameter defaults, as the report prints it. */
export interface RenderedRule extends Rule {
	rendered: string;
}

/**
 * Everything a reader needs to reproduce how TigerGrid counts, groups and links, as plain JSON:
 * the rules, their parameters and word lists, and what each source is read for. A release
 * attaches it as `reference.json`; the docs site renders it.
 */
export interface Reference {
	/** The package version that wrote it, e.g. `1.2.0`. */
	version: string;
	/** The git commit it was built from: the full hash in a release, a short one locally, or `dev`. */
	commit: string;
	rules: RenderedRule[];
	params: Record<ParamName, ParamSpec>;
	lists: Record<ListName, ListSpec>;
	/** The issue-reference patterns, as regular-expression source and flags. */
	issuePatterns: Record<string, { source: string; flags: string }>;
	sources: SourceContract[];
	/** Codex's import ledger, a JSON file checked on its own. */
	codexLedger: RecordContract;
	/** Codex's thread index, a JSONL file checked on its own. */
	codexIndex: RecordContract;
	git: { log: GitCommandContract; shortstat: GitCommandContract };
}
