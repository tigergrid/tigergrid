import type { ParamName, Params, ParamSpec } from '../../types/rules';

// Every tunable number behind the rules (src/rules/registry.ts), with its unit, what it decides
// and where its default comes from. Code reads the values in force (`Params`), never a literal;
// the settings file may override them (`rules.params`), and the report prints what was used.

export const PARAMS: Readonly<Record<ParamName, ParamSpec>> = {
	gapMinutes: {
		value: 30,
		unit: 'minutes',
		meaning: 'The longest quiet gap within one sitting of a session: a longer one starts a new sitting.',
		provenance:
			'Convention: the web-analytics session timeout. Measured 2026-12-08 on one developer’s Claude prompts: ' +
			'gaps of 20–30 min 65, 30–45 min 66, 45–60 min 26, no clear valley.',
		min: 1
	},
	graceMinutes: {
		value: 30,
		unit: 'minutes',
		meaning: 'How long after a sitting ends a commit still counts as made during it.',
		provenance: 'Convention: equal to gapMinutes, the time to review and commit what a sitting produced.',
		min: 0
	},
	repoScanDepth: {
		value: 4,
		unit: 'folders',
		meaning: 'How many folders below each scan root the search for git repos goes; submodules are found at any depth.',
		provenance:
			'Convention: deep enough for ~/develop/<org>/<group>/<repo>, shallow enough to scan a home folder fast.',
		min: 1
	},
	shortIdLength: {
		value: 8,
		unit: 'characters',
		meaning: 'How many characters of a session id the report prints.',
		provenance: 'Convention: git’s short hash; unique among one machine’s sessions in practice.',
		min: 4
	},
	suggestMinSessions: {
		value: 2,
		unit: 'sessions',
		meaning:
			'A suggested product needs this many sessions (or suggestMinCommits commits); smaller ones are listed as minor.',
		provenance: 'Convention: one session is a visit, two are work.',
		min: 1
	},
	suggestMinCommits: {
		value: 5,
		unit: 'commits',
		meaning: 'A suggested product needs this many commits in the window (or suggestMinSessions sessions).',
		provenance: 'Convention: a handful of commits is a repo someone works in, not a one-off clone.',
		min: 1
	},
	suggestJoinPercent: {
		value: 33,
		unit: 'percent',
		meaning:
			'A suggested product joins a busier one when at least this share of its sessions name the busier one in a title or prompt.',
		provenance: 'Convention: one session in three; to be checked against hand-labelled sessions.',
		min: 1
	}
};

/**
 * The parameter names, in registry order.
 *
 * @returns every ParamName.
 * Called by: defaultParams, config.readRules, markdown.rules, tests.
 * Calls: nothing.
 */
export function paramNames(): ParamName[] {
	// Object.keys types its result as string[]; these are exactly PARAMS' own keys.
	return Object.keys(PARAMS) as ParamName[];
}

/**
 * The defaults as values.
 *
 * @returns a fresh Params with every default.
 * Called by: resolveParams, module top level (DEFAULT_PARAMS).
 * Calls: paramNames.
 */
function defaultParams(): Params {
	// Filled for every name just below; Object.fromEntries can't know that.
	return Object.fromEntries(paramNames().map((name) => [name, PARAMS[name].value])) as Params;
}

/** The defaults, for code that runs without a settings file (tests, the library). */
export const DEFAULT_PARAMS: Readonly<Params> = Object.freeze(defaultParams());

/**
 * The values in force: the defaults, with `overrides` (already checked by config.ts) on top.
 *
 * @returns a fresh Params.
 * Called by: cli (main), tests.
 * Calls: defaultParams.
 */
export const resolveParams = (overrides: Partial<Params> = {}): Params => ({ ...defaultParams(), ...overrides });
