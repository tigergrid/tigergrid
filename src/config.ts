// The settings file: source locations and git authors, so they needn't be passed as flags on
// every run. The file is outside data, so it is read as `unknown` and checked key by key; any
// problem is an error that names the file and the key, never a silently ignored setting.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { Config, ConfiguredProduct } from '../types/config';
import type { Params, RulesConfig } from '../types/rules';
import { asObject } from './json';
import { PARAMS, paramNames } from './rules/params';

const LIST_KEYS = ['gitRoots', 'authors'] as const;
const DIR_KEYS = ['claudeDir', 'codexDir'] as const;
const KEYS: readonly string[] = [...LIST_KEYS, ...DIR_KEYS, 'rules', 'products'];
const PRODUCT_KEYS: readonly string[] = ['name', 'client', 'aliases', 'paths'];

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
 * Check the `rules` setting: an object whose only key is `params`, an object of known parameter
 * names (src/rules/params.ts) to integers no smaller than each one's minimum.
 *
 * @returns the rule settings.
 * Called by: loadConfig.
 * Calls: asObject, paramNames; throws with the key and the offending value.
 */
function readRules(value: unknown, fail: (problem: string) => never): RulesConfig {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		fail(`"rules" must be an object, like {"params": {"gapMinutes": 45}}, got ${JSON.stringify(value)}`);
	}
	const fields = asObject(value);
	const extra = Object.keys(fields).filter((key) => key !== 'params');
	if (extra.length) fail(`unknown key "rules.${extra[0]}"; known keys: rules.params`);
	if (fields.params === undefined) return {};
	if (typeof fields.params !== 'object' || fields.params === null || Array.isArray(fields.params)) {
		fail(`"rules.params" must be an object of parameter values, got ${JSON.stringify(fields.params)}`);
	}
	const given = asObject(fields.params);
	const names: readonly string[] = paramNames();
	const params: Partial<Params> = {};
	for (const name of paramNames()) {
		const raw = given[name];
		if (raw === undefined) continue;
		const { min, unit } = PARAMS[name];
		if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min) {
			fail(`"rules.params.${name}" must be a whole number of ${unit}, at least ${min}, got ${JSON.stringify(raw)}`);
		}
		params[name] = raw;
	}
	const unknown = Object.keys(given).filter((key) => !names.includes(key));
	if (unknown.length) {
		fail(`unknown parameter "rules.params.${unknown[0]}"; known parameters: ${names.join(', ')}`);
	}
	return { params };
}

/**
 * Check the `products` setting: a non-empty list of objects with a `name`, and optionally a
 * `client`, `aliases` and `paths`. A path is a folder, optionally ending in `/**`; other glob
 * characters are refused rather than half understood. A name or alias may belong to one product
 * only, compared without case, `-` or `_`.
 *
 * @returns the products, paths absolute and without a trailing `/**`.
 * Called by: loadConfig.
 * Calls: asObject, readList, expandPath; throws with the key and the offending value.
 */
function readProducts(value: unknown, base: string, fail: (problem: string) => never): ConfiguredProduct[] {
	if (!Array.isArray(value)) fail(`"products" must be a list of products, got ${JSON.stringify(value)}`);
	// Checked to be an array just above; its items are checked one by one below.
	const items = value as unknown[];
	if (items.length === 0) fail('"products" is an empty list; leave the key out to name no products');
	// Spelling-free name or alias → the product that has it, to refuse one name for two products.
	const owners = new Map<string, string>();
	return items.map((item, index) => {
		const at = `products[${index}]`;
		if (typeof item !== 'object' || item === null || Array.isArray(item)) {
			fail(`"${at}" must be an object, like {"name": "Flows"}, got ${JSON.stringify(item)}`);
		}
		const fields = asObject(item);
		const extra = Object.keys(fields).filter((key) => !PRODUCT_KEYS.includes(key));
		if (extra.length) fail(`unknown key "${at}.${extra[0]}"; known keys: ${PRODUCT_KEYS.join(', ')}`);
		const text = (key: string): string | undefined => {
			const field = fields[key];
			if (field === undefined) return undefined;
			if (typeof field !== 'string' || field.trim() === '') {
				fail(`"${at}.${key}" must be a non-empty string, got ${JSON.stringify(field)}`);
			}
			return field;
		};
		const name = text('name');
		if (name === undefined) fail(`"${at}" has no "name"`);
		const product: ConfiguredProduct = { name };
		const client = text('client');
		if (client !== undefined) product.client = client;
		if (fields.aliases !== undefined) product.aliases = readList(fields.aliases, `${at}.aliases`, fail);
		if (fields.paths !== undefined) {
			product.paths = readList(fields.paths, `${at}.paths`, fail).map((path) => {
				const folder = path.replace(/\/\*\*$/, '').replace(/(.)\/$/, '$1');
				if (/[*?[\]{}]/.test(folder)) {
					fail(`"${at}.paths" takes folders, like "~/code/acme/flows/**", got ${JSON.stringify(path)}`);
				}
				return expandPath(folder, base);
			});
		}
		for (const alias of [name, ...(product.aliases ?? [])]) {
			const key = alias.toLowerCase().replace(/[-_]/g, '');
			const owner = owners.get(key);
			if (owner !== undefined && owner !== name) fail(`"${alias}" names both "${owner}" and "${name}" in "products"`);
			owners.set(key, name);
		}
		return product;
	});
}

/**
 * Read and check the settings file at `path`. A missing file is fine unless `required`
 * (the path came from `--config`). Path settings come back absolute: `~` expanded, relative
 * paths resolved against the file's directory. `claudeDir` and `codexDir` take one path or a
 * list of them and always come back as a list. `rules.params` overrides rule parameters. `products` names products for `--suggest`.
 *
 * @returns the settings the file sets; `{}` for an absent optional file.
 * Called by: cli (main), tests.
 * Calls: readFileSync, JSON.parse, asObject, readList, readRules, expandPath; throws an Error naming the file.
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
	if (fields.rules !== undefined) config.rules = readRules(fields.rules, fail);
	if (fields.products !== undefined) config.products = readProducts(fields.products, base, fail);
	return config;
}
