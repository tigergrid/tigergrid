import { spawn } from 'node:child_process';
import { existsSync, type Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import type { Days } from '../../types/days';
import { day, keyOfTimestamp } from '../days';

// Trailers and footers that agents add to the commits they author.
const AI_MARKERS =
	/co-authored-by:[^\n]*(claude|anthropic|codex|openai|copilot|cursor|gemini|aider|devin)|generated with \[?(claude code|codex|cursor)/i;

const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', '.venv', 'Pods', 'DerivedData', 'target']);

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
	const listed = await gitOutput(repo, [
		'config',
		'--file',
		'.gitmodules',
		'--get-regexp',
		String.raw`^submodule\..*\.path$`
	]);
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
 * Called by: loadGit, cli.gitAuthors.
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
 * because worktrees and clones share history.
 *
 * @returns the number of repositories scanned; mutates `days` (commits, aiCommits).
 * Called by: cli, tests.
 * Calls: findRepos, gitOutput, keyOfTimestamp, day.
 */
export async function loadGit(days: Days, since: string, roots: string[], authors: string[]): Promise<number> {
	const seen = new Set<string>();
	const found = await Promise.all(roots.filter((root) => existsSync(root)).map((root) => findRepos(root, 4)));
	// The same repo can be reached twice: overlapping roots, or a submodule within the walk's depth.
	const repos = [...new Set(found.flat())];
	const authorArgs = authors.map((author) => `--author=${author}`);

	await Promise.all(
		repos.map(async (repo) => {
			// Every branch, remote and tag, but not refs/stash: stash entries are commits too.
			const refs = ['--branches', '--remotes', '--tags'];
			const out = await gitOutput(repo, [
				'log',
				...refs,
				`--since=${since}`,
				...authorArgs,
				'--format=%H%x1f%aI%x1f%B%x1e'
			]);
			for (const entry of out.split('\x1e')) {
				const [hash, date, body] = entry.trim().split('\x1f');
				if (!hash || seen.has(hash)) continue;
				seen.add(hash);
				const key = keyOfTimestamp(date);
				if (!key || key < since) continue;
				const aggregate = day(days, key);
				aggregate.commits++;
				if (AI_MARKERS.test(body ?? '')) aggregate.aiCommits++;
			}
		})
	);
	return repos.length;
}
