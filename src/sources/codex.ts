import { existsSync } from 'node:fs';
import { glob, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type { Activity } from '../../types/activity';
import type { Days } from '../../types/days';
import { addTokens, emptyActivity, sessionDay, touchSession } from '../activity';
import { bumpProject, day, keyOfTimestamp, readJsonl } from '../days';
import { asArray, asNumber, asObject, asString } from '../json';
import { addTerms, addWrite } from '../terms';
import { dirList, isCopy } from './dirs';

export const CODEX_HOME = join(homedir(), '.codex');

/**
 * Read Codex's import ledger, which lists threads Codex copied from other agents
 * (e.g. Claude Code). Those copies carry the import time as their timestamp and are
 * already counted at their source, so they must be skipped.
 *
 * @returns the set of imported Codex thread ids; empty if the ledger is missing or invalid.
 * Called by: loadCodex, scripts/codex-check.
 * Calls: readFile, JSON.parse, asObject, asArray, asString.
 */
export async function importedThreadIds(home: string): Promise<Set<string>> {
	let ledger: unknown;
	try {
		ledger = JSON.parse(await readFile(join(home, 'external_agent_session_imports.json'), 'utf8'));
	} catch {
		// No ledger (Codex never imported anything) or an unreadable one: nothing to skip.
		return new Set();
	}
	const ids = asArray(asObject(ledger).records).map((entry) => asString(asObject(entry).imported_thread_id));
	return new Set(ids.filter((id): id is string => Boolean(id)));
}

/**
 * Read Codex's thread index, which keeps each thread's name.
 *
 * Implements rule: session.title
 *
 * @returns thread id → its last name; empty when the index is missing.
 * Called by: loadCodex.
 * Calls: existsSync, readJsonl, asObject, asString.
 */
async function threadNames(home: string): Promise<Map<string, string>> {
	const names = new Map<string, string>();
	const path = join(home, 'session_index.jsonl');
	if (!existsSync(path)) return names;
	for await (const raw of readJsonl(path)) {
		const entry = asObject(raw);
		const id = asString(entry.id);
		const name = asString(entry.thread_name);
		if (id && name) names.set(id, name);
	}
	return names;
}

/** A file header in an `apply_patch` patch; in a patch quoted inside code, `\n` ends the path. */
const PATCH_FILE = /\*\*\* (?:Add|Update|Delete) File: ([^\n\\"]+)|\*\*\* Move to: ([^\n\\"]+)/g;

/**
 * The files an `apply_patch` call adds, updates, deletes or moves to, taken from its patch
 * headers; relative paths are resolved against the thread's folder.
 *
 * Implements rule: session.writes
 *
 * @returns absolute paths, in patch order (empty for a call without a patch).
 * Called by: loadCodex, tests.
 * Calls: isAbsolute, resolve.
 */
export function patchedPaths(input: string, cwd: string | undefined): string[] {
	return [...input.matchAll(PATCH_FILE)]
		.map((match) => (match[1] ?? match[2] ?? '').trim())
		.filter(Boolean)
		.map((path) => (isAbsolute(path) || !cwd ? path : resolve(cwd, path)));
}

/**
 * The rollout files under `root`: plain `.jsonl` and the `.jsonl.zst` that Codex compresses older
 * rollouts into. Plain files come first, so where a thread is kept both ways the plain one,
 * which Codex may still be appending to, is the one read.
 *
 * @returns absolute or `root`-relative paths, plain files first.
 * Called by: loadCodex, contracts.check (checkSource).
 * Calls: glob.
 */
export async function rolloutFiles(root: string): Promise<string[]> {
	const paths: string[] = [];
	for await (const entry of glob('**/*.jsonl*', { cwd: root, withFileTypes: true })) {
		if (!entry.isFile() || !/\.jsonl(\.zst)?$/.test(entry.name)) continue;
		paths.push(join(entry.parentPath, entry.name));
	}
	return paths.sort((left, right) => Number(left.endsWith('.zst')) - Number(right.endsWith('.zst')));
}

/**
 * Compute fresh tokens from a Codex usage block: input minus cached input, plus output.
 * Matches the Claude definition (cache reads excluded).
 *
 * Implements rule: tokens.fresh
 *
 * @returns a non-negative token count; 0 for a missing block.
 * Called by: loadCodex, tests.
 * Calls: asObject, asNumber.
 */
export const fresh = (rawUsage: unknown): number => {
	const usage = asObject(rawUsage);
	return (
		Math.max(0, asNumber(usage.input_tokens) - asNumber(usage.cached_input_tokens)) + asNumber(usage.output_tokens)
	);
};

/**
 * Aggregate every Codex rollout under `<home>/sessions` and `<home>/archived_sessions`, plain or
 * zstd-compressed (`home` is one Codex home or several, default `~/.codex`), into `days`: prompts
 * (`task_started` turns outside sub-agent threads), per-project prompt counts, distinct session
 * ids, and fresh tokens. Imported threads are skipped, as are copies: a rollout at the same path
 * in more than one home is read from the first only, and one kept both plain and compressed is
 * read plain. Tokens come from `token_usage_record` (newer rollouts, deduplicated by response id)
 * or, in older rollouts, from `token_count` events, skipping repeats of the same running total.
 * Each session is also recorded whole in `activity`, with the model of each turn, its name from
 * the thread index, the files its `apply_patch` calls wrote and the words of its prompts; a
 * sub-agent thread's records go to the session that started it.
 *
 * Reads the record kinds and fields in src/contracts/codex.ts.
 *
 * Implements rule: session.identity, prompt.human, tokens.fresh
 *
 * @returns the number of rollout files scanned (imported ones included, copies not); mutates `days`
 * and `activity`.
 * Called by: cli, tests.
 * Calls: dirList, importedThreadIds, threadNames, rolloutFiles, patchedPaths, addWrite, addTerms, isCopy, readJsonl, keyOfTimestamp, day, bumpProject, fresh,
 *        touchSession, sessionDay, addTokens, asObject, asString, asNumber.
 */
export async function loadCodex(
	days: Days,
	since: string,
	home: string | readonly string[] = CODEX_HOME,
	activity: Activity = emptyActivity()
): Promise<number> {
	const homes = dirList(home);
	// A thread imported into any of the homes is a copy of a Claude Code session.
	const imported = new Set((await Promise.all(homes.map(importedThreadIds))).flatMap((ids) => [...ids]));
	// The first home that names a thread wins, as with copies of its rollouts.
	const names = new Map<string, string>();
	for (const indexed of await Promise.all(homes.map(threadNames))) {
		for (const [id, name] of indexed) if (!names.has(id)) names.set(id, name);
	}
	const seenFiles = new Set<string>();
	const roots = homes.flatMap((codexHome) =>
		['sessions', 'archived_sessions'].map((dir) => ({ codexHome, root: join(codexHome, dir) }))
	);
	let files = 0;
	for (const { codexHome, root } of roots) {
		if (!existsSync(root)) continue;
		for (const path of await rolloutFiles(root)) {
			// A thread kept both plain and compressed is one rollout: read the plain file only.
			if (isCopy(seenFiles, codexHome, path.replace(/\.zst$/, ''))) continue;
			files++;
			const records: Record<string, unknown>[] = [];
			for await (const raw of readJsonl(path)) records.push(asObject(raw));

			const hasUsageRecords = records.some((record) => record.type === 'token_usage_record');
			const seenResponses = new Set<string>();
			let lastTotal = -1;
			// The first session_meta describes this file; forked/sub-agent files repeat their parent's after it.
			const meta = asObject(records.find((record) => record.type === 'session_meta')?.payload);
			const sessionId = asString(meta.session_id) ?? asString(meta.id);
			if (sessionId && imported.has(sessionId)) continue;
			// Sub-agent turns are delegated work, not human prompts; their tokens still count.
			const isSubagent =
				(typeof meta.source === 'object' && meta.source !== null) ||
				meta.thread_source === 'subagent' ||
				meta.thread_source === 'guardian_review';
			let cwd = asString(meta.cwd);
			let model: string | undefined;
			// A sub-agent's second session_meta names the thread that started it.
			const parentMeta = asObject(records.filter((record) => record.type === 'session_meta')[1]?.payload);
			const parentId = isSubagent ? (asString(parentMeta.session_id) ?? asString(parentMeta.id)) : undefined;
			const recordId = parentId ?? sessionId;

			for (const record of records) {
				const payload = asObject(record.payload);
				if (record.type === 'session_meta') continue;
				if (record.type === 'turn_context') {
					if (payload.cwd) cwd = asString(payload.cwd);
					if (payload.model) model = asString(payload.model);
				}

				const timestamp = asString(record.timestamp);
				const key = keyOfTimestamp(timestamp);
				if (!key || key < since) continue;
				const session = recordId && timestamp ? touchSession(activity, 'codex', recordId, timestamp) : undefined;
				if (session) session.folder ??= cwd;

				const responseId = asString(payload.response_id);
				const info = asObject(payload.info);
				if (record.type === 'token_usage_record' && responseId && !seenResponses.has(responseId)) {
					seenResponses.add(responseId);
					const tokens = fresh(payload.usage);
					day(days, key).tokens.codex += tokens;
					if (session) addTokens(sessionDay(session, key), tokens, model);
				} else if (!hasUsageRecords && record.type === 'event_msg' && payload.type === 'token_count' && payload.info) {
					const total = asNumber(asObject(info.total_token_usage).total_tokens);
					if (total === lastTotal) continue;
					lastTotal = total;
					const tokens = fresh(info.last_token_usage);
					day(days, key).tokens.codex += tokens;
					if (session) addTokens(sessionDay(session, key), tokens, model);
				} else if (record.type === 'event_msg' && payload.type === 'task_started' && !isSubagent) {
					const aggregate = day(days, key);
					aggregate.prompts.codex++;
					if (sessionId) aggregate.sessions.codex.add(sessionId);
					bumpProject(aggregate, cwd);
					if (session) sessionDay(session, key).prompts++;
				} else if (record.type === 'event_msg' && payload.type === 'user_message' && !isSubagent && session) {
					addTerms(session.terms, asString(payload.message) ?? '');
				} else if (record.type === 'response_item' && payload.type === 'custom_tool_call' && session) {
					for (const path of patchedPaths(asString(payload.input) ?? '', cwd)) addWrite(session.writes, path);
				}
			}
		}
	}
	for (const [id, name] of names) {
		const session = activity.sessions.get(`codex:${id}`);
		if (session) session.title = name;
	}
	return files;
}
