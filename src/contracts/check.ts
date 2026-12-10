import { existsSync } from 'node:fs';
import { glob, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Drift, FieldType, RecordContract, SourceContract } from '../../types/contracts';
import { readJsonl } from '../days';
import { rolloutFiles } from '../sources/codex';
import { dirList } from '../sources/dirs';
import { CLAUDE_CONTRACT, claudeKind, claudeVersion } from './claude';
import { CODEX_CONTRACT, CODEX_INDEX, CODEX_LEDGER, codexKind, codexVersion } from './codex';

// Checks records against a source contract: which kinds were read, which are new, and which read
// records lack a field or hold the wrong type. Used by the fixture tests and `bun run contracts`.

/**
 * The JSON type of a value.
 *
 * @returns the contract's name for it.
 * Called by: checkRecord.
 * Calls: nothing.
 */
function typeOf(value: unknown): FieldType {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	if (typeof value === 'string') return 'string';
	if (typeof value === 'number') return 'number';
	if (typeof value === 'boolean') return 'boolean';
	return 'object';
}

/**
 * Whether a value is a JSON object (not null, not an array).
 *
 * @returns true for an object.
 * Called by: lookup.
 * Calls: typeOf.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeOf(value) === 'object';

/**
 * Every value at a dotted `path` in `root` (`[]` steps into every item of an array), and how
 * often the last step was absent from an object that should hold it. A missing parent is not
 * counted: that parent's own entry in the contract reports it.
 *
 * @returns the values found and the count of absences.
 * Called by: checkRecord.
 * Calls: isObject.
 */
function lookup(root: unknown, path: string): { found: unknown[]; missing: number } {
	const steps = path.split('.');
	let current: unknown[] = [root];
	let missing = 0;
	steps.forEach((step, index) => {
		const each = step.endsWith('[]');
		const key = each ? step.slice(0, -2) : step;
		const next: unknown[] = [];
		for (const parent of current) {
			if (!isObject(parent)) continue;
			if (!(key in parent)) {
				if (index === steps.length - 1) missing++;
				continue;
			}
			const value = parent[key];
			if (!each) next.push(value);
			else if (Array.isArray(value)) next.push(...(value as unknown[]));
		}
		current = next;
	});
	return { found: current, missing };
}

/**
 * Check one record against the contract for its kind: required fields present, every field
 * present with an allowed type.
 *
 * @returns problems such as `assistant: message.id missing`; none when the record fits.
 * Called by: addRecord, checkSource (the Codex ledger), tests.
 * Calls: lookup, typeOf.
 */
export function checkRecord(contract: RecordContract, record: unknown): string[] {
	const problems: string[] = [];
	for (const field of contract.fields) {
		const { found, missing } = lookup(record, field.path);
		if (field.required && missing) problems.push(`${contract.kind}: ${field.path} missing`);
		for (const value of found) {
			const type = typeOf(value);
			if (!field.types.includes(type)) {
				problems.push(`${contract.kind}: ${field.path} is ${type}, expected ${field.types.join(' or ')}`);
			}
		}
	}
	return problems;
}

/**
 * Whether a source deliberately skips a kind: listed by name, or under a `prefix/*` entry.
 *
 * @returns true for an ignored kind.
 * Called by: addRecord, tests.
 * Calls: nothing.
 */
export const isIgnored = (contract: SourceContract, kind: string): boolean =>
	contract.ignored.some((entry) => (entry.endsWith('/*') ? kind.startsWith(entry.slice(0, -1)) : entry === kind));

/**
 * Nothing checked yet.
 *
 * @returns an empty Drift.
 * Called by: checkSource, tests.
 * Calls: nothing.
 */
export const emptyDrift = (): Drift => ({
	records: 0,
	read: new Map(),
	unknown: new Map(),
	problems: new Map(),
	versions: new Map()
});

/**
 * Add one to a count.
 *
 * @returns nothing; mutates `counts`.
 * Called by: addRecord, checkSource.
 * Calls: nothing.
 */
const bump = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

/**
 * Count one record into `drift`: read (and checked), ignored, or unknown.
 *
 * @returns nothing; mutates `drift`.
 * Called by: checkSource.
 * Calls: checkRecord, isIgnored, bump.
 */
function addRecord(drift: Drift, contract: SourceContract, kind: string, record: unknown) {
	drift.records++;
	const read = contract.records.find((entry) => entry.kind === kind);
	if (read) {
		bump(drift.read, kind);
		for (const problem of checkRecord(read, record)) bump(drift.problems, problem);
	} else if (!isIgnored(contract, kind)) {
		bump(drift.unknown, kind);
	}
}

/** Per source: its contract, how a record names its kind and version, and its files under one root. */
const SOURCES = {
	claude: {
		contract: CLAUDE_CONTRACT,
		kindOf: claudeKind,
		versionOf: claudeVersion,
		files: async (root: string): Promise<string[]> => {
			const paths: string[] = [];
			for await (const entry of glob('**/*.jsonl', { cwd: root, withFileTypes: true })) {
				if (entry.isFile()) paths.push(join(entry.parentPath, entry.name));
			}
			return paths.sort();
		}
	},
	codex: {
		contract: CODEX_CONTRACT,
		kindOf: codexKind,
		versionOf: codexVersion,
		files: async (root: string): Promise<string[]> => {
			const dirs = ['sessions', 'archived_sessions'].map((dir) => join(root, dir)).filter((dir) => existsSync(dir));
			return (await Promise.all(dirs.map(rolloutFiles))).flat();
		}
	}
} as const;

/**
 * Check every record of one source under `roots` (Claude projects dirs, or Codex homes with their
 * import ledgers and thread indexes) against its contract. A file counts toward the first tool version its records name.
 *
 * @returns what was found, and how many files were read.
 * Called by: scripts/contracts.ts, tests.
 * Calls: dirList, the source's files, readJsonl, addRecord, bump, checkRecord, readFile, JSON.parse.
 */
export async function checkSource(
	source: 'claude' | 'codex',
	roots: string | readonly string[]
): Promise<{ drift: Drift; files: number }> {
	const { contract, kindOf, versionOf, files: filesUnder } = SOURCES[source];
	const drift = emptyDrift();
	let files = 0;
	for (const root of dirList(roots)) {
		if (!existsSync(root)) continue;
		for (const path of await filesUnder(root)) {
			files++;
			let version: string | undefined;
			for await (const record of readJsonl(path)) {
				version ??= versionOf(record);
				addRecord(drift, contract, kindOf(record), record);
			}
			bump(drift.versions, version ?? '(none named)');
		}
		const ledger = join(root, 'external_agent_session_imports.json');
		if (source === 'codex' && existsSync(ledger)) {
			const parsed: unknown = JSON.parse(await readFile(ledger, 'utf8'));
			for (const problem of checkRecord(CODEX_LEDGER, parsed)) bump(drift.problems, problem);
		}
		const index = join(root, 'session_index.jsonl');
		if (source === 'codex' && existsSync(index)) {
			for await (const entry of readJsonl(index)) {
				for (const problem of checkRecord(CODEX_INDEX, entry)) bump(drift.problems, problem);
			}
		}
	}
	return { drift, files };
}
