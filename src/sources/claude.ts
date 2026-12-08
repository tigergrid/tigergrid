import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Activity } from '../../types/activity';
import type { Days } from '../../types/days';
import { addTokens, emptyActivity, sessionDay, touchSession } from '../activity';
import { bumpProject, day, keyOfTimestamp, readJsonl } from '../days';
import { asArray, asNumber, asObject, asString } from '../json';
import { dirList, isCopy } from './dirs';

export const CLAUDE_PROJECTS = join(homedir(), '.claude', 'projects');

/**
 * Decide whether a Claude Code transcript record is a prompt a human typed, as opposed to
 * a tool result, a slash-command echo (`<command-name>…`), a task notification, or an
 * injected meta/sidechain (sub-agent) message.
 *
 * Implements rule: prompt.human
 *
 * @returns true for genuine human prompts.
 * Called by: loadClaude, tests.
 * Calls: asObject, asString, asArray.
 */
export function isHumanPrompt(raw: unknown): boolean {
	const record = asObject(raw);
	if (record.type !== 'user' || record.isMeta === true || record.isSidechain === true) return false;
	const kind = asString(asObject(record.origin).kind);
	if (kind && kind !== 'human') return false;
	const content = asObject(record.message).content;
	if (typeof content === 'string') return !content.startsWith('<');
	const blockTypes = asArray(content).map((block) => asString(asObject(block).type));
	return blockTypes.includes('text') && !blockTypes.includes('tool_result');
}

/**
 * Aggregate every Claude Code transcript under `root`, one folder or several (default
 * `~/.claude/projects`), sub-agent files included, into `days`: prompts and per-project prompt
 * counts, distinct session ids, and fresh tokens (uncached input + cache writes + output, cache
 * reads excluded). Records before `since` are ignored. A transcript at the same path in more
 * than one folder is a copy and is read from the first only. Usage is deduplicated by message id,
 * because one API response is written as several lines that all repeat the same usage block.
 * Each session is also recorded whole in `activity` (folder, branches, first and last record,
 * per-day prompts and tokens per model); sub-agent files carry their parent's session id, so
 * they fold into it.
 *
 * Reads the record kinds and fields in src/contracts/claude.ts.
 *
 * Implements rule: session.identity, tokens.fresh
 *
 * @returns the number of transcript files scanned, copies not counted (0 if no folder exists);
 * mutates `days` and `activity`.
 * Called by: cli, tests.
 * Calls: dirList, isCopy, readJsonl, keyOfTimestamp, day, bumpProject, isHumanPrompt, touchSession,
 *        sessionDay, addTokens, asObject, asString, asNumber.
 */
export async function loadClaude(
	days: Days,
	since: string,
	root: string | readonly string[] = CLAUDE_PROJECTS,
	activity: Activity = emptyActivity()
): Promise<number> {
	const seenMessages = new Set<string>();
	const seenFiles = new Set<string>();
	let files = 0;
	for (const dir of dirList(root)) {
		if (!existsSync(dir)) continue;
		for await (const entry of glob('**/*.jsonl', { cwd: dir, withFileTypes: true })) {
			if (!entry.isFile()) continue;
			const path = join(entry.parentPath, entry.name);
			if (isCopy(seenFiles, dir, path)) continue;
			files++;
			for await (const raw of readJsonl(path)) {
				const record = asObject(raw);
				const key = keyOfTimestamp(asString(record.timestamp));
				if (!key || key < since) continue;
				const message = asObject(record.message);
				const sessionId = asString(record.sessionId);
				const timestamp = asString(record.timestamp) ?? '';
				const session = sessionId ? touchSession(activity, 'claude', sessionId, timestamp) : undefined;
				if (session) {
					session.folder ??= asString(record.cwd);
					const branch = asString(record.gitBranch);
					// HEAD is what Claude Code records outside a branch (detached, or no repo at all).
					if (branch && branch !== 'HEAD') session.branches.add(branch);
				}

				if (record.type === 'assistant' && message.usage) {
					const messageId = asString(message.id) ?? asString(record.requestId);
					if (messageId && seenMessages.has(messageId)) continue;
					if (messageId) seenMessages.add(messageId);
					const usage = asObject(message.usage);
					const tokens =
						asNumber(usage.input_tokens) + asNumber(usage.cache_creation_input_tokens) + asNumber(usage.output_tokens);
					const aggregate = day(days, key);
					aggregate.tokens.claude += tokens;
					if (sessionId) aggregate.sessions.claude.add(sessionId);
					if (session) addTokens(sessionDay(session, key), tokens, asString(message.model));
				} else if (isHumanPrompt(record)) {
					const aggregate = day(days, key);
					aggregate.prompts.claude++;
					if (sessionId) aggregate.sessions.claude.add(sessionId);
					bumpProject(aggregate, asString(record.cwd));
					if (session) sessionDay(session, key).prompts++;
				}
			}
		}
	}
	return files;
}
