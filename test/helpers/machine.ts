import type { Activity, Commit, Session } from '../../types/activity';
import type { Tool } from '../../types/days';
import type { Report } from '../../types/report';
import { emptyActivity } from '../../src/activity';
import { buildReport } from '../../src/projects';

// The report's semantic layer on a hand-built machine: a folder `org` holding two repos (one
// session in the folder, one inside a repo), a folder that's gone, a session in the home
// directory, a repo with a repo nested in it, and a session that recorded no folder.

export const HOME = '/home/u';
export const ORG = `${HOME}/dev/org`;
const API = `${ORG}/api`;
const WEB = `${ORG}/web`;
const SOLO = `${HOME}/dev/solo`;
const SUB = `${SOLO}/sub`;

/**
 * A session with one day of activity and records at the given UTC times on 2026-09-08 (`HH:MM`).
 *
 * @returns the session.
 * Called by: the machine below.
 * Calls: nothing.
 */
function session(
	tool: Tool,
	id: string,
	folder: string | undefined,
	day: string,
	activity: { prompts: number; tokens: number; model?: string },
	clocks: string[]
): Session {
	const times = clocks.map((clock) => Date.parse(`2026-09-08T${clock}:00Z`));
	const models = new Map(activity.model ? [[activity.model, activity.tokens]] : []);
	return {
		id,
		tool,
		folder,
		branches: new Set(['main']),
		first: new Date(Math.min(...times)).toISOString(),
		last: new Date(Math.max(...times)).toISOString(),
		times,
		days: new Map([[day, { prompts: activity.prompts, tokens: activity.tokens, models }]]),
		writes: new Map(),
		terms: new Map()
	};
}

/**
 * A commit at a UTC time on `day`.
 *
 * @returns the commit.
 * Called by: the machine below.
 * Calls: nothing.
 */
function commit(hash: string, repo: string, day: string, clock: string, extra: Partial<Commit> = {}): Commit {
	return { hash, repo, time: `${day}T${clock}:00Z`, day, subject: `commit ${hash}`, ai: false, issues: [], ...extra };
}

export const machine: Activity = { ...emptyActivity(), repos: [API, WEB, SOLO, SUB], roots: [HOME], authors: [] };
const sessions = [
	session('claude', 'in-org', ORG, '2026-09-08', { prompts: 5, tokens: 500, model: 'm1' }, [
		'10:00',
		'10:20',
		'10:40',
		'11:00'
	]),
	session('claude', 'in-api', `${API}/src`, '2026-09-08', { prompts: 3, tokens: 300, model: 'm2' }, [
		'10:00',
		'10:30',
		'14:00',
		'14:10'
	]),
	session('codex', 'in-old', `${ORG}/old`, '2026-09-09', { prompts: 2, tokens: 0 }, ['09:00']),
	session('claude', 'at-home', HOME, '2026-09-08', { prompts: 1, tokens: 0 }, [
		'10:00',
		'10:25',
		'10:50',
		'11:15',
		'11:40',
		'12:00'
	]),
	session('claude', 'too-old', API, '2026-08-01', { prompts: 9, tokens: 0 }, ['10:00']),
	session('claude', 'nowhere', undefined, '2026-09-09', { prompts: 1, tokens: 0 }, ['09:00'])
];
for (const entry of sessions) machine.sessions.set(`${entry.tool}:${entry.id}`, entry);
machine.commits = [
	commit('c1', API, '2026-09-08', '10:15', { ai: true }),
	commit('c2', WEB, '2026-09-08', '10:45'),
	commit('c3', API, '2026-09-08', '12:00'),
	commit('c4', API, '2026-09-08', '14:30'),
	commit('c5', SUB, '2026-09-10', '09:00', { ai: true, issues: ['#3', 'acme/x#4'] }),
	commit('c6', SOLO, '2026-08-01', '09:00'),
	commit('c7', API, '2026-09-09', '09:00', { issues: ['#3'] })
];

/**
 * The machine's report for 2026-09-01 – 2026-09-12: `org/old` is gone, and c1 changed 12 lines.
 *
 * @returns the report.
 * Called by: test/projects.test.ts, test/markdown.test.ts.
 * Calls: buildReport.
 */
export const machineReport = (): Report =>
	buildReport(machine, '2026-09-01', '2026-09-12', {
		home: HOME,
		exists: (path) => path !== `${ORG}/old`,
		lines: new Map([['c1', { added: 10, removed: 2 }]])
	});
