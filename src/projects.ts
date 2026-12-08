import { basename, relative } from 'node:path';
import type { Activity, Commit } from '../types/activity';
import type {
	Counts,
	ModelRow,
	Project,
	ProjectKind,
	ProjectRow,
	Report,
	ReportContext,
	SessionRow
} from '../types/report';
import { DEFAULT_PARAMS } from './rules/params';

// The report's semantic layer: sessions and commits from the window, grouped into projects and
// linked to each other. The rules are worded in src/rules/registry.ts, which the report prints in
// "How this report links things"; their numbers come from the parameters in force.

const MS_PER_MINUTE = 60_000;

/**
 * Whether `path` is `dir` or somewhere below it.
 *
 * @returns true when `path` lies inside `dir`.
 * Called by: buildReport and its helpers.
 * Calls: nothing.
 */
export const inside = (path: string, dir: string): boolean =>
	path === dir || path.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

/**
 * All-zero counts, to add to.
 *
 * @returns a fresh Counts.
 * Called by: buildReport, sumCounts.
 * Calls: nothing.
 */
const zeroCounts = (): Counts => ({
	sessions: 0,
	prompts: 0,
	tokens: 0,
	commits: 0,
	aiCommits: 0,
	inSession: 0,
	added: 0,
	removed: 0
});

/**
 * Add up the counts of several rows or projects.
 *
 * @returns the sums.
 * Called by: buildReport.
 * Calls: zeroCounts.
 */
function sumCounts(parts: Counts[]): Counts {
	const total = zeroCounts();
	for (const part of parts) {
		// Object.keys types its result as string[]; these are exactly Counts' own keys.
		for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += part[key];
	}
	return total;
}

/**
 * Cut a session down to the report window: its prompts, tokens and models on the window's days.
 *
 * @returns the session's row, or null when it did nothing in the window.
 * Called by: buildReport.
 * Calls: nothing.
 */
function windowPart(session: SessionRow['session'], since: string, until: string): SessionRow | null {
	const row: SessionRow = { session, prompts: 0, tokens: 0, models: new Map(), commits: [] };
	let active = false;
	for (const [key, entry] of session.days) {
		if (key < since || key > until) continue;
		active = true;
		row.prompts += entry.prompts;
		row.tokens += entry.tokens;
		for (const [model, tokens] of entry.models) row.models.set(model, (row.models.get(model) ?? 0) + tokens);
	}
	return active ? row : null;
}

/**
 * The stretches of time a session was active: its record times, split wherever no record came
 * for more than `gapMinutes`. A session resumed days later has one stretch per sitting.
 *
 * Implements rule: commit.session
 *
 * @returns [start, end] pairs in epoch milliseconds, in order.
 * Called by: buildReport.
 * Calls: nothing.
 */
export function activeSpans(times: number[], gapMinutes = DEFAULT_PARAMS.gapMinutes): [number, number][] {
	const spans: [number, number][] = [];
	for (const time of [...times].sort((left, right) => left - right)) {
		const last = spans.at(-1);
		if (last && time - last[1] <= gapMinutes * MS_PER_MINUTE) last[1] = time;
		else spans.push([time, time]);
	}
	return spans;
}

/**
 * Group the window's sessions and commits into projects and link each commit to the session it
 * was made in, with the parameters in `context.params` (the defaults when omitted). The rules:
 * - A session belongs to the innermost repo that holds its folder, else to its folder.
 * - A folder that isn't in a repo but holds repos, and that a session ran in, is an umbrella.
 * - A repo or folder belongs to the project of the outermost umbrella or repo above it (or
 *   itself). The home directory and the git scan's roots, and anything above them, never group.
 * - A commit is linked to a session when its author time falls in one of the session's active
 *   stretches (activeSpans) or up to `graceMinutes` after one, and the session's folder is in the
 *   commit's repo or holds it. Of several such sessions, the one with the deepest folder wins,
 *   then the one that started last.
 *
 * Implements rule: session.project, commit.session
 *
 * @returns the projects busiest first, the models used, and the totals.
 * Called by: report.writeMarkdown, tests.
 * Calls: windowPart, activeSpans, inside, zeroCounts, sumCounts, relative, basename.
 */
export function buildReport(activity: Activity, since: string, until: string, context: ReportContext): Report {
	const { gapMinutes, graceMinutes } = context.params ?? DEFAULT_PARAMS;
	// Innermost first, so the first match is the closest repo.
	const repos = [...activity.repos].sort((left, right) => right.length - left.length);
	const repoOf = (folder: string) => repos.find((repo) => inside(folder, repo));
	const canGroup = (dir: string) => dir !== context.home && !activity.roots.some((root) => inside(root, dir));
	const umbrellas = new Set(
		[...activity.sessions.values()]
			.map((session) => session.folder)
			.filter((folder): folder is string => Boolean(folder))
			.filter((folder) => !repoOf(folder) && canGroup(folder))
			.filter((folder) => repos.some((repo) => repo !== folder && inside(repo, folder)))
	);
	const anchors = [...umbrellas, ...repos.filter(canGroup)];

	const projects = new Map<string, Project & { byPath: Map<string, ProjectRow> }>();

	/**
	 * The table row for a repo or folder, creating it and its project on first touch.
	 *
	 * @returns the mutable row.
	 * Called by: buildReport.
	 * Calls: inside, relative, basename, zeroCounts.
	 */
	function rowFor(path: string, isRepo: boolean): { project: Project; row: ProjectRow } {
		const containing = anchors.filter((anchor) => path && inside(path, anchor));
		const projectPath = containing.sort((left, right) => left.length - right.length)[0] ?? path;
		let project = projects.get(projectPath);
		if (!project) {
			let kind: ProjectKind = 'folder';
			if (umbrellas.has(projectPath)) kind = 'umbrella';
			else if (repos.includes(projectPath)) kind = 'repo';
			project = {
				path: projectPath,
				name: projectPath ? basename(projectPath) : '(no folder recorded)',
				kind,
				rows: [],
				sessions: [],
				totals: zeroCounts(),
				models: new Map(),
				byPath: new Map()
			};
			projects.set(projectPath, project);
		}
		let row = project.byPath.get(path);
		if (!row) {
			row = {
				...zeroCounts(),
				path,
				name: relative(projectPath, path) || '.',
				isRepo,
				gone: Boolean(path) && !isRepo && !context.exists(path),
				branches: new Set(),
				issues: new Set()
			};
			project.byPath.set(path, row);
			project.rows.push(row);
		}
		return { project, row };
	}

	const sessions: SessionRow[] = [];
	const spans = new Map<SessionRow, [number, number][]>();
	for (const session of activity.sessions.values()) {
		const part = windowPart(session, since, until);
		if (!part) continue;
		sessions.push(part);
		spans.set(part, activeSpans(session.times, gapMinutes));
		const folder = session.folder ?? '';
		const repo = folder ? repoOf(folder) : undefined;
		const { project, row } = rowFor(repo ?? folder, Boolean(repo));
		row.sessions++;
		row.prompts += part.prompts;
		row.tokens += part.tokens;
		for (const branch of session.branches) row.branches.add(branch);
		for (const [model, tokens] of part.models) project.models.set(model, (project.models.get(model) ?? 0) + tokens);
		project.sessions.push(part);
	}

	/**
	 * The session a commit was made in, by the rules above.
	 *
	 * @returns the session's row, or undefined when no session fits.
	 * Called by: buildReport.
	 * Calls: inside.
	 */
	function sessionOf(commit: Commit): SessionRow | undefined {
		const time = Date.parse(commit.time);
		const fits = sessions.filter((row) => {
			const folder = row.session.folder;
			if (!folder) return false;
			const related = inside(folder, commit.repo) || (inside(commit.repo, folder) && canGroup(folder));
			const during = (spans.get(row) ?? []).some(
				([start, end]) => time >= start && time <= end + graceMinutes * MS_PER_MINUTE
			);
			return related && during;
		});
		return fits.sort(
			(left, right) =>
				(right.session.folder?.length ?? 0) - (left.session.folder?.length ?? 0) ||
				right.session.first.localeCompare(left.session.first)
		)[0];
	}

	for (const commit of activity.commits) {
		if (commit.day < since || commit.day > until) continue;
		const { row } = rowFor(commit.repo, true);
		row.commits++;
		if (commit.ai) row.aiCommits++;
		for (const issue of commit.issues) row.issues.add(issue);
		const lines = context.lines.get(commit.hash);
		row.added += lines?.added ?? 0;
		row.removed += lines?.removed ?? 0;
		const linked = sessionOf(commit);
		if (linked) {
			linked.commits.push(commit);
			row.inSession++;
		}
	}

	const busiest = (left: Counts, right: Counts) => right.prompts - left.prompts || right.commits - left.commits;
	const finished: Project[] = [...projects.values()].map(({ byPath: _byPath, ...project }) => {
		project.rows.sort((left, right) => busiest(left, right) || left.name.localeCompare(right.name));
		project.sessions.sort((left, right) => right.prompts - left.prompts || right.tokens - left.tokens);
		return { ...project, totals: sumCounts(project.rows) };
	});
	finished.sort((left, right) => busiest(left.totals, right.totals) || left.path.localeCompare(right.path));

	const models = new Map<string, ModelRow>();
	for (const { session, models: used } of sessions) {
		for (const [model, tokens] of used) {
			const key = `${session.tool}:${model}`;
			const entry = models.get(key) ?? { model, tool: session.tool, sessions: 0, tokens: 0 };
			entry.sessions++;
			entry.tokens += tokens;
			models.set(key, entry);
		}
	}

	const issues = new Set(
		finished.flatMap((project) =>
			project.rows.flatMap((row) =>
				[...row.issues].map((issue) => (issue.startsWith('#') ? `${row.path}${issue}` : issue))
			)
		)
	);
	return {
		since,
		until,
		projects: finished,
		models: [...models.values()].sort((left, right) => right.tokens - left.tokens),
		totals: sumCounts(finished.map((project) => project.totals)),
		issues: issues.size
	};
}
