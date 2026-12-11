import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfigPath, expandPath, loadConfig } from '../src/config';

const dir = mkdtempSync(join(tmpdir(), 'tigergrid-config-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Write `text` to a config file in the temp dir; returns its path. */
function file(name: string, text: string): string {
	const path = join(dir, name);
	writeFileSync(path, text);
	return path;
}

/** The error loadConfig throws for a file with `text`, without its `config <path>: ` prefix. */
function problem(text: string): string {
	const path = file('bad.json', text);
	try {
		loadConfig(path, true);
	} catch (error: unknown) {
		const message = error instanceof Error ? error.message : String(error);
		expect(message).toStartWith(`config ${path}: `);
		return message.slice(`config ${path}: `.length);
	}
	throw new Error('loadConfig accepted the file');
}

describe('defaultConfigPath', () => {
	test('is ~/.config/tigergrid/config.json without XDG_CONFIG_HOME', () => {
		expect(defaultConfigPath({})).toBe(join(homedir(), '.config', 'tigergrid', 'config.json'));
	});

	test('follows an absolute XDG_CONFIG_HOME and ignores a relative one', () => {
		expect(defaultConfigPath({ XDG_CONFIG_HOME: '/etc/xdg' })).toBe('/etc/xdg/tigergrid/config.json');
		expect(defaultConfigPath({ XDG_CONFIG_HOME: 'relative' })).toBe(defaultConfigPath({}));
	});
});

describe('expandPath', () => {
	test('expands a leading ~ and resolves relative paths against the base', () => {
		expect(expandPath('~', '/base')).toBe(homedir());
		expect(expandPath('~/work', '/base')).toBe(join(homedir(), 'work'));
		expect(expandPath('repos', '/base')).toBe('/base/repos');
		expect(expandPath('../repos', '/base/sub')).toBe('/base/repos');
		expect(expandPath('/abs', '/base')).toBe('/abs');
	});
});

describe('loadConfig', () => {
	test('reads every key, with paths made absolute relative to the file', () => {
		const path = file(
			'full.json',
			JSON.stringify({
				gitRoots: ['~/develop', 'repos'],
				authors: ['me@a.test'],
				claudeDir: ['c', '~/mnt/.claude/projects'],
				codexDir: '/x'
			})
		);
		expect(loadConfig(path, true)).toEqual({
			gitRoots: [join(homedir(), 'develop'), join(dir, 'repos')],
			authors: ['me@a.test'],
			claudeDir: [join(dir, 'c'), join(homedir(), 'mnt', '.claude', 'projects')],
			codexDir: ['/x']
		});
	});

	test('every key is optional', () => {
		expect(loadConfig(file('empty.json', '{}'), true)).toEqual({});
	});

	test('a missing file is {} when optional and an error when required', () => {
		const path = join(dir, 'absent.json');
		expect(loadConfig(path, false)).toEqual({});
		expect(() => loadConfig(path, true)).toThrow(`config ${path}: no such file`);
	});

	test('broken JSON names the file and the parser problem', () => {
		expect(problem('{"gitRoots": ["~",]}')).toStartWith('not valid JSON (');
	});

	test('rejects a non-object', () => {
		expect(problem('["~"]')).toStartWith('must be a JSON object');
	});

	test('rejects unknown keys, so a typo is never silently ignored', () => {
		expect(problem('{"gitroots": ["~"]}')).toBe(
			'unknown key "gitroots"; known keys: gitRoots, authors, claudeDir, codexDir, rules, products'
		);
	});

	test('reads products: only the name is required; paths are folders, made absolute', () => {
		const products = [
			{ name: 'TigerGrid', client: 'Lemontiger', aliases: ['TigerTrack', 'track'], paths: ['~/code/grid/**', 'hq/'] },
			{ name: 'Flows' }
		];
		expect(loadConfig(file('products.json', JSON.stringify({ products })), true)).toEqual({
			products: [
				{
					name: 'TigerGrid',
					client: 'Lemontiger',
					aliases: ['TigerTrack', 'track'],
					paths: [join(homedir(), 'code', 'grid'), join(dir, 'hq')]
				},
				{ name: 'Flows' }
			]
		});
	});

	test('rejects products that are malformed, globbed or share a name', () => {
		expect(problem('{"products": {}}')).toBe('"products" must be a list of products, got {}');
		expect(problem('{"products": []}')).toBe('"products" is an empty list; leave the key out to name no products');
		expect(problem('{"products": ["Flows"]}')).toBe(
			'"products[0]" must be an object, like {"name": "Flows"}, got "Flows"'
		);
		expect(problem('{"products": [{"client": "acme"}]}')).toBe('"products[0]" has no "name"');
		expect(problem('{"products": [{"name": ""}]}')).toBe('"products[0].name" must be a non-empty string, got ""');
		expect(problem('{"products": [{"name": "Flows", "repos": []}]}')).toBe(
			'unknown key "products[0].repos"; known keys: name, client, aliases, paths'
		);
		expect(problem('{"products": [{"name": "Flows", "aliases": []}]}')).toBe(
			'"products[0].aliases" is an empty list; leave the key out to use the default'
		);
		expect(problem('{"products": [{"name": "Flows", "paths": ["~/code/flows-*/**"]}]}')).toBe(
			'"products[0].paths" takes folders, like "~/code/acme/flows/**", got "~/code/flows-*/**"'
		);
		expect(problem('{"products": [{"name": "Flows"}, {"name": "Grid", "aliases": ["flows"]}]}')).toBe(
			'"flows" names both "Flows" and "Grid" in "products"'
		);
	});

	test('rejects lists that are empty, not lists, or hold non-strings', () => {
		expect(problem('{"gitRoots": []}')).toBe('"gitRoots" is an empty list; leave the key out to use the default');
		expect(problem('{"gitRoots": "~"}')).toBe('"gitRoots" must be a list of strings, got "~"');
		expect(problem('{"authors": ["me", 3]}')).toBe('"authors"[1] must be a non-empty string, got 3');
		expect(problem('{"authors": [" "]}')).toBe('"authors"[0] must be a non-empty string, got " "');
	});

	test('rejects a directory setting that is neither a path nor a list of paths', () => {
		expect(problem('{"codexDir": ""}')).toBe('"codexDir" must be a path or a list of paths, got ""');
		expect(problem('{"claudeDir": 3}')).toBe('"claudeDir" must be a list of strings, got 3');
		expect(problem('{"claudeDir": []}')).toBe('"claudeDir" is an empty list; leave the key out to use the default');
		expect(problem('{"codexDir": ["~", ""]}')).toBe('"codexDir"[1] must be a non-empty string, got ""');
	});

	test('reads rule parameters, leaving the rest to their defaults', () => {
		const path = file('rules.json', JSON.stringify({ rules: { params: { gapMinutes: 45, graceMinutes: 0 } } }));
		expect(loadConfig(path, true)).toEqual({ rules: { params: { gapMinutes: 45, graceMinutes: 0 } } });
		expect(loadConfig(file('empty-rules.json', '{"rules": {}}'), true)).toEqual({ rules: {} });
	});

	test('rejects rule settings that are unknown, not whole numbers, or below the minimum', () => {
		expect(problem('{"rules": []}')).toBe('"rules" must be an object, like {"params": {"gapMinutes": 45}}, got []');
		expect(problem('{"rules": {"param": {}}}')).toBe('unknown key "rules.param"; known keys: rules.params');
		expect(problem('{"rules": {"params": 3}}')).toBe('"rules.params" must be an object of parameter values, got 3');
		expect(problem('{"rules": {"params": {"gapMinutes": 0}}}')).toBe(
			'"rules.params.gapMinutes" must be a whole number of minutes, at least 1, got 0'
		);
		expect(problem('{"rules": {"params": {"repoScanDepth": 2.5}}}')).toBe(
			'"rules.params.repoScanDepth" must be a whole number of folders, at least 1, got 2.5'
		);
		expect(problem('{"rules": {"params": {"gapminutes": 45}}}')).toBe(
			'unknown parameter "rules.params.gapminutes"; known parameters: gapMinutes, graceMinutes, repoScanDepth, shortIdLength, suggestMinSessions, suggestMinCommits, suggestJoinPercent'
		);
	});
});
