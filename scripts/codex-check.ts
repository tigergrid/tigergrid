#!/usr/bin/env bun
// Why does a Codex rollout count, or not? Prints one line per rollout file with what the
// Codex loader (src/sources/codex.ts) decides on: imported from Claude Code, sub-agent thread,
// prompt events, first day. Reads plain .jsonl and the .jsonl.zst files Codex compresses older
// rollouts into.
//
//   bun run codex-check [codex-home ...]    default ~/.codex
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readJsonl } from '../src/days';
import { asObject, asString } from '../src/json';
import { CODEX_HOME, importedThreadIds, rolloutFiles } from '../src/sources/codex';

const homes = process.argv.length > 2 ? process.argv.slice(2) : [CODEX_HOME];

/**
 * Describe one rollout file: whether the loader skips it as an import, whether it is a
 * sub-agent thread, when it starts, and how many records of each kind it holds.
 *
 * @returns the lines to print for the file.
 * Called by: the loop over homes below.
 * Calls: readJsonl, asObject, asString.
 */
async function describe(path: string, label: string, imported: Set<string>): Promise<string[]> {
	const records: Record<string, unknown>[] = [];
	for await (const raw of readJsonl(path)) records.push(asObject(raw));
	const meta = asObject(records.find((record) => record.type === 'session_meta')?.payload);
	const id = asString(meta.session_id) ?? asString(meta.id);
	const counts: Record<string, number> = {};
	for (const record of records) {
		const kind = record.type === 'event_msg' ? `event:${asString(asObject(record.payload).type)}` : String(record.type);
		counts[kind] = (counts[kind] ?? 0) + 1;
	}
	const subagent =
		(typeof meta.source === 'object' && meta.source !== null) ||
		meta.thread_source === 'subagent' ||
		meta.thread_source === 'guardian_review';
	return [
		label,
		`  imported: ${id !== undefined && imported.has(id)}`,
		`  sub-agent: ${subagent} (source: ${JSON.stringify(meta.source)}, thread_source: ${String(meta.thread_source)})`,
		`  first record: ${asString(records[0]?.timestamp) ?? '?'}`,
		`  task_started: ${counts['event:task_started'] ?? 0}, user_message: ${counts['event:user_message'] ?? 0}`,
		`  record types: ${JSON.stringify(counts)}`
	];
}

for (const home of homes) {
	const imported = await importedThreadIds(home);
	console.log(`\n${home}  (import ledger entries: ${imported.size})`);
	let files = 0;
	for (const dir of ['sessions', 'archived_sessions']) {
		const root = join(home, dir);
		if (!existsSync(root)) continue;
		for (const path of await rolloutFiles(root)) {
			files++;
			console.log((await describe(path, join(dir, relative(root, path)), imported)).join('\n'));
		}
	}
	console.log(`${files} rollout files`);
}
