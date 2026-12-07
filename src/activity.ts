import type { Activity, Session, SessionDay } from '../types/activity';
import type { Tool } from '../types/days';

// The session and commit records behind the Markdown report. The loaders fill them in the same
// pass that counts the per-day totals, so both come from the same records.

/**
 * An empty record set for the loaders to fill.
 *
 * @returns sessions and commits with nothing in them yet.
 * Called by: load.loadSources, the loaders (as their default), tests.
 * Calls: nothing.
 */
export const emptyActivity = (): Activity => ({ sessions: new Map(), commits: [], repos: [], roots: [], authors: [] });

/**
 * Get a session, creating it on first touch, stretch its first/last times to `timestamp` and
 * note the record's time.
 *
 * @returns the mutable session stored in `activity` under `<tool>:<id>`.
 * Called by: loadClaude, loadCodex.
 * Calls: nothing.
 */
export function touchSession(activity: Activity, tool: Tool, id: string, timestamp: string): Session {
	const key = `${tool}:${id}`;
	let session = activity.sessions.get(key);
	if (!session) {
		session = { id, tool, branches: new Set(), first: timestamp, last: timestamp, times: [], days: new Map() };
		activity.sessions.set(key, session);
	}
	if (timestamp < session.first) session.first = timestamp;
	if (timestamp > session.last) session.last = timestamp;
	const time = Date.parse(timestamp);
	if (Number.isFinite(time)) session.times.push(time);
	return session;
}

/**
 * Get a session's activity on one day, creating an empty one on first touch.
 *
 * @returns the mutable SessionDay for `key`.
 * Called by: loadClaude, loadCodex.
 * Calls: nothing.
 */
export function sessionDay(session: Session, key: string): SessionDay {
	let found = session.days.get(key);
	if (!found) {
		found = { prompts: 0, tokens: 0, models: new Map() };
		session.days.set(key, found);
	}
	return found;
}

/**
 * Count `tokens` against a session's day and the model that used them. Placeholder model names
 * (`<synthetic>`, for messages Claude Code writes itself) and missing ones count under no model.
 *
 * @returns nothing; mutates `entry`.
 * Called by: loadClaude, loadCodex.
 * Calls: nothing.
 */
export function addTokens(entry: SessionDay, tokens: number, model: string | undefined) {
	entry.tokens += tokens;
	if (model && !model.startsWith('<')) entry.models.set(model, (entry.models.get(model) ?? 0) + tokens);
}

// GitHub-style references, as TigerGrid hq's matching reads them: owner/repo#12, #12, GH-12 and issue URLs.
const ISSUE_URL = /github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/g;
const CROSS_REPO = /(?<![\w/.-])([\w.-]+\/[\w.-]+)#(\d+)\b/g;
const BARE = /(?<![\w/])(?:#|GH-)(\d+)\b/gi;

/**
 * The issue references in a commit message, in order, without repeats: `owner/repo#12` for a
 * qualified one (an issue URL included), `#12` for a bare `#12` or `GH-12`.
 *
 * @returns the references as text; none when the message has no reference.
 * Called by: loadGit, tests.
 * Calls: nothing.
 */
export function issueRefs(message: string): string[] {
	const refs = new Set<string>();
	for (const match of message.matchAll(ISSUE_URL)) refs.add(`${match[1]}#${Number(match[2])}`);
	// Drop the URLs first, so their `owner/repo/issues/12` doesn't also read as a bare reference.
	const rest = message.replace(ISSUE_URL, ' ');
	for (const match of rest.matchAll(CROSS_REPO)) refs.add(`${match[1]}#${Number(match[2])}`);
	for (const match of rest.replace(CROSS_REPO, ' ').matchAll(BARE)) {
		if (Number(match[1]) > 0) refs.add(`#${Number(match[1])}`);
	}
	return [...refs];
}
