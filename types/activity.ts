import type { Tool } from './days';

/** What one session did on one local calendar day. */
export interface SessionDay {
	prompts: number;
	/** Fresh tokens, as in Day.tokens. */
	tokens: number;
	/** Model → fresh tokens it used that day. */
	models: Map<string, number>;
}

/**
 * One agent session, kept whole for the Markdown report: where it ran, when, and what it did
 * per day. Sub-agent work is folded into the session that started it.
 */
export interface Session {
	id: string;
	tool: Tool;
	/** The working directory of its first record that names one; undefined when none does. */
	folder?: string;
	/** Git branches the transcripts recorded (Claude Code only; Codex doesn't record them). */
	branches: Set<string>;
	/** ISO timestamps of its first and last record. */
	first: string;
	last: string;
	/** Epoch milliseconds of every record, unsorted: when the session was actually active. */
	times: number[];
	/** Day key → that day's activity. */
	days: Map<string, SessionDay>;
	/** The thread's title, when its tool recorded one (rule session.title). */
	title?: string;
	/** Absolute path → how many times the agent wrote that file (rule session.writes). */
	writes: Map<string, number>;
	/**
	 * Word → how often it appears in the session's human prompts, case kept (`TigerGrid`, `flows`).
	 * Counts only: the prompt text itself is never kept.
	 */
	terms: Map<string, number>;
}

/** One of the user's commits, kept whole for the Markdown report. */
export interface Commit {
	hash: string;
	/** Absolute path of the repo it was read from (the first one, for history that clones share). */
	repo: string;
	/** Author date, ISO. */
	time: string;
	/** Local day key of `time`. */
	day: string;
	/** First line of the message. */
	subject: string;
	/** Carries an agent trailer or footer (the `ai` metric). */
	ai: boolean;
	/** Issue references in the message, e.g. `#12` or `acme/api#12`. */
	issues: string[];
}

/** Lines a commit added and removed (`git log --shortstat`). */
export interface LineStats {
	added: number;
	removed: number;
}

/** Everything the loaders record beyond the per-day counts: the raw material of the Markdown report. */
export interface Activity {
	/** `<tool>:<session id>` → the session. */
	sessions: Map<string, Session>;
	commits: Commit[];
	/** Every repo the git scan found, absolute. */
	repos: string[];
	/** The directories the git scan searched, absolute. */
	roots: string[];
	/** The `git log --author` patterns the scan used; empty means every author. */
	authors: string[];
}
