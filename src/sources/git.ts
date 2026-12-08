import { spawn } from 'node:child_process';
import { existsSync, type Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import type { Activity, LineStats } from '../../types/activity';
import type { Days } from '../../types/days';
import { emptyActivity, issueRefs } from '../activity';
import {
	FIELD_SEPARATOR,
	GIT_LOG,
	GIT_SHORTSTAT,
	RECORD_SEPARATOR,
	SHORTSTAT,
	SUBMODULE_PATHS
} from '../contracts/git';
import { day, dayKey, keyOfTimestamp } from '../days';
import { aiMarkers, LISTS } from '../rules/dictionaries';
import { DEFAULT_PARAMS } from '../rules/params';

// Trailers and footers that agents add to the commits they author (rule commit.ai).
const AI_MARKERS = aiMarkers();

const SKIP = new Set(LISTS.skipDirs.items);

/**
 * The checked-out submodules of `repo`, and theirs, at any depth: the paths listed in each
 * `.gitmodules` that have a `.git` of their own. Submodules that were never initialised have no
 * history here and are skipped, as are paths that point outside the repo (`..`, absolute), so a
 * hostile `.gitmodules` can't send the scan in a loop.
 *
 * @returns absolute paths of the submodules; none if there's no `.gitmodules`.
 * Called by: findRepos, submodules (recursion).
 * Calls: gitOutput (git config), existsSync, submodules.
 */
async function submodules(repo: string): Promise<string[]> {
	if (!existsSync(join(repo, '.gitmodules'))) return [];
	const listed = await gitOutput(repo, ['config', '--file', '.gitmodules', '--get-regexp', SUBMODULE_PATHS]);
	const paths = listed
		.split('\n')
		.filter((line) => line.includes(' '))
		// Each line is `submodule.<name>.path <path>`; the path may contain spaces.
		.map((line) => join(repo, line.slice(line.indexOf(' ') + 1)))
		.filter((path) => {
			const inside = relative(repo, path);
			return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
		})
		.filter((path) => existsSync(join(path, '.git')));
	return (await Promise.all(paths.map(async (path) => [path, ...(await submodules(path))]))).flat();
}

/**
 * Walk `dir` down to `maxDepth` levels looking for git repositories (a `.git` directory, or the
 * `.git` file of a worktree or submodule). A repo doesn't end the walk: repos nested inside it
 * are found too, within the same depth. Each repo's submodules are added at any depth, however
 * far below the walk's limit they sit. Skips dot-dirs and dependency/build folders, so scanning
 * a whole home directory stays fast.
 *
 * Implements rule: repo.scan
 *
 * @returns absolute paths of the repositories found, possibly with duplicates (a submodule within
 * the depth is reached both ways); unreadable directories yield none.
 * Called by: loadGit, findRepos (recursion), tests.
 * Calls: readdir, submodules, findRepos.
 */
export async function findRepos(dir: string, maxDepth: number): Promise<string[]> {
	let entries: Dirent[];
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		// Unreadable (permissions, vanished mid-scan): it just contributes no repos.
		return [];
	}
	const found = entries.some((entry) => entry.name === '.git') ? [dir, ...(await submodules(dir))] : [];
	if (maxDepth === 0) return found;
	const subdirs = entries.filter(
		(entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)
	);
	const nested = await Promise.all(subdirs.map((entry) => findRepos(join(dir, entry.name), maxDepth - 1)));
	return [...found, ...nested.flat()];
}

/**
 * Run a git command against `repo`, discarding stderr (repos without commits just print nothing).
 *
 * @returns git's stdout as text.
 * Called by: loadGit, lineStats, load.gitAuthors.
 * Calls: spawn (git).
 */
export function gitOutput(repo: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const proc = spawn('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
		let output = '';
		proc.stdout.setEncoding('utf8');
		proc.stdout.on('data', (chunk: string) => {
			output += chunk;
		});
		proc.on('error', reject);
		// Non-zero exits (empty repos or absent config keys) still return their stdout.
		proc.on('close', () => resolve(output));
	});
}

/**
 * Count the user's commits per day across every repo under `roots` (and their submodules), and how many of them
 * an agent co-authored (matched by AI_MARKERS). Reads all branches, remotes and tags but not
 * stashes. Commits are filtered by `authors`, limited to `since`, and deduplicated by hash
 * because worktrees and clones share history: repos are read in path order, so history they
 * share always goes to the same one. Each commit is also recorded whole in `activity`, with the
 * repos, roots and authors of the scan. Repos are searched `depth` folders deep (repoScanDepth).
 * Reads git's output as src/contracts/git.ts (GIT_LOG) describes it.
 *
 * Implements rule: repo.scan, commit.ai, commit.issue
 *
 * @returns the number of repositories scanned; mutates `days` (commits, aiCommits) and `activity`.
 * Called by: cli, tests.
 * Calls: findRepos, gitOutput, keyOfTimestamp, day, issueRefs.
 */
export async function loadGit(
	days: Days,
	since: string,
	roots: string[],
	authors: string[],
	activity: Activity = emptyActivity(),
	depth = DEFAULT_PARAMS.repoScanDepth
): Promise<number> {
	const seen = new Set<string>();
	const found = await Promise.all(roots.filter((root) => existsSync(root)).map((root) => findRepos(root, depth)));
	// The same repo can be reached twice: overlapping roots, or a submodule within the walk's depth.
	const repos = [...new Set(found.flat())].sort();
	activity.repos = repos;
	activity.roots = roots;
	activity.authors = authors;

	const logs = await Promise.all(repos.map((repo) => gitOutput(repo, logArgs(since, authors, GIT_LOG.format))));
	repos.forEach((repo, index) => {
		for (const entry of (logs[index] ?? '').split(RECORD_SEPARATOR)) {
			const [hash, date, body = ''] = entry.trim().split(FIELD_SEPARATOR);
			if (!hash || !date || seen.has(hash)) continue;
			seen.add(hash);
			const key = keyOfTimestamp(date);
			if (!key || key < since) continue;
			const aggregate = day(days, key);
			const ai = AI_MARKERS.test(body);
			aggregate.commits++;
			if (ai) aggregate.aiCommits++;
			const subject = body.split('\n', 1)[0] ?? '';
			activity.commits.push({ hash, repo, time: date, day: key, subject, ai, issues: issueRefs(body) });
		}
	});
	return repos.length;
}

/**
 * The `--since` to hand git for a `since` day key. Git reads `--since=2026-09-01` as that day at
 * the current time of day, so commits made earlier that day would be lost; it gets the day
 * before, and the callers cut at `since` themselves. Near 1970 that would read as a moment before
 * the epoch (in timezones east of UTC, after local midnight), which git answers with no commits
 * at all, so all-history scans pass no `--since`.
 *
 * @returns `[--since=<day before>]`, or nothing for a day in January 1970.
 * Called by: logArgs, tests.
 * Calls: dayKey.
 */
export function gitSince(since: string): string[] {
	if (since < '1970-02-01') return [];
	const [year = 1970, month = 1, date = 1] = since.split('-').map(Number);
	return [`--since=${dayKey(new Date(year, month - 1, date - 1))}`];
}

/**
 * The `git log` arguments every scan shares: all branches, remotes and tags but not refs/stash
 * (stash entries are commits too), from about `since` (gitSince), by `authors`, printed as `format`.
 *
 * @returns the arguments after `git -C <repo>`.
 * Called by: loadGit, lineStats.
 * Calls: gitSince.
 */
const logArgs = (since: string, authors: string[], format: string): string[] => [
	'log',
	'--branches',
	'--remotes',
	'--tags',
	...gitSince(since),
	...authors.map((author) => `--author=${author}`),
	`--format=${format}`
];

/**
 * Lines added and removed per commit in `repos` from about `since` (gitSince; callers look up the
 * commits they need by hash), read with `--shortstat`. It's a
 * separate pass because diffing makes `git log` about ten times slower, so only the Markdown
 * report pays for it, and only for its window. Merges and empty commits change no lines and get
 * no entry. Reads the output as src/contracts/git.ts (GIT_SHORTSTAT) describes it.
 *
 * @returns commit hash → its line counts.
 * Called by: report.writeMarkdown, tests.
 * Calls: gitOutput, logArgs.
 */
export async function lineStats(repos: string[], since: string, authors: string[]): Promise<Map<string, LineStats>> {
	const stats = new Map<string, LineStats>();
	const logs = await Promise.all(
		repos.map((repo) => gitOutput(repo, [...logArgs(since, authors, GIT_SHORTSTAT.format), '--shortstat']))
	);
	for (const entry of logs.flatMap((log) => log.split(RECORD_SEPARATOR))) {
		const [hash, ...rest] = entry.trim().split('\n');
		const summary = rest.join(' ');
		if (!hash || !summary) continue;
		stats.set(hash, {
			added: Number(SHORTSTAT.added.exec(summary)?.[1] ?? 0),
			removed: Number(SHORTSTAT.removed.exec(summary)?.[1] ?? 0)
		});
	}
	return stats;
}
