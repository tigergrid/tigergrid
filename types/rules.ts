/** The tunable numbers behind the rules; `src/rules/params.ts` holds their defaults. */
export type ParamName =
	| 'gapMinutes'
	| 'graceMinutes'
	| 'repoScanDepth'
	| 'shortIdLength'
	| 'suggestMinSessions'
	| 'suggestMinCommits'
	| 'suggestJoinPercent';

/** The parameter values in force: the defaults, with any the settings file overrides. */
export type Params = Record<ParamName, number>;

/** One tunable number: its default, what it decides, and where the default comes from. */
export interface ParamSpec {
	/** The default. */
	value: number;
	unit: 'minutes' | 'folders' | 'characters' | 'sessions' | 'commits' | 'percent';
	/** What the number decides, in one sentence. */
	meaning: string;
	/** Where the default comes from: a convention, a measurement or a fit, with its date. */
	provenance: string;
	/** The smallest value the settings file may set. */
	min: number;
}

/** The word lists the rules match against; `src/rules/dictionaries.ts` holds them. */
export type ListName =
	'aiCoAuthors' | 'aiFooters' | 'skipDirs' | 'writeTools' | 'genericNames' | 'containerNames' | 'stopWords';

/** One word list and what it is for. */
export interface ListSpec {
	items: readonly string[];
	/** What a match means, in one sentence. */
	meaning: string;
}

/** The rules the report applies, by stable id. */
export type RuleId =
	| 'session.identity'
	| 'prompt.human'
	| 'tokens.fresh'
	| 'repo.scan'
	| 'session.project'
	| 'commit.session'
	| 'commit.ai'
	| 'commit.issue'
	| 'session.short-id'
	| 'session.title'
	| 'session.writes'
	| 'suggest.product';

/**
 * One rule: what the report prints for it, and the parameters and lists its statement names.
 * The code that applies a rule says so in its JSDoc with `Implements rule: <id>`.
 */
export interface Rule {
	id: RuleId;
	/** The bold label the report prints it under, e.g. `Commit → session`. */
	title: string;
	/** The rule in a reader's words; `{name}` is replaced by a parameter's value or a list's items. */
	statement: string;
	/** Every parameter and list the statement names, each exactly once. */
	uses: readonly (ParamName | ListName)[];
	/** The flag whose output the rule shapes (`--suggest`); without one, it shapes the report. */
	command?: string;
}

/** The `rules` key of the settings file. */
export interface RulesConfig {
	/** Parameters to set instead of their defaults. */
	params?: Partial<Params>;
}
