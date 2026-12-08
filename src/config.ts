// The settings file: source locations and git authors, so they needn't be passed as flags on
// every run. The file is outside data, so it is read as `unknown` and checked key by key; any
// problem is an error that names the file and the key, never a silently ignored setting.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { Config } from '../types/config';
import { asObject } from './json';

const LIST_KEYS = ['gitRoots', 'authors'] as const;
const DIR_KEYS = ['claudeDir', 'codexDir'] as const;
const KEYS: readonly string[] = [...LIST_KEYS, ...DIR_KEYS];

/**
 * Where the settings file lives when `--config` isn't given: `$XDG_CONFIG_HOME/tigergrid/config.json`,
 * which is `~/.config/tigergrid/config.json` unless that variable is set to an absolute path.
 *
 * @returns the absolute path; the file may not exist.
 * Called by: cli (main), tests.
 * Calls: homedir.
 */
export function defaultConfigPath(env: NodeJS.ProcessEnv = process.env): string {
	const xdg = env.XDG_CONFIG_HOME;
	// The XDG spec says to ignore a relative value.
	const base = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config');
	return join(base, 'tigergrid', 'config.json');
}

/**
 * Turn a user-written path into an absolute one: a leading `~` becomes the home directory
 * (JSON isn't run through a shell, so nothing else would expand it) and a relative path is
 * resolved against `base`.
 *
 * @returns the absolute path.
 * Called by: loadConfig, cli (main), tests.
 * Calls: homedir, join, resolve.
 */
export function expandPath(path: string, base: string): string {
	if (path === '~') return homedir();
	if (path.startsWith('~/')) return join(homedir(), path.slice(2));
	return resolve(base, path);
}

/**
 * Whether a failed read failed because the file isn't there.
 *
 * @returns true for ENOENT.
 * Called by: loadConfig.
 * Calls: nothing.
 */
const isMissing = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'ENOENT';

/**
 * Check one list setting: a non-empty array of non-empty strings.
 *
 * @returns the strings.
 * Called by: loadConfig.
 * Calls: nothing; throws with the key and the offending value.
 */
function readList(value: unknown, key: string, fail: (problem: string) => never): string[] {
	if (!Array.isArray(value)) fail(`"${key}" must be a list of strings, got ${JSON.stringify(value)}`);
	// Checked to be an array just above; its items are checked one by one below.
	const items = value as unknown[];
	if (items.length === 0) fail(`"${key}" is an empty list; leave the key out to use the default`);
	return items.map((item, index) => {
		if (typeof item !== 'string' || item.trim() === '') {
			fail(`"${key}"[${index}] must be a non-empty string, got ${JSON.stringify(item)}`);
		}
		return item;
	});
}

/**
 * Read and check the settings file at `path`. A missing file is fine unless `required`
 * (the path came from `--config`). Path settings come back absolute: `~` expanded, relative
 * paths resolved against the file's directory. `claudeDir` and `codexDir` take one path or a
 * list of them and always come back as a list.
 *
 * @returns the settings the file sets; `{}` for an absent optional file.
 * Called by: cli (main), tests.
 * Calls: readFileSync, JSON.parse, asObject, readList, expandPath; throws an Error naming the file.
 */
export function loadConfig(path: string, required: boolean): Config {
	// Annotated so the compiler knows code after a fail() call is unreachable.
	const fail: (problem: string) => never = (problem) => {
		throw new Error(`config ${path}: ${problem}`);
	};
	let text = '';
	try {
		text = readFileSync(path, 'utf8');
	} catch (error: unknown) {
		if (isMissing(error)) {
			if (!required) return {};
			fail('no such file');
		}
		fail(error instanceof Error ? error.message : String(error));
	}

	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error: unknown) {
		fail(`not valid JSON (${error instanceof Error ? error.message : String(error)})`);
	}
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		fail('must be a JSON object, like {"gitRoots": ["~"]}');
	}
	const fields = asObject(raw);

	const unknown = Object.keys(fields).filter((key) => !KEYS.includes(key));
	if (unknown.length) {
		fail(`unknown key ${unknown.map((key) => `"${key}"`).join(', ')}; known keys: ${KEYS.join(', ')}`);
	}

	const base = dirname(path);
	const config: Config = {};
	if (fields.gitRoots !== undefined) {
		config.gitRoots = readList(fields.gitRoots, 'gitRoots', fail).map((root) => expandPath(root, base));
	}
	if (fields.authors !== undefined) config.authors = readList(fields.authors, 'authors', fail);
	for (const key of DIR_KEYS) {
		const value = fields[key];
		if (value === undefined) continue;
		// One path is a one-item list: the key held a single path before it took several.
		if (typeof value === 'string' && value.trim() === '') {
			fail(`"${key}" must be a path or a list of paths, got ${JSON.stringify(value)}`);
		}
		const dirs = typeof value === 'string' ? [value] : readList(value, key, fail);
		config[key] = dirs.map((dir) => expandPath(dir, base));
	}
	return config;
}
