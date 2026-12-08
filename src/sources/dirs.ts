// Claude Code and Codex can each be read from several folders, such as this machine's home and
// another system's home on a mounted partition. A transcript copied between them is the same
// session, so it is read once.

import { relative } from 'node:path';

/**
 * Turn the loaders' `root` argument, one folder or several, into a list without repeats, in the
 * order given.
 *
 * @returns the folders; earlier ones win when a transcript is in more than one.
 * Called by: loadClaude, loadCodex, contracts.check (checkSource).
 * Calls: nothing.
 */
export function dirList(dirs: string | readonly string[]): string[] {
	return [...new Set(typeof dirs === 'string' ? [dirs] : dirs)];
}

/**
 * Whether the file at `path` under `dir` was already read from another folder. Copies sit at the
 * same path relative to their folder, which also tells apart same-named files in different
 * projects. Marks the file as read.
 *
 * @returns true for a copy to skip.
 * Called by: loadClaude, loadCodex.
 * Calls: relative.
 */
export function isCopy(seen: Set<string>, dir: string, path: string): boolean {
	const key = relative(dir, path);
	if (seen.has(key)) return true;
	seen.add(key);
	return false;
}
